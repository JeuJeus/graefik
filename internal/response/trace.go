package response

import (
	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/trace"
)

// Trace is the JSON form of a trace.
type Trace struct {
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
	Router      string   `json:"router"` // the router's node id
	Middlewares []string `json:"middlewares,omitempty"`
}

func toHopResponse(h trace.Trace, _ int) hopResponse {
	return hopResponse{
		EntryPoint: entryPointID(h.EntryPoint), TLS: h.TLS, Outcome: string(h.Outcome),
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
