# syntax=docker/dockerfile:1

# ---- build -----------------------------------------------------------------
# Compiles the API to dist/ and the client to client/dist. Dev dependencies
# live only in this stage; the image that ships does not contain them.
FROM node:25-alpine AS build
WORKDIR /app

# mongodb-memory-server downloads a MongoDB binary on install. It is a test
# dependency, and the build does not run the tests.
ENV MONGOMS_DISABLE_POSTINSTALL=1

COPY package.json package-lock.json ./
RUN npm ci

COPY client/package.json client/package-lock.json ./client/
RUN npm ci --prefix client

COPY tsconfig.json tsconfig.build.json ./
COPY shared ./shared
COPY src ./src
RUN npm run build

COPY client ./client
RUN npm run build --prefix client

# ---- runtime ---------------------------------------------------------------
FROM node:25-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY --from=build /app/client/dist ./client/dist

# The base image ships this unprivileged user; nothing here needs root.
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/src/server.js"]
