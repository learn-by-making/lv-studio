/**
 * AVA-Datenaustausch (decision 0046): the store side of `packages/ava-austausch`.
 *
 * The exchange log lives in the stack (`Projektstapel.werkzeuge.ava`, format
 * `lvstudio-ava/1`), project-wide like the Postfach: profiles, records,
 * assignments, applications. Records are only ever appended. The bytes of the
 * files of this session (the Austausch-Paket, a returned X84) stay in the store
 * (`avaDateien`, never saved) — the log keeps names and checksums.
 *
 * Nothing is applied by reading. A returned file reaches the LV only through
 * `avaRueckmeldungAnwenden`, which goes the one existing way: the file into the
 * „AVA-Rückimport“ block, the planner's choice (Preise / Mengen / Texte) into
 * its config, the chain, then `rueckimportAnwenden` — conflicts are returned,
 * never applied.
 */
import type { FilingEntry } from '@lv-studio/ablage';
import { recordOutput, sha256, sha256Text } from '@lv-studio/archive';
import {
  type ChangesSinceDispatch,
  type ExchangeProcess,
  type AvaFilingEntry,
  type AvaPhase,
  type AvaProgramProfile,
  type AvaProtocolData,
  filingForReturn,
  filingForDispatch,
  changesSinceDispatch,
  noteApplication,
  exchangeBundle,
  type AvaReference,
  coverSentences,
  coverText,
  setReference,
  type Experience,
  DRAFT_HINT,
  EXPORTER_VERSIONS,
  setSettings,
  recordExperience,
  lastDispatch,
  lvVersion,
  lvContent,
  type BundleFile,
  type Checklist,
  bundleName,
  profilesFile,
  readProfiles,
  setProfile,
  protocolCsv,
  readProtocol,
  checklist,
  checklistText,
  type QualityBrief,
  type RoundTrip,
  readFeedback,
  roundTripTest,
  type WritablePhase,
  type SyncState,
  syncState,
  processesFor,
  createProcess,
} from '@lv-studio/ava-austausch';
import { appendLog, type GenerationResult } from '@lv-studio/core';
import { unconfirmedCount } from '@lv-studio/flaechen';
import { exportGaeb, gaebFileName, importGaeb } from '@lv-studio/gaeb';
import {
  quantityMissing,
  type Position,
  type Project,
  type Title,
  countSpecialKinds,
} from '@lv-studio/lv-model';
import { buildLvPdf } from '@lv-studio/pdf';
import { coverSheet, projectTitle } from '@lv-studio/projekt';
import { qualityCheck } from '@lv-studio/qualitaet';
import { type ReimportOptions, DEFAULT_OPTIONS } from '@lv-studio/rueckimport';
import { withLog, type ProjectStack } from '@lv-studio/stapel';
import { lvToTable, tableToPdf } from '@lv-studio/wandler';
import type { Runners } from '@lv-studio/workflow';
import { valuesOf } from '@lv-studio/workflow';
import type { LvResult } from '../lv-actions.js';
import { gaebQuantityGate, type MissingQuantity, missingQuantityReason } from '../gaeb-gate.js';
import type { ExampleHelp, Read, SetState } from '../m3/typen.js';
import type { ReimportResult } from '../module-actions.js';
import type { ModuleContext } from '../runners-module.js';
import { projectForRecord } from '../source-loaded.js';
import type { StoreState } from '../store.js';
import { APP_VERSION } from '../version.js';

/* ------------------------------------------------------------------ types */

/** A file as the store takes it. */
export interface AvaFileInput {
  name: string;
  inhalt: Uint8Array | string;
}

export interface AvaDispatchInput {
  /** Profile id (`orca-ava`, `california`, …, `andere`); `null`/missing = none named. */
  profilId?: string | null;
  phase?: WritablePhase;
  /** Overrides the profile's version; one of the two is needed. */
  gaebVersion?: (typeof EXPORTER_VERSIONS)[number];
  empfaenger?: string;
  anlass: string;
  /** PDF of the LV in the package (default true). */
  pdf?: boolean;
  /** Excel-LV in the package (default true). */
  excel?: boolean;
  /** Values for the Begleittext's placeholders (`absender`, `kontakt`, …); empty ones drop their line. */
  begleit?: Record<string, string>;
  /** The office's own Begleittext template, one line per entry. */
  begleitVorlage?: string[];
  /** The planner's short-text limit (qualitaet rule `kurztextMaxLaenge`), if set. */
  kurztextMax?: number | null;
  /** ISO timestamp; default now. */
  am?: string;
  /** Send the GAEB file although positions have no quantity: without `<Qty>`, never 0. */
  allowMissingQuantity?: boolean;
}

export type AvaDispatchResult =
  | {
      ok: true;
      vorgang: ExchangeProcess;
      /** The ZIP to download. */
      paket: { name: string; bytes: Uint8Array };
      dateien: BundleFile[];
      pruefliste: Checklist;
      rundreise: RoundTrip;
      /** For the Ablage (0016): one new Fassung `AVA-Versand-<n>` under `<Gewerk>/1_Ausschreibung/LV`. */
      ablage: FilingEntry[];
      begleitAusgelassen: string[];
      meldungen: string[];
    }
  | { ok: false; grund: string; pruefliste?: Checklist; missing?: MissingQuantity[] };

