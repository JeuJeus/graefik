package wire_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Entrypoint middlewares stay as configured: an unqualified name belongs to
// the provider of each router using the entrypoint, not to one fixed provider.
func TestEntryPoints_ReturnsAddressRawMiddlewaresAndRedirectTarget(t *testing.T) {
	got := decodeList(t, "entrypoints", `[
		{"name": "web", "address": ":80", "transport": {"lifeCycle": {"graceTimeOut": "10s"}},
		 "http": {"redirections": {"entryPoint": {"to": "websecure", "scheme": "https", "permanent": true}}}},
		{"name": "websecure", "address": ":443", "http": {"middlewares": ["lan-allow", "headers@file"]}},
		{"name": "metrics", "address": ":8082"}
	]`).EntryPoints

	want := []graph.EntryPoint{
		{Name: "web", Address: ":80", RedirectTo: "websecure", RedirectScheme: "https"},
		{Name: "websecure", Address: ":443", Middlewares: []string{"lan-allow", "headers@file"}},
		{Name: "metrics", Address: ":8082"},
	}
	if !slices.EqualFunc(got, want, entryPointsEqual) {
		t.Errorf("entrypoints = %+v, want %+v", got, want)
	}
}

// The redirect scheme picks the handler the redirected request reaches on its
// target entrypoint: TLS routers for https, the others for http.
func TestEntryPoints_ReturnsRedirectScheme(t *testing.T) {
	got := decodeList(t, "entrypoints", `[
		{"name": "web", "address": ":80",
		 "http": {"redirections": {"entryPoint": {"to": "alt", "scheme": "http", "permanent": true}}}}
	]`).EntryPoints

	if len(got) != 1 || got[0].RedirectScheme != "http" {
		t.Errorf("entrypoints = %+v, want web with redirect scheme http", got)
	}
}

// Request options as the API reports them (apifacts): sanitizePath always,
// encodeQuerySemicolons only when set. A missing sanitizePath is off, as
// Traefik reads it (v3.8.1 server_entrypoint_tcp.go).
func TestEntryPoints_ReturnsRequestOptions(t *testing.T) {
	got := decodeList(t, "entrypoints", `[
		{"name": "web", "http": {"sanitizePath": true}},
		{"name": "raw", "http": {"sanitizePath": false, "encodeQuerySemicolons": true}},
		{"name": "bare"}
	]`).EntryPoints

	want := []graph.RequestOptions{{SanitizePath: true}, {EncodeQuerySemicolons: true}, {}}
	if gotOptions := lo.Map(got, func(ep graph.EntryPoint, _ int) graph.RequestOptions { return ep.Request }); !slices.Equal(gotOptions, want) {
		t.Errorf("request options = %+v, want %+v", gotOptions, want)
	}
}

// encodedCharacters is reported only when set, and then without the allow
// fields that are false (apifacts): each of those denies its character.
func TestEntryPoints_ReturnsDeniedEncodedCharacters(t *testing.T) {
	got := decodeList(t, "entrypoints", `[
		{"name": "strict", "http": {"encodedCharacters": {
			"allowEncodedBackSlash": true, "allowEncodedNullCharacter": true, "allowEncodedSemicolon": true,
			"allowEncodedPercent": true, "allowEncodedQuestionMark": true, "allowEncodedHash": true}}},
		{"name": "strictest", "http": {"encodedCharacters": {}}},
		{"name": "default", "http": {}}
	]`).EntryPoints

	want := [][]byte{[]byte("/"), []byte("/\\\x00;%?#"), nil}
	if gotDenied := lo.Map(got, func(ep graph.EntryPoint, _ int) []byte { return ep.DeniedEncodedCharacters }); !slices.EqualFunc(gotDenied, want, slices.Equal) {
		t.Errorf("denied encoded characters = %q, want %q", gotDenied, want)
	}
}

func entryPointsEqual(a, b graph.EntryPoint) bool {
	return a.Name == b.Name && a.Address == b.Address && a.RedirectTo == b.RedirectTo &&
		a.RedirectScheme == b.RedirectScheme && slices.Equal(a.Middlewares, b.Middlewares)
}
