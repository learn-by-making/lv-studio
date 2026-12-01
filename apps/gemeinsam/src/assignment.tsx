import { useStore } from '@lv-studio/app-state';
import { type AvaComparison, AVA_ASSIGNMENT_SOURCE } from '@lv-studio/ava-austausch';
import { eur } from '@lv-studio/lv-model';
import type { AssignmentKind } from '@lv-studio/lv-vergleich';
import type { ReimportComparison } from '@lv-studio/rueckimport';
import { useDesign } from './design.js';

/**
 * Proposed pairs of a returned file (0064): a position the bidder or the AVA renumbered, found
 * over its short text, or the same OZ with a rewritten text. Each is confirmed or turned down here;
 * the answer is stored with the project and counts on the next return of the same file position.
 * Used by the Preisspiegel, the Rückimport of both layouts and the returned LV.
 */

export interface AssignmentQuestion {
  /** Stable React key. */
  id: string;
  /** Bidder, file name or „AVA-Rücklauf“ — whose answer it is. */
  source: string;
  fileOz: string;
  fileShortText: string;
  lvOz: string;
  lvShortText: string;
  positionKey: string;
  how: AssignmentKind;
  reason: string;
  /** The price waiting on the answer (Preisspiegel); absent where there is none to show. */
  ep?: number | null;
}

const st = () => useStore.getState();

export function AssignmentProposals({ questions, showSource = true }: { questions: readonly AssignmentQuestion[]; showSource?: boolean }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.assignment;
  if (questions.length === 0) return null;
  const withEp = questions.some((f) => f.ep !== undefined);
  const decide = (f: AssignmentQuestion, yes: boolean) => {
    st().assignmentDecide(
      { quelle: f.source, dateiOz: f.fileOz, dateiKurztext: f.fileShortText, positionKey: f.positionKey, wie: f.how, grund: f.reason },
      yes,
    );
    services.reportMessage(yes ? t.confirmed(f.fileOz, f.lvOz) : t.rejected(f.fileOz, f.lvOz));
    void services.recalculate();
  };
  return (
    <div data-zuordnungen="">
      <ui.Subheading>{t.title(questions.length)}</ui.Subheading>
      <p className={classes.small}>{t.lead}</p>
      <ui.List
        columns={[
          ...(showSource ? [{ key: 'quelle', label: t.columns.source }] : []),
          { key: 'datei', label: t.columns.file },
          { key: 'lv', label: t.columns.lv },
          { key: 'grund', label: t.columns.reason },
          ...(withEp ? [{ key: 'ep', label: t.columns.ep }] : []),
          { key: 'aktion', label: t.columns.action },
        ]}
        rows={questions.map((f) => ({
          key: f.id,
          cells: {
            quelle: f.source,
            datei: (
              <span>
                <span className={classes.count}>{f.fileOz}</span> {f.fileShortText || t.withoutText}
              </span>
            ),
            lv: (
              <span>
                <span className={classes.count}>{f.lvOz}</span> {f.lvShortText || t.withoutText}
              </span>
            ),
            grund: (
              <span>
                <span className={classes.strong}>{t.proposed}</span> · {f.reason}
              </span>
            ),
            ep: f.ep === undefined ? '' : f.ep === null ? t.withoutPrice : <span className={classes.count}>{eur(f.ep)}</span>,
            aktion: (
              <span data-zuordnung-aktion={f.fileOz}>
                <ui.Button kind="link" onClick={() => decide(f, true)}>
                  {t.confirm}
                </ui.Button>{' '}
                <ui.Button kind="link" onClick={() => decide(f, false)}>
                  {t.reject}
                </ui.Button>
              </span>
            ),
          },
        }))}
      />
    </div>
  );
}

/** The proposed pairs of one Rückimport comparison, as questions (0064); the file name is the source. */
export function reimportQuestions(comparison: ReimportComparison): AssignmentQuestion[] {
  return comparison.zeilen.flatMap((z) =>
    z.zuordnung && !z.zuordnung.bestaetigt && z.positionKey && z.zuordnung.wie !== 'gespeichert' && z.zuordnung.wie !== 'titelPosition'
      ? [
          {
            id: z.id,
            source: comparison.dateiName,
            fileOz: z.zuordnung.dateiOz,
            fileShortText: z.zuordnung.dateiKurztext,
            lvOz: z.oz,
            lvShortText: z.kurztext.vorher,
            positionKey: z.positionKey,
            how: z.zuordnung.wie,
            reason: z.zuordnung.grund,
          },
        ]
      : [],
  );
}

/** The default decision of a Rückimport row: a proposed pair is not taken until confirmed (0064). */
export { defaultDecision as rueckimportVorgabe } from '@lv-studio/rueckimport';

/** The „bitte prüfen“ pairs of a returned LV (same OZ, text rewritten), as questions (0064). */
export function comparisonQuestions(a: AvaComparison): AssignmentQuestion[] {
  return a.zeilen.flatMap((z) => {
    if (z.zuordnung?.wie !== 'ozSchwach' || !z.positionKey || !z.oz.ava) return [];
    const short = z.felder.find((f) => f.feld === 'Kurztext');
    return [
      {
        id: z.id,
        source: AVA_ASSIGNMENT_SOURCE,
        fileOz: z.oz.ava,
        fileShortText: short?.ava?.anzeige ?? '',
        lvOz: z.oz.lv ?? z.oz.ava,
        lvShortText: short?.lv?.anzeige ?? z.kurztext,
        positionKey: z.positionKey,
        how: 'ozSchwach' as const,
        reason: z.zuordnung.grund,
      },
    ];
  });
}
