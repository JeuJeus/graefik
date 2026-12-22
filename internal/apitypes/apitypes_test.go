package apitypes_test

import (
	"go/ast"
	"go/importer"
	"go/parser"
	"go/token"
	"go/types"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/apitypes"
)

// checked type-checks source as package response, the way the generator sees
// the real one.
func checked(t *testing.T, source string) *types.Package {
	t.Helper()
	fileSet := token.NewFileSet()
	file, err := parser.ParseFile(fileSet, "response.go", "package response\n"+source, parser.SkipObjectResolution)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	config := types.Config{Importer: importer.Default()}
	pkg, err := config.Check("example.com/response", fileSet, []*ast.File{file}, nil)
	if err != nil {
		t.Fatalf("type check: %v", err)
	}
	return pkg
}

func generated(t *testing.T, source string, roots ...string) string {
	t.Helper()
	typeScript, err := apitypes.TypeScript(checked(t, source), roots)
	if err != nil {
		t.Fatalf("TypeScript: %v", err)
	}
	return typeScript
}

func assertRefused(t *testing.T, source, wantError string) {
	t.Helper()
	typeScript, err := apitypes.TypeScript(checked(t, source), []string{"Trace"})
	if err == nil || err.Error() != wantError {
		t.Errorf("TypeScript error = %v, want %q; generated\n%s", err, wantError, typeScript)
	}
}

func assertContains(t *testing.T, typeScript, want string) {
	t.Helper()
	if !strings.Contains(typeScript, want) {
		t.Errorf("generated TypeScript lacks\n%s\nin\n%s", want, typeScript)
	}
}

func TestTypeScript_ARootStructBecomesAReadonlyJSONType(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tOutcome string `json:\"outcome\"`\n\tTLS bool `json:\"tls\"`\n\tCount int `json:\"count\"`\n}", "Trace")

	assertContains(t, typeScript, "export type TraceJSON = {\n  readonly outcome: string;\n  readonly tls: boolean;\n  readonly count: number;\n};\n")
}

func TestTypeScript_AnOmitemptyFieldIsOptional(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tTLS bool `json:\"tls,omitempty\"`\n}", "Trace")

	assertContains(t, typeScript, "  readonly tls?: boolean;\n")
}

func TestTypeScript_ASliceIsAReadonlyArray(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tServers []string `json:\"servers\"`\n}", "Trace")

	assertContains(t, typeScript, "  readonly servers: readonly string[];\n")
}

func TestTypeScript_AStructReachedFromARootGetsItsOwnTypeOnce(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tHops []hopResponse `json:\"hops\"`\n\tLast hopResponse `json:\"last\"`\n}\n"+
		"type hopResponse struct {\n\tOutcome string `json:\"outcome\"`\n}", "Trace")

	assertContains(t, typeScript, "  readonly hops: readonly HopJSON[];\n  readonly last: HopJSON;\n")
	if count := strings.Count(typeScript, "export type HopJSON = {\n  readonly outcome: string;\n};\n"); count != 1 {
		t.Errorf("HopJSON declared %d times, want once, in\n%s", count, typeScript)
	}
}

func TestTypeScript_RefusesATypeItCannotWrite(t *testing.T) {
	assertRefused(t, "type Trace struct {\n\tLabels map[string]string `json:\"labels\"`\n}",
		"Trace.Labels: unsupported type map[string]string")
}

func TestTypeScript_RefusesNumbersOtherThanInt(t *testing.T) {
	assertRefused(t, "type Trace struct {\n\tPriority int64 `json:\"priority\"`\n}",
		"Trace.Priority: unsupported type int64")
}

func TestTypeScript_AStringTypeWithConstantsIsAUnionOfTheirValues(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tOutcome Outcome `json:\"outcome\"`\n}\n"+
		"type Outcome string\nconst (\n\tOutcomeRouted Outcome = \"routed\"\n\tOutcomeNotFound Outcome = \"not found\"\n)\nconst unrelated = \"other\"", "Trace")

	assertContains(t, typeScript, "  readonly outcome: OutcomeJSON;\n")
	assertContains(t, typeScript, "export const outcomeValues = [\"routed\", \"not found\"] as const;\n"+
		"export type OutcomeJSON = (typeof outcomeValues)[number];\n")
}

func TestTypeScript_RefusesANamedTypeThatIsNeitherAStructNorStringConstants(t *testing.T) {
	assertRefused(t, "type Trace struct {\n\tZone Zone `json:\"zone\"`\n}\ntype Zone string",
		"Zone: a string type without constants")
	assertRefused(t, "type Trace struct {\n\tCount Count `json:\"count\"`\n}\ntype Count int\nconst One Count = 1",
		"Count: unsupported type int")
}

func TestTypeScript_AnEmbeddedStructsFieldsAreInlined(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tName string `json:\"name\"`\n\thostsResponse\n\tTLS bool `json:\"tls\"`\n}\n"+
		"type hostsResponse struct {\n\tHosts []string `json:\"hosts\"`\n\tZone Zone `json:\"zone\"`\n}\ntype Zone string\nconst ZoneLAN Zone = \"lan\"", "Trace")

	assertContains(t, typeScript, "  readonly name: string;\n  readonly hosts: readonly string[];\n  readonly zone: ZoneJSON;\n  readonly tls: boolean;\n")
	assertContains(t, typeScript, "export type ZoneJSON")
	if strings.Contains(typeScript, "HostsJSON") {
		t.Errorf("an embedded struct got a type of its own:\n%s", typeScript)
	}
}

