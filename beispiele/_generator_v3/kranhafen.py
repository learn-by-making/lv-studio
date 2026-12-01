"""Kulturspeicher Kranhafen (fiktiv) – BIM project.

A 1920s grain warehouse converted into a library with an event hall.
Writes: two IFC4 model versions, Raumbuch (XLSX), IDS, Kostenberechnung,
Bauzeitenplan. All data invented.
"""
import copy
import datetime
import os
import uuid

from common import (OFFICE, Step, de, lst, new_sheet, out_dir, save_xlsx, step_num, step_str,
                    write_table, write_text)

SLUG = 'kulturspeicher-kranhafen'
PROJECT = 'Kulturspeicher Kranhafen'
NS = uuid.UUID('3b9d6c1e-2f41-4c77-8a0e-5e1d2c3b4a59')

W = 48.0
S_D, C_D, N_D = 9.0, 2.5, 8.5
DEPTH = S_D + C_D + N_D
# storey: name, elevation, storey height, clear height
STOREYS = [('EG', 0.0, 5.20, 4.60), ('1.OG', 5.20, 3.90, 3.40), ('2.OG', 9.10, 3.90, 3.40),
           ('3.OG', 13.00, 3.60, 3.10)]

FIN = {  # floor, wall, ceiling, skirting – the room-list vocabulary of modules/flaechen (FINISH)
    'saal': ('Parkett', 'Anstrich', 'Abhangdecke', 'Holz'),   # 'Parkett': no position exists for it
    'lese': ('Linoleum', 'Anstrich', 'Abhangdecke', 'Holz'),
    'foyer': ('Fliesen', 'Anstrich', 'Putz', 'Fliesensockel'),
    'wc': ('Fliesen', 'Wandfliesen', 'Abhangdecke', ''),
    'neben': ('Estrich', 'Anstrich', 'Putz', ''),
    'buero': ('Linoleum', 'Anstrich', 'Abhangdecke', 'Holz'),
    'flur': ('Kautschuk', 'Anstrich', 'Abhangdecke', 'Holz'),
    'treppe': ('Kautschuk', 'Anstrich', 'Putz', 'Holz'),
}

# per storey: south band and north band as (name, kind, width, windows, door fire rating)
LAYOUT = {
    'EG': {
        'S': [('Foyer', 'foyer', 12.0, 3, 'ohne'), ('Veranstaltungssaal', 'saal', 24.0, 6, 'T30-RS'),
              ('Café', 'lese', 12.0, 3, 'ohne')],
        'N': [('Treppenhaus West', 'treppe', 6.0, 1, 'T30-RS'), ('Garderobe', 'neben', 6.0, 0, 'ohne'),
              ('WC Damen', 'wc', 4.0, 1, 'ohne'), ('WC Herren', 'wc', 4.0, 1, 'ohne'),
              ('WC barrierefrei', 'wc', 3.0, 0, 'ohne'), ('Bühnenlager', 'neben', 9.0, 0, 'T30'),
              ('Küche', 'neben', 6.0, 1, 'T 30'), ('Technik', 'neben', 6.0, 0, None),
              ('Anlieferung', 'neben', 4.0, 0, 'T30')],
    },
    '1.OG': {
        'S': [('Lesesaal', 'lese', 24.0, 6, 'ohne'), ('Kinderbibliothek', 'lese', 12.0, 3, 'ohne'),
              ('Medienraum', 'lese', 12.0, 3, 'ohne')],
        'N': [('Treppenhaus West', 'treppe', 6.0, 1, 'T30-RS'), ('Gruppenraum', 'buero', 6.0, 2, 'ohne'),
              ('Gruppenraum', 'buero', 6.0, 2, 'ohne'), ('WC Damen', 'wc', 4.0, 1, 'ohne'),
              ('WC Herren', 'wc', 4.0, 1, 'ohne'), ('Magazin', 'neben', 16.0, 0, 'T30'),
              ('Teeküche', 'neben', 6.0, 1, 'ohne')],
    },
    '2.OG': {
        'S': [('Lesesaal Sachbuch', 'lese', 24.0, 6, 'ohne'), ('Lernzentrum', 'lese', 12.0, 3, 'ohne'),
              ('Zeitschriften', 'lese', 12.0, 3, 'ohne')],
        'N': [('Treppenhaus West', 'treppe', 6.0, 1, 'RS'), ('Büro Leitung', 'buero', 6.0, 2, 'ohne'),
              ('Büro', 'buero', 6.0, 2, 'ohne'), ('Büro', 'buero', 6.0, 2, 'ohne'),
              ('WC', 'wc', 4.0, 1, 'ohne'), ('Besprechung', 'buero', 8.0, 2, 'ohne'),
              ('Sozialraum', 'buero', 6.0, 2, 'ohne'), ('Archiv', 'neben', 6.0, 0, 'T30')],
    },
    '3.OG': {
        'S': [('Werkstatt Restaurierung', 'neben', 12.0, 3, 'ohne'), ('Ausstellung Speicherboden', 'saal', 24.0, 6, 'ohne'),
              ('Seminarraum', 'buero', 12.0, 3, 'ohne')],
        'N': [('Treppenhaus West', 'treppe', 6.0, 1, 'T30-RS'), ('Lager', 'neben', 10.0, 0, 'ohne'),
              ('Technik Lüftung', 'neben', 16.0, 0, 'T90'), ('WC', 'wc', 4.0, 1, 'ohne'),
              ('Abstellraum', 'neben', 12.0, 0, 'ohne')],
    },
}


