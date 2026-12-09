package graph

import (
	"strings"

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