func TestTypeScript_AnOmitemptyPointerIsAnOptionalFieldOfItsElement(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tEffective *hostsResponse `json:\"effective,omitempty\"`\n}\n"+
		"type hostsResponse struct {\n\tAny bool `json:\"any\"`\n}", "Trace")

	assertContains(t, typeScript, "  readonly effective?: HostsJSON;\n")
	assertContains(t, typeScript, "export type HostsJSON = {\n  readonly any: boolean;\n};\n")
}

func TestTypeScript_RefusesFieldsWhoseJSONItCannotTell(t *testing.T) {
	for name, test := range map[string]struct{ field, wantError string }{
		"no json tag":               {"Name string", "Trace.Name: no json tag"},
		"a pointer, null when nil":  {"Hosts *string `json:\"hosts\"`", "Trace.Hosts: a pointer without omitempty"},
		"an option other than omit": {"Count int `json:\"count,string\"`", "Trace.Count: unsupported json option \"string\""},
		"omitempty with another":    {"Count int `json:\"count,omitempty,string\"`", "Trace.Count: unsupported json option \"omitempty,string\""},
	} {
		t.Run(name, func(t *testing.T) {
			assertRefused(t, "type Trace struct {\n\t"+test.field+"\n}", test.wantError)
		})
	}
}

func TestTypeScript_LeavesOutFieldsJSONLeavesOut(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tName string `json:\"name\"`\n\tSecret string `json:\"-\"`\n\tcache map[string]string\n}", "Trace")

	assertContains(t, typeScript, "export type TraceJSON = {\n  readonly name: string;\n};\n")
}

func TestTypeScript_RefusesARootThatIsNoType(t *testing.T) {
	for name, source := range map[string]string{
		"missing":    "type Graph struct{}",
		"a function": "func Trace() {}",
		"an alias":   "type Trace = struct{}",
	} {
		t.Run(name, func(t *testing.T) {
			assertRefused(t, source, "Trace: no named type in package response")
		})
	}
}

func TestTypeScript_RefusesTwoTypesOfOneName(t *testing.T) {
	assertRefused(t, "type Trace struct {\n\tA hop `json:\"a\"`\n\tB hopResponse `json:\"b\"`\n}\ntype hop struct{}\ntype hopResponse struct{}",
		"HopJSON: the name of both example.com/response.hop and example.com/response.hopResponse")
}

func TestTypeScript_RefusesAJSONNameTwiceInOneType(t *testing.T) {
	assertRefused(t, "type Trace struct {\n\tName string `json:\"name\"`\n\tnamed\n}\ntype named struct {\n\tName string `json:\"name\"`\n}",
		"Trace: the JSON name \"name\" twice")
}

func TestTypeScript_StartsWithTheGeneratedCodeNotice(t *testing.T) {
	typeScript := generated(t, "type Trace struct{}", "Trace")

	if want := "// Code generated by internal/apitypes from example.com/response; DO NOT EDIT.\n\n"; !strings.HasPrefix(typeScript, want) {
		t.Errorf("generated TypeScript starts\n%s\nwant\n%s", typeScript, want)
	}
}

func TestTypeScript_ATagWithoutANameKeepsTheFieldName(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\tCount int `json:\",omitempty\"`\n\tTotal int `json:\",omitempty\"`\n}", "Trace")

	assertContains(t, typeScript, "  readonly Count?: number;\n  readonly Total?: number;\n")
}

func TestTypeScript_ATaggedEmbeddedStructIsAFieldOrLeftOut(t *testing.T) {
	typeScript := generated(t, "type Trace struct {\n\thostsResponse `json:\"hosts\"`\n\tpathsResponse `json:\"-\"`\n}\n"+
		"type hostsResponse struct {\n\tAny bool `json:\"any\"`\n}\ntype pathsResponse struct {\n\tPaths []string `json:\"paths\"`\n}", "Trace")

	assertContains(t, typeScript, "export type TraceJSON = {\n  readonly hosts: HostsJSON;\n};\n")
	assertContains(t, typeScript, "export type HostsJSON = {\n  readonly any: boolean;\n};\n")
}

func TestTypeScript_RefusesATypeThatMarshalsItself(t *testing.T) {
	for name, method := range map[string]string{
		"as JSON": "func (when) MarshalJSON() ([]byte, error) { return nil, nil }",
		"as text": "func (*when) MarshalText() ([]byte, error) { return nil, nil }",
	} {
		t.Run(name, func(t *testing.T) {
			assertRefused(t, "type Trace struct {\n\tAt when `json:\"at\"`\n}\ntype when struct{}\n"+method,
				"when: marshals itself, its JSON is not its Go type")
		})
	}
}

// encoding/json never leaves a struct value out, so optional would be wrong.
func TestTypeScript_RefusesOmitemptyOnAStructValue(t *testing.T) {
	assertRefused(t, "type Trace struct {\n\tHosts hostsResponse `json:\"hosts,omitempty\"`\n}\ntype hostsResponse struct{}",
		"Trace.Hosts: omitempty on a struct, which encoding/json always writes")
}

func TestTypeScript_NamesTheFirstClashOfNamesEveryTime(t *testing.T) {
	source := "type Trace struct {\n\tA hop `json:\"a\"`\n\tB hopResponse `json:\"b\"`\n\tC way `json:\"c\"`\n\tD wayResponse `json:\"d\"`\n}\n" +
		"type hop struct{}\ntype hopResponse struct{}\ntype way struct{}\ntype wayResponse struct{}"
	for range 20 {
		assertRefused(t, source, "HopJSON: the name of both example.com/response.hop and example.com/response.hopResponse")
	}
}
