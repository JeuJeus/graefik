package trace

import (
	"errors"
	"fmt"
	"net/url"
	"strings"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/rule"
)

// ErrInvalidURL reports a traced URL that isn't an absolute http(s) URL with a host.
var ErrInvalidURL = errors.New("invalid URL")

// RequestOf is the request Traefik's matchers see when a client requests
// rawURL on an entrypoint with the given options. It only parses rawURL,
// never requests it.
func RequestOf(rawURL string, options graph.RequestOptions) (rule.Request, error) {
	routed, err := routedRequestOf(rawURL, options)
	return routed.Request, err
}

// routedRequest is a request with the URL Traefik routes it by, whose path
// middlewares may still rewrite.
type routedRequest struct {
	rule.Request
	url url.URL
}

func routedRequestOf(rawURL string, options graph.RequestOptions) (routedRequest, error) {
	requestURL, err := parseHTTPURL(rawURL)
	if err != nil {
		return routedRequest{}, err
	}
	return arrivedAs(*requestURL, options), nil
}

// arrivedAs is the request for requestURL as the routers of an entrypoint
// with the given options see it.
func arrivedAs(requestURL url.URL, options graph.RequestOptions) routedRequest {
	routedURL := beforeRouting(requestURL, options)
	return routedRequest{
		Request: rule.Request{
			Host:  strings.ToLower(requestURL.Hostname()),
			Path:  routingPath(routedURL),
			Query: query(requestURL.RawQuery, options),
			TLS:   isTLSScheme(requestURL.Scheme),
		},
		url: routedURL,
	}
}

// parseHTTPURL parses rawURL as an absolute http(s) URL with a host. Errors
// don't repeat rawURL: it is untrusted.
func parseHTTPURL(rawURL string) (*url.URL, error) {
	requestURL, err := url.Parse(rawURL)
	switch {
	case err != nil:
		return nil, fmt.Errorf("malformed: %w", ErrInvalidURL)
	case requestURL.Scheme != "http" && !isTLSScheme(requestURL.Scheme):
		return nil, fmt.Errorf("scheme is not http or https: %w", ErrInvalidURL)
	case requestURL.Hostname() == "":
		return nil, fmt.Errorf("no host: %w", ErrInvalidURL)
	default:
		return requestURL, nil
	}
}

// beforeRouting is the URL after the entrypoint's path handling, in
// Traefik's order: normalized first, then sanitized.
func beforeRouting(requestURL url.URL, options graph.RequestOptions) url.URL {
	normalizedURL := normalized(sent(requestURL))
	if !options.SanitizePath {
		return normalizedURL
	}
	return sanitized(normalizedURL)
}

// query are the parameters after the entrypoint's semicolon handling
// (v3.8.1: http.AllowQuerySemicolons, or encodeQuerySemicolons when set).
func query(rawQuery string, options graph.RequestOptions) map[string][]string {
	semicolon := lo.Ternary(options.EncodeQuerySemicolons, "%3B", "&")
	// Invalid pairs are skipped, as by Traefik's matchers (url.URL.Query).
	parameters, _ := url.ParseQuery(strings.ReplaceAll(rawQuery, ";", semicolon))
	return parameters
}

// sent is the URL as a client sends it: never an empty path, no fragment.
func sent(requestURL url.URL) url.URL {
	if requestURL.Path == "" {
		requestURL.Path = "/"
	}
	requestURL.Fragment, requestURL.RawFragment = "", ""
	return requestURL
}

// normalized is Traefik's normalizePath (v3.8.1 pkg/server
// server_entrypoint_tcp.go): unreserved characters decoded, other escapes
// upper-cased, in the raw path only.
func normalized(requestURL url.URL) url.URL {
	if requestURL.RawPath != "" {
		requestURL.RawPath = mapEscapes(requestURL.RawPath, func(escape string, decoded byte) string {
			return lo.Ternary(isUnreserved(decoded), string(decoded), strings.ToUpper(escape))
		})
	}
	return requestURL
}

// sanitized is Traefik's sanitizePath (v3.8.1 pkg/server
// server_entrypoint_tcp.go): path parameters dropped from dot and empty
// segments, then dot segments and duplicate slashes removed.
func sanitized(requestURL url.URL) url.URL {
	if escapedPath := requestURL.EscapedPath(); strings.Contains(escapedPath, ";") {
		requestURL.RawPath = strings.Join(lo.Map(strings.Split(escapedPath, "/"), withoutPathParameter), "/")
		// The raw path was escaped by url.URL, so unescaping can't fail.
		requestURL.Path, _ = url.PathUnescape(requestURL.RawPath)
	}
	return *requestURL.JoinPath()
}

// withoutPathParameter drops the ";…" of a dot or empty segment, which
// backends stripping path parameters would resolve as one.
func withoutPathParameter(segment string, _ int) string {
	switch {
	case strings.HasPrefix(segment, "..;"):
		return ".."
	case strings.HasPrefix(segment, ".;"):
		return "."
	case strings.HasPrefix(segment, ";"):
		return ""
	default:
		return segment
	}
}

// routingPath is Traefik's withRoutingPath (v3.8.1 pkg/muxer/http mux.go):
// the escaped path with all but reserved characters decoded.
func routingPath(requestURL url.URL) string {
	return mapEscapes(requestURL.EscapedPath(), func(escape string, decoded byte) string {
		return lo.Ternary(isReserved(decoded), escape, string(decoded))
	})
}

// percentEscapeLength is the length of a percent-encoded octet: "%" and two
// hex digits (RFC 3986 section 2.1).
const percentEscapeLength = len("%XX")

// mapEscapes replaces each %XX escape in path by replace(escape, decoded byte).
// path is a valid escaped path (from url.URL), so every escape is complete.
func mapEscapes(path string, replace func(escape string, decoded byte) string) string {
	var mapped strings.Builder
	for i := 0; i < len(path); i++ {
		if path[i] != '%' || i+percentEscapeLength > len(path) {
			mapped.WriteByte(path[i])
			continue
		}
		escape := path[i : i+percentEscapeLength]
		decoded, _ := url.PathUnescape(escape)
		mapped.WriteString(replace(escape, decoded[0]))
		i += percentEscapeLength - 1 // the loop's i++ steps past the last digit
	}
	return mapped.String()
}

// isUnreserved: RFC 3986 section 2.3.
func isUnreserved(c byte) bool {
	return 'a' <= c && c <= 'z' || 'A' <= c && c <= 'Z' || '0' <= c && c <= '9' || strings.IndexByte("-._~", c) >= 0
}

// isReserved: RFC 3986 section 2.2, plus '%' (decoding it changes the meaning).
func isReserved(c byte) bool {
	return strings.IndexByte(":/?#[]@!$&'()*+,;=%", c) >= 0
}

// isTLSScheme reports whether a client uses TLS for a URL with that scheme.
func isTLSScheme(scheme string) bool {
	return scheme == "https"
}
