import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api/client';
import MapView from '../components/MapView';
import type { MapMarker } from '../components/MapView';
import Puppy from '../components/Puppy';
import { SimulatedBadge, UnverifiedTag } from '../components/Badges';
import { formatTime, urgencyColor, urgencyLabel } from '../format';
import type { PublicStatus } from '../types';
import { usePolling } from '../usePolling';

const STEPS = ['Reported', 'Patrol alerted', 'Accepted', 'On the way', 'Resolved'];

function stepIndex(status: PublicStatus['status']): number {
  switch (status) {
    case 'REPORTED':
    case 'TRIAGED':
      return 0;
    case 'ASSIGNED':
    case 'ESCALATED':
      return 1;
    case 'ACCEPTED':
      return 2;
    case 'EN_ROUTE':
    case 'ON_SCENE':
      return 3;
    case 'RESOLVED':
      return 4;
    default:
      return -1;
  }
}

// Celebrate only outcomes that are clearly good news. Free text can be sad news.
const HAPPY_OUTCOMES = ['Handed to a local rescuer', 'Moved to a safer warm spot', 'Reunited with owner'];

function statusMessage(status: PublicStatus): string {
  const patrol = status.assignedPatrolName || 'A patrol team';
  switch (status.status) {
    case 'REPORTED':
      return 'Report received. Triage is checking the photo.';
    case 'TRIAGED':
      return 'Triage done. Looking for an available patrol.';
    case 'ASSIGNED':
      return `${patrol} has been alerted. Waiting for the patrol to accept.`;
    case 'ACCEPTED':
      return `${patrol} accepted. The patrol is getting ready.`;
    case 'EN_ROUTE':
      return `${patrol} is on the way.`;
    case 'ON_SCENE':
      return `${patrol} is on scene.`;
    case 'RESOLVED':
      return status.outcome ? `Resolved: ${status.outcome}` : 'Resolved.';
    case 'ESCALATED':
      return 'No patrol accepted in time. We widened the search area and alerted the coordinator. A patrol can still claim this case.';
    case 'UNSAFE':
      return 'The patrol marked this scene unsafe. The coordinator has been told. Keep a safe distance.';
    case 'FALSE_REPORT':
      return 'A patrol reviewed this report and marked it as not an animal in need.';
    default:
      return '';
  }
}

export default function StatusPage() {
  const { caseId } = useParams<{ caseId: string }>();
  const location = useLocation();
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const duplicateNote = (location.state as { duplicateOf?: string | null } | null)?.duplicateOf ?? null;

  const load = useCallback(async () => {
    if (!caseId) return;
    try {
      setStatus(await api.getPublicStatus(caseId));
      setError(null);
    } catch (err) {
      const e = err as Error & { status?: number };
      setError(e.status === 404 ? 'We could not find this report. Check the link.' : 'Connection problem. Retrying...');
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  usePolling(load, 3000);

  const markers: MapMarker[] = useMemo(() => {
    if (!status || status.approxLat == null || status.approxLon == null) return [];
    return [{
      id: 'case-area',
      lat: status.approxLat,
      lon: status.approxLon,
      label: 'Approximate area',
      color: urgencyColor(status.urgency),
    }];
  }, [status]);

  if (loading) return <div className="card"><p className="loading">Loading report status...</p></div>;
  if (!status) {
    return (
      <div className="card">
        <h2>Report status</h2>
        <div className="alert" role="alert">{error || 'Could not load this report.'}</div>
        <Link className="btn primary" to="/">Report an animal</Link>
      </div>
    );
  }

  const activeIdx = stepIndex(status.status);
  const isClosed = ['RESOLVED', 'UNSAFE', 'FALSE_REPORT'].includes(status.status);
  const showStepper = activeIdx >= 0;
  const happy = status.status === 'RESOLVED' && HAPPY_OUTCOMES.includes(status.outcome ?? '');

  return (
    <div className="status-page">
      <section className="card snow-cap status-head">
        <div className="row-between">
          <h1>Report status</h1>
          <div className="badge-row">
            {status.simulated && <SimulatedBadge />}
            {status.unverified && <UnverifiedTag />}
          </div>
        </div>
        <p className="case-id">Case {status.caseId} &middot; reported {formatTime(status.createdAt)}</p>

        <div className={`status-message status-${status.status.toLowerCase()}`} role="status">
          {statusMessage(status)}
        </div>

        {happy && (
          <div className="cheer">
            {Array.from({ length: 12 }, (_, i) => <i key={i} style={{ left: `${4 + i * 8}%`, animationDelay: `${(i % 5) * 0.3}s` }} />)}
            <Puppy scarf hat />
            <p><strong>Thank you.</strong> Someone is warmer tonight because you stopped to help.</p>
          </div>
        )}

        {duplicateNote && (
          <p className="hint">This may be the same animal as an earlier nearby report. We linked them to one case.</p>
        )}

        {showStepper && (
          <ol className="stepper" aria-label="Case progress">
            {STEPS.map((label, idx) => {
              const cls = idx < activeIdx ? 'done' : idx === activeIdx ? 'current' : 'todo';
              return (
                <li key={label} className={`step ${cls}`}>
                  <span className="step-dot">{idx < activeIdx ? '✓' : idx + 1}</span>
                  <span className="step-label">{label}</span>
                </li>
              );
            })}
          </ol>
        )}
        {status.status === 'ON_SCENE' && <p className="hint">The patrol is with the animal now.</p>}
        {isClosed && <p className="hint">This case is closed. You can report another animal at any time.</p>}
        {error && <div className="alert" role="alert">{error}</div>}

        {status.etaMinutes != null && !isClosed && (
          <p className="eta">ETA: about {status.etaMinutes} min (estimate only, based on distance and an assumed speed, not live GPS).</p>
        )}
        {status.assignedPatrolName && !isClosed && (
          <p className="hint">Assigned to {status.assignedPatrolName}.</p>
        )}
      </section>

      <section className="card">
        <h2>What we told the patrol</h2>
        <p><strong>{status.species !== 'unknown' ? status.species : 'Animal'}</strong> &middot; {urgencyLabel(status.urgency)}</p>
        {status.conditionTags.length > 0 && (
          <div className="chip-row">
            {status.conditionTags.map((tag) => <span key={tag} className="chip">{tag}</span>)}
          </div>
        )}
        {status.needsKit.length > 0 && (
          <p className="hint">Kit suggested: {status.needsKit.join(', ')}</p>
        )}
        {status.unverified && (
          <p className="hint">Triage used a simple fallback. A patrol will verify the details on scene.</p>
        )}
        {status.firstAidNote && (
          <div className="first-aid">
            <h3>First aid, not veterinary care</h3>
            <p>{status.firstAidNote}</p>
            <p className="hint">Follow this only if it is safe to do so.</p>
          </div>
        )}
        {status.outcome && (
          <p><strong>Outcome:</strong> {status.outcome}</p>
        )}
      </section>

      {status.approxLat != null && status.approxLon != null && (
        <section className="card">
          <h2>Approximate location</h2>
          <p className="hint">Rounded for privacy: {status.approxLat}, {status.approxLon}</p>
          <MapView center={[status.approxLat, status.approxLon]} markers={markers} height={220} zoom={14} />
        </section>
      )}

      <div className="row-gap">
        <Link className="btn primary" to="/">Report another animal</Link>
        <Link className="btn secondary" to="/patrol">Patrol dashboard</Link>
      </div>
    </div>
  );
}
