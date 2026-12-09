package graph

import (
	"net/url"
	"strings"

	"github.com/samber/lo"
)

// rewrittenBy is request after the middlewares of chain rewrote its path, in
// chain order; the routing path follows the rewritten URL. A middleware that
// rejects the request instead is named.
func (request routedRequest) rewrittenBy(chain []string, listed []Middleware) (routedRequest, string) {
	byName := lo.KeyBy(listed, func(m Middleware) string { return m.Name })
	for _, name := range chain {
		rewrittenURL, isClean := rewritten(request.url, byName[name])
		if !isClean {
			return request, name
		}
		request.url = rewrittenURL
	}
	request.Path = routingPath(request.url)
	return request, ""
}

// rewritten is requestURL after m rewrote its path, as Traefik's middleware
// of m's type does (v3.8.1 pkg/middlewares), and whether the result is clean:
// Traefik answers 400 instead of passing on a path its cleaning would change.
func rewritten(requestURL url.URL, m Middleware) (url.URL, bool) {
	switch m.Type {
	case "stripprefix":
		stripped := prefixStripped(requestURL, m.PathRewrite.Prefixes)
		return stripped, isClean(stripped)
	default:
		return requestURL, true
	}
}

// isClean reports whether cleaning leaves the path of requestURL as it is.
func isClean(requestURL url.URL) bool {
	return requestURL.Path == "" || requestURL.JoinPath().Path == requestURL.Path
}

// prefixStripped is requestURL without the first of prefixes that its path
// starts with (stripprefix).
func prefixStripped(requestURL url.URL, prefixes []string) url.URL {
	prefix, found := lo.Find(prefixes, func(prefix string) bool {
		return strings.HasPrefix(requestURL.Path, strings.TrimSpace(prefix))
	})
	if !found {
		return requestURL
	}
	prefix = strings.TrimSpace(prefix)
	requestURL.Path = ensureLeadingSlash(strings.TrimPrefix(requestURL.Path, prefix))
	if requestURL.RawPath != "" {
		requestURL.RawPath = ensureLeadingSlash(requestURL.RawPath[encodedPrefixLen(requestURL.RawPath, prefix):])
	}
	return requestURL
}

// encodedPrefixLen is the length in rawPath of a prefix of its decoded path:
// each %XX escape stands for one decoded byte.
func encodedPrefixLen(rawPath, prefix string) int {
	end := 0
	for decoded := 0; decoded < len(prefix) && end < len(rawPath); decoded++ {
		end += lo.Ternary(rawPath[end] == '%', 3, 1)
	}
	return min(end, len(rawPath))
}

func ensureLeadingSlash(path string) string {
	if strings.HasPrefix(path, "/") {
		return path
	}
	return "/" + path
}
