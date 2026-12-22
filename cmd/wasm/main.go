//go:build js && wasm

// Command wasm is graefik's pure core in the browser: it exposes the graph and
// trace answers of package browser to JavaScript, which hands it a snapshot
// text and gets {status, body} back. Nothing leaves the page.
package main

import (
	"syscall/js"

	"github.com/JeuJeus/graefik/internal/browser"
	"github.com/JeuJeus/graefik/internal/response"
)

func main() {
	js.Global().Set("graefik", map[string]any{
		"graph": js.FuncOf(graphCall),
		"trace": js.FuncOf(traceCall),
	})
	select {} // keep the module alive for JavaScript to call
}

// graphCall is graefik.graph(snapshotText).
func graphCall(_ js.Value, args []js.Value) any {
	texts, isValid := stringArguments(args, 1)
	if !isValid {
		return toJS(invalidCall())
	}
	return toJS(browser.Graph(texts[0]))
}

// The places of graefik.trace's arguments, and so their count.
const (
	traceSnapshotArgument = iota
	traceEntryPointArgument
	traceURLArgument
	traceArgumentCount
)

// traceCall is graefik.trace(snapshotText, entryPoint, url).
func traceCall(_ js.Value, args []js.Value) any {
	texts, isValid := stringArguments(args, traceArgumentCount)
	if !isValid {
		return toJS(invalidCall())
	}
	return toJS(browser.Trace(texts[traceSnapshotArgument], texts[traceEntryPointArgument], texts[traceURLArgument]))
}

// stringArguments are the call's arguments as Go strings, or false unless
// there are exactly count of them and all are JavaScript strings: anything
// else would be converted to text such as "undefined" and traced as input.
func stringArguments(args []js.Value, count int) ([]string, bool) {
	if len(args) != count {
		return nil, false
	}
	texts := make([]string, count)
	for i, arg := range args {
		if arg.Type() != js.TypeString {
			return nil, false
		}
		texts[i] = arg.String()
	}
	return texts, true
}

func invalidCall() browser.Answer {
	return browser.Answer{Status: response.StatusBadRequest, Body: "invalid call\n"}
}

func toJS(answer browser.Answer) any {
	return map[string]any{"status": answer.Status, "body": answer.Body}
}
