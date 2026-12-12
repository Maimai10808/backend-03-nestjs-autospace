ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE} AS base
WORKDIR /lab
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS workspace
RUN npm install --global pnpm@12.3.4
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/types/package.json ./packages/types/

FROM workspace AS api-tools
RUN --mount=type=cache,id=autospace-pnpm,target=/root/.local/share/pnpm/store \
    pnpm --filter @autospace/api install --frozen-lockfile
COPY apps/api/prisma/ ./apps/api/prisma/
COPY apps/api/prisma.config.ts ./apps/api/
# The config loader needs a URL for generate. No connection or production secret is needed.
RUN --mount=type=cache,id=autospace-prisma,target=/root/.cache/prisma \
    export DATABASE_URL=postgresql://localhost/build && \
    (pnpm --filter @autospace/api db:generate || (sleep 3 && pnpm --filter @autospace/api db:generate)) && \
    cp "$(find node_modules -type f -name 'schema-engine-*' -perm /111 -print -quit)" /lab/prisma-schema-engine

FROM api-tools AS api-build
COPY apps/api/src/ ./apps/api/src/
COPY apps/api/tsconfig.json ./apps/api/
RUN pnpm --filter @autospace/api build

FROM workspace AS web-build
RUN --mount=type=cache,id=autospace-pnpm,target=/root/.local/share/pnpm/store \
    pnpm --filter @autospace/web... install --frozen-lockfile
COPY packages/types/ ./packages/types/
COPY apps/web/ ./apps/web/
RUN mkdir -p apps/web/public && pnpm --filter @autospace/web build

FROM workspace AS api-prod
RUN --mount=type=cache,id=autospace-pnpm,target=/root/.local/share/pnpm/store \
    pnpm --filter @autospace/api install --prod --frozen-lockfile

FROM workspace AS web-prod
RUN --mount=type=cache,id=autospace-pnpm,target=/root/.local/share/pnpm/store \
    pnpm --filter @autospace/web... install --prod --frozen-lockfile

# The migration process needs the Prisma CLI. It runs separately from the API.
FROM api-tools AS migrate
WORKDIR /lab/apps/api
COPY deploy/grants.sql ./
ENV PRISMA_SCHEMA_ENGINE_BINARY=/lab/prisma-schema-engine
USER node
CMD ["sh", "-ec", "./node_modules/.bin/prisma migrate deploy && ./node_modules/.bin/prisma db execute --file ./grants.sql"]

FROM base AS api
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3118
COPY --from=api-prod /lab/node_modules ./node_modules
COPY --from=api-prod /lab/apps/api/ ./apps/api/
COPY --from=api-build /lab/apps/api/dist ./apps/api/dist
WORKDIR /lab/apps/api
USER node
EXPOSE 3118
CMD ["node", "dist/main.js"]

FROM base AS web
ENV NODE_ENV=production PARKING_MODE=nest
COPY --from=web-prod /lab/node_modules ./node_modules
COPY --from=web-prod /lab/apps/web/ ./apps/web/
COPY --from=web-build /lab/packages/types/ ./packages/types/
COPY --from=web-build /lab/apps/web/next.config.ts ./apps/web/
COPY --from=web-build /lab/apps/web/public ./apps/web/public
COPY --from=web-build --chown=node:node /lab/apps/web/.next ./apps/web/.next
WORKDIR /lab/apps/web
USER node
EXPOSE 3208
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3208"]
