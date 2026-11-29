#!/bin/sh
# Writes the HTTPS server only when a certificate is mounted at /certs, so the image also starts without one.
set -eu
CONF=/etc/nginx/conf.d
if [ -f /certs/server.pem ] && [ -f /certs/server-key.pem ]; then
  cat > "$CONF/tls.conf" <<'TLS'
server {
    listen 443 ssl;
    http2 on;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;
    server_tokens off;

    ssl_certificate     /certs/server.pem;
    ssl_certificate_key /certs/server-key.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:SSL:5m;
    ssl_session_timeout 1h;
    ssl_session_tickets off;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;
    gzip_min_length 1024;

    include /etc/nginx/conf.d/app.locations;
}
TLS
  if [ "${HTTPS_REDIRECT:-off}" = "on" ]; then
    # Everything except the health check moves to HTTPS (the health check is used inside the container)
    cat > "$CONF/redirect.inc" <<REDIR
if (\$request_uri != /nginx-health) { return 301 https://\$host:${HTTPS_PUBLIC_PORT:-8443}\$request_uri; }
REDIR
  else
    : > "$CONF/redirect.inc"
  fi
else
  : > "$CONF/redirect.inc"
fi
