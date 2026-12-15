/**
 * A Baustein in the window „Eigenschaften“, as the design draws it: the type line („Baustein“, its
 * name; no plaque and no Kürzel: those stand only in the Baukasten), then four tabs — Baustein (its name, kind, family, its
 * settings and files, what it does, the way to the table's Gliederung for a block with a table, the
 * actions, and, while the switch „Hinweise“ is on, the definition's `help.short` with `help.long`
 * folded below it, `data-properties-explanation`), Zustand (its state, its marks, the input it reads and its versions), Eingänge (each input
 * and what is wired to it) and Ausgang (each output, what takes it, the files it made). The tab chosen
 * last stays for the next block (one moves through the chain looking at the same thing).
 *
 * The frame's form of the shared `Properties` for a block; Stapel and Reiter keep `properties.tsx`. It
 * is built of the same parts (`NodeName`, `NodeSettings`, `NodeGeneral`, `NodeInfo`, `NodeHelp`,
 * `StandSections`) and of the kit; it asks the authorities, never re-derives: the state is
 * `useNodeState` (`nodeState`), the marks `stationEntryOf` (`runMarksOf`), the plugs `portSlots`, the
 * files `useResultFilesOf` (`resultFilesOf`), what a block's page is `stationPage`.
 *
 * Like every shared part it writes no class and no colour; its words are the layout's
 * (`BlockTabsWords`). The root is `data-properties` with `data-properties-kind="block"`, the tabs
 * `data-properties-tab` (`baustein`, `zustand`, `eingaenge`, `ausgang`), each fact
 * `data-properties-block` with its name, a port's row `data-properties-port`.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { classificationOf, definitionOf, familyInfo, INPUT_NODE_ID, instanceLabel, PLUG_ROLE_NAME, PORT_NAME, type PortSlot, portSlots, readPlugs, reportId, ROLE_NAME, roleOf, shippedBlock, workflowAtPath } from '@lv-studio/workflow';
import { useState } from 'react';
import { useDesign } from '../controls/design.js';
import { useHintsOn } from '../controls/hint.js';
import { Button, Field, Fields, Note, Tabs, TypeRow } from '../controls/kit.js';
import { openFilePreview } from './file-preview.js';
import { navigate } from './frame.js';
import { BlockPageWays, surfaceTarget } from './level.js';
import { KitNodeGeneral } from './kit-menu.js';
import { NodeHelp, NodeInfo, NodeName, NodeSettings, RetiredNote, useNodeState, workflowNodeInside } from './node.js';
import { StandSections } from './properties-stands.js';
import type { BlockSelection } from './properties.js';
import { useResultFilesOf } from './result-tile.js';
import { stationEntryOf, useStationModelOf } from './station-view.js';
import { LV_GRID, stationPage } from './workflow-tabs.js';

/** The four tabs of a Baustein. */
export type BlockTab = 'baustein' | 'zustand' | 'eingaenge' | 'ausgang';
export const BLOCK_TABS: readonly BlockTab[] = ['baustein', 'zustand', 'eingaenge', 'ausgang'];

/** The words of a Baustein in „Eigenschaften“, from the layout. */
export interface BlockTabsWords {
  /** The kind of thing in the type line („Baustein“). */
  type: string;
  tabs: Record<BlockTab, string>;
  /** The group of tabs (its accessible name). */
  tabsLabel: string;
  block: string;
  /** The field of the block's Art (its word is the catalogue's, `ROLE_NAME`). */
  kind: string;
  family: string;
  /** The way to the table's Gliederung, for a block with a table. */
  outline: string;
  outlineLink: string;
  state: string;
  results: string;
  marks: string;
  handEditedName: string;
  handEdited: (n: number) => string;
  refresh: string;
  changed: string;
  yes: string;
  no: string;
  /** A value nobody can know yet: said as missing, never as „nein“ or 0. */
  missing: string;
  /** A port no wire reaches; a block without inputs or outputs. */
  notWired: string;
  noInputs: string;
  noOutputs: string;
  free: string;
  files: string;
  noFiles: string;
  /** A block not on the level the Baukasten stands on: why its settings are not here, and the way to it. */
  notReachable: string;
  notReachableTip: string;
  toStation: string;
  unknown: string;
  /** The block's help (`help.short`, `help.long` folded below): the section's accessible name, and the fold's word. */
  explanation: string;
  explanationMore: string;
}

let lastTab: BlockTab = 'baustein';

