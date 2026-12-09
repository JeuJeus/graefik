package graph

import (
	"strings"
	"unicode"

	"github.com/samber/lo"
)

// QualifiedName mirrors Traefik's GetQualifiedName: names without "@provider"
// belong to the referencing router's provider. An empty name (a router without
// service) stays empty.
func QualifiedName(name, provider string) string {
	if name == "" || strings.Contains(name, "@") {
		return name
	}
	return name + "@" + provider
}

// QualifiedNames qualifies each name with provider (see QualifiedName).
func QualifiedNames(names []string, provider string) []string {
	return lo.Map(names, func(name string, _ int) string { return QualifiedName(name, provider) })
}

// traefikNormalized mirrors Traefik's provider.Normalize, which names the routers it
// creates: runs of letters and digits joined with "-".
func traefikNormalized(name string) string {
	return strings.Join(strings.FieldsFunc(name, isNoLetterOrDigit), "-")
}

func isNoLetterOrDigit(c rune) bool {
	return !unicode.IsLetter(c) && !unicode.IsNumber(c)
}
