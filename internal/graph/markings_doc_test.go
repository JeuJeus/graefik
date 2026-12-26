//go:build !js

// The WebAssembly test run can't read the repository's files.

package graph_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"strconv"
	"strings"
	"testing"

	"github.com/samber/lo"
)

const markingsPage = "../../docs/markings.md"

// Every kind of finding is explained on the markings page, so a user who
// wonders why a router is marked finds the answer in one place.
func TestMarkingsPage_ExplainsEveryCheck(t *testing.T) {
	entries := markingsEntries(t)
	for _, check := range findingChecks(t) {
		entry, found := entries[check]
		if !found {
			t.Errorf("%s has no entry with a heading ending in (`%s`)", markingsPage, check)
			continue
		}
		for _, field := range []string{"Trigger", "Level", "Shows as", "Why", "Resolve"} {
			if !strings.Contains(entry, "- **"+field+":**") {
				t.Errorf("the entry for %s doesn't say %q", check, field)
			}
		}
	}
}

// markingsEntries are the page's level-three sections, by the check their
// heading names in backticks and parentheses at its end.
func markingsEntries(t *testing.T) map[string]string {
	t.Helper()
	page, err := os.ReadFile(markingsPage)
	if err != nil {
		t.Fatalf("reading the markings page: %v", err)
	}
	sections := strings.Split(string(page), "\n### ")[1:]
	return lo.SliceToMap(sections, func(section string) (string, string) {
		heading, _, _ := strings.Cut(section, "\n")
		_, check, _ := strings.Cut(heading, "(`")
		return strings.TrimSuffix(check, "`)"), section
	})
}

// findingChecks are the values of the Check constants in findings.go.
func findingChecks(t *testing.T) []string {
	t.Helper()
	file, err := parser.ParseFile(token.NewFileSet(), "findings.go", nil, 0)
	if err != nil {
		t.Fatalf("parsing findings.go: %v", err)
	}
	specs := lo.FlatMap(file.Decls, func(decl ast.Decl, _ int) []ast.Spec {
		general, isGeneral := decl.(*ast.GenDecl)
		if !isGeneral || general.Tok != token.CONST {
			return nil
		}
		return general.Specs
	})
	checks := lo.FilterMap(specs, func(spec ast.Spec, _ int) (string, bool) {
		return checkValue(spec.(*ast.ValueSpec))
	})
	if len(checks) == 0 {
		t.Fatal("found no Check constants in findings.go")
	}
	return checks
}

// checkValue is the string a constant of type Check stands for.
func checkValue(spec *ast.ValueSpec) (string, bool) {
	typeName, isNamed := spec.Type.(*ast.Ident)
	if !isNamed || typeName.Name != "Check" || len(spec.Values) != 1 {
		return "", false
	}
	literal, isLiteral := spec.Values[0].(*ast.BasicLit)
	if !isLiteral {
		return "", false
	}
	value, err := strconv.Unquote(literal.Value)
	return value, err == nil
}
