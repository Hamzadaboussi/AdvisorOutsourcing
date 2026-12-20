FROM node:22-slim
WORKDIR /app
COPY mock-nebula/package*.json ./
RUN npm ci --omit=dev
COPY mock-nebula/ ./
ENV PORT=4000
EXPOSE 4000
CMD ["node","src/server.js"]
