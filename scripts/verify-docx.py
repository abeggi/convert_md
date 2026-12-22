"""Verifica il DOCX generato rispetto alla specifica. Uso: python3 verify-docx.py file.docx"""
import sys, zipfile, re
from lxml import etree
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
ns = {'w': W}
q = lambda t: '{%s}%s' % (W, t)
z = zipfile.ZipFile(sys.argv[1])
doc = etree.fromstring(z.read('word/document.xml'))
sty = etree.fromstring(z.read('word/styles.xml'))
ok = True
def check(name, cond, info=''):
    global ok
    ok &= bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{info}]' if info and not cond else ''))
def attr(el, path, a='val'):
    e = el.find(path, ns) if el is not None else None
    return e.get(q(a)) if e is not None else None
def style(i):
    return sty.xpath(f'//w:style[@w:styleId="{i}"]', namespaces=ns)[0]

# Pagina
sp = doc.find('.//w:sectPr', ns)
pg = sp.find('w:pgSz', ns); mg = sp.find('w:pgMar', ns)
check('A4', (pg.get(q('w')), pg.get(q('h'))) == ('11906', '16838'))
check('margini 2,5 cm (1417 tw)', all(mg.get(q(k)) in ('1417', '1418') for k in ('top', 'right', 'bottom', 'left')))

# Font: nessun font diverso da Arial in tutto il pacchetto XML di contenuto
fonts = set()
for part in ('word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/footer1.xml'):
    for m in re.finditer(rb'w:(?:ascii|hAnsi|cs|eastAsia)="([^"]+)"', z.read(part)):
        fonts.add(m.group(1).decode())
check('font solo Arial (tranne le checkbox)', fonts == {'Arial', 'Segoe UI Symbol'}, fonts)
sym = [r for r in doc.iterfind('.//w:r', ns) if attr(r, 'w:rPr/w:rFonts', 'ascii') == 'Segoe UI Symbol']
check('Segoe UI Symbol solo sulle checkbox ☐ ☑', len(sym) == 4 and all(''.join(t.text for t in r.iterfind('w:t', ns)) in ('\u2610', '\u2611') for r in sym), len(sym))
check('niente font di tema', b'asciiTheme' not in z.read('word/styles.xml') + z.read('word/document.xml'))
dd = sty.find('.//w:docDefaults', ns)
check('default Arial 11pt #1A1A1A', attr(dd, './/w:rFonts', 'ascii') == 'Arial' and attr(dd, './/w:sz') == '22' and attr(dd, './/w:color') == '1A1A1A')
sp_ = dd.find('.//w:spacing', ns)
check('interlinea 1,15 / dopo 6pt / sinistra', sp_.get(q('line')) == '276' and sp_.get(q('after')) == '120' and sp_.get(q('lineRule')) == 'auto' and attr(dd, './/w:jc') == 'left')

# Titoli
spec = {'Heading1': ('44', '111111', '360', '160'), 'Heading2': ('32', '1F3864', '320', '120'),
        'Heading3': ('26', '2E5496', '240', '80'), 'Heading4': ('22', '404040', None, None),
        'Heading5': ('22', '404040', None, None), 'Heading6': ('22', '404040', None, None)}
for sid, (sz, col, bef, aft) in spec.items():
    s = style(sid)
    name = attr(s, 'w:name')
    good = (attr(s, 'w:rPr/w:sz') == sz and attr(s, 'w:rPr/w:color') == col and s.find('w:rPr/w:b', ns) is not None
            and attr(s, 'w:rPr/w:rFonts', 'ascii') == 'Arial')
    if bef: good &= attr(s, 'w:pPr/w:spacing', 'before') == bef and attr(s, 'w:pPr/w:spacing', 'after') == aft
    check(f'{sid} ({name}) {int(sz)//2}pt bold #{col}', good)
b = style('Heading1').find('w:pPr/w:pBdr/w:bottom', ns)
check('H1 linea grigia sotto', b is not None and b.get(q('val')) == 'single' and b.get(q('color')))
used = {e.get(q('val')) for e in doc.iterfind('.//w:pStyle', ns)}
check('titoli usano stili nativi', {'Heading1', 'Heading2', 'Heading3'} <= used, used)

# Citazioni
qs = style('Quote')
check('Quote: bordo sx #2E5496, corsivo #404040, rientro',
      attr(qs, 'w:pPr/w:pBdr/w:left', 'color') == '2E5496' and qs.find('w:rPr/w:i', ns) is not None
      and attr(qs, 'w:rPr/w:color') == '404040' and int(attr(qs, 'w:pPr/w:ind', 'left')) > 0)

# Inline code
codes = [r for r in doc.iterfind('.//w:r', ns) if attr(r, 'w:rPr/w:shd', 'fill') == 'F2F2F2' and r.find('w:t', ns) is not None]
check('codice inline: Arial 10pt sfondo F2F2F2', codes and all(attr(r, 'w:rPr/w:sz') == '20' for r in codes))

# Code block
cps = [p for p in doc.iterfind('.//w:p', ns) if attr(p, 'w:pPr/w:pStyle') == 'CodeBlock']
cb = style('CodeBlock')
check('code block: 9,5pt, sfondo F2F2F2', attr(cb, 'w:rPr/w:sz') == '19' and attr(cb, 'w:pPr/w:shd', 'fill') == 'F2F2F2')
check('code block: bordi grigi sottili su 4 lati', all(cps[0].find(f'w:pPr/w:pBdr/w:{s}', ns) is not None for s in ('top', 'bottom', 'left', 'right')))
txt = [''.join(t.text or '' for t in p.iterfind('.//w:t', ns)) for p in cps]
check('code block: indentazione e righe mantenute', len(cps) == 6 and txt[1] == '  if (!nome) {' and txt[2] == '    return "Ciao!";', txt)

