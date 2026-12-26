# The digest is the Linux amd64 image for Node 24.22.3 bookworm-slim.
FROM node:24.22.3-bookworm-slim@sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.mjs dsh-runner.mjs deny-tools.mjs no-tools.patch.yml ./
USER 1000:1000
ENTRYPOINT ["node", "server.mjs"]
