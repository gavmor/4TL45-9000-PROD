# One image: the server serves the built client alongside the API and the sockets.
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml turbo.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/crt-theme/package.json packages/crt-theme/
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
RUN pnpm install --frozen-lockfile

COPY . .
# Git's file list is for the source stage only.
RUN rm -rf .git && pnpm build
# Compressed copies the server sends to browsers that take gzip (all of them).
RUN find apps/client/dist \( -name "*.js" -o -name "*.css" \) -size +1k -exec gzip -9k {} +

# The AGPL's offer (OQ-40): this version's source, served at /source.tar.gz beside the client. Only what is named
# here goes in: a host's own files in the build folder (a content pack, a database copy, notes) never do, whatever
# .dockerignore says. A new folder or root file of the project joins these lists (CI compares the archive with git).
# Built from a git checkout, git's own file list (the index, nothing of the history) also takes out what git doesn't
# track inside those folders: a stray note in apps/ stays on the host. Without one (a build from this archive), the
# lists alone decide.
FROM alpine:3 AS source
WORKDIR /src
COPY .git/inde[x] .git/HEA[D] ./.git/
COPY apps ./apps
COPY packages ./packages
COPY content ./content
COPY content-packs/generic ./content-packs/generic
COPY docs/assets ./docs/assets
COPY e2e ./e2e
COPY scripts ./scripts
COPY .github ./.github
COPY .githooks ./.githooks
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json eslint.config.mjs .prettierrc \
     .gitignore .gitattributes .dockerignore .env.example Dockerfile docker-compose.yml docker-compose.release.yml \
     litestream.yml LICENSE README.md CHANGELOG.md SECURITY.md ./
RUN if [ -f .git/index ]; then apk add --no-cache git && mkdir -p .git/objects .git/refs       && git ls-files --others -z | xargs -0 -r rm -f -- && find . -type d -empty -delete; fi;     rm -rf .git && tar -czf /source.tar.gz -C /src .

FROM node:24-alpine AS runtime
WORKDIR /app
ARG RELEASE=dev
ENV RELEASE=$RELEASE \
    NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    CLIENT_DIST=/app/client \
    CONTENT_PACK_DIR=/app/content-packs/generic \
    PUBLIC_PACK_DIR=/app/content-packs/generic \
    DATABASE_PATH=/data/4tl45.db \
    UPLOAD_DIR=/data/uploads

COPY --from=build /app/apps/server/dist ./server
COPY --from=build /app/apps/client/dist ./client
COPY --from=source /source.tar.gz ./client/source.tar.gz
COPY content-packs/generic ./content-packs/generic

# The server bundle inlines every dependency, so the runtime image carries no node_modules (PRD §11.3).
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]
