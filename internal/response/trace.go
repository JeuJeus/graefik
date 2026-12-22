package response

import (
	"errors"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/trace"
)

// Trace is the JSON form of a trace.
type Trace struct {
	Hops []hopResponse `json:"hops"`
}

// hopResponse is the way through one entrypoint the request passes.
type hopResponse struct {
	EntryPoint string        `json:"entryPoint"`
	TLS        bool          `json:"tls,omitempty"`
	Outcome    trace.Outcome `json:"outcome"`
	// Candidates are tried before one of Routers, whose rules a URL can't decide.
	Candidates []string `json:"candidates,omitempty"`
	// Tied are the matching routers Traefik tries in undefined order: ambiguous.
	Tied []string `json:"tied,omitempty"`
	// PrecedenceOver may match too, ordered after Routers only by the assumed
	// providers.precedence.
	PrecedenceOver        []string `json:"precedenceOver,omitempty"`
	EntryPointMiddlewares []string `json:"entryPointMiddlewares,omitempty"`
	// Routers are the routers passed, outermost parent first.
	Routers                []routerStepResponse `json:"routers,omitempty"`
	RedirectedBy           string               `json:"redirectedBy,omitempty"`
	RejectedBy             string               `json:"rejectedBy,omitempty"`
	DeniedEncodedCharacter string               `json:"deniedEncodedCharacter,omitempty"`
	Service                string               `json:"service,omitempty"`
	Servers                []string             `json:"servers,omitempty"`
}

type routerStepResponse struct {
	Router      string   `json:"router"` // the router's node id
	Middlewares []string `json:"middlewares,omitempty"`
}

func toHopResponse(h trace.Trace, _ int) hopResponse {
	return hopResponse{
		EntryPoint: entryPointID(h.EntryPoint), TLS: h.TLS, Outcome: h.Outcome,
		Candidates: lo.Map(h.Candidates, routerIDAt), Tied: lo.Map(h.Tied, routerIDAt), PrecedenceOver: lo.Map(h.PrecedenceOver, routerIDAt),
		EntryPointMiddlewares: h.EntryPointMiddlewares,
		Routers: lo.Map(h.Routers, func(step trace.RouterStep, _ int) routerStepResponse {
			return routerStepResponse{Router: routerID(step.Name), Middlewares: step.Middlewares}
		}),
		RedirectedBy: h.RedirectedBy, RejectedBy: h.RejectedBy, DeniedEncodedCharacter: h.DeniedEncodedCharacter,
		Service: serviceID(h.Service), Servers: h.Servers,
	}
}

// TraceOf is the JSON form of a trace's hops.
func TraceOf(hops []trace.Trace) Trace {
	return Trace{Hops: lo.Map(hops, toHopResponse)}
}

// StatusBadRequest is HTTP's 400, spelled out so that nothing here imports
// net/http, which the browser build cannot afford.
const StatusBadRequest = 400

// TraceRefusal is the status and fixed message for a trace that failed on
// bad input. It never echoes the input back. ok is false for any other error,
// which is the server's to report.
func TraceRefusal(err error) (status int, message string, ok bool) {
	switch {
	case errors.Is(err, trace.ErrUnknownEntryPoint):
		return StatusBadRequest, "unknown entrypoint", true
	case errors.Is(err, trace.ErrURLTooLong):
		return StatusBadRequest, "URL too long", true
	case errors.Is(err, trace.ErrInvalidURL):
		return StatusBadRequest, "invalid URL", true
	default:
		return 0, "", false
	}
}
