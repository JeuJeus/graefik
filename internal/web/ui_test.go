package web_test

import (
	"net/http"
	"regexp"
	"strings"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/web"
)

func TestUI_ServesPagesAndAssetsWithCorrectTypes(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())
	tests := map[string]struct {
		path            string
		wantContentType string
	}{
		"index page":        {path: "/", wantContentType: "text/html; charset=utf-8"},
		"app script":        {path: "/ui/dist/shell/app.js", wantContentType: "text/javascript; charset=utf-8"},
		"graph module":      {path: "/ui/dist/model/graph.js", wantContentType: "text/javascript; charset=utf-8"},
		"scene module":      {path: "/ui/dist/graph/scene.js", wantContentType: "text/javascript; charset=utf-8"},
		"favicon":           {path: "/ui/favicon.svg", wantContentType: "image/svg+xml"},
		"manifest":          {path: "/ui/manifest.webmanifest", wantContentType: "application/manifest+json"},
		"snapshot icon":     {path: "/ui/icons/snapshot.svg", wantContentType: "image/svg+xml"},
		"reload icon":       {path: "/ui/icons/reload.svg", wantContentType: "image/svg+xml"},
		"theme-system icon": {path: "/ui/icons/theme-system.svg", wantContentType: "image/svg+xml"},
		"theme-light icon":  {path: "/ui/icons/theme-light.svg", wantContentType: "image/svg+xml"},
		"theme-dark icon":   {path: "/ui/icons/theme-dark.svg", wantContentType: "image/svg+xml"},
		"keys icon":         {path: "/ui/icons/keys.svg", wantContentType: "image/svg+xml"},
		"legend icon":       {path: "/ui/icons/legend.svg", wantContentType: "image/svg+xml"},
		"small icon":        {path: "/ui/icon-192.png", wantContentType: "image/png"},
		"large icon":        {path: "/ui/icon-512.png", wantContentType: "image/png"},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			rec := get(t, handler, tt.path)

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
			}
			if got := rec.Header().Get("Content-Type"); got != tt.wantContentType {
				t.Errorf("Content-Type = %q, want %q", got, tt.wantContentType)
			}
		})
	}
}

func TestUI_ServesEveryStylesheetTheIndexPageLinksAsCSS(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())

	stylesheets := linkedStylesheets(get(t, handler, "/").Body.String())

	if len(stylesheets) == 0 {
		t.Fatal("index page links no stylesheet")
	}
	for _, path := range stylesheets {
		rec := get(t, handler, path)
		if contentType := rec.Header().Get("Content-Type"); rec.Code != http.StatusOK || contentType != "text/css; charset=utf-8" {
			t.Errorf("%s: status %d, Content-Type %q", path, rec.Code, contentType)
		}
	}
}

var stylesheetLink = regexp.MustCompile(`<link rel="stylesheet" href="([^"]+)">`)

func linkedStylesheets(page string) []string {
	return lo.Map(stylesheetLink.FindAllStringSubmatch(page, -1), func(match []string, _ int) string { return match[1] })
}

func TestUI_IndexPageShowsNameAndFavicon(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())

	body := get(t, handler, "/").Body.String()

	for name, want := range map[string]string{
		"title":              "<title>Graefik</title>",
		"heading":            "<h1>Graefik</h1>",
		"favicon link":       `<link rel="icon" href="/ui/favicon.svg" type="image/svg+xml">`,
		"manifest link":      `<link rel="manifest" href="/ui/manifest.webmanifest" crossorigin="use-credentials">`,
		"light theme colour": `<meta name="theme-color" content="#f8fafb" media="(prefers-color-scheme: light)">`,
		"dark theme colour":  `<meta name="theme-color" content="#1a2129" media="(prefers-color-scheme: dark)">`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("index page has no %s: %s", name, want)
		}
	}
}

func TestUI_NoDirectoryListingsOrSources(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())
	for _, path := range []string{"/ui/", "/ui/dist/", "/ui/src/model/graph.ts", "/ui/src/model/graph.test.ts"} {
		t.Run(path, func(t *testing.T) {
			if rec := get(t, handler, path); rec.Code != http.StatusNotFound {
				t.Errorf("status = %d, want %d", rec.Code, http.StatusNotFound)
			}
		})
	}
}