export type AvaReturnResult =
  | {
      ok: true;
      vorgang: ExchangeProcess;
      bezug: AvaReference | null;
      /** For `<Gewerk>/2_Vergabe/<Angebote|Auftrag|Ruecklaeufe>`. */
      ablage: FilingEntry[];
      meldungen: string[];
    }
  | { ok: false; grund: string };

export interface AvaExchangeState {
  /** Files of this session per record id — not saved (the log keeps names and checksums). */
  avaFiles: Record<string, AvaFileInput[]>;

  /* selectors */
  /** The project's exchange log, or null without a stack (a broken one too — see `avaFehler`). */
  avaProtocolNow: () => AvaProtocolData | null;
  /** Why the log cannot be read, or null. */
  avaError: () => string | null;
  avaProfile: () => AvaProgramProfile[];
  /** Records of the open Spur's Gewerk (`alle` = the whole project), oldest first. */
  avaProcesses: (all?: boolean) => ExchangeProcess[];
  /** The LV now against the last dispatch of the open Gewerk. */
  avaAenderungen: () => ChangesSinceDispatch | null;
  /** The sync status per position of the open LV. */
  avaSynchronstatus: () => SyncState | null;
  /** The Prüfliste as it would run now (report only; blocking as set). */
  avaChecklist: (phase?: WritablePhase, profilId?: string | null) => Checklist | null;
  /** Our exporter → our reader → compare. Not a validation. */
  avaRundreise: (
    phase?: '83' | '82',
    version?: (typeof EXPORTER_VERSIONS)[number],
  ) => RoundTrip | null;
  /** The log as CSV (open Gewerk, or all). */
  avaProtocolCsvText: (all?: boolean) => string;
  /** The Ablage entries of a recorded exchange whose files are in this session. */
  avaFiling: (processId: string) => FilingEntry[];

  /* actions */
  avaVersenden: (input: AvaDispatchInput) => Promise<AvaDispatchResult>;
  /** Record a file that went out before or outside this module; its Fassung is read from the file. */
  avaDispatchAddLater: (
    file: AvaFileInput,
    details: {
      profilId?: string | null;
      occasion: string;
      empfaenger?: string;
      at?: string;
      who?: string;
    },
  ) => Promise<AvaReturnResult>;
  /** Read a returned file (X82/X84/X86), compare, record — nothing is applied. */
  avaFeedbackRead: (
    file: AvaFileInput,
    details?: { profilId?: string | null; occasion?: string; at?: string; who?: string },
  ) => Promise<AvaReturnResult>;
  /** Apply a recorded returned file with the choice made for this file (default: prices only). */
  avaFeedbackApply: (
    importId: string,
    selection?: { options?: Partial<ReimportOptions>; rows?: readonly string[] },
  ) => Promise<ReimportResult & { process?: string }>;
  /** Assign an import to a dispatch (or to none) by hand, with a reason. Appended. */
  avaReferenceSet: (importId: string, exportId: string | null, reason: string) => LvResult;
  avaProfilSet: (profil: AvaProgramProfile) => LvResult;
  avaExperienceEnter: (
    profilId: string,
    experience: Omit<Experience, 'id' | 'wer' | 'am'> & { at?: string },
  ) => LvResult;
  avaSettingsSet: (e: Partial<AvaProtocolData['einstellungen']>) => LvResult;
  avaProfileFile: () => { name: string; text: string } | null;
  avaProfileRead: (text: string) => LvResult;
}

/** Compile-time check that the package's structural copy stays an `Ablageeintrag`. */
function asFiling(e: AvaFilingEntry): FilingEntry {
  return e;
}

function now(): string {
  return new Date().toISOString();
}

function textFrom(content: Uint8Array | string): string {
  return typeof content === 'string' ? content : new TextDecoder('utf-8').decode(content);
}

async function checksumFrom(content: Uint8Array | string): Promise<string> {
  return typeof content === 'string' ? sha256Text(content) : sha256(content);
}

function bytesFrom(content: Uint8Array | string): number {
  return typeof content === 'string' ? new TextEncoder().encode(content).length : content.byteLength;
}

/** The log in a stack; a broken one is refused, never repaired. */
export function avaProtocolFrom(stack: ProjectStack): AvaProtocolData | { fehler: string } {
  const raw = (stack.tools as Record<string, unknown>).ava;
  const r = readProtocol(raw);
  return r.ok ? r.wert : { fehler: r.grund };
}

/** `werkzeuge.ava` is not (yet) a declared key of `@lv-studio/stapel`; the stack keeps unknown tools as they are. */
export function withAva(s: ProjectStack, p: AvaProtocolData): ProjectStack {
  return { ...s, tools: { ...s.tools, ava: p } as ProjectStack['tools'] };
}

/** The Qualitätsprüfung's report, shortened to what the Prüfliste reads. */
function qualityShort(
  s: StoreState,
  positions: readonly Position[],
  titles: readonly Title[],
): QualityBrief {
  const trade = s.trackContext?.trade ?? null;
  const b = qualityCheck({
    positions,
    titles,
    checkRegeln: s.checkRules,
    produkte: { gleichwertig: s.equivalent },
    nebenleistungen: { listen: s.ownAncillaryServices, ...(trade ? { gewerk: trade } : {}) },
    normen: { liste: s.ownStandards },
  });
  return { zusammenfassung: b.zusammenfassung, befunde: b.befunde, nichtGeprueft: b.notRun.length };
}

