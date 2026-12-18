#!/bin/zsh
cd "$(dirname "$0")" || exit 1
RETRO_NODE="$(command -v node)"
if [[ -z "$RETRO_NODE" && -x "/opt/homebrew/bin/node" ]]; then
  RETRO_NODE="/opt/homebrew/bin/node"
elif [[ -z "$RETRO_NODE" && -x "/usr/local/bin/node" ]]; then
  RETRO_NODE="/usr/local/bin/node"
fi
if [[ -z "$RETRO_NODE" ]]; then
  print 'Node.js is needed to play. Install it from https://nodejs.org, then try again.'
  read -r '?Press Return to close.'
  exit 1
fi
if ! curl -fsS http://127.0.0.1:4180/ 2>/dev/null | grep -q 'Retro Basketball'; then
  nohup "$RETRO_NODE" server.mjs > /tmp/retro-basketball-server.log 2>&1 &
  sleep 1
fi
open 'http://127.0.0.1:4180'
