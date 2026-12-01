"""Grundschule Am Weidengrund (fiktiv) – 2D project, public client, above the EU threshold.

Writes: Raumliste (~80 rooms), Türliste, Bauzeitenplan (two versions),
Kostenberechnung per Los. All data invented.
"""
import datetime
import os

from common import de, new_sheet, out_dir, save_xlsx, write_table

SLUG = 'grundschule-weidengrund'
PROJECT = 'Grundschule Am Weidengrund'
W = 72.0
S_D, C_D, N_D = 8.0, 3.0, 7.0
STOREYS = ['EG', '1.OG', '2.OG']

FIN = {  # floor, wall, ceiling, skirting, clear height – vocabulary of modules/flaechen (FINISH)
    'klasse': ('Linoleum', 'Anstrich', 'Abhangdecke', 'Holz', 3.00),
    'gruppe': ('Linoleum', 'Anstrich', 'Abhangdecke', 'Holz', 3.00),
    'fach': ('Kautschuk', 'Anstrich', 'Abhangdecke', 'Holz', 3.00),
    'halle': ('Fliesen', 'Anstrich', 'Abhangdecke', 'Fliesensockel', 3.60),
    'mensa': ('Fliesen', 'Anstrich', 'Abhangdecke', 'Fliesensockel', 3.60),
    'kueche': ('Fliesen', 'Wandfliesen', 'Abhangdecke', '', 2.80),
    'wc': ('Fliesen', 'Wandfliesen', 'Abhangdecke', '', 2.60),
    'buero': ('Teppich', 'Anstrich', 'Abhangdecke', 'Holz', 2.80),
    'flur': ('Kautschuk', 'Anstrich', 'Abhangdecke', 'Holz', 3.00),
    'treppe': ('Kautschuk', 'Anstrich', 'Putz', 'Holz', 3.20),
    'technik': ('Estrich', 'Anstrich', 'Putz', '', 3.20),
    'lager': ('Estrich', 'Anstrich', 'Putz', '', 3.00),
}

