import { readZip, readZipStored, writeZip } from '@lv-studio/datei';
import { uuidV5 } from './guid.js';
import { STATUS, type Status, type StatusBook } from './check.js';
import type { CheckResult, BimSeverity } from './types.js';
import { escapeXml, kind, children, parseXml } from './xml.js';

/**
 * BCF 2.1 out, and the statuses back in.
 *
 * Structure from the buildingSMART schemas (`markup.xsd`, `visinfo.xsd`,
 * `version.xsd`, release_2_1): `bcf.version` at the root, one folder per
 * topic named by its GUID, holding `markup.bcf` and `viewpoint.bcfv`. The
 * viewpoint carries no camera (optional in 2.1, and there is no viewer here
 * to take one from) — only the selection by `IfcGuid`, which is what lets the
 * receiving tool find the element. `Visibility` is required by the schema
 * and written with `DefaultVisibility="true"`.
 *
 * Status and priority values are project-defined in BCF (`extensions.xml`).
 * We write the common English topic statuses — Open, Closed, Resolved — and
 * our own status as a label, so a round trip loses nothing and a foreign
 * tool still shows something sensible.
 */

export interface BcfOptions {
  /** CreationAuthor — an e-mail or a name. */
  autor: string;
  /** ISO 8601 date-time. Passed in: no clock is read here. */
  datum: string;
  /** Status per finding key, if decided. */
  status?: StatusBook;
}

const TOPIC_STATUS: Record<Status, string> = {
  offen: 'Open',
  abgelehnt: 'Open',
  akzeptiert: 'Closed',
  erledigt: 'Resolved',
};

const PRIORITY: Record<BimSeverity, string> = {
  kritisch: 'Critical',
  mittel: 'Normal',
  gering: 'Minor',
};

const LABEL_PREFIX = 'LV-Studio-Status: ';

export function topicGuid(keyText: string): string {
  return uuidV5(keyText);
}

function markup(result: CheckResult, options: BcfOptions, guid: string): string {
  const status = options.status?.[result.schluessel];
  const state: Status = status?.status ?? 'offen';
  const comment = [
    result.text,
    ...result.belege.map((b) => `${b.label}: ${b.value}`),
    ...(status?.grund ? [`Begründung (${state}): ${status.grund}`] : []),
  ].join('\n');
  const vpGuid = uuidV5(`${result.schluessel}|viewpoint`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Markup>',
    `  <Topic Guid="${guid}" TopicType="Prüfergebnis" TopicStatus="${TOPIC_STATUS[state]}">`,
    `    <Title>${escapeXml(`${result.regelTitel}: ${result.text}`)}</Title>`,
    `    <Priority>${PRIORITY[result.schwere]}</Priority>`,
    `    <Labels>${escapeXml(`${LABEL_PREFIX}${state}`)}</Labels>`,
    `    <Labels>${escapeXml(`Schwere: ${result.schwere}`)}</Labels>`,
    `    <CreationDate>${escapeXml(options.datum)}</CreationDate>`,
    `    <CreationAuthor>${escapeXml(options.autor)}</CreationAuthor>`,
    `    <Description>${escapeXml(`Befund: ${result.befund} · Schlüssel: ${result.schluessel}`)}</Description>`,
    '  </Topic>',
    `  <Comment Guid="${uuidV5(`${result.schluessel}|kommentar`)}">`,
    `    <Date>${escapeXml(options.datum)}</Date>`,
    `    <Author>${escapeXml(options.autor)}</Author>`,
    `    <Comment>${escapeXml(comment)}</Comment>`,
    `    <Viewpoint Guid="${vpGuid}"/>`,
    '  </Comment>',
    `  <Viewpoints Guid="${vpGuid}">`,
    '    <Viewpoint>viewpoint.bcfv</Viewpoint>',
    '  </Viewpoints>',
    '</Markup>',
    '',
  ].join('\n');
}

