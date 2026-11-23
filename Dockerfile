# Self-hosted deployment: one container serving the web app and /api.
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

FROM base
ENV NODE_ENV=production PORT=8787
RUN pnpm install --frozen-lockfile --prod --filter @vindy/api...
COPY packages/core/src packages/core/src
COPY apps/api/src apps/api/src
COPY --from=web /app/apps/web/dist apps/web/dist
WORKDIR /app/apps/api
USER node
EXPOSE 8787
# Node runs the TypeScript sources directly (type stripping).
CMD ["node", "src/node.ts"]
