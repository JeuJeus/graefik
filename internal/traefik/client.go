// Package traefik reads routing data from the Traefik API (read-only).
package traefik

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

// pageSize is the items per page we ask for (Traefik's default is 100): fewer,
// larger pages mean fewer sequential round trips.
const pageSize = 1000

// maxPages bounds pagination (up to 100,000 items per list), so a misbehaving server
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
	return fetchAs[wire.Router](ctx, c, "api/http/routers", "routers")
}

// fetchAs is every item of a paginated Traefik list, each converted.
func fetchAs[T wire.Item[U], U any](ctx context.Context, c *Client, path, what string) ([]U, error) {
	items, err := fetchAll[T](ctx, c, path, what)
	if err != nil {
		return nil, err
	}
	return lo.Map(items, func(item T, _ int) U { return item.ToGraph() }), nil
}

// fetchAll reads every page of the list at path; what names the list in errors.
func fetchAll[T interface{ Key() string }](ctx context.Context, c *Client, path, what string) ([]T, error) {
	var fetched []T
	for page := 1; page <= maxPages; page++ {
		items, hasNext, err := fetchPage[T](ctx, c, path, page)
		if err != nil {
			return nil, fmt.Errorf("fetch %s page %d: %w", what, page, err)
		}
		fetched = append(fetched, items...)
		if !hasNext {
			return wire.NewestPerName(fetched), nil
		}
	}
	return nil, fmt.Errorf("fetch %s: more than %d pages: %w", what, maxPages, ErrTooManyPages)
}

// fetchPage reads one page of the list at path. hasNext is true only if
// Traefik names the following page, so a misbehaving server cannot send us backwards.
func fetchPage[T any](ctx context.Context, c *Client, path string, page int) (items []T, hasNext bool, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.pageURL(path, page), nil)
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

	items, err = decodePage[T](resp.Body)
	if err != nil {
		return nil, false, err
	}
	return items, isNextPage(resp.Header, page), nil
}

func (c *Client) pageURL(path string, page int) string {
	endpoint := c.baseURL.JoinPath(path)
	endpoint.RawQuery = url.Values{
		"page":     {strconv.Itoa(page)},
		"per_page": {strconv.Itoa(pageSize)},
	}.Encode()
	return endpoint.String()
}

func isNextPage(header http.Header, page int) bool {
	return header.Get("X-Next-Page") == strconv.Itoa(page+1)
}

// decodePage decodes one page: a JSON array and nothing after it.
func decodePage[T any](body io.Reader) ([]T, error) {
	items, err := wire.DecodeJSON[[]T](body, maxPageBytes)
	if errors.Is(err, wire.ErrTooLarge) {
		return nil, fmt.Errorf("page above %d bytes: %w", maxPageBytes, ErrResponseTooLarge)
	}
	return items, err
}

// Snapshot returns the four lists as the API serves them, for a snapshot file.
func (c *Client) Snapshot(ctx context.Context, publicEntryPoints []string) (wire.Snapshot, error) {
	routers, routersErr := fetchAll[wire.Router](ctx, c, "api/http/routers", "routers")
	if routersErr != nil {
		return wire.Snapshot{}, routersErr
	}
	entryPoints, entryPointsErr := fetchAll[wire.EntryPoint](ctx, c, "api/entrypoints", "entrypoints")
	if entryPointsErr != nil {
		return wire.Snapshot{}, entryPointsErr
	}
	middlewares, middlewaresErr := fetchAll[wire.Middleware](ctx, c, "api/http/middlewares", "middlewares")
	if middlewaresErr != nil {
		return wire.Snapshot{}, middlewaresErr
	}
	services, servicesErr := fetchAll[wire.Service](ctx, c, "api/http/services", "services")
	if servicesErr != nil {
		return wire.Snapshot{}, servicesErr
	}
	return wire.Snapshot{
		Routers: routers, EntryPoints: entryPoints, Middlewares: middlewares, Services: services,
		PublicEntryPoints: publicEntryPoints,
	}, nil
}
