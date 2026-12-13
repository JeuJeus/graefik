// Package website_test checks the promises of the static project website that
// a browser would only reveal when they break: the CSP still allows the inline
// script, images have alt text and exist where the deploy copies them from.
package website_test

import (
	"crypto/sha256"
	"encoding/base64"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

var (
	inlineScriptPattern = regexp.MustCompile(`(?s)<script>(.*?)</script>`)
	cspPattern          = regexp.MustCompile(`<meta http-equiv="Content-Security-Policy" content="([^"]*)">`)
	imgPattern          = regexp.MustCompile(`<img\s[^>]*>`)
	altPattern          = regexp.MustCompile(`\salt="([^"]*)"`)
	srcPattern          = regexp.MustCompile(`\ssrc="([^"]+)"`)
	iconPattern         = regexp.MustCompile(`<link rel="icon" [^>]*href="([^"]+)"`)
)

// The deploy copies these repository directories into the site, so the
// images are never duplicated in git.
var deployedFrom = map[string]string{
	"img/":        "../res/img/screenshots/",
	"favicon.svg": "../internal/web/ui/favicon.svg",
}

func readPage(t *testing.T) string {
	t.Helper()
	page, err := os.ReadFile("index.html")
	if err != nil {
		t.Fatal(err)
	}
	return string(page)
}

func contentSecurityPolicy(t *testing.T, page string) string {
	t.Helper()
	match := cspPattern.FindStringSubmatch(page)
	if match == nil {
		t.Fatal("no Content-Security-Policy meta element")
	}
	return match[1]
}

func TestInlineScriptsAreAllowedByTheirHash(t *testing.T) {
	page := readPage(t)
	csp := contentSecurityPolicy(t, page)
	scripts := inlineScriptPattern.FindAllStringSubmatch(page, -1)
	if len(scripts) == 0 {
		t.Fatal("no inline script: the theme toggle is missing")
	}
	for _, script := range scripts {
		digest := sha256.Sum256([]byte(script[1]))
		source := "'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
		if !strings.Contains(csp, source) {
			t.Errorf("CSP %q does not allow the inline script, want %s", csp, source)
		}
	}
}

func TestPolicyRestrictsEverythingElseToTheSiteItself(t *testing.T) {
	csp := contentSecurityPolicy(t, readPage(t))
	for _, directive := range []string{"default-src 'self'", "base-uri 'none'", "form-action 'none'"} {
		if !strings.Contains(csp, directive) {
			t.Errorf("CSP %q lacks %q", csp, directive)
		}
	}
	for _, loosening := range []string{"'unsafe-inline'", "'unsafe-eval'", "http:", "https:", "*"} {
		if strings.Contains(csp, loosening) {
			t.Errorf("CSP %q contains %q", csp, loosening)
		}
	}
}

// An empty alt marks a decorative image (the logo beside the name); the
// screenshots carry the content, so they need a description.
func TestImagesHaveAltText(t *testing.T) {
	for _, img := range imgPattern.FindAllString(readPage(t), -1) {
		alt := altPattern.FindStringSubmatch(img)
		if alt == nil || (isScreenshot(img) && alt[1] == "") {
			t.Errorf("image without alt text: %s", img)
		}
	}
}

func isScreenshot(img string) bool {
	return strings.Contains(img, `src="img/`)
}

func TestReferencedImagesExistWhereTheDeployCopiesThemFrom(t *testing.T) {
	page := readPage(t)
	references := append(srcPattern.FindAllStringSubmatch(page, -1), iconPattern.FindAllStringSubmatch(page, -1)...)
	if len(references) == 0 {
		t.Fatal("the page references no images")
	}
	for _, reference := range references {
		if _, err := os.Stat(repositoryPath(reference[1])); err != nil {
			t.Errorf("%s: %v", reference[1], err)
		}
	}
}

func repositoryPath(sitePath string) string {
	for prefix, source := range deployedFrom {
		if rest, found := strings.CutPrefix(sitePath, prefix); found {
			return filepath.Join(source, rest)
		}
	}
	return sitePath
}
