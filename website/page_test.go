// Package website_test checks the promises of the static project website that
// a browser would only reveal when they break: the CSP still allows the inline
// script, images have alt text and exist where the deploy copies them from.
package website_test

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"html"
	"image/png"
	"io/fs"
	"maps"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/samber/lo"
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
	"img/":           "../res/img/screenshots/",
	"favicon.svg":    "../internal/web/ui/favicon.svg",
	"og-preview.png": "../res/img/og-preview.png",
}

// siteURL is where the pages workflow publishes the site; link previews
// need absolute URLs.
const siteURL = "https://graefik.de/"

// sitePages returns every page of the site, by file name.
func sitePages(t *testing.T) map[string]string {
	t.Helper()
	site := os.DirFS(".")
	names, err := fs.Glob(site, "*.html")
	if err != nil || len(names) == 0 {
		t.Fatalf("no pages found: %v", err)
	}
	pages := make(map[string]string, len(names))
	for _, name := range names {
		page, err := fs.ReadFile(site, name)
		if err != nil {
			t.Fatal(err)
		}
		pages[name] = string(page)
	}
	return pages
}

func contentSecurityPolicy(t *testing.T, name, page string) string {
	t.Helper()
	match := cspPattern.FindStringSubmatch(page)
	if match == nil {
		t.Fatalf("%s: no Content-Security-Policy meta element", name)
	}
	return match[1]
}

func TestInlineScriptsAreAllowedByTheirHash(t *testing.T) {
	for name, page := range sitePages(t) {
		csp := contentSecurityPolicy(t, name, page)
		scripts := inlineScriptPattern.FindAllStringSubmatch(page, -1)
		if len(scripts) == 0 {
			t.Errorf("%s: no inline script: the theme toggle is missing", name)
		}
		for _, script := range scripts {
			digest := sha256.Sum256([]byte(script[1]))
			source := "'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
			if !strings.Contains(csp, source) {
				t.Errorf("%s: CSP %q does not allow the inline script, want %s", name, csp, source)
			}
		}
	}
}

func TestPolicyRestrictsEverythingElseToTheSiteItself(t *testing.T) {
	for name, page := range sitePages(t) {
		assertRestrictive(t, name, contentSecurityPolicy(t, name, page))
	}
}

func assertRestrictive(t *testing.T, name, csp string) {
	t.Helper()
	for _, directive := range []string{"default-src 'self'", "base-uri 'none'", "form-action 'none'"} {
		if !strings.Contains(csp, directive) {
			t.Errorf("%s: CSP %q lacks %q", name, csp, directive)
		}
	}
	for _, loosening := range []string{"'unsafe-inline'", "'unsafe-eval'", "http:", "https:", "*"} {
		if strings.Contains(csp, loosening) {
			t.Errorf("%s: CSP %q contains %q", name, csp, loosening)
		}
	}
}

// An empty alt marks a decorative image (the logo beside the name); the
// screenshots carry the content, so they need a description.
func TestImagesHaveAltText(t *testing.T) {
	for name, page := range sitePages(t) {
		for _, img := range imgPattern.FindAllString(page, -1) {
			alt := altPattern.FindStringSubmatch(img)
			if alt == nil || (isScreenshot(img) && alt[1] == "") {
				t.Errorf("%s: image without alt text: %s", name, img)
			}
		}
	}
}

func isScreenshot(img string) bool {
	return strings.Contains(img, `src="img/`)
}

