// Package traefik reads routing data from the Traefik API (read-only).
package traefik

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/samber/lo"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
)

// pageSize is the routers per page we ask for (Traefik's default is 100): fewer,
// larger pages mean fewer sequential round trips.
const pageSize = 1000

// maxPages bounds pagination (up to 100,000 routers), so a misbehaving server
// cannot keep us fetching forever.
const maxPages = 100

// maxPageBytes bounds one response page (1000 routers are typically a few MiB).
const maxPageBytes = 16 << 20

// ErrTooManyPages reports that Traefik kept announcing further pages beyond our limit.
var ErrTooManyPages = errors.New("too many pages")

// ErrResponseTooLarge reports a Traefik response page above our size limit.
var ErrResponseTooLarge = errors.New("response too large")

// ErrInvalidBaseURL reports a Traefik API base URL we refuse to use.
var ErrInvalidBaseURL = errors.New("invalid Traefik API base URL")

// ErrMissingTimeout reports an HTTP client that could wait for Traefik forever.
var ErrMissingTimeout = errors.New("HTTP client needs a timeout")

// Client reads from one Traefik API, fixed at construction (never from user input).
type Client struct {
	baseURL *url.URL
	http    *http.Client
}

// NewClient returns a client for the Traefik API at baseURL, which must be an
// absolute http(s) URL without credentials (HTTP errors would log them).
// httpClient must have a timeout, so a hanging Traefik cannot block us forever.
func NewClient(baseURL string, httpClient *http.Client) (*Client, error) {
	u, err := parseBaseURL(baseURL)
	if err != nil {
		return nil, err
	}
	if httpClient == nil || httpClient.Timeout <= 0 {
		return nil, ErrMissingTimeout
	}
	return &Client{baseURL: u, http: withoutRedirects(httpClient)}, nil
}

// withoutRedirects returns a copy of c that hands 3xx responses back instead of
// following them, so a redirect cannot lead us away from the configured API.
func withoutRedirects(c *http.Client) *http.Client {
	noRedirects := *c
	noRedirects.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &noRedirects
}

// parseBaseURL never puts the URL into its errors: it may contain secrets.
func parseBaseURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	switch {
	case err != nil:
		return nil, fmt.Errorf("%w: not a URL", ErrInvalidBaseURL)
	case u.Scheme != "http" && u.Scheme != "https":
		return nil, fmt.Errorf("%w: scheme must be http or https", ErrInvalidBaseURL)
	case u.Host == "":
		return nil, fmt.Errorf("%w: missing host", ErrInvalidBaseURL)
	case u.User != nil:
		return nil, fmt.Errorf("%w: credentials are not allowed in the URL", ErrInvalidBaseURL)
	}
	return u, nil
}

// Routers returns all HTTP routers Traefik knows about, following pagination.
func (c *Client) Routers(ctx context.Context) ([]graph.Router, error) {
	var all []apiRouter
	for page := 1; page <= maxPages; page++ {
		routers, hasNext, err := c.fetchPage(ctx, page)
		if err != nil {
			return nil, fmt.Errorf("fetch routers page %d: %w", page, err)
		}
		all = append(all, routers...)
		if !hasNext {
			return lo.Map(newestPerName(all), func(r apiRouter, _ int) graph.Router { return toRouter(r) }), nil
		}
	}
	return nil, fmt.Errorf("fetch routers: more than %d pages: %w", maxPages, ErrTooManyPages)
}

// newestPerName keeps one router per name: Traefik's config may change between
// pages and repeat a router, and the later page holds the newer copy. Routers
// stay in the order their names first appeared.
func newestPerName(routers []apiRouter) []apiRouter {
	newest := lo.KeyBy(routers, func(r apiRouter) string { return r.Name })
	names := lo.Uniq(lo.Map(routers, func(r apiRouter, _ int) string { return r.Name }))
	return lo.Map(names, func(name string, _ int) apiRouter { return newest[name] })
}

// fetchPage reads one page of routers. hasNext is true only if Traefik names
// the following page, so a misbehaving server cannot send us backwards.
func (c *Client) fetchPage(ctx context.Context, page int) (routers []apiRouter, hasNext bool, err error) {
	endpoint := c.baseURL.JoinPath("api/http/routers")
	endpoint.RawQuery = url.Values{
		"page":     {strconv.Itoa(page)},
		"per_page": {strconv.Itoa(pageSize)},
	}.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint.String(), nil)
	if err != nil {
		return nil, false, fmt.Errorf("build request: %w", err)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, false, fmt.Errorf("unexpected HTTP status %d", resp.StatusCode)
	}

	routers, err = decodePage(http.MaxBytesReader(nil, resp.Body, maxPageBytes))
	if err != nil {
		return nil, false, err
	}
	return routers, resp.Header.Get("X-Next-Page") == strconv.Itoa(page+1), nil
}

var errTrailingData = errors.New("unexpected trailing data")

// decodePage decodes one JSON array and requires that nothing but whitespace
// follows it. Reading up to EOF also lets the connection be reused.
func decodePage(body io.Reader) ([]apiRouter, error) {
	dec := json.NewDecoder(body)
	var routers []apiRouter
	err := dec.Decode(&routers)
	if err == nil {
		if _, next := dec.Token(); next != io.EOF {
			err = fmt.Errorf("after the JSON array: %w", cmp.Or(next, errTrailingData))
		}
	}
	if _, tooLarge := errors.AsType[*http.MaxBytesError](err); tooLarge {
		return nil, fmt.Errorf("page above %d bytes: %w", maxPageBytes, ErrResponseTooLarge)
	}
	if err != nil {
		return nil, fmt.Errorf("decode: %w", err)
	}
	return routers, nil
}

// apiRouter is the subset of Traefik's router representation we use.
type apiRouter struct {
	Name        string   `json:"name"`
	Provider    string   `json:"provider"`
	Using       []string `json:"using"` // effective entrypoints, defaults applied
	Middlewares []string `json:"middlewares"`
	Service     string   `json:"service"`
	ParentRefs  []string `json:"parentRefs"` // already qualified by Traefik
	Status      string   `json:"status"`
	Errors      []string `json:"error"`
}

func toRouter(r apiRouter) graph.Router {
	return graph.Router{
		Name:        r.Name,
		EntryPoints: r.Using,
		Middlewares: lo.Map(r.Middlewares, func(m string, _ int) string { return qualifiedName(m, r.Provider) }),
		Service:     qualifiedName(r.Service, r.Provider),
		Parents:     r.ParentRefs,
		Status:      toStatus(r.Status),
		Errors:      r.Errors,
	}
}

// toStatus maps Traefik's status text onto the graph's fixed set of values.
func toStatus(status string) graph.Status {
	switch s := graph.Status(status); s {
	case graph.StatusEnabled, graph.StatusWarning, graph.StatusDisabled:
		return s
	default:
		return graph.StatusUnknown
	}
}

// qualifiedName mirrors Traefik's GetQualifiedName: names without "@provider"
// belong to the referencing router's provider. An empty name (a router without
// service) stays empty.
func qualifiedName(name, provider string) string {
	if name == "" || strings.Contains(name, "@") {
		return name
	}
	return name + "@" + provider
}