def rooms_from(layout):
    rooms = []
    for si, (st, elev, sh, ch) in enumerate(STOREYS):
        n = 1
        for band, y0, d in (('S', 0.0, S_D), ('N', S_D + C_D, N_D)):
            x = 0.0
            for name, kind, w, wn, fire in layout[st][band]:
                rooms.append(dict(slot=f'{st}|{band}|{x}', no=f'{si}.{n:02d}', name=name, kind=kind,
                                  storey=st, si=si, x=x, y=y0, w=w, d=d, band=band, wn=wn, fire=fire,
                                  height=ch))
                n += 1
                x += w
            assert abs(x - W) < 1e-6, (st, band, x)
        rooms.append(dict(slot=f'{st}|C', no=f'{si}.{n:02d}', name='Flur', kind='flur', storey=st, si=si,
                          x=0.0, y=S_D, w=W, d=C_D, band='C', wn=0, fire=None, height=ch))
    for r in rooms:
        r['area'] = round(r['w'] * r['d'], 2)
        r['perimeter'] = round(2 * (r['w'] + r['d']), 2)
        r['floor'], r['wall'], r['ceiling'], r['skirting'] = FIN[r['kind']]
        r['doors'] = 0 if r['kind'] == 'flur' else (2 if r['w'] >= 12 else 1)
        r['ref'] = r['no']
    return rooms


def rooms_v1():
    rooms = rooms_from(LAYOUT)
    by = {r['no']: r for r in rooms}
    by['2.05']['no'] = '2.05'
    by['2.06']['no'] = '2.05'          # defect: duplicate room number (Büro / Büro)
    by['2.06']['ref'] = '2.05'
    by['1.09']['height'] = None        # defect: Magazin without height (Regalanlage noch offen)
    by['3.08']['ref'] = None           # defect: Abstellraum without Pset_SpaceCommon.Reference
    return rooms


def rooms_v2():
    lay = copy.deepcopy(LAYOUT)
    # 1.OG: Lesesaal 24 m -> Lesesaal 18 m + new Stillarbeitsraum 6 m
    lay['1.OG']['S'][0] = ('Lesesaal', 'lese', 18.0, 5, 'ohne')
    lay['1.OG']['S'].insert(1, ('Stillarbeitsraum', 'lese', 6.0, 1, 'ohne'))
        # 3.OG: Abstellraum removed, in its place a new 'Lager Nord' (new number, new GlobalId)
    lay['3.OG']['N'][4] = ('Lager Nord', 'neben', 12.0, 0, 'ohne')
    # 2.OG Treppenhaus door upgraded RS -> T30-RS
    lay['2.OG']['N'][0] = ('Treppenhaus West', 'treppe', 6.0, 1, 'T30-RS')
    # 3.OG Seminarraum one more window
    lay['3.OG']['S'][2] = ('Seminarraum', 'buero', 12.0, 4, 'ohne')
    rooms = rooms_from(lay)
    v1 = {r['slot']: r for r in rooms_from(LAYOUT)}
    nxt = {i: 20 for i in range(4)}
    for r in rooms:
        old = v1.get(r['slot'])
        if old and old['name'] == r['name']:
            r['no'] = old['no']
        else:
            r['no'] = f"{r['si']}.{nxt[r['si']]:02d}"
            nxt[r['si']] += 1
        r['ref'] = r['no']
    # 'Lager Nord' sits in the old Abstellraum's slot: give it a new GUID key (removed + new).
    for r in rooms:
        if r['name'] == 'Lager Nord':
            r['slot'] += '|neu'
    by = {r['no']: r for r in rooms}
    assert len(by) == len(rooms)
    by['1.09']['height'] = 3.40        # height filled in
    rooms.sort(key=lambda r: (r['si'], r['no']))
    return rooms


