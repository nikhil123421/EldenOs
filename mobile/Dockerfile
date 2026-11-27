# ---------------------------------------------------------------------------
# Stage 1: build the static Expo Web export
# ---------------------------------------------------------------------------
FROM node:24-alpine AS build

WORKDIR /app

ENV EXPO_NO_TELEMETRY=1 \
    CI=1 \
    NODE_ENV=production

# Install from the lockfile so the Linux build is reproducible.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Produces the static single-page export in /app/dist.
RUN npx expo export --platform web

# ---------------------------------------------------------------------------
# Stage 2: serve the export with Nginx and proxy /api to FastAPI
# ---------------------------------------------------------------------------
FROM nginx:alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
    CMD wget -qO- http://127.0.0.1/ >/dev/null 2>&1 || exit 1
