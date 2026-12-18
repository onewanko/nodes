# The nodes as one small image. Keys, accounts and settings are never in it: they stay in a folder of the server (compose.yml).
FROM node:26-alpine AS packages
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=packages /app/node_modules ./node_modules
COPY . .
USER 1000:1000
HEALTHCHECK --interval=60s --timeout=20s --start-period=60s --retries=3 CMD ["node", "online/check.mjs", "--short"]
CMD ["node", "start.mjs"]
