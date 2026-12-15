/** The page of a Hauptbaustein of texts (NE12.5: Vorbemerkungen, Projektbeschreibung). German words, English keys. */
export const TEXTS_BLOCK_TEXT = {
  names: { vorbemerkungen: 'Vorbemerkungen', projektbeschreibung: 'Projektbeschreibung' } as Record<string, string>,
  /** Where the text stands, in a word and a sentence: never by colour alone. */
  stateWord: { quelle: 'aus der Quelle', 'von-hand': 'von Hand', 'quelle-geaendert': 'Quelle geändert' } as Record<string, string>,
  state: {
    quelle: 'Der Text kommt aus der Quelle und folgt ihr bei jedem Lauf, bis du hier schreibst.',
    'von-hand': 'Von Hand geschrieben: ein neuer Lauf behält diesen Text.',
    'quelle-geaendert': 'Die Quelle hat sich seit deiner Bearbeitung geändert. Dein Text bleibt, bis du wählst.',
  } as Record<string, string>,
  take: 'Quelle übernehmen',
  takeTip: 'Den Text von Hand verwerfen und den Text der Quelle von jetzt nehmen; er folgt ihr dann wieder',
  keep: 'Meinen Text behalten',
  keepTip: 'Den Text von Hand behalten; die geänderte Quelle gilt als gesehen',
  newSource: 'Die Quelle von jetzt',
  /** NF5c: the source to edit, in the place of the text, by a button of the editor's bar. */
  source: 'Quelle',
  sourceHead: {
    vorbemerkungen: 'Quelle: eigene und erzeugte Bausteine der Vorbemerkungen',
    projektbeschreibung: 'Quelle: Projektangaben',
  } as Record<string, string>,
  field: (name: string) => `${name}: der ganze Text`,
  empty: 'ohne Text',
  /** NF5c: no sentence on the page; said in the tooltip of the state's word. */
  note: 'Geschrieben wird, wenn du den Text verlässt. Felder zeigen immer den Wert von jetzt.',
  notHere: 'Dieser Baustein hält keinen eigenen Text.',
};
