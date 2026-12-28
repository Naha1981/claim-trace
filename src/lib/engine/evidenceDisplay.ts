/** What an evidence row is allowed to say on screen. A simulated source can never read as a verified fact. */
export function isSimulatedSource(sourceAdapter: string | undefined | null): boolean {
  return /simulated|fictional|\bsample\b/i.test(sourceAdapter ?? '');
}

export function displayEvidenceTag(tag: string, sourceAdapter: string | undefined | null): string {
  if (tag === 'Verified Fact' && isSimulatedSource(sourceAdapter)) return 'Sample record (simulated source), not verified';
  return tag;
}
