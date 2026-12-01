/**
 * Die Palette: eigene Workflows und Phasen hineinlegen,
 * einsetzen, als Datei weitergeben, aus einer Datei laden, entfernen. Ein gemeinsamer Teil (0055):
 * Stapel und Reiter zeigen ihn im Baukasten, Tabelle, Klassisch und Explorer als Seite.
 *
 * Was passiert, entscheidet `usePalette` in app-state; dieser Teil zeigt nur und meldet.
 */
import { downloadBytes, type PaletteResult, usePalette, useStack, useStore } from '@lv-studio/app-state';
import { type PaletteEntry, interfaceOf, interfaceSentence } from '@lv-studio/palette';
import { phasesOf } from '@lv-studio/stapel';
import { workflowAtPath } from '@lv-studio/workflow';
import { useState } from 'react';
import { useDesign } from './design.js';
import { ConfirmButton } from './parts.js';

function date(iso: string): string {
  const [j, m, t] = iso.slice(0, 10).split('-');
  return j && m && t ? `${t}.${m}.${j}` : iso;
}

/** One line on what an entry holds: blocks or workflows, the interface, the own blocks carried. */
function contentSentence(e: PaletteEntry, t: ReturnType<typeof useDesign>['texts']['palette']): string {
  const parts: string[] = [];
  if (e.art === 'workflow') {
    parts.push(t.blocks(e.inhalt.workflow.blocks.length));
    parts.push(interfaceSentence(interfaceOf(e.inhalt.workflow)));
  } else {
    parts.push(t.workflows(e.inhalt.workflows.length));
  }
  if (e.bausteine.length > 0) parts.push(t.ownWith(e.bausteine.length));
  if (e.beschreibung) parts.unshift(e.beschreibung);
  return parts.join(' · ');
}

export function PalettePage() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.palette;
  const palette = usePalette((s) => s.palette);
  const saved = usePalette((s) => s.message);
  const stack = useStack((s) => s.stack);
  const workflow = useStore((s) => s.workflow);
  const path = useStore((s) => s.kitPath);
  const level = workflowAtPath(workflow, path);
  const phases = stack ? phasesOf(stack) : [];
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [phase, setPhase] = useState('');
  const [hints, setHints] = useState<string[]>([]);
  const chosenPhase = phases.some((p) => p.id === phase) ? phase : (phases[0]?.id ?? '');

  const answer = (r: PaletteResult) => {
    services.reportMessage(r.text);
    setHints(r.messages);
    return r.ok;
  };
  const insert = async (id: string) => {
    if (answer(usePalette.getState().insert(id))) await services.recalculate();
  };
  const passOn = (id?: string) => {
    const d = usePalette.getState().asFile(id);
    if (!d) {
      services.reportMessage(t.nothingToPassOn);
      return;
    }
    downloadBytes(d.name, d.content, 'application/json');
    services.reportMessage(t.passedOn(d.name));
  };

  const rows = (list: readonly PaletteEntry[], own: boolean) =>
    list.map((e) => ({
      key: e.id,
      cells: {
        name: <span className={classes.strong}>{e.name}</span>,
        art: t.kind[e.art],
        datum: <span className={classes.count}>{date(e.datum)}</span>,
        inhalt: <span className={classes.small}>{contentSentence(e, t)}</span>,
        aktion: (
          <ui.Row kind="aktionen" data={{ 'data-palette-eintrag': e.id }}>
            <ui.Button label={`${e.name}: ${t.insert}`} onClick={() => void insert(e.id)}>
              {t.insert}
            </ui.Button>
            {own ? (
              <>
                <ui.Button label={`${e.name}: ${t.passOn}`} onClick={() => passOn(e.id)}>
                  {t.passOn}
                </ui.Button>
                <ConfirmButton label={e.name} question={t.removeYes} onYes={() => answer(usePalette.getState().remove(e.id))}>
                  {t.remove}
                </ConfirmButton>
              </>
            ) : null}
          </ui.Row>
        ),
      },
    }));
  const columns = [
    { key: 'name', label: t.columns.name },
    { key: 'art', label: t.columns.kind },
    { key: 'datum', label: t.columns.date },
    { key: 'inhalt', label: t.columns.content },
    { key: 'aktion', label: t.columns.action },
  ];

  return (
    <div data-palette="">
      <ui.Section title={t.title} lead={t.lead}>
        {saved ? (
          <ui.Hint kind="meldung">
            {t.savedProblem}: {saved}
          </ui.Hint>
        ) : null}
        <ui.Subheading>{t.intoTitle}</ui.Subheading>
        <p className={`${classes.quiet} ${classes.small}`}>{t.workflowLead}</p>
        <ui.Row kind="aktionen" data={{ 'data-palette-hinein': 'workflow' }}>
          <ui.Input label={t.workflowQuestion} value={name} placeholder={level.name} onChange={setName} />
          <ui.Input label={t.description} value={description} onChange={setDescription} wide />
          <ui.Button
            kind="haupt"
            label={`${t.kind.workflow}: ${t.putIn}`}
            disabled={level.blocks.length === 0}
            onClick={() => {
              const ok = answer(usePalette.getState().workflowHineinlegen({ name: name.trim() || level.name, description: description }));
              if (ok) {
                setName('');
                setDescription('');
              }
            }}
          >
            {t.putIn}
          </ui.Button>
        </ui.Row>
        {stack ? (
          <>
            <p className={`${classes.quiet} ${classes.small}`}>{t.phaseLead}</p>
            <ui.Row kind="aktionen" data={{ 'data-palette-hinein': 'phase' }}>
              <ui.Choice
                label={t.phaseQuestion}
                name="palette-phase"
                value={chosenPhase}
                options={phases.map((p) => ({ value: p.id, label: p.name }))}
                onChoice={setPhase}
              />
              <ui.Button
                label={`${t.kind.phase}: ${t.putIn}`}
                disabled={chosenPhase === ''}
                onClick={() => answer(usePalette.getState().phaseHineinlegen(chosenPhase, { ...(description ? { description: description } : {}) }))}
              >
                {t.putIn}
              </ui.Button>
            </ui.Row>
          </>
        ) : (
          <p className={`${classes.quiet} ${classes.small}`}>{t.noProject}</p>
        )}
        {hints.length > 0 ? (
          <ui.Hint kind="meldung" data={{ 'data-palette-hinweise': String(hints.length) }}>
            {t.messages}: {hints.join(' ')}
          </ui.Hint>
        ) : null}
      </ui.Section>
      <ui.Section title={t.own} data={{ 'data-palette-ordner': 'eigene' }}>
        <ui.Row kind="aktionen">
          <ui.Button onClick={() => services.chooseFile('.json', (f) => void f.text().then((x) => answer(usePalette.getState().fileLoad(x))))}>
            {t.loadFile}
          </ui.Button>
          <ui.Button disabled={palette.eintraege.length === 0} onClick={() => passOn()}>
            {t.passOnAll}
          </ui.Button>
        </ui.Row>
        {palette.eintraege.length === 0 ? (
          <p className={`${classes.quiet} ${classes.small}`}>{t.ownEmpty}</p>
        ) : (
          <ui.Table columns={columns} rows={rows(palette.eintraege, true)} />
        )}
      </ui.Section>
      <ui.Section title={t.examples} lead={t.examplesLead} data={{ 'data-palette-ordner': 'beispiele' }}>
        <ui.Table columns={columns} rows={rows(usePalette.getState().examples(), false)} />
      </ui.Section>
    </div>
  );
}
