FROM docker.io/library/rust:1.85.0-bookworm AS engine
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends libsqlite3-dev && \
    cp -L /usr/lib/*/libsqlite3.so.0 /build/libsqlite3.so.0 && rm -rf /var/lib/apt/lists/*
RUN rustup target add wasm32-unknown-unknown
COPY Cargo.toml Cargo.lock ./
COPY engine/ engine/
RUN cargo test --offline --locked && \
    cargo build --offline --locked --release --bin romy-dtf && \
    cargo build --offline --locked --release --lib --target wasm32-unknown-unknown

FROM docker.io/library/node:22-bookworm-slim AS editor
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json tsconfig.base.json tsconfig.node.json LICENSE THIRD_PARTY.md ./
COPY src/ src/
COPY tests/ tests/
# npm run check type checks these too, so the image must not silently skip them.
COPY mcp/ mcp/
COPY scripts/ scripts/
COPY --from=engine /build/target/wasm32-unknown-unknown/release/romy_dtf.wasm src/engine.wasm
RUN npm run check && npm run build && npm test

FROM docker.io/library/debian:bookworm-slim
WORKDIR /app
COPY --from=engine /build/libsqlite3.so.0 /usr/lib/libsqlite3.so.0
RUN mkdir /data && chown 10001:10001 /data && chmod 700 /data
COPY LICENSE THIRD_PARTY.md /usr/share/doc/romy-dtf/
COPY --from=editor /build/dist/index.html dist/index.html
COPY --from=engine /build/target/release/romy-dtf ./romy-dtf
USER 10001:10001
EXPOSE 8080
# OCI images cannot store a health check. Start.command sets it.
ENTRYPOINT ["/app/romy-dtf"]