# (name, kind, width, windows) – widths per band sum to 72 m
LAYOUT = {
    'EG': {
        'S': [('Eingangshalle', 'halle', 12.0, 4), ('Mensa', 'mensa', 15.0, 5), ('Stuhllager', 'lager', 3.0, 1), ('Klassenraum 1a', 'klasse', 9.0, 3),
              ('Gruppenraum 1a', 'gruppe', 4.5, 1), ('Klassenraum 1b', 'klasse', 9.0, 3), ('Gruppenraum 1b', 'gruppe', 4.5, 1),
              ('Klassenraum 1c', 'klasse', 9.0, 3), ('Ganztag / Hort', 'gruppe', 6.0, 2)],
        'N': [('Treppenhaus West', 'treppe', 4.5, 1), ('Ausgabeküche', 'kueche', 9.0, 2), ('Spülküche', 'kueche', 4.5, 1),
              ('Lager Küche', 'lager', 3.0, 0), ('WC Mädchen', 'wc', 4.5, 1), ('WC Jungen', 'wc', 4.5, 1),
              ('WC barrierefrei', 'wc', 3.0, 0), ('Sekretariat', 'buero', 4.5, 2), ('Schulleitung', 'buero', 4.5, 2),
              ('Konrektorat', 'buero', 4.5, 1), ('Lehrerzimmer', 'buero', 6.0, 2), ('Kopierraum', 'lager', 3.0, 1), ('Lehrer-WC', 'wc', 3.0, 1),
              ('Hausmeister', 'buero', 3.0, 1), ('Technik Heizung', 'technik', 6.0, 0), ('Treppenhaus Ost', 'treppe', 4.5, 1)],
    },
    '1.OG': {
        'S': [('Klassenraum 2a', 'klasse', 9.0, 3), ('Gruppenraum 2a', 'gruppe', 4.5, 1), ('Klassenraum 2b', 'klasse', 9.0, 3),
              ('Gruppenraum 2b', 'gruppe', 4.5, 1), ('Klassenraum 2c', 'klasse', 9.0, 3), ('Gruppenraum 2c', 'gruppe', 4.5, 1),
              ('Klassenraum 3a', 'klasse', 9.0, 3), ('Gruppenraum 3a', 'gruppe', 4.5, 1), ('Klassenraum 3b', 'klasse', 9.0, 3),
              ('Gruppenraum 3b', 'gruppe', 4.5, 1), ('Lehrmittel', 'lager', 4.5, 1)],
        'N': [('Treppenhaus West', 'treppe', 4.5, 1), ('Musikraum', 'fach', 12.0, 4), ('Instrumentenlager', 'lager', 4.5, 1),
              ('WC Mädchen', 'wc', 4.5, 1), ('WC Jungen', 'wc', 4.5, 1), ('WC barrierefrei', 'wc', 3.0, 0),
              ('Bibliothek', 'fach', 12.0, 4), ('Förderraum', 'gruppe', 3.0, 1), ('Therapieraum', 'gruppe', 3.0, 1), ('Lernwerkstatt', 'fach', 6.0, 2), ('Werkstattlager', 'lager', 3.0, 1),
              ('Putzmittel', 'lager', 3.0, 0), ('Elektro UV', 'technik', 4.5, 0), ('Treppenhaus Ost', 'treppe', 4.5, 1)],
    },
    '2.OG': {
        'S': [('Klassenraum 3c', 'klasse', 9.0, 3), ('Gruppenraum 3c', 'gruppe', 4.5, 1), ('Klassenraum 4a', 'klasse', 9.0, 3),
              ('Gruppenraum 4a', 'gruppe', 4.5, 1), ('Klassenraum 4b', 'klasse', 9.0, 3), ('Gruppenraum 4b', 'gruppe', 4.5, 1),
              ('Klassenraum 4c', 'klasse', 9.0, 3), ('Gruppenraum 4c', 'gruppe', 4.5, 1), ('Kunstraum', 'fach', 13.5, 4),
              ('Elternsprechzimmer', 'buero', 4.5, 1)],
        'N': [('Treppenhaus West', 'treppe', 4.5, 1), ('Sachkunde', 'fach', 12.0, 4), ('Sammlung Sachkunde', 'lager', 4.5, 1),
              ('WC Mädchen', 'wc', 4.5, 1), ('WC Jungen', 'wc', 4.5, 1), ('WC barrierefrei', 'wc', 3.0, 0),
              ('Computerraum', 'fach', 6.0, 2), ('Serverraum', 'technik', 3.0, 0), ('Brennofen', 'technik', 3.0, 1), ('Material Kunst', 'lager', 4.5, 1),
              ('Ruheraum Ganztag', 'gruppe', 6.0, 2), ('Lüftungszentrale', 'technik', 4.5, 0), ('Hausanschluss', 'technik', 3.0, 0), ('Lager', 'lager', 4.5, 0),
              ('Treppenhaus Ost', 'treppe', 4.5, 1)],
    },
}


def rooms():
    out = []
    for si, st in enumerate(STOREYS):
        n = 1
        for band, y0, d in (('S', 0.0, S_D), ('N', S_D + C_D, N_D)):
            x = 0.0
            for name, kind, w, wn in LAYOUT[st][band]:
                out.append(dict(no=f'{si}.{n:02d}', name=name, kind=kind, storey=st, si=si, x=x, w=w, d=d, band=band, wn=wn))
                n += 1
                x += w
            assert abs(x - W) < 1e-6, (st, band, x)
        out.append(dict(no=f'{si}.{n:02d}', name='Flur', kind='flur', storey=st, si=si, x=0.0, w=W, d=C_D, band='C', wn=0))
    for r in out:
        fl, wa, ce, sk, h = FIN[r['kind']]
        r.update(floor=fl, wall=wa, ceiling=ce, skirting=sk, height=h,
                 area=round(r['w'] * r['d'], 2), perimeter=round(2 * (r['w'] + r['d']), 2))
        r['doors'] = 0 if r['kind'] == 'flur' else (2 if r['w'] >= 12 or r['kind'] == 'mensa' else 1)
    for r in out:
        if r['name'] == 'Eingangshalle':
            r['height'] = None  # „s. Schnitt" – Luftraum über zwei Geschosse
    return out


