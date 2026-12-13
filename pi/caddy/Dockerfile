# Caddy with the DuckDNS plugin, so it can get certificates for the home's
# DuckDNS name by proving it through DuckDNS (a DNS challenge), with no port
# open for it. compose.yaml builds it: sudo docker compose up --build --detach
FROM caddy:builder AS builder
RUN xcaddy build --with github.com/caddy-dns/duckdns

FROM caddy:latest
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
