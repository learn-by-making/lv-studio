"""
Generate the second, larger demo project: Kita Sonnenhof (fictional).

Run from the project root:   python beispiele/_erzeugen_v2.py

Everything here is invented — the building, the rooms, the doors, the walls,
the requirements and the rule values. Nothing is taken from a real project,
and the rule values are not normative.

Like `_erzeugen.py`, the spreadsheets are written with openpyxl, a real
spreadsheet writer, so the importer is tested against files it did not write
itself. Each variant carries exactly one kind of mess, so a failing test
points at one cause:

    Raumliste_Sonnenhof.csv / .xlsx          the clean reference
    Raumliste_Sonnenhof_englisch.xlsx        English headers
    Raumliste_Sonnenhof_englisch_punkt.csv   English headers, comma CSV, dot decimals
    Raumliste_Sonnenhof_einheiten.csv        units inside the values („46,80 m²“)
    Raumliste_Sonnenhof_kopfblock.csv/.xlsx  header block above, sum row below
    Raumliste_Sonnenhof_verbundene_zellen.xlsx  two-row header, merged notes/storeys
    Raumliste_Sonnenhof_hoehe_fehlt.csv      rooms without a usable clear height
    Raumliste_Sonnenhof_doppelt.csv          duplicate room numbers
    Raumliste_Sonnenhof_spalte_umbenannt.csv one column renamed
    Raumliste_Sonnenhof_windows1252.csv      legacy encoding
    Raumliste_Sonnenhof_Stand2.csv           the next revision (source update)

plus a door list (and its millimetre variant), a fixture list, a wall list for
the Mengenfächer, an office rule set, a requirements document for the
Bauteilvorgaben, and a small IFC excerpt.
"""
import csv
import io
import json
import os
from decimal import ROUND_HALF_UP, Decimal

from openpyxl import Workbook
from openpyxl.styles import Font

OUT = 'beispiele'
os.makedirs(OUT, exist_ok=True)
PROJECT = 'Kita Sonnenhof'


def dec(value):
    return Decimal(str(value))


def r2(value):
    return value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def de(value, places=2):
    """German number text: 46,80."""
    if value == '' or value is None:
        return ''
    q = Decimal(1).scaleb(-places)
    return str(dec(value).quantize(q, rounding=ROUND_HALF_UP)).replace('.', ',')


# --------------------------------------------------------------------------
# Finishes, as the room book writes them (the module's vocabulary).
# --------------------------------------------------------------------------
GROUP_ROOM = ('Linoleum', 'Anstrich', 'Abhangdecke', 'Holz')
REST_ROOM = ('Teppich', 'Anstrich', 'Abhangdecke', 'Holz')
WARDROBE = ('Kautschuk', 'Anstrich', 'Abhangdecke', 'Holz')
WET = ('Fliesen', 'Wandfliesen', 'Putz', '—')
KITCHEN = ('Fliesen', 'Wandfliesen', 'Putz', 'Fliesensockel')
TILED = ('Fliesen', 'Anstrich', 'Putz', 'Fliesensockel')
HALL = ('Fliesen', 'Anstrich', 'Abhangdecke', 'Fliesensockel')
OFFICE = ('Teppich', 'Anstrich', 'Abhangdecke', 'Holz')
LINO = ('Linoleum', 'Anstrich', 'Abhangdecke', 'Holz')
LINO_PLAIN = ('Linoleum', 'Anstrich', 'Putz', 'Holz')
RUBBER = ('Kautschuk', 'Anstrich', 'Abhangdecke', 'Holz')
RUBBER_PLAIN = ('Kautschuk', 'Anstrich', 'Putz', 'Holz')
# „Sichtbeton" is not in the vocabulary on purpose: it produces no ceiling
# position, which is right — nobody paints an exposed concrete soffit here.
CELLAR = ('Estrich', 'Anstrich', 'Sichtbeton', '—')

# --------------------------------------------------------------------------
# Doors of the ground floor (the door list covers EG only, on purpose).
# id, from, to, width, height, type, material, fire rating, product, note
# --------------------------------------------------------------------------
STD = ('0,885', '2,01')
WIDE = ('1,01', '2,135')
WIDER = ('1,135', '2,135')
WC_DOOR = ('0,76', '2,01')
GARDEN = ('1,26', '2,26')

DOORS = [
    ('T0.01', '0.01', '', '2,20', '2,10', 'Außentür', 'Aluminium', '', 'Musterwerk AT 70', 'Haupteingang, außen'),
    ('T0.02', '0.01', '0.02', *WIDER, 'Innentür', 'Holz', '', 'Musterwerk TB 40', ''),
    ('T0.03', '0.02', '0.03', *STD, 'Innentür', 'Holz', '', 'Musterwerk TB 40', ''),
    ('T0.04', '0.02', '0.04', *STD, 'Innentür', 'Holz', '', 'Musterwerk TB 40', ''),
    ('T0.05', '0.02', '0.05', *STD, 'Innentür', 'Holz', '', 'Musterwerk TB 40', ''),
    ('T0.06', '0.02', '0.06', *STD, 'Innentür', 'Holz', '', 'Musterwerk TB 40', ''),
    ('T0.07', '0.02', '0.10', *WIDER, 'Rauchschutztür', 'Stahl', 'T30-RS', '', 'selbstschließend'),
    ('T0.08', '0.02', '0.T1', *WIDE, 'Brandschutztür', 'Stahl', 'T30-RS', '', ''),
    ('T0.09', '0.02', '0.07', *WC_DOOR, 'Innentür', 'Holz', '', '', 'feuchtraumgeeignet'),
    ('T0.10', '0.02', '0.08', *WC_DOOR, 'Innentür', 'Holz', '', '', 'feuchtraumgeeignet'),
    ('T0.11', '0.02', '0.09', *WIDE, 'Innentür', 'Holz', '', '', 'barrierefrei'),
    ('T0.12', '0.02', '0.14', *WIDER, 'Innentür', 'Holz', '', '', ''),
    ('T0.13', '0.14', '0.11', *WIDE, 'Innentür', 'Holz', '', '', 'Ausgabe'),
    ('T0.14', '0.11', '0.12', *STD, 'Innentür', 'Holz', '', '', ''),
    ('T0.15', '0.11', '0.13', *STD, 'Innentür', 'Holz', '', '', ''),
    ('T0.16', '0.10', '0.15', *WIDER, 'Innentür', 'Holz', '', '', ''),
    ('T0.17', '0.15', '0.16', '1,26', '2,135', 'Innentür', 'Holz', '', '', 'zweiflügelig'),
    ('T0.18', '0.10', '0.17', *WC_DOOR, 'Innentür', 'Holz', '', '', ''),
    # Deliberate defect: the same number twice. The second one is real — it
    # is the corridor's door into the stairwell — and must not be dropped.
    ('T0.18', '0.10', '0.T1', *WIDE, 'Brandschutztür', 'Stahl', 'T30-RS', '', 'Nummer doppelt vergeben'),
    ('T0.19', '0.02', '0.18', *STD, 'Innentür', 'Holz', '', '', ''),
    ('T0.20', '0.02', '0.19', *STD, 'Innentür', 'Holz', '', '', ''),
    ('T0.90', '0.14', '', *GARDEN, 'Fenstertür', 'Holz-Alu', '', '', 'Garten, Gegenseite außen'),
    ('T0.91', '0.15', '', *GARDEN, 'Fenstertür', 'Holz-Alu', '', '', 'Garten, Gegenseite außen'),
    # Deliberate defect: a room the room book does not have.
    ('T0.92', '0.15', '0.99', *STD, 'Innentür', 'Holz', '', '', 'Abstellraum außen, nicht im Raumbuch'),
]

