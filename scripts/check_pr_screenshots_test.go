package scripts_test

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const screenshotCheckScript = "check-pr-screenshots.sh"

// pullRequest is a throwaway repository with a base commit; commits made
// after it are the pull request's.
type pullRequest struct {
	t          *testing.T
	directory  string
	baseCommit string
}

func newPullRequest(t *testing.T) *pullRequest {
	t.Helper()
	pr := &pullRequest{t: t, directory: t.TempDir()}
	pr.run(exec.CommandContext(t.Context(), "git", "init", "-q", "-b", "main"))
	pr.run(exec.CommandContext(t.Context(), "git", "config", "user.name", "test"))
	pr.run(exec.CommandContext(t.Context(), "git", "config", "user.email", "test@example.invalid"))
	pr.commit("base", "README.md")
	pr.baseCommit = pr.headCommit()
	return pr
}

// run executes a git command in the repository; the arguments are constants
// at each call site (variable data goes through stdin or the environment).
func (pr *pullRequest) run(command *exec.Cmd) string {
	pr.t.Helper()
	command.Dir = pr.directory
	output, err := command.CombinedOutput()
	if err != nil {
		pr.t.Fatalf("%v: %v\n%s", command.Args, err, output)
	}
	return strings.TrimSpace(string(output))
}

func (pr *pullRequest) headCommit() string {
	pr.t.Helper()
	return pr.run(exec.CommandContext(pr.t.Context(), "git", "rev-parse", "HEAD"))
}

// commit changes the given files, so each commit touches exactly those.
func (pr *pullRequest) commit(message string, paths ...string) {
	pr.t.Helper()
	for _, path := range paths {
		full := filepath.Join(pr.directory, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
			pr.t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(message), 0o600); err != nil {
			pr.t.Fatal(err)
		}
	}
	pr.run(exec.CommandContext(pr.t.Context(), "git", "add", "."))
	commit := exec.CommandContext(pr.t.Context(), "git", "commit", "-q", "-F", "-")
	commit.Stdin = strings.NewReader(message)
	pr.run(commit)
}

// check runs the script the way the workflow does: the commits by their
// SHAs, the description only through PR_BODY.
func (pr *pullRequest) check(description string) (passed bool, output string) {
	pr.t.Helper()
	script, err := filepath.Abs(screenshotCheckScript)
	if err != nil {
		pr.t.Fatal(err)
	}
	command := exec.CommandContext(pr.t.Context(), "bash", "-c", `exec bash "$CHECK_SCRIPT"`)
	command.Dir = pr.directory
	command.Env = append(os.Environ(), "CHECK_SCRIPT="+script, "BASE_SHA="+pr.baseCommit, "HEAD_SHA="+pr.headCommit(), "PR_BODY="+description)
	combined, err := command.CombinedOutput()
	var exitError *exec.ExitError
	if err != nil && !errors.As(err, &exitError) {
		pr.t.Fatalf("running %s: %v", screenshotCheckScript, err)
	}
	return err == nil, string(combined)
}

const (
	uiFile    = "internal/web/ui/styles/graph.css"
	imageFile = "res/img/screenshots/desktop-darkmode-exposure.png"
)

func TestScreenshotCheckFailsWhenTheUIChangesWithoutNewImages(t *testing.T) {
	pr := newPullRequest(t)
	pr.commit("restyle", uiFile)

	passed, output := pr.check("")

	if passed {
		t.Fatal("check passed although the UI changed and no image did")
	}
	if !strings.Contains(output, "make screenshots") {
		t.Errorf("message does not say what to run: %q", output)
	}
}

func TestScreenshotCheckPassesWhenTheImagesCameAfterTheLastUIChange(t *testing.T) {
	pr := newPullRequest(t)
	pr.commit("restyle", uiFile)
	pr.commit("retake", imageFile)

	if passed, output := pr.check(""); !passed {
		t.Errorf("check failed: %q", output)
	}
}

// The usage GIF shows the UI too, and make screenshots retakes it with the PNGs.
func TestScreenshotCheckAcceptsARetakenUsageGifAsTheNewImages(t *testing.T) {
	pr := newPullRequest(t)
	pr.commit("restyle", uiFile)
	pr.commit("retake", "res/img/screenshots/usage.gif")

	if passed, output := pr.check(""); !passed {
		t.Errorf("check failed: %q", output)
	}
}

func TestScreenshotCheckPassesWhenOneCommitChangesBoth(t *testing.T) {
	pr := newPullRequest(t)
	pr.commit("restyle and retake", uiFile, imageFile)

	if passed, output := pr.check(""); !passed {
		t.Errorf("check failed: %q", output)
	}
}

func TestScreenshotCheckFailsWhenTheUIChangedAgainAfterTheImages(t *testing.T) {
	pr := newPullRequest(t)
	pr.commit("restyle", uiFile)
	pr.commit("retake", imageFile)
	pr.commit("restyle again", uiFile)

	passed, output := pr.check("")

	if passed {
		t.Fatal("check passed although the images are older than the last UI change")
	}
	if !strings.Contains(output, "make screenshots") {
		t.Errorf("message does not say what to run: %q", output)
	}
}

func TestScreenshotCheckPassesWhenNothingTheImagesShowChanged(t *testing.T) {
	pr := newPullRequest(t)
	pr.commit("explain", "docs/architecture.md")

	if passed, output := pr.check(""); !passed {
		t.Errorf("check failed: %q", output)
	}
}

// The demo's routing and the shots' own list change what the images show too.
func TestScreenshotCheckCountsTheDemoRoutingAndTheShotListAsUIChanges(t *testing.T) {
	for _, path := range []string{"e2e/dynamic.yaml", "e2e/compose.yaml", "scripts/screenshots/shots.ts", "scripts/screenshots.sh"} {
		t.Run(path, func(t *testing.T) {
			pr := newPullRequest(t)
			pr.commit("change", path)

			if passed, _ := pr.check(""); passed {
				t.Errorf("check passed for a change of %s without new images", path)
			}
		})
	}
}

func TestScreenshotCheckPassesWhenTheDescriptionSaysNothingLooksDifferent(t *testing.T) {
	pr := newPullRequest(t)
	pr.commit("refactor", uiFile)

	if passed, output := pr.check("## Screenshots\n- [x] no visual change\n"); !passed {
		t.Errorf("check failed: %q", output)
	}
	if passed, _ := pr.check("## Screenshots\n- [ ] no visual change\n"); passed {
		t.Error("check passed with the option unticked")
	}
}

func TestScreenshotCheckNeverExecutesTheDescription(t *testing.T) {
	pr := newPullRequest(t)
	pr.commit("refactor", uiFile)
	marker := filepath.Join(t.TempDir(), "executed")
	hostile := "$(touch " + marker + ")`touch " + marker + "`\"; touch " + marker + "; \"'\n"

	pr.check(hostile + "- [x] no visual change\n")

	if _, err := os.Stat(marker); err == nil {
		t.Fatal("the description was executed as shell code")
	}
}

func TestPullRequestTemplateOffersTheOptionTheScreenshotCheckReads(t *testing.T) {
	template := readPullRequestTemplate(t)
	option := "- [ ] no visual change"
	if !strings.Contains(template, option) {
		t.Fatalf("template has no option %q", option)
	}

	pr := newPullRequest(t)
	pr.commit("refactor", uiFile)

	if passed, _ := pr.check(template); passed {
		t.Fatal("the untouched template passes the check")
	}
	if passed, output := pr.check(strings.Replace(template, option, "- [x] no visual change", 1)); !passed {
		t.Errorf("ticking the option does not pass: %q", output)
	}
}