func TestReferencedImagesExistWhereTheDeployCopiesThemFrom(t *testing.T) {
	for name, page := range sitePages(t) {
		references := append(srcPattern.FindAllStringSubmatch(page, -1), iconPattern.FindAllStringSubmatch(page, -1)...)
		if len(references) == 0 {
			t.Errorf("%s: the page references no images", name)
		}
		for _, reference := range references {
			if _, err := os.Stat(repositoryPath(reference[1])); err != nil {
				t.Errorf("%s: %s: %v", name, reference[1], err)
			}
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

var hrefPattern = regexp.MustCompile(`\shref="([^"]+)"`)

// German law (§ 5 DDG) and the GDPR want both one click away on every page.
func TestEveryPageLinksToImprintAndPrivacyPolicy(t *testing.T) {
	for name, page := range sitePages(t) {
		for _, link := range []string{`href="imprint-privacy-policy.html#imprint"`, `href="imprint-privacy-policy.html#privacy-policy"`} {
			if !strings.Contains(page, link) {
				t.Errorf("%s lacks the link %s", name, link)
			}
		}
	}
}

func TestLinksWithinTheSiteReachAnExistingPageAndSection(t *testing.T) {
	pages := sitePages(t)
	for name, page := range pages {
		for _, href := range hrefPattern.FindAllStringSubmatch(page, -1) {
			if !isWithinSite(href[1]) {
				continue
			}
			if problem := unreachable(pages, name, href[1]); problem != "" {
				t.Errorf("%s: %s: %s", name, href[1], problem)
			}
		}
	}
}

func isWithinSite(href string) bool {
	return !strings.Contains(href, "://") && (strings.HasPrefix(href, "#") || strings.Contains(href, ".html"))
}

// generatedPages are pages the deploy builds rather than copies from website/:
// links may reach them, but not their sections, which this test can't see.
var generatedPages = map[string]string{
	"demo.html": "scripts/build-demo-page.mjs, from the UI's own page",
}

func unreachable(pages map[string]string, from, href string) string {
	file, section, _ := strings.Cut(href, "#")
	if _, generated := generatedPages[file]; generated {
		return lo.Ternary(section == "", "", "a section of a generated page")
	}
	target, found := pages[lo.Ternary(file == "", from, file)]
	switch {
	case !found:
		return "no such page"
	case section != "" && !strings.Contains(target, `id="`+section+`"`):
		return "no such section"
	}
	return ""
}

var (
	readmeComposePattern = regexp.MustCompile("(?s)```yaml\n(.*?)\n```")
	quickStartPattern    = regexp.MustCompile(`(?s)<pre class="code"[^>]*><code>(.*?)</code></pre>`)
	tagPattern           = regexp.MustCompile(`<[^>]+>`)
)

// The quick start is copied from the README, the source of truth; its
// highlighting markup must not change what it says.
func TestQuickStartReadsLikeTheReadme(t *testing.T) {
	readme, err := os.ReadFile("../README.md")
	if err != nil {
		t.Fatal(err)
	}
	want := readmeComposePattern.FindStringSubmatch(string(readme))
	got := quickStartPattern.FindStringSubmatch(sitePages(t)["index.html"])
	if want == nil || got == nil {
		t.Fatalf("compose snippet missing: README %t, page %t", want != nil, got != nil)
	}
	if text := html.UnescapeString(tagPattern.ReplaceAllString(got[1], "")); text != want[1] {
		t.Errorf("quick start differs from the README:\n%s\nwant:\n%s", text, want[1])
	}
}

var readmeKubernetesPattern = regexp.MustCompile("(?s)### Kubernetes\n.*?```sh\n(.*?)\n```")

// Readers of the README on GitHub and of the site have no clone: the steps
// download the manifest, and it must exist where they look for it.
func TestKubernetesStepsReadLikeTheReadmeAndNeedNoClone(t *testing.T) {
	const manifest = "deploy/kubernetes/graefik.yaml"
	want := readmeKubernetesPattern.FindStringSubmatch(readRepositoryFile(t, "README.md"))
	snippets := quickStartPattern.FindAllStringSubmatch(sitePages(t)["index.html"], -1)
	if want == nil || len(snippets) != 2 {
		t.Fatalf("Kubernetes steps missing: README %t, page has %d snippets, want 2", want != nil, len(snippets))
	}
	if !strings.Contains(want[1], "https://raw.githubusercontent.com/JeuJeus/graefik/main/"+manifest) {
		t.Errorf("the steps don't download the manifest:\n%s", want[1])
	}
	readRepositoryFile(t, manifest)
	if text := html.UnescapeString(tagPattern.ReplaceAllString(snippets[1][1], "")); text != want[1] {
		t.Errorf("Kubernetes steps differ from the README:\n%s\nwant:\n%s", text, want[1])
	}
}

var (
	readmeTablePattern = regexp.MustCompile(`(?m)^\| \| Docker \| Kubernetes \|\n(?:\|.*\|\n)+`)
	pageTablePattern   = regexp.MustCompile(`(?s)<table[^>]*>(.*?)</table>`)
	pageRowPattern     = regexp.MustCompile(`(?s)<tr>(.*?)</tr>`)
	pageCellPattern    = regexp.MustCompile(`(?s)<t[hd][^>]*>(.*?)</t[hd]>`)
)

func readmeTableRows(table string) [][]string {
	lines := strings.Split(strings.TrimSpace(table), "\n")
	return lo.Map(slices.Delete(lines, 1, 2), func(line string, _ int) []string {
		cells := strings.Split(strings.Trim(line, "|"), "|")
		return lo.Map(cells, func(cell string, _ int) string { return strings.TrimSpace(strings.ReplaceAll(cell, "`", "")) })
	})
}

func pageTableRows(table string) [][]string {
	return lo.Map(pageRowPattern.FindAllStringSubmatch(table, -1), func(row []string, _ int) []string {
		return lo.Map(pageCellPattern.FindAllStringSubmatch(row[1], -1), func(cell []string, _ int) string {
			return strings.Join(strings.Fields(html.UnescapeString(tagPattern.ReplaceAllString(cell[1], ""))), " ")
		})
	})
}

// How Docker and Kubernetes differ is one table, the same in both places.
func TestDeploymentTableReadsLikeTheReadme(t *testing.T) {
	want := readmeTablePattern.FindString(readRepositoryFile(t, "README.md"))
	got := pageTablePattern.FindStringSubmatch(sitePages(t)["index.html"])
	if want == "" || got == nil {
		t.Fatalf("deployment table missing: README %t, page %t", want != "", got != nil)
	}
	readmeRows, pageRows := readmeTableRows(want), pageTableRows(got[1])
	if !slices.EqualFunc(readmeRows, pageRows, slices.Equal[[]string]) {
		t.Errorf("deployment table differs from the README:\n%q\nwant:\n%q", pageRows, readmeRows)
	}
}

var (
	metaPattern       = regexp.MustCompile(`<meta (?:property|name)="([^"]+)" content="([^"]*)">`)
	linkedImgPattern  = regexp.MustCompile(`<a\s[^>]*href="([^"]+)"[^>]*>\s*<img src="([^"]+)"`)
	screenshotPattern = regexp.MustCompile(`<img src="(img/[^"]+)"`)
)

func metaTags(page string) map[string]string {
	tags := map[string]string{}
	for _, match := range metaPattern.FindAllStringSubmatch(page, -1) {
		tags[match[1]] = match[2]
	}
	return tags
}

// A shared link unfurls with a title, a description and the social preview
// image, which the deploy copies in from the repository.
func TestSharedLinksShowAPreview(t *testing.T) {
	tags := metaTags(sitePages(t)["index.html"])
	for _, name := range []string{"og:title", "og:description", "og:url", "twitter:card"} {
		if tags[name] == "" {
			t.Errorf("meta %s missing", name)
		}
	}
	image, isAbsolute := strings.CutPrefix(tags["og:image"], siteURL)
	if !isAbsolute {
		t.Fatalf("og:image %q is not an absolute URL on %s", tags["og:image"], siteURL)
	}
	if _, err := os.Stat(repositoryPath(image)); err != nil {
		t.Errorf("og:image: %v", err)
	}
}

var titlePattern = regexp.MustCompile(`<title>([^<]*)</title>`)

func pageTitle(t *testing.T, page string) string {
	t.Helper()
	title := titlePattern.FindStringSubmatch(page)
	if title == nil {
		t.Fatal("index.html has no <title>")
	}
	return title[1]
}

// X reads its own twitter:* tags before falling back to og:*, so a shared
// link only reads the same everywhere when each pair says the same thing.
func TestSharedLinkSummariesAgree(t *testing.T) {
	page := sitePages(t)["index.html"]
	tags := metaTags(page)
	tags["title"] = pageTitle(t, page)
	for _, pair := range [][2]string{
		{"title", "og:title"},
		{"og:title", "twitter:title"},
		{"og:description", "twitter:description"},
		{"og:image:alt", "twitter:image:alt"},
	} {
		if tags[pair[0]] == "" || tags[pair[0]] != tags[pair[1]] {
			t.Errorf("%s %q and %s %q differ", pair[0], tags[pair[0]], pair[1], tags[pair[1]])
		}
	}
}

// The shared link's description is shorter than the search result's, but
// both open with the same promise before going on to their own detail.
func TestSharedLinkDescriptionOpensLikeTheSearchResult(t *testing.T) {
	tags := metaTags(sitePages(t)["index.html"])
	promise, _, found := strings.Cut(tags["description"], ":")
	if !found || !strings.HasPrefix(tags["og:description"], promise+":") {
		t.Errorf("og:description %q does not open like description %q", tags["og:description"], tags["description"])
	}
}

var (
	exposurePattern = regexp.MustCompile(`(?i)\bexpos(?:ed|ure)\b`)
	svgTextPattern  = regexp.MustCompile(`<text[^>]*>([^<]*)</text>`)
)

// Graefik leads with spotting accidental exposure: whoever meets it through a
// shared link, a search result or an assistant first hears that, as on the page.
func TestEverySummaryLeadsWithExposure(t *testing.T) {
	page := sitePages(t)["index.html"]
	tags := metaTags(page)
	summaries := map[string]string{
		"title":               pageTitle(t, page),
		"description":         tags["description"],
		"og:description":      tags["og:description"],
		"og:image:alt":        tags["og:image:alt"],
		"JSON-LD description": structuredData(t, page).Description,
		"llms.txt summary":    llmsSummary(t, readRepositoryFile(t, "website/llms.txt")),
		"og-preview.svg":      svgText(readRepositoryFile(t, "res/img/og-preview.svg")),
		"social-preview.svg":  svgText(readRepositoryFile(t, "res/img/social-preview.svg")),
	}
	for name, summary := range summaries {
		if !exposurePattern.MatchString(summary) {
			t.Errorf("%s %q does not speak of exposure", name, summary)
		}
	}
}

func svgText(svg string) string {
	return strings.Join(svgTexts(svg), " ")
}

func svgTexts(svg string) []string {
	return lo.Map(svgTextPattern.FindAllStringSubmatch(svg, -1), func(m []string, _ int) string { return m[1] })
}

// The link preview is the repository's social preview scaled to 1.91:1, with
// one line more; every line of the social preview has to be in it too.
func TestLinkPreviewSaysWhatTheSocialPreviewSays(t *testing.T) {
	linkPreview := svgTexts(readRepositoryFile(t, "res/img/og-preview.svg"))
	for _, line := range svgTexts(readRepositoryFile(t, "res/img/social-preview.svg")) {
		if !slices.Contains(linkPreview, line) {
			t.Errorf("og-preview.svg lacks the social preview's %q", line)
		}
	}
}

// Scaled to the page, router names in the screenshots are too small to read.
func TestScreenshotsOpenAtFullSize(t *testing.T) {
	for name, page := range sitePages(t) {
		linked := map[string]bool{}
		for _, match := range linkedImgPattern.FindAllStringSubmatch(page, -1) {
			linked[match[2]] = match[1] == match[2]
		}
		for _, screenshot := range screenshotPattern.FindAllStringSubmatch(page, -1) {
			if !linked[screenshot[1]] {
				t.Errorf("%s: %s does not link to its full-size file", name, screenshot[1])
			}
		}
	}
}

func TestInvitesFeedbackAsAnIssue(t *testing.T) {
	if !strings.Contains(sitePages(t)["index.html"], `href="https://github.com/JeuJeus/graefik/issues/new/choose"`) {
		t.Error("index.html does not link to opening an issue")
	}
}

// readRepositoryFile reads a file by its path from the repository root.
func readRepositoryFile(t *testing.T, name string) string {
	t.Helper()
	content, err := fs.ReadFile(os.DirFS(".."), name)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return string(content)
}

// Crawlers, AI crawlers included, may read everything; the sitemap tells
// them where the pages are.
func TestRobotsAllowsCrawlingAndNamesTheSitemap(t *testing.T) {
	robots := readRepositoryFile(t, "website/robots.txt")
	for _, want := range []string{"User-agent: *", "Sitemap: " + siteURL + "sitemap.xml"} {
		if !strings.Contains(robots, want) {
			t.Errorf("robots.txt lacks %q", want)
		}
	}
	if regexp.MustCompile(`(?m)^Disallow:\s*\S`).MatchString(robots) {
		t.Error("robots.txt disallows a path; the imprint stays out of the index via noindex instead")
	}
}

var noindexPattern = regexp.MustCompile(`<meta name="robots" content="[^"]*noindex`)

// indexablePageURLs lists the pages search engines may index, as the site
// publishes them: the start page at the root, the others by file name.
func indexablePageURLs(t *testing.T) []string {
	t.Helper()
	pages := sitePages(t)
	names := lo.Filter(slices.Sorted(maps.Keys(pages)), func(name string, _ int) bool {
		return !noindexPattern.MatchString(pages[name])
	})
	return lo.Map(names, func(name string, _ int) string {
		return siteURL + lo.Ternary(name == "index.html", "", name)
	})
}

func TestSitemapListsExactlyTheIndexablePages(t *testing.T) {
	var sitemap struct {
		URLs []string `xml:"url>loc"`
	}
	if err := xml.Unmarshal([]byte(readRepositoryFile(t, "website/sitemap.xml")), &sitemap); err != nil {
		t.Fatalf("sitemap.xml is not valid XML: %v", err)
	}
	if want := indexablePageURLs(t); !slices.Equal(slices.Sorted(slices.Values(sitemap.URLs)), want) {
		t.Errorf("sitemap lists %v, want the indexable pages %v", sitemap.URLs, want)
	}
}

var jsonLDPattern = regexp.MustCompile(`(?s)<script type="application/ld\+json">(.*?)</script>`)

type softwareApplication struct {
	Type        string                 `json:"@type"`
	Name        string                 `json:"name"`
	Description string                 `json:"description"`
	Category    string                 `json:"applicationCategory"`
	System      string                 `json:"operatingSystem"`
	License     string                 `json:"license"`
	CodeRepo    string                 `json:"sameAs"`
	Screenshot  string                 `json:"screenshot"`
	Offers      struct{ Price string } `json:"offers"`
}

// structuredData reads the page's one JSON-LD block.
func structuredData(t *testing.T, page string) softwareApplication {
	t.Helper()
	blocks := jsonLDPattern.FindAllStringSubmatch(page, -1)
	if len(blocks) != 1 {
		t.Fatalf("want exactly one JSON-LD block, got %d", len(blocks))
	}
	var data softwareApplication
	if err := json.Unmarshal([]byte(blocks[0][1]), &data); err != nil {
		t.Fatalf("JSON-LD is not valid JSON: %v", err)
	}
	return data
}

// Structured data tells search engines and AI assistants what Graefik is.
// Its facts come from the README, the source of truth.
func TestStartPageDescribesGraefikAsStructuredData(t *testing.T) {
	data := structuredData(t, sitePages(t)["index.html"])
	readme := readRepositoryFile(t, "README.md")
	checks := map[string]bool{
		"@type SoftwareApplication":   data.Type == "SoftwareApplication",
		"name Graefik":                data.Name == "Graefik",
		"description from the README": strings.Contains(strings.Join(strings.Fields(readme), " "), data.Description),
		"application category":        data.Category != "",
		"operating system":            data.System != "",
		"AGPL license":                data.License == "https://spdx.org/licenses/AGPL-3.0-or-later.html",
		"source code URL":             data.CodeRepo == "https://github.com/JeuJeus/graefik",
		"screenshot on the site":      strings.HasPrefix(data.Screenshot, siteURL+"img/"),
		"free of charge":              data.Offers.Price == "0",
	}
	for check, ok := range checks {
		if !ok {
			t.Errorf("JSON-LD: %s", check)
		}
	}
}

var (
	llmsHeadingPattern = regexp.MustCompile(`\A# Graefik\n\n> (.+)\n`)
	llmsLinkPattern    = regexp.MustCompile(`(?m)^- \[[^\]]+\]\((https://[^)]+)\)`)
	llmsCodePattern    = regexp.MustCompile("`([^`]+)`")
	// The llms.txt format asks for links to Markdown an assistant can read
	// as is, so documents link to their raw files, not GitHub's HTML view.
	repositoryRaw = "https://raw.githubusercontent.com/JeuJeus/graefik/main/"
)

// llms.txt gives AI assistants a short Markdown summary: H1 name, a
// blockquote summary, then sections of links.
func TestLlmsTxtSummarisesGraefik(t *testing.T) {
	llms := readRepositoryFile(t, "website/llms.txt")
	summary := llmsSummary(t, llms)
	if !strings.Contains(strings.Join(strings.Fields(readRepositoryFile(t, "README.md")), " "), summary) {
		t.Errorf("summary %q is not a sentence of the README", summary)
	}
	if !strings.Contains(llms, "\n## ") {
		t.Error("llms.txt has no link section")
	}
}

func llmsSummary(t *testing.T, llms string) string {
	t.Helper()
	summary := llmsHeadingPattern.FindStringSubmatch(llms)
	if summary == nil {
		t.Fatalf("llms.txt must start with the H1 name and a blockquote summary:\n%s", llms)
	}
	return summary[1]
}

// Links into the repository must point to files that exist.
func TestLlmsTxtLinksReachRepositoryFiles(t *testing.T) {
	links := llmsLinkPattern.FindAllStringSubmatch(readRepositoryFile(t, "website/llms.txt"), -1)
	if len(links) == 0 {
		t.Error("llms.txt links to nothing")
	}
	for _, link := range links {
		if strings.Contains(link[1], "/blob/") {
			t.Errorf("llms.txt links to GitHub's HTML view, want the raw Markdown: %s", link[1])
		}
		if path, inRepository := strings.CutPrefix(link[1], repositoryRaw); inRepository {
			if _, err := os.Stat(filepath.Join("..", path)); err != nil {
				t.Errorf("llms.txt links to %s: %v", link[1], err)
			}
		}
	}
}

var h1Pattern = regexp.MustCompile(`<h1[\s>]`)

func TestEveryPageHasExactlyOneH1(t *testing.T) {
	for name, page := range sitePages(t) {
		if count := len(h1Pattern.FindAllString(page, -1)); count != 1 {
			t.Errorf("%s: %d h1 elements, want 1", name, count)
		}
	}
}

// People search for these words; the start page's headings and screenshot
// descriptions should use them where they are true.
func TestStartPageSpeaksTheWordsPeopleSearchFor(t *testing.T) {
	page := strings.ToLower(sitePages(t)["index.html"])
	headings := regexp.MustCompile(`(?s)<h[1-3][^>]*>.*?</h[1-3]>`).FindAllString(page, -1)
	altTexts := lo.Map(altPattern.FindAllStringSubmatch(page, -1), func(m []string, _ int) string { return m[1] })
	for _, scope := range []struct {
		name  string
		text  string
		words []string
	}{
		{"headings", strings.Join(headings, " "), []string{"traefik", "routing", "accidental exposure", "routers", "middlewares"}},
		{"alt texts", strings.Join(altTexts, " "), []string{"traefik", "routing", "graph"}},
	} {
		for _, word := range scope.words {
			if !strings.Contains(scope.text, word) {
				t.Errorf("%s never mention %q", scope.name, word)
			}
		}
	}
}

// Names an assistant would copy (configuration variables, commands) must be
// ones the README, the source of truth, still uses.
func TestLlmsTxtNamesOnlyWhatTheReadmeNames(t *testing.T) {
	readme := readRepositoryFile(t, "README.md")
	for _, code := range llmsCodePattern.FindAllStringSubmatch(readRepositoryFile(t, "website/llms.txt"), -1) {
		if !strings.Contains(readme, code[1]) {
			t.Errorf("llms.txt names %q, which the README doesn't", code[1])
		}
	}
}

// Discord shows the site name above the title; previews cut descriptions
// at about 125 characters.
func TestSharedLinkNamesTheSiteAndKeepsTheDescriptionShort(t *testing.T) {
	tags := metaTags(sitePages(t)["index.html"])
	if tags["og:site_name"] != "Graefik" {
		t.Errorf("og:site_name = %q, want Graefik", tags["og:site_name"])
	}
	if length := utf8.RuneCountInString(tags["og:description"]); length > 125 {
		t.Errorf("og:description has %d characters, previews cut at about 125", length)
	}
}

// Platforms crop or letterbox previews that are not about 1.91:1, and the
// declared size has to be the real one.
func TestSharedLinkImageHasThePreviewRatioAndTheDeclaredSize(t *testing.T) {
	tags := metaTags(sitePages(t)["index.html"])
	imagePath := strings.TrimPrefix(repositoryPath(strings.TrimPrefix(tags["og:image"], siteURL)), "../")
	size, err := png.DecodeConfig(strings.NewReader(readRepositoryFile(t, imagePath)))
	if err != nil {
		t.Fatal(err)
	}

	if declared := tags["og:image:width"] + "x" + tags["og:image:height"]; declared != fmt.Sprintf("%dx%d", size.Width, size.Height) {
		t.Errorf("og:image size is declared as %s, the file is %dx%d", declared, size.Width, size.Height)
	}
	if ratio := float64(size.Width) / float64(size.Height); math.Abs(ratio-1.91) > 0.02 {
		t.Errorf("og:image is %dx%d (%.2f:1), want about 1.91:1", size.Width, size.Height, ratio)
	}
}

var anchorPattern = regexp.MustCompile(`<a\s[^>]*>`)

// The demo and GitHub are places to look at beside the site, not instead of it.
func TestDemoAndGitHubLinksOpenInANewTab(t *testing.T) {
	for name, page := range sitePages(t) {
		for _, anchor := range anchorPattern.FindAllString(page, -1) {
			href := hrefPattern.FindStringSubmatch(anchor)
			if href == nil || !opensBeside(href[1]) {
				continue
			}
			if !opensInANewTab(anchor) {
				t.Errorf("%s: %s does not open in a new tab", name, href[1])
			}
		}
	}
}

func opensInANewTab(anchor string) bool {
	return strings.Contains(anchor, ` target="_blank"`) && strings.Contains(anchor, ` rel="noopener"`)
}

func opensBeside(href string) bool {
	return href == "demo.html" || strings.HasPrefix(href, "https://github.com/") || strings.HasPrefix(href, "https://docs.github.com/")
}

var (
	devicesPattern   = regexp.MustCompile(`(?s)<div class="devices">(.*?)</div>`)
	imageSizePattern = regexp.MustCompile(`<img [^>]*width="(\d+)" height="(\d+)"`)
	flexRatioPattern = regexp.MustCompile(`\.devices \.shot:(?:first|last)-child \{ flex-grow: calc\((\d+) / (\d+)\); \}`)
)

// The devices row sets each screenshot's share of the width from its
// proportions, so both stand equally tall: they must be the pictures' own.
func TestDevicesRowGrowsByTheScreenshotsProportions(t *testing.T) {
	style, err := os.ReadFile("style.css")
	if err != nil {
		t.Fatal(err)
	}
	devices := devicesPattern.FindStringSubmatch(sitePages(t)["index.html"])
	if devices == nil {
		t.Fatal("the start page has no devices row")
	}

	// Each screenshot appears once per theme, in the same size.
	sizes := lo.Uniq(lo.Map(imageSizePattern.FindAllStringSubmatch(devices[1], -1), func(match []string, _ int) string { return match[1] + "/" + match[2] }))
	ratios := lo.Map(flexRatioPattern.FindAllStringSubmatch(string(style), -1), func(match []string, _ int) string { return match[1] + "/" + match[2] })

	if len(sizes) != 2 || !slices.Equal(sizes, ratios) {
		t.Errorf("screenshot sizes %v, flex ratios in style.css %v", sizes, ratios)
	}
}

var (
	builtSectionPattern = regexp.MustCompile(`(?s)\n## How it's built\n(.*?)\n## `)
	markdownLinkPattern = regexp.MustCompile(`\]\(([^)#]+)\)`)
)

// Readers judge an AI-assisted project by its evidence, so the README's short
// "How it's built" section must say so and link only to files that exist.
func TestReadmeSaysHowGraefikIsBuiltWithLinksToItsEvidence(t *testing.T) {
	section := builtSectionPattern.FindStringSubmatch(readRepositoryFile(t, "README.md"))
	if section == nil {
		t.Fatal("README has no \"How it's built\" section")
	}
	body := strings.TrimSpace(section[1])
	if lines := strings.Split(body, "\n"); len(lines) > 6 {
		t.Errorf("section has %d lines, want at most 6", len(lines))
	}
	if !strings.Contains(strings.Join(strings.Fields(body), " "), "assistance of AI") {
		t.Error("section does not say that AI assistance is used")
	}
	for _, link := range markdownLinkPattern.FindAllStringSubmatch(body, -1) {
		if _, err := os.Stat(filepath.Join("..", link[1])); err != nil {
			t.Errorf("section links to %s: %v", link[1], err)
		}
	}
}

// README, start page and llms.txt must make the same disclosure.
func TestStartPageAndLlmsTxtSayHowGraefikIsBuilt(t *testing.T) {
	pages := map[string]string{
		"index.html": sitePages(t)["index.html"],
		"llms.txt":   readRepositoryFile(t, "website/llms.txt"),
	}
	for name, page := range pages {
		if !strings.Contains(strings.Join(strings.Fields(html.UnescapeString(page)), " "), "assistance of AI") {
			t.Errorf("%s does not say that AI assistance is used", name)
		}
	}
}

var screenshotVariantPattern = regexp.MustCompile(`<img src="img/([a-z-]+)-(light|dark)mode(-[a-z-]+)?\.webp"`)

// The theme toggle switches the screenshots too: the page carries each one in
// both themes, as the WebP files make-screenshots writes, not the heavier PNGs
// of the README.
func TestEveryScreenshotIsInLightAndDarkAsWebP(t *testing.T) {
	page := sitePages(t)["index.html"]

	themesByView := map[string][]string{}
	for _, match := range screenshotVariantPattern.FindAllStringSubmatch(page, -1) {
		view := match[1] + match[3]
		themesByView[view] = append(themesByView[view], match[2])
	}

	if views := slices.Sorted(maps.Keys(themesByView)); !slices.Equal(views, []string{"desktop-exposure", "desktop-lanes", "mobile", "tablet"}) {
		t.Errorf("screenshots of %v, want exposure, lanes, phone and tablet", views)
	}
	for view, themes := range themesByView {
		if !slices.Equal(slices.Sorted(slices.Values(themes)), []string{"dark", "light"}) {
			t.Errorf("%s is shown in %v, want light and dark", view, themes)
		}
	}
	if strings.Contains(page, `img/desktop-darkmode-exposure.png`) {
		t.Error("the page still loads a PNG screenshot")
	}
}
