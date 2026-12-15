/**
 * Die Info-Ansicht („Über“) von LV-Studio, ein gemeinsamer Teil für alle Layouts, den Wandler und
 * das PDF-Werkzeug. Sie sind die „Appropriate Legal Notices“ der
 * AGPL-3.0: Name, Version, Copyright, Lizenz ohne Gewährleistung, wo der Quellcode liegt — und der
 * Hinweis „Beruht auf LV-Studio von learnbymaking (learnbymaking.com)“, den eine abgeleitete
 * Fassung nach § 7 Abs. 2 lit. b AGPL-3.0 erhalten muss (Zusätzliche Bedingungen in `NOTICE`).
 *
 * Anders als sonst in `gemeinsam` kommen die Wörter hier nicht aus der Gestaltung des Layouts:
 * ein rechtlicher Hinweis hat einen festen Wortlaut, den kein Layout umformulieren oder
 * kleinschreiben darf. Gezeichnet wird mit den Textklassen der Gestaltung. Die Datei lädt weder
 * Motor noch app-state, damit der eigenständige Wandler sie nutzen kann.
 */
import drittanbieterLizenzen from '../../../../THIRD-PARTY-NOTICES.txt?raw';
import { useDesign } from './design-core.js';

/**
 * Die vollständigen Lizenztexte der Pakete, die in die App-Dateien eingehen (MIT, Apache-2.0 und
 * OFL verlangen, dass sie jeder Kopie beiliegen). Erzeugt von `scripts/lizenzen.mjs`, wörtlich
 * eingebettet, nichts wird geladen.
 */
export const THIRD_PARTY_NOTICES: string = drittanbieterLizenzen;

/** Die Version aller Dateien eines Releases (wie `APP_VERSION` in app-state; ein Test hält beide gleich). */
export const LV_STUDIO_VERSION = '0.2.1';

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
  /** The warranty line names the program it stands in (`subjectOf`): LV-Studio, the Wandler, the PDF-Werkzeug. */
  gewaehr: (subject: string) =>
    `${subject} ist freie Software: Sie darf nach den Bedingungen der AGPL weitergegeben und verändert werden. Sie wird ohne jede Gewährleistung bereitgestellt, soweit das Gesetz es zulässt — auch ohne die Gewähr der Marktreife oder der Eignung für einen bestimmten Zweck. Einzelheiten stehen in der Lizenz (Datei LICENSE).`,
  quelle: (place: string) => `Quellcode: ${place} — dort auch LICENSE, NOTICE und die zusätzlichen Bedingungen nach § 7 AGPL.`,
  drittanbieter: (where: string) => `Freie Software ${where}: Lizenztexte`,
} as const;

/**
 * Der Übertext: was LV-Studio ist, der erste Satz der Info-Ansicht, über allem, was das Programm
 * beschreibt (die Maintainerin, 07.12.2026; Wortlaut 08.12.2026, KB8). Kein rechtlicher Wortlaut wie
 * `ABOUT`; nur in LV-Studio selbst, nicht im Wandler und im PDF-Werkzeug für sich.
 */
export const UEBERTEXT = 'LV-Studio ist ein Baukasten für die AVA.';

/**
 * The website, directly under the Übertext (KB8): everything else is there. Plain text without
 * `https://`, like `SOURCE_CODE_PLACE`: the single-file builds allow no external address
 * (build-single.mjs); it is text, not a link. Only in LV-Studio itself, like the Übertext.
 */
export const WEBSITE = 'lv-studio.de';

/**
 * The name of LV-Studio's second file `lv-studio-texterkennung.html` (15.12.2026), as the PDF-Werkzeug's second file
 * names itself „PDF-Werkzeug mit Texterkennung“: in the top bar, in „Über“ and in the page's title. LV-Studio names
 * itself so when its PDF-Werkzeug has the recognition (`studioProgramName()`).
 */
export const LV_STUDIO_TEXTERKENNUNG = 'LV-Studio mit Texterkennung';

/**
 * How the fixed sentences name the program they stand in (the maintainer, 14.12.2026: the Wandler and the
 * PDF-Werkzeug speak of themselves, not of LV-Studio): as the subject of a sentence and after „in“. The line
 * „Beruht auf LV-Studio …“ keeps its wording in all three (NOTICE, § 7). The PDF-Werkzeug's second file („PDF-Werkzeug mit Texterkennung“)
 * is spoken of the same way. An unknown name stands as it is (so does „LV-Studio mit Texterkennung“).
 */
export function subjectOf(name: string): string {
  return name === 'Wandler' ? 'Der Wandler' : name.startsWith('PDF-Werkzeug') ? `Das ${name}` : name;
}
export function whereOf(name: string): string {
  return name === 'Wandler' ? 'im Wandler' : name.startsWith('PDF-Werkzeug') ? `im ${name}` : `in ${name}`;
}

/**
 * Die Info-Ansicht. `name` ist der Name der Datei (LV-Studio, LV-Studio mit Texterkennung, Wandler, PDF-Werkzeug).
 * Kein Satz zur Entstehung („privates Freizeitprojekt“, bis 14.12.2026): er steht auf der Website und im README, nicht
 * im Programm, das jemand verändert weitergeben kann.
 */
export function AboutLvStudio({ name = 'LV-Studio' }: { name?: string }) {
  const { classes } = useDesign();
  const own = name === 'LV-Studio' || name === LV_STUDIO_TEXTERKENNUNG;
  return (
    <section data-ueber="" aria-label={`${ABOUT.titel} ${name}`}>
      <p className={classes.strong}>
        {name} · {ABOUT.version} {LV_STUDIO_VERSION}
      </p>
      {own ? <p data-ueber-text="">{UEBERTEXT}</p> : null}
      {own ? <p data-ueber-website="">{WEBSITE}</p> : null}
      <p>{ABOUT.copyright}</p>
      <p className={classes.strong} data-ueber-beruht="">
        {ABOUT.beruhtAuf}
      </p>
      <p>{ABOUT.lizenz}</p>
      <p className={`${classes.quiet} ${classes.small}`}>{ABOUT.gewaehr(subjectOf(name))}</p>
      <p className={`${classes.quiet} ${classes.small}`}>{ABOUT.quelle(SOURCE_CODE_PLACE)}</p>
      <details data-ueber-lizenzen="">
        <summary className={classes.small}>{ABOUT.drittanbieter(whereOf(name))}</summary>
        <pre className={classes.small} style={{ whiteSpace: 'pre-wrap', maxHeight: '24em', overflow: 'auto' }}>
          {THIRD_PARTY_NOTICES}
        </pre>
      </details>
    </section>
  );
}
