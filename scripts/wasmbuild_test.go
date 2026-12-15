package scripts_test

import (
	"bytes"
	"compress/gzip"
	"os"
	"os/exec"
	"slices"
	"strings"
	"testing"
)

const buildScript = "build-wasm.sh"

// The start page loads the demo: TinyGo builds the module at about a third
// of standard Go's 1.9 MB (gzipped, as Pages serves it).
const maxModuleGzipped = 1 << 20

func TestBuildWasmWritesACompactModuleAndTheRuntimeOfTheSameToolchain(t *testing.T) {
	out := t.TempDir()
	build := exec.CommandContext(t.Context(), "sh", buildScript)
	build.Args = append(build.Args, out)
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build-wasm.sh: %v\n%s", err, output)
	}

	module, err := readFrom(t, out, "graefik.wasm")
	if err != nil || !bytes.HasPrefix(module, []byte("\x00asm")) {
		t.Fatalf("graefik.wasm: err = %v, want a WebAssembly module", err)
	}
	if size := gzippedSize(t, module); size > maxModuleGzipped {
		t.Errorf("graefik.wasm is %d bytes gzipped, want at most %d", size, maxModuleGzipped)
	}
	if runtime, err := readFrom(t, out, "wasm_exec.js"); err != nil || len(runtime) == 0 {
		t.Errorf("wasm_exec.js: err = %v, want the toolchain's runtime", err)
	}
}

func gzippedSize(t *testing.T, data []byte) int {
	t.Helper()
	var compressed bytes.Buffer
	writer, err := gzip.NewWriterLevel(&compressed, gzip.BestCompression)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := writer.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return compressed.Len()
}

// net/http alone adds about 2 MB to the module (docs/wasm-demo.md), so
// nothing the browser build contains may import it.
func TestWasmModuleDoesNotContainNetHTTP(t *testing.T) {
	list := exec.CommandContext(t.Context(), "go", "list", "-deps", "./cmd/wasm")
	list.Dir = ".."
	list.Env = append(os.Environ(), "GOOS=js", "GOARCH=wasm")

	output, err := list.Output()
	if err != nil {
		t.Fatal(err)
	}

	if slices.Contains(strings.Fields(string(output)), "net/http") {
		t.Error("cmd/wasm depends on net/http")
	}
}

func readFrom(t *testing.T, dir, name string) ([]byte, error) {
	t.Helper()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	return root.ReadFile(name)
}
