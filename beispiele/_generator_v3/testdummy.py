"""GAEB-Testdummies X81, X82, X83 für den Test mit einer fremden AVA (beispiele/_gaeb-testdummy/, nicht in den App-Demodaten).

Ein kleines, fiktives LV, das die heiklen Stellen eines GAEB-Imports abdeckt: zwei
Gliederungsebenen, Hinweistexte, Lang- und Kurztext mit mehreren Absätzen, Sonderzeichen,
Pauschale, Position ohne Menge, Bedarfspositionen, Grund-/Wahlposition, Stundenlohn.
Geschrieben in GAEB DA XML 3.3 (gegen das XSD geprüft, scripts/gaeb-xsd-pruefen.py) und
in derselben Form als 3.2 (ohne 3.2-Schema ungeprüft).

    python beispiele/_generator_v3/testdummy.py
"""

import os
from xml.sax.saxutils import escape

ZIEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '_gaeb-testdummy')
DATUM = '2026-11-04'
PROJEKT = 'Testprojekt Musterweg (fiktiv)'
LV_NAME = 'GAEB-Testdummy'
LV_LANG = 'GAEB-Testdummy – Import/Export-Test (fiktiv)'
PROG = 'LV-Studio Testdummy (fiktiv)'
VERS_DATUM = {'3.3': '2021-05', '3.2': '2013-10'}

# Positionen: oz, kurz, lang, menge, einheit, ep, art
# art: None | 'psch' | 'bedarf_mit' | 'bedarf_ohne' | 'grund' | 'wahl' | 'stunde'
TITEL = [
    ('01', 'Vorbereitende Arbeiten',
     'Hinweis: Dieses LV ist ein fiktiver Testdummy. Alle Angaben sind frei erfunden.\n'
     'Mengen, Preise und Texte dienen nur der Prüfung des Datenaustauschs.', [
        ('0010', 'Baustelleneinrichtung', 'Baustelle einrichten, vorhalten und räumen.\n'
         'Einschließlich Strom- und Wasseranschluss ab Übergabepunkt.', 1, 'psch', 1850.00, 'psch'),
        ('0020', 'Schutzabdeckung Boden', 'Vorhandene Bodenflächen mit Schutzvlies abdecken, '
         'Stöße 10 cm überlappend verkleben. Nach Abschluss entfernen und entsorgen.', 120.5, 'm²', 3.40, None),
    ]),
    ('02', 'Hauptleistungen', None, [
        ('0010', 'Wandbekleidung Testplatte d = 12,5 mm',
         'Wandbekleidung aus Testplatten herstellen.\n'
         'Plattendicke 12,5 mm, einlagig, auf vorhandene Unterkonstruktion schrauben.\n'
         'Fugen spachteln, Oberfläche Q2.\n'
         'Ausführung nach Angaben der Bauleitung.', 245.75, 'm²', 31.20, None),
        ('0020', 'Sonderzeichen-Test m³ ≥ Ø „…“',
         'Testtext mit Sonderzeichen: m², m³, ≥ 20 °C, ≤ 5 %, Ø 100 mm, ± 2 mm, 30 × 60 cm.\n'
         'Anführungszeichen „deutsch“ und "gerade", Apostroph ’, Gedankenstrich –, Ellipse …\n'
         'XML-kritisch: Müller & Söhne, a < b, b > a.\n'
         'Umlaute: ÄÖÜ äöü ß.', 12.345, 'm³', 145.00, None),
        ('0030', 'Testbauteil liefern und montieren', 'Testbauteil Typ A liefern und betriebsfertig '
         'montieren, Befestigungsmaterial einschließlich.', 8, 'St', 212.50, None),
        ('0040', 'Anschlussprofil', 'Anschlussprofil aus Aluminium an angrenzende Bauteile, '
         'elastisch versiegeln.', 37.2, 'm', 18.75, None),
        ('0050', 'Kleineisenteile', 'Kleineisenteile nach Werkplanung liefern und einbauen, '
         'feuerverzinkt.', 150, 'kg', 6.90, None),
        ('0060', 'Zulage Sonderformat nach Aufmaß', 'Zulage zu Pos. 02.0010 für Platten im '
         'Sonderformat. Menge nach Aufmaß, im LV ohne Mengenangabe.', None, 'm²', 9.50, None),
    ]),
    ('03', 'Besondere Positionsarten',
     'Hinweis: Bedarfspositionen werden nur auf Anordnung ausgeführt.\n'
     'Wahlpositionen ersetzen die zugehörige Grundposition.', [
        ('0010', 'Bedarfsposition mit Gesamtbetrag', 'Zusätzliche Schutzabdeckung wie Pos. 01.0020, '
         'nur auf Anordnung. Bedarfsposition mit Gesamtbetrag.', 40, 'm²', 3.40, 'bedarf_mit'),
        ('0020', 'Bedarfsposition ohne Gesamtbetrag', 'Testbauteil Typ A demontieren und wieder '
         'montieren, nur auf Anordnung. Bedarfsposition ohne Gesamtbetrag.', 2, 'St', 95.00, 'bedarf_ohne'),
        ('0030', 'Grundposition Anstrich weiß', 'Anstrich der Wandbekleidung, zweimal, Farbton weiß. '
         'Grundposition zu Wahlposition 03.0040.', 245.75, 'm²', 7.80, 'grund'),
        ('0040', 'Wahlposition Anstrich farbig', 'Wie Pos. 03.0030, jedoch Farbton nach Wahl der '
         'Bauleitung. Wahlposition zu Grundposition 03.0030.', 245.75, 'm²', 9.10, 'wahl'),
        ('0050', 'Stundenlohn Facharbeiter', 'Stundenlohnarbeiten Facharbeiter, nur auf '
         'Anordnung und gegen Nachweis.', 10, 'h', 58.00, 'stunde'),
        ('0060', 'Stundenlohn Helfer', 'Stundenlohnarbeiten Helfer, nur auf Anordnung und '
         'gegen Nachweis.', 10, 'h', 46.00, 'stunde'),
    ]),
]