def build_ifc(rooms, stand, fname, version):
    s = Step(NS)
    g = s.guid
    s.comment('Units: metres. Spaces are rectangles (IfcRectangleProfileDef), placed relative to their storey.')
    lu = s.add('IFCSIUNIT', '*', '.LENGTHUNIT.', '$', '.METRE.')
    au = s.add('IFCSIUNIT', '*', '.AREAUNIT.', '$', '.SQUARE_METRE.')
    vu = s.add('IFCSIUNIT', '*', '.VOLUMEUNIT.', '$', '.CUBIC_METRE.')
    ua = s.add('IFCUNITASSIGNMENT', lst([lu, au, vu]))
    origin = s.add('IFCCARTESIANPOINT', '(0.,0.,0.)')
    wcs = s.add('IFCAXIS2PLACEMENT3D', origin, '$', '$')
    ctx = s.add('IFCGEOMETRICREPRESENTATIONCONTEXT', '$', "'Model'", '3', '1.E-05', wcs, '$')
    proj = s.add('IFCPROJECT', g('project'), '$', step_str(f'{PROJECT} (fiktiv)'),
                 step_str(f'Fiktives Demoprojekt für LV-Studio · Stand {stand}'), '$', '$', '$', lst([ctx]), ua)
    zdir = s.add('IFCDIRECTION', '(0.,0.,1.)')
    p_site = s.add('IFCLOCALPLACEMENT', '$', wcs)
    site = s.add('IFCSITE', g('site'), '$', step_str('Grundstück Kranhafen'), '$', '$', p_site, '$', '$',
                 '.ELEMENT.', '$', '$', '$', '$', '$')
    p_bldg = s.add('IFCLOCALPLACEMENT', p_site, wcs)
    bldg = s.add('IFCBUILDING', g('building'), '$', step_str('Kulturspeicher'), step_str('Getreidespeicher 1920er, Umbau'),
                 '$', p_bldg, '$', step_str('Kulturspeicher Kranhafen'), '.ELEMENT.', '$', '$', '$')
    s.add('IFCRELAGGREGATES', g('agg-project'), '$', '$', '$', proj, lst([site]))
    s.add('IFCRELAGGREGATES', g('agg-site'), '$', '$', '$', site, lst([bldg]))

    def placement(parent, x, y, z):
        pt = s.add('IFCCARTESIANPOINT', f'({step_num(x)},{step_num(y)},{step_num(z)})')
        ax = s.add('IFCAXIS2PLACEMENT3D', pt, '$', '$')
        return s.add('IFCLOCALPLACEMENT', parent, ax)

    def box(w, d, h, label):
        c = s.add('IFCCARTESIANPOINT', f'({step_num(w / 2)},{step_num(d / 2)})')
        a2 = s.add('IFCAXIS2PLACEMENT2D', c, '$')
        prof = s.add('IFCRECTANGLEPROFILEDEF', '.AREA.', step_str(label), a2, step_num(w), step_num(d))
        solid = s.add('IFCEXTRUDEDAREASOLID', prof, '$', zdir, step_num(h))
        rep = s.add('IFCSHAPEREPRESENTATION', ctx, "'Body'", "'SweptSolid'", lst([solid]))
        return s.add('IFCPRODUCTDEFINITIONSHAPE', '$', '$', lst([rep]))

    def pset(key, name, objs, props):
        vals = []
        for pname, ptype, value in props:
            if value is None:
                continue
            if ptype == 'IFCBOOLEAN':
                v = f"IFCBOOLEAN(.{'T' if value else 'F'}.)"
            elif ptype in ('IFCLABEL', 'IFCIDENTIFIER', 'IFCTEXT'):
                v = f'{ptype}({step_str(value)})'
            else:
                v = f'{ptype}({step_num(value)})'
            vals.append(s.add('IFCPROPERTYSINGLEVALUE', step_str(pname), '$', v, '$'))
        ps = s.add('IFCPROPERTYSET', g(f'pset|{key}|{name}'), '$', step_str(name), '$', lst(vals))
        s.add('IFCRELDEFINESBYPROPERTIES', g(f'rdp|{key}|{name}'), '$', '$', '$', lst(objs), ps)

    def qto(key, name, obj, quantities):
        qs = []
        for qname, kind, value in quantities:
            if value is None:
                continue
            ent = {'area': 'IFCQUANTITYAREA', 'length': 'IFCQUANTITYLENGTH', 'volume': 'IFCQUANTITYVOLUME'}[kind]
            qs.append(s.add(ent, step_str(qname), '$', '$', step_num(value), '$'))
        q = s.add('IFCELEMENTQUANTITY', g(f'qto|{key}'), '$', step_str(name), '$', '$', lst(qs))
        s.add('IFCRELDEFINESBYPROPERTIES', g(f'rdq|{key}'), '$', '$', '$', lst([obj]), q)

    storey_ids, storey_pl, contained = {}, {}, {}
    for st, elev, sh, ch in STOREYS:
        pl = placement(p_bldg, 0, 0, elev)
        sid = s.add('IFCBUILDINGSTOREY', g(f'storey|{st}'), '$', step_str(st), '$', '$', pl, '$',
                    step_str({'EG': 'Erdgeschoss', '1.OG': '1. Obergeschoss', '2.OG': '2. Obergeschoss',
                              '3.OG': '3. Obergeschoss (Speicherboden)'}[st]), '.ELEMENT.', step_num(elev))
        storey_ids[st], storey_pl[st], contained[st] = sid, pl, []
    s.add('IFCRELAGGREGATES', g('agg-building'), '$', '$', '$', bldg, lst(list(storey_ids.values())))

    def wall_qto(key, wid, length, height):
        # Qto_WallBaseQuantities from the wall's own box: Length along the wall,
        # Height of the extrusion. Only GrossSideArea (Length x Height) is written:
        # windows and doors carry no geometry and no IfcRelVoidsElement in this
        # model, so the openings in a wall are not known exactly and a NetSideArea
        # would be a guess.
        qto(f'{key}|qto', 'Qto_WallBaseQuantities', wid,
            [('Length', 'length', round(length, 3)), ('Height', 'length', round(height, 3)),
             ('GrossSideArea', 'area', round(length * height, 4))])

    orphan = []
    # walls and slabs
    for st, elev, sh, ch in STOREYS:
        t = 0.51  # Bestandsmauerwerk
        walls = [('Außenwand Süd', -t, -t, W + 2 * t, t, True), ('Außenwand Nord', -t, DEPTH, W + 2 * t, t, True),
                 ('Außenwand West', -t, 0, t, DEPTH, True), ('Außenwand Ost', W, 0, t, DEPTH, True),
                 ('Flurwand Süd', 0, S_D - 0.125, W, 0.125, False), ('Flurwand Nord', 0, S_D + C_D, W, 0.125, False)]
        for name, x, y, w, d, ext in walls:
            key = f'wall|{st}|{name}'
            wid = s.add('IFCWALL', g(key), '$', step_str(name), '$', step_str('Bestand Ziegel' if ext else 'Trockenbau'),
                        placement(storey_pl[st], x, y, 0), box(w, d, sh - 0.3, name), '$', '.STANDARD.')
            pset(key, 'Pset_WallCommon', [wid], [('IsExternal', 'IFCBOOLEAN', ext), ('LoadBearing', 'IFCBOOLEAN', ext),
                                                 ('FireRating', 'IFCLABEL', 'F90' if ext else 'F30')])
            wall_qto(key, wid, max(w, d), sh - 0.3)
            contained[st].append(wid)
        slab_key = f'slab|{st}'
        slab = s.add('IFCSLAB', g(slab_key), '$', step_str('Bodenplatte' if st == 'EG' else f'Decke unter {st}'),
                     '$', step_str('Stahlbeton Bestand'), placement(storey_pl[st], -0.51, -0.51, -0.30),
                     box(W + 1.02, DEPTH + 1.02, 0.30, 'Decke'), '$', '.BASESLAB.' if st == 'EG' else '.FLOOR.')
        pset(slab_key, 'Pset_SlabCommon', [slab], [('LoadBearing', 'IFCBOOLEAN', True), ('FireRating', 'IFCLABEL', 'F90')])
        contained[st].append(slab)
    # Brandwand: in Stand 1 not assigned to any storey (defect), in Stand 2 contained in EG.
    bw_key = 'wall|EG|Brandwand Achse 7'
    bw = s.add('IFCWALL', g(bw_key), '$', step_str('Brandwand Achse 7'), '$', step_str('Bestand Ziegel'),
               placement(storey_pl['EG'], 36.0, 0, 0), box(0.365, S_D, 4.9, 'Brandwand'), '$', '.STANDARD.')
    pset(bw_key, 'Pset_WallCommon', [bw], [('IsExternal', 'IFCBOOLEAN', False), ('LoadBearing', 'IFCBOOLEAN', True),
                                          ('FireRating', 'IFCLABEL', 'F90')])
    wall_qto(bw_key, bw, S_D, 4.9)
    if version == 1:
        orphan.append(bw)
    else:
        contained['EG'].append(bw)

    # the old crane rail beam in the attic: proxy in Stand 1, IfcBeam in Stand 2
    if version == 1:
        px = s.add('IFCBUILDINGELEMENTPROXY', g('proxy|kranbahn'), '$', step_str('Kranbahnträger Bestand'),
                   step_str('Klasse beim Export nicht zugeordnet'), step_str('Element'),
                   placement(storey_pl['3.OG'], 0, 4.4, 2.6), box(W, 0.3, 0.45, 'Kranbahn'), '$', '.NOTDEFINED.')
        contained['3.OG'].append(px)
    else:
        bm = s.add('IFCBEAM', g('beam|kranbahn'), '$', step_str('Kranbahnträger Bestand'), '$', step_str('Stahlträger genietet'),
                   placement(storey_pl['3.OG'], 0, 4.4, 2.6), box(W, 0.3, 0.45, 'Kranbahn'), '$', '.BEAM.')
        pset('beam|kranbahn', 'Pset_BeamCommon', [bm], [('LoadBearing', 'IFCBOOLEAN', False),
                                                       ('FireRating', 'IFCLABEL', 'R30')])
        contained['3.OG'].append(bm)

    # spaces
    space_ids = {}
    corridor = {}
    agg = {st: [] for st, *_ in STOREYS}
    for r in rooms:
        st = r['storey']
        h = r['height']
        sid = s.add('IFCSPACE', g(f'space|{r["slot"]}'), '$', step_str(r['no']), '$', '$',
                    placement(storey_pl[st], r['x'], r['y'], 0),
                    box(r['w'], r['d'], h, r['name']) if r['height'] else '$',
                    step_str(r['name']), '.ELEMENT.', '.INTERNAL.', '$')
        space_ids[r['slot']] = sid
        agg[st].append(sid)
        if r['kind'] == 'flur':
            corridor[st] = sid
        q = [('NetFloorArea', 'area', r['area']), ('GrossFloorArea', 'area', r['area']),
             ('NetPerimeter', 'length', r['perimeter']), ('Height', 'length', r['height'])]
        qto(f'space|{r["slot"]}', 'Qto_SpaceBaseQuantities', sid, q)
        common = [('Reference', 'IFCIDENTIFIER', r['ref']), ('IsExternal', 'IFCBOOLEAN', False),
                  ('PubliclyAccessible', 'IFCBOOLEAN', r['kind'] in ('saal', 'lese', 'foyer', 'flur', 'wc'))]
        if r['ref'] is not None:
            pset(f'space|{r["slot"]}', 'Pset_SpaceCommon', [sid], common)
        pset(f'space|{r["slot"]}', 'Pset_SpaceCoveringRequirements', [sid],
             [('FloorCovering', 'IFCLABEL', r['floor']), ('WallCovering', 'IFCLABEL', r['wall']),
              ('CeilingCovering', 'IFCLABEL', r['ceiling']), ('SkirtingBoard', 'IFCLABEL', r['skirting'] or None)])
    for st, ids in agg.items():
        s.add('IFCRELAGGREGATES', g(f'agg-storey|{st}'), '$', '$', '$', storey_ids[st], lst(ids))

    # doors (room <-> corridor, two boundaries) and windows (external, one boundary)
    bnd = 0
    for r in rooms:
        st = r['storey']
        for k in range(r['doors']):
            key = f'door|{r["slot"]}|{k}'
            dw = 1.26 if r['kind'] in ('saal', 'treppe') else 1.01
            label = f'T{r["no"]}{"abcd"[k] if r["doors"] > 1 else ""}'
            dx = r['x'] + r['w'] * (k + 1) / (r['doors'] + 1) - dw / 2
            dy = r['y'] + r['d'] if r['band'] == 'S' else r['y']
            did = s.add('IFCDOOR', g(key), '$', step_str(label), '$', step_str('Innentür'),
                        placement(storey_pl[st], dx, dy, 0), '$', step_str(label), step_num(2.135), step_num(dw),
                        '.DOOR.', '.SINGLE_SWING_LEFT.', '$')
            props = [('Reference', 'IFCIDENTIFIER', 'Typ T2' if dw > 1.1 else 'Typ T1'),
                     ('IsExternal', 'IFCBOOLEAN', False), ('FireRating', 'IFCLABEL', r['fire'])]
            pset(key, 'Pset_DoorCommon', [did], props)
            contained[st].append(did)
            for space in (space_ids[r['slot']], corridor[st]):
                bnd += 1
                s.add('IFCRELSPACEBOUNDARY', g(f'bnd|{key}|{space}'), '$', '$', '$', space, did, '$',
                      '.PHYSICAL.', '.INTERNAL.')
        for k in range(r['wn']):
            key = f'win|{r["slot"]}|{k}'
            ww, wh = (1.51, 2.26) if r['si'] < 3 else (1.26, 1.26)
            label = f'F{r["no"]}-{k + 1}'
            wx = r['x'] + r['w'] * (k + 0.5) / r['wn'] - ww / 2
            wy = -0.51 if r['band'] == 'S' else DEPTH
            wid = s.add('IFCWINDOW', g(key), '$', step_str(label), '$', step_str('Holzfenster Nachbau'),
                        placement(storey_pl[st], wx, wy, 0.85), '$', step_str(label), step_num(wh), step_num(ww),
                        '.WINDOW.', '.DOUBLE_PANEL_VERTICAL.', '$')
            pset(key, 'Pset_WindowCommon', [wid], [('Reference', 'IFCIDENTIFIER', 'F-A' if r['si'] < 3 else 'F-B'),
                                                  ('IsExternal', 'IFCBOOLEAN', True),
                                                  ('ThermalTransmittance', 'IFCTHERMALTRANSMITTANCEMEASURE', 1.1)])
            contained[st].append(wid)
            s.add('IFCRELSPACEBOUNDARY', g(f'bnd|{key}'), '$', '$', '$', space_ids[r['slot']], wid, '$',
                  '.PHYSICAL.', '.EXTERNAL.')
    # external entrance door of the foyer
    foyer = next(r for r in rooms if r['name'] == 'Foyer')
    ed = s.add('IFCDOOR', g('door|eingang'), '$', step_str('T0.01-E'), '$', step_str('Eingangstür'),
               placement(storey_pl['EG'], 5.0, -0.51, 0), '$', step_str('T0.01-E'), step_num(2.5), step_num(2.01),
               '.DOOR.', '.DOUBLE_DOOR_DOUBLE_SWING.', '$')
    pset('door|eingang', 'Pset_DoorCommon', [ed], [('Reference', 'IFCIDENTIFIER', 'Typ T-E'),
                                                  ('IsExternal', 'IFCBOOLEAN', True), ('FireRating', 'IFCLABEL', 'ohne')])
    contained['EG'].append(ed)
    s.add('IFCRELSPACEBOUNDARY', g('bnd|eingang'), '$', '$', '$', space_ids[foyer['slot']], ed, '$', '.PHYSICAL.', '.EXTERNAL.')

    for st, ids in contained.items():
        s.add('IFCRELCONTAINEDINSPATIALSTRUCTURE', g(f'cont|{st}'), '$', '$', '$', lst(ids), storey_ids[st])
    if orphan:
        s.comment('Brandwand Achse 7 is deliberately not contained in any storey (BIM check: element without storey).')

    text = s.text(fname, f'{PROJECT} (fiktiv) - Stand {stand} - alle Daten frei erfunden')
    write_text(os.path.join(out_dir(SLUG), fname), text)
    return rooms


