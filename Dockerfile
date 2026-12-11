FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src/ src/
COPY migrations/ migrations/
COPY public/ public/
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV HOST=0.0.0.0 PORT=8080 SQLITE_PATH=/app/data/rainy.sqlite
EXPOSE 8080
CMD ["node", "src/server.ts"]
