package graph

import (
	"errors"

	"github.com/JeuJeus/graefik/internal/rule"
)

// errRuleSyntaxV2 is why a rule in Traefik's v2 syntax isn't read.
var errRuleSyntaxV2 = errors.New("rule syntax v2 is not supported")

// readRule is r's rule, parsed, or why it isn't read: v2 syntax or
// unparseable.
func readRule(r Router) (rule.Expr, error) {
	if r.RuleSyntax == "v2" {
		return nil, errRuleSyntaxV2
	}
	return rule.ParseRule(r.Rule)
}

// ruleError is why r's rule can't be read, empty if it can. A router
// without a rule isn't flagged: Traefik reports that itself.
func ruleError(r Router) string {
	if r.Rule == "" {
		return ""
	}
	if _, err := readRule(r); err != nil {
		return err.Error()
	}
	return ""
}
