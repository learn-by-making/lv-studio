/** German number text with a fixed number of decimals, thousands with a dot. */
export function germanNumber(n: number, set = 2): string {
  const [whole, rest] = Math.abs(n).toFixed(set).split('.');
  const grouped = (whole as string).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 && Number(n.toFixed(set)) !== 0 ? '-' : ''}${grouped}${rest ? `,${rest}` : ''}`;
}

/** The same without thousands separators — for table cells another reader parses. */
export function cellNumber(n: number, set = 2): string {
  return n.toFixed(set).replace('.', ',');
}

/** „104,50", „1.234,5", „4.60" → number; anything else → `null`. */
export function readGermanNumber(text: string): number | null {
  const t = text.trim();
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^-?\d+(,\d+)?$/.test(t)) return Number(t.replace(',', '.'));
  if (/^-?\d+\.\d+$/.test(t)) return Number(t);
  return null;
}

/** „1:100" style scale number: integer when it is one, else one decimal. */
export function scaleText(n: number): string {
  return Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : germanNumber(n, 1);
}
