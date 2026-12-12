#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="${DISPATCH_DIR:-/opt/dispatch-system}"
DEST="${BACKUP_DIR:-/var/backups/dispatch-system}"
[[ -d "$ROOT" ]] || { echo "Каталог проекта не найден: $ROOT" >&2; exit 1; }
[[ -f "$ROOT/.env" ]] || { echo "Файл .env не найден." >&2; exit 1; }
cd "$ROOT"
mkdir -p "$DEST"
chmod 700 "$DEST"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="$DEST/dispatch-$STAMP.dump"
if ! docker compose ps --status running --services | grep -qx db; then
  echo "Контейнер базы данных не запущен." >&2
  exit 1
fi
umask 077
docker compose exec -T db pg_dump -U dispatch -d dispatch -Fc > "$TARGET"
test -s "$TARGET"
chmod 600 "$TARGET"
find "$DEST" -maxdepth 1 -type f -name "*.dump" -mtime +14 -delete
echo "Резервная копия создана: $TARGET"
