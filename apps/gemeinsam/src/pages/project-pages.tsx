/**
 * The project pages as shared parts: Projekt (master data), Quellen (files, column
 * mapping), Vorgaben (rule values, units, rule set, check bands, Bauteilvorgaben,
 * Vorbemerkungen, Leistungsfächer, Mengenfächer), Prüfen (conflicts, findings, what was not
 * checked) and Export. Each layout places these parts.
 *
 * What a page *does* goes through the store and the shared actions (`motor.ts`); a recalculation
 * goes through the layout (`dienste.neuRechnen`), and „zur Zeile" asks the layout to show the
 * position (`dienste.zurPosition`). Status is a word everywhere, never a colour alone.
 */
import { isGaebFormat, missingQuantities, missingQuantityList, staleExportQuestion, useStore } from '@lv-studio/app-state';
import { CHECK_LABEL, CHECK_RULE_NOTE, type CheckRuleKey, findingsSummary, SEVERITY_LABEL, sortFindings } from '@lv-studio/check';
import { ruleSetSummary } from '@lv-studio/core';
import {
  choicesFor,
  DEMO_FILE_V1,
  type DefinitionKey,
  DOOR_FIELD_LABEL,
  DOOR_FIELDS,
  FINISH_LABEL,
  FIXTURE_FIELD_LABEL,
  FIXTURE_FIELDS,
  MEASURES,
  type MeasureKey,
  measureFor,
  ROOM_FIELD_LABEL,
  ROOM_FIELDS,
} from '@lv-studio/flaechen';
import { KIND_LABEL as SERVICE_KIND } from '@lv-studio/leistungsfaecher';
import { eur, shortTextOf } from '@lv-studio/lv-model';
import { factorsSummary } from '@lv-studio/mengenfaecher';
import { fieldGroups, GROUP_LABEL, missingFor, outputs, PROJECT_FIELDS, USE_LABEL } from '@lv-studio/projekt';
import { citationOf, unanswered } from '@lv-studio/vorbemerkungen';
import { BLOCKS, classificationOf, isBuilt } from '@lv-studio/workflow';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { ACCEPT_TABLE, counts, has, liveFindings, livePositions, RULE_DEFS, ruleState, sources } from './ableitung.js';
import { useDesign } from '../controls/design.js';
import { EstimateExportHint } from '../dock/estimates.js';
import { LvCreateButton, StaleExportQuestion, useLvStale } from '../dock/lv-status.js';
import {
  addBlockNow,
  confirmAllRules,
  confirmCheckRule,
  confirmRoomMapping,
  confirmRule,
  type ExportFormat,
  exportNow,
  importFile,
  loadDemoDoors,
  loadDemoFixtures,
  loadDemoIfc,
  loadDemoUpdate,
  runCheck,
  type SourceKind,
  setCheckRule,
  setListColumn,
  setRoomMapping,
  setRule,
  setUnit,
  useLists,
} from '../motor.js';
import { NumberField } from '../controls/parts.js';

const st = () => useStore.getState();

/** „14.10.2026, 10:12" from an ISO date. */
function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const blockName = (id: string) => BLOCKS.find((b) => b.id === id)?.name ?? id;

/** „… nicht im Workflow. in den Workflow nehmen" */
function AddBlockLine({ definition, note }: { definition: string; note?: string }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.general;
  return (
    <p className={classes.quiet} data-baustein-fehlt={definition}>
      {note ?? `${blockName(definition)}: ${t.notInWorkflow}.`}{' '}
      <ui.Button onClick={() => void addBlockNow(definition)}>{t.inWorkflow}</ui.Button>
    </p>
  );
}

/** Several blocks to add, as one line of links. */
function AddBlocks({ title, ids }: { title: string; ids: readonly string[] }) {
  const { ui, classes } = useDesign();
  if (ids.length === 0) return null;
  return (
    <p className={classes.quiet} data-bausteine-fehlen="">
      {title}:{' '}
      {ids.map((d, i) => (
        <span key={d}>
          {i > 0 ? ' · ' : ''}
          <ui.Button onClick={() => void addBlockNow(d)}>{blockName(d)}</ui.Button>
        </span>
      ))}
    </p>
  );
}

