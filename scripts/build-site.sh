#!/usr/bin/env bash
# Copy the files that make up the website into _site/ (what GitHub Pages serves).
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf _site
mkdir -p _site
cp index.html hold-math.js patterns.json sw.js manifest.webmanifest icon.svg _site/
touch _site/.nojekyll
echo "Built site in _site/:"
ls -A _site
