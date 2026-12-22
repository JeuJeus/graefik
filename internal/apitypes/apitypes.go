// Package apitypes writes the TypeScript types of the JSON the response
// package encodes, so the UI's types follow the Go types. It is pure: it reads
// a type-checked package and returns text.
package apitypes

import (
	"cmp"
	"errors"
	"fmt"
	"go/constant"
	"go/types"
	"reflect"
	"slices"
	"strconv"
	"strings"

	"github.com/samber/lo"
)

// TypeScript is the TypeScript form of the JSON the named root types of pkg
// encode to, with every type they reach.
func TypeScript(pkg *types.Package, roots []string) (string, error) {
	rootTypes, err := namedTypes(pkg, roots)
	if err != nil {
		return "", err
	}
	reached := reachable(rootTypes)
	if err := distinctNames(reached); err != nil {
		return "", err
	}
	declarations, err := declarationsOf(reached)
	if err != nil {
		return "", err
	}
	return strings.Join(declarations, "\n"), nil
}

func namedTypes(pkg *types.Package, names []string) ([]*types.Named, error) {
	named := make([]*types.Named, 0, len(names))
	for _, name := range names {
		found, isNamed := namedType(pkg.Scope().Lookup(name))
		if !isNamed {
			return nil, fmt.Errorf("%s: no named type in package %s", name, pkg.Name())
		}
		named = append(named, found)
	}
	return named, nil
}

func namedType(object types.Object) (*types.Named, bool) {
	if object == nil {
		return nil, false
	}
	named, isNamed := object.Type().(*types.Named)
	_, isTypeName := object.(*types.TypeName)
	return named, isNamed && isTypeName
}

// distinctNames refuses two types that would share a TypeScript name.
func distinctNames(reached []*types.Named) error {
	for _, sameName := range lo.GroupBy(reached, typeName) {
		if len(sameName) > 1 {
			return fmt.Errorf("%s: the name of both %s and %s", typeName(sameName[0]),
				types.TypeString(sameName[0], nil), types.TypeString(sameName[1], nil))
		}
	}
	return nil
}

func declarationsOf(reached []*types.Named) ([]string, error) {
	declarations := make([]string, 0, len(reached))
	for _, named := range reached {
		declaration, err := declaration(named)
		if err != nil {
			return nil, err
		}
		declarations = append(declarations, declaration)
	}
	return declarations, nil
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
	return lo.FlatMap(jsonFields(named, structType), func(field jsonField, _ int) []*types.Named { return namedIn(field.Type()) })
}

func namedIn(goType types.Type) []*types.Named {
	switch goType := goType.(type) {
	case *types.Named:
		return []*types.Named{goType}
	case *types.Slice:
		return namedIn(goType.Elem())
	case *types.Pointer:
		return namedIn(goType.Elem())
	default:
		return nil
	}
}

// jsonField is a field as encoding/json writes it, with the struct that
// declares it.
type jsonField struct {
	*types.Var
	tag   reflect.StructTag
	owner *types.Named
}

// jsonFields are the fields of owner, a struct, that encoding/json writes,
// in order; an embedded struct's fields count as owner's, as encoding/json
// inlines them.
func jsonFields(owner *types.Named, structType *types.Struct) []jsonField {
	return lo.FlatMap(lo.Range(structType.NumFields()), func(i int, _ int) []jsonField {
		field := jsonField{Var: structType.Field(i), tag: reflect.StructTag(structType.Tag(i)), owner: owner}
		embedded, isEmbedded := embeddedStruct(field)
		switch {
		case isEmbedded:
			return jsonFields(embedded, embedded.Underlying().(*types.Struct))
		case isLeftOut(field):
			return nil
		default:
			return []jsonField{field}
		}
	})
}

// isLeftOut reports whether encoding/json leaves field out: unexported, or
// tagged "-".
func isLeftOut(field jsonField) bool {
	return !field.Exported() || field.tag.Get("json") == "-"
}

func embeddedStruct(field jsonField) (*types.Named, bool) {
	named, isNamed := field.Type().(*types.Named)
	_, isStruct := field.Type().Underlying().(*types.Struct)
	return named, field.Embedded() && isNamed && isStruct
}

