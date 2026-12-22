package graph

import "slices"

// IsLeftOutAsRoot reports whether Traefik leaves a root router of this status
// out of its entrypoints' handlers: only a disabled one.
func IsLeftOutAsRoot(status Status) bool {
	return status == StatusDisabled
}

// IsLeftOutAsChild reports whether Traefik leaves a child router of this
// status out of its parents' muxers: any with errors, even warnings
// (router.go, buildChildRoutersMuxer). An unknown status is taken as left out.
func IsLeftOutAsChild(status Status) bool {
	return slices.Contains([]Status{StatusWarning, StatusDisabled, StatusUnknown}, status)
}
