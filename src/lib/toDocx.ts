import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  ImageRun,
  LevelFormat,
  LineRuleType,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Tab,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type ILevelsOptions,
  type IParagraphOptions,
  type IRunOptions,
} from 'docx'
import type {
  Blockquote,
  Code,
  FootnoteDefinition,
  Heading,
  List,
  ListItem,
  Nodes,
  Paragraph as MdParagraph,
  PhrasingContent,
  Root,
  RootContent,
  Table as MdTable,
} from 'mdast'
import { parseMarkdown } from './parse'
import { decodeDataUri, readImageInfo } from './imageSize'
import { isEmbeddedImage, safeLinkUrl } from './security'

/* ───────────── Specifica del documento ───────────── */

const FONT = 'Arial'
const SYMBOL_FONT = 'Segoe UI Symbol' // solo per le checkbox delle task list
const PT = (pt: number) => Math.round(pt * 2) // half-points
const TW = (pt: number) => Math.round(pt * 20) // twips

const C = {
  text: '1A1A1A',
  h1: '111111',
  h2: '1F3864',
  h3: '2E5496',
  h4: '404040',
  quoteBar: '2E5496',
  quoteText: '404040',
  code: 'F2F2F2',
  border: 'BFBFBF',
  rule: 'BFBFBF',
  link: '0563C1',
  tableHead: '1F3864',
  tableBand: 'D9E2F3',
  footer: '7F7F7F',
}

const PAGE_W = 11906 // A4, twips
const PAGE_H = 16838
const MARGIN = 1417 // 2,5 cm
const CONTENT_W = PAGE_W - 2 * MARGIN // 9072 twips = 16 cm
const MAX_IMG_W_PX = Math.floor((CONTENT_W / 1440) * 96) // 604 px

const LINE_115 = 276 // interlinea 1,15

const hairline = (color = C.border, size = 4) => ({ style: BorderStyle.SINGLE, size, color, space: 0 })

/* ───────────── Contesto di conversione ───────────── */

interface Ctx {
  /** livello di annidamento di liste/citazioni (determina il rientro) */
  listDepth: number
  quoteDepth: number
  inTable?: 'head' | 'body'
  /** run di base ereditati dagli inline (grassetto/corsivo ecc.) */
  run: IRunOptions
}

interface State {
  orderedRefs: { reference: string; levels: ILevelsOptions[] }[]
  footnotes: Map<string, number>
  notices: string[]
}

type Block = Paragraph | Table

const BASE_CTX: Ctx = { listDepth: 0, quoteDepth: 0, run: {} }

/* ───────────── Inline ───────────── */

function inline(nodes: PhrasingContent[], ctx: Ctx, st: State): (TextRun | ImageRun | ExternalHyperlink)[] {
  const out: (TextRun | ImageRun | ExternalHyperlink)[] = []
  for (const n of nodes) out.push(...inlineNode(n, ctx, st))
  return out
}

function withRun(ctx: Ctx, extra: IRunOptions): Ctx {
  return { ...ctx, run: { ...ctx.run, ...extra } }
}

function inlineNode(n: PhrasingContent, ctx: Ctx, st: State): (TextRun | ImageRun | ExternalHyperlink)[] {
  switch (n.type) {
    case 'text':
      return [new TextRun({ ...ctx.run, text: n.value.replace(/\s*\n\s*/g, ' ') })]
    case 'strong':
      return inline(n.children, withRun(ctx, { bold: true }), st)
    case 'emphasis':
      return inline(n.children, withRun(ctx, { italics: true }), st)
    case 'delete':
      return inline(n.children, withRun(ctx, { strike: true }), st)
    case 'inlineCode':
      return [
        new TextRun({
          ...ctx.run,
          text: n.value,
          font: FONT,
          size: PT(10),
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: C.code },
        }),
      ]
    case 'break':
      return [new TextRun({ ...ctx.run, break: 1 })]
    case 'link': {
      const url = safeLinkUrl(n.url)
      if (!url) return inline(n.children, ctx, st) // link pericoloso: resta solo il testo
      const linkRun: IRunOptions =
        ctx.inTable === 'head'
          ? { color: 'FFFFFF', underline: {} }
          : { color: C.link, underline: {} }
      return [
        new ExternalHyperlink({
          link: url,
          children: inline(n.children, withRun(ctx, linkRun), st) as TextRun[],
        }),
      ]
    }
    case 'image':
      return [imageRun(n.url, n.alt ?? '', ctx, st)]
    case 'footnoteReference': {
      if (!st.footnotes.has(n.identifier)) st.footnotes.set(n.identifier, st.footnotes.size + 1)
      return [new TextRun({ ...ctx.run, text: `[${st.footnotes.get(n.identifier)}]`, superScript: true })]
    }
    case 'html': {
      if (/^<br\s*\/?>$/i.test(n.value.trim())) return [new TextRun({ ...ctx.run, break: 1 })]
      return [] // l'HTML grezzo non viene riportato nel Word
    }
    default:
      return []
  }
}