def raumbuch(rooms):
    wb, ws = new_sheet('Raumbuch – Ausbau', 'Raumbuch', PROJECT, '05.10.2026')
    headers = ['Raum-Nr.', 'Raumbezeichnung', 'Geschoss', 'NRF [m²]', 'Umfang [m]', 'lichte Höhe [m]',
               'Boden', 'Wand', 'Decke', 'Sockel', 'Bemerkung']
    rows = []
    for r in rooms:
        area, height, note = r['area'], r['height'], ''
        no = r['no']
        if r['slot'] == '2.OG|N|12.0':
            no = '2.06'                      # the Raumbuch has the right number; the model has 2.05 twice
        if no == '0.03':                     # Café: Raumbuch older than the model
            area, note = 104.50, 'Theke noch nach altem Stand'
        if no == '1.03':                     # Medienraum: lowered ceiling only in the Raumbuch
            height, note = 3.20, 'abgehängte Decke'
        if no == '2.03':                     # Zeitschriften: area differs
            area = 112.30
        if r['height'] is None:
            note = 'LH offen (Regalanlage)'
        rows.append([no, r['name'], r['storey'], area, r['perimeter'], height, r['floor'], r['wall'], r['ceiling'],
                     r['skirting'], note])
    write_table(ws, 5, headers, rows, [9, 26, 8, 10, 11, 13, 14, 14, 14, 14, 26], {4: '0.00', 5: '0.00', 6: '0.00'})
    save_xlsx(wb, os.path.join(out_dir(SLUG), '03_Raumbuch_Kranhafen.xlsx'))


