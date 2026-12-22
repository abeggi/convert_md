import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react'
import { Icon } from './components/Icon'
import { Preview } from './components/Preview'
import { STARTER } from './sampleText'
import { applyOp, type Op } from './lib/editorOps'
import { baseName, MAX_FILE_BYTES, validateFileMeta } from './lib/security'

type Notice = { kind: 'error' | 'info' | 'ok'; text: string } | null
type Theme = 'dark' | 'light'

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

const TOOLS: ({ id: string; label: string; icon?: string; text?: string; op?: Op } | 'sep')[] = [
  { id: 'b', label: 'Grassetto', icon: 'bold', op: { t: 'wrap', mark: '**', placeholder: 'grassetto' } },
  { id: 'i', label: 'Corsivo', icon: 'italic', op: { t: 'wrap', mark: '*', placeholder: 'corsivo' } },
  { id: 's', label: 'Barrato', icon: 'strike', op: { t: 'wrap', mark: '~~', placeholder: 'barrato' } },
  'sep',
  { id: 'h1', label: 'Titolo 1', text: 'H1', op: { t: 'prefix', prefix: '# ', heading: true } },
  { id: 'h2', label: 'Titolo 2', text: 'H2', op: { t: 'prefix', prefix: '## ', heading: true } },
  { id: 'h3', label: 'Titolo 3', text: 'H3', op: { t: 'prefix', prefix: '### ', heading: true } },
  'sep',
  { id: 'ul', label: 'Elenco puntato', icon: 'list', op: { t: 'prefix', prefix: '- ' } },
  { id: 'ol', label: 'Elenco numerato', icon: 'olist', op: { t: 'prefix', prefix: '1. ', ordered: true } },
  { id: 'q', label: 'Citazione', icon: 'quote', op: { t: 'prefix', prefix: '> ' } },
  'sep',
  { id: 'c', label: 'Codice inline', icon: 'code', op: { t: 'wrap', mark: '`', placeholder: 'codice' } },
  { id: 'cb', label: 'Blocco di codice', icon: 'codeblock', op: { t: 'codeblock' } },
  { id: 'l', label: 'Link', icon: 'link', op: { t: 'link' } },
  { id: 'img', label: 'Inserisci immagine', icon: 'image' },
  { id: 'hr', label: 'Linea orizzontale', icon: 'minus', op: { t: 'hr' } },
]

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem('theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* storage non disponibile */
  }
  return 'light'
}