GROUPS_EG = [2, 3, 4, 5]
for g in GROUPS_EG:
    p = f'0.{g}'
    width_rest = '' if g == 5 else '0,885'  # deliberate defect: width missing
    DOORS += [
        (f'T0.{g}1', '0.10', f'{p}4', *WIDE, 'Innentür', 'Holz', '', 'Musterwerk TB 40', 'Garderobe'),
        (f'T0.{g}2', f'{p}4', f'{p}1', *WIDE, 'Innentür', 'Holz', '', 'Musterwerk TB 40', 'Klemmschutz'),
        (f'T0.{g}3', f'{p}1', f'{p}2', *STD, 'Innentür', 'Holz', '', 'Musterwerk TB 40', 'Klemmschutz'),
        (f'T0.{g}4', f'{p}1', f'{p}3', width_rest, '2,01', 'Innentür', 'Holz', '', 'Musterwerk TB 40',
         'Breite fehlt in der Quelle' if g == 5 else 'Klemmschutz'),
        (f'T0.{g}5', f'{p}1', f'{p}5', *STD, 'Innentür', 'Holz', '', '', 'feuchtraumgeeignet'),
        (f'T0.{g}6', f'{p}5', f'{p}6', *WC_DOOR, 'Innentür', 'Holz', '', '', 'feuchtraumgeeignet'),
        (f'T0.{g}7', f'{p}1', '', *GARDEN, 'Fenstertür', 'Holz-Alu', '', '', 'Garten, Gegenseite außen'),
    ]


def door_area(width, height):
    return r2(dec(width.replace(',', '.')) * dec(height.replace(',', '.')))


def doors_text(room):
    """The room book's door entries, derived from the door list."""
    areas = []
    for door in DOORS:
        if room in (door[1], door[2]):
            width = door[3] if door[3] != '' else '0,885'  # the room book knows it
            areas.append(door_area(width, door[4]))
    return areas


def openings_text(door_areas, windows):
    """`T 2,16; T 1,78 ×3; F 4,32 ×2` — grouped like a human writes it."""
    parts = []
    seen = []
    for area in door_areas:
        if area not in seen:
            seen.append(area)
    for area in seen:
        n = door_areas.count(area)
        parts.append(f'T {de(area)}' + (f' ×{n}' if n > 1 else ''))
    if windows:
        parts.append(windows)
    return '; '.join(parts)


# --------------------------------------------------------------------------
# Rooms. nr, name, storey, width, depth, height, finishes, windows / openings,
# usage, note. Areas and perimeters are computed from the rectangle so every
# number can be checked by hand.
# --------------------------------------------------------------------------
ROOMS = []


def room(nr, name, storey, w, d, h, finishes, openings, usage, note=''):
    ROOMS.append(dict(nr=nr, name=name, storey=storey, w=w, d=d, h=h,
                      finishes=finishes, openings=openings, usage=usage, note=note))


# UG — no door list here; the room book counts the doors itself.
UG = 'UG'
room('U.01', 'Flur UG', UG, 18.00, 1.80, '2,60', CELLAR, 'T 1,78 ×9; T 2,16 ×4', 'Verkehrsfläche')
room('U.02', 'Heizung', UG, 5.20, 4.00, '2,80', CELLAR, 'T 2,16', 'Technik', 'Nutzestrich versiegelt')
room('U.03', 'Hausanschlussraum', UG, 3.00, 2.40, '2,60', CELLAR, 'T 2,16', 'Technik')
room('U.04', 'Elektro', UG, 2.80, 2.40, '2,60', CELLAR, 'T 2,16', 'Technik')
room('U.05', 'Lager 1', UG, 4.00, 3.20, '2,60', CELLAR, 'T 1,78', 'Lager')
room('U.06', 'Lager 2', UG, 4.00, 3.20, '2,60', CELLAR, 'T 1,78', 'Lager')
room('U.07', 'Lager 3', UG, 3.60, 3.20, '2,60', CELLAR, 'T 1,78', 'Lager')
room('U.08', 'Lager 4', UG, 3.60, 3.20, '2,60', CELLAR, 'T 1,78', 'Lager')
room('U.09', 'Kinderwagenraum', UG, 5.00, 3.60, '2,60', TILED, 'T 2,42', 'Lager')
room('U.10', 'Waschküche', UG, 3.80, 3.00, '2,60', WET, 'T 1,78; F 0,48', 'Sanitär')
room('U.11', 'Putzmittelraum UG', UG, 2.00, 1.60, '2,60', TILED, 'T 1,78', 'Nebenraum')
room('U.12', 'Umkleide Personal Damen', UG, 3.40, 2.60, '2,60', TILED, 'T 1,78', 'Sanitär')
room('U.13', 'Umkleide Personal Herren', UG, 3.40, 2.40, '2,60', TILED, 'T 1,78', 'Sanitär')
room('U.14', 'Dusche Personal', UG, 2.40, 2.00, '2,60', WET, 'T 1,53', 'Sanitär')
room('U.15', 'Werkraum', UG, 6.00, 4.20, '2,60', LINO_PLAIN, 'T 2,16; F 0,96 ×2', 'Werkraum')
room('U.16', 'Archiv', UG, 4.80, 3.60, '2,60', LINO_PLAIN, 'T 1,78', 'Archiv')
room('U.17', 'Abstellraum Außenspielgeräte', UG, 5.40, 3.00, '2,60', CELLAR, 'T 4,62', 'Lager')
room('U.18', 'Technik Sanitär', UG, 3.20, 2.40, '2,60', CELLAR, 'T 2,16', 'Technik')
room('U.T1', 'Treppenhaus UG', UG, 5.60, 2.80, '2,60', TILED, 'T 2,16', 'Verkehrsfläche')

# EG — openings come from the door list plus the windows written here.
EG = 'EG'
eg = []


def eg_room(nr, name, w, d, h, finishes, windows, usage, note=''):
    eg.append((nr, name, w, d, h, finishes, windows, usage, note))


