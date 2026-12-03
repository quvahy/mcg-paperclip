#!/bin/sh
set -eu
# shortcut: dependencies live in the container layer, add them to the image before automated redeploys.
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends libreoffice-writer poppler-utils fonts-liberation
fc-cache -f
soffice --version
python3 /paperclip/templates/kp/test_generate_kp.py
