/**
 * Werkzeug „Formblätter" as shared parts: one Datenliste feeds an award's forms.
 *
 * The parts only read and call: filling, completeness and every rule about what counts as done
 * live in `@lv-studio/formblaetter`, keeping and saving in the store (`own-settings/form-sheets.ts`). A
 * missing value reads „— fehlt", never 0; a proposed assignment says „vorgeschlagen" in words; a
 * form is ticked by hand, the program only proposes. A typed value is handed over on leaving the
 * field, not per keystroke.
 */
import { downloadBytes, useStore } from '@lv-studio/app-state';
import {
  type DataField,
  type DataSource,
  type DataValue,
  type FieldKind,
  type FieldSource,
  type FormSheet,
  formatted,
  CHECK_WORD,
  sourceRow,
} from '@lv-studio/formblaetter';
import { useState } from 'react';
import { type Design, useDesign } from '../controls/design.js';
import { Draft, ConfirmButton } from '../controls/parts.js';

const st = () => useStore.getState();
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME: Record<Format, string> = {
  pdf: 'application/pdf',
  xlsx: XLSX,
  csv: 'text/csv;charset=utf-8',
};
const KINDS: readonly FieldKind[] = ['text', 'mehrzeilig', 'datum', 'betrag', 'zahl', 'ja-nein'];
const SOURCES: readonly FieldSource['art'][] = [
  'daten',
  'formel',
  'fest',
  'ankreuzen',
  'hand',
  'offen',
];
const FORMATS = ['pdf', 'xlsx', 'csv'] as const;
const FORMULA_FORMATS = ['', 'text', 'datum', 'betrag', 'zahl'] as const;
type Format = (typeof FORMATS)[number];
type FileResult = { ok: true; name: string; inhalt: Uint8Array | string } | { ok: false; grund: string };

function useDownload() {
  const { services } = useDesign();
  return (d: FileResult, format: Format) => {
    if (d.ok) downloadBytes(d.name, d.inhalt, MIME[format]);
    else services.reportMessage(d.grund);
  };
}

/** Re-render on everything the Datenliste is computed from. */
function useData() {
  useStore((s) => s.project);
  useStore((s) => s.lvOptions);
  useStore((s) => s.formSheetValues);
  useStore((s) => s.formSheetCollection);
  useStore((s) => s.formSheetLists);
  return st().formSheetData();
}

/* ---------------- Sammlung ---------------- */

export function FormSheetCollection() {
  const example = useStore((s) => s.formSheetExample);
  const message = useStore((s) => s.formSheetMessage);
  const collection = useStore((s) => s.formSheetCollection);
  const { ui, texts, services, classes } = useDesign();
  const t = texts.formSheets;
  return (
    <div data-fb-sammlung>
      {example ? (
        <ui.Hint kind="beispiel" data={{ 'data-fb-beispiel': '' }}>
          {t.example}{' '}
          <ui.Button onClick={() => void st().formSheetExampleShow(false)}>
            {t.exampleBack}
          </ui.Button>
        </ui.Hint>
      ) : null}
      {message ? <ui.Hint kind="meldung">{message}</ui.Hint> : null}
      <p className={classes.small}>
        {t.numbers(collection.formblaetter.length, collection.eigeneFelder.length)}
      </p>
      <p className={`${classes.quiet} ${classes.small}`}>{t.local}</p>
      <ui.Row kind="aktionen">
        {!example ? (
          <ui.Button onClick={() => void st().formSheetExampleShow(true)}>
            {t.showExample}
          </ui.Button>
        ) : null}
        <ui.Button
          onClick={() => {
            const d = st().formSheetsFile();
            downloadBytes(d.name, d.content, 'application/json');
          }}
        >
          {t.backUpFile}
        </ui.Button>
        <ui.Button
          onClick={() =>
            services.chooseFile(
              '.json',
              (f) => void f.text().then((x) => services.reportMessage(st().formSheetsRead(x).text)),
            )
          }
        >
          {t.readFile}
        </ui.Button>
      </ui.Row>
    </div>
  );
}

/* ---------------- Datenliste ---------------- */

