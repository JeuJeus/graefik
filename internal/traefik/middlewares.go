package traefik

import (
	"context"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Middlewares returns all HTTP middlewares Traefik knows about, following pagination.
func (c *Client) Middlewares(ctx context.Context) ([]graph.Middleware, error) {
	middlewares, err := fetchAll[apiMiddleware](ctx, c, "api/http/middlewares", "middlewares")
	if err != nil {
		return nil, err
	}
	return lo.Map(middlewares, func(m apiMiddleware, _ int) graph.Middleware { return toMiddleware(m) }), nil
}

// apiMiddleware is a field allowlist, not just the subset we happen to use:
// middleware config holds credentials (basicAuth users, header values,
// forwardAuth addresses, plugin keys), so nothing else may ever be decoded
// (docs/threat-model.md, "Secrets leakage").
type apiMiddleware struct {
	Name        string `json:"name"`
	Provider    string `json:"provider"`
	Type        string `json:"type"`
	Status      string `json:"status"`
	IPAllowList struct {
		SourceRange []string `json:"sourceRange"`
	} `json:"ipAllowList"`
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

func (m apiMiddleware) name() string { return m.Name }

func toMiddleware(m apiMiddleware) graph.Middleware {
	return graph.Middleware{
		Name:         m.Name,
		Type:         m.Type,
		Status:       toStatus(m.Status),
		SourceRanges: m.IPAllowList.SourceRange,
		PathRewrite:  toPathRewrite(m),
		Chain:        graph.QualifiedNames(m.Chain.Middlewares, m.Provider),
	}
}

func toPathRewrite(m apiMiddleware) graph.PathRewrite {
	return graph.PathRewrite{
		Prefixes:    m.StripPrefix.Prefixes,
		Regexes:     m.StripPrefixRegex.Regex,
		Path:        m.ReplacePath.Path,
		Regex:       m.ReplacePathRegex.Regex,
		Replacement: m.ReplacePathRegex.Replacement,
		Prefix:      m.AddPrefix.Prefix,
	}
}
