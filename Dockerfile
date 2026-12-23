FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --no-fund --no-audit
COPY packages packages
COPY apps apps
RUN npm run build

# The server bundles include their dependencies, so no node_modules here.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production WEB_DIR=/app/web
RUN echo '{ "type": "module" }' > package.json
COPY --from=build /app/apps/server/dist server/dist
COPY --from=build /app/apps/server/migrations server/migrations
COPY --from=build /app/apps/web/dist web
USER node
CMD ["node", "server/dist/api.js"]
