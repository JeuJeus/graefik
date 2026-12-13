package graph

import "strings"

// roleOf is the protection role of a middleware of the given Traefik type
// (lower-cased config field name, see docs/architecture.md).
func roleOf(middlewareType string) Role {
	switch middlewareType {
	case "ipallowlist", "ipwhitelist":
		return RoleAllow
	case "basicauth", "digestauth", "forwardauth":
		return RoleLogin
	case "redirectscheme", "redirectregex", "requestredirect":
		return RoleRedirect
	default:
		return pluginRole(middlewareType)
	}
}

// pluginRole recognises plugins by their key, which the user chooses in the
// static config: only CrowdSec bouncers are known so far.
func pluginRole(pluginKey string) Role {
	if strings.Contains(pluginKey, "crowdsec") {
		return RoleBan
	}
	return RoleOther
}
