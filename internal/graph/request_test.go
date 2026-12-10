package graph_test

import (
	"errors"
	"maps"
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/rule"
)

// defaultOptions are Traefik's entrypoint defaults: sanitizePath on,
// encodeQuerySemicolons off.
func defaultOptions() graph.RequestOptions { return graph.RequestOptions{SanitizePath: true} }

func TestRequestOf_HostIsCanonicalAndQueryDecoded(t *testing.T) {
	got := mustRequestOf(t, "https://App.Example:8443/api?lang=en&lang=de&q=a%20b", defaultOptions())

	assertRequest(t, got, rule.Request{
		Host: "app.example", Path: "/api",
		Query: map[string][]string{"lang": {"en", "de"}, "q": {"a b"}},
	})
}

func mustRequestOf(t *testing.T, rawURL string, options graph.RequestOptions) rule.Request {
	t.Helper()
	req, err := graph.RequestOf(rawURL, options)
	if err != nil {
		t.Fatalf("RequestOf(%q): %v", rawURL, err)
	}
	return req
}

func assertRequest(t *testing.T, got, want rule.Request) {
	t.Helper()
	if got.Host != want.Host || got.Path != want.Path || !maps.EqualFunc(got.Query, want.Query, slices.Equal) {
		t.Errorf("request = %+v, want %+v", got, want)
	}
}

// Traefik decodes all but reserved percent-encoded characters for routing
// (v3.8.1 normalizePath, withRoutingPath), so PathPrefix(`/admin`) also sees
// /%61dmin, while an encoded slash stays one.
func TestRequestOf_RoutingPath(t *testing.T) {
	for _, test := range []struct{ desc, url, want string }{
		{"encoded unreserved character", "https://a.example/%61dmin", "/admin"},
		{"encoded space", "https://a.example/foo%20bar", "/foo bar"},
		{"encoded reserved character, lower-case hex", "https://a.example/a%2fb", "/a%2Fb"},
		{"no path", "https://a.example", "/"},
		{"fragment, never sent by clients", "https://a.example/a#/admin", "/a"},
	} {
		t.Run(test.desc, func(t *testing.T) {
			if got := mustRequestOf(t, test.url, defaultOptions()).Path; got != test.want {
				t.Errorf("path = %q, want %q", got, test.want)
			}
		})
	}
}

// With sanitizePath (Traefik's default) /x/../admin is routed as /admin:
// a rule guarding /admin must still see it (v3.8.1 sanitizePath).
func TestRequestOf_SanitizedPath(t *testing.T) {
	for _, test := range []struct{ desc, url, want string }{
		{"dot-dot segment", "https://a.example/x/../admin", "/admin"},
		{"encoded dot-dot segment", "https://a.example/x/%2e%2E/admin", "/admin"},
		{"dot segment", "https://a.example/./admin", "/admin"},
		{"duplicate slashes", "https://a.example//admin", "/admin"},
		{"dot-dot segment with path parameter", "https://a.example/x/..;jsessionid=1/admin", "/admin"},
		{"trailing slash kept", "https://a.example/admin/", "/admin/"},
	} {
		t.Run(test.desc, func(t *testing.T) {
			if got := mustRequestOf(t, test.url, defaultOptions()).Path; got != test.want {
				t.Errorf("path = %q, want %q", got, test.want)
			}
		})
	}
}

func TestRequestOf_SanitizePathOff_KeepsDotSegments(t *testing.T) {
	got := mustRequestOf(t, "https://a.example/x/../admin", graph.RequestOptions{SanitizePath: false})

	if got.Path != "/x/../admin" {
		t.Errorf("path = %q, want /x/../admin", got.Path)
	}
}

// v3.8.1 wraps the entrypoint in http.AllowQuerySemicolons unless
// encodeQuerySemicolons is set, which encodes them instead.
func TestRequestOf_QuerySemicolons(t *testing.T) {
	for _, test := range []struct {
		desc    string
		options graph.RequestOptions
		want    map[string][]string
	}{
		{"separate parameters by default", defaultOptions(), map[string][]string{"a": {"1"}, "b": {"2"}}},
		{"part of the value when encoded", graph.RequestOptions{SanitizePath: true, EncodeQuerySemicolons: true}, map[string][]string{"a": {"1;b=2"}}},
	} {
		t.Run(test.desc, func(t *testing.T) {
			got := mustRequestOf(t, "https://a.example/?a=1;b=2", test.options)

			assertRequest(t, got, rule.Request{Host: "a.example", Path: "/", Query: test.want})
		})
	}
}

func TestRequestOf_NotAnHTTPURLWithHost_IsInvalid(t *testing.T) {
	for _, rawURL := range []string{
		"https://a.example/%zz", "/admin", "https:///admin", "ftp://a.example/", "javascript:alert(1)", "",
	} {
		t.Run(rawURL, func(t *testing.T) {
			if _, err := graph.RequestOf(rawURL, defaultOptions()); !errors.Is(err, graph.ErrInvalidURL) {
				t.Errorf("RequestOf(%q) error = %v, want ErrInvalidURL", rawURL, err)
			}
		})
	}
}
