"""Feuerwache Nordtor (fiktiv) – AVA re-import project.

Writes: exported LV Trockenbau (X83), a bidder's offer (X84), the award file
(X86), the LV as PDF, the same PDF with the client's comments as real text
annotations, the comment list as CSV (the usual annotation-list export) and an
answer table for the „offene Punkte". All data invented. X84/X86 are
unvalidated test fixtures: same structure as X83/X82, only the phase marker
and the prices differ (see docs/open-questions-gaeb.md).
"""
import copy
import os

from common import (OFFICE, de, gaeb_xml, new_sheet, out_dir, pdf_escape, save_xlsx, write_pdf, write_table,
                    write_text)

SLUG = 'feuerwache-nordtor'
PROJECT = 'Feuerwache Nordtor'
LV_NAME = 'Trockenbauarbeiten'

# Own wording of the fictional office. No standard text.
LV = [
    ('01', 'Metallständerwände', [
        ('0010', 'Metallständerwand 100 mm, einfach beplankt', 'Nichttragende Trennwand aus Metallständern CW 75, beidseitig je eine Lage Gipsplatte 12,5 mm.\nFugen gespachtelt, Oberfläche Q2. Wandhöhe bis 3,50 m.', 286.40, 'm²', 58.50),
        ('0020', 'Metallständerwand 125 mm, doppelt beplankt, Schallschutz', 'Trennwand für die Ruheräume der Wachabteilung, Ständer CW 75, beidseitig zwei Lagen Gipsplatte 12,5 mm, Mineralwolle 60 mm.\nSchalldämmmaß nach Angabe des Schallschutzgutachtens.', 198.75, 'm²', 84.20),
        ('0030', 'Metallständerwand 150 mm, Brandschutz F30', 'Trennwand mit Feuerwiderstand 30 Minuten als geprüftes System, beidseitig zwei Lagen Feuerschutzplatte, Mineralwolle nicht brennbar.', 412.50, 'm²', 96.80),
        ('0040', 'Metallständerwand, Brandschutz F90', 'Trennwand mit Feuerwiderstand 90 Minuten als geprüftes System, Dicke nach Systemnachweis.', 74.20, 'm²', 138.00),
        ('0050', 'Zulage Feuchtraumplatte', 'Zulage zu 01.0010 und 01.0020 für imprägnierte Platten in Duschen und Umkleiden.', 96.30, 'm²', 9.40),
        ('0060', 'Türöffnung herstellen', 'Öffnung für Innentür mit verstärktem UA-Profil, Sturz und Laibung beplankt.', 38.00, 'St', 145.00),
    ]),
    ('02', 'Unterdecken', [
        ('0010', 'Unterdecke Fahrzeughalle', 'Abgehängte Decke aus zementgebundenen Platten, feuchtebeständig, Abhängehöhe bis 1,20 m.', 612.00, 'm²', 74.50),
        ('0020', 'Akustikdecke Lehrsaal', 'Gelochte Gipsplattendecke mit Vlieskaschierung, Lochanteil nach Raumakustik.', 148.60, 'm²', 68.90),
        ('0030', 'Revisionsöffnung', 'Revisionsklappe 60 x 60 cm in Unterdecke, beplankt, mit Sicherung gegen Herabfallen.', 24.00, 'St', 118.00),
        ('0040', 'Deckenschott F30', 'Schott über Brandwand bis Rohdecke, Feuerwiderstand 30 Minuten.', 46.50, 'm', 72.00),
    ]),
    ('03', 'Bekleidungen', [
        ('0010', 'Bekleidung Stahlstütze F90', 'Stahlstütze HEB, dreiseitig bekleidet, Feuerwiderstand 90 Minuten, Profilmaße nach Statik.', 18.00, 'St', 410.00),
        ('0020', 'Installationsvorwand', 'Vorwand für Sanitärelemente, Höhe bis 1,30 m, zweilagig beplankt.', 42.80, 'm²', 79.00),
        ('0030', 'Schachtwand F90', 'Einseitig beplankte Schachtwand, Feuerwiderstand 90 Minuten.', 63.40, 'm²', 112.00),
    ]),
    ('04', 'Stundenlohnarbeiten', [
        ('0010', 'Stundenlohn Facharbeiter', 'Nur auf schriftliche Anordnung der Bauleitung, mit Stundenzettel.', 40.00, 'h', 58.00),
        ('0020', 'Stundenlohn Helfer', 'Nur auf schriftliche Anordnung der Bauleitung, mit Stundenzettel.', 40.00, 'h', 46.00),
    ]),
]

