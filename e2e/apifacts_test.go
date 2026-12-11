//go:build e2e

package e2e_test

import (
	"maps"
	"math"
	"slices"
	"strings"
	"testing"
)

// The raw Traefik API shapes the domain code relies on (docs/architecture.md,
// "Traefik API facts"). Checked against the real Traefik so the facts can't
// silently change with an upgrade.
type rawRouter struct {
	Name        string   `json:"name"`
	Rule        string   `json:"rule"`
	Priority    int64    `json:"priority"`
	Using       []string `json:"using"`
	Middlewares []string `json:"middlewares"`
	Service     string   `json:"service"`
}

type rawEntryPoint struct {
	Name string `json:"name"`
	HTTP struct {
		Middlewares  []string `json:"middlewares"`
		Redirections *struct {
			EntryPoint struct {
				To     string `json:"to"`
				Scheme string `json:"scheme"`
			} `json:"entryPoint"`
		} `json:"redirections"`
		SanitizePath          *bool           `json:"sanitizePath"`
		EncodeQuerySemicolons *bool           `json:"encodeQuerySemicolons"`
		EncodedCharacters     map[string]bool `json:"encodedCharacters"`
	} `json:"http"`
}

type rawService struct {
	Name   string   `json:"name"`
	UsedBy []string `json:"usedBy"`
}

type rawMiddleware struct {
	Name        string `json:"name"`
	Type        string `json:"type"`
	StripPrefix struct {
		Prefixes []string `json:"prefixes"`
	} `json:"stripPrefix"`
	StripPrefixRegex struct {
		Regex []string `json:"regex"`
	} `json:"stripPrefixRegex"`
	ReplacePath struct {
		Path string `json:"path"`
	} `json:"replacePath"`
	ReplacePathRegex struct {
		Regex       string `json:"regex"`
		Replacement string `json:"replacement"`
	} `json:"replacePathRegex"`
	AddPrefix struct {
		Prefix string `json:"prefix"`
	} `json:"addPrefix"`
	Chain struct {
		Middlewares []string `json:"middlewares"`
	} `json:"chain"`
}

type rawAPI struct {
	routers     []rawRouter
	entryPoints []rawEntryPoint
	services    []rawService
	middlewares []rawMiddleware
}

func runAPIFactChecks(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		var api rawAPI
		getJSON(t, traefikURL+"/api/http/routers", &api.routers)
		getJSON(t, traefikURL+"/api/entrypoints", &api.entryPoints)
		getJSON(t, traefikURL+"/api/http/services", &api.services)
		getJSON(t, traefikURL+"/api/http/middlewares", &api.middlewares)

		t.Run("entrypoint lists its middlewares", checkEntryPointMiddlewares(api))
		t.Run("entrypoint lists its redirect target", checkEntryPointRedirect(api))
		t.Run("entrypoint request options are reported", checkEntryPointRequestOptions(api))
		t.Run("entrypoint encodedCharacters lists only the allowed ones", checkEntryPointEncodedCharacters(api))
		t.Run("router on a model entrypoint is split and named <ep>-<name>", checkSplitRouters(api))
		t.Run("entrypoint middlewares are prepended to the router's own", checkPrependedMiddlewares(api))
		t.Run("child router gets no entrypoint middlewares", checkChildRouterMiddlewares(api))
		t.Run("default priority is the rule length", checkDefaultPriority(api))
		t.Run("explicit priority is reported", checkExplicitPriority(api))
		t.Run("entrypoint redirect is an internal router", checkRedirectRouter(api))
		t.Run("middleware type is reported lower-case", checkMiddlewareTypes(api))
		t.Run("plugin middleware reports its plugin key as type", checkPluginType(api))
		t.Run("unused service is listed without users", checkUnusedService(api))
		t.Run("path rewrite config is reported", checkPathRewrites(api))
		t.Run("chain members are reported as configured", checkChainMembers(api))
		t.Run("middleware config and server URLs with credentials are exposed", checkCredentialsExposed(traefikURL))
	}
}

func checkEntryPointMiddlewares(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		want := []string{"lan-allow@file", "secure-headers"}
		if got := find(t, api.entryPoints, "websecure", entryPointName).HTTP.Middlewares; !slices.Equal(got, want) {
			t.Errorf("websecure middlewares = %v, want %v", got, want)
		}
	}
}

