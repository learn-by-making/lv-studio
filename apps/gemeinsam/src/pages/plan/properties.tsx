/**
 * „Eigenschaften“ of the PDF tool: the chosen marking, the chosen region (Ausschnitt, PW6: name, scale, „Maßstab
 * setzen“, „An zwei Punkten kalibrieren“, „Ausschnitt löschen“), or — with none chosen — the document with the page's
 * regions. A marking's „Maßstab“ names the region whose scale holds for it, and says why none holds.
 *
 * The first line says „Markierung“ and its Betreff (no plaque: a Kürzel stands only in the Baukasten).
 * Tabs Markierung · Messung · Maßstab: „Markierung“ shows all groups one under the other, each other tab its own
 * group. No Status and no LV-Position (PF, 13 Dec 2026: the OZ shift during a takeoff; a marking from an older file
 * keeps both, unseen). Fields to edit are white (Betreff, Ebene,
 * Raum, Notiz; a stamp's word and initials), set or computed ones grey (Typ, Seite, the
 * measurement, the scale). A missing value says „fehlt“ and why, never 0. An area shows its net value,
 * gross and the sum of its deductions, and each deduction with its size, its switch „abziehen ·
 * übermessen“ (the planner's choice; nothing is proposed, no VOB/C rule) and what is wrong with it.
 * A Länge, Polylinie, Umfang or Fläche takes a height (Höhe (Z), metres, decimal comma), and the planner chooses
 * which quantity counts: the measurement or the Wandfläche / Volumen, each shown with its formula. A Radius
 * and a Durchmesser show their value; the formula and the Typ say how the circle was given.
 *
 * „Markierung“ ends with the marking's look (PW5): its colour by name from the palette and its line, the tool
 * it was drawn with, and on a Legende whether it fills itself from the tools used on its page.
 *
 * The planner's own columns (PW4) follow on „Markierung“ as „Eigene Spalten“: a text, a number (decimal comma;
 * empty is none, never 0) or a choice of the column's options per marking; a formula column shows its value with
 * the formula in words, or why it has none.
 *
 * An explanation (how a region's scale holds, that openings are not deducted from a wall area) is a tip beside its
 * field (`Explain`), never a sentence on the surface. A shared part: no class, no colour, no word of its own.
 */
import {
  cellText,
  columnCells,
  DEDUCTION_MODES,
  type DeductionMode,
  type DeductionRow,
  foundMarks,
  isMeasuringKind,
  KIND_WORD,
  kindLine,
  LINE_KINDS,
  type LineKind,
  type MarkColour,
  type Markup,
  type MarkupColumn,
  markupRow,
  type MarkupRow,
  type QuantityChoice,
  quantityChoices,
  type Region,
  readGermanNumber,
  regionsOn,
  roomOriginWords,
  rowValueText,
  STAMP_WORDS,
  type StampWord,
  germanNumber,
  scaleFor,
  scaleText,
  toolLegend,
} from '@lv-studio/plaene';
import { Fragment, useEffect, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Button, Field, FieldChoice, FieldGroup, Fields, FieldText, Note, Segments, Tabs, TypeRow } from '../../controls/kit.js';
import { scaleWord } from './bar.js';
import { ColourSwatches } from './colour-swatches.js';
import { Explain } from './explain.js';
import { type PlanSession, type PlanState, usePlan } from './session.js';

type Tab = 'markierung' | 'messung' | 'massstab';
const TABS: readonly Tab[] = ['markierung', 'messung', 'massstab'];

export interface PlanPropertiesProps {
  session: PlanSession | null;
}

