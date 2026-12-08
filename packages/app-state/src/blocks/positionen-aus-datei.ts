import { type ProposalResult, readPositionsFile } from '@lv-studio/module-api';
import { heldFilesOf, textOf } from '../module-results-run.js';
import type { PositionsFileReport, PositionsFileResult } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const positionenAusDateiBehaviour = defineBehaviour('positionen-aus-datei', {
  wireTo: ['lv'],
  /**
   * Positions an outside tool wrote (`lvstudio-positionen/1`). Every held file is read;
   * the proposals go to the `lv` block like any module's, so the merge — manual values, locks,
   * conflicts — is the one in core. A file that cannot be read stops the block with its reason;
   * a broken position inside a readable file is left out and named.
   */
  runner: (context) => ({ instance }) => {
    const files = heldFilesOf(context, instance.id);
    if (files.length === 0) throw new Error('Keine Positionsdatei im Baustein geladen.');
    const reports: PositionsFileReport[] = [];
    const titles = new Map<string, { key: string; name: string }>();
    const proposals: ProposalResult['proposals'][number][] = [];
    const warnings: ProposalResult['warnings'][number][] = [];
    const seen = new Set<string>();
    for (const file of files) {
      const r = readPositionsFile(textOf(file));
      if (!r.ok) throw new Error(`„${file.name}“: ${r.grund}`);
      const duplicate: string[] = [];
      for (const t of r.ergebnis.titles) if (!titles.has(t.key)) titles.set(t.key, t);
      for (const p of r.ergebnis.proposals) {
        if (seen.has(p.key)) {
          duplicate.push(p.key);
          continue;
        }
        seen.add(p.key);
        proposals.push(p);
      }
      warnings.push(
        ...r.ergebnis.warnings.map((w) => ({ ...w, text: `${file.name}: ${w.text}` })),
      );
      if (duplicate.length > 0)
        warnings.push({
          kind: 'extern-doppelt',
          text: `${file.name}: ${duplicate.length} Position(en) schon aus einer früheren Datei: ${duplicate.join(', ')}.`,
          hint: 'Die erste Datei gilt; die späteren Einträge sind nicht übernommen.',
        });
      reports.push({
        datei: file.name,
        werkzeug: r.werkzeug.version
          ? `${r.werkzeug.name} ${r.werkzeug.version}`
          : r.werkzeug.name,
        positionen: r.ergebnis.proposals.length - duplicate.length,
        verworfen: r.verworfen,
        ohneMengenzeilen: r.ohneMengenzeilen,
        doppelt: duplicate,
      });
    }
    if (proposals.length === 0)
      throw new Error('Die Positionsdatei enthält keine übernehmbare Position.');
    const result: PositionsFileResult = {
      kind: 'positionsdatei',
      berichte: reports,
      titles: [...titles.values()],
      proposals,
      warnings,
    };
    return { positions: [result] };
  },
});
