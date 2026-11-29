#!/usr/bin/env bash
# Create a local certificate authority and one server certificate for the Docker stack.
# Used for MariaDB TLS (replication, shared database access) and for HTTPS on Nginx.
#
#   bash cloud/scripts/gen-cert.sh            create certificates if they do not exist yet
#   bash cloud/scripts/gen-cert.sh --force    replace them (every client must trust the new CA)
#
# Output (git-ignored): cloud/docker/certs/{ca.pem, ca-key.pem, server.pem, server-key.pem}
# These are LOCAL DEVELOPMENT certificates. Browsers will warn about the CA until you trust
# ca.pem; clients of the shared database pass it as their CA file.
set -euo pipefail

DIR="$(cd "$(dirname "$0")/../docker" && pwd)/certs"
mkdir -p "$DIR"
cd "$DIR"

if [[ -f server.pem && "${1:-}" != "--force" ]]; then
  echo "certificates already exist in $DIR (use --force to replace them)"
  exit 0
fi

DAYS=825
# Every name a client may use to reach the servers
SAN="DNS:localhost,DNS:mariadb,DNS:mariadb-replica,DNS:client,DNS:learnhub.local,IP:127.0.0.1,IP:::1"
[[ -n "${EXTRA_SAN:-}" ]] && SAN="$SAN,$EXTRA_SAN"   # e.g. EXTRA_SAN="IP:192.168.1.20"

# 1. Certificate authority
openssl genrsa -out ca-key.pem 4096 2>/dev/null
openssl req -x509 -new -nodes -key ca-key.pem -sha256 -days "$DAYS" \
  -subj "/O=LearnHub local development/CN=LearnHub local CA"   -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"   -addext "subjectKeyIdentifier=hash" -out ca.pem   # strict TLS clients (Python 3.13+) require these

# 2. Server key and certificate request
openssl genrsa -out server-key.pem 2048 2>/dev/null
openssl req -new -key server-key.pem -subj "/O=LearnHub/CN=learnhub.local" -out server.csr

# 3. Sign it with the CA, listing every name in subjectAltName
cat > server.ext <<EOF
subjectAltName = $SAN
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
EOF
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -out server.pem \
  -days "$DAYS" -sha256 -extfile server.ext 2>/dev/null
rm -f server.csr server.ext ca.srl

# The containers' database user must be able to read the key (this is a throwaway local CA)
chmod 644 ca.pem server.pem server-key.pem
chmod 600 ca-key.pem
echo "created certificates in $DIR"
openssl x509 -in server.pem -noout -subject -issuer -enddate -ext subjectAltName | sed 's/^/  /'
