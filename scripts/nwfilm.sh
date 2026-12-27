#!/bin/bash
# nwfilm.sh [outdir] [scenarios] - muted headless films of the Noonwife in the game (looks,watched,unwatched,sweep,stagger,standoff,leaving,perf)
cd "$(dirname "$0")/.." || exit 1
OUT=${1:-$PWD/_work/game/film}; V=${2:-looks}
G=~/.claude/skills/gentle-compute/scripts/gentle
for i in $(seq 1 20); do pgrep -f "[n]oontide-firefox" >/dev/null || break; [ "$i" = 20 ] && { echo "user is playing"; exit 3; }; sleep 5; done
mkdir -p "$OUT"
flock -w 170 /tmp/claude-1003/s/767786048805/scratchpad/gpu.lock timeout 130 $G --gpu --level light -- node scripts/film.mjs --views none --t 10.5 --out "$OUT" --timeout 115 --extra "mute&nwfilm=$V" 2>&1 | grep -v "warn:" | grep -E "^\[log\]|\[page\]|FAILED|refused|[Ee]rror" | cut -c1-400 | head -90
