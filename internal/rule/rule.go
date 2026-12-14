// Package rule parses Traefik v3 router rules and evaluates them against a
// request, as Traefik's HTTP muxer does.
package rule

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

// MaxRuleDepth bounds how deeply ParseRule accepts a rule to nest: the
// operators and parentheses around its deepest matcher. Real rules nest a
// handful of levels. A small fixed depth bounds every function that follows
// the nesting on its own, whatever MaxRuleLength is. Traefik itself stops
// only at go/parser's limit (100,000 levels), so a rule between 101 and that
// still routes there while we show it as invalid; flagging it is accepted.
const MaxRuleDepth = 100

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
	return toExpr(expr, 0)
}

// toExpr converts the Go syntax tree. depth counts the operators and
// parentheses around expr; going deeper than MaxRuleDepth stops the walk, so
// the recursion never exceeds that depth.
func toExpr(expr ast.Expr, depth int) (Expr, error) {
	if depth > MaxRuleDepth {
		return nil, fmt.Errorf("rule nested deeper than %d levels: %w", MaxRuleDepth, ErrInvalidRule)
	}
	switch node := expr.(type) {
	case *ast.ParenExpr:
		return toExpr(node.X, depth+1)
	case *ast.UnaryExpr:
		return toNot(node, depth)
	case *ast.BinaryExpr:
		return toBinary(node, depth)
	case *ast.CallExpr:
		return toMatcher(node)
	default:
		return nil, ErrInvalidRule
	}
}

func toNot(unary *ast.UnaryExpr, depth int) (Expr, error) {
	if unary.Op != token.NOT {
		return nil, ErrInvalidRule
	}
	operand, err := toExpr(unary.X, depth+1)
	if err != nil {
		return nil, err
	}
	return Not{Operand: operand}, nil
}

func toBinary(binary *ast.BinaryExpr, depth int) (Expr, error) {
	if binary.Op != token.LAND && binary.Op != token.LOR {
		return nil, ErrInvalidRule
	}
	left, err := toExpr(binary.X, depth+1)
	if err != nil {
		return nil, err
	}
	right, err := toExpr(binary.Y, depth+1)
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