func checkEntryPointRedirect(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		// bounce sets no scheme: Traefik reports its default.
		for _, name := range []string{"web", "bounce"} {
			redirections := find(t, api.entryPoints, name, entryPointName).HTTP.Redirections
			if redirections == nil || redirections.EntryPoint.To != "websecure" || redirections.EntryPoint.Scheme != "https" {
				t.Errorf("%s redirections = %+v, want to websecure, scheme https", name, redirections)
			}
		}
	}
}

// sanitizePath is always reported, encodeQuerySemicolons only when true.
func checkEntryPointRequestOptions(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		web, spare := find(t, api.entryPoints, "web", entryPointName).HTTP, find(t, api.entryPoints, "spare", entryPointName).HTTP
		if web.SanitizePath == nil || !*web.SanitizePath || web.EncodeQuerySemicolons != nil {
			t.Errorf("web sanitizePath, encodeQuerySemicolons = %v, %v, want true and missing", web.SanitizePath, web.EncodeQuerySemicolons)
		}
		if spare.SanitizePath == nil || *spare.SanitizePath || spare.EncodeQuerySemicolons == nil || !*spare.EncodeQuerySemicolons {
			t.Errorf("spare sanitizePath, encodeQuerySemicolons = %v, %v, want false and true", spare.SanitizePath, spare.EncodeQuerySemicolons)
		}
	}
}

// encodedCharacters is missing unless set; once set, its allow fields
// default to true and the false ones are left out.
func checkEntryPointEncodedCharacters(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		if got := find(t, api.entryPoints, "web", entryPointName).HTTP.EncodedCharacters; got != nil {
			t.Errorf("web encodedCharacters = %v, want missing", got)
		}
		want := map[string]bool{
			"allowEncodedBackSlash": true, "allowEncodedNullCharacter": true, "allowEncodedSemicolon": true,
			"allowEncodedPercent": true, "allowEncodedQuestionMark": true, "allowEncodedHash": true,
		}
		if got := find(t, api.entryPoints, "spare", entryPointName).HTTP.EncodedCharacters; !maps.Equal(got, want) {
			t.Errorf("spare encodedCharacters = %v, want %v", got, want)
		}
	}
}

func checkSplitRouters(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		for name, using := range map[string][]string{
			"websecure-twinpines@file": {"websecure"}, // copy for the entrypoint with a model
			"twinpines@file":           {"web"},       // the rest stays on the unsplit router
		} {
			if got := find(t, api.routers, name, routerName).Using; !slices.Equal(got, using) {
				t.Errorf("%s using = %v, want %v", name, got, using)
			}
		}
	}
}

// The entrypoint lists secure-headers unqualified; the chain has it qualified
// with the router's provider.
func checkPrependedMiddlewares(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		want := []string{"lan-allow@file", "secure-headers@file", "strip@file"}
		if got := find(t, api.routers, "websecure-twinpines@file", routerName).Middlewares; !slices.Equal(got, want) {
			t.Errorf("middlewares = %v, want %v", got, want)
		}
	}
}

func checkChildRouterMiddlewares(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		if got := find(t, api.routers, "timeline-1955@file", routerName).Middlewares; len(got) != 0 {
			t.Errorf("timeline-1955 middlewares = %v, want none (its parent timeline@file has them)", got)
		}
	}
}

func checkDefaultPriority(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		r := find(t, api.routers, "delorean@file", routerName)
		if r.Priority != int64(len(r.Rule)) {
			t.Errorf("priority = %d, want len(%q) = %d", r.Priority, r.Rule, len(r.Rule))
		}
	}
}

func checkExplicitPriority(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		if got := find(t, api.routers, "twinpines-admin@file", routerName).Priority; got != 1985 {
			t.Errorf("priority = %d, want 1985", got)
		}
	}
}

func checkRedirectRouter(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		r := find(t, api.routers, "web-to-websecure@internal", routerName)
		want := rawRouter{
			Name:        "web-to-websecure@internal",
			Rule:        "HostRegexp(`^.+$`)",
			Priority:    math.MaxInt64 - 1,
			Using:       []string{"web"},
			Middlewares: []string{"redirect-web-to-websecure@internal"},
			Service:     "noop@internal",
		}
		if !routersEqual(r, want) {
			t.Errorf("router = %+v, want %+v", r, want)
		}
	}
}

