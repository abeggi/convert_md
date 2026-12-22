import { useEffect, useMemo, useRef } from 'react'
import { renderPreviewHtml } from '../lib/preview'

const SHEET_PX = 794 // A4 a 96 dpi

export function Preview({ markdown }: { markdown: string }) {
  const html = useMemo(() => renderPreviewHtml(markdown), [markdown])
  const paneRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLElement>(null)

  // Adatta il foglio A4 alla larghezza del pannello (via CSSOM, compatibile con la CSP).
  useEffect(() => {
    const pane = paneRef.current
    const sheet = sheetRef.current
    if (!pane || !sheet) return
    const fit = () => {
      const scale = Math.min(1, (pane.clientWidth - 40) / SHEET_PX)
      sheet.style.setProperty('zoom', String(Math.max(0.3, scale)))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(pane)
    return () => ro.disconnect()
  }, [])

  return (
    <div className="desk" ref={paneRef}>
      <article
        className="sheet"
        ref={sheetRef}
        aria-label="Anteprima del documento"
        // `html` è sempre l'output di DOMPurify.sanitize (vedi lib/preview.ts)
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  )
}
