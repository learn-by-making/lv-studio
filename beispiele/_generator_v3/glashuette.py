"""Atelierhaus Alte Glashütte (fiktiv) – Vorlagen project.

Starts from the office's own standard LV and from foreign LVs. Writes: office
standard LV Maler (X81, no quantities), foreign LV Bodenbelag (X81 with OZ gaps
and a duplicate OZ), manufacturer texts with invented brands, a Leitfabrikat
list, office preliminary notes (fictional sample text) and a small room list.
All names, products and texts are invented by Büro Muster Architekten for this demo.
"""
import os

from common import gaeb_xml, new_sheet, out_dir, save_xlsx, write_table, write_text

SLUG = 'atelierhaus-glashuette'
PROJECT = 'Atelierhaus Alte Glashütte'

# ---------------------------------------------------------------- office standard LV Maler
# Own wording of the fictional office, deliberately plain. No standard text, no STLB text.
MALER = [
    ('01', 'Vorarbeiten', [
        ('0010', 'Untergrund prüfen', 'Untergrund vor Beginn der Arbeiten auf Tragfähigkeit, Feuchte und Verschmutzung prüfen.\nBedenken schriftlich vor Arbeitsbeginn mitteilen.', 'm²'),
        ('0020', 'Abdecken und Schützen', 'Fertige Bauteile, Fenster, Böden und Einbauten vor Verschmutzung schützen, Schutz nach Abschluss entfernen.', 'm²'),
        ('0030', 'Altanstrich entfernen', 'Lose und nicht tragfähige Altanstriche entfernen, Schutt entsorgen.\nUmfang nach Bemusterung festlegen.', 'm²'),
        ('0040', 'Risse schließen', 'Haarrisse und Fugen im Putz öffnen, füllen und beischleifen.', 'm'),
    ]),
    ('02', 'Wandflächen', [
        ('0010', 'Grundierung Wand', 'Tiefgrund auf saugende Untergründe auftragen, auf den Folgeanstrich abgestimmt.', 'm²'),
        ('0020', 'Dispersionsanstrich Wand', 'Zweimaliger Anstrich mit Innendispersion, matt, Farbton nach Wahl der Bauherrschaft.\nNassabriebklasse und Deckvermögen nach Angabe der Bauherrschaft.', 'm²'),
        ('0030', 'Silikatanstrich Wand', 'Zweimaliger Anstrich mit Dispersionssilikatfarbe auf mineralischem Putz, matt, weiß.', 'm²'),
        ('0040', 'Latexanstrich Wand, Nassbereich', 'Anstrich mit scheuerbeständiger Latexfarbe in Teeküchen und Nebenräumen.', 'm²'),
        ('0050', 'Zulage Farbton kräftig', 'Zulage zu 02.0020 für kräftige Farbtöne mit zusätzlichem Anstrich.', 'm²'),
    ]),
    ('03', 'Deckenflächen', [
        ('0010', 'Dispersionsanstrich Decke', 'Zweimaliger Anstrich auf Gipskarton oder Putz, matt, weiß.', 'm²'),
        ('0020', 'Anstrich Sichtbetondecke', 'Lasierender Anstrich auf Sichtbeton, Probefläche vorab.', 'm²'),
    ]),
    ('04', 'Stundenlohnarbeiten', [
        ('0010', 'Stundenlohn Facharbeiter', 'Stundenlohnarbeiten nur auf schriftliche Anordnung der Bauleitung.', 'h'),
    ]),
]

# ---------------------------------------------------------------- foreign LV Bodenbelag
# OZ 01.0040 and 01.0050 missing (gap), 01.0070 twice, title 02 missing (03 follows 01),
# product names in the long texts without an equivalence phrase.
FREMD = [
    ('01', 'Bodenbelagsarbeiten Ateliers', [
        ('0010', 'Untergrund vorbereiten', 'Untergrund anschleifen, absaugen, grundieren.', 412.6, 'm²'),
        ('0020', 'Spachtelung', 'Spachtelmasse bis 3 mm, vollflächig.', 412.6, 'm²'),
        ('0030', 'Kautschukbelag 3,0 mm', 'Kautschukbelag Fabrikat Belagsmanufaktur Weber & Sohn, Weberflex Atelier 3.0, Farbe Kiesel 214, vollflächig verklebt.', 388.4, 'm²'),
        ('0060', 'Sockelleiste Kautschuk', 'Sockel aus Kautschuk, Höhe 60 mm, Fabrikat Belagsmanufaktur Weber & Sohn, passend zu 01.0030.', 296.0, 'm'),
        ('0070', 'Treppenstufe Kautschuk', 'Stufenbelag mit Kantenprofil, Weberflex Stufe Kontrast.', 24.0, 'St'),
        ('0070', 'Sauberlaufzone', 'Sauberlaufmatte im Rahmen, Fabrikat Teppichwerk Hallig, Modell Kaltstart 22.', 6.5, 'm²'),
    ]),
    ('03', 'Bodenbelagsarbeiten Werkstatt', [
        ('0010', 'Industrieparkett Eiche', 'Industrieparkett Eiche 22 mm, geschliffen, geölt.', 96.0, 'm²'),
        ('0020', 'Oberflächenbehandlung', 'Hartwachsöl, zweimal aufgetragen, Fabrikat Farbwerk Nordlicht, Nordlicht Werkstattöl.', 96.0, 'm²'),
    ]),
]

