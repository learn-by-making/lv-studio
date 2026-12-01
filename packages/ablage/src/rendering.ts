import {
  FOLDER,
  isTradeKind,
  PROJECT_WIDE_TRADE_FOLDER,
  type ProjectFilingKind,
  TRADE_PHASE_FOLDERS,
} from './layout.js';
import { currentFiles, type Manifest, type ManifestFile } from './manifest.js';
import { MAX_RELATIVE_PATH } from './names.js';

/**
 * The files a person reads without LV-Studio: LIESMICH.txt, the register of
 * inputs, the log as JSON lines and a static index.html. No scripts, no
 * external addresses, so the folder can be opened from any server share.
 */

/** Same shape as `LogEntry` in @lv-studio/stapel. */
export interface ProtocolEntry {
  at: string;
  who: string;
  what: string;
  track?: string;
}

const CRLF = '\r\n';
/** Lets Excel and Windows Notepad recognise UTF-8. */
export const BOM = '﻿';

/** The top-level folders before the Gewerk folders, and after them (Gewerk first, 2026-11-19). */
const BEFORE_TRADES: ProjectFilingKind[] = ['projekt', 'grundlage'];
const AFTER_TRADES: ProjectFilingKind[] = [
  'termine',
  'offene-punkte',
  'bim-pruefung',
  'korrespondenz',
  'sicherung',
];

export function readmeText(project: string, written: string): string {
  const z: string[] = [
    `Projektablage: ${project}`,
    `Stand dieser Erklärung: ${written}`,
    '',
    'Diese Ablage wird von LV-Studio geführt, ist aber ohne LV-Studio lesbar.',
    'Jede Datei liegt in genau einem Ordner; die Nummern sortieren die Ordner in',
    'jedem Dateimanager gleich. Eine Übersicht aller Dateien mit Fassung, Stand und',
    'Datei-ID bietet 00_Projekt/index.html (im Browser öffnen).',
    '',
    'ORDNER',
    '',
  ];
  const folderLines = (kindValue: ProjectFilingKind) => {
    const o = FOLDER[kindValue];
    z.push(`${o.ordner}`);
    z.push(...wrap(o.erklaerung, 76).map((line) => `    ${line}`));
    z.push('');
  };
  BEFORE_TRADES.forEach(folderLines);
  z.push('<Los>_<Gewerk>');
  z.push(
    ...wrap(
      `Je Gewerk ein Ordner (Losnummer und Gewerk, ohne Losnummer „Los-offen“), darin die vier Phasen. Was keinem Gewerk gehört, liegt im Ordner ${PROJECT_WIDE_TRADE_FOLDER} mit denselben Phasen.`,
      76,
    ).map((line) => `    ${line}`),
  );
  z.push('');
  for (const phase of TRADE_PHASE_FOLDERS) {
    z.push(`    ${phase.ordner}`);
    z.push(...wrap(phase.erklaerung, 72).map((line) => `        ${line}`));
    z.push('');
  }
  AFTER_TRADES.forEach(folderLines);
  z.push(
    'DATEINAMEN',
    '',
    '    <JJJJ-MM-TT>_<Name>_<Fassung>.<Endung>',
    '    Das Datum ist der Stand des Inhalts (z. B. Planstand), sonst der Eingang.',
    '    Geladene Dateien folgen der Namensregel des Projekts, ohne eigene Regel',
    '    <JJJJ-MM-TT>_<Name>.<Endung>; die Endung bleibt die der Datei.',
    '    Umlaute werden umschrieben (ä = ae, ß = ss), Leerzeichen werden zu _.',
    `    Pfade bleiben unter ${MAX_RELATIVE_PATH} Zeichen ab diesem Projektordner.`,
    '',
    'FASSUNGEN UND ÜBERSCHREIBEN',
    '',
    '    Keine Datei wird überschrieben. Kommt eine Datei gleichen Namens mit',
    '    anderem Inhalt, wird sie als neue Fassung mit _F2, _F3 ... abgelegt.',
    '    Kommt dieselbe Datei noch einmal (gleiche Datei-ID), wird sie nicht',
    '    doppelt abgelegt. Ersetzt werden nur der aktuelle Projektstand',
    '    (00_Projekt/projekt.lvstudio, jede Speicherung liegt zusätzlich in',
    '    90_Sicherungen) und die Verzeichnisdateien in 00_Projekt sowie',
    '    01_Grundlagen/grundlagenregister.csv.',
    '',
    'DATEI-ID',
    '',
    '    Datei-ID: SHA-256 des Dateiinhalts. manifest.json nennt sie zu jeder',
    '    Datei (Feld „sha256“). Damit lässt sich zeigen, dass eine Datei',
    '    unverändert ist. Prüfen unter Windows:',
    '        certutil -hashfile <Datei> SHA256',
    '    oder in PowerShell:',
    '        Get-FileHash <Datei> -Algorithm SHA256',
    '    Weicht der Wert ab, wurde die Datei außerhalb von LV-Studio geändert.',
    '',
    'PROTOKOLL',
    '',
    '    00_Projekt/protokoll.jsonl enthält je Zeile einen Schritt (Zeitpunkt,',
    '    wer, was, Workflow). Es wird nur ergänzt, nie gekürzt.',
    '',
    'ENTFERNEN',
    '',
    '    LV-Studio entfernt nichts von sich aus. Alte Sicherungen werden nur',
    '    nach ausdrücklicher Bestätigung entfernt; der Eintrag im manifest.json',
    '    bleibt mit Datum und Grund stehen. Fremde Dateien in der Ablage werden',
    '    gemeldet, nie gelöscht.',
    '',
  );
  return BOM + z.join(CRLF);
}

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const wordText of text.split(/\s+/)) {
    if (current && `${current} ${wordText}`.length > width) {
      lines.push(current);
      current = wordText;
    } else {
      current = current ? `${current} ${wordText}` : wordText;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** A CSV cell for German Excel: `;`, quotes doubled, formula start defused. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-?\d+([.,]\d+)?$/.test(text))) {
    text = `'${text}`;
  }
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const use = (d: ManifestFile) =>
  d.verwendetVon.map((v) => (v.lvFassung ? `${v.spur} (${v.lvFassung})` : v.spur)).join(', ');

