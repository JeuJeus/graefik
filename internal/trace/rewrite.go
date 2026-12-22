package trace

import (
	"net/url"
	"regexp"
	"strings"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// rewrittenBy is request after the middlewares of chain rewrote its path, in
// chain order; the routing path follows the rewritten URL. A middleware that
// rejects the request instead is named.
func (request routedRequest) rewrittenBy(chain []string, listed []graph.Middleware) (routedRequest, string) {
	byName := lo.KeyBy(listed, func(m graph.Middleware) string { return m.Name })
	for _, name := range chain {
		rewrittenURL, passesOn := rewritten(request.url, byName[name])
		if !passesOn {
			return request, name
		}
		request.url = rewrittenURL
	}
	request.Path = routingPath(request.url)
	return request, ""
}

// rewritten is requestURL after m rewrote its path, as Traefik's middleware
// of m's type does (v3.8.1 pkg/middlewares), and whether Traefik passes it
// on: strip middlewares answer 400 for a path cleaning would change.
func rewritten(requestURL url.URL, m graph.Middleware) (url.URL, bool) {
	switch m.Type {
	case "stripprefix":
		stripped := withoutPrefix(requestURL, listedPrefix(requestURL.Path, m.PathRewrite.Prefixes))
		return stripped, isClean(stripped)
	case "stripprefixregex":
		stripped := withoutPrefix(requestURL, matchedPrefix(requestURL.Path, m.PathRewrite.Regexes))
		return stripped, isClean(stripped)
	case "replacepath":
		return withRawPath(requestURL, m.PathRewrite.Path)
	case "replacepathregex":
		return regexReplaced(requestURL, m.PathRewrite.Regex, m.PathRewrite.Replacement)
	case "addprefix":
		return withPrefix(requestURL, m.PathRewrite.Prefix), true
	default:
		return requestURL, true
	}
}

// regexReplaced is requestURL with each match of regex in its escaped path
// replaced (replacepathregex); unchanged without a match.
func regexReplaced(requestURL url.URL, regex, replacement string) (url.URL, bool) {
	escapedPath := lo.Ternary(requestURL.RawPath != "", requestURL.RawPath, requestURL.EscapedPath())
	// As for stripprefixregex, an invalid regex is no middleware in Traefik.
	compiled, err := regexp.Compile(strings.TrimSpace(regex))
	if err != nil || !compiled.MatchString(escapedPath) {
		return requestURL, true
	}
	replaced, decodes := withRawPath(requestURL, compiled.ReplaceAllString(escapedPath, replacement))
	return replaced, decodes && isClean(replaced)
}

// withPrefix is requestURL with prefix put before its decoded and its raw
// path, as given: addprefix doesn't escape it.
func withPrefix(requestURL url.URL, prefix string) url.URL {
	requestURL.Path = ensureLeadingSlash(prefix + requestURL.Path)
	if requestURL.RawPath != "" {
		requestURL.RawPath = ensureLeadingSlash(prefix + requestURL.RawPath)
	}
	return requestURL
}

// withRawPath is requestURL with rawPath as its raw path and the path it
// decodes to; Traefik answers 500 for a raw path that doesn't decode.
func withRawPath(requestURL url.URL, rawPath string) (url.URL, bool) {
	path, err := url.PathUnescape(rawPath)
	if err != nil {
		return requestURL, false
	}
	requestURL.RawPath, requestURL.Path = rawPath, path
	return requestURL, true
}

// isClean reports whether cleaning leaves the path of requestURL as it is.
func isClean(requestURL url.URL) bool {
	return requestURL.Path == "" || requestURL.JoinPath().Path == requestURL.Path
}

// listedPrefix is the first of prefixes that path starts with, empty if none
// does (stripprefix).
func listedPrefix(path string, prefixes []string) string {
	prefix, _ := lo.Find(lo.Map(prefixes, func(prefix string, _ int) string { return strings.TrimSpace(prefix) }),
		func(prefix string) bool { return strings.HasPrefix(path, prefix) })
	return prefix
}

// matchedPrefix is the first match of regexes, tried in order, that starts
// path; empty if none does (stripprefixregex).
func matchedPrefix(path string, regexes []string) string {
	for _, expression := range regexes {
		// Traefik builds no middleware with an invalid regex and disables the
		// routers using it; such a regex strips nothing here.
		compiled, err := regexp.Compile(strings.TrimSpace(expression))
		if err != nil {
			continue
		}
		if match := compiled.FindString(path); match != "" && strings.HasPrefix(path, match) {
			return match
		}
	}
	return ""
}

// withoutPrefix is requestURL without prefix, a prefix of its decoded path,
// in both its decoded and its raw path; unchanged for an empty prefix.
func withoutPrefix(requestURL url.URL, prefix string) url.URL {
	if prefix == "" {
		return requestURL
	}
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
		end += lo.Ternary(rawPath[end] == '%', percentEscapeLength, 1)
	}
	return min(end, len(rawPath))
}

func ensureLeadingSlash(path string) string {
	if strings.HasPrefix(path, "/") {
		return path
	}
	return "/" + path
}
