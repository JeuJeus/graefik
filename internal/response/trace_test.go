package response_test

import (
	"testing"

	"github.com/JeuJeus/graefik/internal/response"
	"github.com/JeuJeus/graefik/internal/trace"
)

func TestTraceOf_RoutedHop_IsInJSON(t *testing.T) {
	hops := []trace.Trace{{
		EntryPoint: "web", Outcome: trace.OutcomeRouted,
		Routers: []trace.RouterStep{{Name: "app@file", Middlewares: []string{"headers@file"}}},
		Service: "app@file", Servers: []string{"http://10.0.0.1:80"},
	}}

	want := `{"hops":[{"entryPoint":"entrypoint:web","outcome":"routed",` +
		`"routers":[{"router":"router:app@file","middlewares":["headers@file"]}],` +
		`"service":"service:app@file","servers":["http://10.0.0.1:80"]}]}`
	assertJSON(t, response.TraceOf(hops), want)
}
