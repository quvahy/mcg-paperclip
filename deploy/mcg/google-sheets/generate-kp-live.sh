#!/usr/bin/env bash
set -euo pipefail

container=paperclip-paperclip-1
template=/paperclip/templates/kp
credential=/opt/paperclip/credentials/google-sheets-service-account.json

docker exec -i "$container" node "$template/read_google_prices.mjs" < "$credential" |
  docker exec -i -u 1000:1000 "$container" python3 "$template/generate_kp.py" "$@"
