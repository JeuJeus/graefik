package graph_test

import (
	"fmt"
	"runtime/debug"
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

// boundedStack is a fixed stack like the one the WebAssembly build runs on
// (TinyGo's does not grow): ample for real routing, far too small to follow
// a nesting as deep as a snapshot can describe.
const boundedStack = 256 << 10

// inputNesting is deeper than any real configuration and well within what
// a pasted snapshot or labels can describe.
const inputNesting = 2000

// Parent routers come from labels: following a long chain of them must not
// take stack in proportion to its length.
func TestBuild_LongChainOfParentRouters_IsJudgedOnABoundedStack(t *testing.T) {
	routers := []graph.Router{{Name: "r0@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}}
	for level := 1; level <= inputNesting; level++ {
		routers = append(routers, graph.Router{Name: fmt.Sprintf("r%d@file", level), Parents: []string{fmt.Sprintf("r%d@file", level-1)}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/`)"})
	}
	bottom := fmt.Sprintf("r%d@file", inputNesting)
	routers[inputNesting].Service = "app@file"
	defer debug.SetMaxStack(debug.SetMaxStack(boundedStack))

	got, err := graph.Build(publicRouting(routers...))
	if err != nil {
		t.Fatal(err)
	}

	want := []graph.Finding{publicWithoutLogin(bottom, graph.Hosts{Names: []string{"a.example"}})}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// Chain middlewares come from labels too: flattening chains nested deep
// must not take stack in proportion to the nesting.
func TestFlattened_DeeplyNestedChains_FlattenOnABoundedStack(t *testing.T) {
	listed := []graph.Middleware{{Name: "m0@file", Type: "stripprefix"}}
	for level := 1; level <= inputNesting; level++ {
		listed = append(listed, graph.Middleware{Name: fmt.Sprintf("m%d@file", level), Type: "chain", Chain: []string{fmt.Sprintf("m%d@file", level-1)}})
	}
	defer debug.SetMaxStack(debug.SetMaxStack(boundedStack))

	got := graph.Flattened([]string{fmt.Sprintf("m%d@file", inputNesting)}, listed)

	if want := []string{"m0@file"}; !slices.Equal(got, want) {
		t.Errorf("Flattened = %v, want %v", got, want)
	}
}