/** The LV as the export sees it: live positions, the titles that hold them. */
function lvNow(project: Project): { positions: Position[]; titles: Title[]; name: string } {
  const positions = project.positions.filter((p) => !p.flags.isRemoved);
  return {
    positions,
    titles: project.titles.filter((t) => positions.some((p) => p.title === t.key)),
    name: projectTitle(project.info, project.name),
  };
}

/** The PDF of the LV; a missing quantity goes out as a table PDF with an empty cell (as the Wandler does, 0042). */
function lvPdf(
  project: Project,
  lv: ReturnType<typeof lvNow>,
  withPrices: boolean,
  date: Date,
): { name: string; bytes: Uint8Array; meldungen: string[] } | { fehler: string } {
  const withoutQuantity = lv.positions.filter(quantityMissing).map((p) => p.oz);
  const name = `${gaebFileName(lv.name, '83').replace(/_LV\.X83$/, '')}_LV${withPrices ? '_bepreist' : '_blanko'}.pdf`;
  if (withoutQuantity.length === 0) {
    const pdf = buildLvPdf(
      lv.titles.map((t) => ({ oz: t.key, name: t.name })),
      lv.positions,
      {
        projectName: lv.name,
        cover:
          Object.keys(project.info).length === 0
            ? undefined
            : { ...coverSheet(project.info), beschreibung: project.info.beschreibung },
        withPrices: withPrices,
        vat: 19,
        date: date,
        producer: `LV-Studio ${APP_VERSION}`,
      },
    );
    return {
      name,
      bytes: pdf.bytes,
      meldungen: withPrices ? ['PDF bepreist: 19 % Umsatzsteuer angenommen.'] : [],
    };
  }
  const t = lvToTable(lv.name, lv.titles, lv.positions);
  if (!t.ok) return { fehler: t.fehler };
  const r = tableToPdf(t.ergebnis, { datum: date });
  if (!r.ok) return { fehler: r.fehler };
  return {
    name,
    bytes: r.ergebnis.bytes,
    meldungen: [
      `${withoutQuantity.length} Position(en) ohne Menge (${withoutQuantity.join(', ')}): der LV-Druck würde 0,00 drucken, darum als Tabellen-PDF mit leerer Zelle.`,
    ],
  };
}

const FILE_DESCRIPTION = {
  gaeb: (phase: WritablePhase, version: string) =>
    `GAEB DA XML ${version}, ${phase} (gegen XSD ${version} geprüft, in einem AVA-Programm ohne Fehler eingelesen)`,
  pdf: 'Leistungsverzeichnis als PDF',
  excel: 'Leistungsverzeichnis als Excel-Tabelle',
  pruefliste: 'Prüfliste vor dem Export',
  begleit: 'Begleitschreiben',
};

/* ---------------------------------------------------------------- actions */

