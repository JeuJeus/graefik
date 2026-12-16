FROM golang:1.27.5-trixie@sha256:0927a69e8e51ee2a7c8a9eebd81faf0dc9b363f3192a7e84f8c9b41635565f3c AS build
COPY main.go /src/main.go
RUN CGO_ENABLED=0 go build -o /fakedocker /src/main.go

FROM scratch
COPY --from=build /fakedocker /fakedocker
USER 65532:65532
ENTRYPOINT ["/fakedocker"]
