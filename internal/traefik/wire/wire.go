// Package wire is Traefik's API as JSON: the fields graefik reads of its
// lists and their conversion into the graph model. It has no I/O and no
// net/http, so the live client and the browser's snapshot decoding share it.
package wire

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"

	"github.com/samber/lo"
)

// Item is an element of a list the Traefik API serves.
type Item[U any] interface {
	// Key is the name, unique in its list.
	Key() string
	// ToGraph is the item as the graph model has it.
	ToGraph() U
}

// ErrTooLarge reports JSON above the size limit.
var ErrTooLarge = errors.New("too large")

var errTrailingData = errors.New("unexpected trailing data")

// DecodeJSON decodes one JSON value of at most limit bytes and requires that
// nothing but whitespace follows it. Reading up to EOF also lets an HTTP
// connection be reused.
func DecodeJSON[T any](body io.Reader, limit int64) (T, error) {
	limited := &io.LimitedReader{R: body, N: limit + 1}
	decoder := json.NewDecoder(limited)
	var value T
	err := decoder.Decode(&value)
	if err == nil {
		err = requireEndOfInput(decoder)
	}
	switch {
	case limited.N <= 0:
		return value, fmt.Errorf("above %d bytes: %w", limit, ErrTooLarge)
	case err != nil:
		return value, fmt.Errorf("decode: %w", err)
	}
	return value, nil
}

func requireEndOfInput(decoder *json.Decoder) error {
	_, err := decoder.Token()
	switch {
	case err == io.EOF:
		return nil
	case err != nil:
		return fmt.Errorf("after the JSON value: %w", err)
	default:
		return fmt.Errorf("after the JSON value: %w", errTrailingData)
	}
}

// NewestPerName keeps one item per name: Traefik's config may change between
// pages and repeat an item, and the later page holds the newer copy. Items
// stay in the order their names first appeared.
func NewestPerName[T interface{ Key() string }](items []T) []T {
	newest := lo.KeyBy(items, T.Key)
	names := lo.Uniq(lo.Map(items, func(item T, _ int) string { return item.Key() }))
	return lo.Map(names, func(name string, _ int) T { return newest[name] })
}
