package web

import (
	"log/slog"
	"net/http"
	"strings"
	"time"
)

// withRequestLog logs each API request at debug with its method, path, status
// and duration. Never the query: a traced URL there may carry tokens. The page
// and its files are left out, so loading the UI adds no lines.
func withRequestLog(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isAPIRequest(r) {
			next.ServeHTTP(w, r)
			return
		}
		started := time.Now()
		recorder := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(recorder, r)
		logger.DebugContext(r.Context(), "request", slog.String("method", r.Method), slog.String("path", r.URL.Path),
			slog.Int("status", recorder.status), durationAttributes(time.Since(started)))
	})
}

// durationAttributes give a duration in nanoseconds for tools and as text
// ("20.06ms") for people reading the log.
func durationAttributes(duration time.Duration) slog.Attr {
	return slog.Group("", slog.Duration("duration", duration), slog.String("durationText", duration.String()))
}

func isAPIRequest(r *http.Request) bool { return strings.HasPrefix(r.URL.Path, "/api/") }

// statusRecorder remembers the status a handler answered with; one that only
// writes a body answers 200.
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}