function ValueField({ f, w }: { f: DataField; w: DataValue | undefined }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.formSheets;
  const value = w?.wert ?? null;
  const placeholder = (
    <span className={`${classes.quiet} ${classes.small}`} data-fb-platzhalter>
      {t.placeholderOf(f.label)}
    </span>
  );
  const readOnly = f.herkunft === 'abgeleitet' || f.herkunft === 'liste';
  return (
    <ui.Row kind="aktionen" data={{ 'data-fb-feld': f.key }}>
      <span className={classes.quiet}>{f.label}</span>
      {readOnly ? (
        <>
          <span className={value === null ? classes.strong : undefined}>
            {value === null ? t.fehlt : formatted(value, f.art)}
          </span>
          <span className={`${classes.quiet} ${classes.small}`}>
            {w?.wie ?? ''} · {f.herkunft === 'liste' ? t.fromList : t.readOnly}
          </span>
        </>
      ) : (
        <>
          <Draft
            label={f.label}
            multiline={f.art === 'mehrzeilig'}
            date={f.art === 'datum'}
            wide={f.art === 'mehrzeilig'}
            value={value ?? ''}
            set={(v) => st().formSheetValueSet(f.key, v)}
          />
          {value === null ? (
            <span className={`${classes.quiet} ${classes.small}`}>{t.fehlt}</span>
          ) : null}
        </>
      )}
      {placeholder}
      {f.herkunft === 'eigen' ? (
        <ConfirmButton question={t.really} label={f.label} onYes={() => st().ownFieldRemove(f.key)}>
          {t.remove}
        </ConfirmButton>
      ) : null}
    </ui.Row>
  );
}

export function FormSheetDataList() {
  const { list: liste, values: werte } = useData();
  const { ui, texts, classes } = useDesign();
  const t = texts.formSheets;
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<FieldKind>('text');
  const groups = [...new Set(liste.map((f) => f.gruppe))];
  return (
    <ui.Section title={t.dataTitle} lead={t.dataLead} data={{ 'data-fb-datenliste': '' }}>
      {groups.map((g) => (
        <div key={g} data-fb-gruppe={g}>
          <p className={`${classes.strong} ${classes.small}`}>{g}</p>
          {liste
            .filter((f) => f.gruppe === g)
            .map((f) => (
              <ValueField key={f.key} f={f} w={werte.get(f.key)} />
            ))}
        </div>
      ))}
      <ui.Row kind="aktionen" data={{ 'data-fb-eigenes': '' }}>
        <span className={`${classes.strong} ${classes.small}`}>{t.ownTitle}</span>
        <ui.Input label={t.ownLabel} value={label} onChange={setLabel} />
        <ui.Choice
          label={t.ownKind}
          name="fb-eigenes-art"
          list
          value={kind}
          options={KINDS.map((a) => ({ value: a, label: t.kind[a] }))}
          onChoice={setKind}
        />
        <ui.Button
          disabled={label.trim() === ''}
          onClick={() => {
            st().ownFieldCreate(label, kind);
            setLabel('');
          }}
        >
          {t.create}
        </ui.Button>
      </ui.Row>
    </ui.Section>
  );
}

/* ---------------- Eigene Listen ---------------- */

