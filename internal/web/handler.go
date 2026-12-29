// Package web serves the routing graph over HTTP.
package web

import (
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/response"
)

// Snapshot is Traefik's routing at one moment and the graph built from it.
type Snapshot struct {
	Routing graph.Routing
	Graph   graph.Graph
}

// Source supplies the current snapshot.
type Source func(context.Context) (Snapshot, error)

// Options configure the handler.
type Options struct {
	// FetchTimeout bounds how long one request may spend getting the graph.
	FetchTimeout time.Duration
	// AllowedHosts are the host names (without port) requests may be addressed to.
	AllowedHosts []string
	// Version is the version the binary was built as: a release tag, or dev.
	Version string
}

// NewHandler returns the HTTP handler of the application.
func NewHandler(source Source, logger *slog.Logger, opts Options) http.Handler {
	shared := &sharedSource{source: source, timeout: opts.FetchTimeout, logger: logger}
	mux := http.NewServeMux()
	mux.Handle("GET /api/graph", graphHandler(shared, logger, opts.FetchTimeout))
	mux.Handle("GET /api/trace", traceHandler(shared, logger, opts.FetchTimeout))
	mux.Handle("GET /api/version", versionHandler(opts.Version, logger))
	registerUI(mux)
	return withSecurityHeaders(withRequestLog(logger, withAllowedHosts(opts.AllowedHosts, logger, mux)))
}

// graphHandler serves the routing graph as JSON. One deadline covers the whole
// fetch (possibly many Traefik pages), so a slow Traefik ends in a 502 instead
// of a dropped connection.
func graphHandler(shared *sharedSource, logger *slog.Logger, fetchTimeout time.Duration) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if snapshot, isFetched := snapshotOrBadGateway(w, r, shared, logger, fetchTimeout); isFetched {
			writeJSON(w, r, logger, response.GraphOf(snapshot.Graph))
		}
	}
}

// versionHandler serves the version the binary was built as, so the UI can say it.
func versionHandler(version string, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, r, logger, struct {
			Version string `json:"version"`
		}{version})
	}
}

// snapshotOrBadGateway is the routing fetched within fetchTimeout, or false
// once it has answered 502.
func snapshotOrBadGateway(w http.ResponseWriter, r *http.Request, shared *sharedSource, logger *slog.Logger, fetchTimeout time.Duration) (Snapshot, bool) {
	ctx, cancel := context.WithTimeout(r.Context(), fetchTimeout)
	defer cancel()
	snapshot, err := shared.get(ctx)
	if err != nil {
		// Details (hostnames, ports) stay in the server log.
		logger.ErrorContext(r.Context(), "fetch routing", "error", err)
		http.Error(w, "routing data unavailable", http.StatusBadGateway)
		return Snapshot{}, false
	}
	return snapshot, true
}

// withAllowedHosts rejects requests addressed to any other host name. Binding
// to localhost is not enough: via DNS rebinding a web page the operator visits
// can make the browser send it requests and read the answers. The log names
// the refused host, the one to add when a reverse proxy uses it, and nothing
// else of the request.
func withAllowedHosts(allowed []string, logger *slog.Logger, next http.Handler) http.Handler {
	allowedHosts := lo.Keyify(lo.Map(allowed, func(h string, _ int) string { return strings.ToLower(h) }))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := hostname(r.Host)
		if _, isAllowed := allowedHosts[host]; !isAllowed {
			logger.WarnContext(r.Context(), "host not allowed", slog.String("host", atMostDNSNameLength(host)))
			http.Error(w, "host not allowed", http.StatusMisdirectedRequest)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// maxDNSNameLength is the longest host name DNS allows.
const maxDNSNameLength = 253

// atMostDNSNameLength cuts host to what a real host name can be, so a client
// sending a Host of up to the header limit can't write lines that long.
func atMostDNSNameLength(host string) string {
	return host[:min(len(host), maxDNSNameLength)]
}

// hostname strips the port and IPv6 brackets: "[::1]:9000" -> "::1".
func hostname(hostport string) string {
	host, _, err := net.SplitHostPort(hostport)
	if err != nil {
		host = hostport // no port
	}
	return strings.ToLower(strings.Trim(host, "[]"))
}

// withSecurityHeaders sets headers on every response, errors included
// (docs/threat-model.md): nothing loads unless allowed, and only from our own
// origin (no inline or foreign scripts); no framing, MIME sniffing, referrer,
// cross-origin window or resource access, powerful browser features, or
// caching of routing topology.
func withSecurityHeaders(next http.Handler) http.Handler {
	headers := map[string]string{
		"Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; " +
			"object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
		"X-Content-Type-Options":       "nosniff",
		"Referrer-Policy":              "no-referrer",
		"Cache-Control":                "no-store",
		"Cross-Origin-Opener-Policy":   "same-origin",
		"Cross-Origin-Resource-Policy": "same-origin",
		"Permissions-Policy":           "camera=(), microphone=(), geolocation=(), usb=(), payment=(), display-capture=()",
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for name, value := range headers {
			w.Header().Set(name, value)
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, r *http.Request, logger *slog.Logger, response any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(response); err != nil {
		// Headers are sent already; all we can do is record it.
		logger.WarnContext(r.Context(), "write response", "error", err)
	}
}