export function PlanProperties({ session }: PlanPropertiesProps) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const st = usePlan(session, (s) => s);
  const [tab, setTab] = useState<Tab>('markierung');
  if (!session || !st) return <Note data={{ 'data-plan-properties': 'leer' }}>{t.noDocument}</Note>;
  const m = session.selectedMarking();
  if (!m) {
    const region = session.selectedRegionNow();
    return region ? <RegionProperties key={region.id} session={session} region={region} /> : <DocumentProperties session={session} st={st} />;
  }
  const row = markupRow(m, session.markings.calibrations.get(m.seite), session.regions);
  const all = tab === 'markierung';
  return (
    <div data-plan-properties="markierung" data-plan-properties-of={m.id}>
      <TypeRow kind={t.marking} name={m.bezeichnung || KIND_WORD[m.art]} />
      <Tabs label={t.properties} tabs={TABS.map((x) => [x, t.tabs[x] ?? x] as const)} value={tab} onChoose={setTab} each="data-plan-properties-tab" />
      <Fields>
        {all ? <MarkingFields session={session} m={m} /> : null}
        {all || tab === 'messung' ? <MeasureFields session={session} m={m} row={row} heading={all} /> : null}
        {all || tab === 'massstab' ? <ScaleFields session={session} m={m} heading={all} /> : null}
        {all && session.columns.length > 0 ? <ColumnFields session={session} m={m} row={row} columns={session.columns} /> : null}
      </Fields>
    </div>
  );
}

function MarkingFields({ session, m }: { session: PlanSession; m: Markup }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const f = t.field;
  const edit = (field: keyof Markup) => (value: string) => session.change(m.id, (x) => ({ ...x, [field]: value }), `${m.id}:${field}`);
  return (
    <>
      <Field name={f.kind} set data={{ 'data-plan-field': 'typ' }}>
        {kindLine(m)}
      </Field>
      <FieldText name={f.subject} value={m.bezeichnung} onChange={edit('bezeichnung')} data={{ 'data-plan-field': 'betreff' }} />
      <FieldText name={f.layer} value={m.ebene ?? ''} placeholder={t.noLayer} onChange={edit('ebene')} data={{ 'data-plan-field': 'ebene' }} />
      <Field name={f.page} set data={{ 'data-plan-field': 'seite' }}>
        {String(m.seite)}
      </Field>
      {m.art === 'stempel' && m.stempel ? (
        <>
          <FieldChoice
            name={f.word}
            value={m.stempel.wort}
            options={STAMP_WORDS.map((w) => [w, w] as const)}
            onChoose={(w: StampWord) => session.change(m.id, (x) => (x.stempel ? { ...x, stempel: { ...x.stempel, wort: w } } : x))}
            data={{ 'data-plan-field': 'wort' }}
          />
          <FieldText
            name={f.initials}
            value={m.stempel.kuerzel}
            onChange={(v) => session.change(m.id, (x) => (x.stempel ? { ...x, stempel: { ...x.stempel, kuerzel: v } } : x), `${m.id}:kuerzel`)}
            data={{ 'data-plan-field': 'kuerzel' }}
          />
          <Field name={f.date} set>
            {m.stempel.datum.split('-').reverse().join('.')}
          </Field>
        </>
      ) : null}
      <FieldText name={f.room} value={m.raum ?? ''} onChange={edit('raum')} data={{ 'data-plan-field': 'raum' }} />
      <FieldText name={f.note} value={m.notiz} onChange={edit('notiz')} data={{ 'data-plan-field': 'notiz' }} />
      <LookFields session={session} m={m} />
    </>
  );
}

/** The marking with `key` set to `value`, or without it (`null`). */
function withField<K extends 'farbe' | 'linie' | 'ausWerkzeugen'>(m: Markup, key: K, value: Markup[K] | null): Markup {
  if (value !== null && value !== undefined) return m[key] === value ? m : { ...m, [key]: value };
  if (m[key] === undefined) return m;
  const { [key]: _, ...rest } = m;
  return rest as Markup;
}

/**
 * The marking's colour (a name of the design system's palette, or the layout's standard) and line, the tool it
 * was drawn with; a Legende chooses whether it shows its Betreff and Notiz or fills itself from the tools used on
 * its page (live: computed each time it is drawn).
 */