COMMENTS = [  # OZ, comment, author, date
    ('01.0010', 'Kurztext bitte eindeutiger: welche Räume? Wache oder Verwaltung?', 'R. Albrecht (Bauherr)', '2026-10-15'),
    ('01.0020', 'Ruheräume: Schalldämmmaß bitte als Zahl ins LV, nicht nur Verweis aufs Gutachten.', 'R. Albrecht (Bauherr)', '2026-10-15'),
    ('01.0040', 'Wand Atemschutzwerkstatt/Flur: lt. Brandschutzkonzept F90 – Menge prüfen, eher 96 m².', 'M. Thalberg (Brandschutz)', '2026-10-16'),
    ('02.0010', 'Fahrzeughalle: Platten müssen Abgase und Waschwasser vertragen. Reicht "feuchtebeständig"?', 'S. Okafor (Feuerwehr)', '2026-10-16'),
    ('02.0030', 'Anzahl Revisionsöffnungen nach TGA-Plan, nicht geschätzt.', 'R. Albrecht (Bauherr)', '2026-10-15'),
    ('03.0010', 'Wer liefert die Profilmaße der Stützen bis wann?', 'M. Thalberg (Brandschutz)', '2026-10-16'),
    ('04.0020', 'Helferstunden brauchen wir nicht, bitte streichen.', 'R. Albrecht (Bauherr)', '2026-10-17'),
    ('', 'Deckblatt: Vergabenummer fehlt noch.', 'R. Albrecht (Bauherr)', '2026-10-17'),
]

ANSWERS = {
    1: 'Kurztext ergänzt: „Wache, 1. OG". Raumliste liegt bei.',
    2: 'Wert aus dem Gutachten übernommen, steht jetzt im Langtext.',
    3: 'Menge nach Brandschutzkonzept neu ermittelt, wird im nächsten Stand geändert.',
    4: 'Text um Beständigkeit gegen Waschwasser und Abgase ergänzt.',
    5: 'Anzahl aus TGA-Plan Stand 14.10. übernommen (24 St).',
    6: '',
    7: 'Position bleibt als Bedarfsposition; Entscheidung beim Bauherrn.',
    8: 'Vergabenummer wird von der Vergabestelle nachgereicht.',
}


def items(lv, prices=False):
    out = []
    for key, name, its in lv:
        out.append((key, name, [dict(oz=oz, short=s, long=l, qty=q, unit=u, up=p if prices else None)
                                for oz, s, l, q, u, p in its]))
    return out


def gaeb_files(d):
    write_text(os.path.join(d, '01_LV_Trockenbau_Nordtor.X83'),
               gaeb_xml(phase='83', version='3.3', project=f'{PROJECT} (fiktiv)', boq_name=LV_NAME,
                        prog='LV-Studio v2 (Demo-Export, fiktiv)', date='2026-10-12', titles=items(LV), nested=False,
                        lot=('1', LV_NAME)))
    # bidder: prices, one changed quantity, one remark
    bid = copy.deepcopy(items(LV, prices=True))
    for key, name, its in bid:
        for it in its:
            if (key, it['oz']) == ('01', '0030'):
                it['qty'] = 398.00
            if (key, it['oz']) == ('02', '0020'):
                it['long'] += '\nBieterhinweis: Preis gilt nur zusammen mit Position 02.0010 (gleiche Kolonne).'
    xml = gaeb_xml(phase='84', version='3.3', project=f'{PROJECT} (fiktiv)', boq_name=LV_NAME,
                   prog='Fiktive Bietersoftware (Demo) – Bieter: Trockenbau Hanseklar GmbH (fiktiv)', date='2026-11-03',
                   titles=bid, nested=False, lot=('1', LV_NAME), with_prices=True)
    write_text(os.path.join(d, '02_Angebot_Hanseklar_Trockenbau_Nordtor.X84'), xml)
    # award: quantities of the tender, prices of the offer, 03.0020 negotiated, remark gone
    award = copy.deepcopy(items(LV, prices=True))
    for key, name, its in award:
        for it in its:
            if (key, it['oz']) == ('03', '0020'):
                it['up'] = 74.50
    xml = gaeb_xml(phase='86', version='3.3', project=f'{PROJECT} (fiktiv)', boq_name=LV_NAME,
                   prog='LV-Studio v2 (Demo, fiktiv) – Auftrag an Trockenbau Hanseklar GmbH (fiktiv)', date='2026-11-24',
                   titles=award, nested=False, lot=('1', LV_NAME), with_prices=True)
    write_text(os.path.join(d, '03_Auftrag_Trockenbau_Nordtor.X86'), xml)
    total = sum(round(q * p, 2) for _, _, its in LV for _, _, _, q, _, p in its)
    return total


def wrap(text, width):
    out = []
    for para in text.split('\n'):
        line = ''
        for word in para.split(' '):
            if len(line) + len(word) + 1 > width and line:
                out.append(line)
                line = word
            else:
                line = f'{line} {word}' if line else word
        out.append(line)
    return out