HERSTELLERTEXTE = {
    '04_Herstellertext_Farbwerk-Nordlicht_Silikatfarbe.txt': '''Herstellertext (fiktiv) – zum Testen von „Neutralisieren"
Alle Namen frei erfunden: Farbwerk Nordlicht, NORDLICHT MINERAL MATT und Nordlicht Tiefgrund gibt es nicht.

NORDLICHT MINERAL MATT® – Dispersionssilikatfarbe für innen
Hersteller: Farbwerk Nordlicht GmbH (fiktiv)

Untergrund mit Nordlicht Tiefgrund vorbehandeln. Zweimal deckend mit NORDLICHT MINERAL MATT®
streichen, rollen oder spritzen. Verbrauch je Anstrich ca. 150 ml/m².

Eigenschaften laut Datenblatt:
- Bindemittel: Kaliwasserglas mit organischem Anteil unter 5 %
- Glanzgrad: stumpfmatt
- Nassabriebklasse 2
- Deckvermögen Klasse 1 bei 7 m²/l
- Farbton: Weiß und ca. 400 Töne der Nordlicht-Farbkarte „Fjord"
- emissionsarm, lösemittelfrei

Ausschreibungstext: NORDLICHT MINERAL MATT® von Farbwerk Nordlicht, Farbton Fjord 1012, liefern und zweimal auftragen.
''',
    '04_Herstellertext_Weber-und-Sohn_Kautschuk.txt': '''Herstellertext (fiktiv) – zum Testen von „Neutralisieren" und „oder gleichwertig"
Alle Namen frei erfunden: Belagsmanufaktur Weber & Sohn und Weberflex gibt es nicht.

Weberflex Atelier 3.0 – Kautschukbelag in Bahnen
Hersteller: Belagsmanufaktur Weber & Sohn KG (fiktiv)

Kautschukbelag Weberflex Atelier 3.0, Dicke 3,0 mm, Bahnenbreite 1,22 m, Oberfläche feinstrukturiert,
Farbe Kiesel 214. Mit Weberfix Kleber D2 vollflächig verkleben, Nähte nicht verschweißen.

Technische Angaben laut Datenblatt:
- Gesamtdicke 3,0 mm
- Brandverhalten Cfl-s1
- Rutschhemmung R9
- Eindruckverhalten unter 0,10 mm
- Trittschallverbesserung 6 dB
- phthalatfrei, PVC-frei

Hinweis: Systemgewährleistung nur mit Weberfix-Kleber.
''',
    '04_Herstellertext_Teppichwerk-Hallig_Sauberlauf.txt': '''Herstellertext (fiktiv) – ohne neutrale Kriterien
Alle Namen frei erfunden: Teppichwerk Hallig und Kaltstart 22 gibt es nicht.

Kaltstart 22 – Sauberlaufmatte im Aluminiumrahmen, Fabrikat Teppichwerk Hallig.
Farbe Anthrazit. Einbau in vorhandene Mattenwanne.

(Dieser Text nennt bewusst kaum Eigenschaften: Neutralisieren entfernt den Namen,
es bleiben fast keine Kriterien übrig – das soll gemeldet werden.)
''',
}

