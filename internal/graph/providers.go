package graph

import "slices"

// defaultProviderPrecedence is Traefik's default providers.precedence, first
// wins (v3.8.1 pkg/config/static/static_config.go providerNames). Operators
// can change it in the static configuration, which the API doesn't report,
// so the graph assumes the default.
func defaultProviderPrecedence() []string {
	return []string{
		"kubernetesgateway", "kubernetescrd", "kubernetes", "kubernetesingressnginx",
		"swarm", "docker", "file", "redis", "knative", "consul", "consulcatalog",
		"nomad", "etcd", "ecs", "http", "zookeeper", "rest",
	}
}

// providerRank is higher the earlier provider comes in the precedence; 0 for
// providers it doesn't list (like internal), which lose every tie.
func providerRank(provider string) int {
	precedence := defaultProviderPrecedence()
	index := slices.Index(precedence, provider)
	if index < 0 {
		return 0
	}
	return len(precedence) - index
}
