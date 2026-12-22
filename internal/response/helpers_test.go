package response_test

import (
	"encoding/json"
	"testing"
)

// assertJSON checks value's JSON encoding. json.Marshal escapes HTML, like the
// encoders that serve these values; the web tests pin that the server does.
func assertJSON(t *testing.T, value any, want string) {
	t.Helper()
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	if got := string(encoded); got != want {
		t.Errorf("JSON =\n%s\nwant\n%s", got, want)
	}
}
