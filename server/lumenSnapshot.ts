import { createHash } from 'node:crypto';

/**
 * Deterministic synthetic snapshot for the ClaimTrace Intelligence Workbench.
 *
 * This is a faithful TypeScript port of the retired Python service's
 * snapshot.py: same seed, same CPython-compatible MT19937 stream, same call
 * order — so the analytical dataset is bit-for-bit the one the Lumen service
 * served (540 claims over six months, pseudonymous tokens, deliberate plants:
 * claims 10..13 share BNK-51ED02AA across three insured persons, claims 20..21
 * share PHN-88C41D07, claims 30..34 sit on the waiting-period boundary).
 * Golden values are pinned in lumenEngine.test.ts. Synthetic data only; this
 * module never reads ClaimTrace's database.
 */

export const SNAPSHOT_ID = 'synthetic-demo-20261230-r1';
const SEED = 20261230;
const CLAIM_COUNT = 540;
const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

const CHECK_IDS = [
  'PK-01', 'S-01', 'DF-01', 'H-01', 'H-02', 'H-03',
  'S-02', 'S-03', 'S-04', 'S-05', 'S-06', 'S-07', 'S-08', 'S-09',
  'C-01', 'XC-01',
];
const CHECK_WEIGHTS = [3, 10, 6, 9, 7, 5, 6, 7, 5, 5, 4, 4, 4, 4, 3, 3];

const DOC_TYPES = [
  'Death certificate (BI-1663)',
  'Identity document',
  'Bank statement',
  'Proof of residential address',
  'Burial order',
  'Policy schedule excerpt',
];
const DOC_PRESENT_P = [0.94, 0.9, 0.72, 0.84, 0.88, 0.86];

const PROVIDERS = Array.from({ length: 8 }, (_, i) => `PROVIDER-${String(i + 1).padStart(2, '0')}`);
const SHARED_BANK_TOKEN = 'BNK-51ED02AA';
const SHARED_PHONE_TOKEN = 'PHN-88C41D07';

/** CPython-compatible MT19937 (seeded via init_by_array), matching random.Random. */
class CpRandom {
  private mt = new Uint32Array(624);
  private mti = 625;

  constructor(seed: number) {
    const mt = this.mt;
    mt[0] = 19650218 >>> 0;
    for (let i = 1; i < 624; i++) {
      mt[i] = (Math.imul(1812433253, mt[i - 1] ^ (mt[i - 1] >>> 30)) + i) >>> 0;
    }
    const key = [seed >>> 0];
    let i = 1;
    let j = 0;
    for (let k = Math.max(624, key.length); k > 0; k--) {
      mt[i] = (mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1664525)) >>> 0;
      mt[i] = (mt[i] + key[j]! + j) >>> 0;
      i += 1;
      j += 1;
      if (i >= 624) { mt[0] = mt[623]!; i = 1; }
      if (j >= key.length) j = 0;
    }
    for (let k = 623; k > 0; k--) {
      mt[i] = (mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1566083941)) >>> 0;
      mt[i] = (mt[i] - i) >>> 0;
      i += 1;
      if (i >= 624) { mt[0] = mt[623]!; i = 1; }
    }
    mt[0] = 0x80000000 >>> 0;
  }

  private twist(): void {
    const mt = this.mt;
    const mag01 = [0, 0x9908b0df];
    for (let kk = 0; kk < 624 - 397; kk++) {
      const y = (mt[kk]! & 0x80000000) | (mt[kk + 1]! & 0x7fffffff);
      mt[kk] = (mt[kk + 397]! ^ (y >>> 1) ^ mag01[y & 1]!) >>> 0;
    }
    for (let kk = 624 - 397; kk < 623; kk++) {
      const y = (mt[kk]! & 0x80000000) | (mt[kk + 1]! & 0x7fffffff);
      mt[kk] = (mt[kk + 397 - 624]! ^ (y >>> 1) ^ mag01[y & 1]!) >>> 0;
    }
    const y = (mt[623]! & 0x80000000) | (mt[0]! & 0x7fffffff);
    mt[623] = (mt[396]! ^ (y >>> 1) ^ mag01[y & 1]!) >>> 0;
    this.mti = 0;
  }

  private int32(): number {
    if (this.mti >= 624) this.twist();
    let y = this.mt[this.mti++]!;
    y ^= y >>> 11;
    y = (y ^ ((y << 7) & 0x9d2c5680)) >>> 0;
    y = (y ^ ((y << 15) & 0xefc60000)) >>> 0;
    y ^= y >>> 18;
    return y >>> 0;
  }

  getrandbits(k: number): number {
    return this.int32() >>> (32 - k);
  }

  random(): number {
    const a = this.int32() >>> 5;
    const b = this.int32() >>> 6;
    return (a * 67108864.0 + b) * (1.0 / 9007199254740992.0);
  }

  private randbelow(n: number): number {
    const k = n.toString(2).length;
    let r = this.getrandbits(k);
    while (r >= n) r = this.getrandbits(k);
    return r;
  }

  randrange(n: number): number {
    return this.randbelow(n);
  }

  randint(a: number, b: number): number {
    return a + this.randbelow(b - a + 1);
  }

  choice<T>(seq: readonly T[]): T {
    return seq[this.randbelow(seq.length)]!;
  }

  /** CPython random.choices with weights, k=1 (bisect_right over cumulated weights). */
  choicesWeighted<T>(values: readonly T[], weights: readonly number[]): T {
    const cum: number[] = [];
    let acc = 0;
    for (const w of weights) { acc += w; cum.push(acc); }
    const total = cum[cum.length - 1]! + 0.0;
    const x = this.random() * total;
    let lo = 0;
    let hi = values.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (x < cum[mid]!) hi = mid;
      else lo = mid + 1;
    }
    return values[lo]!;
  }

  uniform(a: number, b: number): number {
    return a + (b - a) * this.random();
  }
}

