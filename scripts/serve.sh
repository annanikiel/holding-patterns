#!/usr/bin/env bash
# Serve the app locally (browsers block loading patterns.json from file://).
cd "$(dirname "$0")/.."
echo "Open http://localhost:${1:-8000}/"
python3 -m http.server "${1:-8000}"
