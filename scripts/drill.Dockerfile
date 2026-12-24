# `pnpm drill` on Linux, for a machine with Docker but no Litestream (docs/SELF-HOSTING.md): the repo built as the release image builds it, plus the pinned
# Litestream binary, so the drill runs unchanged beside the server it restores.
FROM litestream/litestream:0.5.17 AS litestream

FROM node:24-bookworm-slim
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build
CMD ["pnpm", "drill"]
