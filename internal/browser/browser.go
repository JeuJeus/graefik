// Package browser answers the UI's two API calls from a snapshot text instead
// of a running Traefik: the same graph and trace JSON the HTTP adapter serves,
// as plain values. It is pure, so the WebAssembly entry only binds it to JavaScript.
package browser

import (
	"encoding/json"
	"errors"
	"strings"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/response"
	"github.com/JeuJeus/graefik/internal/trace"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

// HTTP statuses, spelled out because net/http would add about 2 MB to the module.
const (
	statusOK                    = 200
	statusRequestEntityTooLarge = 413
	statusInternalServerError   = 500
)

// Answer is what the HTTP adapter would have answered: a status and a body.
type Answer struct {
	Status int
	Body   string
}

// Graph is the routing graph of the snapshot, as GET /api/graph serves it.
func Graph(snapshotText string) Answer {
	routing, refusal := decodeSnapshot(snapshotText)
	if refusal != nil {
		return *refusal
	}
	routingGraph, err := graph.Build(routing)
	if err != nil {
		return refused(response.StatusBadRequest, "invalid snapshot")
	}
	return answered(response.GraphOf(routingGraph))
}

// decodeSnapshot is the snapshot's routing, or the answer that refuses it
// with a fixed message that never echoes the input.
func decodeSnapshot(snapshotText string) (graph.Routing, *Answer) {
	routing, err := wire.DecodeSnapshot(strings.NewReader(snapshotText))
	switch {
	case errors.Is(err, wire.ErrSnapshotTooLarge):
		refusal := refused(statusRequestEntityTooLarge, "snapshot too large")
		return graph.Routing{}, &refusal
	case err != nil:
		refusal := refused(response.StatusBadRequest, "invalid snapshot")
		return graph.Routing{}, &refusal
	}
	return routing, nil
}

// refused is an error answer in the form of http.Error.
func refused(status int, message string) Answer {
	return Answer{Status: status, Body: message + "\n"}
}

// answered is the JSON body as the HTTP adapter encodes it.
func answered(body any) Answer {
	var encoded strings.Builder
	if err := json.NewEncoder(&encoded).Encode(body); err != nil {
		return refused(statusInternalServerError, "encoding failed")
	}
	return Answer{Status: statusOK, Body: encoded.String()}
}

// Trace is where a request for rawURL on entryPoint ends up, as GET /api/trace
// serves it.
func Trace(snapshotText, entryPoint, rawURL string) Answer {
	routing, refusal := decodeSnapshot(snapshotText)
	if refusal != nil {
		return *refusal
	}
	hops, err := trace.Request(routing, entryPoint, rawURL)
	if status, message, isBadInput := response.TraceRefusal(err); isBadInput {
		return refused(status, message)
	}
	if err != nil {
		return refused(statusInternalServerError, "trace failed")
	}
	return answered(response.TraceOf(hops))
}
