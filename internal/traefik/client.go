// Package traefik reads routing data from the Traefik API (read-only).
package traefik

import (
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

	"github.com/JeuJeus/graefik/internal/graph"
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
	apiURL, err := parseBaseURL(baseURL)
	if err != nil {
		return nil, err
	}
	if !hasTimeout(httpClient) {
		return nil, ErrMissingTimeout
	}
	return &Client{baseURL: apiURL, http: withoutRedirects(httpClient)}, nil
}

func hasTimeout(c *http.Client) bool {
	return c != nil && c.Timeout > 0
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
	var fetched []apiRouter
	for page := 1; page <= maxPages; page++ {
		routers, hasNext, err := c.fetchPage(ctx, page)
		if err != nil {
			return nil, fmt.Errorf("fetch routers page %d: %w", page, err)
		}
		fetched = append(fetched, routers...)
		if !hasNext {
			return toRouters(newestPerName(fetched)), nil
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
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.pageURL(page), nil)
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
	return routers, isNextPage(resp.Header, page), nil
}

func (c *Client) pageURL(page int) string {
	endpoint := c.baseURL.JoinPath("api/http/routers")
	endpoint.RawQuery = url.Values{
		"page":     {strconv.Itoa(page)},
		"per_page": {strconv.Itoa(pageSize)},
	}.Encode()
	return endpoint.String()
}

func isNextPage(header http.Header, page int) bool {
	return header.Get("X-Next-Page") == strconv.Itoa(page+1)
}

var errTrailingData = errors.New("unexpected trailing data")

// decodePage decodes one JSON array and requires that nothing but whitespace
// follows it. Reading up to EOF also lets the connection be reused.
func decodePage(body io.Reader) ([]apiRouter, error) {
	decoder := json.NewDecoder(body)
	var routers []apiRouter
	if err := decoder.Decode(&routers); err != nil {
		return nil, decodeError(err)
	}
	if err := requireEndOfInput(decoder); err != nil {
		return nil, decodeError(err)
	}
	return routers, nil
}

func requireEndOfInput(decoder *json.Decoder) error {
	_, err := decoder.Token()
	switch {
	case err == io.EOF:
		return nil
	case err != nil:
		return fmt.Errorf("after the JSON array: %w", err)
	default:
		return fmt.Errorf("after the JSON array: %w", errTrailingData)
	}
}

func decodeError(err error) error {
	if _, tooLarge := errors.AsType[*http.MaxBytesError](err); tooLarge {
		return fmt.Errorf("page above %d bytes: %w", maxPageBytes, ErrResponseTooLarge)
	}
	return fmt.Errorf("decode: %w", err)
}

// apiRouter is the subset of Traefik's router representation we use.
type apiRouter struct {
	Name        string    `json:"name"`
	Provider    string    `json:"provider"`
	Using       []string  `json:"using"` // effective entrypoints, defaults applied
	Middlewares []string  `json:"middlewares"`
	Service     string    `json:"service"`
	ParentRefs  []string  `json:"parentRefs"` // already qualified by Traefik
	Status      string    `json:"status"`
	Errors      []string  `json:"error"`
	Rule        string    `json:"rule"`
	Priority    int64     `json:"priority"`
	TLS         *struct{} `json:"tls"` // only whether it is set; its options aren't needed
}

func toRouters(routers []apiRouter) []graph.Router {
	return lo.Map(routers, func(r apiRouter, _ int) graph.Router { return toRouter(r) })
}

func toRouter(r apiRouter) graph.Router {
	return graph.Router{
		Name:        r.Name,
		EntryPoints: r.Using,
		Middlewares: qualifiedNames(r.Middlewares, r.Provider),
		Service:     qualifiedName(r.Service, r.Provider),
		Parents:     r.ParentRefs,
		Status:      toStatus(r.Status),
		Errors:      r.Errors,
		Rule:        r.Rule,
		Priority:    r.Priority,
		TLS:         r.TLS != nil,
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

func qualifiedNames(names []string, provider string) []string {
	return lo.Map(names, func(name string, _ int) string { return qualifiedName(name, provider) })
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