export function avaExchangeActions(set: SetState, get: Read): AvaExchangeState {
  const access = () => get().stackAccess;

  function protocolOrError(): AvaProtocolData | { fehler: string } {
    const stack = access()?.read();
    if (!stack) {
      return {
        fehler: 'Kein Projekt (Stapel) geöffnet — das Austauschprotokoll gehört zum Projekt.',
      };
    }
    return avaProtocolFrom(stack);
  }

  function write(p: AvaProtocolData, log: string | null): string | null {
    const z = access();
    if (!z) return 'Kein Projekt (Stapel) geöffnet.';
    return z.change((s, w) => {
      const out = withAva(s, p);
      return log ? withLog(out, w, log, z.activeTrack() ?? undefined) : out;
    });
  }

  function trade(): string | null {
    return get().trackContext?.trade ?? null;
  }

  function lotNr(): string | undefined {
    const g = trade();
    const stack = access()?.read();
    return g ? stack?.trades.find((x) => x.name === g)?.lot : undefined;
  }

  function projectLog(text: string, kind: 'export' | 'import', at: string): void {
    const project = get().project;
    if (!project) return;
    set({
      project: { ...project, log: appendLog(project.log, kind, text, at) },
      dirty: true,
      saved: false,
    });
  }

  function onLvResult(
    r: { ok: true; wert: AvaProtocolData } | { ok: false; grund: string },
    text: string,
    log: string | null,
  ): LvResult {
    if (!r.ok) return { ok: false, grund: r.grund };
    const reason = write(r.wert, log);
    return reason ? { ok: false, grund: reason } : { ok: true, keys: [], text };
  }

  function filingFrom(v: ExchangeProcess, p: AvaProtocolData): FilingEntry[] {
    const files = get().avaFiles[v.id];
    if (!files || files.length === 0) return [];
    const csv = protocolCsv(p, v.gewerk);
    if (v.richtung === 'ein') {
      return filingForReturn(v, (files[0] as AvaFileInput).inhalt, csv, lotNr()).map(
        asFiling,
      );
    }
    const nr = processesFor(p, v.gewerk).filter(
      (x) => x.richtung === 'aus' && x.nr <= v.nr,
    ).length;
    return filingForDispatch(
      v,
      nr,
      files.map((d) => ({ ...d, beschreibung: '' })),
      csv,
      lotNr(),
    ).map(asFiling);
  }

  function checklistFor(
    phase: WritablePhase,
    profil: AvaProgramProfile | null,
    protocol: AvaProtocolData | null,
    rundreise: RoundTrip | null,
    shortTextMax: number | null,
  ): Checklist | null {
    const s = get();
    if (!s.project) return null;
    const lv = lvNow(s.project);
    return checklist({
      positionen: lv.positions,
      phase,
      profil,
      ozMaske: s.lvOptions.mask,
      qualitaet: qualityShort(s, lv.positions, lv.titles),
      kurztextMax: shortTextMax,
      unbestaetigteRegeln: unconfirmedCount(s.settings.rules),
      aenderungen: protocol
        ? changesSinceDispatch(lv.positions, lastDispatch(protocol, trade()))
        : null,
      rundreise,
      synchron: protocol ? syncState(lv.positions, protocol, trade()) : null,
      blockieren: protocol?.einstellungen.prueflisteBlockiert ?? false,
    });
  }

  async function returnCreate(
    file: AvaFileInput,
    created: Parameters<typeof createProcess>[1],
    logText: (v: ExchangeProcess) => string,
    messages: string[],
  ): Promise<AvaReturnResult> {
    const start = protocolOrError();
    if ('fehler' in start) return { ok: false, grund: start.fehler };
    const r = createProcess(start, created);
    if (!r.ok) return { ok: false, grund: r.grund };
    const { protokoll: protocol, vorgang: process } = r.wert;
    const reason = write(protocol, logText(process));
    if (reason) return { ok: false, grund: reason };
    set({ avaFiles: { ...get().avaFiles, [process.id]: [file] } });
    projectLog(logText(process), created.richtung === 'ein' ? 'import' : 'export', created.am);
    return {
      ok: true,
      vorgang: process,
      bezug: process.bezug ?? null,
      ablage: filingFrom(process, protocol),
      meldungen: [
        ...messages,
        ...(process.bezug && process.bezug.sicherheit !== 'eindeutig' ? [process.bezug.grund] : []),
      ],
    };
  }

  return {
    avaFiles: {},

    avaProtocolNow: () => {
      const p = protocolOrError();
      return 'fehler' in p ? null : p;
    },

    avaError: () => {
      const p = protocolOrError();
      return 'fehler' in p ? p.fehler : null;
    },

    avaProfile: () => get().avaProtocolNow()?.profile ?? [],

    avaProcesses: (all = false) => {
      const p = get().avaProtocolNow();
      return p ? processesFor(p, all ? null : trade()) : [];
    },

    avaAenderungen: () => {
      const p = get().avaProtocolNow();
      const project = get().project;
      if (!p || !project) return null;
      return changesSinceDispatch(project.positions, lastDispatch(p, trade()));
    },

    avaSynchronstatus: () => {
      const p = get().avaProtocolNow();
      const project = get().project;
      if (!p || !project) return null;
      return syncState(project.positions, p, trade());
    },

    avaChecklist: (phase = 'X83', profilId = null) => {
      const p = get().avaProtocolNow();
      const profil = p?.profile.find((x) => x.id === profilId) ?? null;
      return checklistFor(
        phase,
        profil,
        p,
        get().avaRundreise(phase === 'X82' ? '82' : '83'),
        null,
      );
    },

    avaRundreise: (phase = '83', version) => {
      const project = get().project;
      if (!project) return null;
      const lv = lvNow(project);
      return roundTripTest(lv, {
        phase,
        version: version ?? '3.3',
        losName: trade() ?? lv.name,
      });
    },

    avaProtocolCsvText: (all = false) => {
      const p = get().avaProtocolNow();
      return p ? protocolCsv(p, all ? null : trade()) : '';
    },

    avaFiling: (processId) => {
      const p = get().avaProtocolNow();
      const v = p?.vorgaenge.find((x) => x.id === processId);
      return p && v ? filingFrom(v, p) : [];
    },

    avaVersenden: async (e) => {
      const s = get();
      const project = s.project;
      if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      const start = protocolOrError();
      if ('fehler' in start) return { ok: false, grund: start.fehler };
      const lv = lvNow(project);
      if (lv.positions.length === 0) return { ok: false, grund: 'Das LV hat keine Positionen.' };
      const phase = e.phase ?? 'X83';
      const profil = e.profilId ? (start.profile.find((x) => x.id === e.profilId) ?? null) : null;
      if (e.profilId && !profil) return { ok: false, grund: `Kein AVA-Profil „${e.profilId}“.` };
      const version = e.gaebVersion ?? profil?.gaebVersion ?? null;
      if (!version) {
        return {
          ok: false,
          grund: `Bitte die GAEB-Version wählen (${EXPORTER_VERSIONS.join(' oder ')}) — im Profil oder beim Versand.`,
        };
      }
      if (!e.anlass.trim()) return { ok: false, grund: 'Bitte den Anlass des Versands angeben.' };
      const at = e.am ?? now();
      const date = new Date(at);
      const g = trade();
      const gaebPhase = phase === 'X82' ? '82' : '83';
      const lotName = g ?? lv.name;

      const rundreise = roundTripTest(lv, { phase: gaebPhase, version, losName: lotName });
      const list = checklistFor(phase, profil, start, rundreise, e.kurztextMax ?? null);
      if (!list) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      if (list.blockiert) {
        return {
          ok: false,
          grund: `Versand angehalten (Prüfliste, so eingestellt): ${list.gruende.join(' · ')}`,
          pruefliste: list,
        };
      }

      const missing = gaebQuantityGate(lv.positions, gaebPhase === '82' ? 'x82' : 'x83', e.allowMissingQuantity);
      if (missing) {
        return { ok: false, grund: missingQuantityReason(missing, 'ausdrücklich ohne Mengen versenden'), pruefliste: list, missing };
      }

      const messages: string[] = [];
      const gaeb = exportGaeb(lv.positions, lv.titles, {
        projectName: lv.name,
        phase: gaebPhase,
        version,
        lotLabel: lotName,
        programSystem: `LV-Studio ${APP_VERSION}`,
        mask: s.lvOptions.mask,
      });
      messages.push(...gaeb.warnings);
      const gaebName = gaebFileName(lv.name, gaebPhase);
      const files: BundleFile[] = [
        { name: gaebName, inhalt: gaeb.xml, beschreibung: FILE_DESCRIPTION.gaeb(phase, version) },
      ];
      if (e.pdf !== false) {
        const pdf = lvPdf(project, lv, phase === 'X82', date);
        if ('fehler' in pdf) messages.push(`PDF nicht geschrieben: ${pdf.fehler}`);
        else {
          files.push({ name: pdf.name, inhalt: pdf.bytes, beschreibung: FILE_DESCRIPTION.pdf });
          messages.push(...pdf.meldungen);
        }
      }
      if (e.excel !== false) {
        const x = get().exportExcelLv({ prices: phase === 'X82' });
        if (!x) messages.push('Excel-LV nicht geschrieben: keine Positionen.');
        else {
          files.push({ name: x.name, inhalt: x.bytes, beschreibung: FILE_DESCRIPTION.excel });
          messages.push(...x.hints);
        }
      }
      const head = `${lv.name}${g ? ` · ${g}` : ''} · ${phase} · ${at.slice(0, 10)}`;
      files.push({
        name: 'Pruefliste.txt',
        inhalt: checklistText(list, head),
        beschreibung: FILE_DESCRIPTION.pruefliste,
      });
      const checksum = await sha256Text(gaeb.xml);
      const accompanying = coverText(
        {
          bauvorhaben: project.info.bauvorhaben ?? lv.name,
          lv: lv.name,
          gewerk: g ?? '',
          los: lotNr() ?? '',
          empfaenger: e.empfaenger ?? '',
          anlass: e.anlass,
          datum: date.toLocaleDateString('de-DE', { timeZone: 'UTC' }),
          phase,
          version,
          gaebDatei: gaebName,
          pruefsumme: checksum,
          positionen: String(gaeb.positionCount),
          ...coverSentences(countSpecialKinds(lv.positions)),
          ...(e.begleit ?? {}),
        },
        [...files, { name: 'Begleitschreiben.txt', beschreibung: FILE_DESCRIPTION.begleit }],
        e.begleitVorlage,
      );
      files.push({
        name: 'Begleitschreiben.txt',
        inhalt: accompanying.text,
        beschreibung: FILE_DESCRIPTION.begleit,
      });

      const output = await recordOutput(projectForRecord(s, project) ?? project, unconfirmedCount(s.settings.rules), {
        id: `o-ava-${start.vorgaenge.length + 1}-${at}`,
        fileName: gaebName,
        kind: `x${gaebPhase}`,
        purpose: 'versendet',
        content: gaeb.xml,
        createdAt: at,
        folder: null,
        ...(e.empfaenger ? { recipient: e.empfaenger } : {}),
        ...(profil ? { tool: profil.name } : {}),
      });
      const r = createProcess(start, {
        richtung: 'aus',
        programm: profil?.id ?? null,
        datei: gaebName,
        phase,
        gaebVersion: version,
        lvFassung: await lvVersion(lv.positions),
        // The full content as sent: the base of the three-way comparison (0048).
        inhalt: lvContent(lv.positions, lv.titles),
        pruefsumme: checksum,
        bytes: bytesFrom(gaeb.xml),
        am: at,
        wer: 'planer',
        ...(e.empfaenger ? { empfaenger: e.empfaenger } : {}),
        anlass: e.anlass,
        gewerk: g,
        spur: s.trackContext?.track ?? null,
        lvName: lv.name,
        ausgabeId: output.id,
        paket: files.map((d) => d.name),
      });
      if (!r.ok) return { ok: false, grund: r.grund, pruefliste: list };
      const { protokoll: protocol, vorgang: process } = r.wert;
      const nr = processesFor(protocol, g).filter((x) => x.richtung === 'aus').length;
      const bundle = exchangeBundle(bundleName(at, `${lv.name}${g ? ` ${g}` : ''}`, nr), files);
      const logText = `AVA-Versand ${process.id}: ${gaebName} (${phase}, GAEB ${version}${profil ? `, ${profil.name}` : ''}) · ${gaeb.positionCount} Positionen · Paket ${bundle.name} · Prüfliste: ${list.zusammenfassung}`;
      const reason = write(protocol, logText);
      if (reason) return { ok: false, grund: reason, pruefliste: list };
      const after = get().project;
      if (after) {
        set({
          project: {
            ...after,
            outputs: [output, ...after.outputs],
            log: appendLog(after.log, 'export', logText, at),
          },
          dirty: true,
          saved: false,
        });
      }
      set({
        avaFiles: {
          ...get().avaFiles,
          [process.id]: files.map(({ name, inhalt: content }) => ({ name, inhalt: content })),
        },
      });
      return {
        ok: true,
        vorgang: process,
        paket: { name: bundle.name, bytes: bundle.bytes },
        dateien: files,
        pruefliste: list,
        rundreise,
        ablage: filingForDispatch(process, nr, files, protocolCsv(protocol, g), lotNr()).map(
          asFiling,
        ),
        begleitAusgelassen: accompanying.ausgelassen,
        meldungen: messages,
      };
    },

    avaDispatchAddLater: async (file, details) => {
      const xml = textFrom(file.inhalt);
      let read: ReturnType<typeof importGaeb>;
      try {
        read = importGaeb(xml, file.name);
      } catch (error) {
        return {
          ok: false,
          grund: `${file.name}: ${error instanceof Error ? error.message : 'nicht lesbar'} — nachgetragen werden X83 und X82.`,
        };
      }
      if (!details.occasion.trim()) return { ok: false, grund: 'Bitte den Anlass angeben.' };
      const at = details.at ?? now();
      const version = { ...(await lvVersion(read.positions)), quelle: 'datei' as const };
      const messages = [
        'LV-Fassung aus der Datei gelesen, nicht aus dem LV in LV-Studio.',
        DRAFT_HINT,
        ...read.warnings,
      ];
      return returnCreate(
        file,
        {
          richtung: 'aus',
          programm: details.profilId ?? null,
          datei: file.name,
          phase: `X${read.phase}` as AvaPhase,
          gaebVersion: read.version,
          lvFassung: version,
          // The content as our reader read the file (no kind readable) — base for 0048.
          inhalt: {
            ...lvContent(read.positions, read.titles),
            quelle: 'datei',
            positionen: lvContent(read.positions, read.titles).positionen.map((x) => ({
              ...x,
              art: null,
            })),
          },
          pruefsumme: await checksumFrom(file.inhalt),
          bytes: bytesFrom(file.inhalt),
          am: at,
          wer: details.who ?? 'planer',
          ...(details.empfaenger ? { empfaenger: details.empfaenger } : {}),
          anlass: details.occasion,
          gewerk: trade(),
          spur: get().trackContext?.track ?? null,
          lvName: read.projectName,
          nachgetragen: true,
        },
        (v) =>
          `AVA-Versand ${v.id} nachgetragen: ${file.name} (${v.phase}) · ${version.positionen.length} Positionen · ${details.occasion}`,
        messages,
      );
    },

    avaFeedbackRead: async (file, details = {}) => {
      const project = get().project;
      if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      const xml = textFrom(file.inhalt);
      const r = readFeedback(xml, file.name, project.positions);
      if (!r.ok) return { ok: false, grund: `${file.name}: ${r.fehler}` };
      const at = details.at ?? now();
      // The version as the file states it in <Version> — the element our own reader reads.
      const version = /<Version>\s*([^<\s]+)\s*<\/Version>/.exec(xml)?.[1] ?? null;
      const deviation = r.rueckmeldung.werte.filter((w) => w.felder.length > 0).length;
      return returnCreate(
        file,
        {
          richtung: 'ein',
          programm: details.profilId ?? null,
          datei: file.name,
          phase: r.phase,
          gaebVersion: version,
          lvFassung: await lvVersion(project.positions),
          pruefsumme: await checksumFrom(file.inhalt),
          bytes: bytesFrom(file.inhalt),
          am: at,
          wer: details.who ?? 'planer',
          anlass: details.occasion ?? `Rücklauf ${r.phase}`,
          gewerk: trade(),
          spur: get().trackContext?.track ?? null,
          lvName: r.datei.name,
          rueckmeldung: r.rueckmeldung,
          dateiOz: r.oz,
        },
        (v) =>
          `AVA-Rücklauf ${v.id}: ${file.name} (${v.phase}) gelesen · ${deviation} Position(en) mit Abweichung, ${r.rueckmeldung.nurInDatei.length} nur in der Datei · Bezug: ${v.bezug?.exportId ?? 'keiner'} (${v.bezug?.sicherheit ?? '—'}) · nichts übernommen`,
        r.rueckmeldung.bericht.filter((m) => m.art !== 'info').map((m) => m.text),
      );
    },

    avaFeedbackApply: async (importId, selection = {}) => {
      const empty = (text: string) => ({
        ok: false,
        text,
        angewendet: 0,
        konflikte: [],
        nichtAngewendet: [],
        bieterkommentare: [],
      });
      const start = protocolOrError();
      if ('fehler' in start) return empty(start.fehler);
      const v = start.vorgaenge.find((x) => x.id === importId);
      if (v?.richtung !== 'ein') return empty(`${importId} ist kein Rücklauf.`);
      const file = get().avaFiles[importId]?.[0];
      if (!file) {
        return empty(
          `„${v.datei}“ ist in dieser Sitzung nicht gelesen — die Datei erneut lesen (das Protokoll speichert keine Dateien).`,
        );
      }
      const options: ReimportOptions = { ...DEFAULT_OPTIONS, ...(selection.options ?? {}) };
      // The one existing path: the block holds the file, the chain compares, rueckimportAnwenden applies.
      const inst = await get().blockFileLoad('ava-rueckimport', {
        name: file.name,
        inhalt: file.inhalt,
      });
      get().setBlockConfig(inst, { optionen: options });
      await get().generateLv();
      const r = await get().reimportApply(
        inst,
        selection.rows ? { rows: selection.rows } : undefined,
      );
      const after = protocolOrError();
      if ('fehler' in after) return { ...r, process: importId };
      const at = now();
      const noted = noteApplication(after, {
        importId,
        am: at,
        wer: 'planer',
        optionen: options,
        angewendet: r.angewendet,
        konflikte: r.konflikte.length,
        text: r.text,
      });
      if (noted.ok) {
        const choice = [
          options.preise && 'Preise',
          options.mengen && 'Mengen',
          options.texte && 'Texte',
        ]
          .filter(Boolean)
          .join(', ');
        write(
          noted.wert,
          `AVA-Rücklauf ${importId} angewendet (${choice || 'nichts gewählt'}): ${r.text}`,
        );
      }
      return { ...r, process: importId };
    },

    avaReferenceSet: (importId, exportId, reason) => {
      const p = protocolOrError();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      return onLvResult(
        setReference(p, importId, exportId, reason, { jetzt: now(), wer: 'planer' }),
        `${importId} → ${exportId ?? 'kein Versand'}`,
        `AVA-Rücklauf ${importId} von Hand zugeordnet: ${exportId ?? 'kein Versand'} (${reason})`,
      );
    },

    avaProfilSet: (profil) => {
      const p = protocolOrError();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      return onLvResult(
        setProfile(p, profil),
        `Profil ${profil.name} gespeichert`,
        `AVA-Profil ${profil.name} geändert`,
      );
    },

    avaExperienceEnter: (profilId, experience) => {
      const p = protocolOrError();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      return onLvResult(
        recordExperience(p, profilId, experience, { jetzt: now(), wer: 'planer' }),
        'Erfahrung eingetragen',
        `AVA-Profil ${profilId}: Erfahrung eingetragen`,
      );
    },

    avaSettingsSet: (e) => {
      const p = protocolOrError();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      return onLvResult(
        { ok: true, wert: setSettings(p, e) },
        'Einstellung gespeichert',
        e.prueflisteBlockiert === undefined
          ? null
          : `AVA-Prüfliste: Versand ${e.prueflisteBlockiert ? 'wird bei „auffällig“ angehalten' : 'wird nur berichtet'}`,
      );
    },

    avaProfileFile: () => {
      const p = get().avaProtocolNow();
      return p ? profilesFile(p) : null;
    },

    avaProfileRead: (text) => {
      const p = protocolOrError();
      if ('fehler' in p) return { ok: false, grund: p.fehler };
      const r = readProfiles(p, text);
      if (!r.ok) return { ok: false, grund: r.grund };
      const reason = write(r.wert.protokoll, 'AVA-Profile eingelesen');
      return reason
        ? { ok: false, grund: reason }
        : { ok: true, keys: [], text: 'AVA-Profile eingelesen', meldungen: r.wert.meldungen };
    },
  };
}

