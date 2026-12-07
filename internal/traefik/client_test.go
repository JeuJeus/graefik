package traefik_test

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
	"github.com/JeuJeus/traefik-routing-graph/internal/traefik"
)

func TestRouters_SinglePage_ReturnsRoutersWithEffectiveEntryPoints(t *testing.T) {
	server := fakeTraefik(t, `[{
		"name": "web@docker",
		"provider": "docker",
		"entryPoints": ["web"],
		"using": ["web", "websecure"],
		"service": "app@docker",
		"status": "enabled"
	}]`)

	got, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}

	want := []graph.Router{{
		Name:        "web@docker",
		EntryPoints: []string{"web", "websecure"},
		Service:     "app@docker",
		Status:      graph.StatusEnabled,
	}}
	assertRouters(t, got, want)
}

// Traefik qualifies names without "@provider" with the router's own provider.
func TestRouters_UnqualifiedNames_AreQualifiedWithRouterProvider(t *testing.T) {
	server := fakeTraefik(t, `[{
		"name": "api-v1@myprovider",
		"provider": "myprovider",
		"middlewares": ["strip", "auth@file"],
		"service": "v1",
		"parentRefs": ["api@file"],
		"status": "disabled",
		"error": ["some error"]
	}]`)

	got, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}

	want := []graph.Router{{
		Name:        "api-v1@myprovider",
		Middlewares: []string{"strip@myprovider", "auth@file"},
		Service:     "v1@myprovider",
		Parents:     []string{"api@file"},
		Status:      graph.StatusDisabled,
		Errors:      []string{"some error"},
	}}
	assertRouters(t, got, want)
}

func TestRouters_ParentRouterWithoutService_KeepsServiceEmpty(t *testing.T) {
	server := fakeTraefik(t, `[{"name": "api@myprovider", "provider": "myprovider", "using": ["websecure"]}]`)

	got, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}

	assertRouters(t, got, []graph.Router{{Name: "api@myprovider", EntryPoints: []string{"websecure"}}})
}

func TestRouters_NonOKStatus_ReturnsError(t *testing.T) {
	server := routersServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`[]`))
	})

	_, err := newClient(t, server).Routers(t.Context())

	if err == nil {
		t.Fatal("Routers: want error for HTTP 503, got nil")
	}
}

// assertRouters compares field by field; nil and empty slices are equal.
func assertRouters(t *testing.T, got, want []graph.Router) {
	t.Helper()
	equal := func(a, b graph.Router) bool {
		return a.Name == b.Name && a.Service == b.Service && a.Status == b.Status &&
			slices.Equal(a.EntryPoints, b.EntryPoints) && slices.Equal(a.Middlewares, b.Middlewares) &&
			slices.Equal(a.Parents, b.Parents) && slices.Equal(a.Errors, b.Errors)
	}
	if !slices.EqualFunc(got, want, equal) {
		t.Errorf("routers = %+v, want %+v", got, want)
	}
}

// fakeTraefik serves body as the only page of GET /api/http/routers.
func fakeTraefik(t *testing.T, body string) *httptest.Server {
	t.Helper()
	return routersServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-Next-Page", "1")
		_, _ = w.Write([]byte(body))
	})
}

// routersServer fakes Traefik's GET /api/http/routers with handle.
func routersServer(t *testing.T, handle http.HandlerFunc) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/api/http/routers" {
			t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		handle(w, r)
	}))
	t.Cleanup(server.Close)
	return server
}

func newClient(t *testing.T, server *httptest.Server) *traefik.Client {
	t.Helper()
	client, err := traefik.NewClient(server.URL, server.Client())
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}
	return client
}
