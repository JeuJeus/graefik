package wire_test

import (
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

const exampleSnapshot = `{
	"routers": [{"name": "app@file", "provider": "file", "using": ["web"], "service": "app", "rule": "Host(` + "`app.example`" + `)", "priority": 9223372036854775806, "status": "enabled"}],
	"entrypoints": [{"name": "web", "address": ":80"}],
	"middlewares": [{"name": "auth@file", "provider": "file", "type": "basicauth", "basicAuth": {"users": ["admin:hunter2-hash"]}}],
	"services": [{"name": "app@file", "status": "enabled", "loadBalancer": {"servers": [{"url": "http://user:secret@10.0.0.5:8080"}]}}]
}`

func TestDecodeSnapshot_FourLists_AreConvertedLikeTheLiveClientDoes(t *testing.T) {
	routing, err := wire.DecodeSnapshot(strings.NewReader(exampleSnapshot))
	if err != nil {
		t.Fatal(err)
	}

	router := routing.Routers[0]
	if router.Service != "app@file" || router.Priority != 9223372036854775806 {
		t.Errorf("router = %+v, want service qualified by its provider and the exact priority", router)
	}
	if routing.EntryPoints[0].Address != ":80" || routing.Middlewares[0].Type != "basicauth" {
		t.Errorf("entrypoints = %+v, middlewares = %+v", routing.EntryPoints, routing.Middlewares)
	}
	if got := routing.Services[0].Servers; len(got) != 1 || got[0] != "http://10.0.0.5:8080" {
		t.Errorf("servers = %v, want the URL without its credentials", got)
	}
}