// declaration is the TypeScript declaration of named: an object type for a
// struct, a union of its constants' values for a string type.
func declaration(named *types.Named) (string, error) {
	switch underlying := named.Underlying().(type) {
	case *types.Struct:
		return structDeclaration(named, underlying)
	case *types.Basic:
		return enumDeclaration(named, underlying)
	default:
		return "", fmt.Errorf("%s: %w", named.Obj().Name(), unsupported(underlying))
	}
}

// enumDeclaration lists the values of named's constants, in the order they
// are declared, and names their union.
func enumDeclaration(named *types.Named, underlying *types.Basic) (string, error) {
	constants := constantsOf(named)
	switch {
	case underlying.Kind() != types.String:
		return "", fmt.Errorf("%s: %w", named.Obj().Name(), unsupported(underlying))
	case len(constants) == 0:
		return "", fmt.Errorf("%s: a string type without constants", named.Obj().Name())
	}
	values := lo.Map(constants, func(c *types.Const, _ int) string { return strconv.Quote(constant.StringVal(c.Val())) })
	valuesName := lowerFirst(baseName(named)) + "Values"
	return fmt.Sprintf("export const %s = [%s] as const;\nexport type %s = (typeof %s)[number];\n",
		valuesName, strings.Join(values, ", "), typeName(named), valuesName), nil
}

// constantsOf are the constants of type named in its package, in the order
// they are declared.
func constantsOf(named *types.Named) []*types.Const {
	scope := named.Obj().Pkg().Scope()
	constants := lo.FilterMap(scope.Names(), func(name string, _ int) (*types.Const, bool) {
		c, isConstant := scope.Lookup(name).(*types.Const)
		return c, isConstant && types.Identical(c.Type(), named)
	})
	return slices.SortedFunc(slices.Values(constants), func(a, b *types.Const) int { return cmp.Compare(a.Pos(), b.Pos()) })
}

func structDeclaration(named *types.Named, structType *types.Struct) (string, error) {
	fields := jsonFields(named, structType)
	if twice := lo.FindDuplicatesBy(fields, tagName); len(twice) > 0 {
		return "", fmt.Errorf("%s: the JSON name %q twice", named.Obj().Name(), tagName(twice[0]))
	}
	lines := make([]string, 0, len(fields))
	for _, field := range fields {
		line, err := fieldLine(field)
		if err != nil {
			return "", fmt.Errorf("%s.%s: %w", field.owner.Obj().Name(), field.Name(), err)
		}
		lines = append(lines, line)
	}
	return fmt.Sprintf("export type %s = {\n%s};\n", typeName(named), strings.Join(lines, "")), nil
}

func fieldLine(field jsonField) (string, error) {
	name, isOptional, err := jsonName(field)
	if err != nil {
		return "", err
	}
	if _, isPointer := field.Type().(*types.Pointer); isPointer && !isOptional {
		return "", errors.New("a pointer without omitempty")
	}
	fieldType, err := typeScriptType(field.Type())
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("  readonly %s%s: %s;\n", name, lo.Ternary(isOptional, "?", ""), fieldType), nil
}

// jsonName is the name field has in JSON and whether omitempty may leave it
// out; any other option is refused.
func jsonName(field jsonField) (name string, isOptional bool, err error) {
	tag, hasTag := field.tag.Lookup("json")
	if !hasTag {
		return "", false, errors.New("no json tag")
	}
	if options := tagOptions(tag); options != "" && options != "omitempty" {
		return "", false, fmt.Errorf("unsupported json option %q", options)
	}
	return tagName(field), tagOptions(tag) == "omitempty", nil
}

func tagName(field jsonField) string {
	name, _, _ := strings.Cut(field.tag.Get("json"), ",")
	return name
}

func tagOptions(tag string) string {
	_, options, _ := strings.Cut(tag, ",")
	return options
}

func typeScriptType(goType types.Type) (string, error) {
	switch goType := goType.(type) {
	case *types.Named:
		return typeName(goType), nil
	case *types.Slice:
		element, err := typeScriptType(goType.Elem())
		return "readonly " + element + "[]", err
	case *types.Pointer:
		return typeScriptType(goType.Elem())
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
	base := baseName(named)
	return strings.ToUpper(base[:1]) + base[1:] + "JSON"
}

func baseName(named *types.Named) string {
	return strings.TrimSuffix(named.Obj().Name(), "Response")
}

func lowerFirst(name string) string {
	return strings.ToLower(name[:1]) + name[1:]
}