eg_room('0.01', 'Windfang', 2.40, 2.00, '3,00', ('Fliesen', 'Anstrich', 'Putz', 'Fliesensockel'), 'F 3,60 ×2', 'Verkehrsfläche')
eg_room('0.02', 'Eingangshalle', 8.40, 5.60, '3,00', HALL, 'F 3,60 ×2', 'Verkehrsfläche')
eg_room('0.03', 'Elternwarteraum', 4.20, 3.10, '3,00', LINO, 'F 2,16', 'Aufenthalt')
eg_room('0.04', 'Büro Leitung', 4.20, 3.80, '3,00', OFFICE, 'F 2,16 ×2', 'Büro')
eg_room('0.05', 'Büro Stellvertretung', 3.60, 3.80, '3,00', OFFICE, 'F 2,16', 'Büro')
eg_room('0.06', 'Personalraum', 5.40, 4.20, '3,00', LINO, 'F 2,16 ×2', 'Aufenthalt')
eg_room('0.07', 'WC Personal Damen', 2.10, 1.80, '2,60', WET, 'F 0,48', 'Sanitär')
eg_room('0.08', 'WC Personal Herren', 2.10, 1.80, '2,60', WET, 'F 0,48', 'Sanitär')
eg_room('0.09', 'WC barrierefrei', 2.40, 2.20, '2,60', WET, '', 'Sanitär')
eg_room('0.10', 'Flur Gruppen', 24.00, 2.40, '3,00', RUBBER, 'F 3,60', 'Verkehrsfläche')
eg_room('0.11', 'Küche', 6.20, 4.80, '2,80', KITCHEN, 'F 2,16 ×2', 'Küche')
eg_room('0.12', 'Spülküche', 3.20, 2.60, '2,80', KITCHEN, 'F 1,20', 'Küche')
eg_room('0.13', 'Lager Küche', 2.60, 2.00, '2,80', TILED, '', 'Lager')
eg_room('0.14', 'Speiseraum', 8.00, 6.20, '3,00', LINO, 'F 4,32 ×3', 'Aufenthalt')
eg_room('0.15', 'Mehrzweckraum', 12.00, 8.50, '3,50', RUBBER, 'F 4,32 ×4', 'Bewegung')
eg_room('0.16', 'Geräteraum', 4.00, 3.00, '3,50', RUBBER_PLAIN, '', 'Lager')
eg_room('0.17', 'Putzmittelraum', 1.40, 0.95, '2,80', TILED, '', 'Nebenraum')
eg_room('0.18', 'Hausmeister', 3.20, 2.80, '3,00', LINO, 'F 1,20', 'Büro')
eg_room('0.19', 'Erste Hilfe', 3.00, 2.80, '3,00', LINO, 'F 1,20', 'Nebenraum')
for g in GROUPS_EG:
    p = f'0.{g}'
    wide = 7.60 if g >= 4 else 7.20
    eg_room(f'{p}1', 'Gruppenraum', wide, 6.50, '3,00', GROUP_ROOM, 'F 4,32 ×2', 'Gruppe', f'Gruppe {g - 1}')
    eg_room(f'{p}2', 'Nebenraum', 4.00, 3.50, '3,00', GROUP_ROOM, 'F 2,16', 'Gruppe', f'Gruppe {g - 1}')
    eg_room(f'{p}3', 'Ruheraum', 5.00, 4.00, '3,00', REST_ROOM, 'F 2,16', 'Gruppe', f'Gruppe {g - 1}')
    eg_room(f'{p}4', 'Garderobe', 4.50, 2.40, '3,00', WARDROBE, '', 'Gruppe', f'Gruppe {g - 1}')
    eg_room(f'{p}5', 'Waschraum Kinder', 4.20, 3.60, '2,60', WET, 'F 1,20', 'Sanitär', f'Gruppe {g - 1}')
    eg_room(f'{p}6', 'Wickelraum', 2.60, 2.40, '2,60', WET, '', 'Sanitär', f'Gruppe {g - 1}')
eg_room('0.T1', 'Treppenhaus', 5.60, 2.80, '', TILED, 'F 3,60', 'Verkehrsfläche', 'LH über alle Geschosse, siehe Schnitt')

for nr, name, w, d, h, finishes, windows, usage, note in eg:
    areas = doors_text(nr)
    if nr == '0.10':
        # Deliberate defect: the room book counts one door fewer than the door
        # list. Reported by the reconciliation, resolved by nobody.
        areas = areas[:-1]
    room(nr, name, EG, w, d, h, finishes, openings_text(areas, windows), usage, note)

# 1. OG — five groups and the shared rooms.
OG = '1. OG'
room('1.01', 'Flur OG', OG, 24.00, 2.40, '2,80', RUBBER, 'T 2,16 ×14; F 3,60', 'Verkehrsfläche')
room('1.02', 'Personalraum OG', OG, 4.80, 4.20, '2,80', LINO, 'T 1,78; F 2,16 ×2', 'Aufenthalt')
room('1.03', 'Bibliothek', OG, 5.20, 4.40, '2,80', OFFICE, 'T 1,78; F 2,16 ×2', 'Aufenthalt')
room('1.04', 'Atelier', OG, 6.40, 5.00, '2,80', LINO_PLAIN, 'T 2,16; F 4,32 ×2', 'Werkraum')
room('1.05', 'Musikraum', OG, 5.60, 4.60, '2,80', LINO, 'T 2,16; F 4,32', 'Aufenthalt')
room('1.06', 'Therapieraum', OG, 4.20, 3.60, '2,80', OFFICE, 'T 1,78; F 2,16', 'Aufenthalt')
room('1.07', 'Büro Fachberatung', OG, 3.60, 3.40, '2,80', OFFICE, 'T 1,78; F 2,16', 'Büro')
room('1.08', 'WC Personal OG', OG, 2.10, 1.80, '2,60', WET, 'T 1,53; F 0,48', 'Sanitär')
room('1.09', 'Putzmittelraum OG', OG, 1.80, 1.40, '2,80', TILED, 'T 1,53', 'Nebenraum')
room('1.10', 'Lager OG', OG, 3.20, 2.40, '2,80', LINO_PLAIN, 'T 1,78', 'Lager')
room('1.11', 'Teeküche', OG, 3.00, 2.40, '2,80', KITCHEN, 'T 1,78; F 1,20', 'Küche')
room('1.12', 'Elternraum', OG, 4.40, 3.60, '2,80', LINO, 'T 1,78; F 2,16', 'Aufenthalt')
for g in [2, 3, 4, 5, 6]:
    p = f'1.{g}'
    room(f'{p}1', 'Gruppenraum', OG, 7.20, 6.50, '2,80', GROUP_ROOM, 'T 2,16 ×2; T 1,78 ×3; F 4,32 ×3', 'Gruppe', f'Gruppe {g + 3}')
    room(f'{p}2', 'Nebenraum', OG, 4.00, 3.50, '2,80', GROUP_ROOM, 'T 1,78; F 2,16', 'Gruppe', f'Gruppe {g + 3}')
    room(f'{p}3', 'Ruheraum', OG, 5.00, 4.00, '2,80', REST_ROOM, 'T 1,78; F 2,16', 'Gruppe', f'Gruppe {g + 3}')
    room(f'{p}4', 'Garderobe', OG, 4.50, 2.40, '2,80', WARDROBE, 'T 2,16 ×2', 'Gruppe', f'Gruppe {g + 3}')
    room(f'{p}5', 'Waschraum Kinder', OG, 4.20, 3.60, '2,60', WET, 'T 1,78; T 1,53; F 1,20', 'Sanitär', f'Gruppe {g + 3}')
    room(f'{p}6', 'Wickelraum', OG, 2.60, 2.40, '2,60', WET, 'T 1,53', 'Sanitär', f'Gruppe {g + 3}')
