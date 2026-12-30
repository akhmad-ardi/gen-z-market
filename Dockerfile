FROM node:24-alpine AS base

# ----------------------------
# Stage 1: Install all dependencies
# ----------------------------
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Skip native build scripts for test-only better-sqlite3 (prod uses PostgreSQL).
RUN npm ci --ignore-scripts

# ----------------------------
# Stage 2: Build application (Vite + TypeScript)
# ----------------------------
FROM deps AS build
WORKDIR /app
COPY . .
RUN node ace build

# ----------------------------
# Stage 3: Minimal production runtime
# ----------------------------
FROM base AS production
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3333

COPY --from=build /app/build ./
# Production uses PostgreSQL (`pg`); skip native build scripts for unused SQLite driver.
RUN npm ci --omit=dev --ignore-scripts \
    && mkdir -p /app/tmp /app/storage/uploads \
    && chown -R node:node /app/tmp /app/storage

USER node
EXPOSE 3333

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3333) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "bin/server.js"]
