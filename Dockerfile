FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build \
    && npm prune --omit=dev \
    && mkdir -p /var/lib/webcraft \
    && chown -R node:node /app /var/lib/webcraft

ENV NODE_ENV=production
ENV PORT=4199
ENV WEBCRAFT_STORAGE_DIR=/var/lib/webcraft

USER node

EXPOSE 4199

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4199/__health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "scripts/server.mjs"]
