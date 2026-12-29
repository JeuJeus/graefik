FROM golang:1.27.5-trixie@sha256:9e90ede802d84ae4c908cea5ebd9751386bd5c925d94e51c45b38844341e4e50 AS build
COPY main.go /src/main.go
RUN CGO_ENABLED=0 go build -o /fakedocker /src/main.go

FROM scratch
COPY --from=build /fakedocker /fakedocker
USER 65532:65532
ENTRYPOINT ["/fakedocker"]