IDS = '''<?xml version="1.0" encoding="UTF-8"?>
<!-- Fiktive Informationsanforderung von Büro Muster Architekten für das Demoprojekt
     Kulturspeicher Kranhafen. Frei erfunden, keine Vorgabe eines echten Auftraggebers.
     Format: buildingSMART IDS 1.0 (nicht gegen die XSD geprüft). -->
<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS"
         xmlns:xs="http://www.w3.org/2001/XMLSchema"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://standards.buildingsmart.org/IDS http://standards.buildingsmart.org/IDS/1.0/ids.xsd">
  <ids:info>
    <ids:title>Kulturspeicher Kranhafen – Modellanforderungen Ausbau (fiktiv)</ids:title>
    <ids:copyright>Büro Muster Architekten (fiktiv)</ids:copyright>
    <ids:version>1.0</ids:version>
    <ids:description>Raumnummer und Nettofläche je Raum, Feuerwiderstand je Tür aus der Büroliste.</ids:description>
    <ids:author>planung@buero-muster.example</ids:author>
    <ids:date>2026-10-05</ids:date>
    <ids:purpose>Mengenermittlung Ausbau und Türliste</ids:purpose>
    <ids:milestone>Entwurfsplanung</ids:milestone>
  </ids:info>
  <ids:specifications>
    <ids:specification name="Raum hat Raumnummer" ifcVersion="IFC4" identifier="KH-01"
        description="Jeder Raum trägt seine Raumnummer in Pset_SpaceCommon.Reference."
        instructions="Raumnummer wie im Raumbuch, Format Geschoss.Laufnummer.">
      <ids:applicability minOccurs="1" maxOccurs="unbounded">
        <ids:entity><ids:name><ids:simpleValue>IFCSPACE</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:property dataType="IFCIDENTIFIER" cardinality="required">
          <ids:propertySet><ids:simpleValue>Pset_SpaceCommon</ids:simpleValue></ids:propertySet>
          <ids:baseName><ids:simpleValue>Reference</ids:simpleValue></ids:baseName>
        </ids:property>
      </ids:requirements>
    </ids:specification>
    <ids:specification name="Raum hat Nettofläche" ifcVersion="IFC4" identifier="KH-02"
        description="Jeder Raum trägt NetFloorArea in Qto_SpaceBaseQuantities."
        instructions="Fläche in m², aus dem Autorensystem, nicht von Hand.">
      <ids:applicability minOccurs="1" maxOccurs="unbounded">
        <ids:entity><ids:name><ids:simpleValue>IFCSPACE</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:property dataType="IFCAREAMEASURE" cardinality="required">
          <ids:propertySet><ids:simpleValue>Qto_SpaceBaseQuantities</ids:simpleValue></ids:propertySet>
          <ids:baseName><ids:simpleValue>NetFloorArea</ids:simpleValue></ids:baseName>
        </ids:property>
      </ids:requirements>
    </ids:specification>
    <ids:specification name="Tür hat Feuerwiderstand aus der Büroliste" ifcVersion="IFC4" identifier="KH-03"
        description="Jede Tür trägt Pset_DoorCommon.FireRating mit einem Wert aus der Liste des Büros."
        instructions="Türen ohne Anforderung erhalten den Wert ohne, nicht ein leeres Feld.">
      <ids:applicability minOccurs="1" maxOccurs="unbounded">
        <ids:entity><ids:name><ids:simpleValue>IFCDOOR</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>
        <ids:property dataType="IFCLABEL" cardinality="required">
          <ids:propertySet><ids:simpleValue>Pset_DoorCommon</ids:simpleValue></ids:propertySet>
          <ids:baseName><ids:simpleValue>FireRating</ids:simpleValue></ids:baseName>
          <ids:value>
            <xs:restriction base="xs:string">
              <xs:enumeration value="ohne"/>
              <xs:enumeration value="RS"/>
              <xs:enumeration value="T30"/>
              <xs:enumeration value="T30-RS"/>
              <xs:enumeration value="T90"/>
            </xs:restriction>
          </ids:value>
        </ids:property>
      </ids:requirements>
    </ids:specification>
  </ids:specifications>
</ids:ids>
'''