export interface SnapshotClaim {
  claim_id: string;
  insured_token: string;
  bank_token: string;
  phone_token: string;
  beneficiary_token: string;
  provider_id: string;
  product_class: string;
  rag: string;
  status: string;
  inception_date: string;
  death_date: string;
  lodged_month: string;
  waiting_days: number;
}

export interface SnapshotFinding {
  claim_id: string;
  check_id: string;
  outcome: string;
}

export interface SnapshotEvidence {
  claim_id: string;
  doc_type: string;
  present: boolean;
}

export interface SnapshotFinancial {
  claim_id: string;
  month: string;
  exposure_cents: number;
  verified_cents: number;
  recovered_cents: number;
  cost_cents: number;
}

export interface WorkbenchSnapshot {
  claims: SnapshotClaim[];
  findings: SnapshotFinding[];
  evidence_items: SnapshotEvidence[];
  financials: SnapshotFinancial[];
}

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

export function buildSnapshot(): WorkbenchSnapshot {
  const rng = new CpRandom(SEED);
  const claims: SnapshotClaim[] = [];
  const findings: SnapshotFinding[] = [];
  const evidenceItems: SnapshotEvidence[] = [];
  const financials: SnapshotFinancial[] = [];

  const insuredPool = Array.from({ length: 430 }, (_, i) => `INS-${String(i + 1).padStart(4, '0')}`);
  const token = (prefix: string): string => `${prefix}-${rng.getrandbits(32).toString(16).toUpperCase().padStart(8, '0')}`;
  const bankPool = Array.from({ length: 900 }, () => token('BNK'));
  const phonePool = Array.from({ length: 900 }, () => token('PHN'));

  const sharedBankIdx = new Set([10, 11, 12, 13]);
  const sharedBankInsured: Record<number, string> = {
    10: insuredPool[7]!,
    11: insuredPool[7]!,
    12: insuredPool[41]!,
    13: insuredPool[96]!,
  };
  const sharedPhoneIdx = new Set([20, 21]);
  const boundaryIdx: Record<number, number> = { 30: 84, 31: 89, 32: 91, 33: 93, 34: 97 };

  for (let i = 0; i < CLAIM_COUNT; i++) {
    const claimId = `SYN-CLM-${String(i + 1).padStart(4, '0')}`;
    const month = MONTHS[rng.randrange(MONTHS.length)]!;
    const year = Number(month.slice(0, 4));
    const mon = Number(month.slice(5, 7));
    const death = new Date(Date.UTC(year, mon - 1, rng.randint(1, 28)));

    const waitingDays = boundaryIdx[i] ?? rng.randint(0, 720);
    const inception = new Date(death.getTime() - waitingDays * 86_400_000);

    const insured = sharedBankInsured[i] ?? rng.choice(insuredPool);
    const bankToken = sharedBankIdx.has(i) ? SHARED_BANK_TOKEN : rng.choice(bankPool);
    const phoneToken = sharedPhoneIdx.has(i) ? SHARED_PHONE_TOKEN : rng.choice(phonePool);

    const provider = rng.random() < 0.22 ? 'PROVIDER-03' : rng.choice(PROVIDERS);
    const productClass = rng.choicesWeighted(['funeral', 'microinsurance', 'life'], [58, 15, 27]);
    const rag = rng.choicesWeighted(['RED', 'AMBER', 'GREEN', 'GREY'], [18, 27, 45, 10]);
    const status = rng.choicesWeighted(['awaiting_review', 'in_investigation', 'decided', 'closed'], [34, 22, 28, 16]);

    claims.push({
      claim_id: claimId,
      insured_token: insured,
      bank_token: bankToken,
      phone_token: phoneToken,
      beneficiary_token: rng.choice(insuredPool),
      provider_id: provider,
      product_class: productClass,
      rag,
      status,
      inception_date: isoDate(inception),
      death_date: isoDate(death),
      lodged_month: month,
      waiting_days: waitingDays,
    });

    let leadBias = provider === 'PROVIDER-03' ? 1.9 : 1.0;
    if (rag === 'RED') leadBias *= 1.8;
    const nFindings = rng.choicesWeighted([0, 1, 2, 3, 4], [22, 30, 26, 15, 7]);
    const seenChecks = new Set<string>();
    for (let k = 0; k < nFindings; k++) {
      const checkId = rng.choicesWeighted(CHECK_IDS, CHECK_WEIGHTS);
      if (seenChecks.has(checkId)) continue;
      seenChecks.add(checkId);
      const outcome = rng.random() < 0.72 / Math.min(leadBias, 2.2) + 0.1 ? 'lead' : 'clear';
      findings.push({ claim_id: claimId, check_id: checkId, outcome });
    }

    for (let d = 0; d < DOC_TYPES.length; d++) {
      evidenceItems.push({
        claim_id: claimId,
        doc_type: DOC_TYPES[d]!,
        present: rng.random() < DOC_PRESENT_P[d]!,
      });
    }

    let exposure = 0;
    let verified = 0;
    let recovered = 0;
    if (rng.random() < 0.32) {
      exposure = rng.randint(450_000, 18_000_000);
    }
    if (exposure > 0 && (status === 'decided' || status === 'closed') && rng.random() < 0.62) {
      verified = Math.trunc(exposure * rng.uniform(0.4, 1.0));
      if (rng.random() < 0.55) {
        recovered = Math.trunc(verified * rng.uniform(0.3, 0.95));
      }
    }
    const cost = status === 'awaiting_review' || status === 'in_investigation'
      ? rng.randint(12_000, 240_000)
      : rng.randint(0, 30_000);
    financials.push({
      claim_id: claimId,
      month,
      exposure_cents: exposure,
      verified_cents: verified,
      recovered_cents: recovered,
      cost_cents: cost,
    });
  }

  return { claims, findings, evidence_items: evidenceItems, financials };
}

/** Same fingerprint the Python service published: sha256 over table names/lengths and the month span. */
export function snapshotFingerprint(tables: WorkbenchSnapshot): string {
  const digest = createHash('sha256');
  for (const name of Object.keys(tables).sort() as Array<keyof WorkbenchSnapshot>) {
    digest.update(name);
    digest.update(String(tables[name].length));
  }
  const months = tables.claims.map((c) => c.lodged_month).sort();
  digest.update(`${months[0]}..${months[months.length - 1]}`);
  return digest.digest('hex').slice(0, 12);
}

let cached: WorkbenchSnapshot | null = null;

/** The snapshot is immutable and shared; build once per process. */
export function getSnapshot(): WorkbenchSnapshot {
  if (!cached) cached = buildSnapshot();
  return cached;
}
