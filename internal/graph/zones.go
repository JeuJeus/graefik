package graph

import (
	"net/netip"
	"slices"
	"strings"

	"github.com/samber/lo"
)

// Zone is where an entrypoint's clients come from. Traefik can't know it:
// port publishing and forwarding happen outside Traefik.
type Zone string

// Zones.
const (
	ZonePublic  Zone = "public"  // reachable from the internet
	ZoneLAN     Zone = "lan"     // reachable from private networks only
	ZoneUnknown Zone = "unknown" // neither configured nor inferable
)

// ZoneSource tells how an entrypoint's zone was decided.
type ZoneSource string

// Zone sources.
const (
	ZoneSourceConfigured ZoneSource = "configured" // GRAEFIK_PUBLIC_ENTRYPOINTS
	ZoneSourceInferred   ZoneSource = "inferred"   // from the entrypoint's allow-lists
)

// zoneOf decides ep's zone: the operator's public list wins; otherwise an
// allow-list that admits private networks only makes it LAN.
func zoneOf(ep EntryPoint, routing Routing) (Zone, ZoneSource) {
	switch {
	case slices.Contains(routing.PublicEntryPoints, ep.Name):
		return ZonePublic, ZoneSourceConfigured
	case isBehindPrivateAllowList(ep, routing.Middlewares):
		return ZoneLAN, ZoneSourceInferred
	default:
		return ZoneUnknown, ""
	}
}

// isBehindPrivateAllowList looks inside chains too: they run their members in turn.
func isBehindPrivateAllowList(ep EntryPoint, middlewares []Middleware) bool {
	resolved := lo.FilterMap(ep.Middlewares, func(name string, _ int) (string, bool) {
		m, found := resolveMiddleware(name, middlewares)
		return m.Name, found
	})
	return lo.SomeBy(Flattened(resolved, middlewares), func(name string) bool {
		m, found := resolveMiddleware(name, middlewares)
		return found && isPrivateAllowList(m)
	})
}

// resolveMiddleware finds the middleware an entrypoint names. Traefik
// qualifies an unqualified name per router, so without a router it resolves
// only when exactly one provider has a middleware of that name.
func resolveMiddleware(name string, middlewares []Middleware) (Middleware, bool) {
	candidates := lo.Filter(middlewares, func(m Middleware, _ int) bool { return isNamed(m, name) })
	if len(candidates) != 1 {
		return Middleware{}, false
	}
	return candidates[0], true
}

// isNamed reports whether m is the middleware name refers to, name being
// qualified ("allow@file") or not ("allow").
func isNamed(m Middleware, name string) bool {
	if strings.Contains(name, "@") {
		return m.Name == name
	}
	base, _, _ := strings.Cut(m.Name, "@")
	return base == name
}

// isPrivateAllowList: an allow-list that reads X-Forwarded-For is spoofable, so it never counts.
func isPrivateAllowList(m Middleware) bool {
	return roleOf(m.Type) == RoleAllow && !m.ReadsForwardedFor && len(m.SourceRanges) > 0 && lo.EveryBy(m.SourceRanges, isPrivateRange)
}

// isPrivateRange reports whether every address of sourceRange (a CIDR or a
// single address, as Traefik accepts) lies in a private network.
func isPrivateRange(sourceRange string) bool {
	prefix, err := parseSourceRange(sourceRange)
	if err != nil {
		return false
	}
	return lo.SomeBy(privateNetworks(), func(network netip.Prefix) bool {
		return network.Bits() <= prefix.Bits() && network.Contains(prefix.Addr())
	})
}

func parseSourceRange(sourceRange string) (netip.Prefix, error) {
	if !strings.Contains(sourceRange, "/") {
		addr, err := netip.ParseAddr(sourceRange)
		return netip.PrefixFrom(addr, addr.BitLen()), err
	}
	return netip.ParsePrefix(sourceRange)
}

// privateNetworks are the ranges internet clients can't come from: RFC 1918,
// RFC 4193 unique local, loopback and link-local.
func privateNetworks() []netip.Prefix {
	return []netip.Prefix{
		netip.MustParsePrefix("10.0.0.0/8"),
		netip.MustParsePrefix("172.16.0.0/12"),
		netip.MustParsePrefix("192.168.0.0/16"),
		netip.MustParsePrefix("127.0.0.0/8"),
		netip.MustParsePrefix("169.254.0.0/16"),
		netip.MustParsePrefix("fc00::/7"),
		netip.MustParsePrefix("::1/128"),
		netip.MustParsePrefix("fe80::/10"),
	}
}
