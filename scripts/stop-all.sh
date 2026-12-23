#!/usr/bin/env bash
cd "$(dirname "$0")/.."
[ -f .run/pids ] && xargs -r kill < .run/pids 2>/dev/null
rm -f .run/pids
echo stopped
pkill -f "scripts/robot-advisors.mjs" 2>/dev/null || true
