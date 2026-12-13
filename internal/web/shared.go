package web

import (
	"context"
	"sync"
	"time"
)

// sharedSource lets concurrent requests share one in-flight fetch, so a
// polling UI or several tabs don't multiply the load on Traefik.
type sharedSource struct {
	source  Source
	timeout time.Duration

	mu       sync.Mutex
	inFlight *fetch
}

type fetch struct {
	done     chan struct{}
	snapshot Snapshot
	err      error
}

// get joins the running fetch or starts one. The fetch is detached from the
// caller (bounded by timeout instead), so one client leaving doesn't fail the
// others; each caller still stops waiting when its own ctx ends.
func (s *sharedSource) get(ctx context.Context) (Snapshot, error) {
	s.mu.Lock()
	f := s.inFlight
	if f == nil {
		f = &fetch{done: make(chan struct{})}
		s.inFlight = f
		go s.run(context.WithoutCancel(ctx), f)
	}
	s.mu.Unlock()

	select {
	case <-f.done:
		return f.snapshot, f.err
	case <-ctx.Done():
		return Snapshot{}, ctx.Err()
	}
}

func (s *sharedSource) run(ctx context.Context, f *fetch) {
	ctx, cancel := context.WithTimeout(ctx, s.timeout)
	defer cancel()
	f.snapshot, f.err = s.source(ctx)

	s.mu.Lock()
	s.inFlight = nil
	s.mu.Unlock()
	close(f.done)
}
