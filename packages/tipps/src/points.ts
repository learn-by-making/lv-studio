/**
 * A tip's long text as short bullet points: one point per sentence, a point about the
 * Baukasten last. The wording stays; only the shape changes.
 */
export function tipPoints(long: string): string[] {
  const points = long
    .split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„"])/)
    .map((p) => p.trim())
    .filter(Boolean);
  const rank = (p: string): number => (/baukasten/i.test(p) ? 1 : 0);
  return points
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
    .map((x) => x.p);
}