def layout_pdf():
    """Lay the LV out on A4 pages. Returns (pages as op-lists, {oz: (page, y)})."""
    pages, where = [], {}
    ops, y = [], 0

    def new_page():
        nonlocal ops, y
        ops = []
        pages.append(ops)
        y = 790
        ops.append(('F2', 11, 56, y, f'{PROJECT} (fiktiv) – Leistungsverzeichnis {LV_NAME}'))
        y -= 14
        ops.append(('F1', 8, 56, y, f'Lese-LV zur Abstimmung mit dem Bauherrn · {OFFICE} · Stand 12.10.2026 · alle Daten frei erfunden'))
        y -= 24

    # cover sheet (page 1): the Vergabenummer is deliberately missing
    new_page()
    where[''] = (1, 600)
    cover = [('F2', 20, 56, 660, f'{PROJECT} (fiktiv)'), ('F1', 13, 56, 634, f'Leistungsverzeichnis {LV_NAME}'),
             ('F1', 10, 56, 600, 'Bauherr: Stadt Nordtor, Amt für Feuerwehrbauten (fiktiv)'),
             ('F1', 10, 56, 586, 'Vergabenummer: –'), ('F1', 10, 56, 572, f'Aufgestellt: {OFFICE}'),
             ('F1', 10, 56, 558, 'Stand: 12.10.2026 · Lese-LV zur Abstimmung, ohne Preise')]
    ops.extend(cover)
    new_page()
    for key, name, its in LV:
        if y < 200:
            new_page()
        ops.append(('F2', 10, 56, y, f'{key}  {name}'))
        y -= 18
        for oz, short, long, q, u, _ in its:
            lines = wrap(long, 72)
            need = 15 + 13 * len(lines) + 22
            if y - need < 60:
                new_page()
            full = f'{key}.{oz}'
            where[full] = (len(pages), y)
            ops.append(('F2', 10, 56, y, full))
            ops.append(('F2', 10, 110, y, short))
            y -= 15
            for line in lines:
                ops.append(('F1', 9.5, 110, y, line))
                y -= 13
            ops.append(('F1', 9.5, 380, y, f'{de(q, 3)} {u}'))
            ops.append(('F1', 9.5, 470, y, 'EP ............'))
            y -= 22
    n = len(pages)
    streams = []
    for i, p in enumerate(pages, 1):
        p.append(('F1', 8, 56, 40, f'Seite {i} von {n}'))
        body = ['BT']
        for font, size, x, yy, text in p:
            body.append(f'/{font} {size} Tf 1 0 0 1 {x} {yy} Tm {pdf_escape(text)} Tj')
        body.append('ET')
        streams.append('\n'.join(body))
    return streams, where


def main():
    d = out_dir(SLUG)
    total = gaeb_files(d)
    streams, where = layout_pdf()
    write_pdf(os.path.join(d, '04_Lese-LV_Trockenbau_Nordtor.pdf'), streams, f'{PROJECT} – LV {LV_NAME} (fiktiv)')
    annots = [[] for _ in streams]
    for oz, text, author, date in COMMENTS:
        page, y = where[oz]
        x = 548 if oz else 520
        annots[page - 1].append(dict(rect=(x, y - 4, x + 18, y + 14), contents=text, author=author,
                                     date=date.replace('-', '') + '100000'))
    write_pdf(os.path.join(d, '05_Lese-LV_Trockenbau_Nordtor_mit_Kommentaren.pdf'), streams,
              f'{PROJECT} – LV {LV_NAME} mit Kommentaren (fiktiv)', annots)
    # comment list as exported by a PDF viewer: UTF-8 with BOM, semicolon
    lines = ['OZ;Seite;Kommentar;Verfasser;Datum']
    for oz, text, author, date in COMMENTS:
        page = where[oz][0]
        dd = f'{date[8:10]}.{date[5:7]}.{date[0:4]}'
        lines.append(f'{oz};{page};"{text.replace(chr(34), chr(34) * 2)}";{author};{dd}')
    write_text(os.path.join(d, '06_Kommentare_Lese-LV_Nordtor.csv'), '\r\n'.join(lines) + '\r\n', bom=True)
    wb, ws = new_sheet('Offene Punkte – Antworten des Büros', 'Offene Punkte', PROJECT, '20.10.2026')
    headers = ['Nr', 'OZ', 'Kommentar', 'Verfasser', 'Antwort', 'Status']
    rows = []
    for i, (oz, text, author, date) in enumerate(COMMENTS, 1):
        ans = ANSWERS[i]
        rows.append([i, oz, text, author, ans, 'beantwortet' if ans else 'offen'])
    write_table(ws, 5, headers, rows, [5, 10, 60, 26, 60, 12])
    save_xlsx(wb, os.path.join(d, '07_Offene-Punkte_Antworten_Nordtor.xlsx'))
    print(f'{SLUG}: {sum(len(t[2]) for t in LV)} Pos., {len(streams)} PDF-Seiten, {len(COMMENTS)} Kommentare, LV netto {de(total)} €')


if __name__ == '__main__':
    main()
