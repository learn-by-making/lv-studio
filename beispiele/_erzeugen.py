"""
Generate the sample room lists.

These are fixtures for the importer tests *and* downloadable examples for
anyone who wants to try the app without their own file. They are written with
openpyxl — a real spreadsheet writer — on purpose: a reader tested only against
files its own author produced passes by construction and fails on first contact
with Excel.

All data is fictional (Bürohaus Lindenhof), and each file carries a different
kind of mess on purpose.
"""
import io
import os
import csv

from openpyxl import Workbook
from openpyxl.styles import Font

OUT = 'beispiele'
os.makedirs(OUT, exist_ok=True)

OFFICE = ['Teppich', 'Anstrich', 'Abhangdecke', 'Holz']
LINO = ['Linoleum', 'Anstrich', 'Abhangdecke', 'Holz']
WC = ['Fliesen', 'Wandfliesen', 'Putz', '—']
KITCHEN = ['Fliesen', 'Wandfliesen', 'Putz', 'Fliesensockel']
STAIRS = ['Fliesen', 'Anstrich', 'Putz', 'Fliesensockel']

# nr, name, storey, area, perimeter, height, [finishes], openings, usage, note
ROWS = [
    ['0.01', 'Foyer', 'EG', '48,60', '29,80', '3,00', 'Fliesen', 'Anstrich', 'Abhangdecke', 'Fliesensockel', 'T 4,62; F 3,41 ×2', 'Verkehrsfläche', ''],
    ['0.02', 'Empfang', 'EG', '18,40', '17,60', '2,75'] + LINO + ['T 2,15; F 3,41', 'Büro', ''],
    ['0.03', 'Büro', 'EG', '21,30', '18,80', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['0.04', 'Büro', 'EG', '19,85', '18,20', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['0.05', 'Besprechung', 'EG', '32,40', '23,20', '2,75'] + LINO + ['T 2,15; F 3,41 ×3', 'Besprechung', ''],
    ['0.06', 'Teeküche', 'EG', '9,60', '12,60', '2,60'] + KITCHEN + ['T 2,15; F 1,51', 'Küche', ''],
    ['0.07', 'WC Damen', 'EG', '7,20', '11,00', '2,60'] + WC + ['T 2,15; F 0,48', 'Sanitär', ''],
    ['0.08', 'WC Herren', 'EG', '7,80', '11,40', '2,60'] + WC + ['T 2,15; F 0,48', 'Sanitär', ''],
    ['0.09', 'WC barrierefrei', 'EG', '5,10', '9,20', '2,60'] + WC + ['T 2,37', 'Sanitär', ''],
    ['0.10', 'Flur', 'EG', '36,20', '42,80', '2,75'] + LINO + ['T 2,15 ×8', 'Verkehrsfläche', ''],
    ['0.11', 'Putzmittelraum', 'EG', '4,20', '8,30', '2,60'] + STAIRS + ['T 2,15', 'Nebenraum', ''],
    ['0.T1', 'Treppenhaus', 'EG', '18,90', '17,80', ''] + STAIRS + ['T 2,15 ×2; F 3,41', 'Verkehrsfläche', 'LH über alle Geschosse, siehe Schnitt'],
    ['1.01', 'Büro', '1. OG', '21,30', '18,80', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['1.02', 'Büro', '1. OG', '19,85', '18,20', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['1.03', 'Büro', '1. OG', '19,85', '18,20', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['1.04', 'Büro', '1. OG', '24,60', '20,40', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×3', 'Büro', ''],
    ['1.05', 'Besprechung groß', '1. OG', '41,80', '26,40', '2,75'] + LINO + ['T 2,15 ×2; F 3,41 ×4', 'Besprechung', ''],
    ['1.06', 'Teeküche', '1. OG', '9,60', '12,60', '2,60'] + KITCHEN + ['T 2,15; F 1,51', 'Küche', ''],
    ['1.07', 'WC Damen', '1. OG', '7,20', '11,00', '2,60'] + WC + ['T 2,15; F 0,48', 'Sanitär', ''],
    ['1.08', 'WC Herren', '1. OG', '7,80', '11,40', '2,60'] + WC + ['T 2,15; F 0,48', 'Sanitär', ''],
    ['1.09', 'Flur', '1. OG', '38,40', '44,60', '2,75'] + LINO + ['T 2,15 ×9', 'Verkehrsfläche', ''],
    ['1.10', 'Kopierraum', '1. OG', '8,40', '11,80', '2,75'] + LINO + ['T 2,15', 'Nebenraum', ''],
    ['1.11', 'Serverraum', '1. OG', '10,20', '13,00', '2,75', 'Estrich', 'Anstrich', 'Putz', '—', 'T 2,15', 'Technik', 'Nutzestrich versiegelt'],
    ['1.T1', 'Treppenhaus', '1. OG', '18,90', '17,80', '2,95'] + STAIRS + ['T 2,15 ×2; F 3,41', 'Verkehrsfläche', ''],
    ['2.01', 'Büro', '2. OG', '21,30', '18,80', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['2.02', 'Büro', '2. OG', '19,85', '18,20', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['2.03', 'Büro', '2. OG', '19,85', '18,20', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['2.04', 'Büro', '2. OG', '19,85', '18,20', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×2', 'Büro', ''],
    ['2.05', 'Büro Leitung', '2. OG', '28,40', '21,60', '2,75'] + OFFICE + ['T 2,15; F 3,41 ×3', 'Büro', ''],
    ['2.06', 'Besprechung', '2. OG', '22,60', '19,20', '2,75'] + LINO + ['T 2,15; F 3,41 ×2', 'Besprechung', ''],
    ['2.07', 'Archiv', '2. OG', '14,20', '15,20', '2,75'] + LINO + ['T 2,15; F 1,51', 'Archiv', ''],
    ['2.07', 'Lager', '2. OG', '6,40', '10,20', '2,60', 'Linoleum', 'Anstrich', 'Putz', 'Holz', 'T 2,15', 'Lager', ''],
    ['2.08', 'WC Damen', '2. OG', '7,20', '11,00', '2,60'] + WC + ['T 2,15; F 0,48', 'Sanitär', ''],
    ['2.09', 'WC Herren', '2. OG', '7,80', '11,40', '2,60'] + WC + ['T 2,15; F 0,48', 'Sanitär', ''],
    ['2.10', 'Flur', '2. OG', '36,80', '43,20', '2,75'] + LINO + ['T 2,15 ×9', 'Verkehrsfläche', ''],
    ['2.11', 'Teeküche', '2. OG', '8,20', '11,60', '2,60'] + KITCHEN + ['T 2,15; F 1,51', 'Küche', ''],
    ['2.T1', 'Treppenhaus', '2. OG', '18,90', '17,80', '2,95'] + STAIRS + ['T 2,15 ×2; F 3,41', 'Verkehrsfläche', ''],
]

PLAIN = ['Raum-Nr.', 'Raumbezeichnung', 'Geschoss', 'Fläche [m²]', 'Umfang [m]', 'LH',
         'Belag Boden', 'Wand', 'Decke', 'Sockel', 'Öffnungen [m²]', 'Nutzungsart', 'Bemerkung']

# A header the way a different office writes it: abbreviations and odd order.
TERSE = ['Nr.', 'Bez', 'Gesch', 'NRF', 'Umf', 'LRH',
         'OB-Boden', 'OB-Wand', 'OB-Decke', 'Fußleiste', 'T/F', 'Nutzung', 'Anm.']

# And one in English, as a BIM export tends to produce.
ENGLISH = ['Room No', 'Room Name', 'Level', 'Area', 'Perimeter', 'Clear Height',
           'Floor Finish', 'Wall Finish', 'Ceiling Finish', 'Skirting', 'Openings',
           'Category', 'Comment']


def write_csv(path, header, rows, delimiter=';', encoding='utf-8-sig', preamble=None):
    with io.open(path, 'w', encoding=encoding, newline='') as handle:
        writer = csv.writer(handle, delimiter=delimiter, quoting=csv.QUOTE_MINIMAL,
                            lineterminator='\r\n')
        for line in preamble or []:
            writer.writerow(line)
        writer.writerow(header)
        for row in rows:
            writer.writerow(row)
    print('  %-46s %6d B' % (os.path.basename(path), os.path.getsize(path)))


def write_xlsx(path, header, rows, preamble=None, numeric=False, sheet='Raumbuch'):
    book = Workbook()
    sheet_obj = book.active
    sheet_obj.title = sheet
    for line in preamble or []:
        sheet_obj.append(line)
    sheet_obj.append(header)
    for cell in sheet_obj[sheet_obj.max_row]:
        cell.font = Font(bold=True)
    for row in rows:
        if numeric:
            # Real numbers in the numeric columns, as a spreadsheet would hold
            # them — not German text. The reader has to cope with both.
            row = list(row)
            for index in (3, 4, 5):
                if row[index]:
                    row[index] = float(row[index].replace(',', '.'))
        sheet_obj.append(row)
    sheet_obj.freeze_panes = sheet_obj.cell(row=sheet_obj.max_row - len(rows) + 1, column=1)
    book.save(path)
    print('  %-46s %6d B' % (os.path.basename(path), os.path.getsize(path)))


print('CSV:')
write_csv(os.path.join(OUT, 'Raumliste_Lindenhof.csv'), PLAIN, ROWS)

write_csv(os.path.join(OUT, 'Raumliste_Lindenhof_komma_utf8.csv'), PLAIN, ROWS,
          delimiter=',', encoding='utf-8')

write_csv(os.path.join(OUT, 'Raumliste_Lindenhof_windows1252.csv'), PLAIN, ROWS,
          encoding='cp1252')

write_csv(os.path.join(OUT, 'Raumliste_Lindenhof_mit_vorspann.csv'), TERSE, ROWS,
          preamble=[['Bürohaus Lindenhof — Raumbuch'],
                    ['Planstand 28.09.2026, Architekturbüro Muster'],
                    []])

print('XLSX:')
write_xlsx(os.path.join(OUT, 'Raumliste_Lindenhof.xlsx'), PLAIN, ROWS, numeric=True)

write_xlsx(os.path.join(OUT, 'Raumliste_Lindenhof_englisch.xlsx'), ENGLISH, ROWS,
           numeric=True, sheet='Rooms')

write_xlsx(os.path.join(OUT, 'Raumliste_Lindenhof_mit_vorspann.xlsx'), TERSE, ROWS,
           preamble=[['Bürohaus Lindenhof — Raumbuch'],
                     ['Planstand 28.09.2026'],
                     []])

print('\n%d Zeilen je Datei, frei erfunden.' % len(ROWS))
