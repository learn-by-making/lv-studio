/**
 * „Eigene Einstellungen“ as shared parts (KA2.7): what holds for every project of the office — the
 * Vorlagenbibliothek, the own rule set, the Bauteilvorgaben and the Preisdatenbank. They left the
 * catalogue: no block holds them; the blocks read them from the store. The page names each and opens
 * its page through the one navigation; the own rule set is small and stands here itself.
 * „Übernehmen“ chooses from the Vorlagenbibliothek in its settings (`template-choice.tsx`).
 */
import { betaCutOn } from '@lv-studio/workflow';
import { useDesign } from '../controls/design.js';
import { navigate } from '../dock/frame.js';
import { OwnRuleSet } from '../pages/project-pages.js';
import { PAGES, type PageId } from '../pages.js';

/** The own settings that have a page of their own, in the order shown. */
const OWN_PAGES = [
  { page: 'bibliothek', title: 'library', lead: 'libraryLead' },
  { page: 'bauteile', title: 'components', lead: 'componentsLead' },
  { page: 'preisdatenbank', title: 'priceDatabase', lead: 'priceDatabaseLead' },
] as const satisfies readonly { page: PageId; title: string; lead: string }[];

/**
 * The own settings offered now: a page not in the Beta (`beta: false` in `PAGES`, the Preisdatenbank)
 * has no entry while the Beta's cut is on (KB6.7), so nothing is offered that only says „nicht dabei“.
 */
export function ownPagesOffered(): readonly (typeof OWN_PAGES)[number][] {
  return OWN_PAGES.filter((e) => !(betaCutOn() && PAGES.find((p) => p.id === e.page)?.beta === false));
}

/** The page „Eigene Einstellungen“: one entry per own setting, each opening its page; the own rule set in place. */
export function OwnSettings() {
  const { ui, texts, classes } = useDesign();
  const t = texts.ownSettings;
  return (
    <div data-eigene-einstellungen="">
      <ui.Section title={t.title} lead={t.lead}>
        {ownPagesOffered().map((e) => (
          <div key={e.page} data-eigene-einstellung={e.page}>
            <ui.Subheading>{t[e.title]}</ui.Subheading>
            <p className={classes.quiet}>{t[e.lead]}</p>
            <ui.Row kind="aktionen">
              <ui.Button label={`${t[e.title]} ${t.open}`} data={{ 'data-eigene-einstellung-oeffnen': e.page }} onClick={() => navigate({ kind: 'werkzeug', id: e.page })}>
                {t.open}
              </ui.Button>
            </ui.Row>
          </div>
        ))}
      </ui.Section>
      <OwnRuleSet />
    </div>
  );
}
