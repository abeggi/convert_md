import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeStringify from 'rehype-stringify'
import DOMPurify from 'dompurify'
import { isEmbeddedImage, safeLinkUrl } from './security'

// L'HTML grezzo scritto nel Markdown non viene mai interpretato (allowDangerousHtml: false),
// e il risultato passa comunque da DOMPurify.
const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeStringify)

const purifier = DOMPurify

purifier.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    const href = safeLinkUrl(node.getAttribute('href'))
    if (href) {
      node.setAttribute('href', href)
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer nofollow')
    } else {
      node.removeAttribute('href')
      node.removeAttribute('target')
    }
  }
  if (node.tagName === 'IMG') {
    // Solo immagini incorporate: niente richieste di rete verso l'esterno.
    if (!isEmbeddedImage(node.getAttribute('src'))) {
      const alt = node.getAttribute('alt') ?? ''
      const span = node.ownerDocument.createElement('span')
      span.className = 'remote-img'
      span.textContent = alt ? `Immagine non incorporata: ${alt}` : 'Immagine non incorporata'
      node.replaceWith(span)
    }
  }
  if (node.tagName === 'INPUT') {
    // Checkbox delle task list: simboli ☐ ☑ come nel Word (niente controlli interattivi).
    const checked = node.hasAttribute('checked')
    const span = node.ownerDocument.createElement('span')
    span.className = checked ? 'task-box checked' : 'task-box'
    span.textContent = checked ? '\u2611' : '\u2610'
    node.replaceWith(span)
  }
})

export function renderPreviewHtml(markdown: string): string {
  const html = String(processor.processSync(markdown))
  return purifier.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'svg', 'math'],
    FORBID_ATTR: ['style', 'srcset', 'formaction'],
    ALLOW_DATA_ATTR: false,
  })
}
