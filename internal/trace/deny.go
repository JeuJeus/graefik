package trace

import (
	"bytes"
	"net/url"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// deniedOnArrival is the escape in request's path that trace's entrypoint
// denies, if the router trace just passed is the root router taking the
// request: Traefik checks before that router's chain runs, so before any
// rewrite, and never again for its children (v3.8.1 pkg/server/router
// denyEncodedPathCharacters).
func deniedOnArrival(trace Trace, request routedRequest, entryPoints []graph.EntryPoint) (string, bool) {
	if len(trace.Routers) != 1 {
		return "", false
	}
	arrival, _ := lo.Find(entryPoints, func(ep graph.EntryPoint) bool { return ep.Name == trace.EntryPoint })
	return lo.Find(escapesIn(request.url.EscapedPath()), func(escape string) bool {
		decoded, _ := url.PathUnescape(escape)
		return bytes.IndexByte(arrival.DeniedEncodedCharacters, decoded[0]) >= 0
	})
}

// escapesIn are the %XX escapes of path, a valid escaped path (from url.URL)
// that the entrypoint normalized, so each escape is complete and upper-case.
func escapesIn(path string) []string {
	var escapes []string
	for i := 0; i+percentEscapeLength <= len(path); i++ {
		if path[i] == '%' {
			escapes = append(escapes, path[i:i+percentEscapeLength])
			i += percentEscapeLength - 1 // the loop's i++ steps past the last digit
		}
	}
	return escapes
}

// deniedBy is trace ending in the entrypoint's answer to a denied escape:
// none of the router's middlewares runs.
func deniedBy(trace Trace, escape string) Trace {
	trace.Outcome = OutcomeRejected
	trace.DeniedEncodedCharacter = escape
	trace.RedirectedBy = ""
	return trace
}
