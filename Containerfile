FROM docker.io/library/rust:1.85.0-bookworm AS engine
WORKDIR /build
RUN rustup target add wasm32-unknown-unknown
COPY Cargo.toml Cargo.lock ./
COPY engine/ engine/
RUN cargo test --offline --locked && \
    cargo build --offline --locked --release --bin metrizable && \
    cargo build --offline --locked --release --lib --target wasm32-unknown-unknown

FROM docker.io/library/node:22-bookworm-slim AS editor
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json THIRD_PARTY.md ./
COPY src/ src/
COPY tests/ tests/
COPY --from=engine /build/target/wasm32-unknown-unknown/release/metrizable_dtf.wasm src/engine.wasm
RUN npm run check && npm run build && npm test

FROM docker.io/library/debian:bookworm-slim
WORKDIR /app
RUN mkdir /data && chown 10001:10001 /data && chmod 700 /data
COPY --from=editor /build/dist/index.html dist/index.html
COPY --from=engine /build/target/release/metrizable ./metrizable
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["/app/metrizable","health"]
ENTRYPOINT ["/app/metrizable"]
