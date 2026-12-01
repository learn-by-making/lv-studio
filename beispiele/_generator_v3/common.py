"""Shared helpers for the v3 demo projects (all data fictional).

Everything here is deterministic: no clock, no random state without a fixed
seed, XLSX files are re-zipped with fixed timestamps so a second run gives
byte-identical files.
"""
import datetime
import io
import os
import re
import uuid
import zipfile
from xml.sax.saxutils import escape

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '..'))
OFFICE = 'Büro Muster Architekten (fiktiv)'
FIXED_STAMP = (2026, 10, 20, 9, 0, 0)
BOLD = Font(bold=True)
HEAD_FILL = PatternFill('solid', fgColor='E8E6E1')


def out_dir(slug):
    path = os.path.join(ROOT, slug)
    os.makedirs(path, exist_ok=True)
    return path


def write_text(path, text, encoding='utf-8', bom=False):
    data = text.encode(encoding)
    if bom:
        data = b'\xef\xbb\xbf' + data
    with open(path, 'wb') as fh:
        fh.write(data)


# --------------------------------------------------------------------- XLSX

def new_sheet(title, sheet_title, project, stand, note=None):
    """Workbook with the usual title block (rows 1-3) above the table."""
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_title
    ws['A1'] = title
    ws['A1'].font = Font(bold=True, size=13)
    ws['A2'] = f'{project} (fiktives Demoprojekt) · {OFFICE} · Stand {stand}'
    ws['A3'] = note or 'Alle Daten frei erfunden.'
    return wb, ws


def write_table(ws, header_row, headers, rows, widths=None, number_formats=None):
    for c, h in enumerate(headers, 1):
        cell = ws.cell(row=header_row, column=c, value=h)
        cell.font = BOLD
        cell.fill = HEAD_FILL
        cell.alignment = Alignment(wrap_text=True, vertical='top')
    for r_i, row in enumerate(rows, header_row + 1):
        for c, v in enumerate(row, 1):
            cell = ws.cell(row=r_i, column=c, value=v)
            if number_formats and c in number_formats and v is not None:
                cell.number_format = number_formats[c]
            elif isinstance(v, datetime.date):
                cell.number_format = 'DD.MM.YYYY'
    for c, w in enumerate(widths or [], 1):
        ws.column_dimensions[get_column_letter(c)].width = w
    ws.freeze_panes = ws.cell(row=header_row + 1, column=1)


def save_xlsx(wb, path):
    """Save and re-zip with fixed timestamps so the file is reproducible."""
    stamp = datetime.datetime(*FIXED_STAMP)
    wb.properties.creator = OFFICE
    wb.properties.lastModifiedBy = OFFICE
    wb.properties.created = stamp
    wb.properties.modified = stamp
    buf = io.BytesIO()
    wb.save(buf)
    src = zipfile.ZipFile(io.BytesIO(buf.getvalue()))
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = src.read(info.filename)
            if info.filename == 'docProps/core.xml':
                text = data.decode('utf-8')
                text = re.sub(r'(<dcterms:(created|modified)[^>]*>)[^<]*(</dcterms:)',
                              r'\g<1>2026-10-20T09:00:00Z\g<3>', text)
                data = text.encode('utf-8')
            zi = zipfile.ZipInfo(info.filename, date_time=FIXED_STAMP)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o600 << 16
            dst.writestr(zi, data)
    with open(path, 'wb') as fh:
        fh.write(out.getvalue())


# --------------------------------------------------------------------- GAEB

def _paras(text):
    return ''.join(f'<p><span>{escape(line)}</span></p>' for line in text.split('\n') if line != '')


