#!/usr/bin/env bash
# Starts the whole test setup:  mock Nebula :4000  ->  browser driver :4100  ->  backend (+ advisor app) :8080
#   advisor app ........ http://localhost:8080        (sign in with tok-amira / tok-karim / tok-sana)
#   mock Nebula panel .. http://localhost:4000        (spawn clients, break things)
#   Nebula reader page . http://localhost:4000/nebula (the page the driver reads and clicks)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .run
ROOT=$(pwd)
[ -f .run/pids ] && bash scripts/stop-all.sh || true
JAR=$(ls backend/target/platform-backend-*.jar | head -1)

( cd mock-nebula && PORT=4000 exec nohup node src/server.js > "$ROOT/.run/mock.log" 2>&1 ) &
echo $! >> .run/pids
sleep 1
( cd browser-driver && SITE_URL=http://localhost:4000/nebula PORT=4100 HEADLESS="${HEADLESS:-true}" exec nohup node src/driver.js > "$ROOT/.run/driver.log" 2>&1 ) &
echo $! >> .run/pids
sleep 2
MOCK_SITE_URL=ws://localhost:4100/agent SERVER_PORT=8080 nohup java -jar "$JAR" > .run/backend.log 2>&1 &
echo $! >> .run/pids
for i in $(seq 1 60); do curl -fs localhost:8080/actuator/health >/dev/null 2>&1 && break; sleep 1; done
curl -fs localhost:8080/actuator/health >/dev/null && echo "up: app http://localhost:8080  |  mock panel http://localhost:4000" || { echo "backend did not start, see .run/backend.log"; exit 1; }
