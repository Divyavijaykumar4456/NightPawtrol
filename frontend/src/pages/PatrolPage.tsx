import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { getCurrentSession, signOutSession } from '../auth';
import MapView from '../components/MapView';
import type { MapMarker } from '../components/MapView';
import Puppy from '../components/Puppy';
import { SimulatedBadge, StatusPill, UnverifiedTag } from '../components/Badges';
import { formatTime, urgencyColor, urgencyLabel } from '../format';
import { STATUS_LABELS } from '../types';
import { usePolling } from '../usePolling';
import type { CaseStatus, Patrol, QueueCase, QueueResponse, RoleSession } from '../types';

const OUTCOME_PRESETS = [
  'Handed to a local rescuer',
  'Taken to a partner vet',
  'Moved to a safer warm spot',
  'Reunited with owner',
  'Other (write details)',
];

export default function PatrolPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState<RoleSession | null>(null);
  const [queue, setQueue] = useState<QueueResponse | null>(null);
  const [patrols, setPatrols] = useState<Patrol[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [outcomeCaseId, setOutcomeCaseId] = useState<string | null>(null);
  const [outcomePreset, setOutcomePreset] = useState(OUTCOME_PRESETS[0]);
  const [outcomeDetails, setOutcomeDetails] = useState('');

  useEffect(() => {
    getCurrentSession().then(setSession);
  }, []);

  const load = useCallback(async () => {
    try {
      const q = await api.getQueue();
      setQueue(q);
      const p = await api.getPatrols();
      setPatrols(p.patrols);
      setError(null);
    } catch (err) {
      const e = err as Error & { status?: number };
      setError(e.status === 401 ? 'Sign in again to load the queue.' : (err instanceof Error ? err.message : 'Could not load the queue.'));
    }
  }, []);

  usePolling(load, 5000);

  const runAction = async (caseId: string, fn: () => Promise<unknown>, successMsg: string) => {
    setBusyId(caseId);
    setActionError(null);
    setInfoMsg(null);
    try {
      await fn();
      setInfoMsg(successMsg);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const accept = (c: QueueCase) => runAction(c.caseId, () => api.acceptCase(c.caseId), `Accepted ${c.caseId}.`);

  const move = (c: QueueCase, status: CaseStatus, outcome?: string) =>
    runAction(c.caseId, () => api.updateCaseStatus(c.caseId, status, outcome), `Case ${c.caseId} is now ${STATUS_LABELS[status]}.`);

  const flag = (c: QueueCase, status: CaseStatus) => {
    const text = status === 'UNSAFE'
      ? 'Mark this scene as unsafe? Only do this if it is not safe to approach.'
      : 'Mark this as a false report? Only do this if there is no animal in need.';
    if (window.confirm(text)) {
      void move(c, status, status === 'UNSAFE' ? 'Scene unsafe for a safe approach.' : 'No animal in need found.');
    }
  };

  const submitResolved = async (c: QueueCase) => {
    const preset = outcomePreset === 'Other (write details)' ? '' : outcomePreset;
    const details = outcomeDetails.trim();
    const outcome = [preset, details].filter(Boolean).join(': ');
    if (!outcome) {
      setActionError('Write a short outcome before resolving.');
      return;
    }
    setOutcomeCaseId(null);
    setOutcomeDetails('');
    await move(c, 'RESOLVED', outcome);
  };

  const markers: MapMarker[] = useMemo(() => {
    const list: MapMarker[] = [];
    (queue?.cases ?? []).forEach((c) => {
      const lat = c.exactLat ?? c.approxLat;
      const lon = c.exactLon ?? c.approxLon;
      if (lat == null || lon == null) return;
      list.push({
        id: c.caseId,
        lat,
        lon,
        label: `U${c.urgency ?? '?'} ${c.species}${c.simulated ? ' (Simulated)' : ''}`,
        color: urgencyColor(c.urgency),
      });
    });
    patrols.forEach((p) => {
      list.push({
        id: p.patrolId,
        lat: p.lat,
        lon: p.lon,
        label: `${p.name}${p.simulated ? ' (Simulated)' : ''}`,
        color: p.status === 'available' ? '#16a34a' : p.status === 'busy' ? '#d97706' : '#64748b',
      });
    });
    return list;
  }, [queue, patrols]);

  const me = queue?.caller.username ?? session?.username ?? '';
  const readOnly = session?.role === 'coordinator';
  const simulatedOnScreen = (queue?.cases ?? []).some((c) => c.simulated) || patrols.some((p) => p.simulated);
  const center: [number, number] = markers.length > 0
    ? [markers[0].lat, markers[0].lon]
    : [12.9716, 77.5946];

  return (
    <div className="patrol-page">
      <div className="row-between page-head">
        <div>
          <h1>Patrol dashboard</h1>
          <p className="hint">
            {session ? `Signed in as ${session.username} (${session.role}).` : 'Loading session...'}
            {readOnly && ' Read-only coordinator view.'}
          </p>
        </div>
        <div className="row-gap">
          {simulatedOnScreen && <SimulatedBadge label="Simulated data" />}
          {!readOnly && session?.mock && <Link className="btn secondary small" to="/coordinator">Coordinator</Link>}
          <button
            type="button"
            className="btn secondary small"
            onClick={async () => {
              await signOutSession();
              navigate('/login');
            }}
          >
            Sign out
          </button>
        </div>
      </div>

      {error && <div className="alert" role="alert">{error}</div>}
      {actionError && <div className="alert" role="alert">{actionError}</div>}
      {infoMsg && <div className="notice" role="status">{infoMsg}</div>}

      <div className="patrol-layout">
        <div className="patrol-queue">
      {!queue && !error && <div className="card"><p className="loading">Loading dispatch queue...</p></div>}

      {queue && queue.cases.length === 0 && (
        <div className="card snow-cap empty">
          <Puppy scarf asleep />
          <h2>All quiet tonight</h2>
          <p>No open cases. New reports appear here automatically.</p>
        </div>
      )}

      {queue && queue.cases.length > 0 && (
        <section className="queue" aria-label="Dispatch queue">
          <h2>{queue.cases.length === 1 ? '1 animal needs help' : `${queue.cases.length} animals need help`}</h2>
          <p className="hint">Most urgent first, then nearest.</p>
          {queue.cases.map((c) => {
            const mine = c.assignedPatrolId === me;
            const busy = busyId === c.caseId;
            const canAccept = ['ASSIGNED', 'ESCALATED', 'TRIAGED'].includes(c.status);
            const lat = c.exactLat ?? c.approxLat;
            const lon = c.exactLon ?? c.approxLon;
            return (
              <article key={c.caseId} className={`card case-card urgency-${c.urgency ?? 0}`}>
                <div className="row-between">
                  <div className="badge-row">
                    <span className="badge urgency-badge" style={{ background: urgencyColor(c.urgency) }}>
                      {urgencyLabel(c.urgency)}
                    </span>
                    <StatusPill status={c.status} label={STATUS_LABELS[c.status]} />
                    {c.simulated && <SimulatedBadge />}
                    {c.unverified && <UnverifiedTag />}
                  </div>
                  <span className="case-id">{c.caseId} &middot; {formatTime(c.createdAt)}</span>
                </div>

                <div className="case-body">
                  {c.photoUrl && (
                    <img className="case-photo" src={c.photoUrl} alt={`Reported ${c.species}`} loading="lazy" />
                  )}
                  <div className="case-info">
                    <p className="case-line">
                      <strong>{c.species !== 'unknown' ? c.species : 'Animal'}</strong>
                      {c.distanceKm != null && <> &middot; {c.distanceKm} km away</>}
                      {c.etaMinutes != null && <> &middot; ETA estimate {c.etaMinutes} min</>}
                    </p>
                    {c.assignedPatrolName && <p className="hint">Assigned to {c.assignedPatrolName}{mine ? ' (you)' : ''}.</p>}
                    {c.escalationLevel >= 1 && (
                      <p className="warn-text">
                        Escalation level {c.escalationLevel}: search radius widened. A patrol can still claim this case.
                      </p>
                    )}
                    {c.note && <p><span className="label">Reporter note:</span> {c.note}</p>}
                    {c.conditionTags.length > 0 && (
                      <div className="chip-row">
                        {c.conditionTags.map((tag) => <span key={tag} className="chip">{tag}</span>)}
                      </div>
                    )}
                    {c.needsKit.length > 0 ? (
                      <div className="chip-row">
                        <span className="label">Kit needed:</span>
                        {c.needsKit.map((item) => <span key={item} className="chip chip-kit">{item}</span>)}
                      </div>
                    ) : (
                      <p className="hint">Kit needed: none listed.</p>
                    )}
                    {c.firstAidNote && (
                      <div className="first-aid">
                        <h3>First aid, not veterinary care</h3>
                        <p>{c.firstAidNote}</p>
                      </div>
                    )}
                    <p className="hint">
                      {c.exactLat != null ? `Exact pin: ${lat}, ${lon}` : 'Approximate pin shown. Exact pin appears after you accept.'}
                    </p>
                  </div>
                </div>

                {!readOnly && (
                  <div className="actions">
                    {canAccept && (
                      <button type="button" className="btn primary big" disabled={busy} onClick={() => void accept(c)}>
                        {busy ? 'Working...' : mine ? 'Accept case' : 'Claim case'}
                      </button>
                    )}
                    {mine && c.status === 'ACCEPTED' && (
                      <button type="button" className="btn primary big" disabled={busy} onClick={() => void move(c, 'EN_ROUTE')}>
                        Start en route
                      </button>
                    )}
                    {mine && c.status === 'EN_ROUTE' && (
                      <button type="button" className="btn primary big" disabled={busy} onClick={() => void move(c, 'ON_SCENE')}>
                        I am on scene
                      </button>
                    )}
                    {mine && c.status === 'ON_SCENE' && (
                      <button
                        type="button"
                        className="btn primary big"
                        disabled={busy}
                        onClick={() => { setActionError(null); setOutcomeCaseId(c.caseId); setOutcomePreset(OUTCOME_PRESETS[0]); setOutcomeDetails(''); }}
                      >
                        Resolved - log outcome
                      </button>
                    )}
                    {(mine || !canAccept) && c.status !== 'ESCALATED' && (
                      <button type="button" className="btn secondary" disabled={busy} onClick={() => flag(c, 'UNSAFE')}>
                        Mark unsafe
                      </button>
                    )}
                    {(canAccept || mine) && c.status !== 'ON_SCENE' && c.status !== 'EN_ROUTE' && (
                      <button type="button" className="btn secondary" disabled={busy} onClick={() => flag(c, 'FALSE_REPORT')}>
                        False report
                      </button>
                    )}
                  </div>
                )}

                {outcomeCaseId === c.caseId && (
                  <div className="outcome-form">
                    <label htmlFor={`preset-${c.caseId}`}>Outcome</label>
                    <select
                      id={`preset-${c.caseId}`}
                      value={outcomePreset}
                      onChange={(e) => setOutcomePreset(e.target.value)}
                    >
                      {OUTCOME_PRESETS.map((preset) => <option key={preset} value={preset}>{preset}</option>)}
                    </select>
                    <label htmlFor={`details-${c.caseId}`}>Details (optional)</label>
                    <textarea
                      id={`details-${c.caseId}`}
                      rows={2}
                      maxLength={200}
                      value={outcomeDetails}
                      onChange={(e) => setOutcomeDetails(e.target.value)}
                      placeholder="Example: small brown dog, taken to City Vet"
                    />
                    <div className="row-gap">
                      <button type="button" className="btn primary" disabled={busy} onClick={() => void submitResolved(c)}>
                        Confirm resolved
                      </button>
                      <button type="button" className="btn secondary" onClick={() => setOutcomeCaseId(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}
        </div>
      <section className="card map-card">
        <h2>Map of cases and patrols</h2>
        <MapView center={center} markers={markers} height={320} fit zoom={13} />
        <p className="hint">
          Case pins are approximate until you accept and are assigned. Patrol positions are simulated demo
          data, not live GPS. Map tiles &copy; OpenStreetMap contributors.
        </p>
      </section>
      </div>
    </div>
  );
}