COST = [  # KG, Bezeichnung, Gewerk, Menge, Einheit, EP netto
    ('300', 'Baustelleneinrichtung, Gerüst', 'Baustelleneinrichtung', 1, 'psch', 285000),
    ('300', 'Rückbau, Schadstoffsanierung', 'Abbruch / Schadstoffe', 1, 'psch', 410000),
    ('300', 'Gründung, Ertüchtigung Bestand', 'Rohbau', 960, 'm²', 310),
    ('300', 'Tragwerk, Deckenverstärkung', 'Rohbau', 3840, 'm²', 145),
    ('300', 'Fassade Klinker reinigen, verfugen', 'Fassade', 2150, 'm²', 165),
    ('300', 'Fenster Holz, Nachbau', 'Fenster', 118, 'St', 4200),
    ('300', 'Dach, Dämmung, Eindeckung', 'Dach', 1010, 'm²', 290),
    ('300', 'Trockenbauwände und Unterdecken', 'Trockenbau', 2600, 'm²', 98),
    ('300', 'Estrich', 'Estrich', 3240, 'm²', 42),
    ('300', 'Bodenbeläge Linoleum, Parkett, Terrazzo', 'Bodenbelag', 3240, 'm²', 96),
    ('300', 'Fliesen', 'Fliesen', 260, 'm²', 120),
    ('300', 'Maler, Silikat, Mauerwerk reinigen', 'Maler', 7800, 'm²', 19),
    ('300', 'Innentüren', 'Tischler', 74, 'St', 2350),
    ('300', 'Treppen, Geländer, Stahlbau', 'Schlosser', 1, 'psch', 365000),
    ('400', 'Abwasser, Wasser', 'Sanitär', 1, 'psch', 340000),
    ('400', 'Wärmeversorgung', 'Heizung', 1, 'psch', 520000),
    ('400', 'Lüftung Saal und Lesesäle', 'Lüftung', 1, 'psch', 780000),
    ('400', 'Starkstrom, Beleuchtung', 'Elektro', 1, 'psch', 690000),
    ('400', 'Fernmelde, Medientechnik', 'Elektro Schwachstrom', 1, 'psch', 260000),
    ('400', 'Aufzug', 'Aufzug', 2, 'St', 98000),
    ('400', 'Bühnentechnik Saal', 'Bühnentechnik', 1, 'psch', 240000),
    ('400', 'Gebäudeautomation', 'MSR', 1, 'psch', 185000),
]


