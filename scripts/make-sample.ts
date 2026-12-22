import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { markdownToDocxBuffer } from '../src/lib/toDocx'

const [, , input = 'samples/completo.md', output = 'samples/completo.docx'] = process.argv
let md = readFileSync(input, 'utf8')
md = md.replace('@@IMG@@', readFileSync('samples/img.b64', 'utf8'))
const buf = await markdownToDocxBuffer(md, 'completo')
mkdirSync('samples', { recursive: true })
writeFileSync(output, buf)
console.log('scritto', output, buf.length, 'byte')
