/**
 * „Eigene Einstellungen“ as shared parts (KA2.7): what holds for every project of the office — the
 * Vorlagenbibliothek, the own rule set, the Bauteilvorgaben, the Preisdatenbank and the wording of a
 * Bezugsposition (NE11.4, in place). They left the
 * catalogue: no block holds them; the blocks read them from the store. The page names each and opens
 * its page through the one navigation; the own rule set is small and stands here itself.
 * „Übernehmen“ chooses from the Vorlagenbibliothek in its settings (`template-choice.tsx`).
 */
import { betaCutOn } from '@lv-studio/workflow';
import { useDesign } from '../controls/design.js';
import { navigate } from '../dock/frame.js';
import { OwnRuleSet } from '../pages/project-pages.js';
import { PAGES, type PageId } from '../pages.js';
import { ReferenceWordingSetting } from './reference-wording.js';

/** The own settings that have a page of their own, in the order shown. */
const OWN_PAGES = [
  { page: 'bibliothek', title: 'library' },
  { page: 'bauteile', title: 'components' },
  { page: 'preisdatenbank', title: 'priceDatabase' },
] as const satisfies readonly { page: PageId; title: string }[];

/**
 * The own settings offered now: a page not in the Beta (`beta: false` in `PAGES`) has no entry while
 * the Beta's cut is on (KB6.7), so nothing is offered that only says „nicht dabei“. Since NB4.4 all
 * three are in the Beta, the Preisdatenbank too.
 */
export function ownPagesOffered(): readonly (typeof OWN_PAGES)[number][] {
  return OWN_PAGES.filter((e) => !(betaCutOn() && PAGES.find((p) => p.id === e.page)?.beta === false));
}

/** The page „Eigene Einstellungen“: one entry per own setting, each opening its page; the own rule set in place. */
export function OwnSettings() {
  const { ui, texts } = useDesign();
  const t = texts.ownSettings;
  return (
    <div data-eigene-einstellungen="">
      {/* No title of its own (NF8b): „Eigene Einstellungen“ stands in the window's head already. */}
      <div>
        {ownPagesOffered().map((e) => (
          <div key={e.page} data-eigene-einstellung={e.page}>
            <ui.Subheading>{t[e.title]}</ui.Subheading>
            <ui.Row kind="aktionen">
              <ui.Button label={`${t[e.title]} ${t.open}`} data={{ 'data-eigene-einstellung-oeffnen': e.page }} onClick={() => navigate({ kind: 'werkzeug', id: e.page })}>
                {t.open}
              </ui.Button>
            </ui.Row>
          </div>
        ))}
        <ReferenceWordingSetting />
      </div>
      <OwnRuleSet />
    </div>
  );
}