def kosten():
    wb, ws = new_sheet('Kostenberechnung KG 300/400 nach Gewerken', 'Kostenberechnung', PROJECT, '12.10.2026',
                       'Fiktive Kalkulationsansätze, keine Angebotspreise. Beträge netto, ohne Nebenkosten (KG 700).')
    headers = ['KG', 'Bezeichnung', 'Gewerk', 'Menge', 'Einheit', 'EP netto [€]', 'Betrag netto [€]']
    rows = []
    sums = {}
    for kg, name, gw, q, u, ep in COST:
        amount = round(q * ep, 2)
        sums[kg] = sums.get(kg, 0) + amount
        rows.append([kg, name, gw, q, u, ep, amount])
    rows.append(['300', 'Summe KG 300', '', None, '', None, sums['300']])
    rows.append(['400', 'Summe KG 400', '', None, '', None, sums['400']])
    rows.append(['', 'Summe KG 300 + 400', '', None, '', None, sums['300'] + sums['400']])
    write_table(ws, 5, headers, rows, [6, 40, 22, 9, 8, 14, 16], {4: '#,##0', 6: '#,##0.00', 7: '#,##0.00'})
    save_xlsx(wb, os.path.join(out_dir(SLUG), '05_Kostenberechnung_Kranhafen.xlsx'))
    return sums


