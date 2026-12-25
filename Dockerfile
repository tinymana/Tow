# Game server plus the built client. One container runs everything.
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm run build:server
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATABASE_FILE=/data/tow.db
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
VOLUME /data
EXPOSE 8080
CMD ["node", "dist-server/index.js"]
