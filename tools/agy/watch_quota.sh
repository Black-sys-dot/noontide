#!/bin/bash
# Usage: watch_quota.sh <pidfile>. Stops that agy run when any Antigravity quota window has < 22% remaining; snapshots first.
P="/home/black/Projects/ARG Game"; PID=$(cat "$1")
while kill -0 $PID 2>/dev/null; do
  low=$(timeout 30 agy usage 2>/dev/null | awk -F'\t' '/Remaining/{gsub("%","",$3); if ($3+0 < 22) print $2" "$3"%"}' | head -1)
  if [ -n "$low" ]; then
    echo "$(date +%H:%M) quota low: $low -> stopping agy $PID"
    kill -INT $PID; sleep 5; kill -TERM $PID 2>/dev/null; sleep 3; kill -KILL $PID 2>/dev/null
    cd "$P" && mkdir -p backups && tar czf backups/snap_$(date +%Y%m%d_%H%M)_agystop.tgz src docs demo.html scripts 2>/dev/null
    echo "snapshot saved; build: $(npm run build 2>&1 | tail -1)"; exit 0
  fi
  sleep 60
done
echo "$(date +%H:%M) agy run finished on its own (quota never < 22%)"
