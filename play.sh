#!/usr/bin/env bash
# Launch NOONTIDE on the NVIDIA RTX 4050 (not the Intel iGPU).
# Usage: ./play.sh demo                 the game
#        ./play.sh demo boss=jester     starts at the jester fight
set -e
cd "$(dirname "$0")"

PORT=5180
# Start the Vite dev server if it isn't already running on PORT.
if ! curl -s -o /dev/null "http://localhost:$PORT"; then
  npx vite --port "$PORT" --strictPort --bypass-lock >/tmp/noontide-vite.log 2>&1 &
  for i in $(seq 1 40); do curl -s -o /dev/null "http://localhost:$PORT" && break; sleep 0.25; done
fi

# Separate Firefox instance and profile, so it really starts on the NVIDIA GPU
# even if your normal Firefox is already open on the Intel GPU.
PROFILE="$HOME/.cache/noontide-firefox"
mkdir -p "$PROFILE"
prime-run firefox --new-instance --profile "$PROFILE" "http://localhost:$PORT/${1:+$1.html}?debug${2:+&$2}" &
echo "NOONTIDE: http://localhost:$PORT  (RTX 4050 via prime-run; ?debug shows fps + GPU name)"
