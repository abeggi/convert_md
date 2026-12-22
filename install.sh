#!/usr/bin/env bash
# Installazione completa di Markdown in Word come servizio systemd.
# Uso:  sudo ./install.sh [--check]
#   --check   controlla solo i requisiti, non installa nulla
# Variabili opzionali:  PORT=8787 (porta di partenza, si sceglie la prima libera)
#                       HOST=0.0.0.0 (indirizzo di ascolto)
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIN_NODE=20
CHECK_ONLY=0
[[ ${1:-} == "--check" ]] && CHECK_ONLY=1

ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$*"; ERRORS=$((ERRORS + 1)); }
ERRORS=0

echo "Controllo dei requisiti…"

# 1) Linux con systemd
if [[ $(uname -s) == Linux ]] && command -v systemctl >/dev/null && [[ -d /run/systemd/system ]]; then
  ok "Linux con systemd"
else
  fail "Serve Linux con systemd (per altri sistemi usa: npm run build && node server/serve.mjs)"
fi

# 2) Node.js >= 20, installato a livello di sistema
if command -v node >/dev/null; then
  NODE_BIN=$(readlink -f "$(command -v node)")
  NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
  if (( NODE_MAJOR >= MIN_NODE )); then ok "Node.js $(node -v) ($NODE_BIN)"; else fail "Node.js $(node -v) è troppo vecchio: serve la $MIN_NODE o successiva"; fi
  # il servizio gira con ProtectHome: un Node installato in /home o /root (nvm) non sarebbe eseguibile
  if [[ $NODE_BIN == /home/* || $NODE_BIN == /root/* ]]; then
    fail "Node è in $NODE_BIN: il servizio non può usarlo. Installalo a livello di sistema (vedi README)"
  fi
else
  fail "Node.js non trovato: serve la versione $MIN_NODE o successiva (vedi README)"
fi

# 3) npm, ss (iproute2), root
command -v npm >/dev/null && ok "npm $(npm -v)" || fail "npm non trovato"
command -v ss  >/dev/null && ok "ss (iproute2)" || fail "ss non trovato: installa il pacchetto iproute2"
if (( CHECK_ONLY == 0 )); then
  [[ $EUID -eq 0 ]] && ok "permessi di root" || fail "Servono i permessi di root: lancia sudo ./install.sh"
fi

# 4) file del progetto
[[ -f $SRC/package.json && -f $SRC/server/serve.mjs && -x $SRC/manage.sh ]] && ok "sorgenti completi in $SRC" || fail "sorgenti incompleti: lancia lo script dalla cartella del repository"

if (( ERRORS > 0 )); then echo; echo "Requisiti non soddisfatti ($ERRORS). Nessuna modifica fatta."; exit 1; fi
if (( CHECK_ONLY )); then echo; echo "Tutti i requisiti sono soddisfatti."; exit 0; fi

echo
echo "Installazione delle dipendenze e build…"
cd "$SRC"
npm ci --no-audit --no-fund

echo
echo "Installazione del servizio…"
REBUILD=1 ./manage.sh install

PORT_NOW=$(./manage.sh port)
echo
for i in 1 2 3 4 5; do
  if curl -fsS "http://127.0.0.1:${PORT_NOW}/healthz" >/dev/null 2>&1; then
    echo "✓ L'applicazione risponde su http://127.0.0.1:${PORT_NOW}"
    echo "  Punta il reverse proxy a questo indirizzo. Gestione: sudo ./manage.sh {status|logs|restart|update|uninstall}"
    exit 0
  fi
  sleep 1
done
echo "✗ Il servizio non risponde: controlla con  sudo ./manage.sh logs" >&2
exit 1
