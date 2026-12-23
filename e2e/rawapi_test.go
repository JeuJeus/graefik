//go:build e2e

package e2e_test

import (
	"slices"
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
