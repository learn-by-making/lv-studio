import { Page, render } from '@lv-studio/pdf';
import { addBlock, connect, connectionProblem, emptyWorkflow, runWorkflow, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { lvAtInput } from './output.js';
import { buildRunners, generatedLvs, type ReadLv, type RunnerContext } from './runners.js';

/**
 * „LV aus PDF lesen“ (KA4): a printed LV → the LV on the wire, tagged as read. The PDF is
 * written here with the app's own PDF writer; project, office and positions are invented.
 */
function printedLv(): Uint8Array {
  const p = new Page(1);
  p.text(50, 90, 'OZ', { bold: true });
  p.text(105, 90, 'Leistungsbeschreibung', { bold: true });
  p.text(345, 90, 'Menge', { bold: true });
  p.text(392, 90, 'ME', { bold: true });
  p.text(455, 90, 'EP', { bold: true });
  p.text(525, 90, 'GP', { bold: true });
  p.text(105, 108, 'Stand: Vorabzug für die Abstimmung');
  p.text(50, 130, '03', { bold: true });
  p.text(105, 130, 'Fliesenarbeiten', { bold: true });
  p.text(50, 150, '03.0010');
  p.text(105, 150, 'Wandfliesen 30 x 60 cm', { bold: true });
  p.text(385, 150, '58,20', { align: 'right' });
  p.text(392, 150, 'm²');
  p.text(485, 150, '64,00', { align: 'right' });
  p.text(550, 150, '3.724,80', { align: 'right' });
  p.text(105, 161, 'Steingut, weiß matt, im Dünnbett verlegt.');
  p.text(50, 185, '03.0020');
  p.text(105, 185, 'Silikonfuge Wandanschluss', { bold: true });
  p.text(385, 185, '42,00', { align: 'right' });
  p.text(392, 185, 'm');
  p.text(485, 185, '4,50', { align: 'right' });
  p.text(550, 185, '189,00', { align: 'right' });
  p.text(50, 210, '03.0030');
  p.text(105, 210, 'Bodenfliesen nach Bemusterung', { bold: true });
  return render([p], { title: 'LV Fliesen', producer: 'Test, erfunden' });
}

/** Text, but no LV: an invented note without an OZ column. */
function note(): Uint8Array {
  const p = new Page(1);
  p.text(50, 80, 'Aktennotiz zur Bemusterung', { bold: true });
  p.text(50, 100, 'Die Muster der Wandfliesen liegen im Baubüro aus.');
  return render([p], { title: 'Notiz', producer: 'Test, erfunden' });
}

const context = (files: RunnerContext['files']): RunnerContext => ({ files }) as RunnerContext;

function withReader(): Workflow {
  let wf = addBlock(emptyWorkflow('t'), 'lv-aus-pdf').workflow;
  wf = addBlock(wf, 'uebernehmen-bewerten').workflow;
  return addBlock(wf, 'lv').workflow;
}

describe('LV aus PDF lesen', () => {
  it('connects to „Übernehmen“ and to the LVZ through connectionProblem', () => {
    const wf = withReader();
    expect(connectionProblem(wf, 'lv-aus-pdf', 'uebernehmen-bewerten')).toBeNull();
    expect(connectionProblem(wf, 'lv-aus-pdf', 'lv')).toBeNull();
    const wired = connect(connect(wf, 'lv-aus-pdf', 'uebernehmen-bewerten'), 'lv-aus-pdf', 'lv');
    expect(wired.connections.map((c) => [c.from, c.to, c.fromPort, c.toPort])).toEqual([
      ['lv-aus-pdf', 'uebernehmen-bewerten', 'lv', 'lv'],
      ['lv-aus-pdf', 'lv', 'lv', 'lv'],
    ]);
  });

  it('gives the printed LV on the lv wire, tagged as read, with the reader’s report; never the project’s LV', async () => {
    const wf: Workflow = { id: 'w', name: 't', blocks: [{ id: 'lese', definition: 'lv-aus-pdf', config: {} }], connections: [] };
    const report = await runWorkflow(wf, buildRunners(context((id) => (id === 'lese' ? { name: 'LV Fliesen.pdf', inhalt: printedLv() } : undefined))));
    expect(report.skipped).toEqual([]);
    const lv = report.outputs.get('lese')?.lv?.[0] as ReadLv;
    expect(lv).toMatchObject({ kind: 'gaeb-lv', datei: 'LV Fliesen.pdf' });
    expect(lv.titles).toEqual([{ key: '03', name: 'Fliesenarbeiten' }]);
    expect(lv.positions.map((p) => [p.oz, p.source.shortText, p.source.quantity, p.unit, p.unitPrice, p.quantityMissing ?? false])).toEqual([
      ['1.03.0010', 'Wandfliesen 30 x 60 cm', 58.2, 'm²', 64, false],
      ['1.03.0020', 'Silikonfuge Wandanschluss', 42, 'm', 4.5, false],
      ['1.03.0030', 'Bodenfliesen nach Bemusterung', 0, '', null, true],
    ]);
    expect(lv.bericht[0]).toBe('3 Positionen und 1 Titel aus LV Fliesen.pdf (PDF).');
    // The line that became nothing, first in the report and with its number on the page.
    expect(lv.bericht[1]).toMatch(/^verworfen: Zeile 2 \(Seite 1\): keine OZ erkannt.*Stand: Vorabzug/);
    expect(lv.meldungen?.find((m) => m.art === 'verworfen')).toMatchObject({ zeile: 2, schritt: 'PDF → Tabelle' });
    // Read, not generated: the app does not take it as the project's LV; an Ausgabe names the file.
    expect(generatedLvs(report)).toEqual([]);
    expect(lvAtInput({ lv: [lv] }, { name: 'x', titles: [], positions: [] }).readFrom).toBe('LV Fliesen.pdf');
  });

  it('a PDF that holds no LV gives none; the block says so in one sentence and the run goes on', async () => {
    const wf: Workflow = {
      id: 'w',
      name: 't',
      blocks: [
        { id: 'notiz', definition: 'lv-aus-pdf', config: {} },
        { id: 'lv-pdf', definition: 'lv-aus-pdf', config: {} },
      ],
      connections: [],
    };
    const files: RunnerContext['files'] = (id) =>
      id === 'notiz' ? { name: 'Notiz.pdf', inhalt: note() } : id === 'lv-pdf' ? { name: 'LV Fliesen.pdf', inhalt: printedLv() } : undefined;
    const report = await runWorkflow(wf, buildRunners(context(files)));
    expect(report.skipped).toEqual([{ id: 'notiz', label: expect.any(String), reason: 'In „Notiz.pdf“ steht keine OZ-Spalte, daraus entsteht kein LV.', upstream: false }]);
    expect(report.outputs.get('notiz')).toBeUndefined();
    expect(report.ran).toContain('lv-pdf');
    expect((report.outputs.get('lv-pdf')?.lv?.[0] as ReadLv | undefined)?.positions).toHaveLength(3);
  });

  it('without a PDF the block says why and the run goes on', async () => {
    const wf: Workflow = { id: 'w', name: 't', blocks: [{ id: 'lese', definition: 'lv-aus-pdf', config: {} }], connections: [] };
    const none = await runWorkflow(wf, buildRunners(context(() => undefined)));
    expect(none.skipped[0]?.reason).toBe('Keine Datei im Baustein geladen.');
    const other = await runWorkflow(wf, buildRunners(context(() => ({ name: 'LV.x83', inhalt: '<GAEB/>' }))));
    expect(other.skipped[0]?.reason).toBe('„LV.x83“ ist keine PDF-Datei.');
  });
});
