package scripts_test

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const checkScript = "check-pr-docs.sh"

// runCheck runs the CI check the way the workflow does: the pull request
// description reaches it only through the PR_BODY environment variable.
func runCheck(t *testing.T, description string) (passed bool, output string) {
	t.Helper()
	command := exec.CommandContext(t.Context(), "bash", checkScript)
	command.Env = append(os.Environ(), "PR_BODY="+description)
	combined, err := command.CombinedOutput()
	var exitError *exec.ExitError
	if err != nil && !errors.As(err, &exitError) {
		t.Fatalf("running %s: %v", checkScript, err)
	}
	return err == nil, string(combined)
}

func TestCheckFailsWhenNeitherDocsOptionIsTicked(t *testing.T) {
	passed, output := runCheck(t, "## Docs\n- [ ] updated: README\n- [ ] no claim in them changed\n")

	if passed {
		t.Fatal("check passed although no Docs option is ticked")
	}
	if !strings.Contains(output, "tick one") {
		t.Errorf("message does not say what to tick: %q", output)
	}
}

func TestCheckPassesWhenExactlyOneDocsOptionIsTicked(t *testing.T) {
	descriptions := map[string]string{
		"updated":          "## Docs\n- [x] updated: README\n- [ ] no claim in them changed\n",
		"no claim changed": "## Docs\n- [ ] updated: README\n- [x] no claim in them changed\n",
		"capital X":        "## Docs\n- [X] updated: README\n- [ ] no claim in them changed\n",
		"Windows newlines": "## Docs\r\n- [x] updated: README\r\n- [ ] no claim in them changed\r\n",
	}
	for name, description := range descriptions {
		t.Run(name, func(t *testing.T) {
			if passed, output := runCheck(t, description); !passed {
				t.Errorf("check failed: %q", output)
			}
		})
	}
}

func TestCheckFailsWhenBothDocsOptionsAreTicked(t *testing.T) {
	passed, output := runCheck(t, "## Docs\n- [x] updated: README\n- [x] no claim in them changed\n")

	if passed {
		t.Fatal("check passed although both Docs options are ticked")
	}
	if !strings.Contains(output, "exclude each other") {
		t.Errorf("message does not say the options exclude each other: %q", output)
	}
}

func TestCheckNeverExecutesTheDescription(t *testing.T) {
	marker := filepath.Join(t.TempDir(), "executed")
	hostile := "$(touch " + marker + ")`touch " + marker + "`\"; touch " + marker + "; \"'\n"

	passed, output := runCheck(t, hostile+"- [x] updated: README\n")

	if !passed {
		t.Errorf("check failed on a description with shell metacharacters: %q", output)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Fatal("the description was executed as shell code")
	}
}

func readPullRequestTemplate(t *testing.T) string {
	t.Helper()
	template, err := os.ReadFile(filepath.Join("..", ".github", "pull_request_template.md"))
	if err != nil {
		t.Fatal(err)
	}
	return string(template)
}

func TestPullRequestTemplateOffersTheTwoDocsOptionsTheCheckReads(t *testing.T) {
	untouched := readPullRequestTemplate(t)
	if passed, _ := runCheck(t, untouched); passed {
		t.Fatal("the untouched template passes the check")
	}
	for _, option := range []string{"- [ ] updated:", "- [ ] no claim in them changed"} {
		ticked := strings.Replace(untouched, option, strings.Replace(option, "[ ]", "[x]", 1), 1)
		if ticked == untouched {
			t.Fatalf("template has no option %q", option)
		}
		if passed, output := runCheck(t, ticked); !passed {
			t.Errorf("ticking %q does not pass: %q", option, output)
		}
	}
}

func TestPullRequestTemplateDocsOptionNamesTheWebsiteAndLlmsTxt(t *testing.T) {
	template := readPullRequestTemplate(t)

	for _, mention := range []string{"website", "`llms.txt`"} {
		if !strings.Contains(template, mention) {
			t.Errorf("template's Docs section does not name %s", mention)
		}
	}
}
