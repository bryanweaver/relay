# Two images from one file: `odc` is the Rust node, `services` runs the
# gateway (default) or the link emulator.
FROM rust:1-slim-bookworm AS rust
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev
WORKDIR /build
COPY services/odc/Cargo.toml services/odc/Cargo.lock ./
# Compile dependencies in their own layer.
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked
COPY services/odc/src src
RUN touch src/main.rs && cargo build --release --locked

FROM gcr.io/distroless/cc-debian12:nonroot AS odc
COPY --from=rust /build/target/release/odc /odc
USER 65532:65532
ENTRYPOINT ["/odc"]

FROM node:22-bookworm-slim AS web
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm run bundle

FROM gcr.io/distroless/nodejs22-debian12:nonroot AS services
WORKDIR /app
COPY --from=web /build/build ./
COPY --from=web /build/apps/web/dist ./site
ENV NODE_ENV=production SITE_DIR=/app/site
USER 65532:65532
CMD ["gateway.mjs"]
