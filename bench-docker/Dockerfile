# The image for `npm run bench:docker`. See bench-docker/bench.sh,
# which makes the build context.
# set versions of node, so that results can be compared over time
ARG NODE_VERSION=26.12.1
# fs.glob also runs in this version of node
ARG NODE_NEXT_VERSION=27.0.0-alpha.0.2.0
# fs.glob also runs in this version of bun
ARG BUN_VERSION=1.4.5
FROM node:${NODE_NEXT_VERSION}-bookworm-slim AS next
FROM oven/bun:${BUN_VERSION} AS bun
FROM node:${NODE_VERSION}-bookworm-slim
COPY --from=next /usr/local/bin/node /usr/local/bin/node-next
ENV NODE_NEXT=/usr/local/bin/node-next
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
ENV BUN=/usr/local/bin/bun

# the other implementations that benchmark.sh compares against, in a
# layer before the glob code so that a rebuild does not install them
WORKDIR /glob/bench-working-dir
RUN npm init -y >/dev/null \
  && npm install --no-audit --no-fund --silent \
    fast-glob@3 glob7@npm:glob@7 glob8@npm:glob@8 globby@16 \
    tinyglobby@0.2

# the built glob package and its dependencies
WORKDIR /glob
COPY glob/ ./
COPY benchmark.sh patterns.sh make-benchmark-fixture.sh ./
COPY bench-docker/ bench-docker/

ENTRYPOINT ["bash", "bench-docker/run.sh"]
