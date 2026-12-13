package graph

import (
	"slices"

	"github.com/samber/lo"
)

// Middleware is what the graph knows about a Traefik middleware: only fields
// that never hold credentials (docs/threat-model.md, "Secrets leakage").
type Middleware struct {
	Name         string
	Type         string // Traefik's lower-case type, e.g. "ipallowlist"; plugins report their plugin name
	Status       Status
	SourceRanges []string // ipallowlist only: the client ranges it lets through
	// ReadsForwardedFor is set for an ipallowlist whose ipStrategy takes the client address from
	// X-Forwarded-For: the client can send that header, so the list proves nothing.
	ReadsForwardedFor bool
	PathRewrite       PathRewrite // path-rewriting types only
	Chain             []string    // chain only: its members, qualified, in the order they run
	Role              Role        // set by Build from Type
}

// PathRewrite is how a middleware rewrites the request path. Which fields
// apply depends on its type; the others are empty.
type PathRewrite struct {
	// stripprefix: the first that prefixes the path is removed. Its
	// deprecated forceSlash isn't read: both of its modes strip alike.
	Prefixes    []string
	Regexes     []string // stripprefixregex: the first that matches at the start is removed
	Path        string   // replacepath: the new path
	Regex       string   // replacepathregex: each match is replaced with Replacement
	Replacement string
	Prefix      string // addprefix: put before the path
}

// Role is what a middleware does for protection, derived from its type.
type Role string

// Middleware roles.
const (
	RoleAllow    Role = "allow"    // lets only some client addresses through
	RoleBan      Role = "ban"      // blocks clients known to be malicious
	RoleLogin    Role = "login"    // authenticates the user
	RoleRedirect Role = "redirect" // sends the client elsewhere
	RoleOther    Role = "other"    // no protection role we know of
	RoleMissing  Role = "missing"  // referenced by a router, but Traefik doesn't list it
)

// middlewares are the middlewares Traefik lists, each with its role,
// followed by those routers reference but Traefik doesn't list.
func middlewares(routing Routing) []Middleware {
	listed := lo.Map(routing.Middlewares, func(m Middleware, _ int) Middleware { return withRole(m) })
	return slices.Concat(listed, missingMiddlewares(routing.Routers, listed))
}

func withRole(m Middleware) Middleware {
	m.SourceRanges = slices.Clone(m.SourceRanges)
	m.Chain = slices.Clone(m.Chain)
	m.PathRewrite.Prefixes = slices.Clone(m.PathRewrite.Prefixes)
	m.PathRewrite.Regexes = slices.Clone(m.PathRewrite.Regexes)
	m.Role = roleOf(m.Type)
	return m
}

// missingMiddlewares are the middlewares routers reference that are not
// listed, each once, in first-seen order.
func missingMiddlewares(routers []Router, listed []Middleware) []Middleware {
	isListed := lo.SliceToMap(listed, func(m Middleware) (string, bool) { return m.Name, true })
	referenced := lo.Uniq(lo.FlatMap(routers, func(r Router, _ int) []string { return r.Middlewares }))
	unlisted := lo.Reject(referenced, func(name string, _ int) bool { return isListed[name] })
	return lo.Map(unlisted, func(name string, _ int) Middleware { return Middleware{Name: name, Role: RoleMissing} })
}

// Flattened is names with each chain replaced by its members, in the order
// Traefik runs them. A member naming a chain it is already inside is dropped:
// Traefik refuses to build such a chain.
func Flattened(names []string, listed []Middleware) []string {
	byName := lo.KeyBy(listed, func(m Middleware) string { return m.Name })
	return flattenedInside(names, byName, nil)
}

func flattenedInside(names []string, byName map[string]Middleware, enclosing []string) []string {
	return lo.FlatMap(names, func(name string, _ int) []string {
		switch {
		case slices.Contains(enclosing, name):
			return nil
		case byName[name].Type != "chain":
			return []string{name}
		default:
			return flattenedInside(byName[name].Chain, byName, slices.Concat(enclosing, []string{name}))
		}
	})
}

// firstWithRole is the first middleware of chain, as listed, with one of the
// roles. The role comes from the type, so the middlewares may be Traefik's
// list as read or the graph's.
func firstWithRole(chain []string, listed []Middleware, roles ...Role) (Middleware, bool) {
	byName := lo.KeyBy(listed, func(m Middleware) string { return m.Name })
	name, found := lo.Find(chain, func(name string) bool { return slices.Contains(roles, roleOf(byName[name].Type)) })
	return byName[name], found
}

// FirstRedirect is the first middleware of chain whose role is redirect.
func FirstRedirect(chain []string, listed []Middleware) (string, bool) {
	first, found := firstWithRole(chain, listed, RoleRedirect)
	return first.Name, found
}