/* ---------------------------------------------------------------- runner */

export interface AvaExchangePayload {
  kind: 'ava-austausch';
  synchron: SyncState | null;
  aenderungen: ChangesSinceDispatch | null;
  pruefliste: Checklist;
  /** Why the log could not be read (no stack), or null. */
  ohneProtokoll: string | null;
  findings: never[];
}

/**
 * The block „AVA-Datenaustausch“ (Export phase): reports where the LV on its
 * wire stands against the exchange log, and the Prüfliste. It writes nothing —
 * dispatch and re-import are the store actions above.
 */
export function avaExchangeRunners(context: ModuleContext): Runners {
  return {
    'ava-austausch': ({ inputs, instance }) => {
      const lv = valuesOf<GenerationResult>(inputs, 'lv');
      const positions = lv.length > 0 ? lv.flatMap((x) => x.positions) : [...context.existing];
      if (positions.length === 0) throw new Error('Kein LV angekommen.');
      const stack = context.stack?.() ?? context.state?.().stackAccess?.read() ?? null;
      const read = stack
        ? avaProtocolFrom(stack)
        : { fehler: 'Kein Projekt (Stapel) geöffnet.' };
      const p = 'fehler' in read ? null : read;
      const trade = context.trade ?? null;
      const phase: WritablePhase = instance.config.phase === 'X82' ? 'X82' : 'X83';
      const profilId = typeof instance.config.profil === 'string' ? instance.config.profil : null;
      const list = checklist({
        positionen: positions,
        phase,
        profil: p?.profile.find((x) => x.id === profilId) ?? null,
        ozMaske: context.state?.().lvOptions.mask ?? null,
        aenderungen: p ? changesSinceDispatch(positions, lastDispatch(p, trade)) : null,
        synchron: p ? syncState(positions, p, trade) : null,
        blockieren: false,
      });
      const payload: AvaExchangePayload = {
        kind: 'ava-austausch',
        synchron: p ? syncState(positions, p, trade) : null,
        aenderungen: p ? changesSinceDispatch(positions, lastDispatch(p, trade)) : null,
        pruefliste: list,
        ohneProtokoll: 'fehler' in read ? read.fehler : null,
        findings: [],
      };
      // An Ausgabe since 0058 Nr. 3: no wire leaves it. The report is read from the run the way a
      // viewer's is; `findings` is only the key it is filed under.
      return { findings: [payload] };
    },
  };
}

