// Package crowdsec stands in for a CrowdSec bouncer plugin: it passes every
// request on, so the e2e setup needs no network to load it.
package crowdsec

import (
	"context"
	"net/http"
)

// Config is empty: the stand-in has nothing to configure.
type Config struct{}

// CreateConfig returns the default configuration.
func CreateConfig() *Config { return &Config{} }

type passThrough struct{ next http.Handler }

// New builds the middleware.
func New(_ context.Context, next http.Handler, _ *Config, _ string) (http.Handler, error) {
	return passThrough{next: next}, nil
}

func (p passThrough) ServeHTTP(w http.ResponseWriter, r *http.Request) { p.next.ServeHTTP(w, r) }
