/**
 * Die Info-Ansicht („Über“) von LV-Studio, ein gemeinsamer Teil für alle Layouts, den Wandler und
 * das PDF-Werkzeug (Entscheidung 0065, 06.11.2026). Sie sind die „Appropriate Legal Notices“ der
 * AGPL-3.0: Name, Version, Copyright, Lizenz ohne Gewährleistung, wo der Quellcode liegt — und der
 * Hinweis „Beruht auf LV-Studio von learnbymaking (learnbymaking.com)“, den eine abgeleitete
 * Fassung nach § 7 Abs. 2 lit. b AGPL-3.0 erhalten muss (Zusätzliche Bedingungen in `NOTICE`).
 *
 * Anders als sonst in `gemeinsam` kommen die Wörter hier nicht aus der Gestaltung des Layouts:
 * ein rechtlicher Hinweis hat einen festen Wortlaut, den kein Layout umformulieren oder
 * kleinschreiben darf. Gezeichnet wird mit den Textklassen der Gestaltung. Die Datei lädt weder
 * Motor noch app-state, damit der eigenständige Wandler sie nutzen kann.
 */
import drittanbieterLizenzen from '../../../THIRD-PARTY-NOTICES.txt?raw';
import { useDesign } from './design-core.js';

/**
 * Die vollständigen Lizenztexte der Pakete, die in die App-Dateien eingehen (MIT, Apache-2.0 und
 * OFL verlangen, dass sie jeder Kopie beiliegen). Erzeugt von `scripts/lizenzen.mjs`, wörtlich
 * eingebettet, nichts wird geladen.
 */
export const THIRD_PARTY_NOTICES: string = drittanbieterLizenzen;

/** Die Version aller Dateien eines Releases (wie `APP_VERSION` in app-state; ein Test hält beide gleich). */
export const LV_STUDIO_VERSION = '0.1.0';

/**
 * Wo der Quellcode liegt (§ 13 AGPL-3.0): das öffentliche Repository, wie im README. Ohne
 * `https://`, denn die Einzeldatei-Builds lassen keine externe Adresse zu (build-single.mjs); es ist
 * Text, kein Link.
 */
export const SOURCE_CODE_PLACE = 'github.com/learn-by-making/lv-studio';

/** Der feste Wortlaut der Info-Ansicht. */
export const ABOUT = {
  titel: 'Über',
  version: 'Version',
  copyright: '© 2026 die Mitwirkenden von learnbymaking.com',
  beruhtAuf: 'Beruht auf LV-Studio von learnbymaking (learnbymaking.com)',
  lizenz: 'Lizenz: GNU Affero General Public License, Version 3 oder später (AGPL-3.0-or-later).',
  gewaehr:
    'LV-Studio ist freie Software: Sie darf nach den Bedingungen der AGPL weitergegeben und verändert werden. Sie wird ohne jede Gewährleistung bereitgestellt, soweit das Gesetz es zulässt — auch ohne die Gewähr der Marktreife oder der Eignung für einen bestimmten Zweck. Einzelheiten stehen in der Lizenz (Datei LICENSE).',
  quelle: (place: string) => `Quellcode: ${place} — dort auch LICENSE, NOTICE und die zusätzlichen Bedingungen nach § 7 AGPL.`,
  freizeit: 'LV-Studio ist ein privates Freizeitprojekt.',
  drittanbieter: 'Freie Software in LV-Studio: Lizenztexte',
} as const;

/**
 * Was zu GAEB geprüft ist. Kein rechtlicher Wortlaut wie `ABOUT`, sondern der
 * Stand der Prüfung: X81–X83 gegen das XSD 3.3 geprüft und in einer AVA eingelesen; der Rückweg
 * (X82 und X84 aus der AVA, GAEB 3.2, eigene IDs) ordnet alle 17 Positionen über die OZ zu, ohne
 * Änderung. Kein Name eines AVA-Programms. Derselbe Satz steht auf der Website; ändern heißt diese
 * eine Zeile ändern (und den Test in about.test.tsx, der sie liest).
 */
export const GAEB_STAND =
  'LV-Studio schreibt GAEB DA XML 3.3 (X81, X82, X83), geprüft gegen das XSD 3.3. Getestet mit einer AVA: Die Dateien werden dort ohne Fehler eingelesen; aus der AVA exportierte LVs mit Preisen (X82, X84) liest der AVA-Rückimport wieder ein und ordnet die Positionen über die OZ zu.';

/** Die Info-Ansicht. `name` ist der Name der Datei (LV-Studio, LV-Studio Wandler, LV-Studio PDF). */
export function AboutLvStudio({ name = 'LV-Studio' }: { name?: string }) {
  const { classes } = useDesign();
  return (
    <section data-ueber="" aria-label={`${ABOUT.titel} ${name}`}>
      <p className={classes.strong}>
        {name} · {ABOUT.version} {LV_STUDIO_VERSION}
      </p>
      <p>{ABOUT.copyright}</p>
      <p className={classes.strong} data-ueber-beruht="">
        {ABOUT.beruhtAuf}
      </p>
      {name === 'LV-Studio' ? <p data-ueber-gaeb="">{GAEB_STAND}</p> : null}
      <p>{ABOUT.lizenz}</p>
      <p className={`${classes.quiet} ${classes.small}`}>{ABOUT.gewaehr}</p>
      <p className={`${classes.quiet} ${classes.small}`}>{ABOUT.quelle(SOURCE_CODE_PLACE)}</p>
      <p className={`${classes.quiet} ${classes.small}`}>{ABOUT.freizeit}</p>
      <details data-ueber-lizenzen="">
        <summary className={classes.small}>{ABOUT.drittanbieter}</summary>
        <pre className={classes.small} style={{ whiteSpace: 'pre-wrap', maxHeight: '24em', overflow: 'auto' }}>
          {THIRD_PARTY_NOTICES}
        </pre>
      </details>
    </section>
  );
}
