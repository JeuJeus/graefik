package traefik

import (
	"context"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// EntryPoints returns all entrypoints Traefik listens on, following pagination.
func (c *Client) EntryPoints(ctx context.Context) ([]graph.EntryPoint, error) {
	entryPoints, err := fetchAll[apiEntryPoint](ctx, c, "api/entrypoints", "entrypoints")
	if err != nil {
		return nil, err
	}
	return lo.Map(entryPoints, func(ep apiEntryPoint, _ int) graph.EntryPoint { return toEntryPoint(ep) }), nil
}

// apiEntryPoint is the subset of Traefik's entrypoint representation we use.
type apiEntryPoint struct {
	Name    string `json:"name"`
	Address string `json:"address"`
	HTTP    struct {
		Middlewares  []string `json:"middlewares"` // unqualified ones belong to each router's provider
		Redirections struct {
			EntryPoint struct {
				To     string `json:"to"`
				Scheme string `json:"scheme"` // Traefik reports its default, https, when unset
			} `json:"entryPoint"`
		} `json:"redirections"`
		SanitizePath          *bool `json:"sanitizePath"` // missing is off; Traefik reports its default, true
		EncodeQuerySemicolons bool  `json:"encodeQuerySemicolons"`
		// EncodedCharacters is nil unless configured, and then denies nothing
		// only with every allow field true.
		EncodedCharacters *apiEncodedCharacters `json:"encodedCharacters"`
	} `json:"http"`
}

// apiEncodedCharacters are the percent-encoded characters an entrypoint
// allows in the path; the API leaves out the false ones.
type apiEncodedCharacters struct {
	AllowEncodedSlash         bool `json:"allowEncodedSlash"`
	AllowEncodedBackSlash     bool `json:"allowEncodedBackSlash"`
	AllowEncodedNullCharacter bool `json:"allowEncodedNullCharacter"`
	AllowEncodedSemicolon     bool `json:"allowEncodedSemicolon"`
	AllowEncodedPercent       bool `json:"allowEncodedPercent"`
	AllowEncodedQuestionMark  bool `json:"allowEncodedQuestionMark"`
	AllowEncodedHash          bool `json:"allowEncodedHash"`
}

// denied are the characters not allowed; none if encodedCharacters isn't set.
func (ec *apiEncodedCharacters) denied() []byte {
	if ec == nil {
		return nil
	}
	encodedCharacters := []encodedCharacter{
		{'/', ec.AllowEncodedSlash}, {'\\', ec.AllowEncodedBackSlash}, {0, ec.AllowEncodedNullCharacter},
		{';', ec.AllowEncodedSemicolon}, {'%', ec.AllowEncodedPercent}, {'?', ec.AllowEncodedQuestionMark}, {'#', ec.AllowEncodedHash},
	}
	return lo.FilterMap(encodedCharacters, func(c encodedCharacter, _ int) (byte, bool) { return c.character, !c.allowed })
}

type encodedCharacter struct {
	character byte
	allowed   bool
}

func (ep apiEntryPoint) name() string { return ep.Name }

func toEntryPoint(ep apiEntryPoint) graph.EntryPoint {
	return graph.EntryPoint{
		Name:           ep.Name,
		Address:        ep.Address,
		Middlewares:    ep.HTTP.Middlewares,
		RedirectTo:     ep.HTTP.Redirections.EntryPoint.To,
		RedirectScheme: ep.HTTP.Redirections.EntryPoint.Scheme,
		Request: graph.RequestOptions{
			SanitizePath:          lo.FromPtr(ep.HTTP.SanitizePath),
			EncodeQuerySemicolons: ep.HTTP.EncodeQuerySemicolons,
		},
		DeniedEncodedCharacters: ep.HTTP.EncodedCharacters.denied(),
	}
}