VORBEMERKUNGEN = '''# Vorbemerkungen Malerarbeiten – eigene Vorlage (fiktiver Mustertext)

> **Fiktiver Beispieltext** von Büro Muster Architekten für das Demoprojekt
> Atelierhaus Alte Glashütte. Kein Normtext, kein Auszug aus einer ATV oder
> einem Standardleistungsbuch, nicht juristisch geprüft. Nur zum Testen der
> Bausteine „Vorbemerkungen" und Platzhalter in LV-Studio – nicht für echte
> Ausschreibungen verwenden.

## Baustelle

Bauvorhaben: {bauvorhaben}, {bauort}.
Auftraggeber: {auftraggeber}.
Das Atelierhaus wird während der Arbeiten teilweise genutzt; die Ateliers im Erdgeschoss bleiben belegt.
Zugang und Anlieferung über den Hof, Zufahrt {Zufahrt}.

## Ausführungszeit

Die Malerarbeiten sind zwischen {ausfuehrungBeginn} und {ausfuehrungEnde} auszuführen.

## Abstimmung

Farbtöne werden an Musterflächen von mindestens 1 m² vor Ort festgelegt.
Ansprechpartner für die Bemusterung ist {Ansprechpartner}.

## Bestand

Die Glashütte stammt aus dem 19. Jahrhundert (fiktiv). Alte Anstriche werden vor dem Entfernen untersucht.

<!-- {Zufahrt} und {Ansprechpartner} sind keine Projektfelder: ohne Wert entfällt die ganze Zeile, und LV-Studio meldet das. -->
'''

ROOMS = [  # no, name, storey, w, d, height, floor, wall, ceiling
    ('0.01', 'Hofeingang', 'EG', 4.0, 5.0, 3.60, 'Parkett', 'Anstrich', 'Holzbalkendecke'),
    ('0.02', 'Atelier 1', 'EG', 8.0, 7.5, 4.20, 'Kautschuk', 'Anstrich', 'Holzbalkendecke'),
    ('0.03', 'Atelier 2', 'EG', 8.0, 7.5, 4.20, 'Kautschuk', 'Anstrich', 'Holzbalkendecke'),
    ('0.04', 'Atelier 3', 'EG', 6.0, 7.5, 4.20, 'Kautschuk', 'Anstrich', 'Holzbalkendecke'),
    ('0.05', 'Werkstatt Holz', 'EG', 8.0, 12.0, 4.20, 'Parkett', 'Anstrich', 'Putz'),
    ('0.06', 'Flur', 'EG', 30.0, 2.0, 3.00, 'Kautschuk', 'Anstrich', 'Putz'),
    ('0.07', 'WC', 'EG', 3.0, 2.5, 2.60, 'Fliesen', 'Wandfliesen', 'Putz'),
    ('0.08', 'WC barrierefrei', 'EG', 2.5, 2.4, 2.60, 'Fliesen', 'Wandfliesen', 'Putz'),
    ('0.09', 'Teeküche', 'EG', 3.0, 3.0, 2.80, 'Kautschuk', 'Anstrich', 'Putz'),
    ('0.10', 'Treppenhaus', 'EG', 4.0, 6.0, None, 'Kautschuk', 'Anstrich', 'Putz'),
    ('1.01', 'Atelier 4', 'OG', 8.0, 7.5, 3.40, 'Kautschuk', 'Anstrich', 'Putz'),
    ('1.02', 'Atelier 5', 'OG', 8.0, 7.5, 3.40, 'Kautschuk', 'Anstrich', 'Putz'),
    ('1.03', 'Atelier 6', 'OG', 6.0, 7.5, 3.40, 'Kautschuk', 'Anstrich', 'Putz'),
    ('1.04', 'Galerie', 'OG', 8.0, 12.0, 3.40, 'Parkett', 'Anstrich', 'Putz'),
    ('1.05', 'Flur', 'OG', 30.0, 2.0, 3.00, 'Kautschuk', 'Anstrich', 'Putz'),
    ('1.06', 'WC', 'OG', 3.0, 2.5, 2.60, 'Fliesen', 'Wandfliesen', 'Putz'),
    ('1.07', 'Lager', 'OG', 3.0, 2.5, 2.80, 'Estrich', 'Anstrich', 'Putz'),
    ('1.08', 'Gemeinschaftsraum', 'OG', 6.0, 5.0, 3.40, 'Parkett', 'Anstrich', 'Putz'),
]


