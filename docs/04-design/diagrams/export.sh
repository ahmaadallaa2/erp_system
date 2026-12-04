#!/usr/bin/env bash
# Render every diagram source to SVG (for docs) and PNG at 3x (for the book).
# Requires: mmdc (npm i -g @mermaid-js/mermaid-cli) and plantuml (brew/apt install plantuml).
# Usage: docs/04-design/diagrams/export.sh            (all files)
#        docs/04-design/diagrams/export.sh deploy-dev (one id)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SRC="$ROOT/source"
OUT="$ROOT/exported"
mkdir -p "$OUT"

# PlantUML crops PNGs at 4096 px by default; book PNGs at 300 dpi are larger.
export PLANTUML_LIMIT_SIZE=16384

shopt -s nullglob
if [[ $# -gt 0 ]]; then
  files=()
  for id in "$@"; do files+=("$SRC/$id".mmd "$SRC/$id".puml); done
else
  files=("$SRC"/*.mmd "$SRC"/*.puml)
fi

written=()
for f in "${files[@]}"; do
  [[ -f "$f" ]] || continue
  id="$(basename "${f%.*}")"
  case "$f" in
    *.mmd)
      mmdc -q -c "$ROOT/mermaid-config.json" -i "$f" -o "$OUT/$id.svg" -b transparent
      mmdc -q -c "$ROOT/mermaid-config.json" -i "$f" -o "$OUT/$id.png" -s 3 -b white
      ;;
    *.puml)
      # Older PlantUML versions print a Java exception and still exit 0: treat that as a failure.
      for fmt in svg png; do
        extra=(); [[ $fmt == png ]] && extra=(-Sdpi=300)
        log="$(plantuml -charset UTF-8 -failfast2 -t$fmt "${extra[@]}" -o "$OUT" "$f" 2>&1)" || { echo "$log" >&2; exit 1; }
        if grep -qE 'Exception|Error line|Syntax Error' <<<"$log"; then
          echo "PlantUML failed on $f:" >&2; grep -m3 -E 'Exception|Error' <<<"$log" >&2; exit 1
        fi
      done
      ;;
  esac
  written+=("$id.svg" "$id.png")
done

if [[ ${#written[@]} -eq 0 ]]; then
  echo "No diagram sources found." >&2
  exit 1
fi
printf 'wrote exported/%s\n' "${written[@]}"