/* ------------------------------------------------------------------ demo */

/**
 * Feuerwache Nordtor: the issued X83 recorded as sent (after the fact — it
 * went out before the module existed), the X84 and the X86 read back. The
 * Export Spur already holds the X84 prices (taken in the Nordtor loader with
 * „Rückimport …“), so the status reads „übernommen“, and the renegotiated
 * X86 price of 03.0020 a „Konflikt“. Nothing new is applied here.
 */
export async function exampleNordtorAva(h: ExampleHelp): Promise<void> {
  const { useStore } = await import('../store.js');
  const st = () => useStore.getState();
  const x83 = h.file(/^01_LV_Trockenbau.*\.x83$/i, '01_LV_Trockenbau X83 (AVA-Austausch)');
  const x84 = h.file(/^02_Angebot.*\.x84$/i, '02_Angebot X84 (AVA-Austausch)');
  const x86 = h.file(/^03_Auftrag.*\.x86$/i, '03_Auftrag X86 (AVA-Austausch)');
  if (!x83 || !x84 || !x86) return;
  const track = h.open('export', 'Trockenbau');
  if (!track) {
    h.notLoaded('Trockenbau', 'AVA-Austausch: kein Export-Workflow für Trockenbau.');
    return;
  }
  const file = (q: { name: string; bytes: Uint8Array }) => ({ name: q.name, inhalt: q.bytes });
  // Dates as the files state them (<Date>); the module itself never reads them.
  const from = await st().avaDispatchAddLater(file(x83), {
    occasion: 'Angebotsaufforderung an die Bieter',
    empfaenger: 'Bieter (fiktiv)',
    at: '2026-10-12T09:00:00.000Z',
  });
  const ein84 = await st().avaFeedbackRead(file(x84), {
    occasion: 'Angebot Trockenbau Hanseklar (fiktiv)',
    at: '2026-11-03T09:00:00.000Z',
  });
  const ein86 = await st().avaFeedbackRead(file(x86), {
    occasion: 'Auftrag',
    at: '2026-11-24T09:00:00.000Z',
  });
  const error = [from, ein84, ein86].filter((r) => !r.ok).map((r) => (r.ok ? '' : r.grund));
  if (error.length > 0) {
    h.hint(`AVA-Austausch Trockenbau: ${error.join(' · ')}`);
    return;
  }
  const s = st().avaSynchronstatus();
  h.hint(
    `AVA-Austausch Trockenbau: ${st().avaProcesses().length} Vorgänge (X83 an die Bieter, X84 und X86 zurück) — Synchronstatus: ${s?.zusammenfassung ?? '—'}.`,
  );
  h.loaded('Trockenbau', `${x83.name}, ${x84.name}, ${x86.name} (AVA-Austausch)`);
  h.finish(track);
}

