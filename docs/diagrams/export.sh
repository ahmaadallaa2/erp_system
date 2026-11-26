#!/usr/bin/env bash
# Export Mermaid (.mmd) and PlantUML (.puml) sources to SVG + PNG.
# Docs/diagrams only — no app code.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SRC="$ROOT/source"
OUT="$ROOT/exported"
MMDC="${MMDC:-/tmp/mmdc-tools/node_modules/.bin/mmdc}"
CHROME="${CHROME:-/usr/bin/google-chrome-stable}"

mkdir -p "$OUT"

if [[ ! -x "$MMDC" ]]; then
  echo "mmdc not found at $MMDC; set MMDC=..." >&2
  exit 1
fi

export PUPPETEER_EXECUTABLE_PATH="$CHROME"

shopt -s nullglob
for f in "$SRC"/*.mmd; do
  base="$(basename "$f" .mmd)"
  echo "Mermaid: $base"
  "$MMDC" -i "$f" -o "$OUT/${base}.svg" -b transparent
  "$MMDC" -i "$f" -o "$OUT/${base}.png" -b white -s 2
done

for f in "$SRC"/*.puml; do
  base="$(basename "$f" .puml)"
  echo "PlantUML: $base"
  plantuml -tsvg -o "$OUT" "$f"
  # plantuml writes next to -o path; normalize name
  if [[ -f "$OUT/${base}.svg" ]]; then
    rsvg-convert -f png -o "$OUT/${base}.png" "$OUT/${base}.svg"
  else
    # some plantuml versions nest under source/
    found="$(find "$OUT" -name "${base}.svg" | head -1)"
    if [[ -n "$found" ]]; then
      mv "$found" "$OUT/${base}.svg"
      rsvg-convert -f png -o "$OUT/${base}.png" "$OUT/${base}.svg"
    fi
  fi
done

echo "Done. Exports in $OUT"
ls -la "$OUT" | head -80