export function App() {
  const [markdown, setMarkdown] = useState(STARTER)
  const [docName, setDocName] = useState('documento')
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [full, setFull] = useState(false)
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const deferred = useDeferredValue(markdown)
  const editorRef = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  const say = useCallback((kind: 'error' | 'info' | 'ok', text: string) => setNotice({ kind, text }), [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('theme', theme)
    } catch {
      /* ignora */
    }
  }, [theme])

  const loadFile = useCallback(
    async (file: File) => {
      // 1) estensione e dimensione, prima di leggere anche un solo byte
      const check = validateFileMeta(file)
      if (!check.ok) return say('error', check.error)
      try {
        const text = (await file.text()).replace(/^\uFEFF/, '')
        // 2) un vero Markdown è testo: i byte NUL indicano un file binario rinominato
        if (text.includes('\u0000')) return say('error', 'Il file non è testo: non sembra un documento Markdown.')
        setMarkdown(text)
        setDocName(baseName(file.name))
        say('ok', `Caricato ${file.name}`)
        editorRef.current?.scrollTo({ top: 0 })
      } catch {
        say('error', 'Impossibile leggere il file. Riprova.')
      }
    },
    [say],
  )

  const download = useCallback(async () => {
    if (busy) return
    const name = baseName(docName)
    const fileName = `${name}.docx`

    // Finestra "Salva con nome" del sistema operativo, già compilata con il nome.
    // Va aperta subito, mentre il clic dell'utente è ancora "fresco".
    type SaveHandle = { createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }
    const picker = (window as unknown as {
      showSaveFilePicker?: (o: unknown) => Promise<SaveHandle>
    }).showSaveFilePicker
    let handle: SaveHandle | null = null
    if (picker) {
      try {
        handle = await picker.call(window, {
          suggestedName: fileName,
          types: [
            {
              description: 'Documento Word',
              accept: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] },
            },
          ],
        })
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return // annullato dall'utente
        handle = null // API non utilizzabile: si ripiega sul download normale
      }
    }

    setBusy(true)
    try {
      const { markdownToDocx } = await import('./lib/toDocx')
      const { blob, notices } = await markdownToDocx(markdown, name)
      if (handle) {
        const w = await handle.createWritable()
        await w.write(blob)
        await w.close()
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = fileName
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      }
      say(
        'ok',
        notices.length
          ? `${fileName} salvato. Immagini esterne non incorporate: ${notices.length}.`
          : `${fileName} salvato.`,
      )
    } catch (e) {
      console.error(e)
      say('error', `Conversione non riuscita: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }, [busy, docName, markdown, say])

  const insertImage = useCallback(
    async (file: File) => {
      if (!IMAGE_TYPES.includes(file.type)) return say('error', 'Immagine non supportata: usa PNG, JPEG, GIF o WebP.')
      if (file.size > MAX_FILE_BYTES) return say('error', 'L’immagine supera il limite di 10 MB.')
      const url = await readAsDataUrl(file)
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[[\]()]/g, ' ')
      const ta = editorRef.current
      const at = ta ? ta.selectionStart : markdown.length
      const snippet = `\n\n![${alt}](${url})\n\n`
      setMarkdown((m) => m.slice(0, at) + snippet + m.slice(ta ? ta.selectionEnd : at))
      say('info', `Immagine "${file.name}" incorporata nel documento.`)
    },
    [markdown.length, say],
  )

  // Trascinamento file ovunque nella finestra
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepth.current++
      setDragging(true)
    }
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragging(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length > 1) say('info', 'Hai trascinato più file: viene aperto solo il primo.')
      if (files[0]) void loadFile(files[0])
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [loadFile, say])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void download()
      }
      if (e.key === 'Escape') setFull(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [download])

  useEffect(() => {
    if (!notice || notice.kind === 'error') return
    const t = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(t)
  }, [notice])

  const lines = markdown ? markdown.split('\n').length : 0

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">M↓</span>
          <span className="brand-name">Markdown in Word</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          aria-label={theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
          title={theme === 'dark' ? 'Tema chiaro' : 'Tema scuro'}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
        </button>
      </header>

      <div className="intro">
        <h1>Da Markdown a Word</h1>
        <p>Trasforma i tuoi file Markdown in documenti Word ben impaginati. Tutto avviene nel tuo browser: nessun file viene inviato online.</p>
      </div>

      <main className="grid">
        <section className="card" aria-labelledby="edit-title">
          <h2 className="card-title" id="edit-title">
            <Icon name="file" /> Carica o scrivi il Markdown
          </h2>

          <button
            type="button"
            className={`dropzone${dragging ? ' active' : ''}`}
            onClick={() => fileInput.current?.click()}
          >
            <Icon name="upload" size={28} />
            <strong>Scegli un file Markdown</strong>
            <span>Trascinalo qui oppure clicca per selezionarlo</span>
            <span className="hint">Accetta .md e .markdown, massimo 10 MB</span>
          </button>

          <div className="meta-row">
            <span>Testo attuale: {markdown.length.toLocaleString('it-IT')} caratteri</span>
            <button type="button" className="link-btn" onClick={() => setMarkdown('')} disabled={!markdown}>
              <Icon name="trash" size={13} /> Svuota
            </button>
          </div>

          <div className="editor-head">
            <h3 className="card-title sub">
              <Icon name="file" /> Modifica il contenuto
            </h3>
            <span className="meta">{lines.toLocaleString('it-IT')} {lines === 1 ? 'riga' : 'righe'}</span>
            <button type="button" className="chip" onClick={() => setMarkdown(STARTER)}>
              Carica esempio
            </button>
          </div>

          <div className="editor-box">
            <div className="toolbar" role="toolbar" aria-label="Formattazione">
              {TOOLS.map((t, i) =>
                t === 'sep' ? (
                  <span key={`s${i}`} className="tsep" aria-hidden="true" />
                ) : (
                  <button
                    key={t.id}
                    type="button"
                    className="tool"
                    title={t.label}
                    aria-label={t.label}
                    onClick={() => {
                      if (t.id === 'img') return imageInput.current?.click()
                      if (t.op && editorRef.current) applyOp(editorRef.current, t.op)
                    }}
                  >
                    {t.icon ? <Icon name={t.icon} size={15} /> : <span className="tool-text">{t.text}</span>}
                  </button>
                ),
              )}
            </div>
            <textarea
              ref={editorRef}
              className="editor"
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              spellCheck={false}
              autoFocus
              placeholder="Incolla qui il tuo Markdown…"
              aria-label="Testo Markdown"
            />
          </div>
        </section>

        <section className={`card preview-card${full ? ' full' : ''}`} aria-labelledby="prev-title">
          <div className="card-head">
            <h2 className="card-title" id="prev-title">
              <Icon name="eye" /> Anteprima dal vivo
            </h2>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setFull((f) => !f)}
              aria-label={full ? 'Esci dallo schermo intero' : 'Anteprima a schermo intero'}
              title={full ? 'Chiudi (Esc)' : 'Schermo intero'}
            >
              <Icon name={full ? 'minimize' : 'maximize'} size={16} />
            </button>
          </div>
          <div className="preview-frame">
            {markdown.trim() ? (
              <Preview markdown={deferred} />
            ) : (
              <p className="empty">L’anteprima del documento comparirà qui.</p>
            )}
          </div>
        </section>
      </main>

      <div className="actions">
        <button type="button" className="download" onClick={download} disabled={busy}>
          <Icon name="download" size={18} />
          {busy ? 'Conversione in corso…' : 'Scarica DOCX'}
        </button>
        <div className="notice-slot" aria-live="polite">
          {notice && (
            <span className={`toast ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
              {notice.text}
              {notice.kind === 'error' && (
                <button type="button" className="toast-close" onClick={() => setNotice(null)} aria-label="Chiudi avviso">
                  ×
                </button>
              )}
            </span>
          )}
        </div>
      </div>

      <p className="privacy">
        <Icon name="shield" size={13} /> Elaborazione solo nel browser: i tuoi documenti non lasciano mai questo dispositivo.
      </p>



      <input
        ref={fileInput}
        type="file"
        accept=".md,.markdown,text/markdown"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void loadFile(f)
          e.target.value = ''
        }}
      />
      <input
        ref={imageInput}
        type="file"
        accept={IMAGE_TYPES.join(',')}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void insertImage(f)
          e.target.value = ''
        }}
      />
    </div>
  )
}