function LookFields({ session, m }: { session: PlanSession; m: Markup }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const f = t.lookField;
  const legend = m.art === 'legende' ? toolLegend(session.markings.markups, session.markings.calibrations, m.seite, session.regions) : [];
  return (
    <>
      {/* swatches instead of words (14 Dec 2026), each with its word as name and tooltip */}
      <Field name={f.colour} data={{ 'data-plan-field': 'farbe' }}>
        <ColourSwatches label={f.colour} value={m.farbe ?? null} onChoose={(c: MarkColour | null) => session.change(m.id, (x) => withField(x, 'farbe', c))} />
      </Field>
      <FieldChoice
        name={f.line}
        value={m.linie ?? 'durchgezogen'}
        options={LINE_KINDS.map((l) => [l, t.lineWord[l] ?? l] as const)}
        onChoose={(l: LineKind) => session.change(m.id, (x) => withField(x, 'linie', l === 'durchgezogen' ? null : l))}
        data={{ 'data-plan-field': 'linie' }}
      />
      {m.werkzeug ? (
        <Field name={f.tool} set data={{ 'data-plan-field': 'werkzeug' }}>
          {m.werkzeug.name}
        </Field>
      ) : null}
      {m.art === 'legende' ? (
        <Field name={f.legendFill} data={{ 'data-plan-field': 'legende-inhalt' }}>
          <Segments
            label={t.legendFillLabel}
            value={m.ausWerkzeugen ? 'werkzeuge' : 'eigen'}
            options={(['eigen', 'werkzeuge'] as const).map((x) => [x, t.legendFillWord[x] ?? x] as const)}
            onChoose={(x) => session.change(m.id, (y) => withField(y, 'ausWerkzeugen', x === 'werkzeuge' ? true : null))}
            each="data-plan-legend-fill"
          />
          {m.ausWerkzeugen ? <Explain text={legend.length > 0 ? t.legendLive : t.legendNoTools} data={{ 'data-plan-legend-live': '' }} /> : null}
        </Field>
      ) : null}
    </>
  );
}