function imageRun(src: string, alt: string, ctx: Ctx, st: State): TextRun | ImageRun {
  const placeholder = () => {
    const label = alt ? `Immagine non incorporata: ${alt}` : 'Immagine non incorporata'
    st.notices.push(label)
    return new TextRun({ ...ctx.run, text: `[${label}]`, italics: true, color: '7F7F7F' })
  }
  if (!isEmbeddedImage(src)) return placeholder()
  const decoded = decodeDataUri(src)
  const info = decoded && readImageInfo(decoded.bytes)
  if (!decoded || !info || !info.width || !info.height) return placeholder()

  // Mai oltre la larghezza utile della pagina, proporzioni invariate.
  const scale = Math.min(1, MAX_IMG_W_PX / info.width)
  const width = Math.max(1, Math.round(info.width * scale))
  const height = Math.max(1, Math.round(info.height * scale))
  return new ImageRun({
    type: info.type,
    data: decoded.bytes,
    transformation: { width, height },
    altText: { name: alt || 'immagine', description: alt || 'immagine', title: alt || 'immagine' },
  })
}

/** Un paragrafo che contiene solo un'immagine va centrato. */
function isImageOnly(p: MdParagraph): boolean {
  const meaningful = p.children.filter((c) => !(c.type === 'text' && !c.value.trim()))
  return meaningful.length > 0 && meaningful.every((c) => c.type === 'image')
}

/* ───────────── Blocchi ───────────── */

const quoteIndent = (depth: number) => 360 + (depth - 1) * 360

function applyQuote(opts: IParagraphOptions, ctx: Ctx): IParagraphOptions {
  if (ctx.quoteDepth === 0) return opts
  return {
    ...opts,
    style: 'Quote',
    indent: { ...(opts.indent ?? {}), left: quoteIndent(ctx.quoteDepth) + Number(opts.indent?.left ?? 0) },
  }
}

function paragraphBlock(p: MdParagraph, ctx: Ctx, st: State, extra: IParagraphOptions = {}): Paragraph {
  const children = inline(p.children, ctx, st)
  let opts: IParagraphOptions = { ...extra, children }
  if (isImageOnly(p)) opts = { ...opts, alignment: AlignmentType.CENTER }
  return new Paragraph(applyQuote(opts, ctx))
}

function headingBlock(h: Heading, ctx: Ctx, st: State): Paragraph {
  const map = ['Heading1', 'Heading2', 'Heading3', 'Heading4', 'Heading5', 'Heading6']
  return new Paragraph({
    style: map[h.depth - 1],
    children: inline(h.children, ctx, st),
  })
}

