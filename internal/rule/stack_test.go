package rule_test

import (
	"errors"
	"runtime/debug"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/rule"
)

// boundedStack is a fixed stack like the one a WebAssembly build may run on
// (TinyGo's does not grow): ample for any rule within MaxRuleDepth, far too
// small to follow the nesting the length limit alone would allow.
const boundedStack = 1 << 20

// Rules are untrusted: one nested far deeper than MaxRuleDepth is refused
// before any parsing follows its nesting, so parsing it needs no more stack
// than an allowed rule. Exceeding the bound crashes the test binary.
func TestParseRule_DeepestRulesWithinTheLengthLimit_ParseOnABoundedStack(t *testing.T) {
	host := "Host(`a`)"
	rules := map[string]string{
		"allowed depth": strings.Repeat("(", rule.MaxRuleDepth) + host + strings.Repeat(")", rule.MaxRuleDepth),
		"parentheses":   strings.Repeat("(", 8000) + host + strings.Repeat(")", 8000),
		"negations":     strings.Repeat("!", rule.MaxRuleLength-len(host)) + host,
		"calls":         strings.Repeat("Host(", 3000) + "`a`" + strings.Repeat(")", 3000),
		"brackets":      "Host(" + strings.Repeat("[", 8000) + strings.Repeat("]", 8000) + ")",
	}
	defer debug.SetMaxStack(debug.SetMaxStack(boundedStack))
	for name, ruleText := range rules {
		_, err := rule.ParseRule(ruleText)
		if name != "allowed depth" && !errors.Is(err, rule.ErrInvalidRule) {
			t.Errorf("%s: error = %v, want ErrInvalidRule", name, err)
		}
	}
}
