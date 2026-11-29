# Stage 1: build the static site
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Stage 2: serve it with Nginx (the -otel variant includes the OpenTelemetry module),
# proxying /api to the server
FROM nginx:1.27-alpine-otel
ENV API_UPSTREAM=server:5000 \
    OTEL_TRACE=off \
    OTEL_EXPORTER_HOSTPORT=127.0.0.1:4317     HSTS_VALUE=""     HTTPS_REDIRECT=off
COPY nginx.main.conf /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY app.locations.template /etc/nginx/templates/app.locations.template
COPY headers.inc.template /etc/nginx/templates/headers.inc.template
COPY --chmod=755 30-tls.sh /docker-entrypoint.d/30-tls.sh
COPY otel.conf.template /etc/nginx/templates/10-otel.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80 443
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1/nginx-health || exit 1