// The user chooses the key in the static config, so the graph can only
// recognise a plugin (CrowdSec) by it.
func checkPluginType(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		if got := find(t, api.middlewares, "crowdsec@file", middlewareName).Type; got != "crowdsec" {
			t.Errorf("crowdsec type = %q, want the plugin key crowdsec", got)
		}
	}
}

func checkMiddlewareTypes(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		for name, want := range map[string]string{"lan-allow@file": "ipallowlist", "secure-headers@file": "headers"} {
			if got := find(t, api.middlewares, name, middlewareName).Type; got != want {
				t.Errorf("%s type = %q, want %q", name, got, want)
			}
		}
	}
}

// The trace simulates these rewrites from the fields the client allowlists.
func checkPathRewrites(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		strip := find(t, api.middlewares, "strip@file", middlewareName).StripPrefix
		if !slices.Equal(strip.Prefixes, []string{"/strip"}) {
			t.Errorf("stripPrefix = %+v, want prefixes [/strip]", strip)
		}
		if got := find(t, api.middlewares, "strip-regex@file", middlewareName).StripPrefixRegex.Regex; !slices.Equal(got, []string{"^/e[0-9]m[0-9]+"}) {
			t.Errorf("stripPrefixRegex.regex = %v, want [^/e[0-9]m[0-9]+]", got)
		}
		checkPathReplacements(t, api)
	}
}

func checkPathReplacements(t *testing.T, api rawAPI) {
	t.Helper()
	if got := find(t, api.middlewares, "replace@file", middlewareName).ReplacePath.Path; got != "/iddqd" {
		t.Errorf("replacePath.path = %q, want /iddqd", got)
	}
	if got := find(t, api.middlewares, "replace-regex@file", middlewareName).ReplacePathRegex; got.Regex != "^/1955/(.*)" || got.Replacement != "/1985/$1" {
		t.Errorf("replacePathRegex = %+v, want ^/1955/(.*) -> /1985/$1", got)
	}
	if got := find(t, api.middlewares, "add-prefix@file", middlewareName).AddPrefix.Prefix; got != "/640x480" {
		t.Errorf("addPrefix.prefix = %q, want /640x480", got)
	}
}

func checkUnusedService(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		if got := find(t, api.services, "hoverboard@file", serviceName).UsedBy; len(got) != 0 {
			t.Errorf("usedBy = %v, want none", got)
		}
	}
}

// Why the client decodes through allowlists and strips server URL user info;
// also keeps the graph's "no secrets" check from passing trivially.
func checkCredentialsExposed(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		for _, path := range []string{"/api/http/middlewares", "/api/http/services"} {
			if body := getBody(t, traefikURL+path); !strings.Contains(body, "e2e-secret-marker") {
				t.Errorf("%s no longer exposes the fixture's credentials; body = %s", path, body)
			}
		}
	}
}

func routersEqual(a, b rawRouter) bool {
	return a.Name == b.Name && a.Rule == b.Rule && a.Priority == b.Priority && a.Service == b.Service &&
		slices.Equal(a.Using, b.Using) && slices.Equal(a.Middlewares, b.Middlewares)
}

func routerName(r rawRouter) string         { return r.Name }
func entryPointName(e rawEntryPoint) string { return e.Name }
func serviceName(s rawService) string       { return s.Name }
func middlewareName(m rawMiddleware) string { return m.Name }

func find[T any](t *testing.T, items []T, name string, nameOf func(T) string) T {
	t.Helper()
	i := slices.IndexFunc(items, func(item T) bool { return nameOf(item) == name })
	if i < 0 {
		t.Fatalf("%s missing", name)
	}
	return items[i]
}

// The API doesn't qualify a chain's members: the client qualifies them with
// the chain's provider, as Traefik does when it builds the chain.
func checkChainMembers(api rawAPI) func(*testing.T) {
	return func(t *testing.T) {
		chain := find(t, api.middlewares, "strip-chain@file", middlewareName)
		if want := []string{"strip", "add-prefix@file"}; chain.Type != "chain" || !slices.Equal(chain.Chain.Middlewares, want) {
			t.Errorf("strip-chain = %+v, want type chain with members %v", chain, want)
		}
	}
}
