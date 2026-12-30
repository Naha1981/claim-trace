import React from 'react';
import { Search, ArrowUpRight, X, Building2 } from 'lucide-react';
import type { ClaimPreviewRecord } from '../../lib/engine/types';
import type { NavRoute } from '../../routes';
import { formatZar } from '../../utils/format';

function signals(claim: ClaimPreviewRecord): string[] {
  return [
    claim.living_person_signal && 'Living-person signal requires corroboration',
    claim.bi1663_box24_word_of_mouth &&
      'Word-of-mouth notification needs original source review',
    claim.dha_office_outlier &&
      'Registration-office pattern needs contextual review',
    claim.agent_churn_flag && 'Agent churn pattern needs contextual review',
    claim.avs_r_status === 'MISMATCH' &&
      'Supplied AVS result differs: independently verify',
  ].filter(Boolean) as string[];
}
export function RiskRadar({ claims, onNavigate }: { claims: ClaimPreviewRecord[]; onNavigate?: (route: NavRoute) => void }) {
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState('all');
  const [tab, setTab] = React.useState('claims');
  const [entity, setEntity] = React.useState<string | null>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => {
    if (!entity) return;
    closeRef.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setEntity(null);
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      triggerRef.current?.focus();
    };
  }, [entity]);
  const list = claims.filter(
    (claim) =>
      `${claim.claim_id} ${claim.policy_ref} ${claim.parlour_name} ${claim.certifier_cluster_id || ''}`
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (filter === 'all' ||
        (filter === 'signals'
          ? signals(claim).length > 0
          : claim.avs_r_status === 'UNVERIFIED')),
  );
  const providers = [...new Set(list.map((claim) => claim.parlour_name))];
  const entityClaims = claims.filter((claim) => claim.parlour_name === entity);
  return (
    <section className="ops-desk">
      <div className="ops-intro">
        <div>
          <p className="enterprise-eyebrow">Operations & intelligence</p>
          <h2>Risk radar & provider review</h2>
          <p>
            Source-linked review signals, not a fraud finding or an automated
            decision.
          </p>
          <p>
            <button type="button" className="network-more" onClick={() => onNavigate?.('/workbench')}>
              Investigate these patterns in the Intelligence Workbench
            </button>
          </p>
        </div>
        <span className="enterprise-chip">No calibrated risk score</span>
      </div>
      <div className="ops-stats">
        <div>
          <span>Sample claims</span>
          <strong>{claims.length}</strong>
        </div>
        <div>
          <span>Claims with review signals</span>
          <strong>
            {claims.filter((claim) => signals(claim).length).length}
          </strong>
        </div>
        <div>
          <span>AVS verification gaps</span>
          <strong>
            {
              claims.filter((claim) => claim.avs_r_status === 'UNVERIFIED')
                .length
            }
          </strong>
        </div>
        <div>
          <span>Represented providers</span>
          <strong>
            {new Set(claims.map((claim) => claim.parlour_name)).size}
          </strong>
        </div>
      </div>
      <div className="ops-card">
        <div className="ops-toolbar">
          <label>
            <Search size={15} />
            Find source records
            <input
              aria-label="Search radar records"
              value={query}
              placeholder="Claim, provider or certifier cluster…"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label>
            Review filter
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">All records</option>
              <option value="signals">With review signals</option>
              <option value="gaps">AVS unverified · data gaps</option>
            </select>
          </label>
        </div>
        <div className="ops-actions" role="group" aria-label="Radar view">
          <button
            aria-pressed={tab === 'claims'}
            onClick={() => setTab('claims')}
          >
            Claim signals
          </button>
          <button
            aria-pressed={tab === 'providers'}
            onClick={() => setTab('providers')}
          >
            Provider clusters
          </button>
        </div>
        {list.length === 0 && (
          <p className="ops-empty">No source records match these filters.</p>
        )}
        {tab === 'claims' ? (
          <div className="ops-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Claim / source</th>
                  <th>Claimed amount</th>
                  <th>Review signals</th>
                  <th>Verification state</th>
                  <th>Evidence workspace</th>
                </tr>
              </thead>
              <tbody>
                {list.map((claim) => (
                  <tr key={claim.claim_id}>
                    <td>
                      <strong>{claim.claim_id}</strong>
                      <small>{claim.parlour_name}</small>
                    </td>
                    <td>{formatZar(claim.claim_amount)}</td>
                    <td>
                      {signals(claim).length ? (
                        <ul>
                          {signals(claim).map((signal) => (
                            <li key={signal}>{signal}</li>
                          ))}
                        </ul>
                      ) : (
                        'No listed signal · does not confirm validity'
                      )}
                    </td>
                    <td>
                      {claim.avs_r_status === 'UNVERIFIED'
                        ? 'AVS not verified · no adverse inference'
                        : `Sample AVS: ${claim.avs_r_status}`}
                    </td>
                    <td>
                      <a
                        href={`/case-workspace?claim=${encodeURIComponent(claim.claim_id)}`}
                      >
                        Open source <ArrowUpRight size={14} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ops-provider-grid">
            {providers.map((provider) => {
              const records = list.filter(
                (claim) => claim.parlour_name === provider,
              );
              return (
                <article key={provider}>
                  <Building2 size={20} />
                  <h3>{provider}</h3>
                  <p>
                    {records.length} represented claim(s) ·{' '}
                    {formatZar(
                      records.reduce(
                        (sum, claim) => sum + claim.claim_amount,
                        0,
                      ),
                    )}{' '}
                    claimed, not savings
                  </p>
                  <button
                    onClick={(event) => {
                      triggerRef.current = event.currentTarget;
                      setEntity(provider);
                    }}
                  >
                    Inspect provider sources
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>
      <p className="ops-warning">
        Repeated use of a provider or certifier can have innocent explanations
        such as location, referral patterns or data-entry errors. No
        professional registration or misconduct has been verified.
      </p>
      {entity && (
        <div
          className="ops-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setEntity(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="provider-review-title"
            className="ops-modal"
            onKeyDown={(event) => {
              if (event.key !== 'Tab') return;
              const items =
                event.currentTarget.querySelectorAll<HTMLElement>(
                  'button, a[href]',
                );
              const first = items[0],
                last = items[items.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }}
          >
            <div className="ops-card-heading">
              <h2 id="provider-review-title">{entity}</h2>
              <button
                ref={closeRef}
                onClick={() => setEntity(null)}
                aria-label="Close provider review"
              >
                <X size={18} />
              </button>
            </div>
            <span className="enterprise-chip">
              Sample entity · registration unverified
            </span>
            <p>
              Review the original documents for each source record. A shared
              certifier cluster does not identify a particular doctor or
              establish wrongdoing.
            </p>
            <ul className="ops-source-list">
              {entityClaims.map((claim) => (
                <li key={claim.claim_id}>
                  <strong>{claim.claim_id}</strong>
                  <span>
                    Certifier cluster:{' '}
                    {claim.certifier_cluster_id || 'Not supplied'}
                  </span>
                  <a
                    href={`/case-workspace?claim=${encodeURIComponent(claim.claim_id)}`}
                  >
                    Inspect claim evidence
                  </a>
                </li>
              ))}
            </ul>
            <p>
              Possible innocent explanations: local catchment, legitimate
              repeated referrals, common administration and incomplete source
              data.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
