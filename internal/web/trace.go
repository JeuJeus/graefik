package web

import (
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/response"
	"github.com/JeuJeus/graefik/internal/trace"
)

// maxTraceURLLength bounds the traced URL: real URLs are far shorter, and
// the rule evaluation shouldn't run on arbitrarily large input.
const maxTraceURLLength = 2048

// traceHandler traces where Traefik would route a URL arriving on an
// entrypoint. It only parses the URL, never requests it (no SSRF).
func traceHandler(shared *sharedSource, logger *slog.Logger, fetchTimeout time.Duration) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		entryPoint, rawURL := r.URL.Query().Get("entrypoint"), r.URL.Query().Get("url")
		if len(rawURL) > maxTraceURLLength {
			http.Error(w, "URL too long", http.StatusBadRequest)
			return
		}
		if snapshot, isFetched := snapshotOrBadGateway(w, r, shared, logger, fetchTimeout); isFetched {
			writeTrace(w, r, logger, snapshot.Routing, entryPoint, rawURL)
		}
	}
}

// writeTrace answers with the trace, or with a fixed message for bad input
// that never echoes the input back.
func writeTrace(w http.ResponseWriter, r *http.Request, logger *slog.Logger, routing graph.Routing, entryPoint, rawURL string) {
	hops, err := trace.Request(routing, entryPoint, rawURL)
	switch {
	case errors.Is(err, trace.ErrUnknownEntryPoint):
		http.Error(w, "unknown entrypoint", http.StatusBadRequest)
	case errors.Is(err, trace.ErrInvalidURL):
		http.Error(w, "invalid URL", http.StatusBadRequest)
	case err != nil:
		logger.ErrorContext(r.Context(), "trace request", "error", err)
		http.Error(w, "trace failed", http.StatusInternalServerError)
	default:
		writeJSON(w, r, logger, response.TraceOf(hops))
	}
}
