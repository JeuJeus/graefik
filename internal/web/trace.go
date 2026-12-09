package web

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

type traceResponse struct {
	Hops []hopResponse `json:"hops"`
}

type hopResponse struct {
	EntryPoint             string               `json:"entryPoint"`
	TLS                    bool                 `json:"tls,omitempty"`
	Outcome                string               `json:"outcome"`
	Candidates             []string             `json:"candidates,omitempty"`
	Tied                   []string             `json:"tied,omitempty"`
	PrecedenceOver         []string             `json:"precedenceOver,omitempty"`
	EntryPointMiddlewares  []string             `json:"entryPointMiddlewares,omitempty"`
	Routers                []routerStepResponse `json:"routers,omitempty"`
	RedirectedBy           string               `json:"redirectedBy,omitempty"`
	RejectedBy             string               `json:"rejectedBy,omitempty"`
	DeniedEncodedCharacter string               `json:"deniedEncodedCharacter,omitempty"`
	Service                string               `json:"service,omitempty"`
	Servers                []string             `json:"servers,omitempty"`
}

type routerStepResponse struct {
	Name        string   `json:"name"`
	Middlewares []string `json:"middlewares,omitempty"`
}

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
		ctx, cancel := context.WithTimeout(r.Context(), fetchTimeout)
		defer cancel()
		snapshot, err := shared.get(ctx)
		if err != nil {
			logger.ErrorContext(r.Context(), "fetch routing", "error", err)
			http.Error(w, "routing data unavailable", http.StatusBadGateway)
			return
		}
		writeTrace(w, r, logger, snapshot.Routing, entryPoint, rawURL)
	}
}

// writeTrace answers with the trace, or with a fixed message for bad input
// that never echoes the input back.
func writeTrace(w http.ResponseWriter, r *http.Request, logger *slog.Logger, routing graph.Routing, entryPoint, rawURL string) {
	hops, err := graph.TraceRequest(routing, entryPoint, rawURL)
	switch {
	case errors.Is(err, graph.ErrUnknownEntryPoint):
		http.Error(w, "unknown entrypoint", http.StatusBadRequest)
	case errors.Is(err, graph.ErrInvalidURL):
		http.Error(w, "invalid URL", http.StatusBadRequest)
	case err != nil:
		logger.ErrorContext(r.Context(), "trace request", "error", err)
		http.Error(w, "trace failed", http.StatusInternalServerError)
	default:
		writeJSON(w, r, logger, traceResponse{Hops: lo.Map(hops, func(h graph.Trace, _ int) hopResponse { return toHopResponse(h) })})
	}
}

func toHopResponse(h graph.Trace) hopResponse {
	return hopResponse{
		EntryPoint: h.EntryPoint, TLS: h.TLS, Outcome: string(h.Outcome),
		Candidates: h.Candidates, Tied: h.Tied, PrecedenceOver: h.PrecedenceOver,
		EntryPointMiddlewares: h.EntryPointMiddlewares,
		Routers: lo.Map(h.Routers, func(step graph.RouterStep, _ int) routerStepResponse {
			return routerStepResponse{Name: step.Name, Middlewares: step.Middlewares}
		}),
		RedirectedBy: h.RedirectedBy, RejectedBy: h.RejectedBy, DeniedEncodedCharacter: h.DeniedEncodedCharacter,
		Service: h.Service, Servers: h.Servers,
	}
}

func writeJSON(w http.ResponseWriter, r *http.Request, logger *slog.Logger, response any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(response); err != nil {
		// Headers are sent already; all we can do is record it.
		logger.WarnContext(r.Context(), "write response", "error", err)
	}
}