def gaeb_xml(*, phase, version, project, boq_name, prog, date, titles, nested=True,
             lot=None, with_prices=False):
    """GAEB DA XML in the shape packages/gaeb/src/import.ts reads.

    titles: [(key, name, [item, ...])], item = dict(oz, short, long, qty, unit, up?, it?)
    `nested=True` writes OutlTxt/TextOutlTxt/p/span (as foreign systems do),
    `nested=False` writes the flat form packages/gaeb/src/export.ts writes.
    Not validated against the official schema (docs/open-questions-gaeb.md).
    """
    def item_xml(it):
        q = f'<Qty>{it["qty"]:.3f}</Qty>' if it.get('qty') is not None else ''
        price = ''
        if with_prices and it.get('up') is not None:
            price = f'<UP>{it["up"]:.2f}</UP>'
            if it.get('qty') is not None:
                price += f'<IT>{round(it["up"] * it["qty"], 2):.2f}</IT>'
        if nested:
            text = (f'<Description><CompleteText>'
                    f'<DetailTxt><Text>{_paras(it["long"])}</Text></DetailTxt>'
                    f'<OutlineText><OutlTxt><TextOutlTxt>{_paras(it["short"])}</TextOutlTxt></OutlTxt></OutlineText>'
                    f'</CompleteText></Description>')
        else:
            text = (f'<Description><CompleteText><OutlineText>{escape(it["short"])}</OutlineText>'
                    f'<DetailTxt>{escape(it["long"])}</DetailTxt></CompleteText></Description>')
        return f'    <Item RNoPart="{it["oz"]}">{q}<QU>{escape(it["unit"])}</QU>{price}{text}</Item>'

    def title_xml(key, name, items):
        body = '\n'.join(item_xml(i) for i in items)
        return (f'   <BoQCtgy RNoPart="{key}"><LblTx>{_paras(name) if nested else escape(name)}</LblTx>'
                f'<BoQBody><Itemlist>\n{body}\n   </Itemlist></BoQBody></BoQCtgy>')

    inner = '\n'.join(title_xml(*t) for t in titles)
    if lot:
        inner = (f'  <BoQCtgy RNoPart="{lot[0]}"><LblTx>{escape(lot[1])}</LblTx><BoQBody>\n'
                 f'{inner}\n  </BoQBody></BoQCtgy>')
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA{phase}/{version}">\n'
            f' <GAEBInfo><Version>{version}</Version><Date>{date}</Date><ProgSystem>{escape(prog)}</ProgSystem></GAEBInfo>\n'
            f' <PrjInfo><NamePrj>{escape(project)}</NamePrj><LblPrj>{escape(project)} – {escape(boq_name)}</LblPrj></PrjInfo>\n'
            f' <Award><DP>{phase}</DP><BoQ><BoQInfo><Name>{escape(boq_name)}</Name></BoQInfo><BoQBody>\n'
            f'{inner}\n'
            f' </BoQBody></BoQ></Award>\n'
            f'</GAEB>\n')


# --------------------------------------------------------------------- IFC

_B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'


