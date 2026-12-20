#!/usr/bin/env bash
# Builds the advisor app, puts it inside the backend (one port serves both), builds the backend jar.
set -euo pipefail
cd "$(dirname "$0")/.."
( cd advisor-app && npm ci --silent && npm run build --silent )
rm -rf backend/src/main/resources/static && mkdir -p backend/src/main/resources/static
cp -r advisor-app/dist/* backend/src/main/resources/static/
( cd mock-nebula && npm ci --silent )
( cd browser-driver && npm ci --silent )
mvn -q -f backend/pom.xml -DskipTests package
echo "built: backend/target/*.jar (serves the advisor app)"