room('1.T1', 'Treppenhaus OG', OG, 5.60, 2.80, '2,95', TILED, 'T 2,16 ×2; F 3,60', 'Verkehrsfläche')

# 2. OG — the attic storey, lower and with one room under the roof slope.
DG = '2. OG'
room('2.01', 'Flur DG', DG, 14.00, 2.00, '2,50', LINO_PLAIN, 'T 1,78 ×8; T 2,16 ×2', 'Verkehrsfläche')
room('2.02', 'Fortbildung', DG, 7.20, 5.40, '2,50', LINO, 'T 2,16; F 2,16 ×3', 'Besprechung')
room('2.03', 'Personalraum DG', DG, 4.40, 3.80, '2,50', LINO, 'T 1,78; F 2,16', 'Aufenthalt')
room('2.04', 'Büro Verwaltung', DG, 3.80, 3.40, '2,50', OFFICE, 'T 1,78; F 2,16', 'Büro')
room('2.05', 'Büro Träger', DG, 3.80, 3.40, '2,50', OFFICE, 'T 1,78; F 2,16', 'Büro')
room('2.06', 'Technik Lüftung', DG, 6.00, 4.40, '2,80', CELLAR, 'T 2,16', 'Technik')
room('2.07', 'WC DG', DG, 2.10, 1.80, '2,50', WET, 'T 1,53', 'Sanitär')
room('2.08', 'Lager DG', DG, 3.60, 2.80, '2,50', LINO_PLAIN, 'T 1,78', 'Lager')
room('2.09', 'Archiv DG', DG, 4.00, 3.20, '2,50', LINO_PLAIN, 'T 1,78', 'Archiv')
room('2.10', 'Abstellraum Dachschräge', DG, 6.00, 3.00, '', ('Estrich', 'Anstrich', 'Putz', '—'), 'T 1,78', 'Lager', 'Dachschräge, Höhe siehe Schnitt')
room('2.T1', 'Treppenhaus DG', DG, 5.60, 2.80, '2,50', TILED, 'T 2,16', 'Verkehrsfläche')


def area(r):
    return r2(dec(r['w']) * dec(r['d']))


def perimeter(r):
    return r2(2 * (dec(r['w']) + dec(r['d'])))


def row_of(r):
    floor, wall, ceiling, skirting = r['finishes']
    return [r['nr'], r['name'], r['storey'], de(area(r)), de(perimeter(r)), r['h'],
            floor, wall, ceiling, skirting, r['openings'], r['usage'], r['note']]


ROWS = [row_of(r) for r in ROOMS]

PLAIN = ['Raum-Nr.', 'Raumbezeichnung', 'Geschoss', 'NRF [m²]', 'Umfang [m]', 'LRH [m]',
         'Belag Boden', 'Belag Wand', 'Belag Decke', 'Sockel', 'Öffnungen', 'Nutzungsart', 'Bemerkung']

ENGLISH = ['Room Number', 'Room Name', 'Storey', 'Net Area [m2]', 'Perimeter [m]', 'Clear Height [m]',
           'Floor Covering', 'Wall Covering', 'Ceiling Covering', 'Skirting', 'Openings',
           'Category', 'Comment']

# How another office abbreviates.
TERSE = ['Nr.', 'Bez', 'Gesch', 'NRF', 'Umf', 'LRH',
         'OB-Boden', 'OB-Wand', 'OB-Decke', 'Fußleiste', 'T/F', 'Nutzung', 'Anm.']


def write_csv(name, header, rows, delimiter=';', encoding='utf-8-sig', preamble=None, footer=None):
    path = os.path.join(OUT, name)
    with io.open(path, 'w', encoding=encoding, newline='') as handle:
        writer = csv.writer(handle, delimiter=delimiter, quoting=csv.QUOTE_MINIMAL,
                            lineterminator='\r\n')
        for line in preamble or []:
            writer.writerow(line)
        writer.writerow(header)
        for row in rows:
            writer.writerow(row)
        for line in footer or []:
            writer.writerow(line)
    print('  %-46s %6d B' % (name, os.path.getsize(path)))


def numeric(row):
    row = list(row)
    for index in (3, 4, 5):
        if row[index]:
            row[index] = float(row[index].replace(',', '.'))
    return row


def write_xlsx(name, header, rows, preamble=None, footer=None, sheet='Raumbuch', merges=None,
               header_rows=None):
    book = Workbook()
    ws = book.active
    ws.title = sheet
    for line in preamble or []:
        ws.append(line)
    for line in header_rows or []:
        ws.append(line)
        for cell in ws[ws.max_row]:
            cell.font = Font(bold=True)
    ws.append(header)
    for cell in ws[ws.max_row]:
        cell.font = Font(bold=True)
    first_data = ws.max_row + 1
    for row in rows:
        ws.append(numeric(row))
    for line in footer or []:
        ws.append(line)
    ws.freeze_panes = ws.cell(row=first_data, column=1)
    for merge in (merges or []):
        ws.merge_cells(merge)
    path = os.path.join(OUT, name)
    book.save(path)
    print('  %-46s %6d B' % (name, os.path.getsize(path)))


print('Raumlisten Kita Sonnenhof (%d Räume):' % len(ROWS))
write_csv('Raumliste_Sonnenhof.csv', PLAIN, ROWS)
write_xlsx('Raumliste_Sonnenhof.xlsx', PLAIN, ROWS)
write_xlsx('Raumliste_Sonnenhof_englisch.xlsx', ENGLISH, ROWS, sheet='Rooms')


def dot(text):
    """English number text: 46.80 — what an English export writes."""
    return text.replace(',', '.')


def english_row(row):
    row = list(row)
    for index in (3, 4, 5):
        row[index] = dot(row[index])
    row[10] = dot(row[10]).replace('×', 'x')
    return row


write_csv('Raumliste_Sonnenhof_englisch_punkt.csv', ENGLISH, [english_row(r) for r in ROWS],
          delimiter=',', encoding='utf-8')


def with_units(row):
    row = list(row)
    row[3] = f'{row[3]} m²' if row[3] else ''
    row[4] = f'{row[4]} m' if row[4] else ''
    row[5] = f'{row[5]} m' if row[5] else ''
    if row[0] == '0.03':
        row[3] = 'ca. ' + row[3]  # deliberate: an approximation, not a number
    if row[0] == '0.06':
        row[10] = row[10].replace('F 2,16 ×2', 'F 2,16 m² ×2')  # deliberate: unit inside the openings
    return row


write_csv('Raumliste_Sonnenhof_einheiten.csv', PLAIN, [with_units(r) for r in ROWS])

