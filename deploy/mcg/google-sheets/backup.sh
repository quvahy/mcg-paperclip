#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/opt/paperclip
destination="$root/backups/google-sheets"
db=paperclip-db-1
skill=instances/default/skills/f0f0a470-5d82-45cf-995b-247f29c0be54/mcg-google-sheets

install -d -m 0700 "$destination"
stage=$(mktemp -d "$destination/.pending.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
docker exec "$db" sh -c 'pg_dump -Fc --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$stage/paperclip.dump"
docker exec -i "$db" pg_restore --list < "$stage/paperclip.dump" > "$stage/database-toc.txt"
for table in tool_stdio_command_templates tool_connections tool_connection_installs company_secret_versions company_skill_versions; do
  grep -q "TABLE DATA public $table " "$stage/database-toc.txt"
done

test -s "$root/data/$skill/SKILL.md"
tar -czf "$stage/tools.tar.gz" -C "$root/data" \
  tools/mcg-google-sheets/server.mjs tools/mcg-google-sheets/server-v3.mjs \
  tools/mcg-google-sheets/smoke.mjs tools/mcg-google-sheets/backup.sh "$skill"
(
  cd "$stage"
  sha256sum paperclip.dump database-toc.txt tools.tar.gz > SHA256SUMS
  sha256sum -c SHA256SUMS >&2
)
archive="$destination/$(date -u +%Y%m%dT%H%M%SZ)-${stage##*.}"
mv -T "$stage" "$archive"
printf '%s\n' "$archive"

