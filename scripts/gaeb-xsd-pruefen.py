"""Check GAEB DA XML files against the official GAEB XSD 3.3 or 3.2 (docs/was-geprueft-ist.md).

The XSD files are not part of this repository and are not downloaded by it:
the maintainer keeps them in a folder of their own (unpacked GAEB ZIPs, one
sub-folder per ZIP). Needs Python 3 with lxml. Reads only local files, no network.

    python scripts/gaeb-xsd-pruefen.py <xsd-ordner> <datei-oder-muster> [...]

Exit code 0 when every checked file is valid, 1 otherwise. Each file is checked
against the schema of its namespace (`…/DA84/3.3` → `GAEB_DA_XML_84_3.3_…xsd`,
`…/DA83/3.2` → `GAEB_DA_XML_83_3.2_…xsd`). A file whose schema is not in the
folder is listed as SKIP.
"""

import glob
import os
import re
import sys

from lxml import etree


def schemata(ordner):
    gefunden = {}
    for pfad in glob.glob(os.path.join(ordner, "**", "GAEB_DA_XML_*_3.[23]_*.xsd"), recursive=True):
        m = re.search(r"GAEB_DA_XML_(\w+?)_(3\.[23])_", os.path.basename(pfad))
        if m and m.group(1) not in ("Lib", "Lib5x"):
            gefunden.setdefault((m.group(1), m.group(2)), pfad)
    return gefunden


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    xsds = schemata(argv[0])
    if not xsds:
        print(f"Keine GAEB-XSD 3.3 oder 3.2 in {argv[0]} gefunden.")
        return 2
    cache = {}
    dateien = []
    for muster in argv[1:]:
        dateien += [f for f in glob.glob(muster, recursive=True) if re.search(r"\.X\d\d\w?$", f, re.I)]
    parser = etree.XMLParser(resolve_entities=False, no_network=True)
    ungueltig = 0
    for datei in sorted(dateien):
        name = os.path.basename(datei)
        try:
            doc = etree.parse(datei, parser)
        except etree.XMLSyntaxError as e:
            print(f"KEIN XML  {name}: {e}")
            ungueltig += 1
            continue
        ns = etree.QName(doc.getroot()).namespace or ""
        m = re.search(r"/DA(\w+)/(\d\.\d)", ns)
        if not m or (m.group(1), m.group(2)) not in xsds:
            print(f"SKIP      {name}: {ns or 'ohne Namespace'}")
            continue
        dp, version = m.group(1), m.group(2)
        if (dp, version) not in cache:
            cache[(dp, version)] = etree.XMLSchema(etree.parse(xsds[(dp, version)], parser))
        schema = cache[(dp, version)]
        if schema.validate(doc):
            print(f"GUELTIG   {name} (DA{dp} {version})")
        else:
            ungueltig += 1
            fehler = list(schema.error_log)
            print(f"UNGUELTIG {name} (DA{dp} {version}, {len(fehler)} Fehler)")
            for e in fehler[:10]:
                print(f"  Zeile {e.line}: {e.message}")
    return 1 if ungueltig else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