function codeBlock(c: Code, ctx: Ctx): Paragraph[] {
  const lines = c.value.replace(/\t/g, '    ').split('\n')
  const box = { style: BorderStyle.SINGLE, size: 4, color: C.border, space: 5 }
  const leftIndent = ctx.quoteDepth ? quoteIndent(ctx.quoteDepth) : 0
  const listIndent = ctx.listDepth ? 720 + (ctx.listDepth - 1) * 360 : 0
  const base = leftIndent + listIndent
  return lines.map(
    (line, i) =>
      new Paragraph({
        style: 'CodeBlock',
        border: { top: box, bottom: box, left: box, right: box },
        indent: { left: base + 120, right: 120 },
        spacing: { before: 0, after: i === lines.length - 1 ? 120 : 0, line: 240, lineRule: LineRuleType.AUTO },
        keepLines: true,
        keepNext: i < Math.min(lines.length - 1, 3) ? true : undefined,
        run: { font: FONT, size: PT(9.5) },
        children: [new TextRun({ text: line, font: FONT, size: PT(9.5) })],
      }),
  )
}

function blockquote(q: Blockquote, ctx: Ctx, st: State): Block[] {
  return blocks(q.children, { ...ctx, quoteDepth: ctx.quoteDepth + 1 }, st)
}

/* ───────────── Liste ───────────── */

const BULLETS = ['\u2022', '\u25E6', '\u25AA']
const ORDERED_FORMATS = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN]
const LEVELS = 9

const levelIndent = (lvl: number) => ({ left: 720 + lvl * 360, hanging: 360 })

function bulletLevels(): ILevelsOptions[] {
  return Array.from({ length: LEVELS }, (_, level) => ({
    level,
    format: LevelFormat.BULLET,
    text: BULLETS[level % BULLETS.length],
    alignment: AlignmentType.LEFT,
    style: {
      paragraph: { indent: levelIndent(level) },
      run: { font: FONT, color: C.text },
    },
  }))
}

function orderedLevels(startLevel: number, start: number): ILevelsOptions[] {
  return Array.from({ length: LEVELS }, (_, level) => ({
    level,
    format: ORDERED_FORMATS[level % ORDERED_FORMATS.length],
    text: `%${level + 1}.`,
    start: level === startLevel ? start : 1,
    alignment: AlignmentType.LEFT,
    style: {
      paragraph: { indent: levelIndent(level) },
      run: { font: FONT, color: C.text },
    },
  }))
}

function listBlock(list: List, ctx: Ctx, st: State): Block[] {
  const level = Math.min(ctx.listDepth, LEVELS - 1)
  let reference = 'bullets'
  if (list.ordered) {
    reference = `ordered-${st.orderedRefs.length + 1}`
    st.orderedRefs.push({ reference, levels: orderedLevels(level, list.start ?? 1) })
  }
  const out: Block[] = []
  list.children.forEach((item, idx) => {
    const last = idx === list.children.length - 1
    out.push(...listItem(item, reference, level, last && ctx.listDepth === 0, ctx, st))
  })
  return out
}

/** Checkbox delle task list: è l'unico testo del documento che non usa Arial (Arial non ha ☐ ☑). */
function checkbox(checked: boolean, ctx: Ctx): TextRun[] {
  return [
    new TextRun({
      ...ctx.run,
      text: checked ? '\u2611' : '\u2610',
      font: SYMBOL_FONT,
      size: PT(12),
      bold: false,
      italics: false,
      color: checked ? C.h3 : C.h4,
    }),
    new TextRun({ ...ctx.run, children: [new Tab()] }),
  ]
}

function listItem(
  item: ListItem,
  reference: string,
  level: number,
  endsList: boolean,
  ctx: Ctx,
  st: State,
): Block[] {
  const out: Block[] = []
  const inner: Ctx = { ...ctx, listDepth: ctx.listDepth + 1 }
  const task = item.checked === true || item.checked === false ? item.checked : null
  let first = true
  item.children.forEach((child, i) => {
    const isLastChild = i === item.children.length - 1
    if (child.type === 'paragraph' || child.type === 'heading') {
      const kids = child.type === 'paragraph' ? child.children : child.children
      const runs = inline(kids, ctx, st)
      if (first) {
        if (task !== null) runs.unshift(...checkbox(task, ctx))
        // le task list non hanno il punto elenco: la checkbox ne fa le veci
        const marker =
          task !== null
            ? { indent: levelIndent(level) }
            : { numbering: { reference, level } }
        out.push(
          new Paragraph(
            applyQuote(
              {
                style: 'ListParagraph',
                ...marker,
                spacing: { after: endsList && isLastChild ? 120 : 40 },
                children: runs,
              },
              ctx,
            ),
          ),
        )
        first = false
      } else {
        out.push(
          new Paragraph(
            applyQuote(
              {
                style: 'ListParagraph',
                indent: { left: levelIndent(level).left },
                spacing: { after: endsList && isLastChild ? 120 : 40 },
                children: runs,
              },
              ctx,
            ),
          ),
        )
      }
    } else if (child.type === 'list') {
      out.push(...listBlock(child, inner, st))
      first = false
    } else {
      out.push(...blocks([child], inner, st))
      first = false
    }
  })
  if (first) {
    // elemento vuoto: mantiene comunque il punto elenco
    out.push(new Paragraph({ style: 'ListParagraph', numbering: { reference, level }, children: [] }))
  }
  return out
}