function MeasureFields({ session, m, row, heading }: { session: PlanSession; m: Markup; row: MarkupRow; heading: boolean }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const f = t.field;
  // Länge, Polylinie and Fläche show their measurement here; the quantity that counts may be a derived one
  const measured = row.grundmass ?? row;
  const value = rowValueText(measured);
  const shown = value ?? (measured.grund ? t.missing(measured.grund) : t.noValue);
  const missing = measured.grund ? t.missing(measured.grund) : t.noValue;
  const derived = row.grundmass ? <DerivedFields session={session} m={m} row={row} /> : null;
  const fields = (() => {
    if (!isMeasuringKind(m.art)) return <Note>{t.noMeasure}</Note>;
    if (m.art === 'flaeche') {
      const cuts = row.abzuege;
      return (
        <>
          <Field name={f.area} set data={{ 'data-plan-field': 'menge' }}>
            {shown}
          </Field>
          {cuts.length > 0 ? (
            <Field name={f.gross} set data={{ 'data-plan-field': 'brutto' }}>
              {row.brutto === null ? missing : `${germanNumber(row.brutto, 2)} m²`}
            </Field>
          ) : null}
          <Field name={f.perimeter} set data={{ 'data-plan-field': 'umfang' }}>
            {row.umfang === null ? missing : `${germanNumber(row.umfang, 2)} m`}
          </Field>
          <Field name={f.deductions} set data={{ 'data-plan-field': 'abzuege' }}>
            {cuts.length === 0 ? t.noDeductions : row.abzug === null ? missing : `${germanNumber(row.abzug, 2)} m²`}
          </Field>
          {cuts.map((d) => (
            <DeductionField key={d.id} session={session} areaId={m.id} d={d} />
          ))}
          <Field name="">
            <Button small kind="link" label={t.drawDeductionTip} onClick={() => session.setTool('abzug')} data={{ 'data-plan-draw-deduction': '' }}>
              {t.drawDeduction}
            </Button>
          </Field>
          <Field name={f.corners} set data={{ 'data-plan-field': 'eckpunkte' }}>
            {String(row.eckpunkte ?? m.punkte.length)}
          </Field>
          {/* an area from „Raum per Klick“ (PW14) says where it came from; one drawn by hand says nothing */}
          {m.ausRaumerkennung ? (
            <Field name={f.origin} set data={{ 'data-plan-field': 'herkunft' }}>
              {roomOriginWords(m.ausRaumerkennung)}
            </Field>
          ) : null}
          {derived}
        </>
      );
    }
    const name =
      m.art === 'zaehlen' ? f.count : m.art === 'winkel' ? f.angle : m.art === 'radius' ? f.radius : m.art === 'durchmesser' ? f.diameter : m.art === 'umfang' ? f.perimeter : f.length;
    return (
      <>
        <Field name={name} set data={{ 'data-plan-field': 'menge' }}>
          {shown}
        </Field>
        {m.art === 'zaehlen' ? (
          <Field name={f.origin} set data={{ 'data-plan-field': 'herkunft' }}>
            {t.countOrigin(m.punkte.length, foundMarks(m))}
          </Field>
        ) : null}
        {m.art === 'strecke' || m.art === 'polylinie' || m.art === 'radius' || m.art === 'durchmesser' ? (
          <Field name={f.points} set>
            {String(m.punkte.length)}
          </Field>
        ) : null}
        {m.art === 'umfang' ? (
          <Field name={f.corners} set data={{ 'data-plan-field': 'eckpunkte' }}>
            {String(row.eckpunkte ?? m.punkte.length)}
          </Field>
        ) : null}
        {derived}
      </>
    );
  })();
  // the formula of the quantity that counts; while the measurement counts, the derived one's formula beside it
  const other = row.grundmass && row.menge === quantityChoices(m.art)?.[0] ? row.abgeleitet?.formel : '';
  return (
    <>
      {heading ? <FieldGroup>{t.groups.measure}</FieldGroup> : null}
      {fields}
      {isMeasuringKind(m.art) && row.formel ? <Note data={{ 'data-plan-formula': '' }}>{row.formel}</Note> : null}
      {other ? <Note data={{ 'data-plan-formula': 'abgeleitet' }}>{other}</Note> : null}
    </>
  );
}

/**
 * The height (Höhe (Z), the measure perpendicular to the plan) of a Länge, Polylinie, Umfang or Fläche (metres,
 * typed with a decimal comma), the choice which quantity counts, and the derived quantity — Wandfläche or
 * Volumen — with its value or why it has none. The derived quantity is shown once there is a height, or it is chosen.
 */
function DerivedFields({ session, m, row }: { session: PlanSession; m: Markup; row: MarkupRow }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const f = t.field;
  const choices = quantityChoices(m.art);
  if (!choices || !row.menge || !row.abgeleitet) return null;
  const derived = row.abgeleitet;
  const wall = choices[1] === 'wandflaeche';
  const given = row.hoehe !== null;
  return (
    <>
      <NumberField key={`${m.id}:hoehe`} name={f.height} hint={t.heightHint} value={m.hoehe} onValue={(v) => session.setMeasure(m.id, v)} data={{ 'data-plan-field': 'hoehe' }} />
      <Field name={f.counts} data={{ 'data-plan-field': 'zaehlt', 'data-tip-anchor': 'zaehlt-als' }}>
        <Segments
          label={t.countsLabel}
          value={row.menge}
          options={choices.map((c) => [c, t.quantityWord[c] ?? c] as const)}
          onChoose={(c: QuantityChoice) => session.setQuantity(m.id, c)}
          each="data-plan-quantity"
        />
      </Field>
      {given || row.menge === choices[1] ? (
        <Field name={wall ? f.wallArea : f.volume} set data={{ 'data-plan-field': 'abgeleitet' }}>
          {rowValueText(derived) ?? (derived.grund ? t.missing(derived.grund) : t.noValue)}
          {wall ? <Explain text={t.noOpenings} data={{ 'data-plan-no-openings': '' }} /> : null}
        </Field>
      ) : null}
    </>
  );
}

