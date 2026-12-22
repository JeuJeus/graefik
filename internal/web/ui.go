package web

import (
	"embed"
	"io/fs"
	"net/http"
	"strings"
)

// uiFiles lists the served files explicitly, so sources, tests or other files
// next to them can never end up in the binary. ui/dist holds only what
// tsconfig.build.json compiles (no tests).
//
//go:embed ui/index.html ui/favicon.svg ui/icon-192.png ui/icon-512.png ui/manifest.webmanifest ui/dist/*/*.js ui/styles/*.css ui/icons/*.svg
var uiFiles embed.FS

const manifestPath = "ui/manifest.webmanifest"

// registerUI serves the page at / and its files at /ui/... — files only, no
// directory listings.
func registerUI(mux *http.ServeMux) {
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, uiFiles, "ui/index.html")
	})
	files := http.FileServerFS(uiFiles)
	mux.HandleFunc("GET /ui/", func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		if info, err := fs.Stat(uiFiles, name); err != nil || info.IsDir() {
			http.NotFound(w, r)
			return
		}
		if name == manifestPath {
			// The standard library's table has no entry for .webmanifest.
			w.Header().Set("Content-Type", "application/manifest+json")
		}
		files.ServeHTTP(w, r)
	})
}