PREAMBLE = [
    ['Kita Sonnenhof — Raumbuch (fiktiv)'],
    ['Bauherr: Gemeinde Musterstadt (fiktiv)'],
    ['Planstand 12.10.2026, Index C'],
    ['Alle Flächen in m², Höhen in m'],
    [],
]
total = sum(area(r) for r in ROOMS)
FOOTER = [[], ['Summe NRF', '', '', de(total), '', '', '', '', '', '', '', '', '']]
write_csv('Raumliste_Sonnenhof_kopfblock.csv', TERSE, ROWS, preamble=PREAMBLE, footer=FOOTER)
write_xlsx('Raumliste_Sonnenhof_kopfblock.xlsx', TERSE, ROWS, preamble=PREAMBLE,
           footer=[[], ['Summe NRF', '', '', float(total)]])

# Two header rows, the upper one merged into blocks, and the notes column and
# the storey column merged down over each block of rooms — the way a room book
# is formatted for printing.
upper = ['Raum', '', '', 'Maße', '', '', 'Oberflächen', '', '', '', 'Abzüge', 'Nutzung', '']
merged_rows = [list(r) for r in ROWS]
merges = ['A1:C1', 'D1:F1', 'G1:J1']
data_start = 3  # row 1: upper header, row 2: header
spans = {}
for index, r in enumerate(ROOMS):
    key = r['note'] if r['note'].startswith('Gruppe') else None
    if key:
        spans.setdefault(key, []).append(index)
for key, indices in spans.items():
    for index in indices[1:]:
        merged_rows[index][12] = ''
    merges.append('M%d:M%d' % (data_start + indices[0], data_start + indices[-1]))
storey_spans = {}
for index, r in enumerate(ROOMS):
    storey_spans.setdefault(r['storey'], []).append(index)
for storey, indices in storey_spans.items():
    for index in indices[1:]:
        merged_rows[index][2] = ''
    merges.append('C%d:C%d' % (data_start + indices[0], data_start + indices[-1]))
write_xlsx('Raumliste_Sonnenhof_verbundene_zellen.xlsx', PLAIN, merged_rows, merges=merges,
           header_rows=[upper])


def missing_heights(row):
    row = list(row)
    replace = {'0.04': '', '0.21': 's. Schnitt', '1.03': 'variabel', '2.02': '0,00', '1.T1': '?'}
    if row[0] in replace:
        row[5] = replace[row[0]]
    return row


write_csv('Raumliste_Sonnenhof_hoehe_fehlt.csv', PLAIN, [missing_heights(r) for r in ROWS])


def duplicated(rows):
    out = []
    for row in rows:
        out.append(row)
        if row[0] == '0.24':
            out.append(['0.24', 'Garderobe Erweiterung', 'EG', '6,00', '10,00', '3,00',
                        'Kautschuk', 'Anstrich', 'Abhangdecke', 'Holz', 'T 2,16', 'Gruppe', 'Gruppe 1, Anbau'])
        if row[0] == '1.10':
            out.append(['1.10', 'Lager OG Nord', '1. OG', '4,80', '8,80', '2,80',
                        'Linoleum', 'Anstrich', 'Putz', 'Holz', 'T 1,78', 'Lager', ''])
    return out


write_csv('Raumliste_Sonnenhof_doppelt.csv', PLAIN, duplicated(ROWS))

RENAMED = list(PLAIN)
RENAMED[3] = 'NGF netto [m²]'
write_csv('Raumliste_Sonnenhof_spalte_umbenannt.csv', RENAMED, ROWS)

write_csv('Raumliste_Sonnenhof_windows1252.csv', PLAIN, ROWS, encoding='cp1252')

# ---- revision 2: one area changed, one room added, one removed ------------
REVISION = []
for r in ROOMS:
    if r['nr'] == '2.09':
        continue  # removed: the attic archive was dropped
    r2_ = dict(r)
    if r['nr'] == '0.21':
        r2_['w'] = 7.40  # Gruppenraum 1 grows: 7,20 → 7,40 m
    if r['nr'] == '1.04':
        r2_['d'] = 5.40  # Atelier grows: 5,00 → 5,40 m
    REVISION.append(r2_)
    if r['nr'] == '0.19':
        REVISION.append(dict(nr='0.60', name='Abstellraum Kinderwagen', storey=EG, w=3.40, d=2.60,
                             h='3,00', finishes=LINO, openings='T 2,42', usage='Lager',
                             note='neu in Index D'))
write_csv('Raumliste_Sonnenhof_Stand2.csv', PLAIN, [row_of(r) for r in REVISION])

# --------------------------------------------------------------------------
# Door list (EG only), in metres — and the same list in millimetres.
# --------------------------------------------------------------------------
DOOR_HEADER = ['Tür-Nr.', 'Geschoss', 'von Raum', 'nach Raum', 'Typ', 'Material',
               'Breite [m]', 'Höhe [m]', 'Feuerschutz', 'Fabrikat', 'Bemerkung']


def door_row(door, mm=False):
    did, a, b, width, height, typ, material, fire, product, note = door

    def conv(v):
        if not mm or v == '':
            return v
        return str(int(r2(dec(v.replace(',', '.')) * 1000)))

    return [did, 'EG', a, b, typ, material, conv(width), conv(height), fire, product, note]


print('Weitere Listen:')
write_csv('Tuerliste_Sonnenhof_EG.csv', DOOR_HEADER, [door_row(d) for d in DOORS])
MM_HEADER = list(DOOR_HEADER)
MM_HEADER[6] = 'Breite [mm]'
MM_HEADER[7] = 'Höhe [mm]'
write_csv('Tuerliste_Sonnenhof_EG_mm.csv', MM_HEADER, [door_row(d, mm=True) for d in DOORS])

FIXTURE_HEADER = ['Nr.', 'Art', 'Raum', 'Bauteil', 'Anzahl', 'Fläche [m²]', 'Bemerkung']
FIXTURES = [
    ['E01', 'Bodeneinlauf', '0.25', 'Boden', '1', '0,04', 'Waschraum Gruppe 1'],
    ['E02', 'Bodeneinlauf', '0.35', 'Boden', '1', '0,04', 'Waschraum Gruppe 2'],
    ['E03', 'Bodeneinlauf', '0.45', 'Boden', '1', '0,04', 'Waschraum Gruppe 3'],
    ['E04', 'Bodeneinlauf', '0.55', 'Boden', '1', '0,04', 'Waschraum Gruppe 4'],
    ['E05', 'Bodenrinne', '0.11', 'Boden', '1', '0,36', 'Küche, vor der Kochzeile'],
    ['E06', 'Bodeneinlauf', '0.12', 'Boden', '2', '0,04', 'Spülküche'],
    ['E07', 'Revisionsklappe', '0.10', 'Decke', '3', '0,36', 'Flur, Zugang Lüftung'],
    ['E08', 'Revisionsklappe', '0.02', 'Unterdecke', '1', '0,36', 'Halle'],
    ['E09', 'Lüftungsgitter', '0.15', 'Wand', '4', '0,12', 'Mehrzweckraum, Zuluft'],
    ['E10', 'Heizkörpernische', '0.21', 'Brüstung', '2', '', 'Bauteil absichtlich unklar'],
    ['E11', 'Bodeneinlauf', '', 'Boden', '1', '0,04', 'Raum fehlt in der Quelle'],
    ['E12', 'Revisionsklappe', '0.99', 'Decke', '1', '0,36', 'Raum gibt es nicht'],
    ['E13', 'Bodentank Elektro', '0.15', 'Fußboden', '', '0,09', 'Anzahl nicht eingetragen'],
]
write_csv('Einbauten_Sonnenhof_EG.csv', FIXTURE_HEADER, FIXTURES)

