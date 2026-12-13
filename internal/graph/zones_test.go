package graph_test

import (
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_EntryPointConfiguredAsPublic_IsInThePublicZone(t *testing.T) {
	routing := graph.Routing{
		EntryPoints:       []graph.EntryPoint{{Name: "public"}},
		PublicEntryPoints: []string{"public"},
	}

	got := mustBuildRouting(t, routing)

	assertZone(t, got, "public", graph.ZonePublic, graph.ZoneSourceConfigured)
}

func TestBuild_EntryPointWithoutAllowList_IsInTheUnknownZone(t *testing.T) {
	routing := graph.Routing{EntryPoints: []graph.EntryPoint{{Name: "web"}}}

	got := mustBuildRouting(t, routing)

	assertZone(t, got, "web", graph.ZoneUnknown, "")
}

func TestBuild_EntryPointBehindPrivateAllowList_IsInferredLAN(t *testing.T) {
	routing := graph.Routing{
		EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"lan-allow@file", "crowdsec@file"}}},
		Middlewares: []graph.Middleware{
			{Name: "lan-allow@file", Type: "ipallowlist", SourceRanges: []string{"10.0.0.0/8", "192.168.0.0/16"}},
			{Name: "crowdsec@file", Type: "crowdsec"},
		},
	}

	got := mustBuildRouting(t, routing)

	assertZone(t, got, "websecure", graph.ZoneLAN, graph.ZoneSourceInferred)
}

// A chain runs its members in turn: an allow-list inside one guards the entrypoint too.
func TestBuild_EntryPointBehindChainWithPrivateAllowList_IsInferredLAN(t *testing.T) {
	routing := graph.Routing{
		EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"guard@file"}}},
		Middlewares: []graph.Middleware{
			{Name: "guard@file", Type: "chain", Chain: []string{"lan-allow@file"}},
			{Name: "lan-allow@file", Type: "ipallowlist", SourceRanges: []string{"10.0.0.0/8"}},
		},
	}

	got := mustBuildRouting(t, routing)

	assertZone(t, got, "websecure", graph.ZoneLAN, graph.ZoneSourceInferred)
}

// Only an allow-list that admits nothing but private networks implies LAN;
// anything doubtful stays unknown rather than claiming protection.
func TestBuild_AllowListSourceRanges_DecideLANOnlyIfAllArePrivate(t *testing.T) {
	tests := map[string]struct {
		sourceRanges []string
		want         graph.Zone
	}{
		"RFC 1918 and loopback":         {[]string{"172.16.0.0/12", "127.0.0.1/32"}, graph.ZoneLAN},
		"single private address":        {[]string{"192.168.1.5"}, graph.ZoneLAN},
		"IPv6 unique local, link-local": {[]string{"fd00::/8", "fe80::/64", "::1"}, graph.ZoneLAN},
		"one public range among them":   {[]string{"10.0.0.0/8", "203.0.113.0/24"}, graph.ZoneUnknown},
		"wider than a private network":  {[]string{"10.0.0.0/7"}, graph.ZoneUnknown},
		"everything":                    {[]string{"0.0.0.0/0"}, graph.ZoneUnknown},
		"unparseable":                   {[]string{"lan"}, graph.ZoneUnknown},
		"no ranges":                     {nil, graph.ZoneUnknown},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			routing := graph.Routing{
				EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"allow@file"}}},
				Middlewares: []graph.Middleware{{Name: "allow@file", Type: "ipallowlist", SourceRanges: test.sourceRanges}},
			}

			got := mustBuildRouting(t, routing)

			if zone := findNode(t, got, graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}).Zone; zone != test.want {
				t.Errorf("zone = %q, want %q", zone, test.want)
			}
		})
	}
}

func TestBuild_EntryPointMiddlewareNotAPrivateAllowList_LeavesZoneUnknown(t *testing.T) {
	routing := graph.Routing{
		EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"headers@file", "gone@file"}}},
		Middlewares: []graph.Middleware{{Name: "headers@file", Type: "headers", SourceRanges: []string{"10.0.0.0/8"}}},
	}

	got := mustBuildRouting(t, routing)

	assertZone(t, got, "websecure", graph.ZoneUnknown, "")
}

func TestBuild_ConfiguredPublic_WinsOverAPrivateAllowList(t *testing.T) {
	routing := graph.Routing{
		EntryPoints:       []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"allow@file"}}},
		Middlewares:       []graph.Middleware{{Name: "allow@file", Type: "ipallowlist", SourceRanges: []string{"10.0.0.0/8"}}},
		PublicEntryPoints: []string{"websecure"},
	}

	got := mustBuildRouting(t, routing)

	assertZone(t, got, "websecure", graph.ZonePublic, graph.ZoneSourceConfigured)
}

// Entrypoint middlewares may be unqualified: Traefik qualifies them per
// router. Without a router to go by, a name resolves only if exactly one
// provider has a middleware of that name.
func TestBuild_UnqualifiedEntryPointAllowList_ResolvesOnlyWhenUnambiguous(t *testing.T) {
	allow := func(name, sourceRange string) graph.Middleware {
		return graph.Middleware{Name: name, Type: "ipallowlist", SourceRanges: []string{sourceRange}}
	}
	tests := map[string]struct {
		middlewares []graph.Middleware
		want        graph.Zone
	}{
		"one provider":                {[]graph.Middleware{allow("allow@docker", "10.0.0.0/8")}, graph.ZoneLAN},
		"two providers":               {[]graph.Middleware{allow("allow@docker", "10.0.0.0/8"), allow("allow@file", "0.0.0.0/0")}, graph.ZoneUnknown},
		"other name with same prefix": {[]graph.Middleware{allow("allow-lan@docker", "10.0.0.0/8")}, graph.ZoneUnknown},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			routing := graph.Routing{
				EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"allow"}}},
				Middlewares: test.middlewares,
			}

			got := mustBuildRouting(t, routing)

			if zone := findNode(t, got, graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}).Zone; zone != test.want {
				t.Errorf("zone = %q, want %q", zone, test.want)
			}
		})
	}
}

func assertZone(t *testing.T, g graph.Graph, entryPoint string, zone graph.Zone, source graph.ZoneSource) {
	t.Helper()
	n := findNode(t, g, graph.NodeID{Kind: graph.KindEntryPoint, Name: entryPoint})
	if n.Zone != zone || n.ZoneSource != source {
		t.Errorf("zone of %s = %q (%q), want %q (%q)", entryPoint, n.Zone, n.ZoneSource, zone, source)
	}
}

// A client can send X-Forwarded-For, so an allow-list reading it says nothing about who can connect.
func TestBuild_AllowListReadingForwardedFor_LeavesZoneUnknown(t *testing.T) {
	routing := graph.Routing{
		EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"lan-allow@file"}}},
		Middlewares: []graph.Middleware{
			{Name: "lan-allow@file", Type: "ipallowlist", SourceRanges: []string{"10.0.0.0/8"}, ReadsForwardedFor: true},
		},
	}

	got := mustBuildRouting(t, routing)

	assertZone(t, got, "websecure", graph.ZoneUnknown, "")
}
