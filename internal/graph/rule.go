package graph

import (
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"strconv"
)

// Expr is a parsed router rule (Traefik v3 syntax): a Matcher, or Not, And
// or Or combining them.
type Expr interface{ isExpr() }

// Matcher is one matcher call, e.g. Host(`a.example`), with its name in
// Traefik's canonical spelling.
type Matcher struct {
	Name string
	Args []string
}

func (Matcher) isExpr() {}

// Not negates its operand.
type Not struct{ Operand Expr }

// And matches when both sides match.
type And struct{ Left, Right Expr }

// Or matches when either side matches.
type Or struct{ Left, Right Expr }

func (Not) isExpr() {}
func (And) isExpr() {}
func (Or) isExpr()  {}

// MaxRuleLength bounds the rules ParseRule accepts, in bytes: far above any
// real rule, low enough to keep parsing cheap.
const MaxRuleLength = 16 << 10

// ErrInvalidRule reports a rule Traefik's v3 syntax doesn't accept.
var ErrInvalidRule = errors.New("invalid rule")

// ParseRule parses a router rule. Traefik parses rules as Go expressions
// (vulcand/predicate on go/parser); so do we, accepting only the node types
// a rule may contain. Rules are untrusted input.
func ParseRule(rule string) (Expr, error) {
	if len(rule) > MaxRuleLength {
		return nil, fmt.Errorf("rule longer than %d bytes: %w", MaxRuleLength, ErrInvalidRule)
	}
	expr, err := parser.ParseExpr(rule)
	if err != nil {
		return nil, ErrInvalidRule
	}
	return toExpr(expr)
}

// toExpr converts the Go syntax tree; it recurses as deep as the rule nests,
// which the parser bounds.
func toExpr(expr ast.Expr) (Expr, error) {
	switch node := expr.(type) {
	case *ast.ParenExpr:
		return toExpr(node.X)
	case *ast.UnaryExpr:
		return toNot(node)
	case *ast.BinaryExpr:
		return toBinary(node)
	case *ast.CallExpr:
		return toMatcher(node)
	default:
		return nil, ErrInvalidRule
	}
}

func toNot(unary *ast.UnaryExpr) (Expr, error) {
	if unary.Op != token.NOT {
		return nil, ErrInvalidRule
	}
	operand, err := toExpr(unary.X)
	if err != nil {
		return nil, err
	}
	return Not{Operand: operand}, nil
}

func toBinary(binary *ast.BinaryExpr) (Expr, error) {
	if binary.Op != token.LAND && binary.Op != token.LOR {
		return nil, ErrInvalidRule
	}
	left, err := toExpr(binary.X)
	if err != nil {
		return nil, err
	}
	right, err := toExpr(binary.Y)
	if err != nil {
		return nil, err
	}
	if binary.Op == token.LAND {
		return And{Left: left, Right: right}, nil
	}
	return Or{Left: left, Right: right}, nil
}

func toMatcher(call *ast.CallExpr) (Expr, error) {
	ident, isIdent := call.Fun.(*ast.Ident)
	if !isIdent {
		return nil, ErrInvalidRule
	}
	name, arity, known := canonicalMatcher(ident.Name)
	if !known {
		return nil, fmt.Errorf("unknown matcher %q: %w", ident.Name, ErrInvalidRule)
	}
	if !arity.allows(len(call.Args)) {
		return nil, fmt.Errorf("matcher %s takes %s: %w", name, arity, ErrInvalidRule)
	}
	args, err := toStrings(call.Args)
	if err != nil {
		return nil, err
	}
	return Matcher{Name: name, Args: args}, nil
}

func toStrings(args []ast.Expr) ([]string, error) {
	values := make([]string, 0, len(args))
	for _, arg := range args {
		value, err := toString(arg)
		if err != nil {
			return nil, err
		}
		values = append(values, value)
	}
	return values, nil
}

func toString(arg ast.Expr) (string, error) {
	literal, isLiteral := arg.(*ast.BasicLit)
	if !isLiteral || literal.Kind != token.STRING {
		return "", ErrInvalidRule
	}
	value, err := strconv.Unquote(literal.Value)
	if err != nil {
		return "", ErrInvalidRule
	}
	return value, nil
}

// errRuleSyntaxV2 is why a rule in Traefik's v2 syntax isn't read.
var errRuleSyntaxV2 = errors.New("rule syntax v2 is not supported")

// readRule is r's rule, parsed, or why it isn't read: v2 syntax or
// unparseable.
func readRule(r Router) (Expr, error) {
	if r.RuleSyntax == "v2" {
		return nil, errRuleSyntaxV2
	}
	return ParseRule(r.Rule)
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
