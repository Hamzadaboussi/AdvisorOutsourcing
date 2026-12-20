# Chrome and its libraries come with the Playwright image (the driver uses playwright-core).
FROM mcr.microsoft.com/playwright:v1.66.1-jammy
WORKDIR /app
COPY browser-driver/package*.json ./
RUN npm ci --omit=dev
COPY browser-driver/ ./
ENV PORT=4100 HEADLESS=true
EXPOSE 4100
CMD ["node","src/driver.js"]
