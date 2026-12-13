# syntax=docker/dockerfile:1
#
# The voice service's image, for the Raspberry Pi 4 (arm64), as compose.yaml
# builds it. The build context is the repo root, as config/ is outside app/;
# Dockerfile.dockerignore keeps everything else out, the secrets included. By
# hand, from the repo root:
#
#   docker buildx build --platform linux/arm64 --load \
#     -f app/voice-service/Dockerfile -t davbar-voice-service .
#
# Both stages run on the image's own platform, so the native packages (sharp
# and @napi-rs/canvas) are that platform's, and the tests run there too.

ARG NODE_IMAGE=node:26-trixie-slim

# Build: install, test, bundle, then the production packages alone.
FROM ${NODE_IMAGE} AS build

# The pnpm app/package.json names (Node 26 has no Corepack)
RUN npm install --global pnpm@12.25.1

WORKDIR /repo/app

# The workspace's manifests first, so the install is reused until they change
COPY app/package.json app/pnpm-lock.yaml app/pnpm-workspace.yaml ./
COPY app/rapt-laser/package.json rapt-laser/
COPY app/spectra6/package.json spectra6/
COPY app/web/package.json web/
COPY app/voice-service/package.json voice-service/
RUN pnpm install --frozen-lockfile --filter @chromeq/davbar-voice-service...

COPY config /repo/config
COPY app/scripts scripts
COPY app/spectra6 spectra6
COPY app/web web
COPY app/voice-service voice-service

RUN pnpm --dir voice-service test \
  && pnpm --dir voice-service bundle \
  && pnpm --filter @chromeq/davbar-voice-service deploy --prod /deploy

# Run: the bundle, sharp and @napi-rs/canvas, the fonts, and the tap profiles
# and keg lines. Changing the lines means building it again.
FROM ${NODE_IMAGE}

# The taps' .local names, through the Pi's Avahi, whose socket compose.yaml
# mounts. Alpine's musl can't load libnss-mdns, so this is Debian.
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends libnss-mdns \
  && rm -rf /var/lib/apt/lists/* \
  && sed -i 's/^hosts:.*/hosts: files mdns4_minimal [NOTFOUND=return] dns/' /etc/nsswitch.conf \
  && grep -qx 'hosts: files mdns4_minimal \[NOTFOUND=return\] dns' /etc/nsswitch.conf

WORKDIR /app

# package.json says the bundle is an ES module
COPY --from=build /deploy/package.json ./
COPY --from=build /deploy/node_modules node_modules
COPY --from=build /repo/app/voice-service/dist dist
COPY --from=build /repo/app/web/src/fonts/*.woff2 fonts/
COPY --from=build /repo/config/tap-*.json /repo/config/keg-lines.json config/

ENV NODE_ENV=production \
  DAVBAR_CONFIG_DIR=/app/config \
  DAVBAR_FONTS_DIR=/app/fonts

USER node

# GET /health on the port it listens on, on the machine itself
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 8787}/health`).then((answer) => process.exit(answer.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "--enable-source-maps", "dist/main.js"]
