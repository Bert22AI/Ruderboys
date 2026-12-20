#!/bin/bash
# Startet das Bootshaus auf diesem Mac, nur hier erreichbar: http://localhost:8123
# Doppelklicken. Das Terminal-Fenster offen lassen, solange du ruderst.
cd "$(dirname "$0")" || exit 1
PORT=8123
URL="http://localhost:$PORT/"

if ! python3 -c '' >/dev/null 2>&1; then
  echo "Python fehlt noch. Der Mac bietet gleich an, die Entwicklerwerkzeuge zu installieren."
  echo "Bitte installieren und danach diese Datei noch einmal doppelklicken."
  xcode-select --install >/dev/null 2>&1
  read -r -p "Enter zum Schließen"
  exit 1
fi
if lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Das Bootshaus läuft schon. Ich öffne nur den Browser."
  open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL"
  exit 0
fi

echo "Bootshaus läuft: $URL   (Fenster schließen = beenden)"
(sleep 1; open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL") &
exec python3 -m http.server "$PORT" --bind 127.0.0.1