function viewpoint(result: CheckResult): string {
  const guids = [
    result.element.globalId,
    ...(result.weitere ?? []).map((w) => w.globalId),
  ].filter((g, i, all) => g !== '' && g !== '—' && all.indexOf(g) === i);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<VisualizationInfo Guid="${uuidV5(`${result.schluessel}|viewpoint`)}">`,
    '  <Components>',
    '    <Selection>',
    ...guids.map((g) => `      <Component IfcGuid="${escapeXml(g)}"/>`),
    '    </Selection>',
    '    <Visibility DefaultVisibility="true"/>',
    '  </Components>',
    '</VisualizationInfo>',
    '',
  ].join('\n');
}

export interface BcfExport {
  datei: Uint8Array;
  themen: { guid: string; schluessel: string }[];
}

/** Selected findings as a `.bcfzip`. Same findings, same bytes. */
export function bcfExport(results: readonly CheckResult[], options: BcfOptions): BcfExport {
  const encoder = new TextEncoder();
  const entries = [
    {
      name: 'bcf.version',
      daten: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Version VersionId="2.1">\n  <DetailedVersion>2.1</DetailedVersion>\n</Version>\n',
      ),
    },
  ];
  const topics: BcfExport['themen'] = [];
  const seen = new Set<string>();
  for (const result of results) {
    if (seen.has(result.schluessel)) continue;
    seen.add(result.schluessel);
    const guid = topicGuid(result.schluessel);
    topics.push({ guid, schluessel: result.schluessel });
    entries.push({
      name: `${guid}/markup.bcf`,
      daten: encoder.encode(markup(result, options, guid)),
    });
    entries.push({ name: `${guid}/viewpoint.bcfv`, daten: encoder.encode(viewpoint(result)) });
  }
  return { datei: writeZip(entries), themen: topics };
}

export interface BcfStatusImport {
  /** Decisions read back, keyed like the `Statusbuch`. Merge them deliberately. */
  status: StatusBook;
  /** Topics that match no finding of this report. */
  unbekannt: { guid: string; titel: string }[];
  probleme: string[];
}

function statusFrom(topic: ReturnType<typeof kind>): Status {
  for (const label of children(topic, 'Labels')) {
    const text = label.text.trim();
    if (text.startsWith(LABEL_PREFIX)) {
      const value = text.slice(LABEL_PREFIX.length) as Status;
      if ((STATUS as readonly string[]).includes(value)) return value;
    }
  }
  const state = (topic?.attrs.TopicStatus ?? '').toLowerCase();
  if (state === 'closed' || state === 'resolved') return 'erledigt';
  return 'offen';
}

/** The decisions out of already unpacked BCF files, matched by topic GUID. */
function statusFromFiles(
  files: Record<string, Uint8Array>,
  results: readonly Pick<CheckResult, 'schluessel' | 'text'>[],
  problems: string[],
): BcfStatusImport {
  const byGuid = new Map(results.map((e) => [topicGuid(e.schluessel), e]));
  const decoder = new TextDecoder();
  const status: StatusBook = {};
  const unknown: BcfStatusImport['unbekannt'] = [];

  for (const [path, data] of Object.entries(files)) {
    if (!path.endsWith('/markup.bcf')) continue;
    let root: ReturnType<typeof parseXml>;
    try {
      root = parseXml(decoder.decode(data));
    } catch (error) {
      problems.push(`${path}: ${(error as Error).message}`);
      continue;
    }
    const topic = kind(root, 'Topic');
    const guid = (topic?.attrs.Guid ?? '').toLowerCase();
    const titleText = kind(topic, 'Title')?.text.trim() ?? '';
    const result = byGuid.get(guid);
    if (!result) {
      unknown.push({ guid, titel: titleText });
      continue;
    }
    // Our own comment is the finding's text; a later one is somebody's answer.
    const ownComment = uuidV5(`${result.schluessel}|kommentar`);
    const comments = children(root, 'Comment').filter(
      (c) => (c.attrs.Guid ?? '').toLowerCase() !== ownComment,
    );
    const last = comments[comments.length - 1];
    const state = statusFrom(topic);
    const author = last
      ? kind(last, 'Author')?.text.trim()
      : kind(topic, 'ModifiedAuthor')?.text.trim();
    const reason =
      kind(last, 'Comment')?.text.trim() ||
      (state === 'offen' ? '' : `Status aus BCF übernommen${author ? ` (${author})` : ''}`);
    const time =
      kind(last, 'Date')?.text.trim() ||
      kind(topic, 'ModifiedDate')?.text.trim() ||
      kind(topic, 'CreationDate')?.text.trim() ||
      '';
    status[result.schluessel] = { status: state, grund: reason, zeit: time, text: result.text };
  }
  return { status, unbekannt: unknown, probleme: problems };
}

/**
 * Read topic statuses back from a BCF file this module wrote (stored entries)
 * and match them to the findings by GUID. Returns decisions; it changes no
 * report and no model. A compressed file is reported — use `bcfStatusLesenAsync`.
 */
export function readBcfStatus(
  file: Uint8Array,
  results: readonly Pick<CheckResult, 'schluessel' | 'text'>[],
): BcfStatusImport {
  try {
    return statusFromFiles(readZipStored(file), results, []);
  } catch (error) {
    return { status: {}, unbekannt: [], probleme: [(error as Error).message] };
  }
}

/** The same for any BCF file, including deflated ones from other tools. */
export async function readBcfStatusAsync(
  file: Uint8Array,
  results: readonly Pick<CheckResult, 'schluessel' | 'text'>[],
): Promise<BcfStatusImport> {
  try {
    return statusFromFiles(await readZip(file), results, []);
  } catch (error) {
    return { status: {}, unbekannt: [], probleme: [(error as Error).message] };
  }
}
