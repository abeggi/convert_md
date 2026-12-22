# Markdown in Word

Convertitore da **Markdown a DOCX** che lavora interamente nel browser: nessun server di elaborazione, nessun upload, nessun dato che lascia il dispositivo. Il file Word è pensato per essere già pronto da inviare (Arial, A4, stili nativi di Word), non un semplice export.

## Funzioni

- Trascina un file `.md` / `.markdown` (max 10 MB) oppure incolla il testo nell'editor.
- Editor con barra di formattazione (grassetto, corsivo, titoli, elenchi, citazioni, codice, link, immagini, linea orizzontale) e anteprima dal vivo in formato A4.
- "Scarica DOCX" apre la finestra "Salva con nome" del sistema operativo (browser Chromium su HTTPS), già compilata con il nome del file originale. Negli altri browser il file viene scaricato con lo stesso nome.
- Tema chiaro/scuro, interfaccia in italiano.

Elementi Markdown supportati: titoli H1–H6, grassetto, corsivo, barrato, link, elenchi puntati e numerati (anche annidati, anche task list), citazioni, code block, codice inline, tabelle GFM con allineamenti, immagini, linea orizzontale, note a piè di pagina.

## Stack

- [Vite](https://vite.dev) + React + TypeScript
- [unified](https://unifiedjs.com) / `remark-parse` / `remark-gfm` per il parsing, `remark-rehype` per l'anteprima
- [docx](https://docx.js.org) per generare il Word nel browser
- [DOMPurify](https://github.com/cure53/DOMPurify) per sanificare l'anteprima
- Font Manrope e Inter inclusi nell'app (nessun caricamento da CDN)

## Sviluppo

Requisiti: Node.js 20+ (provato con 24).

```bash
npm install
npm run dev        # server di sviluppo
npm run build      # controllo tipi + build in dist/
npm run preview    # serve dist/ in locale
```

Il server di sviluppo non applica la Content-Security-Policy (Vite usa script inline per l'HMR): per provare l'app con la CSP reale usa `npm run build && npm run preview`.

## Struttura

```
src/
  App.tsx               interfaccia, drag & drop, salvataggio
  components/Preview.tsx anteprima A4 (HTML sempre sanificato)
  lib/
    toDocx.ts           da Markdown (mdast) a DOCX: specifica del documento
    preview.ts          Markdown → HTML sanificato con DOMPurify
    security.ts         validazione file, filtro degli URL
    imageSize.ts        dimensioni immagini dagli header (PNG/JPEG/GIF)
    editorOps.ts        azioni della barra di formattazione
server/serve.mjs        server statico senza dipendenze (per il servizio)
install.sh              controllo requisiti + installazione completa
manage.sh               installazione e gestione del servizio systemd
scripts/                generazione e verifica del DOCX di prova
samples/completo.md     documento di prova con tutti gli elementi
```

## Il documento Word

| Elemento | Specifica |
|---|---|
| Pagina | A4, margini 2,5 cm |
| Font | Arial ovunque (unica eccezione: i simboli ☐ ☑ delle task list) |
| Testo | 11 pt, `#1A1A1A`, interlinea 1,15, 6 pt dopo il paragrafo, allineato a sinistra |
| H1 | 22 pt grassetto `#111111`, 18 pt prima / 8 pt dopo, linea grigia sotto |
| H2 | 16 pt grassetto `#1F3864`, 16 pt prima / 6 pt dopo |
| H3 | 13 pt grassetto `#2E5496`, 12 pt prima / 4 pt dopo |
| H4–H6 | 11 pt grassetto `#404040` |
| Titoli | stili nativi Heading 1–6 (indice automatico e pannello di navigazione) |
| Liste | rientro 720 + 360 twip per livello, sporgente 360, spazio ridotto tra gli elementi |
| Citazioni | rientro, bordo sinistro `#2E5496`, corsivo `#404040` |
| Codice inline | 10 pt, sfondo `#F2F2F2` |
| Code block | 9,5 pt, sfondo `#F2F2F2`, bordo grigio sottile, righe e indentazione mantenute |
| Tabelle | larghezza piena; intestazione `#1F3864` con testo bianco in grassetto; righe alternate bianco / `#D9E2F3`; 10 pt; allineamenti del Markdown rispettati |
| Link | `#0563C1`, sottolineati, cliccabili |
| Immagini | centrate, mai oltre la larghezza utile, proporzioni mantenute |
| Linea orizzontale | linea grigia sottile a tutta larghezza |
| Piè di pagina | numero di pagina centrato, 9 pt grigio |

### Verifica automatica

```bash
pip install lxml        # una tantum
npm test                # genera samples/completo.docx e controlla ogni voce della tabella sopra
```

Il controllo (`scripts/verify-docx.py`) legge gli XML del DOCX e fallisce se una specifica non è rispettata. Per un controllo visivo apri il file in Word o convertilo con LibreOffice (`soffice --headless --convert-to pdf`).

## Sicurezza e privacy

- Tutta l'elaborazione avviene nel browser; l'app non fa richieste di rete (`connect-src 'none'`).
- L'anteprima è sempre sanificata con DOMPurify. L'HTML grezzo scritto nel Markdown non viene interpretato.
- I link `javascript:`, `data:`, `vbscript:`, `file:` e gli altri schemi non ammessi perdono il collegamento, anche se offuscati con tab o caratteri invisibili. Sono ammessi `http`, `https`, `mailto`, `tel`, ancore e percorsi relativi.
- Del file vengono validati estensione e dimensione (10 MB) prima della lettura; i file binari rinominati vengono rifiutati.
- Content-Security-Policy restrittiva: inserita come meta tag nella build (`vite.config.ts`) e inviata anche come header dal server statico.
- **Immagini remote:** non vengono scaricate (sarebbe una richiesta di rete). Compaiono come testo segnaposto; per includere un'immagine usa il pulsante "Inserisci immagine" (PNG, JPEG, GIF, WebP incorporati nel documento).

## Installazione passo-passo (server Linux)

### 1. Requisiti

| Requisito | Versione | Note |
|---|---|---|
| Linux con systemd | qualsiasi distribuzione recente | provato su Ubuntu 24.04 |
| Node.js | 20 o successiva | installato a livello di sistema (non con nvm in `/home` o `/root`: il servizio non potrebbe usarlo) |
| npm | quello incluso con Node | |
| git, curl, iproute2 (`ss`) | | normalmente già presenti |
| Accesso root (`sudo`) | | per creare il servizio |

Python 3 con `lxml` serve solo per `npm test` (verifica del DOCX), non per far funzionare l'app.

Installazione dei requisiti su Debian/Ubuntu:

```bash
sudo apt-get update
sudo apt-get install -y git curl iproute2
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v    # deve essere v20 o superiore
```

Su Fedora/RHEL/Rocky: `curl -fsSL https://rpm.nodesource.com/setup_22.x | sudo bash - && sudo dnf install -y nodejs git`.

### 2. Clonare e installare (un solo comando)

```bash
git clone https://github.com/abeggi/convert_md.git
cd convert_md
sudo ./install.sh
```

`install.sh` controlla i requisiti (se manca qualcosa si ferma prima di toccare il sistema), installa le dipendenze (`npm ci`), compila l'app, crea il servizio systemd `md-to-docx`, lo avvia e verifica che risponda. Alla fine stampa l'indirizzo su cui ascolta.

- Per controllare soltanto i requisiti: `./install.sh --check`
- Per partire da una porta diversa da 8787: `sudo PORT=9000 ./install.sh` (se è occupata viene scelta la prima libera successiva)
- Per ascoltare solo in locale: `sudo HOST=127.0.0.1 ./install.sh`
- Lo script si può rilanciare senza problemi: ricompila, aggiorna i file e mantiene la porta già scelta.

### 3. Verificare

```bash
sudo ./manage.sh status                         # stato e porta
curl http://127.0.0.1:$(./manage.sh port)/healthz   # deve rispondere: ok
```

### 4. Reverse proxy

Inoltra tutto a `http://127.0.0.1:<porta>` (la porta la mostra `./manage.sh port`). Esempio nginx con HTTPS:

```nginx
server {
    listen 443 ssl;
    server_name convertitore.example.com;
    # ssl_certificate / ssl_certificate_key ...

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Servire l'app in HTTPS è consigliato: abilita la finestra "Salva con nome" del sistema operativo.

### 5. Aggiornare, fermare, rimuovere

```bash
git pull
sudo ./manage.sh update       # ricompila e riavvia
sudo ./manage.sh restart      # oppure start / stop
sudo ./manage.sh uninstall    # rimuove servizio, utente e file in /opt (i sorgenti restano)
```

### Senza servizio (prova rapida)

```bash
npm ci && npm run build
PORT=8787 node server/serve.mjs
```

## Gestione del servizio (Linux, systemd)

`install.sh` chiama `manage.sh`, che pubblica la build in `/opt/md-to-docx` e la serve con `server/serve.mjs`, pensato per stare dietro un reverse proxy.

```bash
sudo ./manage.sh install     # build (se manca), utente di sistema, servizio, avvio
sudo ./manage.sh update      # ricostruisce dai sorgenti e riavvia
sudo ./manage.sh restart     # start | stop | restart
sudo ./manage.sh status
sudo ./manage.sh logs
sudo ./manage.sh port        # mostra la porta configurata
sudo ./manage.sh uninstall
```

- La porta è scelta all'installazione: la prima libera a partire da 8787 (o `PORT=xxxx sudo ./manage.sh install`). Resta salvata in `/etc/md-to-docx.env`, insieme a `HOST` (default `0.0.0.0`).
- Endpoint di controllo: `GET /healthz` risponde `ok`.
- Il servizio gira con un utente dedicato senza privilegi e con le protezioni di systemd attive.
- Il server accetta solo `GET`/`HEAD` e invia gli header di sicurezza (CSP, `nosniff`, `no-referrer`, `X-Frame-Options`).
- Dopo ogni modifica al codice usa `update`: il servizio serve la copia in `/opt`, non la cartella `dist/`.

### Reverse proxy

Basta inoltrare tutto a `http://127.0.0.1:<porta>`. Servire l'app in HTTPS abilita la finestra "Salva con nome" nativa. Non servono websocket né configurazioni speciali. Se il proxy mette in cache le risposte, `index.html` non va cachato (il server lo invia già con `no-cache`; gli asset in `assets/` sono immutabili).

Se la porta è esposta oltre il proxy, limita l'accesso con un firewall: `HOST` si può restringere a `127.0.0.1` nel file `/etc/md-to-docx.env`.

## Limiti noti

- Tabelle con moltissime colonne risultano molto strette in A4.
- Le checkbox delle task list (☐ ☑) usano il font Segoe UI Symbol: è l'unica eccezione ad Arial, perché Arial non ha quei simboli. Su Mac e Linux il programma ripiega su un font simile.
- Dopo una tabella a fine documento Word richiede un paragrafo: ne viene inserito uno alto 1 pt.
- Il DOCX è stato verificato con LibreOffice e con il controllo automatico sugli XML; l'impaginazione in Word può differire leggermente.
