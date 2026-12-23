//go:build e2e

package e2e_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"testing"
	"time"
)

func getJSON(t *testing.T, url string, v any) {
	t.Helper()
	if err := tryGetJSON(t.Context(), url, v); err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
}

func getBody(t *testing.T, url string) string {
	t.Helper()
	resp, err := get(t.Context(), url, "")
	if err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read %s: %v", url, err)
	}
	return string(body)
}

func tryGetJSON(ctx context.Context, url string, v any) error {
	resp, err := get(ctx, url, "")
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", resp.StatusCode)
	}
	return json.NewDecoder(resp.Body).Decode(v)
}

// getStatusAndHeader returns status and header of the response to GET url,
// for checks that ignore the body. host as in get.
func getStatusAndHeader(t *testing.T, url, host string) (int, http.Header) {
	t.Helper()
	resp, err := get(t.Context(), url, host)
	if err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
	_ = resp.Body.Close()
	return resp.StatusCode, resp.Header
}

// get sends GET url with host as Host header ("" keeps the URL's host, as in
// net/http) and gives up after 5 s, including reading the body.
func get(ctx context.Context, url, host string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Host = host
	return (&http.Client{Timeout: 5 * time.Second}).Do(req)
}