/** `01_Grundlagen/grundlagenregister.csv`: every input with Stand, Eingang, Datei-ID (column id `Datei_ID_SHA256`). */
export function foundationsRegisterCsv(manifest: Manifest): string {
  const header = [
    'Art',
    'Name',
    'Fassung',
    'Ablagefassung',
    'Stand',
    'Eingang',
    'Quelle',
    'Datei_ID_SHA256',
    'Bytes',
    'Pfad',
    'Verwendet_von',
  ];
  const lines = manifest.dateien
    .filter((d) => d.art === 'grundlage')
    .sort((a, b) => a.pfad.localeCompare(b.pfad))
    .map((d) =>
      [
        d.unterart,
        d.name,
        d.fassung,
        d.ablagefassung,
        d.stand,
        d.eingang,
        d.quelle,
        d.sha256,
        d.bytes,
        d.pfad,
        use(d),
      ]
        .map(csvCell)
        .join(';'),
    );
  return BOM + [header.join(';'), ...lines].join(CRLF) + CRLF;
}

/** JSON lines for the log entries from `ab` onwards (the log is append-only). */
export function protocolRows(log: readonly ProtocolEntry[], from = 0): string {
  return log
    .slice(from)
    .map(
      (e) =>
        `${JSON.stringify({ am: e.at, wer: e.who, was: e.what, ...(e.track ? { spur: e.track } : {}) })}\n`,
    )
    .join('');
}

