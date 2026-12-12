#!/usr/bin/env bash
set -Eeuo pipefail

REPO_URL="https://github.com/rodney696/dispatch-system.git"
INSTALL_DIR="/opt/dispatch-system"
log() { printf '\n[dispatch] %s\n' "$*"; }
fail() { printf '\n[dispatch] ОШИБКА: %s\n' "$*" >&2; exit 1; }

[[ "${EUID}" -eq 0 ]] || fail "Запустите установщик от root: curl ... | sudo bash"

if [[ -f "$INSTALL_DIR/.env" ]]; then
  [[ -n "${HTTP_PORT:-}" ]] || HTTP_PORT="$(sed -n 's/^HTTP_PORT=//p' "$INSTALL_DIR/.env" | tail -n 1)"
  [[ -n "${HTTPS_PORT:-}" ]] || HTTPS_PORT="$(sed -n 's/^HTTPS_PORT=//p' "$INSTALL_DIR/.env" | tail -n 1)"
fi
HTTP_PORT="${HTTP_PORT:-80}"
HTTPS_PORT="${HTTPS_PORT:-443}"
for port in "$HTTP_PORT" "$HTTPS_PORT"; do
  [[ "$port" =~ ^[0-9]{1,5}$ ]] && (( 10#$port >= 1 && 10#$port <= 65535 )) || fail "Некорректный внешний порт: $port"
done
[[ "$HTTP_PORT" != "$HTTPS_PORT" ]] || fail "HTTP_PORT и HTTPS_PORT должны отличаться."
export HTTP_PORT HTTPS_PORT
command -v apt-get >/dev/null 2>&1 || fail "Поддерживаются только Ubuntu и Debian."
[[ -r /etc/os-release ]] || fail "Не удалось определить операционную систему."
. /etc/os-release
case "${ID:-}" in
  ubuntu)
    case "${VERSION_ID:-}" in 22.04|24.04) ;; *) fail "Поддерживаются Ubuntu 22.04 и 24.04. Обнаружена ${VERSION_ID:-unknown}." ;; esac
    ;;
  debian)
    case "${VERSION_ID:-}" in 12|13) ;; *) fail "Поддерживаются Debian 12 и 13. Обнаружена ${VERSION_ID:-unknown}." ;; esac
    ;;
  *) fail "Поддерживаются Ubuntu 22.04/24.04 и Debian 12/13. Обнаружена ${ID:-unknown}." ;;
esac

log "Установка системных инструментов"
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git openssl

if ! docker compose version >/dev/null 2>&1; then
  log "Установка Docker Engine и Compose из официального репозитория Docker"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  ARCH="$(dpkg --print-architecture)"
  CODENAME="${VERSION_CODENAME:-}"
  [[ -n "$CODENAME" ]] || fail "Не удалось определить кодовое имя выпуска ОС."
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' "$ARCH" "$ID" "$CODENAME" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

systemctl enable --now docker

if [[ -e "$INSTALL_DIR" && ! -d "$INSTALL_DIR/.git" ]]; then
  fail "$INSTALL_DIR уже существует и не является Git-репозиторием. Установщик не будет удалять его содержимое."
fi

if [[ -d "$INSTALL_DIR/.git" ]]; then
  log "Создание резервной копии перед обновлением"
  if [[ -f "$INSTALL_DIR/.env" ]]; then
    BACKUP_DIR="/var/backups/dispatch-system"
    install -d -m 0700 "$BACKUP_DIR"
    if ! (cd "$INSTALL_DIR" && docker compose up -d db); then
      fail "Не удалось запустить базу для резервного копирования. Обновление остановлено."
    fi
    DB_READY=0
    for attempt in $(seq 1 30); do
      if (cd "$INSTALL_DIR" && docker compose exec -T db pg_isready -U dispatch -d dispatch >/dev/null 2>&1); then DB_READY=1; break; fi
      sleep 2
    done
    [[ "$DB_READY" -eq 1 ]] || fail "База данных не готова к резервному копированию. Обновление остановлено."
    BACKUP_FILE="$BACKUP_DIR/pre-update-$(date -u +%Y%m%dT%H%M%SZ).dump"
    if ! (cd "$INSTALL_DIR" && docker compose exec -T db pg_dump -U dispatch -d dispatch -Fc > "$BACKUP_FILE"); then
      rm -f "$BACKUP_FILE"
      fail "Не удалось создать резервную копию базы. Обновление остановлено, текущая версия не изменена."
    fi
    test -s "$BACKUP_FILE" || fail "Резервная копия получилась пустой. Обновление остановлено."
    chmod 600 "$BACKUP_FILE"
    log "Резервная копия сохранена: $BACKUP_FILE"
  fi
  log "Обновление исходного кода"
  git -C "$INSTALL_DIR" fetch origin main
  git -C "$INSTALL_DIR" checkout main
  git -C "$INSTALL_DIR" pull --ff-only origin main
else
  log "Загрузка проекта"
  git clone --branch main --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"
install -d -m 0755 "$INSTALL_DIR/data/caddy"
if [[ ! -f "$INSTALL_DIR/data/caddy/Caddyfile" ]]; then install -m 0644 "$INSTALL_DIR/deploy/caddy/Caddyfile" "$INSTALL_DIR/data/caddy/Caddyfile"; fi
if [[ ! -f .env ]]; then
  DB_PASSWORD="$(openssl rand -hex 32)"
  umask 077
  printf 'POSTGRES_PASSWORD=%s\n' "$DB_PASSWORD" > .env
  chmod 600 .env
fi
grep -q '^HTTP_PORT=' .env || printf 'HTTP_PORT=%s\n' "$HTTP_PORT" >> .env
grep -q '^HTTPS_PORT=' .env || printf 'HTTPS_PORT=%s\n' "$HTTPS_PORT" >> .env
chmod 600 .env

log "Сборка и запуск приложения"
docker compose up -d --build
docker compose up -d --force-recreate caddy

log "Ожидание готовности API"
READY=0
for attempt in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${HTTP_PORT}/health/ready" >/dev/null; then READY=1; break; fi
  sleep 3
done
[[ "$READY" -eq 1 ]] || {
  docker compose ps
  docker compose logs --tail=100 api db caddy
  fail "Система не прошла проверку готовности. Смотрите журналы выше."
}

log "Настройка ежедневного резервного копирования"
install -m 0644 "$INSTALL_DIR/deploy/systemd/dispatch-backup.service" /etc/systemd/system/dispatch-backup.service
install -m 0644 "$INSTALL_DIR/deploy/systemd/dispatch-backup.timer" /etc/systemd/system/dispatch-backup.timer
systemctl daemon-reload
systemctl enable --now dispatch-backup.timer

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow "${HTTP_PORT}/tcp" >/dev/null || true
  ufw allow "${HTTPS_PORT}/tcp" >/dev/null || true
  ufw allow "${HTTPS_PORT}/udp" >/dev/null || true
fi

IP="$(hostname -I | awk '{print $1}')"
log "Установка завершена"
if [[ "$HTTP_PORT" == "80" ]]; then
  printf 'Адрес: http://%s\n' "${IP:-IP-сервера}"
else
  printf 'Адрес: http://%s:%s\n' "${IP:-IP-сервера}" "$HTTP_PORT"
fi
printf 'Логин: admin\nПароль: admin\n'
printf 'При первом входе система потребует сменить пароль.\n'
printf 'Каталог установки: %s\n' "$INSTALL_DIR"