/**
 * Kulturspeicher Kranhafen: the Trockenbau LV (from the PDF takeoff) sent once
 * as X83, then one quantity measured again — „seit Versand geändert“.
 */
export async function exampleKranhafenAva(h: ExampleHelp): Promise<void> {
  const { useStore } = await import('../store.js');
  const st = () => useStore.getState();
  const track = h.open('mengen', 'Trockenbau');
  if (!track) {
    h.notLoaded('Trockenbau', 'AVA-Austausch: kein Mengen-Workflow für Trockenbau.');
    return;
  }
  const first = st().project?.positions.find((p) => !p.flags.isRemoved && !quantityMissing(p));
  if (!first) {
    h.hint('AVA-Austausch Trockenbau: kein LV mit Mengen — nichts versandt.');
    return;
  }
  const r = await st().avaVersenden({
    profilId: 'andere',
    phase: 'X83',
    gaebVersion: '3.3',
    anlass: 'Vorabzug an das AVA-Programm des Büros',
    am: '2026-10-15T09:00:00.000Z',
  });
  if (!r.ok) {
    h.hint(`AVA-Austausch Trockenbau: nicht versandt (${r.grund}).`);
    return;
  }
  // After the dispatch the planner measures one wall again: the AVA does not know it yet.
  const quantity = Math.round((first.source.quantity + 2.5) * 100) / 100;
  st().requestUnlock({ positionKey: first.key, field: 'quantity' });
  st().applyManualValue(quantity, 'Nachgemessen im Plan (Beispiel)');
  const a = st().avaAenderungen();
  h.hint(
    `AVA-Austausch Trockenbau: ${r.vorgang.datei} versandt (${r.dateien.length} Dateien im Paket, Prüfliste: ${r.pruefliste.zusammenfassung}); danach ${first.oz} nachgemessen — ${a?.zusammenfassung ?? '—'}`,
  );
  h.finish(track);
}