/* ───────────── Tabelle ───────────── */

function columnWidths(table: MdTable): number[] {
  const cols = Math.max(...table.children.map((r) => r.children.length))
  const text = (n: Nodes): string =>
    'value' in n && typeof n.value === 'string'
      ? n.value
      : 'children' in n
        ? (n.children as Nodes[]).map(text).join('')
        : ''
  const weights = Array.from({ length: cols }, (_, c) => {
    let max = 4
    for (const r of table.children) {
      const cell = r.children[c]
      if (cell) max = Math.max(max, Math.min(text(cell).length, 40))
    }
    return Math.sqrt(max) // attenua le differenze tra colonne
  })
  const total = weights.reduce((x, y) => x + y, 0)
  // Larghezza minima per colonna; l'eventuale eccesso si toglie alle colonne più larghe,
  // così la somma è sempre esattamente la larghezza utile e nessuna colonna scende sotto il minimo.
  const min = Math.min(900, Math.floor(CONTENT_W / cols))
  const widths = weights.map((w) => Math.max(min, Math.floor((w / total) * CONTENT_W)))
  let excess = widths.reduce((x, y) => x + y, 0) - CONTENT_W
  if (excess > 0) {
    const surplus = widths.map((w) => w - min)
    const room = surplus.reduce((x, y) => x + y, 0)
    for (let i = 0; i < cols; i++) widths[i] -= Math.floor((surplus[i] / room) * excess)
    excess = widths.reduce((x, y) => x + y, 0) - CONTENT_W
  }
  // residuo di arrotondamento (positivo o negativo) sulla colonna più larga
  const widest = widths.indexOf(Math.max(...widths))
  widths[widest] -= excess
  return widths
}

function tableBlock(t: MdTable, ctx: Ctx, st: State): Table {
  const widths = columnWidths(t)
  const grid = hairline()
  const borders = {
    top: grid,
    bottom: grid,
    left: grid,
    right: grid,
    insideHorizontal: grid,
    insideVertical: grid,
  }
  const alignOf = (i: number) => {
    const a = t.align?.[i]
    return a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT
  }

  const rows = t.children.map((row, rIdx) => {
    const head = rIdx === 0
    const fill = head ? C.tableHead : rIdx % 2 === 0 ? C.tableBand : 'FFFFFF'
    const cells = widths.map((w, cIdx) => {
      const cell = row.children[cIdx]
      const cellCtx: Ctx = {
        ...ctx,
        inTable: head ? 'head' : 'body',
        run: head ? { bold: true, color: 'FFFFFF' } : {},
      }
      const runs = cell ? inline(cell.children, cellCtx, st) : []
      return new TableCell({
        width: { size: w, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill },
        margins: { top: 80, bottom: 80, left: 120, right: 120 },
        borders: { top: grid, bottom: grid, left: grid, right: grid },
        children: [
          new Paragraph({
            style: head ? 'TableHeader' : 'TableText',
            alignment: alignOf(cIdx),
            children: runs,
          }),
        ],
      })
    })
    return new TableRow({ tableHeader: head, cantSplit: true, children: cells })
  })

  return new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders,
    rows,
  })
}

/* ───────────── Dispatcher ───────────── */

