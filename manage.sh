#!/usr/bin/env bash
# Gestione del servizio md-to-docx (systemd).
# Uso: sudo ./manage.sh {install|uninstall|start|stop|restart|status|logs|port|update}
set -euo pipefail

NAME=md-to-docx
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR=/opt/$NAME
ENV_FILE=/etc/$NAME.env
UNIT=/etc/systemd/system/$NAME.service
SVC_USER=mdtodocx
DEFAULT_PORT=8787

need_root() { [[ $EUID -eq 0 ]] || { echo "Serve root: usa sudo $0 $1" >&2; exit 1; }; }
port_in_use() { ss -ltnH "( sport = :$1 )" | grep -q .; }
current_port() { grep -E '^PORT=' "$ENV_FILE" 2>/dev/null | cut -d= -f2; }

find_free_port() {
  local p=${1:-$DEFAULT_PORT}
  while port_in_use "$p"; do p=$((p + 1)); done
  echo "$p"
}

deploy_files() {
  if [[ ! -f $SRC/dist/index.html || -n ${REBUILD:-} ]]; then
    echo "→ build dell'app…"
    (cd "$SRC" && { [[ -d node_modules ]] || npm ci; } && npm run build)
  fi
  install -d "$APP_DIR"
  rm -rf "$APP_DIR/dist"
  cp -r "$SRC/dist" "$APP_DIR/dist"
  install -m 644 "$SRC/server/serve.mjs" "$APP_DIR/serve.mjs"
  chown -R root:root "$APP_DIR"
}

cmd_install() {
  need_root install
  command -v node >/dev/null || { echo "Node.js non trovato" >&2; exit 1; }
  deploy_files

  local port host
  port=$(current_port || true)
  if [[ -z $port ]]; then port=$(find_free_port "${PORT:-$DEFAULT_PORT}"); fi
  host=${HOST:-0.0.0.0}
  printf 'PORT=%s\nHOST=%s\n' "$port" "$host" > "$ENV_FILE"
  chmod 644 "$ENV_FILE"

  id "$SVC_USER" &>/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin "$SVC_USER"

  cat > "$UNIT" <<UNITEOF
[Unit]
Description=Markdown in DOCX (app statica, elaborazione lato client)
After=network.target

[Service]
Type=simple
User=$SVC_USER
Group=$SVC_USER
EnvironmentFile=$ENV_FILE
Environment=WWW_DIR=$APP_DIR/dist
ExecStart=$(command -v node) $APP_DIR/serve.mjs
Restart=on-failure
RestartSec=2
# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_INET AF_INET6
RestrictNamespaces=true
LockPersonality=true
MemoryDenyWriteExecute=false
CapabilityBoundingSet=
SystemCallFilter=@system-service

[Install]
WantedBy=multi-user.target
UNITEOF
  systemctl daemon-reload
  systemctl enable --now "$NAME"
  sleep 1
  systemctl is-active --quiet "$NAME" && echo "✓ Servizio attivo su http://$host:$port  (health: /healthz)" \
    || { echo "✗ Avvio fallito, vedi: $0 logs" >&2; exit 1; }
}

cmd_uninstall() {
  need_root uninstall
  systemctl disable --now "$NAME" 2>/dev/null || true
  rm -f "$UNIT" "$ENV_FILE"
  systemctl daemon-reload
  rm -rf "$APP_DIR"
  id "$SVC_USER" &>/dev/null && userdel "$SVC_USER" || true
  echo "✓ Servizio rimosso (i sorgenti in $SRC non sono toccati)"
}

cmd_update() {
  need_root update
  REBUILD=1 deploy_files
  systemctl restart "$NAME"
  echo "✓ Aggiornato e riavviato"
}

case "${1:-}" in
  install)   cmd_install ;;
  uninstall) cmd_uninstall ;;
  update)    cmd_update ;;
  start|stop|restart) need_root "$1"; systemctl "$1" "$NAME"; echo "✓ $1 eseguito" ;;
  status)    systemctl status "$NAME" --no-pager || true; echo; echo "Porta: $(current_port || echo n/d)" ;;
  logs)      journalctl -u "$NAME" -n 100 --no-pager -f ;;
  port)      current_port ;;
  *) echo "Uso: sudo $0 {install|uninstall|start|stop|restart|status|logs|port|update}"; exit 1 ;;
esac
