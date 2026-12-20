FROM node:26-slim AS base
RUN npm install -g pnpm@12.23.0
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/core/package.json packages/core/

FROM base AS web
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @vindy/web build

FROM node:26-slim AS boundaries
WORKDIR /app
COPY packages/core/package.json packages/core/
COPY packages/core/src/boundaries packages/core/src/boundaries
COPY packages/core/scripts/*boundar*.ts packages/core/scripts/
COPY packages/core/boundary-cache packages/core/boundary-cache
RUN node packages/core/scripts/prepare-boundaries.ts boundaries

FROM base
ENV NODE_ENV=production PORT=8787
RUN pnpm install --frozen-lockfile --prod --filter @vindy/api...
COPY packages/core/src packages/core/src
COPY apps/api/src apps/api/src
COPY --from=web /app/apps/web/dist apps/web/dist
COPY --from=boundaries /app/boundaries apps/api/boundaries
WORKDIR /app/apps/api
USER node
EXPOSE 8787
CMD ["node", "src/node.ts"]
