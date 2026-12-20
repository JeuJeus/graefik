//go:build e2e_k8s

package k8s_test

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Set once by TestMain, before any test runs.
var (
	// apiServerPort, when not 0, is where kind must publish its API server:
	// the port the VM forwards to the host.
	apiServerPort int
	// vmSkipReason, when set, says why no cluster can start on this host.
	vmSkipReason string
)

const vmScript = "../../scripts/k8s-vm.sh"

// errVMPrerequisites matches the script's exit code 2.
var errVMPrerequisites = errors.New("a prerequisite of the VM is missing")

type virtualMachine struct {
	runDir        string
	dockerHost    string
	apiServerPort int
}

// Docker's zfs storage driver stops kind's kubelet (cAdvisor before v0.60.6,
// so Kubernetes before v1.38). On such a host the whole package runs kind
// against Docker in a throwaway VM instead; elsewhere, CI included, kind uses
// the host's Docker.
func TestMain(m *testing.M) {
	os.Exit(runTests(m))
}

func runTests(m *testing.M) int {
	if !dockerUsesZFS() {
		return m.Run()
	}
	machine, err := startVM()
	if errors.Is(err, errVMPrerequisites) {
		vmSkipReason = "Docker stores its data on zfs, where kind does not start, and the VM that replaces it cannot start here (see above)"
		return m.Run()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "starting the VM for kind:", err)
		return 1
	}
	defer stopVM(machine)
	if err := os.Setenv("DOCKER_HOST", machine.dockerHost); err != nil {
		fmt.Fprintln(os.Stderr, "pointing Docker at the VM:", err)
		return 1
	}
	apiServerPort = machine.apiServerPort
	return m.Run()
}

// dockerUsesZFS is false when Docker cannot be asked; the tests then fail or
// skip on their own.
func dockerUsesZFS() bool {
	out, err := exec.CommandContext(context.Background(), "docker", "info", "--format", "{{.Driver}}").Output()
	return err == nil && strings.TrimSpace(string(out)) == "zfs"
}

func startVM() (virtualMachine, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	sshPort, sshErr := freePort(ctx)
	apiPort, apiErr := freePort(ctx)
	if err := errors.Join(sshErr, apiErr); err != nil {
		return virtualMachine{}, err
	}
	// The test's PID lets the script stop the VM if the test dies first.
	start := exec.CommandContext(ctx, vmScript, "start", strconv.Itoa(sshPort), strconv.Itoa(apiPort), strconv.Itoa(os.Getpid()))
	start.Stderr = os.Stderr
	out, err := start.Output()
	if exitErr := (*exec.ExitError)(nil); errors.As(err, &exitErr) && exitErr.ExitCode() == 2 {
		return virtualMachine{}, errVMPrerequisites
	}
	if err != nil {
		return virtualMachine{}, err
	}
	values := keyValues(out)
	return virtualMachine{runDir: values["RUN_DIR"], dockerHost: values["DOCKER_HOST"], apiServerPort: apiPort}, nil
}

func stopVM(machine virtualMachine) {
	stop := exec.CommandContext(context.Background(), vmScript, "stop", machine.runDir)
	stop.Stderr = os.Stderr
	if err := stop.Run(); err != nil {
		fmt.Fprintln(os.Stderr, "stopping the VM:", err)
	}
}

// freePort asks the kernel for a free port; another process could take it
// before the VM does, which only fails that run.
func freePort(ctx context.Context) (int, error) {
	listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	port := listener.Addr().(*net.TCPAddr).Port
	return port, listener.Close()
}

// keyValues reads the script's KEY=VALUE lines.
func keyValues(out []byte) map[string]string {
	values := map[string]string{}
	for scanner := bufio.NewScanner(bytes.NewReader(out)); scanner.Scan(); {
		if key, value, found := strings.Cut(scanner.Text(), "="); found {
			values[key] = value
		}
	}
	return values
}
