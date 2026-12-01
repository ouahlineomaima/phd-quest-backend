FROM node:24.22.3-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.auth.json ./
COPY src ./src
RUN npm run build:auth
RUN npm prune --omit=dev --ignore-scripts --offline --no-audit --no-fund

FROM node:24.22.3-bookworm-slim
ENV NODE_ENV=development
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist-auth ./dist-auth
USER node
EXPOSE 3100
CMD ["node", "dist-auth/auth-main.js"]