# --------------------------------------------------------------------------
# Wall list for the Mengenfächer: thickness only in the designation.
# --------------------------------------------------------------------------
WALL_HEADER = ['Bauteil', 'Bezeichnung', 'Geschoss', 'Wandfläche m²', 'Schalung m²',
               'Anschluss oben m', 'Schalqualität innen', 'Schalqualität außen', 'Bemerkung']
WALLS = [
    ['W-U01', 'STB-Wand 30', 'UG', '46,80', '93,60', '18,00', 'SB2', 'SB1', 'Außenwand UG, WU'],
    ['W-U02', 'STB-Wand 30', 'UG', '41,60', '83,20', '16,00', 'SB2', 'SB1', 'Außenwand UG, WU'],
    ['W-U03', 'STB-Wand 30', 'UG', '46,80', '93,60', '18,00', 'SB2', 'SB1', 'Außenwand UG, WU'],
    ['W-U04', 'STB-Wand 30', 'UG', '41,60', '83,20', '16,00', 'SB2', 'SB1', 'Außenwand UG, WU'],
    ['W-U05', 'STB-Wand 25', 'UG', '28,60', '57,20', '11,00', 'SB2', 'SB2', ''],
    ['W-U06', 'STB-Wand 25', 'UG', '23,40', '46,80', '9,00', 'SB2', 'SB2', ''],
    ['W-U07', 'STB-Wand 25', 'UG', '15,60', '31,20', '6,00', 'SB2', 'SB2', ''],
    ['W-U08', 'STB-Wand 25', 'UG', '12,48', '', '4,80', 'SB2', 'SB2', 'Schalung fehlt noch'],
    ['W-E01', 'KS-Wand 17,5', 'EG', '72,00', '', '24,00', '', '', 'Mauerwerk, keine Schalung'],
    ['W-E02', 'KS-Wand 17,5', 'EG', '19,50', '', '6,50', '', '', 'Mauerwerk, keine Schalung'],
    ['W-E03', 'KS-Wand 17,5', 'EG', '19,50', '', '6,50', '', '', 'Mauerwerk, keine Schalung'],
    ['W-E04', 'KS-Wand 17,5', 'EG', '12,60', '', '4,20', '', '', 'Mauerwerk, keine Schalung'],
    ['W-E05', 'KS-Wand 24', 'EG', '25,20', '', '8,40', '', '', 'Mauerwerk, tragend'],
    ['W-E06', 'KS-Wand 24', 'EG', '25,20', '', '8,40', '', '', 'Mauerwerk, tragend'],
    ['W-E07', 'STB-Wand d=20 cm', 'EG', '16,80', '33,60', '5,60', 'SB3', 'SB2', 'Treppenhaus'],
    ['W-E08', 'STB-Wand d=20 cm', 'EG', '8,40', '16,80', '2,80', 'SB3', 'SB2', 'Treppenhaus'],
    ['W-O01', 'KS-Wand 17,5', '1. OG', '67,20', '', '24,00', '', '', 'Mauerwerk, keine Schalung'],
    ['W-O02', 'KS-Wand 17,5', '1. OG', '18,20', '', '6,50', '', '', 'Mauerwerk, keine Schalung'],
    ['W-O03', 'Leichtbauwand Typ 3', '1. OG', '10,08', '', '3,60', '', '', 'Trockenbau'],
    ['W-O04', 'Leichtbauwand Typ 3', '1. OG', '', '', '3,60', '', '', 'Fläche fehlt noch'],
    ['W-D01', 'Attika', 'Dach', '14,40', '28,80', '24,00', 'SB2', 'SB2', 'Dicke siehe Detail'],
    ['W-D02', 'Attika', 'Dach', '8,40', '16,80', '14,00', 'SB2', 'SB2', ''],
]
write_csv('Wandliste_Sonnenhof_Rohbau.csv', WALL_HEADER, WALLS)

# --------------------------------------------------------------------------
# An office rule set: numbers and citations, never the wording of a clause.
# --------------------------------------------------------------------------
RULESET = {
    'meta': {
        'marker': 'lv-studio-Regelsatz',
        'version': 'gbn-regelsatz/1',
        'name': 'Eigener Standard Kita Sonnenhof (fiktiv)',
        'createdAt': '2026-10-12T08:00:00.000Z',
    },
    'entries': [
        # Confirmed by the sending office — the receiver still has to confirm.
        {'key': 'plasterMinOpening', 'value': 2.5, 'unit': 'm² je Öffnung', 'source': 'eigene',
         'reference': 'DIN 18350', 'confirmed': True},
        {'key': 'tileHeight', 'value': 2.2, 'unit': 'm', 'source': 'eigene',
         'reference': 'DIN 18352', 'confirmed': True},
        {'key': 'floorFixtureMinArea', 'value': 0.1, 'unit': 'm² je Einbau', 'source': 'eigene',
         'reference': 'DIN 18365', 'confirmed': False},
        # Deliberately not set: travels as „nobody said anything".
        {'key': 'skirtingFrameAllowance', 'value': None, 'unit': 'm je Tür', 'source': 'eigene',
         'confirmed': False},
        # Deliberate defect: a different unit. Must NOT be applied.
        {'key': 'paintMinOpening', 'value': 0.1, 'unit': 'm', 'source': 'eigene',
         'reference': 'DIN 18363', 'confirmed': True},
        # Deliberate defect: a rule this build does not have.
        {'key': 'wallpaperMinOpening', 'value': 1.0, 'unit': 'm² je Öffnung', 'source': 'eigene',
         'confirmed': False},
    ],
}
path = os.path.join(OUT, 'Eigener-Regelsatz_Sonnenhof.json')
with io.open(path, 'w', encoding='utf-8', newline='\n') as handle:
    handle.write(json.dumps(RULESET, ensure_ascii=False, indent=2) + '\n')
print('  %-46s %6d B' % (os.path.basename(path), os.path.getsize(path)))

# --------------------------------------------------------------------------
# A requirements document for the Bauteilvorgaben (structured lines + prose).
# --------------------------------------------------------------------------
REQUIREMENTS = """Bauteilvorgaben Tragwerk und Ausbau
Kita Sonnenhof (fiktiv), Stand 2026-10-12

1 Allgemeines
Die nachstehenden Angaben gelten zusammen mit der Ausführungsplanung.
Hinweis: Bei Widersprüchen ist die Bauleitung vor Ausführung zu informieren.

2 STB-Wand 30
Feuerwiderstand: REI 90
Betonoberfläche: SB2
Expositionsklasse XC4
Schallschutz R'w ≥ 55 dB
Die Außenwände im Untergeschoss sind wasserundurchlässig herzustellen.

3 STB-Wand 25
Feuerwiderstand: REI 60
Betonoberfläche: SB2

4 KS-Wand 17,5
Rohdichteklasse: 2,0
Schallschutz R'w ≥ 53 dB
Die Wände sind vollfugig zu vermauern.

5 Fenstertüren Garten
U-Wert ≤ 1,1 W/(m²K)
Einbruchhemmung: RC2
"""
path = os.path.join(OUT, 'Bauteilvorgaben_Sonnenhof_Tragwerk.txt')
with io.open(path, 'w', encoding='utf-8', newline='\n') as handle:
    handle.write(REQUIREMENTS)
