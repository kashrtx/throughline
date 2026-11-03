#!/bin/sh
# Builds the Firefox package: manifest.json at the root of the zip, nothing
# from git or the tools folder. Run from the repo root on the firefox branch.
set -e
VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json | head -1)
OUT="throughline-${VERSION}-firefox.zip"
rm -f "$OUT"
zip -qr "$OUT" manifest.json content popup icons LICENSE README.md FIREFOX.md -x '*.DS_Store'
echo "Built $OUT"
