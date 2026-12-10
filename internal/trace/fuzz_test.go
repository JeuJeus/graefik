package trace_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/trace"
)

// Traced URLs are untrusted: RequestOf must never panic, fail only with
// ErrInvalidURL, and otherwise route a path starting with "/".
func FuzzRequestOf(f *testing.F) {
	for _, seed := range []string{
		"https://a.example/x/..;p/%2e%2E/%61dmin?a=1;b=2#f",
		"http://[::1]:80/a%2fb%25",
		"https://a.example//./%",
		"https:///x",
	} {
		f.Add(seed, true, false)
	}
	f.Fuzz(func(t *testing.T, rawURL string, sanitizePath, encodeQuerySemicolons bool) {
		options := graph.RequestOptions{SanitizePath: sanitizePath, EncodeQuerySemicolons: encodeQuerySemicolons}
		req, err := trace.RequestOf(rawURL, options)
		if err != nil && !errors.Is(err, trace.ErrInvalidURL) {
			t.Errorf("RequestOf(%q) error = %v, want ErrInvalidURL", rawURL, err)
		}
		if err == nil && !strings.HasPrefix(req.Path, "/") {
			t.Errorf("RequestOf(%q).Path = %q, want a leading /", rawURL, req.Path)
		}
	})
}