/** A port's row: its name, and the names of the blocks on the other end of its wires (or „nicht verbunden“). */
function PortRows({ id, side, words }: { id: string; side: 'in' | 'out'; words: BlockTabsWords }) {
  const { texts } = useDesign();
  const level = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  const block = level.blocks.find((b) => b.id === id);
  if (!block) return null;
  const slots = portSlots(block, side);
  if (slots.length === 0) return <Note>{side === 'in' ? words.noInputs : words.noOutputs}</Note>;
  const name = (other: string) => {
    const b = level.blocks.find((x) => x.id === other);
    return b ? instanceLabel(b) : other;
  };
  // NE14: a plug of IN says its Rolle beside what it is wired to (a word, not a colour).
  const plugs = block.definition === INPUT_NODE_ID ? readPlugs(block.config) : [];
  const roleOfSlot = (slot: PortSlot) => {
    const role = slot.plug === null ? undefined : plugs[slot.plug]?.role;
    return role ? ` · ${texts.node.plugRole} ${PLUG_ROLE_NAME[role]}` : '';
  };
  const ends = (slot: PortSlot) =>
    slot.kind === null
      ? []
      : level.connections
          .filter((c) => (side === 'in' ? c.to === id && c.toPort === slot.kind : c.from === id && c.fromPort === slot.kind))
          .map((c) => (side === 'in' ? `${name(c.from)} · ${PORT_NAME[c.fromPort] ?? c.fromPort}` : name(c.to)));
  return (
    <Fields>
      {slots.map((slot, i) => {
        const others = ends(slot);
        const label = slot.label ?? (slot.kind ? (PORT_NAME[slot.kind] ?? slot.kind) : words.free);
        return (
          <Field key={slot.plug === null ? (slot.kind ?? `frei-${i}`) : `stecker-${slot.plug}`} name={label} set data={{ 'data-properties-port': `${side}:${slot.kind ?? 'frei'}` }}>
            {others.length > 0 ? others.join(', ') : words.notWired}
            {roleOfSlot(slot)}
          </Field>
        );
      })}
    </Fields>
  );
}

/**
 * The Baustein of a selection in tabs. `onOutline` opens the table's Gliederung in „Eigenschaften“
 * (the layout's); without it a block with a table shows no way there.
 */
