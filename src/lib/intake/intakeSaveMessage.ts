// What the Intake screen says after "Save to my workspace". A save whose intake
// snapshot did not freeze must never look like a clean save.

export type StoreFileResult = {
  stored: number;
  skipped: unknown[];
  intake_frozen?: number;
  intake_already_frozen?: number;
  intake_database?: boolean | null;
  intake_database_not_ready?: boolean;
  intake_failed?: boolean;
  real_shaped_ids?: number;
};

export type SaveMessage = { status: string; warning: string; snapshotLink: boolean };

export function intakeSaveMessage(r: StoreFileResult): SaveMessage {
  const skipped = r.skipped?.length ?? 0;
  const frozen = r.intake_frozen ?? 0;
  const already = r.intake_already_frozen ?? 0;
  let status = `${r.stored} saved${skipped ? `, ${skipped} skipped` : ''}.`;
  let warning = '';
  if (r.intake_failed) {
    warning = 'The intake snapshot failed, so these claims have no frozen intake yet. Save the file again to retry; claims already saved are not duplicated.';
  } else if (r.intake_database === false) {
    warning = r.intake_database_not_ready
      ? 'No intake snapshot was taken: the workspace database did not finish setting up. Ask your administrator to check it, then save the file again.'
      : 'Your claims are saved. No frozen intake copy was made: the workspace database is not connected on this server.';
  } else if (frozen || already) {
    status += ` Intake frozen for ${frozen} claim${frozen === 1 ? '' : 's'}${already ? ` (${already} already frozen)` : ''}.`;
  }
  const snapshotLink = !warning && (frozen > 0 || already > 0);
  const ids = r.real_shaped_ids ?? 0;
  if (ids > 0) {
    const note = `${ids} ID number${ids === 1 ? '' : 's'} in this file pass the South African ID check. Test data is fine. If the file holds real people's details, delete it: real claims need the pilot agreement and POPIA sign-off first.`;
    warning = warning ? `${warning} ${note}` : note;
  }
  return { status, warning, snapshotLink };
}
