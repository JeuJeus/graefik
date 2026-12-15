package web

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/response"
	"github.com/JeuJeus/graefik/internal/trace"
)

// traceHandler traces where Traefik would route a URL arriving on an
// entrypoint. It only parses the URL, never requests it (no SSRF).
func traceHandler(shared *sharedSource, logger *slog.Logger, fetchTimeout time.Duration) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		entryPoint, rawURL := r.URL.Query().Get("entrypoint"), r.URL.Query().Get("url")
		if snapshot, isFetched := snapshotOrBadGateway(w, r, shared, logger, fetchTimeout); isFetched {
			writeTrace(w, r, logger, snapshot.Routing, entryPoint, rawURL)
		}
	}
}

// writeTrace answers with the trace, or with a fixed message for bad input
// that never echoes the input back.
func writeTrace(w http.ResponseWriter, r *http.Request, logger *slog.Logger, routing graph.Routing, entryPoint, rawURL string) {
	hops, err := trace.Request(routing, entryPoint, rawURL)
	if status, message, isBadInput := response.TraceRefusal(err); isBadInput {
		http.Error(w, message, status)
		return
	}
	if err != nil {
		logger.ErrorContext(r.Context(), "trace request", "error", err)
		http.Error(w, "trace failed", http.StatusInternalServerError)
		return
	}
	writeJSON(w, r, logger, response.TraceOf(hops))
}