def absaetze(text):
    return ''.join(f'<p><span>{escape(z)}</span></p>' for z in text.split('\n') if z)


def position(p, phase, ids):
    oz, kurz, lang, menge, einheit, ep, art = p
    kopf = ''
    if art == 'grund':
        kopf += '<ALNGroupNo>1</ALNGroupNo><ALNSerNo>0</ALNSerNo>'
    elif art == 'wahl':
        kopf += '<ALNGroupNo>1</ALNGroupNo><ALNSerNo>1</ALNSerNo>'
    elif art == 'bedarf_mit':
        kopf += '<Provis>WithTotal</Provis>'
    elif art == 'bedarf_ohne':
        kopf += '<Provis>WithoutTotal</Provis>'
    elif art == 'psch':
        kopf += '<LumpSumItem>Yes</LumpSumItem>'
    elif art == 'stunde':
        kopf += '<HourIt>Yes</HourIt>'
    xml = kopf
    if menge is not None:
        xml += f'<Qty>{menge:.3f}</Qty>'
    xml += f'<QU>{escape(einheit)}</QU>'
    if phase == '82':
        xml += f'<UP>{ep:.2f}</UP>'
        if menge is not None:
            xml += f'<IT>{round(ep * menge + 1e-9, 2):.2f}</IT>'
    xml += ('<Description><CompleteText>'
            f'<DetailTxt><Text>{absaetze(lang)}</Text></DetailTxt>'
            f'<OutlineText><OutlTxt><TextOutlTxt>{absaetze(kurz)}</TextOutlTxt></OutlTxt></OutlineText>'
            '</CompleteText></Description>')
    return f'    <Item RNoPart="{oz}" ID="{ids()}">{xml}</Item>'


def hinweis(text, ids):
    return (f'    <Remark ID="{ids()}"><Description><CompleteText><DetailTxt><Text>'
            f'{absaetze(text)}</Text></DetailTxt></CompleteText></Description></Remark>')


def datei(phase, version):
    zaehler = iter(range(1, 1000))
    ids = lambda: f'X{next(zaehler)}'
    titel = []
    for nr, name, hinweistext, positionen in TITEL:
        zeilen = [hinweis(hinweistext, ids)] if hinweistext else []
        zeilen += [position(p, phase, ids) for p in positionen]
        body = '\n'.join(zeilen)
        titel.append(f'   <BoQCtgy RNoPart="{nr}" ID="{ids()}"><LblTx>{absaetze(name)}</LblTx>'
                     f'<BoQBody><Itemlist>\n{body}\n   </Itemlist></BoQBody></BoQCtgy>')
    bkdn = ''.join(f'<BoQBkdn><Type>{t}</Type><Length>{n}</Length><Num>Yes</Num></BoQBkdn>'
                   for t, n in (('Lot', 1), ('BoQLevel', 2), ('Item', 4)))
    inhalt = '\n'.join(titel)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA{phase}/{version}">\n'
        f' <GAEBInfo><Version>{version}</Version><VersDate>{VERS_DATUM[version]}</VersDate>'
        f'<Date>{DATUM}</Date><ProgSystem>{escape(PROG)}</ProgSystem></GAEBInfo>\n'
        f' <PrjInfo><NamePrj>{escape(PROJEKT)}</NamePrj><LblPrj>{escape(LV_LANG)}</LblPrj><Cur>EUR</Cur></PrjInfo>\n'
        f' <Award><DP>{phase}</DP><AwardInfo><Cur>EUR</Cur></AwardInfo>'
        f'<BoQ ID="BoQ1"><BoQInfo><Name>{escape(LV_NAME)}</Name><LblBoQ>{escape(LV_LANG)}</LblBoQ>'
        f'<OutlCompl>AllTxt</OutlCompl>{bkdn}</BoQInfo><BoQBody>\n'
        f'  <BoQCtgy RNoPart="1" ID="L1"><LblTx>{absaetze("Testleistungen")}</LblTx><BoQBody>\n'
        f'{inhalt}\n'
        '  </BoQBody></BoQCtgy>\n'
        ' </BoQBody></BoQ></Award>\n'
        '</GAEB>\n')


def main():
    os.makedirs(ZIEL, exist_ok=True)
    for version in ('3.3', '3.2'):
        for phase in ('81', '82', '83'):
            name = f'Testdummy_GAEB{version.replace(".", "")}.X{phase}'
            with open(os.path.join(ZIEL, name), 'w', encoding='utf-8', newline='\n') as fh:
                fh.write(datei(phase, version))
            print(name)


if __name__ == '__main__':
    main()