function ListRow({ q }: { q: DataSource }) {
  const info = useStore((s) => s.project?.info);
  const { ui, texts, classes } = useDesign();
  const t = texts.formSheets;
  const found = sourceRow(q, {
    gewerk: info?.gewerk ?? '',
    vergabenummer: info?.vergabenummer ?? '',
  });
  return (
    <ui.Row kind="aktionen" data={{ 'data-fb-liste': q.id }}>
      <span className={classes.strong}>{q.name}</span>
      <span className={`${classes.quiet} ${classes.small}`}>
        {q.datei} ·{' '}
        {q.art === 'paare' ? t.listDetails(q.zeilen.length) : t.listTable(q.zeilen.length)}
      </span>
      {q.art === 'tabelle' ? (
        <>
          <ui.Choice
            label={`${q.name}: ${t.listKey}`}
            name={`fb-schluessel-${q.id}`}
            list
            value={q.schluessel ?? ''}
            options={[
              { value: '', label: t.listNo },
              ...q.spalten.map((s) => ({ value: s.key, label: s.label })),
            ]}
            onChoice={(v) => st().formSheetListKey(q.id, v === '' ? null : v)}
          />
          <ui.Choice
            label={`${q.name}: ${t.listRow}`}
            name={`fb-zeile-${q.id}`}
            list
            value={q.zeile === null ? '' : String(q.zeile)}
            options={[
              { value: '', label: t.listAutomatic },
              ...q.zeilen.map((z, i) => ({
                value: String(i),
                label: t.listRowWord(
                  i + 1,
                  q.spalten
                    .slice(0, 2)
                    .map((s) => z[s.key] ?? '—')
                    .join(' · '),
                ),
              })),
            ]}
            onChoice={(v) => st().formSheetListRow(q.id, v === '' ? null : Number(v))}
          />
          <span
            className={
              found.index === null
                ? `${classes.strong} ${classes.small}`
                : `${classes.quiet} ${classes.small}`
            }
          >
            {found.wie}
          </span>
        </>
      ) : null}
      <ConfirmButton question={t.really} label={q.name} onYes={() => st().formSheetListRemove(q.id)}>
        {t.remove}
      </ConfirmButton>
    </ui.Row>
  );
}

