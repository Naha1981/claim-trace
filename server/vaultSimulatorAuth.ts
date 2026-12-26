// Phase-4 P1 fix CT-LOCAL-01: the vault tamper/restore simulation endpoints mutate the
// evidence vault (with a backup + restore). A read-only mapped executive (or any non-admin
// account) could call them on an insurer-data server. The gate:
//   * a signed-in account must be an insurer_admin;
//   * without an account session (the synthetic sample/demo host) the demo behaviour stands,
//     because that host has no insurer evidence at all.
export type SimulatorActor = { via: string; user: { role: string } } | null;

export function vaultSimulatorAllowed(actor: SimulatorActor, insurerMode: boolean): boolean {
  if (actor && actor.via === 'token') return String(actor.user.role) === 'insurer_admin';
  return !insurerMode;
}
