package main

import (
	"context"
	"io"
	"net/http"

	"github.com/JeuJeus/graefik/internal/traefik"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

// exportSnapshot writes the Traefik API's lists as a snapshot file, without
// middleware secrets, for the browser demo.
func exportSnapshot(ctx context.Context, getenv func(string) string, out io.Writer) error {
	apiURL, timeout, accessErr := loadTraefikAccess(getenv)
	if accessErr != nil {
		return accessErr
	}
	client, clientErr := traefik.NewClient(apiURL, &http.Client{Timeout: timeout})
	if clientErr != nil {
		return clientErr
	}
	snapshot, snapshotErr := client.Snapshot(ctx, commaSeparated(getenv("GRAEFIK_PUBLIC_ENTRYPOINTS")))
	if snapshotErr != nil {
		return snapshotErr
	}
	return wire.WriteSnapshot(out, snapshot)
}