def ifc_guid(namespace, key):
    """Stable 22-character IFC GlobalId from a key (same algorithm as IfcOpenShell)."""
    h = uuid.uuid5(namespace, key).hex
    bs = [int(h[i:i + 2], 16) for i in range(0, 32, 2)]

    def enc(v, n):
        return ''.join(_B64[(v // 64 ** i) % 64] for i in range(n))[::-1]

    return enc(bs[0], 2) + ''.join(enc((bs[i] << 16) + (bs[i + 1] << 8) + bs[i + 2], 4) for i in range(1, 16, 3))


def step_str(text):
    """STEP string literal with \\X2\\ escapes for non-ASCII characters."""
    if text is None:
        return '$'
    out = []
    for ch in text:
        if ch == "'":
            out.append("''")
        elif ch == '\\':
            out.append('\\\\')
        elif ord(ch) < 128:
            out.append(ch)
        else:
            out.append(f'\\X2\\{ord(ch):04X}\\X0\\')
    return "'" + ''.join(out) + "'"


def step_num(v):
    s = repr(float(v))
    if 'e' in s or 'E' in s:
        return s.upper()
    if s.endswith('.0'):
        s = s[:-1]
    return s


class Step:
    """Minimal STEP writer: add() returns '#id'."""

    def __init__(self, namespace):
        self.lines = []
        self.n = 0
        self.ns = namespace

    def add(self, entity, *attrs):
        self.n += 1
        self.lines.append(f'#{self.n}={entity}({",".join(attrs)});')
        return f'#{self.n}'

    def guid(self, key):
        return step_str(ifc_guid(self.ns, key))

    def comment(self, text):
        self.lines.append(f'/* {text} */')

    def text(self, file_name, description):
        head = ('ISO-10303-21;\nHEADER;\n'
                "FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');\n"
                f"FILE_NAME({step_str(file_name)},'2026-10-20T09:00:00',({step_str(OFFICE)}),"
                f"({step_str(OFFICE)}),'LV-Studio beispiele/_generator_v3','handgeschrieben (Python)','');\n"
                "FILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n")
        return head + f'/* {description} */\n' + '\n'.join(self.lines) + '\nENDSEC;\nEND-ISO-10303-21;\n'


def lst(items):
    return '(' + ','.join(items) + ')'


# --------------------------------------------------------------------- PDF

def pdf_escape(text):
    """PDF literal string in WinAnsi/PDFDocEncoding, non-ASCII as octal escapes."""
    out = []
    for ch in text:
        if ch in '()\\':
            out.append('\\' + ch)
        elif ord(ch) < 128:
            out.append(ch)
        else:
            code = {'€': 0x80, '–': 0x96, '„': 0x84, '“': 0x93}.get(ch, ord(ch))
            if ch == '€':
                code = 0x80  # WinAnsi; in PDFDocEncoding (annotations) € is 0xA0
            out.append(f'\\{code:03o}')
    return '(' + ''.join(out) + ')'


def pdf_doc_string(text):
    """Text string for annotation dictionaries (PDFDocEncoding)."""
    out = []
    for ch in text:
        if ch in '()\\':
            out.append('\\' + ch)
        elif ord(ch) < 128:
            out.append(ch)
        else:
            code = {'€': 0xA0, '–': 0x85, '„': 0x8C, '“': 0x8D}.get(ch, ord(ch))
            out.append(f'\\{code:03o}')
    return '(' + ''.join(out) + ')'


def write_pdf(path, pages, title, annots_per_page=None):
    """Hand-written, uncompressed PDF 1.4.

    pages: list of content-stream strings (already PDF operators).
    annots_per_page: list (per page) of dicts {rect, contents, author, date, name}
    """
    objs = []

    def obj(body):
        objs.append(body)
        return len(objs)

    font = obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
    fontb = obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
    pages_id = len(objs) + 1 + 0  # placeholder, fixed below
    objs.append(None)
    pages_id = len(objs)
    kids = []
    for i, content in enumerate(pages):
        data = content.encode('latin-1')
        cid = obj(f'<< /Length {len(data)} >>\nstream\n{content}\nendstream')
        annot_ids = []
        for a in (annots_per_page[i] if annots_per_page else []):
            x0, y0, x1, y1 = a['rect']
            annot_ids.append(obj(
                f'<< /Type /Annot /Subtype /Text /Rect [{x0} {y0} {x1} {y1}] '
                f'/Contents {pdf_doc_string(a["contents"])} /T {pdf_doc_string(a["author"])} '
                f'/M (D:{a["date"]}) /Name /{a.get("name", "Comment")} /Open false /F 4 /C [1 0.85 0.2] >>'))
        annots = f' /Annots [{" ".join(f"{n} 0 R" for n in annot_ids)}]' if annot_ids else ''
        pid = obj(f'<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 595 842] '
                  f'/Resources << /Font << /F1 {font} 0 R /F2 {fontb} 0 R >> >> /Contents {cid} 0 R{annots} >>')
        kids.append(pid)
    objs[pages_id - 1] = f'<< /Type /Pages /Kids [{" ".join(f"{k} 0 R" for k in kids)}] /Count {len(kids)} >>'
    info = obj(f'<< /Title {pdf_doc_string(title)} /Author {pdf_doc_string(OFFICE)} '
               f'/Producer (LV-Studio beispiele/_generator_v3) /CreationDate (D:20261020090000) >>')
    catalog = obj(f'<< /Type /Catalog /Pages {pages_id} 0 R >>')

    out = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += f'{i} 0 obj\n{body}\nendobj\n'.encode('latin-1')
    xref = len(out)
    out += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode('latin-1')
    for off in offsets:
        out += f'{off:010d} 00000 n \n'.encode('latin-1')
    out += (f'trailer\n<< /Size {len(objs) + 1} /Root {catalog} 0 R /Info {info} 0 R >>\n'
            f'startxref\n{xref}\n%%EOF\n').encode('latin-1')
    with open(path, 'wb') as fh:
        fh.write(bytes(out))


def de(v, d=2):
    """German number format for texts."""
    s = f'{v:,.{d}f}'
    return s.replace(',', 'X').replace('.', ',').replace('X', '.')
