// Command fakedocker answers the few Docker Engine API calls Traefik's Docker
// provider makes, about one container, so the e2e test can run the provider
// without the Docker socket. The container is Traefik's own as it is usually
// labelled under Compose: a dashboard router to api@internal and no service.
package main

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"
)

const (
	apiVersion  = "1.44"
	containerID = "0123456789abcdef"
)

type object = map[string]any

func main() {
	server := &http.Server{Addr: ":2375", Handler: routes(labels(os.Getenv("PROJECT"))), ReadHeaderTimeout: time.Second}
	log.Fatal(server.ListenAndServe())
}

func labels(project string) object {
	return object{
		"com.docker.compose.project":             project,
		"com.docker.compose.service":             "traefik",
		"traefik.http.routers.dashboard.rule":    "Host(`dashboard.example`)",
		"traefik.http.routers.dashboard.service": "api@internal",
	}
}

// routes ignores the version prefix clients put before each path.
func routes(containerLabels object) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/_ping", answer("OK"))
	mux.HandleFunc("/{version}/version", answer(object{"ApiVersion": apiVersion, "Version": "27.0.0"}))
	mux.HandleFunc("/{version}/containers/json", answer([]object{{"Id": containerID, "Names": []string{"/traefik"}}}))
	mux.HandleFunc("/{version}/containers/"+containerID+"/json", answer(inspected(containerLabels)))
	return mux
}

func inspected(containerLabels object) object {
	return object{
		"Id":         containerID,
		"Name":       "/traefik",
		"State":      object{"Status": "running", "Running": true},
		"Config":     object{"Labels": containerLabels},
		"HostConfig": object{"NetworkMode": "default"},
		"NetworkSettings": object{
			"Ports":    object{"80/tcp": []object{}},
			"Networks": object{"default": object{"IPAddress": "172.30.0.2"}},
		},
	}
}

func answer(body any) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Api-Version", apiVersion)
		if err := json.NewEncoder(w).Encode(body); err != nil {
			log.Print(err)
		}
	}
}
