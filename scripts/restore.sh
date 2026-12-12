#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="${DISPATCH_DIR:-/opt/dispatch-system}"
[[ $# -eq 1 ]] || { echo "Использование: $0 /путь/к/резервной-копии.dump" >&2; exit 2; }
DUMP="$1"
[[ -s "$DUMP" ]] || { echo "Файл резервной копии не найден или пуст." >&2; exit 1; }
cd "$ROOT"
[[ -f .env ]] || { echo "Файл .env не найден." >&2; exit 1; }
echo "ВНИМАНИЕ: данные текущей базы будут заменены содержимым резервной копии."
read -r -p "Для продолжения введите RESTORE: " CONFIRM
[[ "$CONFIRM" == "RESTORE" ]] || { echo "Восстановление отменено."; exit 1; }
docker compose stop api
if ! docker compose exec -T db pg_restore -U dispatch -d dispatch --clean --if-exists --no-owner --role=dispatch < "$DUMP"; then
  docker compose start api
  echo "Восстановление завершилось ошибкой; API снова запущен." >&2
  exit 1
fi
docker compose start api
echo "Восстановление завершено. Проверьте состояние: docker compose ps"