export function BlockTabs({ sel, words, onOutline }: { sel: BlockSelection; words: BlockTabsWords; onOutline?: () => void }) {
  const { texts } = useDesign();
  const [tab, setTab] = useState<BlockTab>(lastTab);
  // The block's help is an explanation: shown only while the switch „Hinweise“ is on (NF8a).
  const explained = useHintsOn();
  const active = useStack((s) => s.activeTrack);
  const kitPath = useStore((s) => s.kitPath);
  const kitBlock = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === sel.id));
  const here = active === sel.track;
  // On the level the Baukasten stands on: only then the kit-keyed parts speak of this block.
  const onLevel = here && !!kitBlock && reportId(kitPath, sel.id) === sel.reportId;
  const live = useNodeState(sel.id);
  const model = useStationModelOf(sel.node ? { track: sel.track, node: sel.node } : null);
  const found = stationEntryOf(model, sel.id);
  const entry = found?.reportId === sel.reportId ? found : null;
  const files = useResultFilesOf(here ? sel.reportId : null);
  const def = kitBlock && onLevel ? definitionOf(kitBlock) : undefined;
  const definition = def?.id ?? entry?.type;
  const label = entry?.label ?? (onLevel && kitBlock ? instanceLabel(kitBlock) : null);
  if (!label || !definition) return <Note>{words.unknown}</Note>;
  const family = classificationOf(definition)?.family ?? null;
  // The Art in words (NB5.2): the graph's sign is never its only carrier.
  const role = roleOf(def ?? definition);
  const help = shippedBlock(definition)?.help;
  // A Workflow chosen in the Baukasten: how many Bausteine it holds („aufklappen“ is in `NodeGeneral`).
  const inside = kitBlock && onLevel ? workflowNodeInside(kitBlock) : null;
  const stage = entry?.state.stage ?? (onLevel ? live.stage : null);
  const choose = (t: BlockTab) => {
    lastTab = t;
    setTab(t);
  };
  const yesNo = (v: boolean | null) => (v === null ? words.missing : v ? words.yes : words.no);
  const view = sel.view === 'kit' ? 'kit' : 'normal';
  return (
    <div data-properties="" data-properties-kind="block" data-properties-tab-open={tab}>
      <TypeRow
        kind={words.type}
        name={<span data-properties-name="">{label}</span>}
        data={{ 'data-properties-head': '', ...(stage ? { 'data-state': stage } : {}) }}
      />
      <Tabs label={words.tabsLabel} tabs={BLOCK_TABS.map((t) => [t, words.tabs[t]] as const)} value={tab} onChoose={choose} data={{ 'data-properties-tabs': '' }} each="data-properties-tab" />
      <RetiredNote definition={definition} />
      {!onLevel ? (
        <div data-properties-unreachable="">
          <Note hint={words.notReachableTip}>{words.notReachable}</Note>
          {entry ? (
            <Button onClick={() => navigate(entry.nav.target)} data={{ 'data-properties-to-station': sel.id }}>
              {words.toStation}
            </Button>
          ) : null}
        </div>
      ) : (
        <div role="tabpanel" data-properties-panel={tab}>
          {tab === 'baustein' ? (
            <>
              <Fields>
                <Field name={words.block} set data={{ 'data-properties-block': 'block' }}>
                  {def?.name ?? definition}
                </Field>
                <Field name={words.kind} set data={{ 'data-properties-block': 'kind' }}>
                  {role ? ROLE_NAME[role] : words.missing}
                </Field>
                <Field name={words.family} set data={{ 'data-properties-block': 'family' }}>
                  {family ? familyInfo(family).name : '–'}
                </Field>
                {inside === null ? null : (
                  <Field name={texts.level.insideName} set data={{ 'data-properties-block': 'inside' }}>
                    {String(inside)}
                  </Field>
                )}
                {onOutline && stationPage(definition) === LV_GRID ? (
                  <Field name={words.outline} data={{ 'data-properties-block': 'outline' }}>
                    <Button kind="link" data={{ 'data-properties-outline-link': '' }} onClick={onOutline}>
                      {words.outlineLink}
                    </Button>
                  </Field>
                ) : null}
              </Fields>
              <section data-properties-settings="" data-properties-view={view} aria-label={texts.properties.settings}>
                {/* Another block starts with a fresh name draft (the key). */}
                <NodeName key={sel.reportId} id={sel.id} view={view} />
                <NodeSettings
                  id={sel.id}
                  view={view}
                  {...(entry ? { onPage: () => navigate(entry.nav.target) } : view === 'kit' ? { onPage: (page: string) => navigate({ kind: 'werkzeug', id: page }) } : {})}
                  // Chosen in the Baukasten: its page here, in the main view or a window of its own (14 Dec 2026).
                  {...(view === 'kit' && surfaceTarget(sel.id) ? { pageWays: <BlockPageWays id={sel.id} /> } : {})}
                />
              </section>
              {view === 'kit' ? (
                <div data-properties-general="">
                  <KitNodeGeneral id={sel.id} name={false} facts={false} />
                </div>
              ) : null}
              <section data-properties-help="" aria-label={texts.properties.help}>
                <NodeHelp id={sel.id} retiredNote={false} />
              </section>
              {explained && help ? (
                <section data-properties-explanation="" aria-label={words.explanation}>
                  <p data-properties-explanation-short="">{help.short}</p>
                  <details data-properties-explanation-long="">
                    <summary>{words.explanationMore}</summary>
                    <p>{help.long}</p>
                  </details>
                </section>
              ) : null}
            </>
          ) : null}
          {tab === 'zustand' ? (
            <>
              <section data-properties-state-info="" aria-label={words.state}>
                <NodeInfo id={sel.id} />
              </section>
              {entry ? (
                <Fields label={words.marks}>
                  <Field name={words.handEditedName} set data={{ 'data-properties-sign': 'handEdited' }}>
                    {entry.signs.handEdited === null ? words.missing : words.handEdited(entry.signs.handEdited)}
                  </Field>
                  <Field name={words.refresh} set data={{ 'data-properties-sign': 'refresh' }}>
                    {yesNo(entry.signs.refresh)}
                  </Field>
                  <Field name={words.changed} set data={{ 'data-properties-sign': 'changed' }}>
                    {yesNo(entry.signs.changed)}
                  </Field>
                </Fields>
              ) : null}
              <StandSections rid={sel.reportId} />
            </>
          ) : null}
          {tab === 'eingaenge' ? <PortRows id={sel.id} side="in" words={words} /> : null}
          {tab === 'ausgang' ? (
            <>
              <PortRows id={sel.id} side="out" words={words} />
              <section data-properties-files="" aria-label={words.files}>
                {files.length === 0 ? <Note>{words.noFiles}</Note> : null}
                {files.length > 0 ? (
                  <Fields>
                    {files.map((f) => (
                      <Field key={f.name} name={words.files} data={{ 'data-properties-file': f.name }}>
                        <Button kind="link" label={texts.workflowTabs.stationPreviewOf(f.name)} onClick={() => openFilePreview(f)}>
                          {f.name}
                        </Button>
                      </Field>
                    ))}
                  </Fields>
                ) : null}
              </section>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