def raumliste(rs):
    wb, ws = new_sheet('Raumliste', 'Raumliste', PROJECT, '01.10.2026')
    headers = ['Raum-Nr.', 'Raumbezeichnung', 'Geschoss', 'NRF [m²]', 'Umfang [m]', 'lichte Höhe [m]', 'Belag Boden',
               'Wandoberfläche', 'Deckenoberfläche', 'Sockel', 'Anz. Türen', 'Anz. Fenster', 'Bemerkung']
    rows = []
    for r in rs:
        rows.append([r['no'], r['name'], r['storey'], r['area'], r['perimeter'], r['height'], r['floor'], r['wall'],
                     r['ceiling'], r['skirting'], r['doors'], r['wn'],
                     's. Schnitt (Luftraum)' if r['height'] is None else ''])
    write_table(ws, 5, headers, rows, [9, 24, 8, 10, 11, 13, 14, 16, 16, 14, 10, 11, 22], {4: '0.00', 5: '0.00', 6: '0.00'})
    save_xlsx(wb, os.path.join(out_dir(SLUG), '01_Raumliste_Weidengrund.xlsx'))


def tuerliste(rs):
    wb, ws = new_sheet('Türliste', 'Türliste', PROJECT, '01.10.2026')
    headers = ['Tür-Nr.', 'Geschoss', 'von Raum', 'nach Raum', 'Typ', 'Breite [m]', 'Höhe [m]', 'Feuerschutz',
               'Rauchschutz', 'Schallschutz Rw [dB]', 'Zarge', 'Bemerkung']
    rows = []
    corridors = {r['storey']: r['no'] for r in rs if r['kind'] == 'flur'}
    for r in rs:
        for k in range(r['doors']):
            no = f'T{r["no"]}' + ('abc'[k] if r['doors'] > 1 else '')
            fire = 'T30' if r['kind'] in ('technik', 'kueche') and r['name'] != 'Brennofen' else ('T90' if r['name'] == 'Brennofen' else '')
            smoke = 'RS' if r['kind'] == 'treppe' else ''
            sound = 32 if r['kind'] in ('klasse', 'fach', 'buero') else None
            width = 1.26 if r['kind'] in ('treppe', 'mensa', 'halle') else 1.01
            typ = 'T2 zweiflügelig' if width > 1.1 else 'T1 einflügelig'
            rows.append([no, r['storey'], corridors[r['storey']], r['no'], typ, width, 2.135, fire, smoke, sound,
                         'Stahlumfassungszarge', ''])
    # Haupteingang
    rows.insert(0, ['T0.01-E', 'EG', 'außen', '0.01', 'Eingangsanlage', 2.51, 2.50, '', '', None, 'Pfosten-Riegel', 'Fassade, nicht Tischler'])
    write_table(ws, 5, headers, rows, [10, 8, 9, 9, 18, 10, 9, 11, 11, 12, 22, 24], {6: '0.000', 7: '0.000'})
    save_xlsx(wb, os.path.join(out_dir(SLUG), '02_Tuerliste_Weidengrund.xlsx'))
    return len(rows)


LOSE = [  # Los, Gewerk, KG, Schätzung netto, Beginn, Ende, Vorgänger (Ende-Anfang)
    ('01', 'Rohbau', '300', 2450000, '2027-03-01', '2027-09-24', ''),
    ('02', 'Dachabdichtung, Dach', '300', 720000, '2027-09-27', '2027-11-26', '01'),
    ('03', 'Fenster', '300', 1060000, '2027-09-27', '2027-12-17', '01'),
    ('04', 'Fassade', '300', 1080000, '2027-12-20', '2028-04-28', '03'),
    ('05', 'Trockenbau', '300', 640000, '2027-12-20', '2028-03-24', '02;03'),
    ('06', 'Estrich', '300', 265000, '2028-03-27', '2028-05-05', '05'),
    ('07', 'Fliesen', '300', 310000, '2028-05-08', '2028-06-16', '06'),
    ('08', 'Bodenbelag', '300', 420000, '2028-06-05', '2028-07-21', '06;09'),
    ('09', 'Maler', '300', 285000, '2028-03-27', '2028-06-02', '05'),
    ('10', 'Tischler (Innentüren, Einbaumöbel)', '300', 560000, '2028-06-05', '2028-07-21', '09'),
    ('11', 'Schlosser (Geländer, Treppen, Stahlbau)', '300', 395000, '2027-11-02', '2028-06-30', '01'),
    ('12', 'Heizung, Lüftung, Sanitär', '400', 1650000, '2027-09-27', '2028-07-21', '01'),
    ('13', 'Elektro', '400', 1180000, '2027-09-27', '2028-07-28', '01'),
    ('14', 'Aufzug', '400', 145000, '2028-02-07', '2028-04-28', '01'),
    ('15', 'Außenanlagen', '500', 610000, '2028-05-02', '2028-08-25', '04'),
]


