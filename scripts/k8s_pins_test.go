package scripts_test

import (
	"os"
	"regexp"
	"testing"
)

func readRepoFile(t *testing.T, path string) string {
	t.Helper()
	repository, err := os.OpenRoot("..")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = repository.Close() }()
	content, err := repository.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(content)
}

func submatch(t *testing.T, pattern, text, source string) string {
	t.Helper()
	match := regexp.MustCompile(pattern).FindStringSubmatch(text)
	if match == nil {
		t.Fatalf("%s: nothing matches %s", source, pattern)
	}
	return match[1]
}

// Dependabot bumps the Traefik image in e2e/compose.yaml. These tests fail on
// that pull request until the Kubernetes e2e follows, so the two cannot drift.
func TestKubernetesE2E_UsesTheTraefikImageOfTheComposeE2E(t *testing.T) {
	image := submatch(t, `image: (traefik:\S+)`, readRepoFile(t, "e2e/compose.yaml"), "e2e/compose.yaml")

	manifest := readRepoFile(t, "e2e/k8s/testdata/traefik.yaml")

	if !regexp.MustCompile(`image: ` + regexp.QuoteMeta(image) + `\n`).MatchString(manifest) {
		t.Errorf("e2e/k8s/testdata/traefik.yaml does not run %s, the image of e2e/compose.yaml", image)
	}
}

func TestKubernetesE2E_InstallsTheCRDsOfTheComposeE2EsTraefik(t *testing.T) {
	image := submatch(t, `image: traefik:(v\S+?)@`, readRepoFile(t, "e2e/compose.yaml"), "e2e/compose.yaml")

	pinned := submatch(t, `(?m)^TRAEFIK_CRD_VERSION=(\S+)$`, readRepoFile(t, "scripts/install-k8s-tools.sh"), "scripts/install-k8s-tools.sh")

	if pinned != image {
		t.Errorf("scripts/install-k8s-tools.sh installs the CRDs of Traefik %s, e2e/compose.yaml runs %s: bump TRAEFIK_CRD_VERSION and TRAEFIK_CRD_SHA256", pinned, image)
	}
}
