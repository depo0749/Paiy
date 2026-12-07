FROM node:26-alpine AS build
WORKDIR /app

COPY apps/api/package.json ./package.json
RUN npm install --no-audit --no-fund

COPY apps/api/tsconfig.json ./tsconfig.json
COPY apps/api/src ./src
RUN npm run build
RUN npm prune --omit=dev --no-audit --no-fund

FROM node:26-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node infra/postgres/init/001_schema.sql ./schema.sql

USER node
CMD ["node", "dist/server.js"]