# Tabella
tbl = doc.find('.//w:tbl', ns)
tw = tbl.find('w:tblPr/w:tblW', ns)
check('tabella a tutta larghezza (9072 tw)', tw.get(q('w')) in ('9072', '9071') and tw.get(q('type')) == 'dxa')
rows = tbl.findall('w:tr', ns)
def cellinfo(tc):
    r = tc.find('.//w:r', ns)
    return (attr(tc, 'w:tcPr/w:shd', 'fill'), attr(tc.find('.//w:p', ns), 'w:pPr/w:jc'))
hdr = rows[0].findall('w:tc', ns)
check('intestazione: fill 1F3864', all(cellinfo(c)[0] == '1F3864' for c in hdr))
ts = style('TableHeader')
check('intestazione: Arial 10pt bold bianco', attr(ts, 'w:rPr/w:sz') == '20' and ts.find('w:rPr/w:b', ns) is not None and attr(ts, 'w:rPr/w:color') == 'FFFFFF')
check('intestazione ripetuta (tblHeader)', rows[0].find('w:trPr/w:tblHeader', ns) is not None)
fills = [cellinfo(r.find('w:tc', ns))[0] for r in rows[1:]]
check('righe alternate FFFFFF / D9E2F3', fills == ['FFFFFF', 'D9E2F3', 'FFFFFF', 'D9E2F3'], fills)
check('allineamenti sx / centro / dx', [cellinfo(c)[1] for c in rows[1].findall('w:tc', ns)] == ['left', 'center', 'right'], [cellinfo(c)[1] for c in rows[1].findall('w:tc', ns)])
check('stile celle Arial 10pt', attr(style('TableText'), 'w:rPr/w:sz') == '20')
bd = tbl.find('w:tblPr/w:tblBorders', ns)
check('bordi sottili grigi', bd is not None and all(bd.find(f'w:{s}', ns).get(q('val')) == 'single' for s in ('top', 'bottom', 'left', 'right', 'insideH', 'insideV')))
m = rows[1].find('w:tc/w:tcPr/w:tcMar', ns)
check('padding celle', m is not None and int(attr(m, 'w:top', 'w')) >= 60)

# Link
links = doc.findall('.//w:hyperlink', ns)
rels = z.read('word/_rels/document.xml.rels').decode()
check('link cliccabile #0563C1 sottolineato', links and attr(links[0], './/w:r/w:rPr/w:color') == '0563C1' and links[0].find('.//w:u', ns) is not None and 'https://example.com/guida' in rels)

# Immagine
ext = doc.find('.//{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}extent')
cx, cy = int(ext.get('cx')), int(ext.get('cy'))
check('immagine ≤ 16 cm, proporzioni 1200:500', cx <= 5760720 and abs(cx / cy - 1200 / 500) < 0.01, (cx, cy))
ip = ext.getparent().getparent().getparent().getparent()
check('immagine centrata', attr(ip, 'w:pPr/w:jc') == 'center')

# Liste
num = etree.fromstring(z.read('word/numbering.xml'))
lv = num.xpath('//w:abstractNum[w:lvl[1]/w:lvlText/@w:val="\u2022"][1]/w:lvl', namespaces=ns)
inds = [(int(attr(l, 'w:pPr/w:ind', 'left')), int(attr(l, 'w:pPr/w:ind', 'hanging'))) for l in lv[:4]]
check('liste: rientro coerente 720+360n, sporgente 360', inds == [(720, 360), (1080, 360), (1440, 360), (1800, 360)], inds)
check('liste: spazio tra elementi ridotto', attr(style('ListParagraph'), 'w:pPr/w:spacing', 'after') == '40')
check('liste annidate (ilvl 0..2 usati)', {e.get(q('val')) for e in doc.iterfind('.//w:ilvl', ns)} >= {'0', '1', '2'})

# HR
hrs = [p for p in doc.iterfind('.//w:p', ns) if p.find('w:pPr/w:pBdr/w:bottom', ns) is not None and not p.findall('.//w:t', ns)]
check('linea orizzontale grigia', len(hrs) >= 1)

# Footer
f = etree.fromstring(z.read('word/footer1.xml'))
check('piè di pagina: numero centrato Arial 9pt grigio', attr(f, './/w:jc') == 'center' and attr(f, './/w:rPr/w:sz') == '18' and attr(f, './/w:rPr/w:color') and 'PAGE' in z.read('word/footer1.xml').decode())

# Paragrafi vuoti
body = doc.find('w:body', ns)
empties = [p for p in body.findall('w:p', ns) if not p.findall('.//w:t', ns) and not p.findall('.//w:drawing', ns) and p.find('w:pPr/w:pBdr', ns) is None]
check('nessun paragrafo vuoto superfluo', not empties, len(empties))
check('nessun page break', b'w:br w:type="page"' not in z.read('word/document.xml') and b'pageBreakBefore' not in z.read('word/document.xml'))
print('\nESITO:', 'TUTTO OK' if ok else 'CI SONO DIFFERENZE')
sys.exit(0 if ok else 1)