/** A source's notes: up to 20, each with its hint. */
function Warnings({ list }: { list: readonly { text: string; hint: string }[] }) {
  const { classes } = useDesign();
  if (list.length === 0) return null;
  return (
    <div data-hinweise="">
      {list.slice(0, 20).map((w, i) => (
        <div key={`${w.text}-${i}`}>
          {w.text} <span className={classes.quiet}>· {w.hint}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------- Projekt ---------- */

export function ProjectView() {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.project;
  const project = useStore((s) => s.project);
  const workflow = useStore((s) => s.workflow);
  if (!project) return null;
  const info = project.info;
  return (
    <div data-projektseite="projekt">
      <ui.Section title={t.head} lead={t.sub}>
        <ui.Row kind="aktionen">
          <ui.Button onClick={() => st().loadDemoProjectInfo()}>{t.demo}</ui.Button>
        </ui.Row>
        <div data-projektfelder="">
          <div data-projektfeld="name">
            <span className={classes.quiet}>{t.name}</span>
            <ui.Input label={t.name} value={project.name} onChange={(v) => st().renameProject(v)} wide />
            <span />
          </div>
        </div>
      </ui.Section>
      {fieldGroups.map((group) => (
        <ui.Section key={group} title={GROUP_LABEL[group]}>
          <div data-projektfelder={group}>
            {PROJECT_FIELDS.filter((f) => f.group === group).map((f) => (
              <FieldRow key={f.key} field={f} value={info[f.key] ?? ''} />
            ))}
          </div>
        </ui.Section>
      ))}
      <p className={classes.quiet}>{t.lead}</p>
      {outputs.map((use) => {
        const missing = missingFor(info, use);
        return missing.length > 0 ? (
          <p key={use} data-projekt-fehlt={use}>
            <span className={classes.strong}>{t.missing(missing.length, USE_LABEL[use])}</span>
            <span className={classes.quiet}>: {missing.map((m) => m.label).join(', ')}</span>
          </p>
        ) : null;
      })}
      {!has(workflow, 'projektbeschreibung') ? <AddBlockLine definition="projektbeschreibung" note={t.notInWorkflow} /> : null}
    </div>
  );
}

/** Shown as „(optional)“: nothing breaks without them (display only, the fields and their use stay as they are). */
const OPTIONAL_FIELDS: ReadonlySet<string> = new Set(['angebotsfrist', 'ausfuehrungBeginn', 'ausfuehrungEnde', 'vergabeart']);

function FieldRow({ field, value }: { field: (typeof PROJECT_FIELDS)[number]; value: string }) {
  const { ui, texts, classes } = useDesign();
  const label = OPTIONAL_FIELDS.has(field.key) ? `${field.label} (${texts.projectPages.project.optional})` : field.label;
  const onChange = (v: string) => st().setProjectField(field.key, v);
  const place = field.placeholder ? { platzhalter: field.placeholder } : {};
  return (
    <div data-projektfeld={field.key}>
      <span className={classes.quiet}>{label}</span>
      {field.kind === 'mehrzeilig' ? (
        <ui.TextField label={label} value={value} onChange={onChange} {...place} />
      ) : (
        <ui.Input label={label} value={value} onChange={onChange} wide {...place} {...(field.kind === 'datum' ? { kind: 'datum' as const } : {})} />
      )}
      <span className={`${classes.quiet} ${classes.small}`}>{field.usedIn.map((u) => USE_LABEL[u]).join(' · ')}</span>
    </div>
  );
}

/* ---------- Quellen ---------- */

function useListSources() {
  return useSyncExternalStore(useLists.subscribe, useLists.get, useLists.get);
}

export function ConfidenceWord({ confidence, onConfirm }: { confidence: string; onConfirm?: (() => void) | undefined }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.sources;
  const sure = confidence === 'high' || confidence === 'manual' || confidence === 'profile';
  return (
    <span className={sure ? classes.quiet : classes.strong} data-erkannt={confidence}>
      {t.conf[confidence] ?? confidence}
      {!sure && onConfirm ? (
        <>
          {' · '}
          <ui.Button onClick={onConfirm}>{t.confirmCol}</ui.Button>
        </>
      ) : null}
    </span>
  );
}

export function MappingTable({
  header,
  rows,
  mapping,
  fields,
  labels,
  onChange,
  onConfirm,
}: {
  header: readonly string[];
  rows: readonly (readonly string[])[];
  mapping: readonly { column: string; field: string; confidence: string }[];
  fields: readonly string[];
  labels: Record<string, string>;
  onChange: (column: string, field: string) => void;
  onConfirm?: (column: string) => void;
}) {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.sources;
  const options = [{ value: '', label: `— ${t.unused} —` }, ...fields.map((f) => ({ value: f, label: labels[f] ?? f }))];
  return (
    <ui.Table
      data={{ 'data-zuordnung': '' }}
      columns={[
        { key: 'spalte', label: t.column },
        { key: 'feld', label: t.field },
        { key: 'erkannt', label: t.recognised },
        { key: 'beispiel', label: t.preview },
      ]}
      rows={mapping.map((m) => {
        const index = header.indexOf(m.column);
        const sample =
          index >= 0
            ? rows
                .slice(0, 3)
                .map((r) => r[index])
                .filter((c) => c !== undefined && c !== '')
                .join(' · ')
            : '';
        return {
          key: m.column,
          cells: {
            spalte: m.column,
            feld: (
              <ui.Choice label={`${t.field}: ${m.column}`} name={`zuordnung-${m.column}`} list value={m.field} options={options} onChoice={(f) => onChange(m.column, f)} />
            ),
            erkannt: (
              <ConfidenceWord
                confidence={m.field === '' ? 'none' : m.confidence}
                onConfirm={onConfirm && m.field !== '' ? () => onConfirm(m.column) : undefined}
              />
            ),
            beispiel: <span className={classes.quiet}>{sample}</span>,
          },
        };
      })}
    />
  );
}

function SourceMissing({ kind, demo }: { kind: SourceKind; demo?: (() => void) | undefined }) {
  const { ui, texts, services } = useDesign();
  const t = texts.projectPages;
  return (
    <div data-quelle-fehlt={kind}>
      <span>{t.sources.dropHere}</span>
      <ui.Button kind="haupt" onClick={() => services.chooseFile(kind === 'bim' ? '.ifc' : ACCEPT_TABLE, (f) => void importFile(f, kind))}>
        {t.general.chooseSource}
      </ui.Button>
      {demo ? (
        <ui.Button onClick={demo}>{kind === 'tuerliste' ? t.sources.demoDoors : kind === 'einbauten' ? t.sources.demoFixtures : t.sources.demoIfc}</ui.Button>
      ) : null}
    </div>
  );
}

export function SourcesView() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.projectPages.sources;
  const s = useStore();
  const lists = useListSources();
  const [showMapping, setShowMapping] = useState(false);
  const [profile, setProfile] = useState('');
  const project = s.project;
  if (!project) return null;
  const src = sources(s);
  const input = project.inputs[0];
  const needsCheck = project.mapping.some((m) => m.field !== '' && (m.confidence === 'low' || m.confidence === 'medium'));
  const extra = ['tuerliste', 'einbauten', 'modell-liste'].filter((d) => !has(s.workflow, d));

  return (
    <div data-projektseite="quellen">
      {/* Loading makes no LV: where there is none yet, it is made here or on the LV page. */}
      <LvCreateButton />
      {src.length === 0 ? <p className={classes.quiet}>{t.none}</p> : null}
      {src.map((x) => {
        const kind = x.definition as SourceKind;
        const mappingToggle =
          x.definition === 'raumliste' && x.loaded && s.sourceTable ? (
            <ui.Row kind="aktionen">
              <ui.Button pressed={showMapping} onClick={() => setShowMapping(!showMapping)}>
                {showMapping ? t.mappingClose : t.mapping}
                {needsCheck && !showMapping ? ` · ${t.checkTo}` : ''}
              </ui.Button>
            </ui.Row>
          ) : null;
        const replace = (
          <ui.Button onClick={() => services.chooseFile(x.definition === 'bim' ? '.ifc' : ACCEPT_TABLE, (f) => void importFile(f, kind))}>{t.replace}</ui.Button>
        );
        const row = (third: ReactNode) => (
          <ui.Row kind="auswahl" data={{ 'data-quelle-datei': '' }}>
            <span>{x.file}</span>
            <span className={classes.quiet}>{x.summary}</span>
            {third ? <span className={classes.quiet}>{third}</span> : null}
            {replace}
          </ui.Row>
        );
        let content: ReactNode;
        if (!x.loaded) {
          const demo =
            x.definition === 'tuerliste'
              ? () => void loadDemoDoors()
              : x.definition === 'einbauten'
                ? () => void loadDemoFixtures()
                : x.definition === 'bim'
                  ? () => void loadDemoIfc()
                  : undefined;
          content = <SourceMissing kind={kind} demo={demo} />;
        } else if (x.definition === 'raumliste') {
          content = (
            <>
              {row(input ? `${t.loaded} ${when(input.importedAt)}` : '')}
              {input ? (
                <p className={`${classes.quiet} ${classes.small}`}>
                  {t.checksum} <span className={classes.count}>{input.checksum.slice(0, 16)}</span> · {t.bytes(input.byteLength.toLocaleString('de-DE'))}
                </p>
              ) : null}
              {showMapping && s.sourceTable ? (
                <>
                  <MappingTable
                    header={s.sourceTable.header}
                    rows={s.sourceTable.rows}
                    mapping={project.mapping}
                    fields={ROOM_FIELDS}
                    labels={ROOM_FIELD_LABEL as Record<string, string>}
                    onChange={(c, f) => void setRoomMapping(c, f)}
                    onConfirm={(c) => confirmRoomMapping(c)}
                  />
                  <ui.Row kind="aktionen">
                    <ui.Input label={t.profileName} value={profile} onChange={setProfile} wide />
                    <ui.Button onClick={() => st().saveMappingProfile(profile)}>{t.saveProfile}</ui.Button>
                  </ui.Row>
                </>
              ) : null}
              <Warnings list={s.warnings.filter((w) => w.kind !== 'skipped')} />
              {project.sourceFile === DEMO_FILE_V1 ? (
                <p className={classes.quiet}>
                  {t.demoV2Lead} <ui.Button onClick={() => loadDemoUpdate()}>{t.demoV2}</ui.Button>
                </p>
              ) : null}
            </>
          );
        } else if (x.definition === 'tuerliste' || x.definition === 'einbauten') {
          const list = x.definition;
          const listData = lists[list];
          content = (
            <>
              {row(null)}
              {listData ? (
                <>
                  <MappingTable
                    header={listData.table.header}
                    rows={listData.table.rows}
                    mapping={listData.mapping}
                    fields={list === 'tuerliste' ? DOOR_FIELDS : FIXTURE_FIELDS}
                    labels={(list === 'tuerliste' ? DOOR_FIELD_LABEL : FIXTURE_FIELD_LABEL) as Record<string, string>}
                    onChange={(c, f) => void setListColumn(list, c, f)}
                  />
                  <p className={classes.quiet}>{t.doorMappingNote}</p>
                </>
              ) : null}
              <Warnings list={list === 'tuerliste' ? s.doorWarnings : s.fixtureWarnings} />
            </>
          );
        } else {
          content = (
            <>
              {row(x.definition === 'bim' && s.bim.mapped ? t.rooms(s.bim.mapped.rooms.length) : null)}
              {x.definition === 'bim' && s.bim.error ? (
                <p>
                  <span className={classes.strong}>{t.ifcError}:</span> {s.bim.error}
                </p>
              ) : null}
              {x.definition === 'bim' ? <Warnings list={s.bim.data?.warnings ?? []} /> : null}
            </>
          );
        }
        return (
          <ui.Section key={x.id} title={x.name} lead={x.description} data={{ 'data-quelle': x.definition }}>
            {mappingToggle}
            {content}
          </ui.Section>
        );
      })}
      <AddBlocks title={t.addSource} ids={extra} />
      <p className={classes.quiet}>{t.replaceNote}</p>
    </div>
  );
}

/* ---------- Vorgaben ---------- */

export function StateWord({ value, confirmed }: { value: number | null; confirmed: boolean }) {
  const { texts, classes } = useDesign();
  const t = texts.projectPages.presets;
  const state = ruleState({ value, confirmed, label: '', unit: '', source: 'vorbelegt' });
  if (state === 'leer')
    return (
      <span className={classes.strong} data-zustand={state}>
        {t.empty}
      </span>
    );
  if (state === 'bestaetigt')
    return (
      <span className={classes.quiet} data-zustand={state}>
        {t.confirmed}
      </span>
    );
  return (
    <span data-zustand={state}>
      {t.placeholder} · <span className={classes.strong}>{t.toConfirm}</span>
    </span>
  );
}

/**
 * Rule values, billing units, the own rule set, and the parts of the blocks in the workflow.
 * `rulesOnly`: Reiter's „Regeln" step, which offers only the blocks that belong to it.
 */
export function PresetsView({ rulesOnly = false }: { rulesOnly?: boolean }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.presets;
  const s = useStore();
  const rows = RULE_DEFS(s.settings.rules);
  const presentUnits = new Set((s.project?.positions ?? []).filter((p) => p.key.startsWith('flaechen:')).map((p) => p.key.split(':')[1]));
  const missingBlocks = (
    rulesOnly
      ? ['mengenfaecher', 'mengencheck']
      : ['vorbemerkungen', 'leistungsfaecher', 'mengenfaecher']
  ).filter((d) => !has(s.workflow, d));
  const units = (Object.keys(FINISH_LABEL) as DefinitionKey[]).filter((k) => presentUnits.has(k));

  return (
    <div data-projektseite="vorgaben">
      {has(s.workflow, 'flaechengewerke') ? (
        <>
          <ui.Section title={t.head} lead={t.headSub} data={{ 'data-regeln': '' }}>
            <ui.Row kind="aktionen">
              <ui.Button onClick={() => confirmAllRules()}>{t.confirmAll}</ui.Button>
            </ui.Row>
            <ui.Table
              columns={[
                { key: 'gewerk', label: t.trade },
                { key: 'regel', label: t.rule },
                { key: 'wert', label: t.value, count: true },
                { key: 'einheit', label: t.unit },
                { key: 'zustand', label: t.state },
                { key: 'aktion', label: texts.projectPages.general.action },
              ]}
              rows={rows.map(({ key, rule, trade }) => ({
                key,
                cells: {
                  gewerk: <span className={classes.quiet}>{trade}</span>,
                  regel: (
                    <>
                      {rule.label}
                      {rule.clause ? <span className={classes.quiet}> · {rule.clause}</span> : null}
                    </>
                  ),
                  wert: <NumberField label={rule.label} value={rule.value} placeholder={t.enter} onSet={(v) => void setRule(key, v)} />,
                  einheit: (
                    <span className={classes.quiet}>
                      {rule.unit}
                      {rule.reference ? ` · ${rule.reference}` : ''}
                    </span>
                  ),
                  zustand: <StateWord value={rule.value} confirmed={rule.confirmed} />,
                  aktion: (
                    <ui.Row kind="aktionen">
                      {rule.value != null && !rule.confirmed ? <ui.Button label={`${t.confirm}: ${rule.label}`} onClick={() => confirmRule(key)}>{t.confirm}</ui.Button> : null}
                      {rule.value != null ? <ui.Button label={`${t.clear}: ${rule.label}`} onClick={() => void setRule(key, null)}>{t.clear}</ui.Button> : null}
                    </ui.Row>
                  ),
                },
              }))}
            />
            <p className={classes.quiet}>{t.lead}</p>
          </ui.Section>

          <ui.Section title={t.units} lead={t.unitsLead} data={{ 'data-einheiten': '' }}>
            {units.length > 0 ? (
              <ui.Table
                columns={[
                  { key: 'gewerk', label: t.trade },
                  { key: 'einheit', label: t.unit },
                ]}
                rows={units.map((k) => {
                  const choices = choicesFor(k);
                  const current = measureFor(k, s.settings.units);
                  return {
                    key: k,
                    cells: {
                      gewerk: FINISH_LABEL[k],
                      einheit:
                        choices.length > 1 ? (
                          <ui.Choice
                            label={`${t.unit}: ${FINISH_LABEL[k]}`}
                            name={`einheit-${k}`}
                            list
                            value={current as MeasureKey}
                            options={choices.map((m) => ({ value: m, label: `${MEASURES[m].label} (${MEASURES[m].unit})` }))}
                            onChoice={(m) => void setUnit(k, m)}
                          />
                        ) : (
                          <span className={classes.quiet}>
                            {MEASURES[current].label} ({MEASURES[current].unit})
                          </span>
                        ),
                    },
                  };
                })}
              />
            ) : null}
          </ui.Section>
        </>
      ) : null}

      <OwnRuleSet />

      {has(s.workflow, 'mengencheck') ? <CheckRules /> : null}
      {has(s.workflow, 'bauteilvorgaben') ? <Components /> : null}
      {has(s.workflow, 'vorbemerkungen') ? <Notes /> : null}
      {has(s.workflow, 'leistungsfaecher') ? <Services /> : null}
      {has(s.workflow, 'mengenfaecher') ? <Fans /> : null}

      <AddBlocks title={texts.projectPages.general.inWorkflow} ids={missingBlocks} />
    </div>
  );
}

/**
 * The own rule set (Eigene Einstellungen, was the block „Eigene Regeln“ until KA2.7): the rule values
 * as a file, read in and written out. Read in, every value is to be confirmed again in this project.
 */
export function OwnRuleSet() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.projectPages.presets;
  const report = useStore((s) => s.ruleSetReport);
  const [ruleSetName, setRuleSetName] = useState(t.ruleSetName);
  return (
    <ui.Section title={t.ruleSet} lead={t.ruleSetLead} data={{ 'data-regelsatz': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button
          kind="haupt"
          onClick={() =>
            services.chooseFile('.json', (f) => {
              void st()
                .importRuleSet(f)
                .then(() => services.recalculate());
            })
          }
        >
          {t.ruleSetImport}
        </ui.Button>
      </ui.Row>
      <ui.Row kind="aktionen">
        <ui.Input label={t.ruleSetName} value={ruleSetName} onChange={setRuleSetName} wide />
        <ui.Button onClick={() => void st().exportRuleSet(ruleSetName)}>{t.ruleSetExport}</ui.Button>
      </ui.Row>
      {report ? (
        <p>
          „{report.name}“: <span className={classes.quiet}>{ruleSetSummary(report)}</span>
        </p>
      ) : null}
    </ui.Section>
  );
}

/** The plausibility bands of the Mengencheck. */
export function CheckRules() {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.presets;
  const rules = useStore((s) => s.checkRules);
  return (
    <ui.Section title={t.checks} lead={t.checksSub} data={{ 'data-projektteil': 'mengencheck' }}>
      <ui.Table
        columns={[
          { key: 'regel', label: t.rule },
          { key: 'wert', label: t.value, count: true },
          { key: 'einheit', label: t.unit },
          { key: 'zustand', label: t.state },
          { key: 'aktion', label: texts.projectPages.general.action },
        ]}
        rows={(Object.entries(rules) as [CheckRuleKey, (typeof rules)[CheckRuleKey]][]).map(([key, r]) => ({
          key,
          cells: {
            regel: (
              <>
                {r.label}
                <span className={classes.quiet}> · {CHECK_RULE_NOTE[key]}</span>
              </>
            ),
            wert: <NumberField label={r.label} value={r.value} placeholder={t.enter} onSet={(v) => void setCheckRule(key, v)} />,
            einheit: <span className={classes.quiet}>{r.unit}</span>,
            zustand:
              r.value == null ? (
                <span className={classes.strong} data-zustand="leer">
                  {t.offNotChecked}
                </span>
              ) : (
                <StateWord value={r.value} confirmed={r.confirmed} />
              ),
            aktion:
              r.value != null && !r.confirmed ? (
                <ui.Button label={`${t.confirm}: ${r.label}`} onClick={() => confirmCheckRule(key)}>
                  {t.confirm}
                </ui.Button>
              ) : null,
          },
        }))}
      />
    </ui.Section>
  );
}

/** The own component catalogue: what a component must be able to do. */
export function Components() {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.presets;
  const catalogue = useStore((s) => s.catalogue);
  const readResult = useStore((s) => s.readResult);
  return (
    <ui.Section title={t.components} lead={t.componentsSub} data={{ 'data-projektteil': 'bauteile' }}>
      <ui.Row kind="aktionen">
        <ui.Button onClick={() => st().loadDemoCatalogue()}>{t.componentsDemo}</ui.Button>
        {catalogue.length > 0 ? (
          <>
            <ui.Button onClick={() => st().loadDemoDocument()}>{t.componentsRead}</ui.Button>
            <ui.Button onClick={() => st().confirmCatalogueNow()}>{t.componentsConfirm}</ui.Button>
          </>
        ) : null}
      </ui.Row>
      {catalogue.length === 0 ? <p className={classes.quiet}>{t.componentsEmpty}</p> : null}
      {readResult ? <p className={classes.quiet}>{t.componentRead(readResult.document, readResult.found, readResult.skipped)}</p> : null}
      {readResult && readResult.skippedLines.length > 0 ? (
        <ui.Expand title={t.componentSkippedShow}>
          <div data-skipped-lines="">
            {readResult.skippedLines.map((line, i) => (
              <p key={i} className={classes.quiet}>
                {line}
              </p>
            ))}
          </div>
        </ui.Expand>
      ) : null}
      {catalogue.map((entry) => (
        <div key={entry.designation} data-bauteil={entry.designation}>
          <ui.Subheading>
            {entry.designation}
            {entry.note ? <span className={classes.quiet}> · {entry.note}</span> : null}
            {entry.product ? (
              <span className={classes.quiet}>
                {' '}
                · {t.leadProduct}: {entry.product.name}
              </span>
            ) : null}
          </ui.Subheading>
          <ui.Table
            columns={[
              { key: 'anforderung', label: t.request },
              { key: 'wert', label: t.value, count: true },
              { key: 'zustand', label: t.state },
              { key: 'herkunft', label: t.provenance },
            ]}
            rows={entry.requirements.map((req) => ({
              key: req.key,
              cells: {
                anforderung: req.label,
                wert: (
                  <span className={classes.count}>
                    {req.comparator === 'mindestens' ? '≥ ' : req.comparator === 'hoechstens' ? '≤ ' : ''}
                    {req.value.value == null ? req.text || '—' : `${req.value.value.toLocaleString('de-DE')} ${req.value.unit}`}
                  </span>
                ),
                zustand: <StateWord value={req.value.value ?? (req.text ? 1 : null)} confirmed={req.value.confirmed} />,
                herkunft: <span className={classes.quiet}>{req.origin ? t.from(req.origin.document, req.origin.read) : ''}</span>,
              },
            }))}
          />
        </div>
      ))}
    </ui.Section>
  );
}

/** The Vorbemerkungen: the own texts and what LV-Studio writes about its own work. */
export function Notes() {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.presets;
  const notes = useStore((s) => s.notes);
  const topics = useStore((s) => s.topics);
  const open = unanswered(topics, notes);
  return (
    <ui.Section title={t.preliminaryNotes} lead={t.preliminaryNotesSub} data={{ 'data-projektteil': 'vorbemerkungen' }}>
      <ui.Row kind="aktionen">
        <ui.Button onClick={() => st().loadDemoNotes()}>{t.notesDemo}</ui.Button>
        <ui.Button onClick={() => st().regenerateNotes()}>{t.notesRegen}</ui.Button>
        <ui.Button onClick={() => st().addNote()}>{t.notesAdd}</ui.Button>
      </ui.Row>
      {notes.length === 0 ? <p className={classes.quiet}>{t.notesEmpty}</p> : null}
      {notes.length > 0 ? (
        <ui.Table
          data={{ 'data-vorbemerkungen': '' }}
          columns={[
            { key: 'titel', label: t.title },
            { key: 'text', label: t.text },
            { key: 'aktion', label: texts.projectPages.general.action },
          ]}
          rows={notes.map((n, i) => ({
            key: n.id,
            cells: {
              titel: (
                <>
                  {n.origin === 'eigene' ? <ui.Input label={t.title} value={n.title} onChange={(v) => st().setNote(n.id, { title: v })} /> : n.title}
                  <div className={`${classes.quiet} ${classes.small}`}>{t.origin[n.origin] ?? n.origin}</div>
                </>
              ),
              text:
                n.origin === 'eigene' ? (
                  <ui.TextField label={n.title} value={n.text} onChange={(v) => st().setNote(n.id, { text: v })} />
                ) : (
                  <span className={classes.quiet} data-vorbemerkung-text="">
                    {n.text}
                  </span>
                ),
              aktion: (
                <ui.Row kind="aktionen">
                  <ui.Button pressed={n.active} onClick={() => st().setNote(n.id, { active: !n.active })}>
                    {n.active ? t.active : t.inactive}
                  </ui.Button>
                  <ui.Button disabled={i === 0} onClick={() => st().moveNote(n.id, -1)}>
                    {t.up}
                  </ui.Button>
                  <ui.Button disabled={i === notes.length - 1} onClick={() => st().moveNote(n.id, 1)}>
                    {t.down}
                  </ui.Button>
                  {n.origin === 'eigene' ? <ui.Button onClick={() => st().removeNote(n.id)}>{t.remove}</ui.Button> : null}
                </ui.Row>
              ),
            },
          }))}
        />
      ) : null}
      {topics.length > 0 ? (
        <p className={classes.quiet}>
          {t.topics(topics.length - open.length, topics.length)}
          {open.length > 0 ? t.topicsOpen(open.map((x) => `${x.label}${citationOf(x) ? ` (${citationOf(x)})` : ''}`).join(', ')) : ''}
        </p>
      ) : null}
    </ui.Section>
  );
}

/** The Leistungsfächer: Neben-, Besondere and Standardleistungen, each on or off. */
export function Services() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.projectPages.presets;
  const serviceRows = useStore((s) => s.services);
  return (
    <ui.Section title={t.services} lead={t.servicesSub} data={{ 'data-projektteil': 'leistungen' }}>
      <ui.Row kind="aktionen">
        <ui.Button onClick={() => st().loadDemoServices()}>{t.servicesDemo}</ui.Button>
      </ui.Row>
      {serviceRows.length === 0 ? <p className={classes.quiet}>{t.servicesEmpty}</p> : null}
      {serviceRows.length > 0 ? (
        <ui.Table
          columns={[
            { key: 'art', label: t.serviceKind },
            { key: 'titel', label: t.service },
            { key: 'text', label: t.text },
            { key: 'aktion', label: texts.projectPages.general.action },
          ]}
          rows={serviceRows.map((sv) => ({
            key: sv.id,
            cells: {
              art: <span className={classes.quiet}>{SERVICE_KIND[sv.kind]}</span>,
              titel: sv.title,
              text: (
                <>
                  {sv.options.length > 0 ? (
                    <ui.Row kind="auswahl">
                      {sv.options.map((o) => (
                        <ui.Button
                          key={o.key}
                          pressed={sv.chosen === o.key}
                          onClick={() => {
                            st().chooseServiceOption(sv.id, o.key);
                            void services.recalculate();
                          }}
                        >
                          {o.label}
                        </ui.Button>
                      ))}
                    </ui.Row>
                  ) : null}
                  <span className={classes.quiet}>{sv.text}</span>
                </>
              ),
              aktion: (
                <ui.Button
                  pressed={sv.active}
                  onClick={() => {
                    st().setService(sv.id, { active: !sv.active });
                    void services.recalculate();
                  }}
                >
                  {sv.active ? t.active : t.inactive}
                </ui.Button>
              ),
            },
          }))}
        />
      ) : null}
    </ui.Section>
  );
}

/** The Mengenfächer: one component, several billable quantities, a factor per designation. */
export function Fans() {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.presets;
  const table = useStore((s) => s.fansTable);
  const file = useStore((s) => s.fansFile);
  const mapping = useStore((s) => s.fansMapping);
  const derived = useStore((s) => s.fansDerived);
  const note = useStore((s) => s.fansNote);
  const area = mapping?.quantities.find((q) => q.unit === 'm²');
  const by = mapping?.properties[0];
  return (
    <ui.Section title={t.fans} lead={t.fansSub} data={{ 'data-projektteil': 'mengenfaecher' }}>
      <ui.Row kind="aktionen">
        <ui.Button onClick={() => st().loadDemoWallList()}>{t.fansDemo}</ui.Button>
        {mapping ? <ui.Button onClick={() => void st().generateFansNow()}>{t.fansRun}</ui.Button> : null}
      </ui.Row>
      {!table ? <p className={classes.quiet}>{t.fansEmpty}</p> : null}
      {table && mapping ? (
        <>
          <p>
            {file} · <span className={classes.quiet}>{note}</span>
          </p>
          <ui.Table
            columns={[
              { key: 'menge', label: t.quantity },
              { key: 'einheit', label: t.unit },
              { key: 'teile', label: t.parts },
            ]}
            rows={mapping.quantities.map((q) => ({
              key: q.column,
              cells: {
                menge: q.label,
                einheit: <span className={classes.quiet}>{q.unit}</span>,
                teile: <span className={classes.quiet}>{q.parts.length > 1 ? `÷ ${q.parts.length} (${q.parts.join(', ')})` : ''}</span>,
              },
            }))}
          />
          {area && by && !derived.some((d) => d.from === area.column) ? (
            <ui.Row kind="aktionen">
              <ui.Button onClick={() => st().addDerived(area.column, by)}>{t.fansDerive(area.label, by)}</ui.Button>
            </ui.Row>
          ) : null}
          {derived.map((d) => (
            <div key={d.label} data-abgeleitet={d.label}>
              <ui.Subheading>
                {d.label} ({d.unit}) · {factorsSummary(d.factors)}
              </ui.Subheading>
              <ui.Row kind="aktionen">
                <ui.Button onClick={() => st().confirmDerivedFactors(d.label)}>{t.fansConfirm}</ui.Button>
              </ui.Row>
              <ui.Table
                columns={[
                  { key: 'bezeichnung', label: t.designation },
                  { key: 'zeilen', label: t.rows, count: true },
                  { key: 'faktor', label: t.factor(d.factorUnit), count: true },
                  { key: 'zustand', label: t.state },
                  { key: 'gelesen', label: '' },
                ]}
                rows={d.factors.map((f) => ({
                  key: f.value,
                  cells: {
                    bezeichnung: f.value,
                    zeilen: <span className={`${classes.quiet} ${classes.count}`}>{f.count}</span>,
                    faktor: <NumberField label={f.value} value={f.factor.value} placeholder={t.enter} onSet={(v) => st().setDerivedFactor(d.label, f.value, v)} />,
                    zustand: <StateWord value={f.factor.value} confirmed={f.factor.confirmed} />,
                    gelesen: <span className={classes.quiet}>{t.reading(f.reading)}</span>,
                  },
                }))}
              />
            </div>
          ))}
        </>
      ) : null}
    </ui.Section>
  );
}

/* ---------- Prüfen ---------- */

export function CheckView() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.projectPages.check;
  const a = texts.projectPages.general;
  const s = useStore();
  const conflicted = livePositions(s).filter((p) => Object.keys(p.conflicts).length > 0);
  const findings = sortFindings(liveFindings(s));
  const result = s.checkResult;
  const planned = BLOCKS.filter((b) => classificationOf(b.id)?.family === 'BEF' && !isBuilt(b));
  const checkIn = has(s.workflow, 'mengencheck');
  return (
    <div data-projektseite="pruefen">
      <ui.Section title={t.open} lead={t.openSub} data={{ 'data-pruefen': 'offen' }}>
        {conflicted.length === 0 ? (
          <p className={classes.quiet}>{a.nothingOpen}</p>
        ) : (
          <ui.Table
            columns={[
              { key: 'oz', label: t.oz },
              { key: 'kurztext', label: t.shortText },
              { key: 'status', label: t.status },
              { key: 'aktion', label: a.action },
            ]}
            rows={conflicted.map((p) => ({
              key: p.key,
              cells: {
                oz: <span className={`${classes.count} ${classes.quiet}`}>{p.oz}</span>,
                kurztext: shortTextOf(p),
                status: <span className={classes.strong}>{a.conflict}</span>,
                aktion: <ui.Button onClick={() => services.toPosition(p.key)}>{a.toRow}</ui.Button>,
              },
            }))}
          />
        )}
      </ui.Section>

      <ui.Section title={t.check} lead={t.checkSub} data={{ 'data-pruefen': 'mengencheck' }}>
        {checkIn ? (
          <ui.Row kind="aktionen">
            <ui.Button onClick={() => void services.recalculate()}>{t.rerun}</ui.Button>
          </ui.Row>
        ) : null}
        {!checkIn ? (
          <p>
            <span className={classes.strong}>{a.noCheck}</span> <ui.Button onClick={() => void runCheck()}>{a.ingestCheck}</ui.Button>
          </p>
        ) : result ? (
          <>
            <p className={classes.quiet}>
              {findingsSummary(findings)} · {t.ran(result.ran.length, result.ran.length + result.notRun.length)}
            </p>
            {findings.length > 0 ? (
              <ui.Table
                data={{ 'data-befunde': '' }}
                columns={[
                  { key: 'oz', label: t.oz },
                  { key: 'befund', label: t.finding },
                  { key: 'zahlen', label: t.evidence },
                  { key: 'aktion', label: a.action },
                ]}
                rows={findings.map((f) => ({
                  key: f.id,
                  cells: {
                    oz: <span className={`${classes.count} ${classes.quiet}`}>{f.at.oz}</span>,
                    befund: (
                      <>
                        {f.text}{' '}
                        <span className={classes.quiet}>
                          · {SEVERITY_LABEL[f.severity]} · {CHECK_LABEL[f.check]}
                        </span>
                        <div className={classes.quiet}>{f.hint}</div>
                      </>
                    ),
                    zahlen: <span className={`${classes.count} ${classes.quiet}`}>{f.evidence.map((e) => `${e.label} ${e.value}`).join(' · ')}</span>,
                    aktion: <ui.Button onClick={() => services.toPosition(f.at.positionKey)}>{a.toRow}</ui.Button>,
                  },
                }))}
              />
            ) : (
              <p>{t.nothing}</p>
            )}
          </>
        ) : (
          <p className={classes.quiet}>{s.runReport?.skipped.find((x) => x.id.startsWith('mengencheck'))?.reason ?? a.notChecked}</p>
        )}
      </ui.Section>

      {s.warnings.length > 0 ? (
        <ui.Section title={t.warnings} data={{ 'data-pruefen': 'hinweise' }}>
          <Warnings list={s.warnings} />
        </ui.Section>
      ) : null}

      <ui.Section title={t.notRun} data={{ 'data-pruefen': 'nicht-geprueft' }}>
        {(result?.notRun.length ?? 0) + planned.length > 0 ? (
          <ui.Table
            columns={[
              { key: 'pruefung', label: t.inspection },
              { key: 'grund', label: t.reason },
            ]}
            rows={[
              ...(result?.notRun ?? []).map((n) => ({
                key: `check-${n.check}`,
                cells: { pruefung: <span className={classes.quiet}>{CHECK_LABEL[n.check]}</span>, grund: <span className={classes.quiet}>{n.reason}</span> },
              })),
              ...planned.map((b) => ({
                key: `block-${b.id}`,
                cells: { pruefung: <span className={classes.quiet}>{b.name}</span>, grund: <span className={classes.quiet}>{t.planned(b.description)}</span> },
              })),
            ]}
          />
        ) : null}
        <p className={classes.quiet}>{t.notRunNote}</p>
      </ui.Section>
    </div>
  );
}

/* ---------- Export ---------- */

type Purpose = 'arbeitsstand' | 'versendet' | 'schnittstelle';

/** The GAEB formats of the export: where one is offered, the planned X84/X86 are listed too. */
const GAEB_EXPORT: readonly string[] = ['x83', 'x81', 'x82'];

/**
 * Export: format, what for, and the files written so far. `only` limits the formats (Reiter
 * splits them into GAEB, PDF and tables); the first one offered is chosen.
 */
/** `initial`: the format chosen first (the station of „LV ausgeben“ starts on its first ticked one); else the first offered. */
export function ExportView({ only, initial }: { only?: readonly ExportFormat[]; initial?: ExportFormat }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.projectPages.export;
  const s = useStore();
  const formats = (Object.keys(t.formats) as ExportFormat[]).filter((k) => !only || only.includes(k));
  // X84/X86 stand in the choice as planned, with their reason, where GAEB is offered.
  const planned = !only || only.some((k) => GAEB_EXPORT.includes(k)) ? Object.keys(t.plannedFormats) : [];
  const [format, setFormat] = useState<ExportFormat>(initial && formats.includes(initial) ? initial : (formats[0] ?? 'x83'));
  const [purpose, setPurpose] = useState<Purpose>('arbeitsstand');
  const [recipient, setRecipient] = useState('');
  // Positions without quantity block GAEB unless overridden for this export.
  const [allowMissing, setAllowMissing] = useState(false);
  const c = counts(s);
  const written = s.project?.outputs ?? [];
  const missing = isGaebFormat(format) ? missingQuantities(s.project?.positions ?? []) : [];
  const stopped = missing.length > 0 && !allowMissing;
  // An LV that is not current: asked once before it goes out.
  const stale = useLvStale().stale;
  const [asking, setAsking] = useState<string | null>(null);
  const run = (allowStale: boolean) =>
    void exportNow(format, { purpose, recipient, ...(missing.length > 0 && allowMissing ? { allowMissingQuantity: true } : {}), ...(allowStale ? { allowStale: true } : {}) }).then(() => {
      // The override is for one export, never kept (demo checklist step 7).
      setAllowMissing(false);
    });
  return (
    <div data-projektseite="export">
      <ui.Section title={t.head} lead={t.sub} data={{ 'data-export': format }}>
        <ui.Row kind="auswahl">
          <ui.Choice
            label={t.format}
            name="export-format"
            value={format}
            options={[
              ...formats.map((k) => ({ value: k, label: t.formatChoice(t.formats[k] ?? k, t.formatInfo[k] ?? '') })),
              ...planned.map((k) => ({ value: k as ExportFormat, label: t.formatPlanned(t.plannedFormats[k] ?? k, t.plannedReason[k] ?? ''), disabled: true })),
            ]}
            onChoice={(k) => {
              if (formats.includes(k)) setFormat(k);
            }}
          />
        </ui.Row>
        {format !== 'log' ? (
          <ui.Row kind="auswahl" data={{ 'data-export-zweck': purpose }}>
            <span className={classes.quiet}>{t.purpose}</span>
            <ui.Choice
              label={t.purpose}
              name="export-zweck"
              value={purpose}
              options={(['arbeitsstand', 'versendet', 'schnittstelle'] as const).map((p) => ({ value: p, label: t.purposes[p] ?? p }))}
              onChoice={setPurpose}
            />
            {purpose === 'versendet' ? <ui.Input label={t.recipient} value={recipient} onChange={setRecipient} /> : null}
          </ui.Row>
        ) : null}
        <ui.Row kind="aktionen">
          <ui.Button
            kind="ziel"
            disabled={c.positions === 0 || stopped}
            onClick={() => {
              const question = stale && format !== 'log' ? staleExportQuestion(useStore.getState()) : null;
              if (question) setAsking(question);
              else run(false);
            }}
          >
            {t.button}
          </ui.Button>
          <span className={classes.quiet}>
            {t.summary(c.positions, c.sum === null ? texts.projectPages.general.noPrices : eur(c.sum))}
            {c.conflicts > 0 ? (
              <>
                {' · '}
                <span className={classes.strong}>{t.open(c.conflicts)}</span>
              </>
            ) : null}
          </span>
        </ui.Row>
        {asking ? (
          <StaleExportQuestion
            question={asking}
            onYes={() => {
              setAsking(null);
              run(true);
            }}
            onNo={() => setAsking(null)}
          />
        ) : null}
        <EstimateExportHint />
        {missing.length > 0 ? (
          <div data-missing-quantity={missing.length}>
            <p className={classes.warning}>▲ {t.missingQuantity(missingQuantityList(missing))}</p>
            <ui.Tick label={t.allowMissingQuantity} on={allowMissing} onSwitch={() => setAllowMissing(!allowMissing)} />
          </div>
        ) : null}
        {format === 'x83' || format === 'x81' || format === 'x82' ? <p className={classes.quiet}>{t.unvalidated}</p> : null}
      </ui.Section>
      <ui.Section title={t.outputs} data={{ 'data-export-dateien': '' }}>
        {written.length === 0 ? (
          <p className={classes.quiet}>{t.noOutputs}</p>
        ) : (
          <ui.Table
            columns={[
              { key: 'datei', label: t.file },
              { key: 'art', label: t.kind },
              { key: 'zweck', label: t.intendedUse },
              { key: 'erstellt', label: t.created },
              { key: 'pruefsumme', label: t.checksum },
            ]}
            rows={written.map((o) => ({
              key: o.id,
              cells: {
                datei: o.fileName,
                art: <span className={classes.quiet}>{o.kind.toUpperCase()}</span>,
                zweck: <span className={classes.quiet}>{t.purposes[o.purpose] ?? o.purpose}</span>,
                erstellt: <span className={classes.quiet}>{when(o.createdAt)}</span>,
                pruefsumme: <span className={`${classes.quiet} ${classes.count}`}>{o.checksum.slice(0, 12)}</span>,
              },
            }))}
          />
        )}
      </ui.Section>
    </div>
  );
}
