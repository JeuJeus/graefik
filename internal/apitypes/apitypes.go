// Package apitypes writes the TypeScript types of the JSON the response
// package encodes, so the UI's types follow the Go types. It is pure: it reads
// a type-checked package and returns text.
package apitypes

import (
	"fmt"
	"go/types"
	"reflect"
	"slices"
	"strings"

	"github.com/samber/lo"
)

// TypeScript is the TypeScript form of the JSON the named root types of pkg
// encode to, with every type they reach.
func TypeScript(pkg *types.Package, roots []string) (string, error) {
	rootTypes := lo.Map(roots, func(root string, _ int) *types.Named { return pkg.Scope().Lookup(root).Type().(*types.Named) })
	reached := reachable(rootTypes)
	declarations := make([]string, 0, len(reached))
	for _, named := range reached {
		declaration, err := structDeclaration(named)
		if err != nil {
			return "", err
		}
		declarations = append(declarations, declaration)
	}
	return strings.Join(declarations, "\n"), nil
}

// reachable are roots and the named types their fields reach, each once, in
// the order they are first reached.
func reachable(roots []*types.Named) []*types.Named {
	var reached []*types.Named
	for queue := roots; len(queue) > 0; queue = queue[1:] {
		if slices.Contains(reached, queue[0]) {
			continue
		}
		reached = append(reached, queue[0])
		queue = append(queue, referenced(queue[0])...)
	}
	return reached
}

// referenced are the named types the fields of named, a struct, refer to.
func referenced(named *types.Named) []*types.Named {
	structType, isStruct := named.Underlying().(*types.Struct)
	if !isStruct {
		return nil
	}
	return lo.FlatMap(fieldsOf(structType), func(field *types.Var, _ int) []*types.Named { return namedIn(field.Type()) })
}

func namedIn(goType types.Type) []*types.Named {
	switch goType := goType.(type) {
	case *types.Named:
		return []*types.Named{goType}
	case *types.Slice:
		return namedIn(goType.Elem())
	default:
		return nil
	}
}

func fieldsOf(structType *types.Struct) []*types.Var {
	return slices.Collect(structType.Fields())
}

func structDeclaration(named *types.Named) (string, error) {
	structType := named.Underlying().(*types.Struct)
	fields := make([]string, 0, structType.NumFields())
	for i := range structType.NumFields() {
		field, err := fieldLine(structType.Field(i), structType.Tag(i))
		if err != nil {
			return "", fmt.Errorf("%s.%s: %w", named.Obj().Name(), structType.Field(i).Name(), err)
		}
		fields = append(fields, field)
	}
	return fmt.Sprintf("export type %s = {\n%s};\n", typeName(named), strings.Join(fields, "")), nil
}

func fieldLine(field *types.Var, tag string) (string, error) {
	fieldType, err := typeScriptType(field.Type())
	if err != nil {
		return "", err
	}
	name, options, _ := strings.Cut(reflect.StructTag(tag).Get("json"), ",")
	return fmt.Sprintf("  readonly %s%s: %s;\n", name, optionalMark(options), fieldType), nil
}

func optionalMark(options string) string {
	if options == "omitempty" {
		return "?"
	}
	return ""
}

func typeScriptType(goType types.Type) (string, error) {
	switch goType := goType.(type) {
	case *types.Named:
		return typeName(goType), nil
	case *types.Slice:
		element, err := typeScriptType(goType.Elem())
		return "readonly " + element + "[]", err
	case *types.Basic:
		return basicType(goType)
	default:
		return "", unsupported(goType)
	}
}

// basicType is the TypeScript type of basic. Of the numbers only int is
// written: an int64 may lose precision as a JSON number.
func basicType(basic *types.Basic) (string, error) {
	switch basic.Kind() {
	case types.String:
		return "string", nil
	case types.Bool:
		return "boolean", nil
	case types.Int:
		return "number", nil
	default:
		return "", unsupported(basic)
	}
}

func unsupported(goType types.Type) error {
	return fmt.Errorf("unsupported type %s", types.TypeString(goType, nil))
}

// typeName is the TypeScript name of named: a response type's name without
// its Response suffix, capitalized, with JSON appended.
func typeName(named *types.Named) string {
	base := strings.TrimSuffix(named.Obj().Name(), "Response")
	return strings.ToUpper(base[:1]) + base[1:] + "JSON"
}
