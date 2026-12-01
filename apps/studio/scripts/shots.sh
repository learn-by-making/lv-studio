#!/usr/bin/env bash
# Screenshots of the built single file: bash apps/studio/scripts/shots.sh [name query]...
# Writes apps/studio/shots/<name>.png. Each headless Chrome starts with an empty
# profile. In the Beta the app is the frame; `demo=1` opens Bürohaus Lindenhof.
# Needs Chrome at the usual path.
set -u
here="$(cd "$(dirname "$0")/.." && pwd)"
file="$here/dist-single/lv-studio.html"
win="$(cygpath -m "$file" 2>/dev/null || echo "$file")"
chrome="C:/Program Files/Google/Chrome/Application/chrome.exe"
mkdir -p "$here/shots"
shoot() {
  local name="$1" query="$2"
  "$chrome" --headless=new --disable-gpu --hide-scrollbars --window-size=${BREITE:-1440},900 --virtual-time-budget=25000 \
    --screenshot="$(cygpath -m "$here/shots/$name.png" 2>/dev/null || echo "$here/shots/$name.png")" \
    "file:///$win?$query" >/dev/null 2>&1
}
if [ "$#" -ge 2 ]; then
  while [ "$#" -ge 2 ]; do shoot "$1" "$2"; shift 2; done
  exit 0
fi
for theme in light dark; do
  shoot "rahmen-01-start-$theme" "theme=$theme&x=1"
  shoot "rahmen-02-lv-$theme" "theme=$theme&demo=1"
done