/** A number as typed (German, decimal comma), with an optional tooltip. Empty or not a number: none — missing, never 0; the note says so. */
function NumberField({
  name,
  hint,
  value,
  onValue,
  data,
}: {
  name: string;
  hint?: string;
  value: number | undefined;
  onValue: (v: number | null) => void;
  data: Readonly<Record<`data-${string}`, string>>;
}) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const [text, setText] = useState(() => (value === undefined ? '' : String(value).replace('.', ',')));
  // undo and redo change the value from outside: the field follows (a text that means the value stays as typed)
  useEffect(() => {
    setText((now) => ((readGermanNumber(now) ?? undefined) === value ? now : value === undefined ? '' : String(value).replace('.', ',')));
  }, [value]);
  const wrong = text.trim() !== '' && readGermanNumber(text) === null;
  return (
    <>
      <FieldText
        name={name}
        value={text}
        placeholder={t.noMeasureValue}
        {...(hint ? { tip: hint } : {})}
        onChange={(v) => {
          setText(v);
          onValue(readGermanNumber(v));
        }}
        data={data}
      />
      {wrong ? <Note data={{ 'data-plan-not-a-number': '' }}>{t.notANumber(text.trim())}</Note> : null}
    </>
  );
}

/** One deduction of the area: its size, the switch „abziehen · übermessen“, „Entfernen“, and what is wrong with it. */
function DeductionField({ session, areaId, d }: { session: PlanSession; areaId: string; d: DeductionRow }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  return (
    <>
      <Field name={t.deduction(d.nr)} data={{ 'data-plan-field': 'abzug', 'data-plan-deduction-of': d.id }}>
        <span data-plan-deduction-value="">{d.wert === null ? t.noValue : `${germanNumber(d.wert, 2)} m²`}</span>
        <Segments
          label={t.deductionMode(d.nr)}
          value={d.modus}
          options={DEDUCTION_MODES.map((x) => [x, t.deductionModes[x]] as const)}
          onChoose={(x: DeductionMode) => session.setDeductionMode(areaId, d.id, x)}
          each="data-plan-deduction-mode"
        />
        <Button small kind="link" label={t.removeDeductionTip(d.nr)} onClick={() => session.removeDeduction(areaId, d.id)} data={{ 'data-plan-deduction-remove': '' }}>
          {t.removeDeduction}
        </Button>
      </Field>
      {d.problem ? <Note data={{ 'data-plan-deduction-problem': '' }}>{d.problem}</Note> : null}
    </>
  );
}

/** The scale that holds for the marking (`scaleFor`: the page's, or the region's holding all its points) and, where none holds, why. */
function ScaleFields({ session, m, heading }: { session: PlanSession; m: Markup; heading: boolean }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const cal = session.markings.calibrations.get(m.seite);
  const holds = scaleFor(m, cal, session.regions);
  const region = holds.region;
  // a count and an angle need no scale: no reason to give for them
  const needsScale = isMeasuringKind(m.art) && m.art !== 'zaehlen' && m.art !== 'winkel';
  if (region) {
    return (
      <>
        {heading ? <FieldGroup>{t.groups.scale}</FieldGroup> : null}
        <Field name={t.field.region} set data={{ 'data-plan-field': 'ausschnitt' }}>
          {region.name}
        </Field>
        <Field name={t.field.scale} set data={{ 'data-plan-field': 'massstab' }}>
          {scaleWord(region.kalibrierung, t)}
        </Field>
        <Field name={t.field.calibrated} set>
          {region.kalibrierung ? region.kalibrierung.satz : t.notCalibrated}
        </Field>
        <Field name="">
          <Button small kind="link" label={t.chooseRegion(region.name)} onClick={() => session.selectRegion(region.id)} data={{ 'data-plan-to-region': '' }}>
            {t.chooseRegion(region.name)}
          </Button>
        </Field>
        {!holds.ok && needsScale ? <Note data={{ 'data-plan-scale-reason': '' }}>{holds.grund}</Note> : null}
      </>
    );
  }
  return (
    <>
      {heading ? <FieldGroup>{t.groups.scale}</FieldGroup> : null}
      <Field name={t.field.scale} set data={{ 'data-plan-field': 'massstab' }}>
        {scaleWord(cal, t)}
      </Field>
      {!holds.ok && needsScale && cal?.bestaetigt ? <Note data={{ 'data-plan-scale-reason': '' }}>{holds.grund}</Note> : null}
      {cal ? (
        <Field name={t.field.calibrated} set>
          {cal.satz}
        </Field>
      ) : (
        <Field name={t.field.calibrated} set>
          <Button small kind="link" onClick={() => session.setTool('kalibrieren')} data={{ 'data-plan-to-calibrate': '' }}>
            {t.calibrate}
          </Button>
        </Field>
      )}
    </>
  );
}