export function html(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Relative link from 00_Projekt/index.html to a file in the project folder. */
function reference(path: string): string {
  return `../${path.split('/').map(encodeURIComponent).join('/')}`;
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/**
 * `00_Projekt/index.html`: every file by folder, with Fassung, Stand and
 * Datei-ID. Static on purpose — a page that needs a script or a font from
 * somewhere else does not open on a server share in ten years.
 */
export function indexHtml(manifest: Manifest): string {
  const pieces: string[] = [];
  const files = [...manifest.dateien].sort((a, b) => a.pfad.localeCompare(b.pfad));
  const topOf = (d: ManifestFile) => d.pfad.split('/')[0] ?? '';
  const section = (folder: string, explanation: string, here: ManifestFile[], empty: boolean) => {
    if (here.length === 0 && !empty) return;
    pieces.push(`<section><h2>${html(folder)}</h2><p>${html(explanation)}</p>`);
    if (here.length === 0) {
      pieces.push('<p class="leer">Noch keine Dateien.</p></section>');
      return;
    }
    pieces.push(
      '<table><thead><tr><th>Datei</th><th>Bezeichnung</th><th>Fassung</th><th>Stand</th><th>Eingang</th><th>Größe</th><th>Datei-ID (SHA-256 des Dateiinhalts)</th></tr></thead><tbody>',
    );
    for (const d of here) {
      const version = [d.fassung, d.ablagefassung > 1 ? `F${d.ablagefassung}` : null]
        .filter(Boolean)
        .join(' · ');
      const inside = d.pfad.slice(folder.length + 1);
      const file = d.entfernt
        ? `<s>${html(inside)}</s> <em>entfernt am ${html(d.entfernt.am)}: ${html(d.entfernt.grund)}</em>`
        : `<a href="${html(reference(d.pfad))}">${html(inside)}</a>`;
      pieces.push(
        `<tr><td>${file}</td><td>${html(d.name)}</td><td>${html(version || '–')}</td><td>${html(d.stand ?? 'ohne Angabe')}</td><td>${html(d.eingang)}</td><td>${size(d.bytes)}</td><td><code>${html(d.sha256)}</code></td></tr>`,
      );
    }
    pieces.push('</tbody></table></section>');
  };
  const inTop = (folder: string) => files.filter((d) => topOf(d) === folder);
  const fixed = new Set<string>(Object.values(FOLDER).map((o) => o.ordner));
  // A Gewerk folder: one the manifest gave a Gewerk, Projektweit, or one holding a phase folder.
  const tradeNames = new Map<string, string>(
    Object.entries(manifest.gewerkOrdner).map(([trade, folder]) => [folder, trade]),
  );
  const phases = new Set<string>(TRADE_PHASE_FOLDERS.map((p) => p.ordner));
  const isTradeFolder = (folder: string) =>
    !fixed.has(folder) &&
    (tradeNames.has(folder) ||
      folder === PROJECT_WIDE_TRADE_FOLDER ||
      files.some(
        (d) => topOf(d) === folder && isTradeKind(d.art) && phases.has(d.pfad.split('/')[1] ?? ''),
      ));
  const tops = [...new Set(files.map(topOf))].sort((a, b) => a.localeCompare(b));

  for (const kindValue of BEFORE_TRADES) {
    const o = FOLDER[kindValue];
    section(o.ordner, o.erklaerung, inTop(o.ordner), true);
  }
  const phaseWords = TRADE_PHASE_FOLDERS.map((p) => p.titel).join(', ');
  for (const folder of tops.filter(isTradeFolder)) {
    const trade = tradeNames.get(folder);
    section(
      folder,
      trade
        ? `Gewerk ${trade}: ${phaseWords}.`
        : folder === PROJECT_WIDE_TRADE_FOLDER
          ? `Was keinem Gewerk gehört: ${phaseWords}.`
          : `${phaseWords}.`,
      inTop(folder),
      false,
    );
  }
  for (const kindValue of AFTER_TRADES) {
    const o = FOLDER[kindValue];
    section(o.ordner, o.erklaerung, inTop(o.ordner), true);
  }
  // Folders of an older layout of the Ablage (04_LV, 07_Vergabe …): their files stay where they are.
  for (const folder of tops.filter((f) => !fixed.has(f) && !isTradeFolder(f))) {
    section(
      folder,
      'Ordner aus einer früheren Ordnung der Ablage. Die Dateien bleiben, wo sie liegen; das Verzeichnis führt sie weiter.',
      inTop(folder),
      false,
    );
  }
  const count = currentFiles(manifest).length;
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ablage ${html(manifest.projekt)}</title>
<style>
body{font-family:Helvetica,Arial,sans-serif;margin:16px;color:#1a1a1a;background:#fff;line-height:1.4}
h1{font-size:1.4em}h2{font-size:1.1em;margin-top:2em;border-bottom:1px solid #999}
table{border-collapse:collapse;width:100%;font-size:.9em}
th,td{text-align:left;padding:4px 6px;border-bottom:1px solid #ddd;vertical-align:top}
code{font-size:.85em;word-break:break-all}.leer{color:#555;font-style:italic}
</style>
</head>
<body>
<h1>Ablage ${html(manifest.projekt)}</h1>
<p>${count} Dateien, Verzeichnis geschrieben am ${html(manifest.geschrieben)}. Erklärung der Ordner: <a href="LIESMICH.txt">LIESMICH.txt</a>, vollständiges Verzeichnis: <a href="manifest.json">manifest.json</a>, Protokoll: <a href="protokoll.jsonl">protokoll.jsonl</a>.</p>
${pieces.join('\n')}
</body>
</html>
`;
}
