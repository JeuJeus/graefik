package main

import (
	"errors"
	"fmt"
)

// command is what the binary was asked to do.
type command string

const (
	commandServe          command = "serve"
	commandExportSnapshot command = "export-snapshot"
)

var errUsage = errors.New("usage: graefik [export-snapshot]")

// parseCommand reads the command line without the program name.
func parseCommand(args []string) (command, error) {
	switch {
	case len(args) == 0:
		return commandServe, nil
	case len(args) == 1 && args[0] == string(commandExportSnapshot):
		return commandExportSnapshot, nil
	default:
		return "", fmt.Errorf("%w", errUsage)
	}
}
