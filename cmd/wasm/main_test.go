//go:build js && wasm

package main

import (
	"syscall/js"
	"testing"
)

const snapshot = `{"entrypoints": [{"name": "web", "address": ":80"}]}`

func TestGraphCall_WithASnapshotText_AnswersWithStatusAndBody(t *testing.T) {
	answer := graphCall(js.Undefined(), []js.Value{js.ValueOf(snapshot)}).(map[string]any)

	if answer["status"] != 200 || answer["body"] == "" {
		t.Errorf("answer = %v, want status 200 and a body", answer)
	}
}

func TestTraceCall_WithAnEntryPointAndAURL_AnswersWithStatusAndBody(t *testing.T) {
	args := []js.Value{js.ValueOf(snapshot), js.ValueOf("web"), js.ValueOf("http://app.example/")}

	answer := traceCall(js.Undefined(), args).(map[string]any)

	if answer["status"] != 200 {
		t.Errorf("answer = %v, want status 200", answer)
	}
}

func TestCalls_WithTheWrongArguments_AreRefused(t *testing.T) {
	notStrings := []js.Value{js.ValueOf(1), js.Null(), js.Undefined()}

	graphAnswer := graphCall(js.Undefined(), notStrings[:1]).(map[string]any)
	traceAnswer := traceCall(js.Undefined(), notStrings).(map[string]any)
	missing := graphCall(js.Undefined(), nil).(map[string]any)

	for _, answer := range []map[string]any{graphAnswer, traceAnswer, missing} {
		if answer["status"] != 400 || answer["body"] != "invalid call\n" {
			t.Errorf("answer = %v, want 400 and a fixed message", answer)
		}
	}
}