/** Own lists read in as sources of the Datenliste (Spaltenanalyse). */
export function FormSheetLists() {
  const lists = useStore((s) => s.formSheetLists);
  const { ui, texts, services, classes } = useDesign();
  const t = texts.formSheets;
  return (
    <ui.Section title={t.listTitle} lead={t.listsLead} data={{ 'data-fb-listen': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button
          onClick={() =>
            services.chooseFile(
              '.xlsx,.xlsm,.csv',
              (f) =>
                void f
                  .arrayBuffer()
                  .then((b) =>
                    st().formSheetListRead({ name: f.name, content: new Uint8Array(b) }),
                  )
                  .then((r) => services.reportMessage(r.text)),
            )
          }
        >
          {t.readList}
        </ui.Button>
      </ui.Row>
      {lists.length === 0 ? (
        <p className={`${classes.quiet} ${classes.small}`}>{t.noLists}</p>
      ) : null}
      {lists.map((q) => (
        <ListRow key={q.id} q={q} />
      ))}
    </ui.Section>
  );
}

/* ---------------- Projektdatenblatt ---------------- */

/** The Datenliste as a list of its own, with an optional group filter. */
export function FormSheetDatasheet() {
  const { list: liste } = useData();
  const { ui, texts } = useDesign();
  const down = useDownload();
  const t = texts.formSheets;
  const groups = [...new Set(liste.map((f) => f.gruppe))];
  const [from, setFrom] = useState<string[]>([]);
  const chosen = groups.filter((g) => !from.includes(g));
  return (
    <ui.Section
      title={t.datasheetTitle}
      lead={t.datasheetLead}
      data={{ 'data-fb-datenblatt': '' }}
    >
      <ui.Row kind="auswahl">
        {groups.map((g) => (
          <ui.Tick
            key={g}
            label={g}
            on={!from.includes(g)}
            onSwitch={() => setFrom(from.includes(g) ? from.filter((x) => x !== g) : [...from, g])}
          />
        ))}
      </ui.Row>
      <ui.Row kind="aktionen">
        {FORMATS.map((f) => (
          <ui.Button
            key={f}
            disabled={chosen.length === 0}
            label={`${t.datasheetTitle} ${t.format[f]}`}
            onClick={() =>
              down(st().datasheetFile(f, from.length > 0 ? chosen : undefined), f)
            }
          >
            {`${t.datasheetTitle} ${t.format[f]}`}
          </ui.Button>
        ))}
      </ui.Row>
    </ui.Section>
  );
}

/* ---------------- Formblätter und Editor ---------------- */

/** A formula over the Datenliste: the text, the result's format, and the placeholders to insert. */
function FormulaInput({
  field,
  q,
  set,
}: {
  field: string;
  q: Extract<FieldSource, { art: 'formel' }>;
  set: (source: FieldSource) => void;
}) {
  const { list: liste } = useData();
  const { ui, texts, classes } = useDesign();
  const t = texts.formSheets;
  const renderWith = (formula: string, format: FieldKind | undefined = q.format) =>
    set(format ? { art: 'formel', formel: formula, format } : { art: 'formel', formel: formula });
  return (
    <span data-fb-formel={field}>
      <Draft label={`${field}: ${t.formel}`} wide value={q.formel} set={(v) => renderWith(v)} />
      <ui.Choice
        label={`${field}: ${t.formulaFormat}`}
        name={`fb-format-${field}`}
        list
        value={q.format ?? ''}
        options={FORMULA_FORMATS.map((f) => ({ value: f, label: t.formulaFormats[f] }))}
        onChoice={(v) => renderWith(q.formel, (v || undefined) as FieldKind | undefined)}
      />
      <span className={`${classes.quiet} ${classes.small}`}> {t.formulaHint}</span>
      <ui.Expand title={t.placeholder}>
        {liste.map((f) => {
          const p = `{${f.label}}`;
          return (
            <ui.Button
              key={f.key}
              label={t.insert(p)}
              onClick={() =>
                renderWith(`${q.formel}${q.formel && !q.formel.endsWith(' ') ? ' ' : ''}${p}`)
              }
            >
              {p}
            </ui.Button>
          );
        })}
      </ui.Expand>
    </span>
  );
}

/** The two cells of field `i`: where its value comes from, and the data field or text it needs. */
function sourceCells(
  fb: FormSheet,
  i: number,
  list: readonly DataField[],
  { ui, texts }: Design,
) {
  const t = texts.formSheets;
  const field = fb.felder[i];
  if (!field) return { quelle: null, wert: null };
  const q = field.quelle;
  const set = (source: FieldSource) => st().formSheetFieldSet(fb.id, i, { quelle: source });
  const key = q.art === 'daten' || q.art === 'ankreuzen' ? q.key : (list[0]?.key ?? '');
  const newKind = (kind: FieldSource['art']) => {
    if (kind === 'daten') set({ art: 'daten', key });
    else if (kind === 'ankreuzen') set({ art: 'ankreuzen', key });
    else if (kind === 'fest') set({ art: 'fest', text: '' });
    else if (kind === 'formel') set({ art: 'formel', formel: '' });
    else set({ art: kind });
  };
  const keyChoice = (onKey: (k: string) => void) => (
    <ui.Choice
      label={`${field.name}: ${t.columns.valueFrom}`}
      name={`fb-key-${fb.id}-${i}`}
      list
      value={key}
      options={[
        ...(list.some((f) => f.key === key) ? [] : [{ value: key, label: key }]),
        ...list.map((f) => ({ value: f.key, label: f.label })),
      ]}
      onChoice={onKey}
    />
  );
  return {
    quelle: (
      <ui.Choice
        label={`${field.name}: ${t.columns.source}`}
        name={`fb-quelle-${fb.id}-${i}`}
        list
        value={q.art}
        options={SOURCES.map((a) => ({ value: a, label: t.source[a] }))}
        onChoice={newKind}
      />
    ),
    wert: (
      <>
        {q.art === 'daten' ? keyChoice((k) => set({ art: 'daten', key: k })) : null}
        {q.art === 'ankreuzen' ? (
          <>
            {keyChoice((k) =>
              set({
                art: 'ankreuzen',
                key: k,
                ...(q.gleich !== undefined ? { gleich: q.gleich } : {}),
              }),
            )}
            <Draft
              label={`${field.name}: ${t.same}`}
              placeholder={t.same}
              value={q.gleich ?? ''}
              set={(v) =>
                set(v === '' ? { art: 'ankreuzen', key } : { art: 'ankreuzen', key, gleich: v })
              }
            />
          </>
        ) : null}
        {q.art === 'fest' ? (
          <Draft
            label={`${field.name}: ${t.fixedText}`}
            wide
            value={q.text}
            set={(v) => set({ art: 'fest', text: v })}
          />
        ) : null}
        {q.art === 'formel' ? <FormulaInput field={field.name} q={q} set={set} /> : null}
      </>
    ),
  };
}

/** The rows of the field table. */
function fieldRows(fb: FormSheet, list: readonly DataField[], g: Design) {
  const { ui, texts, classes } = g;
  const t = texts.formSheets;
  return fb.felder.map((f, i) => {
    const qw = sourceCells(fb, i, list, g);
    return {
      key: `${f.name}${i}`,
      cells: {
        feld: f.label ?? f.name,
        quelle: qw.quelle,
        wertAus: qw.wert,
        required: (
          <ui.Tick
            onlyBox
            label={`${f.name}: ${t.required}`}
            on={f.pflicht}
            onSwitch={() => st().formSheetFieldSet(fb.id, i, { pflicht: !f.pflicht })}
          />
        ),
        zuordnung: (
          <span data-fb-zuordnung>
            <span className={f.zuordnung === 'vorgeschlagen' ? classes.strong : classes.quiet}>
              {f.zuordnung === 'vorgeschlagen' ? t.proposed : t.confirmed}
            </span>
            {f.zuordnung === 'vorgeschlagen' ? (
              <>
                {' '}
                <ui.Button
                  label={`${f.name}: ${t.confirm}`}
                  onClick={() => st().formSheetFieldSet(fb.id, i, { zuordnung: 'bestaetigt' })}
                >
                  {t.confirm}
                </ui.Button>
              </>
            ) : null}
          </span>
        ),
        aktion: (
          <ui.Button
            label={`${f.name}: ${t.removeField}`}
            onClick={() => st().formSheetFieldRemove(fb.id, i)}
          >
            {t.remove}
          </ui.Button>
        ),
      },
    };
  });
}

function Preview({ fb, proposed }: { fb: FormSheet; proposed: boolean }) {
  useData();
  const { ui, texts, services, classes } = useDesign();
  const down = useDownload();
  const t = texts.formSheets;
  const a = st().formSheetFilling(fb.id);
  if (!a) return null;
  const sp = t.previewColumns;
  return (
    <ui.Section title={t.previewTitle} data={{ 'data-fb-vorschau': '' }}>
      <p className={a.vollstaendig ? classes.strong : undefined} data-fb-grund>
        {a.grund}
      </p>
      <ui.List
        columns={[
          { key: 'feld', label: sp.field },
          { key: 'eintrag', label: sp.entry },
          { key: 'stand', label: sp.state },
          { key: 'herkunft', label: sp.provenance },
        ]}
        rows={a.zeilen.map((z, i) => ({
          key: `${z.feld.name}${i}`,
          cells: {
            feld: z.label,
            eintrag: (
              <span className={z.stand === 'gefuellt' ? undefined : classes.quiet}>{z.anzeige}</span>
            ),
            stand: (
              <span className={z.stand === 'gefuellt' ? classes.quiet : classes.strong}>
                {t.state[z.stand]}
                {z.feld.pflicht ? ` · ${t.required}` : ''}
              </span>
            ),
            herkunft: <span className={`${classes.quiet} ${classes.small}`}>{z.herkunft}</span>,
          },
        }))}
      />
      <ui.Row kind="aktionen">
        <span className={`${classes.quiet} ${classes.small}`}>{t.fillAid}:</span>
        {FORMATS.map((f) => (
          <ui.Button
            key={f}
            label={`${t.fillAid} ${t.format[f]}`}
            data={{ 'data-ausgabe': f }}
            onClick={() => down(st().fillingAidFile(fb.id, f), f)}
          >
            {t.format[f]}
          </ui.Button>
        ))}
        {fb.pdf ? (
          <ui.Button
            kind="haupt"
            onClick={() =>
              void st()
                .formularPdfAusfuellen(fb.id)
                .then((d) => {
                  down(d, 'pdf');
                  if (d.ok && d.report) services.reportMessage(d.report.join(' '));
                })
            }
          >
            {t.pdfFill}
          </ui.Button>
        ) : null}
      </ui.Row>
      {fb.pdf && proposed ? (
        <p className={`${classes.quiet} ${classes.small}`}>{t.pdfProposed}</p>
      ) : null}
    </ui.Section>
  );
}

function Editor({ fb }: { fb: FormSheet }) {
  const { list: liste } = useData();
  const g = useDesign();
  const { ui, texts, classes } = g;
  const t = texts.formSheets;
  const [newField, setNewField] = useState('');
  const proposed = fb.felder.some((f) => f.zuordnung === 'vorgeschlagen');
  const sp = t.columns;
  const rows = fieldRows(fb, liste, g);
  return (
    <div data-fb-editor={fb.id}>
      <ui.Row kind="aktionen">
        <Draft
          label={t.name}
          wide
          value={fb.name}
          set={(v) => st().formSheetChange(fb.id, { name: v })}
        />
        <Draft
          label={t.identifier}
          value={fb.kennung}
          set={(v) => st().formSheetChange(fb.id, { kennung: v })}
        />
        {fb.herkunft === 'beispiel' ? <span className={classes.strong}>{t.isExample}</span> : null}
      </ui.Row>
      {fb.beschreibung ? (
        <p className={`${classes.quiet} ${classes.small}`}>{fb.beschreibung}</p>
      ) : null}
      {fb.pdf ? (
        <p className={`${classes.quiet} ${classes.small}`}>{t.fromPdf(fb.pdf.datei, fb.pdf.seiten)}</p>
      ) : null}
      <ui.List
        columns={[
          { key: 'feld', label: sp.field },
          { key: 'quelle', label: sp.source },
          { key: 'wertAus', label: sp.valueFrom },
          { key: 'pflicht', label: sp.required },
          { key: 'zuordnung', label: sp.assignment },
          { key: 'aktion', label: sp.action },
        ]}
        rows={rows}
      />
      <ui.Row kind="aktionen">
        {proposed ? (
          <ui.Button onClick={() => st().formSheetAssignmentsConfirm(fb.id)}>
            {t.confirmAll}
          </ui.Button>
        ) : null}
        <ui.Input label={t.fieldName} value={newField} onChange={setNewField} />
        <ui.Button
          disabled={newField.trim() === ''}
          onClick={() => {
            st().formSheetFieldNew(fb.id, newField);
            setNewField('');
          }}
        >
          {t.fieldNew}
        </ui.Button>
        <ConfirmButton question={t.really} label={fb.name} onYes={() => st().formSheetRemove(fb.id)}>
          {t.removeForm}
        </ConfirmButton>
      </ui.Row>
      <Preview fb={fb} proposed={proposed} />
    </div>
  );
}

export function FormSheetList() {
  const collection = useStore((s) => s.formSheetCollection);
  const { ui, texts, services, classes } = useDesign();
  const t = texts.formSheets;
  const [active, setActive] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const open = collection.formblaetter.find((f) => f.id === active) ?? null;
  return (
    <ui.Section title={t.formTitle} lead={t.formLead} data={{ 'data-fb-formblaetter': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button
          onClick={() =>
            services.chooseFile(
              '.pdf',
              (f) =>
                void f.arrayBuffer().then(async (b) => {
                  const r = await st().formSheetFromPdfRead({
                    name: f.name,
                    content: new Uint8Array(b),
                  });
                  services.reportMessage(r.text);
                  const last = st().formSheetCollection.formblaetter.at(-1);
                  if (r.ok && last) setActive(last.id);
                }),
            )
          }
        >
          {t.readPdf}
        </ui.Button>
        <ui.Input label={t.newName} value={newName} onChange={setNewName} />
        <ui.Button
          onClick={() => {
            setActive(st().formSheetNew(newName));
            setNewName('');
          }}
        >
          {t.fresh}
        </ui.Button>
      </ui.Row>
      {collection.formblaetter.length === 0 ? (
        <p className={classes.quiet}>{t.noFormSheets}</p>
      ) : null}
      <ui.Row kind="aktionen">
        {collection.formblaetter.map((fb) => (
          <ui.Button
            key={fb.id}
            label={`${fb.name} ${t.oeffnen}`}
            pressed={fb.id === active}
            data={{ 'data-fb-eintrag': fb.id }}
            onClick={() => setActive(fb.id === active ? null : fb.id)}
          >
            {`${fb.kennung ? `${fb.kennung} · ` : ''}${fb.name}`}
            {fb.herkunft === 'beispiel' ? (
              <span className={classes.quiet}> · {t.isExample}</span>
            ) : null}
          </ui.Button>
        ))}
      </ui.Row>
      {open ? <Editor fb={open} /> : null}
    </ui.Section>
  );
}

/* ---------------- Prüfliste ---------------- */

export function FormSheetChecklist() {
  useData();
  const collection = useStore((s) => s.formSheetCollection);
  const folder = useStore((s) => s.awardFolder);
  const { ui, texts, services, classes } = useDesign();
  const down = useDownload();
  const t = texts.formSheets;
  const rows = st().formSheetChecklist();
  const toggle = (id: string) =>
    st().awardFolderSet(
      folder.formblaetter.includes(id)
        ? folder.formblaetter.filter((x) => x !== id)
        : [...folder.formblaetter, id],
    );
  const sp = t.checkColumns;
  return (
    <ui.Section title={t.checkTitle} lead={t.checkLead} data={{ 'data-fb-pruefliste': '' }}>
      <ui.Row kind="auswahl">
        {collection.formblaetter.map((fb) => (
          <ui.Tick
            key={fb.id}
            label={`${fb.name}: ${t.belongsAdd}`}
            on={folder.formblaetter.includes(fb.id)}
            onSwitch={() => toggle(fb.id)}
          />
        ))}
      </ui.Row>
      {rows.length === 0 ? (
        <p className={classes.quiet}>{t.noInBundle}</p>
      ) : (
        <>
          <ui.List
            columns={[
              { key: 'formblatt', label: sp.formSheet },
              { key: 'stand', label: sp.state },
              { key: 'hinweis', label: sp.hint },
              { key: 'aktion', label: sp.action },
            ]}
            rows={rows.map((z) => ({
              key: z.id,
              cells: {
                formblatt: <span data-fb-pruef={z.id}>{z.name}</span>,
                stand: (
                  <span
                    className={z.stand === 'offen' ? classes.quiet : classes.strong}
                    data-fb-stand={z.stand}
                  >
                    {z.stand === 'abgehakt' ? '✓ ' : ''}
                    {CHECK_WORD[z.stand]}
                  </span>
                ),
                hinweis: <span className={classes.small}>{z.text}</span>,
                aktion: (
                  <>
                    {z.stand === 'abgehakt' || z.stand === 'geaendert' ? (
                      <ui.Button
                        label={`${z.name}: ${t.removeTick}`}
                        onClick={() => st().formSheetTickRemove(z.id)}
                      >
                        {t.removeTick}
                      </ui.Button>
                    ) : null}
                    {z.stand !== 'abgehakt' && z.stand !== 'fehlt' ? (
                      <ui.Button
                        label={`${z.name}: ${t.abhaken}`}
                        onClick={() => services.reportMessage(st().formSheetTick(z.id).text)}
                      >
                        {t.abhaken}
                      </ui.Button>
                    ) : null}
                  </>
                ),
              },
            }))}
          />
          <ui.Row kind="aktionen">
            <span className={`${classes.quiet} ${classes.small}`}>{t.checklist}:</span>
            {FORMATS.map((f) => (
              <ui.Button
                key={f}
                label={`${t.checklist} ${t.format[f]}`}
                onClick={() => down(st().checklistFile(f), f)}
              >
                {t.format[f]}
              </ui.Button>
            ))}
          </ui.Row>
        </>
      )}
    </ui.Section>
  );
}

/** The whole tool: without an open project only the collection and the forms. */
export function FormSheets() {
  const project = useStore((s) => s.project);
  const { texts, classes } = useDesign();
  return (
    <div data-formblaetter>
      <FormSheetCollection />
      {project ? (
        <>
          <FormSheetDataList />
          <FormSheetLists />
          <FormSheetDatasheet />
        </>
      ) : (
        <p className={classes.strong}>{texts.formSheets.noProject}</p>
      )}
      <FormSheetList />
      {project ? <FormSheetChecklist /> : null}
    </div>
  );
}
