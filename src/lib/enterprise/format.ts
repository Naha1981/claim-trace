/** Preserve exact cents in financial workbenches; legacy portfolio cards round rand. */
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) return 'Amount unavailable';
  const value = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}R ${Math.floor(value / 100).toLocaleString('en-ZA')}.${String(value % 100).padStart(2, '0')}`;
}
