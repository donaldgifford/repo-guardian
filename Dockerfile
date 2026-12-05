# syntax=docker/dockerfile:1.7
# Build stage. Runs on the build platform and cross-compiles, so no step
# here is emulated.
FROM --platform=$BUILDPLATFORM golang:1.26 AS builder

WORKDIR /src

# Modules are a layer, not a cache mount: a layer is exported to the
# registry/gha cache (bake `cache-to`), a cache mount is not, and CI
# runners start with empty mounts. Invalidated only by go.mod/go.sum.
COPY go.mod go.sum ./
RUN go mod download

# Declared after the download on purpose: a declared ARG is part of every
# later RUN's environment, so declaring these at the top gave each target
# platform its own copy of the download step.
ARG TARGETOS
ARG TARGETARCH

# The source is bind-mounted, not copied: no source layer to store or
# export. What reaches the mount is the .dockerignore allowlist (go.mod,
# go.sum, cmd/, internal/, api/, minus tests), so only a change the
# compiler can see re-runs this step. The Go build cache mount then makes
# that re-run incremental: unchanged packages, and every dependency, are
# reused instead of recompiled.
RUN --mount=type=bind,target=. \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} \
    go build -trimpath -ldflags="-s -w" -o /repo-guardian ./cmd/repo-guardian

# Runtime stage
FROM gcr.io/distroless/static-debian12:nonroot

# Metadata first: these never change, so they sit under the one layer
# that does.
EXPOSE 8080 9090

USER nonroot:nonroot

# No Dockerfile HEALTHCHECK: the distroless/static base ships no
# shell, curl, or wget, so an HTTP probe directive can't run inside
# the image. Production runs on k8s where the Helm chart configures
# livenessProbe/readinessProbe against /healthz and /readyz directly.
# Setting NONE explicitly so Docker doesn't sit in `health: starting`
# forever when run via plain `docker run`.
HEALTHCHECK NONE

ENTRYPOINT ["/repo-guardian"]

COPY --from=builder /repo-guardian /repo-guardian
