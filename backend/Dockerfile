# Build context is the repo root:  docker build -f backend/Dockerfile .
FROM node:22-slim AS app
WORKDIR /w/advisor-app
COPY advisor-app/package*.json ./
RUN npm ci
COPY advisor-app/ ./
RUN npm run build

FROM maven:3.9-eclipse-temurin-21 AS jar
WORKDIR /w
COPY backend/pom.xml backend/pom.xml
RUN mvn -q -f backend/pom.xml dependency:go-offline || true
COPY backend/src backend/src
COPY --from=app /w/advisor-app/dist backend/src/main/resources/static
RUN mvn -q -f backend/pom.xml -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=jar /w/backend/target/platform-backend-*.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java","-jar","/app/app.jar"]