TERMINE = [  # Nr, Vorgang, Gewerk, Beginn, Ende, Vorgänger (Ende-Anfang)
    (1, 'Baustelleneinrichtung', 'Baustelleneinrichtung', '2027-03-01', '2027-03-19', ''),
    (2, 'Rückbau und Schadstoffsanierung', 'Abbruch / Schadstoffe', '2027-03-22', '2027-06-04', '1'),
    (3, 'Rohbau: Gründung und Deckenverstärkung', 'Rohbau', '2027-06-07', '2027-11-12', '2'),
    (4, 'Dach', 'Dach', '2027-11-15', '2028-01-28', '3'),
    (5, 'Fassade Klinker', 'Fassade', '2027-11-15', '2028-03-10', '3'),
    (6, 'Fenster', 'Fenster', '2028-03-13', '2028-05-05', '5'),
    (7, 'Haustechnik Rohinstallation', 'Sanitär / Heizung / Lüftung / Elektro', '2027-11-15', '2028-03-31', '3'),
    (8, 'Trockenbau', 'Trockenbau', '2028-05-08', '2028-07-14', '6;7'),
    (9, 'Estrich', 'Estrich', '2028-04-03', '2028-05-19', '7'),
    (10, 'Fliesen', 'Fliesen', '2028-05-22', '2028-06-23', '9'),
    (11, 'Maler', 'Maler', '2028-07-17', '2028-09-15', '8'),
    (12, 'Bodenbeläge', 'Bodenbelag', '2028-09-18', '2028-10-27', '9;11'),
    (13, 'Innentüren', 'Tischler', '2028-09-18', '2028-10-20', '11'),
    (14, 'Bühnentechnik und Medien', 'Bühnentechnik', '2028-07-17', '2028-09-29', '8'),
    (15, 'Inbetriebnahme, Abnahmen', 'alle', '2028-10-30', '2028-12-01', '12;13;14'),
]


def workdays(a, b):
    d, n = a, 0
    while d <= b:
        if d.weekday() < 5:
            n += 1
        d += datetime.timedelta(days=1)
    return n


def termine():
    wb, ws = new_sheet('Bauzeitenplan (Rahmentermine)', 'Bauzeitenplan', PROJECT, '12.10.2026')
    headers = ['Nr.', 'Vorgang', 'Gewerk', 'Beginn', 'Ende', 'Dauer [AT]', 'Vorgänger (Ende-Anfang)']
    rows = []
    for nr, name, gw, b, e, pre in TERMINE:
        b, e = datetime.date.fromisoformat(b), datetime.date.fromisoformat(e)
        rows.append([nr, name, gw, b, e, workdays(b, e), pre])
    write_table(ws, 5, headers, rows, [5, 40, 34, 12, 12, 10, 10])
    save_xlsx(wb, os.path.join(out_dir(SLUG), '06_Bauzeitenplan_Kranhafen.xlsx'))


def main():
    v1 = rooms_v1()
    build_ifc(v1, '05.10.2026', '01_Kranhafen_Modell_Stand-2026-10-05.ifc', 1)
    v2 = rooms_v2()
    build_ifc(v2, '19.10.2026', '02_Kranhafen_Modell_Stand-2026-10-19.ifc', 2)
    raumbuch(v1)
    write_text(os.path.join(out_dir(SLUG), '04_Modellanforderungen_Kranhafen.ids'), IDS)
    sums = kosten()
    termine()
    print(f'{SLUG}: {len(v1)} / {len(v2)} Räume, KG300 {de(sums["300"])} €, KG400 {de(sums["400"])} €')


if __name__ == '__main__':
    main()