function blocks(nodes: RootContent[], ctx: Ctx, st: State): Block[] {
  const out: Block[] = []
  for (const n of nodes) {
    const prevIsTable = out.length > 0 && out[out.length - 1] instanceof Table
    const produced = block(n, ctx, st)
    // Word incolla il paragrafo alla tabella che lo precede: serve un po' d'aria sopra.
    if (prevIsTable && produced[0] instanceof Paragraph && n.type !== 'heading') {
      produced[0] = retarget(produced[0], n, ctx, st)
    }
    out.push(...produced)
  }
  return out
}

function retarget(_p: Paragraph, n: RootContent, ctx: Ctx, st: State): Paragraph {
  // Ricrea il primo blocco con spazio sopra; solo i tipi di paragrafo semplice lo richiedono.
  if (n.type === 'paragraph') return paragraphBlock(n, ctx, st, { spacing: { before: 200, after: 120 } })
  if (n.type === 'thematicBreak') return hr(160)
  return _p
}

function hr(before = 120): Paragraph {
  return new Paragraph({
    spacing: { before, after: 160, line: 120, lineRule: LineRuleType.EXACT },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.rule, space: 1 } },
    children: [],
  })
}

function block(n: RootContent, ctx: Ctx, st: State): Block[] {
  switch (n.type) {
    case 'heading':
      return [headingBlock(n, ctx, st)]
    case 'paragraph':
      return [paragraphBlock(n, ctx, st)]
    case 'blockquote':
      return blockquote(n, ctx, st)
    case 'list':
      return listBlock(n, ctx, st)
    case 'code':
      return codeBlock(n, ctx)
    case 'table':
      return [tableBlock(n, ctx, st)]
    case 'thematicBreak':
      return [hr()]
    case 'footnoteDefinition':
      return [] // gestite a fine documento
    default:
      return []
  }
}

function footnoteBlocks(root: Root, st: State): Block[] {
  if (st.footnotes.size === 0) return []
  const defs = new Map<string, FootnoteDefinition>()
  for (const n of root.children) if (n.type === 'footnoteDefinition') defs.set(n.identifier, n)
  const out: Block[] = [hr(240)]
  for (const [id, num] of st.footnotes) {
    const def = defs.get(id)
    const text = def ? def.children.flatMap((c) => (c.type === 'paragraph' ? c.children : [])) : []
    out.push(
      new Paragraph({
        spacing: { after: 60 },
        children: [
          new TextRun({ text: `[${num}] `, bold: true, size: PT(9.5) }),
          ...(inline(text, withRun(BASE_CTX, { size: PT(9.5) }), st) as TextRun[]),
        ],
      }),
    )
  }
  return out
}

/* ───────────── Documento ───────────── */

export interface ConvertResult {
  blob: Blob
  notices: string[]
}