/** The marking's values of the planner's own columns: text, number and choice to fill in, a formula's value with its words or why it has none. */
function ColumnFields({ session, m, row, columns }: { session: PlanSession; m: Markup; row: MarkupRow; columns: readonly MarkupColumn[] }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const cells = columnCells(row, columns);
  return (
    <>
      <FieldGroup>{t.ownColumns}</FieldGroup>
      {columns.map((c, i) => {
        const cell = cells[i];
        const name = c.einheit?.trim() ? `${c.name} (${c.einheit.trim()})` : c.name;
        const value = m.werte?.[c.id];
        const data = { 'data-plan-field': 'spalte', 'data-plan-own-field': c.id } as const;
        if (c.art === 'text') return <FieldText key={c.id} name={name} value={typeof value === 'string' ? value : ''} onChange={(v) => session.setValue(m.id, c.id, v)} data={data} />;
        if (c.art === 'zahl')
          return <NumberField key={`${m.id}:${c.id}`} name={name} value={typeof value === 'number' ? value : undefined} onValue={(v) => session.setValue(m.id, c.id, v)} data={data} />;
        if (c.art === 'auswahl') {
          const options = c.optionen ?? [];
          const chosen = typeof value === 'string' ? value : '';
          // a value whose option was removed stays, offered and said, until another is chosen
          const list = chosen !== '' && !options.includes(chosen) ? [...options, chosen] : options;
          return (
            <Fragment key={c.id}>
              <FieldChoice name={name} value={chosen} options={[['', t.noChoice] as const, ...list.map((o) => [o, o] as const)]} onChoose={(v: string) => session.setValue(m.id, c.id, v === '' ? null : v)} data={data} />
              {cell?.fremd ? <Note data={{ 'data-plan-not-in-options': '' }}>{t.notInOptions(chosen)}</Note> : null}
            </Fragment>
          );
        }
        const shown = cell ? cellText(cell) : null;
        return (
          <Fragment key={c.id}>
            <Field name={name} set data={data}>
              {shown ?? t.missing(cell?.grund ?? t.withoutValue)}
            </Field>
            {shown && cell?.formel ? <Note data={{ 'data-plan-formula': 'spalte' }}>{cell.formel}</Note> : null}
          </Fragment>
        );
      })}
    </>
  );
}

