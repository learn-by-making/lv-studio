/**
 * „Übernehmen“ chooses its templates from the Vorlagenbibliothek of the Eigene Einstellungen (KA2.7,
 * what the retired block „Vorlagenbibliothek“ did): the library's entries ticked in the block's
 * settings, block config `eintraege`. A tick recalculates, as every setting does. Drawn for a block
 * whose surface says `templates`.
 */
import { useStore } from '@lv-studio/app-state';
import { workflowAtPath } from '@lv-studio/workflow';
import { useDesign } from '../controls/design.js';

const st = () => useStore.getState();

/**
 * The library's entries to tick for the block `id` on the Baukasten's level (config `eintraege`). An
 * id that is no longer in the library stays listed and named, so it can be unticked: the run reports
 * it, nothing is left out silently. `onPage` opens the Vorlagenbibliothek.
 */
export function TemplateChoice({ id, onPage }: { id: string; onPage?: (page: string) => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.ownSettings.choice;
  const entries = useStore((s) => s.library.eintraege);
  const raw = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id)?.config.eintraege);
  const chosen = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  const gone = chosen.filter((c) => !entries.some((e) => e.id === c));
  const choose = (entry: string) => {
    const next = chosen.includes(entry) ? chosen.filter((x) => x !== entry) : [...chosen, entry];
    st().setBlockConfig(id, { eintraege: next });
    void services.recalculate();
  };
  return (
    <div data-kp-vorlagen={chosen.length}>
      <p className={classes.strong}>{t.title}</p>
      <p className={`${classes.quiet} ${classes.small}`} title={t.chosenTip}>
        {t.chosen(chosen.length)}
      </p>
      {entries.length === 0 ? (
        <p className={classes.quiet} title={t.emptyTip}>
          {t.empty}
        </p>
      ) : null}
      {entries.map((e) => (
        <ui.Tick key={e.id} label={e.titel} on={chosen.includes(e.id)} onSwitch={() => choose(e.id)} />
      ))}
      {gone.map((g) => (
        <ui.Tick key={g} label={t.gone(g)} on onSwitch={() => choose(g)} />
      ))}
      {onPage ? (
        <ui.Button onClick={() => onPage('bibliothek')} data={{ 'data-kp-vorlagen-bibliothek': '' }}>
          {t.openLibrary}
        </ui.Button>
      ) : null}
    </div>
  );
}
