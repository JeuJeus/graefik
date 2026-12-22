package wire_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// An ipStrategy that reads the client from X-Forwarded-For (depth, excludedIPs)
// lets the client choose the address the allow-list sees.
func TestMiddlewares_AllowListReadingForwardedFor_IsMarked(t *testing.T) {
	got := decodeList(t, "middlewares", `[
		{"name": "plain@file", "provider": "file", "type": "ipallowlist", "status": "enabled", "ipAllowList": {"sourceRange": ["10.0.0.0/8"]}},
		{"name": "depth@file", "provider": "file", "type": "ipallowlist", "status": "enabled", "ipAllowList": {"sourceRange": ["10.0.0.0/8"], "ipStrategy": {"depth": 1}}},
		{"name": "excluded@file", "provider": "file", "type": "ipallowlist", "status": "enabled", "ipAllowList": {"sourceRange": ["10.0.0.0/8"], "ipStrategy": {"excludedIPs": ["1.2.3.4"]}}},
		{"name": "remote@file", "provider": "file", "type": "ipallowlist", "status": "enabled", "ipAllowList": {"sourceRange": ["10.0.0.0/8"], "ipStrategy": {"ipv6Subnet": 64}}}
	]`).Middlewares

	want := []bool{false, true, true, false}
	if marked := lo.Map(got, func(m graph.Middleware, _ int) bool { return m.ReadsForwardedFor }); !slices.Equal(marked, want) {
		t.Errorf("reads X-Forwarded-For = %v, want %v", marked, want)
	}
}

// Middleware config holds credentials (basicAuth hashes, header tokens,
// forwardAuth URLs, plugin API keys); only allowlisted fields may come out.
func TestMiddlewares_ReturnsOnlyAllowlistedFields(t *testing.T) {
	got := decodeList(t, "middlewares", `[
		{"name": "lan-allow@file", "provider": "file", "type": "ipallowlist", "status": "enabled",
		 "ipAllowList": {"sourceRange": ["10.0.0.0/8", "192.168.0.0/16"], "ipStrategy": {"depth": 1}}, "usedBy": ["a@file"]},
		{"name": "auth@file", "provider": "file", "type": "basicauth", "status": "enabled",
		 "basicAuth": {"users": ["admin:SECRET-HASH"], "realm": "SECRET-REALM"}},
		{"name": "headers@file", "provider": "file", "type": "headers", "status": "warning",
		 "headers": {"customRequestHeaders": {"Authorization": "Bearer SECRET-TOKEN"}}},
		{"name": "sso@docker", "provider": "docker", "type": "forwardauth", "status": "disabled",
		 "forwardAuth": {"address": "https://user:SECRET-PASSWORD@auth.internal/verify"}, "error": ["SECRET-ERROR"]},
		{"name": "crowdsec@docker", "provider": "docker", "type": "crowdsec-bouncer-traefik-plugin", "status": "enabled",
		 "plugin": {"crowdsec-bouncer-traefik-plugin": {"crowdsecLapiKey": "SECRET-KEY"}}}
	]`).Middlewares

	want := []graph.Middleware{
		{Name: "lan-allow@file", Type: "ipallowlist", Status: graph.StatusEnabled, SourceRanges: []string{"10.0.0.0/8", "192.168.0.0/16"}},
		{Name: "auth@file", Type: "basicauth", Status: graph.StatusEnabled},
		{Name: "headers@file", Type: "headers", Status: graph.StatusWarning},
		{Name: "sso@docker", Type: "forwardauth", Status: graph.StatusDisabled},
		{Name: "crowdsec@docker", Type: "crowdsec-bouncer-traefik-plugin", Status: graph.StatusEnabled},
	}
	if !slices.EqualFunc(got, want, middlewaresEqual) {
		t.Errorf("middlewares = %+v, want %+v", got, want)
	}
	if dump := fmt.Sprintf("%#v", got); strings.Contains(dump, "SECRET") {
		t.Errorf("middlewares leak a secret: %s", dump)
	}
}

// A parent router's path rewrites change the path its children see; the
// fields that describe them are allowlisted, nothing else of their config.
func TestMiddlewares_ReturnsPathRewrites(t *testing.T) {
	got := decodeList(t, "middlewares", `[
		{"name": "strip@file", "type": "stripprefix", "status": "enabled",
		 "stripPrefix": {"prefixes": ["/a", "/b"]}},
		{"name": "strip-regex@file", "type": "stripprefixregex", "status": "enabled",
		 "stripPrefixRegex": {"regex": ["^/v[0-9]+"]}},
		{"name": "replace@file", "type": "replacepath", "status": "enabled", "replacePath": {"path": "/new"}},
		{"name": "replace-regex@file", "type": "replacepathregex", "status": "enabled",
		 "replacePathRegex": {"regex": "^/old/(.*)", "replacement": "/new/$1"}},
		{"name": "add@file", "type": "addprefix", "status": "enabled", "addPrefix": {"prefix": "/added"}}
	]`).Middlewares

	want := []graph.PathRewrite{
		{Prefixes: []string{"/a", "/b"}},
		{Regexes: []string{"^/v[0-9]+"}},
		{Path: "/new"},
		{Regex: "^/old/(.*)", Replacement: "/new/$1"},
		{Prefix: "/added"},
	}
	rewrites := lo.Map(got, func(m graph.Middleware, _ int) graph.PathRewrite { return m.PathRewrite })
	if fmt.Sprintf("%+v", rewrites) != fmt.Sprintf("%+v", want) {
		t.Errorf("path rewrites = %+v, want %+v", rewrites, want)
	}
}

// Traefik qualifies a chain's members with the chain's provider, as it does a
// router's middlewares.
func TestMiddlewares_ReturnsChainMembersQualified(t *testing.T) {
	got := decodeList(t, "middlewares", `[
		{"name": "secure@docker", "provider": "docker", "type": "chain", "status": "enabled",
		 "chain": {"middlewares": ["auth", "strip@file"]}}
	]`).Middlewares

	want := []string{"auth@docker", "strip@file"}
	if len(got) != 1 || !slices.Equal(got[0].Chain, want) {
		t.Errorf("middlewares = %+v, want one chain of %v", got, want)
	}
}

func middlewaresEqual(a, b graph.Middleware) bool {
	return a.Name == b.Name && a.Type == b.Type && a.Status == b.Status && slices.Equal(a.SourceRanges, b.SourceRanges)
}