/** Without a chosen marking: the document — its file, its pages, the page on screen and its scale. */
function DocumentProperties({ session, st }: { session: PlanSession; st: PlanState }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const f = t.field;
  const cal = session.markings.calibrations.get(st.page);
  const pageRegions = regionsOn(session.regions, st.page);
  return (
    <div data-plan-properties="dokument">
      <TypeRow kind={t.document} name={session.name} />
      <Fields>
        <Field name={f.file} set>
          {session.name}
        </Field>
        <Field name={f.pages} set>
          {st.pages ? String(st.pages) : t.loads}
        </Field>
        <Field name={f.page} set>
          {String(st.page)}
        </Field>
        <Field name={f.pageScale} set data={{ 'data-plan-field': 'massstab' }}>
          {scaleWord(cal, t)}
        </Field>
        {cal ? (
          <Field name={f.calibrated} set>
            {cal.satz}
          </Field>
        ) : (
          <Field name="">
            <Button small kind="link" onClick={() => session.setTool('kalibrieren')} data={{ 'data-plan-to-calibrate': '' }}>
              {t.calibrate}
            </Button>
          </Field>
        )}
        <Field name={t.markings} set>
          {String(session.markings.markups.length)}
        </Field>
        <FieldGroup>{t.regions}</FieldGroup>
        {pageRegions.length === 0 ? (
          <Field name="" set data={{ 'data-plan-no-regions': '' }}>
            {t.noRegions}
            <Explain text={t.noRegionsTip} />
          </Field>
        ) : (
          pageRegions.map((r) => (
            <Field key={r.id} name={r.name} data={{ 'data-plan-region-item': r.id }}>
              <Button small kind="link" label={t.chooseRegion(r.name)} onClick={() => session.selectRegion(r.id)}>
                {scaleWord(r.kalibrierung, t)}
              </Button>
            </Field>
          ))
        )}
      </Fields>
    </div>
  );
}

/**
 * A chosen region (Ausschnitt, PW6): its name (the planner's; a name that is empty or taken on the page stays in the
 * field with its reason), its page and scale; calibrate it as 1:n here or on two points with „Maßstab kalibrieren“
 * (which calibrates the chosen region); delete it. Each change is a step of the markings' undo.
 */
function RegionProperties({ session, region }: { session: PlanSession; region: Region }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const f = t.field;
  const [name, setName] = useState(region.name);
  const [problem, setProblem] = useState<string | null>(null);
  const [scale, setScale] = useState(region.kalibrierung ? scaleText(region.kalibrierung.massstab) : '');
  // undo and redo change the name from outside: the field follows (a typed name that means it stays as typed)
  useEffect(() => {
    setName((now) => (now.trim() === region.name ? now : region.name));
    setProblem(null);
  }, [region.name]);
  const k = region.kalibrierung;
  return (
    <div data-plan-properties="ausschnitt" data-plan-properties-of={region.id}>
      <TypeRow kind={t.region} name={region.name} />
      <Fields>
        <FieldText
          name={t.regionName}
          value={name}
          onChange={(v) => {
            setName(v);
            setProblem(session.renameRegion(region.id, v));
          }}
          data={{ 'data-plan-field': 'ausschnitt-name' }}
        />
        {problem ? <Note data={{ 'data-plan-region-problem': '' }}>{problem}</Note> : null}
        <Field name={f.page} set>
          {String(region.seite)}
        </Field>
        <Field name={f.scale} set data={{ 'data-plan-field': 'massstab' }}>
          {scaleWord(k, t)}
          <Explain text={t.regionRule} />
        </Field>
        <Field name={f.calibrated} set>
          {k ? k.satz : t.notCalibrated}
        </Field>
        <FieldText name={t.regionScaleInput} value={scale} onChange={setScale} data={{ 'data-plan-field': 'ausschnitt-massstab' }} />
        <Field name="">
          <Button small onClick={() => session.calibrateByScale(readGermanNumber(scale), t.noCount, region.id)} data={{ 'data-plan-region-scale': '' }}>
            {t.setScale}
          </Button>
          <Button small kind="link" label={t.regionOnPointsTip} onClick={() => session.setTool('kalibrieren')} data={{ 'data-plan-region-points': '' }}>
            {t.regionOnPoints}
          </Button>
        </Field>
        <Field name="">
          <Button small kind="link" label={t.removeRegionTip} onClick={() => session.removeRegion(region.id)} data={{ 'data-plan-region-remove': '' }}>
            {t.removeRegion}
          </Button>
        </Field>
      </Fields>
    </div>
  );
}
