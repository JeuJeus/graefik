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
//go:embed ui/index.html ui/favicon.svg ui/dist/*.js ui/style.css ui/vendor/cytoscape.esm.min.mjs
var uiFiles embed.FS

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
		files.ServeHTTP(w, r)
	})
}