export function buildDocument(markdown: string, title = 'Documento'): { doc: Document; notices: string[] } {
  const root = parseMarkdown(markdown)
  const st: State = { orderedRefs: [], footnotes: new Map(), notices: [] }
  const body = [...blocks(root.children, BASE_CTX, st), ...footnoteBlocks(root, st)]

  // Word richiede un paragrafo dopo una tabella finale; lo rendiamo invisibile (1 pt).
  if (body[body.length - 1] instanceof Table) {
    body.push(
      new Paragraph({
        spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT },
        run: { size: 2 },
        children: [],
      }),
    )
  }
  if (body.length === 0) body.push(new Paragraph({ children: [] }))

  const headingStyle = (
    id: string,
    name: string,
    size: number,
    color: string,
    before: number,
    after: number,
    outline: number,
    extra: Partial<IParagraphOptions> = {},
  ) => ({
    id,
    name,
    basedOn: 'Normal',
    next: 'Normal',
    quickFormat: true,
    run: { font: FONT, size: PT(size), bold: true, color },
    paragraph: {
      keepNext: true,
      keepLines: true,
      outlineLevel: outline,
      spacing: { before: TW(before), after: TW(after), line: LINE_115, lineRule: LineRuleType.AUTO },
      ...extra,
    },
  })

  const doc = new Document({
    creator: 'Markdown in DOCX',
    title,
    description: 'Generato localmente nel browser',
    numbering: {
      config: [
        { reference: 'bullets', levels: bulletLevels() },
        ...st.orderedRefs.map((r) => ({ reference: r.reference, levels: r.levels })),
      ],
    },
    styles: {
      default: {
        document: {
          run: { font: FONT, size: PT(11), color: C.text },
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { after: TW(6), line: LINE_115, lineRule: LineRuleType.AUTO },
          },
        },
      },
      paragraphStyles: [
        {
          id: 'Normal',
          name: 'Normal',
          quickFormat: true,
          run: { font: FONT, size: PT(11), color: C.text },
          paragraph: { alignment: AlignmentType.LEFT, spacing: { after: TW(6), line: LINE_115, lineRule: LineRuleType.AUTO } },
        },
        headingStyle('Heading1', 'heading 1', 22, C.h1, 18, 8, 0, {
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.rule, space: 4 } },
        }),
        headingStyle('Heading2', 'heading 2', 16, C.h2, 16, 6, 1),
        headingStyle('Heading3', 'heading 3', 13, C.h3, 12, 4, 2),
        headingStyle('Heading4', 'heading 4', 11, C.h4, 12, 4, 3),
        headingStyle('Heading5', 'heading 5', 11, C.h4, 12, 4, 4),
        headingStyle('Heading6', 'heading 6', 11, C.h4, 12, 4, 5),
        {
          id: 'ListParagraph',
          name: 'List Paragraph',
          basedOn: 'Normal',
          quickFormat: true,
          paragraph: { spacing: { before: 0, after: 40, line: LINE_115, lineRule: LineRuleType.AUTO } },
        },
        {
          id: 'Quote',
          name: 'Quote',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { italics: true, color: C.quoteText },
          paragraph: {
            spacing: { before: 0, after: TW(6), line: LINE_115, lineRule: LineRuleType.AUTO },
            indent: { left: 360 },
            border: { left: { style: BorderStyle.SINGLE, size: 18, color: C.quoteBar, space: 10 } },
          },
        },
        {
          id: 'CodeBlock',
          name: 'Code Block',
          basedOn: 'Normal',
          quickFormat: true,
          run: { font: FONT, size: PT(9.5), color: C.text },
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { before: 0, after: 0, line: 240, lineRule: LineRuleType.AUTO },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: C.code },
          },
        },
        {
          id: 'TableText',
          name: 'Table Text',
          basedOn: 'Normal',
          run: { font: FONT, size: PT(10) },
          paragraph: { spacing: { before: 0, after: 0, line: LINE_115, lineRule: LineRuleType.AUTO } },
        },
        {
          id: 'TableHeader',
          name: 'Table Header',
          basedOn: 'TableText',
          run: { font: FONT, size: PT(10), bold: true, color: 'FFFFFF' },
          paragraph: { keepNext: true, spacing: { before: 0, after: 0, line: LINE_115, lineRule: LineRuleType.AUTO } },
        },
      ],
      characterStyles: [
        {
          id: 'Hyperlink',
          name: 'Hyperlink',
          run: { color: C.link, underline: {} },
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_W, height: PAGE_H },
            margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN, header: 709, footer: 709 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: FONT,
                    size: PT(9),
                    color: C.footer,
                  }),
                ],
              }),
            ],
          }),
        },
        children: body,
      },
    ],
  })
  return { doc, notices: [...new Set(st.notices)] }
}

export async function markdownToDocx(markdown: string, title?: string): Promise<ConvertResult> {
  const { doc, notices } = buildDocument(markdown, title)
  const blob = await Packer.toBlob(doc)
  return { blob, notices }
}

export async function markdownToDocxBuffer(markdown: string, title?: string): Promise<Uint8Array> {
  const { doc } = buildDocument(markdown, title)
  return Packer.toBuffer(doc)
}

export const _layout = { PAGE_W, PAGE_H, MARGIN, CONTENT_W }
