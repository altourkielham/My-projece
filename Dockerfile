# One image: the server and the four built apps.
FROM node:22-alpine AS build
WORKDIR /app
COPY . .
RUN npm ci --no-audit --no-fund && npm run build

FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server apps/server
RUN npm ci --omit=dev -w @mrp/server --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/apps/customer/dist apps/customer/dist
COPY --from=build /app/apps/partner/dist apps/partner/dist
COPY --from=build /app/apps/driver/dist apps/driver/dist
COPY --from=build /app/apps/admin/dist apps/admin/dist
ENV NODE_ENV=production BURAQ_DB=/data/buraq.db BURAQ_UPLOADS=/data/uploads BURAQ_BACKUPS=/data/backups NODE_OPTIONS=--disable-warning=ExperimentalWarning
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
WORKDIR /app/apps/server
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --start-interval=2s CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "--import", "tsx", "src/index.ts"]
