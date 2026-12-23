//go:build e2e

package e2e_test

import (
	"slices"
	"testing"
)

// graphJSON mirrors the public JSON contract of GET /api/graph; the test treats
// the app as a black box and does not import its packages.
type graphJSON struct {
	Nodes        []nodeJSON        `json:"nodes"`
	Edges        []edgeJSON        `json:"edges"`
	Middlewares  []middlewareJSON  `json:"middlewares"`
	RouterOrders []routerOrderJSON `json:"routerOrders"`
	ChildOrders  []childOrderJSON  `json:"childOrders"`
	Findings     []findingJSON     `json:"findings"`
}

type childOrderJSON struct {
	Parent  string   `json:"parent"`
	Routers []string `json:"routers"`
}

type findingJSON struct {
	Check  string   `json:"check"`
	Level  string   `json:"level"`
	Node   string   `json:"node"`
	Router string   `json:"router"`
	Hosts  []string `json:"hosts"`
	Title  string   `json:"title"`
	Detail string   `json:"detail"`
}

type routerOrderJSON struct {
	EntryPoint string    `json:"entryPoint"`
	TLS        bool      `json:"tls"`
	Routers    []string  `json:"routers"`
	Ties       []tieJSON `json:"ties"`
	// PrecedenceTies are decided by the assumed default providers.precedence.
	PrecedenceTies []tieJSON `json:"precedenceTies"`
}

type tieJSON struct {
	First  string `json:"first"`
	Second string `json:"second"`
}

type middlewareJSON struct {
	Name         string   `json:"name"`
	Type         string   `json:"type"`
	Status       string   `json:"status"`
	SourceRanges []string `json:"sourceRanges"`
	Chain        []string `json:"chain"`
	Role         string   `json:"role"`
}

type nodeJSON struct {
	ID          string   `json:"id"`
	Middlewares []string `json:"middlewares"`
	// EntryPointMiddlewares counts the leading Middlewares the entrypoint prepends.
	EntryPointMiddlewares int       `json:"entryPointMiddlewares"`
	Status                string    `json:"status"`
	Errors                []string  `json:"errors"`
	Rule                  string    `json:"rule"`
	RuleError             string    `json:"ruleError"`
	Hosts                 []string  `json:"hosts"`
	HostPatterns          []string  `json:"hostPatterns"`
	AnyHost               bool      `json:"anyHost"`
	Paths                 []string  `json:"paths"`
	AnyPath               bool      `json:"anyPath"`
	Ways                  []wayJSON `json:"ways"`
	EntryPointRedirect    bool      `json:"entryPointRedirect"`
	Priority              string    `json:"priority"`
	TLS                   bool      `json:"tls"`
	Address               string    `json:"address"`
	RedirectTo            string    `json:"redirectTo"`
	Zone                  string    `json:"zone"`
	ZoneSource            string    `json:"zoneSource"`
	Servers               []string  `json:"servers"`
	Placeholder           bool      `json:"placeholder"`
}

type edgeJSON struct {
	From string `json:"from"`
	To   string `json:"to"`
}

type wayJSON struct {
	EntryPoint string `json:"entryPoint"`
	Guard      string `json:"guard"`
}

// traceJSON mirrors GET /api/trace.
type traceJSON struct {
	Hops []hopJSON `json:"hops"`
}

type hopJSON struct {
	EntryPoint     string           `json:"entryPoint"`
	Outcome        string           `json:"outcome"`
	PrecedenceOver []string         `json:"precedenceOver"`
	Routers        []routerStepJSON `json:"routers"`
}

type routerStepJSON struct {
	Router string `json:"router"`
}

func node(t *testing.T, g graphJSON, id string) nodeJSON {
	t.Helper()
	i := slices.IndexFunc(g.Nodes, func(n nodeJSON) bool { return n.ID == id })
	if i < 0 {
		t.Fatalf("node %s missing", id)
	}
	return g.Nodes[i]
}
