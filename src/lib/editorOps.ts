// Operazioni della barra strumenti sul <textarea>. Usano execCommand('insertText')
// così il annulla/ripristina (Ctrl+Z) del browser continua a funzionare.

export type Op =
  | { t: 'wrap'; mark: string; placeholder: string }
  | { t: 'prefix'; prefix: string; ordered?: boolean; heading?: boolean }
  | { t: 'codeblock' }
  | { t: 'link' }
  | { t: 'hr' }

function replace(ta: HTMLTextAreaElement, start: number, end: number, text: string, selStart: number, selEnd: number) {
  ta.focus()
  ta.setSelectionRange(start, end)
  if (!document.execCommand('insertText', false, text)) {
    ta.setRangeText(text, start, end, 'end')
    ta.dispatchEvent(new Event('input', { bubbles: true }))
  }
  ta.setSelectionRange(selStart, selEnd)
}

export function applyOp(ta: HTMLTextAreaElement, op: Op) {
  const { value } = ta
  const s = ta.selectionStart
  const e = ta.selectionEnd
  const sel = value.slice(s, e)

  if (op.t === 'wrap') {
    const m = op.mark
    if (value.slice(s - m.length, s) === m && value.slice(e, e + m.length) === m) {
      // già formattato: rimuove i marcatori
      replace(ta, s - m.length, e + m.length, sel, s - m.length, e - m.length)
    } else {
      const inner = sel || op.placeholder
      replace(ta, s, e, m + inner + m, s + m.length, s + m.length + inner.length)
    }
    return
  }

  if (op.t === 'link') {
    const label = sel || 'testo del link'
    const text = `[${label}](https://)`
    const urlStart = s + label.length + 3
    replace(ta, s, e, text, urlStart, urlStart + 8)
    return
  }

  if (op.t === 'hr') {
    const text = '\n\n---\n\n'
    replace(ta, s, e, text, s + text.length, s + text.length)
    return
  }

  if (op.t === 'codeblock') {
    const inner = sel || 'codice'
    const lead = s > 0 && value[s - 1] !== '\n' ? '\n' : ''
    const text = `${lead}\`\`\`\n${inner}\n\`\`\`\n`
    const from = s + lead.length + 4
    replace(ta, s, e, text, from, from + inner.length)
    return
  }

  // prefisso di riga (titoli, liste, citazioni) su tutte le righe selezionate
  const lineStart = value.lastIndexOf('\n', s - 1) + 1
  let lineEnd = value.indexOf('\n', e)
  if (lineEnd === -1) lineEnd = value.length
  const lines = value.slice(lineStart, lineEnd).split('\n')
  const has = (l: string) => (op.ordered ? /^\d+\.\s/.test(l) : l.startsWith(op.prefix))
  const allHave = lines.every(has)
  const out = lines.map((l, i) => {
    if (op.heading) {
      const bare = l.replace(/^#{1,6}\s+/, '')
      return allHave ? bare : op.prefix + bare
    }
    if (allHave) return op.ordered ? l.replace(/^\d+\.\s/, '') : l.slice(op.prefix.length)
    const bare = op.ordered ? l.replace(/^\d+\.\s/, '') : l
    return (op.ordered ? `${i + 1}. ` : op.prefix) + bare
  })
  const text = out.join('\n')
  replace(ta, lineStart, lineEnd, text, lineStart, lineStart + text.length)
}
