/** Die Wörter der Tipps selbst (Kasten und Schalter), für jede App gleich; die Tipps einer App stehen bei ihr. */

/** The words of the tip box and of the switch „Tipps“; a layout hangs them into its texts (`texts.tips`). */
export interface TipWords {
  /** The box's accessible name before the tip's title: „Tipp: Fläche messen“. */
  box: string;
  understood: string;
  /** The tooltip of „Verstanden“. */
  understoodTip: string;
  noMore: string;
  /** The tooltip of „Keine Tipps mehr zeigen“: where they come back. */
  noMoreTip: string;
  switchLabel: string;
  /** The switch's tooltip while tips are on, and while they are off. */
  switchTipOn: string;
  switchTipOff: string;
}

export const TIP_WORDS: TipWords = {
  box: 'Tipp',
  understood: 'Verstanden',
  understoodTip: 'Diesen Tipp nicht mehr zeigen (Esc)',
  noMore: 'Keine Tipps mehr zeigen',
  noMoreTip: 'Alle Tipps ausschalten; der Schalter „Tipps“ bringt sie zurück',
  switchLabel: 'Tipps',
  switchTipOn: 'Tipps sind an: Kästen erklären Modus, Werkzeug und Ansicht. Klicken schaltet sie aus',
  switchTipOff: 'Tipps sind aus. Klicken schaltet sie ein; dann erscheinen alle Tipps wieder',
};
