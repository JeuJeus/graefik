// Package apitypes writes the TypeScript types of the JSON the response
// package encodes, so the UI's types follow the Go types. It is pure: it reads
// a type-checked package and returns text.
package apitypes

import (
	"fmt"
	"go/types"
	"reflect"
	"strings"
)

// TypeScript is the TypeScript form of the JSON the named root types of pkg
// encode to, with every type they reach.
func TypeScript(pkg *types.Package, roots []string) (string, error) {
	declarations := make([]string, 0, len(roots))
	for _, root := range roots {
		declaration, err := structDeclaration(pkg.Scope().Lookup(root).Type().(*types.Named))
		if err != nil {
			return "", err
		}
		declarations = append(declarations, declaration)
	}
	return strings.Join(declarations, "\n"), nil
}

func structDeclaration(named *types.Named) (string, error) {
	structType := named.Underlying().(*types.Struct)
	fields := make([]string, 0, structType.NumFields())
	for i := range structType.NumFields() {
		field, err := fieldLine(structType.Field(i), structType.Tag(i))
		if err != nil {
			return "", err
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
	basic, _ := goType.(*types.Basic)
	switch basic.Kind() {
	case types.String:
		return "string", nil
	case types.Bool:
		return "boolean", nil
	default:
		return "number", nil
	}
}

func typeName(named *types.Named) string {
	return named.Obj().Name() + "JSON"
}