def workdays(a, b):
    d, n = a, 0
    while d <= b:
        if d.weekday() < 5:
            n += 1
        d += datetime.timedelta(days=1)
    return n


def bauzeitenplan(stand, fname, delay_rohbau=0, note=None):
    wb, ws = new_sheet('Bauzeitenplan nach Losen', 'Bauzeitenplan', PROJECT, stand, note)
    headers = ['Los', 'Gewerk', 'Beginn', 'Ende', 'Dauer [AT]', 'Vorgänger (Los, Ende-Anfang)', 'Bemerkung']
    rows = []
    for los, name, kg, est, b, e, pre in LOSE:
        b, e = datetime.date.fromisoformat(b), datetime.date.fromisoformat(e)
        rem = ''
        if los == '01' and delay_rohbau:
            e = e + datetime.timedelta(days=delay_rohbau)
            rem = f'Ende um {delay_rohbau // 7} Wochen verschoben (Baugrund)'
        rows.append([los, name, b, e, workdays(b, e), pre, rem])
    write_table(ws, 5, headers, rows, [6, 40, 12, 12, 10, 14, 36])
    save_xlsx(wb, os.path.join(out_dir(SLUG), fname))


def kosten():
    wb, ws = new_sheet('Kostenberechnung nach Losen', 'Kosten je Los', PROJECT, '01.10.2026',
                       'Fiktive Schätzwerte, netto. Der EU-Schwellenwert für Bauleistungen ist vom Planer einzutragen und zu prüfen.')
    headers = ['Los', 'Gewerk', 'KG', 'Schätzung netto [€]', 'Anteil [%]', 'unter 1 Mio. € netto', 'Bemerkung']
    total = sum(x[3] for x in LOSE)
    rows = []
    for los, name, kg, est, *_ in LOSE:
        rows.append([los, name, kg, est, round(est / total * 100, 2), 'ja' if est < 1_000_000 else 'nein', ''])
    rows.append(['', 'Gesamtwert aller Lose', '', total, 100.0, '', ''])
    small = sum(x[3] for x in LOSE if x[3] < 1_000_000)
    rows.append(['', 'davon Lose unter 1 Mio. € netto', '', small, round(small / total * 100, 2), '', 'mehr als 20 % des Gesamtwerts: Auswahl nötig'])
    write_table(ws, 5, headers, rows, [6, 40, 6, 18, 10, 18, 44], {4: '#,##0', 5: '0.00'})
    save_xlsx(wb, os.path.join(out_dir(SLUG), '05_Kostenberechnung_Lose_Weidengrund.xlsx'))
    return total, small


def main():
    rs = rooms()
    raumliste(rs)
    n_doors = tuerliste(rs)
    bauzeitenplan('01.10.2026', '03_Bauzeitenplan_Weidengrund_Stand-2026-10-01.xlsx')
    bauzeitenplan('19.10.2026', '04_Bauzeitenplan_Weidengrund_Stand-2026-10-19.xlsx', delay_rohbau=21,
                  note='Fortschreibung: Rohbau endet 3 Wochen später. Folgetermine noch nicht angepasst.')
    total, small = kosten()
    print(f'{SLUG}: {len(rs)} Räume, {n_doors} Türen, Gesamt {de(total, 0)} €, Lose < 1 Mio {de(small, 0)} €')


if __name__ == '__main__':
    main()