def write_lvs(d):
    """The two LVs, as LVs between planners: X81, no prices."""
    titles = [(k, n, [dict(oz=oz, short=s, long=l, qty=None, unit=u) for oz, s, l, u in items]) for k, n, items in MALER]
    write_text(os.path.join(d, '02_Eigenes-Standard-LV_Maler.X81'),
               gaeb_xml(phase='81', version='3.2', project='Eigenes Standard-LV Maler (Vorlage)', boq_name='Malerarbeiten – eigene Vorlage',
                        prog='Büro Muster Architekten, Vorlagenpflege (fiktiv)', date='2026-09-14', titles=titles, nested=True,
                        lot=('1', 'Malerarbeiten')))
    titles = [(k, n, [dict(oz=oz, short=s, long=l, qty=q, unit=u) for oz, s, l, q, u in items]) for k, n, items in FREMD]
    write_text(os.path.join(d, '03_Fremd-LV_Bodenbelag_Glashuette.X81'),
               gaeb_xml(phase='81', version='3.3', project=f'{PROJECT} (fiktiv)', boq_name='Bodenbelagsarbeiten',
                        prog='Fiktives Fremdsystem (Demo)', date='2026-10-08', titles=titles, nested=True))


def main():
    d = out_dir(SLUG)
    write_lvs(d)
    for name, text in HERSTELLERTEXTE.items():
        write_text(os.path.join(d, name), text)
    write_text(os.path.join(d, '05_Eigene-Vorbemerkungen_Maler.md'), VORBEMERKUNGEN)

    wb, ws = new_sheet('Leitfabrikate', 'Leitfabrikate', PROJECT, '10.10.2026',
                       'Fiktive Hersteller und Produkte. Produktneutral ausschreiben, außer wo „Name ausschreiben = ja".')
    headers = ['Gewerk', 'OZ', 'Bauteil', 'Leitfabrikat Hersteller', 'Produkt', 'Neutrale Kriterien',
               'Name ausschreiben', 'Begründung']
    rows = [
        ['Maler', '02.0030', 'Wand Ateliers', 'Farbwerk Nordlicht', 'NORDLICHT MINERAL MATT',
         'Dispersionssilikatfarbe; stumpfmatt; Nassabriebklasse 2; Deckvermögen Klasse 1; lösemittelfrei', 'nein', ''],
        ['Maler', '02.0010', 'Grundierung', 'Farbwerk Nordlicht', 'Nordlicht Tiefgrund', 'auf Silikatanstrich abgestimmt; lösemittelfrei', 'nein', ''],
        ['Bodenbelag', '01.0030', 'Boden Ateliers', 'Belagsmanufaktur Weber & Sohn', 'Weberflex Atelier 3.0',
         'Kautschuk 3,0 mm; Cfl-s1; R9; Eindruck unter 0,10 mm; PVC-frei', 'ja',
         'Anschluss an Bestandsbelag Atelier 1 (Nachbestellung gleicher Charge)'],
        ['Bodenbelag', '01.0060', 'Sockel', 'Belagsmanufaktur Weber & Sohn', 'Weberflex Sockel 60', 'Kautschuk; Höhe 60 mm', 'nein', ''],
        ['Bodenbelag', '01.0070', 'Sauberlaufzone', 'Teppichwerk Hallig', 'Kaltstart 22', '', 'nein', 'Kriterien fehlen noch'],
        ['Bodenbelag', '03.0020', 'Parkettöl', 'Farbwerk Nordlicht', 'Nordlicht Werkstattöl', 'Hartwachsöl; lösemittelarm', 'nein', ''],
    ]
    write_table(ws, 5, headers, rows, [12, 9, 16, 28, 24, 60, 16, 44])
    save_xlsx(wb, os.path.join(d, '06_Leitfabrikate_Glashuette.xlsx'))

    wb, ws = new_sheet('Raumliste', 'Raumliste', PROJECT, '10.10.2026')
    headers = ['Raum-Nr.', 'Raumbezeichnung', 'Geschoss', 'NRF [m²]', 'Umfang [m]', 'lichte Höhe [m]', 'Boden', 'Wand', 'Decke']
    rows = [[no, n, st, round(w * dd, 2), round(2 * (w + dd), 2), h, f, wa, c] for no, n, st, w, dd, h, f, wa, c in ROOMS]
    write_table(ws, 5, headers, rows, [9, 22, 8, 10, 11, 13, 14, 14, 18], {4: '0.00', 5: '0.00', 6: '0.00'})
    save_xlsx(wb, os.path.join(d, '01_Raumliste_Glashuette.xlsx'))
    print(f'{SLUG}: Maler {sum(len(t[2]) for t in MALER)} Pos., Fremd-LV {sum(len(t[2]) for t in FREMD)} Pos., {len(ROOMS)} Räume')


if __name__ == '__main__':
    main()