print('  %-46s %6d B' % (os.path.basename(path), os.path.getsize(path)))

# --------------------------------------------------------------------------
# A small IFC4 excerpt, modelled in METRES (the Lindenhof sample is in mm).
# Hand-written, fictional, five spaces of Gruppe 1 plus one room upstairs.
# --------------------------------------------------------------------------
IFC = r"""ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('Modell_Sonnenhof_Ausschnitt.ifc','2026-10-12T00:00:00',('learnbymaking'),('LV-Studio'),'LV-Studio beispiele','LV-Studio','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#2=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#3=IFCUNITASSIGNMENT((#1,#2));
#4=IFCPROJECT('0Kita000000000000000001',$,'Kita Sonnenhof','Fiktives Modell, Ausschnitt',$,$,$,(#10),#3);
#10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,$,$);
#20=IFCBUILDING('0Kita000000000000000002',$,'Kita',$,$,$,$,$,.ELEMENT.,$,$,$);
#30=IFCBUILDINGSTOREY('0Kita000000000000000003',$,'EG','Erdgeschoss',$,$,$,$,.ELEMENT.,0.);
#31=IFCBUILDINGSTOREY('0Kita000000000000000004',$,'1. OG','Obergeschoss',$,$,$,$,.ELEMENT.,3.5);

#50=IFCCARTESIANPOINT((0.,0.,0.));
#51=IFCAXIS2PLACEMENT3D(#50,$,$);
#52=IFCLOCALPLACEMENT($,#51);
#60=IFCCARTESIANPOINT((0.,0.,0.));
#61=IFCAXIS2PLACEMENT3D(#60,$,$);
#62=IFCLOCALPLACEMENT(#52,#61);
#63=IFCCARTESIANPOINT((7.2,0.,0.));
#64=IFCAXIS2PLACEMENT3D(#63,$,$);
#65=IFCLOCALPLACEMENT(#52,#64);
#508=IFCDIRECTION((0.,0.,1.));

/* 0.23 Ruheraum: no base quantities, only its outline: a 5,00 x 4,00 m
   rectangle profile. Area 20,00 m2 and perimeter 18,00 m come from geometry,
   and the provenance must say so. */
#540=IFCCARTESIANPOINT((2.5,2.));
#541=IFCAXIS2PLACEMENT2D(#540,$);
#542=IFCRECTANGLEPROFILEDEF(.AREA.,'Ruheraum',#541,5.,4.);
#543=IFCEXTRUDEDAREASOLID(#542,$,#508,3.);
#544=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#543));
#545=IFCPRODUCTDEFINITIONSHAPE($,$,(#544));

#100=IFCSPACE('1Kita000000000000000021',$,'0.21','Gruppenraum',$,#62,$,'Gruppenraum',.ELEMENT.,.INTERNAL.,0.);
#101=IFCSPACE('1Kita000000000000000023',$,'0.23','Ruheraum',$,#65,#545,'Ruheraum',.ELEMENT.,.INTERNAL.,0.);
#102=IFCSPACE('1Kita000000000000000024',$,'0.24','Garderobe',$,$,$,'Garderobe',.ELEMENT.,.INTERNAL.,0.);
#103=IFCSPACE('1Kita000000000000000025',$,'0.25','Waschraum Kinder',$,$,$,'Waschraum Kinder',.ELEMENT.,.INTERNAL.,0.);
#104=IFCSPACE('1Kita000000000000000121',$,'1.21','Gruppenraum',$,$,$,'Gruppenraum',.ELEMENT.,.INTERNAL.,0.);

#40=IFCRELAGGREGATES('2Kita000000000000000001',$,'Building Container',$,#20,(#30,#31));
#41=IFCRELAGGREGATES('2Kita000000000000000002',$,'Storey EG',$,#30,(#100,#101,#102,#103));
#42=IFCRELAGGREGATES('2Kita000000000000000003',$,'Storey OG',$,#31,(#104));

#200=IFCQUANTITYAREA('NetFloorArea','Netto-Bodenflaeche',$,46.8,$);
#201=IFCQUANTITYLENGTH('GrossPerimeter','Umfang',$,27.4,$);
#202=IFCQUANTITYLENGTH('FinishCeilingHeight','Lichte Hoehe',$,3.,$);
#203=IFCELEMENTQUANTITY('3Kita000000000000000021',$,'Qto_SpaceBaseQuantities',$,$,(#200,#201,#202));
#204=IFCRELDEFINESBYPROPERTIES('4Kita000000000000000021',$,$,$,(#100),#203);

#210=IFCQUANTITYAREA('NetFloorArea','Netto-Bodenflaeche',$,10.8,$);
#211=IFCQUANTITYLENGTH('GrossPerimeter','Umfang',$,13.8,$);
#212=IFCQUANTITYLENGTH('FinishCeilingHeight','Lichte Hoehe',$,3.,$);
#213=IFCELEMENTQUANTITY('3Kita000000000000000024',$,'Qto_SpaceBaseQuantities',$,$,(#210,#211,#212));
#214=IFCRELDEFINESBYPROPERTIES('4Kita000000000000000024',$,$,$,(#102),#213);

#220=IFCQUANTITYAREA('NetFloorArea','Netto-Bodenflaeche',$,15.12,$);
#221=IFCQUANTITYLENGTH('GrossPerimeter','Umfang',$,15.6,$);
#222=IFCQUANTITYLENGTH('FinishCeilingHeight','Lichte Hoehe',$,2.6,$);
#223=IFCELEMENTQUANTITY('3Kita000000000000000025',$,'Qto_SpaceBaseQuantities',$,$,(#220,#221,#222));
#224=IFCRELDEFINESBYPROPERTIES('4Kita000000000000000025',$,$,$,(#103),#223);

#230=IFCQUANTITYAREA('NetFloorArea','Netto-Bodenflaeche',$,46.8,$);
#231=IFCQUANTITYLENGTH('GrossPerimeter','Umfang',$,27.4,$);
#232=IFCQUANTITYLENGTH('FinishCeilingHeight','Lichte Hoehe',$,2.8,$);
#233=IFCELEMENTQUANTITY('3Kita000000000000000121',$,'Qto_SpaceBaseQuantities',$,$,(#230,#231,#232));
#234=IFCRELDEFINESBYPROPERTIES('4Kita000000000000000121',$,$,$,(#104),#233);

#300=IFCPROPERTYSINGLEVALUE('FloorCovering',$,IFCLABEL('Linoleum'),$);
#301=IFCPROPERTYSINGLEVALUE('WallCovering',$,IFCLABEL('Anstrich'),$);
#302=IFCPROPERTYSINGLEVALUE('CeilingCovering',$,IFCLABEL('Abhangdecke'),$);
#303=IFCPROPERTYSINGLEVALUE('SkirtingBoard',$,IFCLABEL('Holz'),$);
#304=IFCPROPERTYSET('5Kita000000000000000021',$,'Pset_SpaceCoveringRequirements',$,(#300,#301,#302,#303));
#305=IFCRELDEFINESBYPROPERTIES('6Kita000000000000000021',$,$,$,(#100,#104),#304);

#310=IFCPROPERTYSINGLEVALUE('FloorCovering',$,IFCLABEL('Teppich'),$);
#311=IFCPROPERTYSINGLEVALUE('WallCovering',$,IFCLABEL('Anstrich'),$);
#312=IFCPROPERTYSINGLEVALUE('CeilingCovering',$,IFCLABEL('Abhangdecke'),$);
#313=IFCPROPERTYSINGLEVALUE('SkirtingBoard',$,IFCLABEL('Holz'),$);
#314=IFCPROPERTYSET('5Kita000000000000000023',$,'Pset_SpaceCoveringRequirements',$,(#310,#311,#312,#313));
#315=IFCRELDEFINESBYPROPERTIES('6Kita000000000000000023',$,$,$,(#101),#314);

#320=IFCPROPERTYSINGLEVALUE('FloorCovering',$,IFCLABEL('Kautschuk'),$);
#321=IFCPROPERTYSINGLEVALUE('WallCovering',$,IFCLABEL('Anstrich'),$);
#322=IFCPROPERTYSINGLEVALUE('CeilingCovering',$,IFCLABEL('Abhangdecke'),$);
#323=IFCPROPERTYSINGLEVALUE('SkirtingBoard',$,IFCLABEL('Holz'),$);
#324=IFCPROPERTYSET('5Kita000000000000000024',$,'Pset_SpaceCoveringRequirements',$,(#320,#321,#322,#323));
#325=IFCRELDEFINESBYPROPERTIES('6Kita000000000000000024',$,$,$,(#102),#324);

#330=IFCPROPERTYSINGLEVALUE('FloorCovering',$,IFCLABEL('Fliesen'),$);
#331=IFCPROPERTYSINGLEVALUE('WallCovering',$,IFCLABEL('Wandfliesen'),$);
#332=IFCPROPERTYSINGLEVALUE('CeilingCovering',$,IFCLABEL('Putz'),$);
#334=IFCPROPERTYSET('5Kita000000000000000025',$,'Pset_SpaceCoveringRequirements',$,(#330,#331,#332));
#335=IFCRELDEFINESBYPROPERTIES('6Kita000000000000000025',$,$,$,(#103),#334);

/* Openings. Widths and heights in metres. */
#400=IFCDOOR('7Kita000000000000000022',$,'T0.22',$,'Innent\X2\00FC\X0\r',$,$,'T0.22',2.135,1.01,.DOOR.,.SINGLE_SWING_LEFT.,$);
#401=IFCDOOR('7Kita000000000000000024',$,'T0.24',$,'Innent\X2\00FC\X0\r',$,$,'T0.24',2.01,0.885,.DOOR.,.SINGLE_SWING_LEFT.,$);
#402=IFCDOOR('7Kita000000000000000025',$,'T0.25',$,'Innent\X2\00FC\X0\r',$,$,'T0.25',2.01,0.885,.DOOR.,.SINGLE_SWING_LEFT.,$);
#403=IFCDOOR('7Kita000000000000000027',$,'T0.27',$,'Fenstert\X2\00FC\X0\r',$,$,'T0.27',2.26,1.26,.DOOR.,.SINGLE_SWING_LEFT.,$);
#404=IFCDOOR('7Kita000000000000000021',$,'T0.21',$,'Innent\X2\00FC\X0\r',$,$,'T0.21',2.135,1.01,.DOOR.,.SINGLE_SWING_LEFT.,$);
#405=IFCWINDOW('7Kita0000000000000002F1',$,'F0.21a',$,'Holz-Alu-Fenster',$,$,'F0.21a',1.8,2.4,.WINDOW.,.SINGLE_PANEL.,$);
#406=IFCWINDOW('7Kita0000000000000002F2',$,'F0.21b',$,'Holz-Alu-Fenster',$,$,'F0.21b',1.8,2.4,.WINDOW.,.SINGLE_PANEL.,$);
#43=IFCRELCONTAINEDINSPATIALSTRUCTURE('2Kita000000000000000004',$,'Storey Elements',$,(#400,#401,#402,#403,#404,#405,#406),#30);

/* T0.22 Garderobe <-> Gruppenraum, T0.24 Gruppenraum <-> Ruheraum,
   T0.25 Gruppenraum <-> Waschraum: one boundary per side, so both rooms are known.
   T0.27 and the windows: external, one room, complete.
   T0.21 Flur <-> Garderobe: the corridor is not in this excerpt, so only one
   internal boundary exists - the other side is unknown, not outside. */
#410=IFCRELSPACEBOUNDARY('8Kita000000000000000001',$,$,$,#102,#400,$,.PHYSICAL.,.INTERNAL.);
#411=IFCRELSPACEBOUNDARY('8Kita000000000000000002',$,$,$,#100,#400,$,.PHYSICAL.,.INTERNAL.);
#412=IFCRELSPACEBOUNDARY('8Kita000000000000000003',$,$,$,#100,#401,$,.PHYSICAL.,.INTERNAL.);
#413=IFCRELSPACEBOUNDARY('8Kita000000000000000004',$,$,$,#101,#401,$,.PHYSICAL.,.INTERNAL.);
#414=IFCRELSPACEBOUNDARY('8Kita000000000000000005',$,$,$,#100,#402,$,.PHYSICAL.,.INTERNAL.);
#415=IFCRELSPACEBOUNDARY('8Kita000000000000000006',$,$,$,#103,#402,$,.PHYSICAL.,.INTERNAL.);
#416=IFCRELSPACEBOUNDARY('8Kita000000000000000007',$,$,$,#100,#403,$,.PHYSICAL.,.EXTERNAL.);
#417=IFCRELSPACEBOUNDARY('8Kita000000000000000008',$,$,$,#102,#404,$,.PHYSICAL.,.INTERNAL.);
#418=IFCRELSPACEBOUNDARY('8Kita000000000000000009',$,$,$,#100,#405,$,.PHYSICAL.,.EXTERNAL.);
#419=IFCRELSPACEBOUNDARY('8Kita000000000000000010',$,$,$,#100,#406,$,.PHYSICAL.,.EXTERNAL.);
ENDSEC;
END-ISO-10303-21;
"""
path = os.path.join(OUT, 'Modell_Sonnenhof_Ausschnitt.ifc')
with io.open(path, 'w', encoding='ascii', newline='\n') as handle:
    handle.write(IFC)
print('  %-46s %6d B' % (os.path.basename(path), os.path.getsize(path)))

print('\n%d Räume, %d Türen, %d Einbauten, %d Wände — frei erfunden.'
      % (len(ROWS), len(DOORS), len(FIXTURES), len(WALLS)))
