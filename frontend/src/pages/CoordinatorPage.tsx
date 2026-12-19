import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { signOutSession } from '../auth';
import { SimulatedBadge, StatusPill, UnverifiedTag } from '../components/Badges';
import { formatDateTime, urgencyColor, urgencyLabel, weatherText } from '../format';
import { STATUS_LABELS } from '../types';
import { usePolling } from '../usePolling';
import type { MorningSummary, PublicConfig, QueueCase } from '../types';
import { showColdNight } from '../winter';

export default function CoordinatorPage() {
  const navigate = useNavigate();
  const [escalated, setEscalated] = useState<QueueCase[]>([]);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [summary, setSummary] = useState<MorningSummary | null>(null);

  const load = useCallback(async () => {
    try {
      const q = await api.getQueue();
      setEscalated(q.cases.filter((c) => c.status === 'ESCALATED'));
      const cfg = await api.getPublicConfig();
      setConfig(cfg);
      showColdNight(cfg.activeTonight);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load coordinator data.');
    }
  }, []);

  usePolling(load, 5000);

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      setMessage(await fn());
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const setColdNight = (activeTonight?: boolean, simulate?: boolean) => run('cold', async () => {
    const res = await api.adminColdNight(activeTonight, simulate);
    return res.activeTonight
      ? (res.simulated ? 'Simulated cold-night activation is ON. Roster alert sent (if SNS is configured).' : 'Cold-night activation is ON. Roster alert sent.')
      : 'Cold-night activation is OFF.';
  });

  const seed = () => run('seed', async () => {
    const res = await api.adminSeed();
    return `Seed loaded: ${res.patrols} simulated patrols, ${res.cases} simulated cases. ${res.note}`;
  });

  const simulate = () => run('sim', async () => {
    const res = await api.adminSimulate();
    return `Simulated movement tick done. Patrols moved: ${res.moved}.`;
  });

  const morning = () => run('summary', async () => {
    const res = await api.adminMorningSummary();
    setSummary(res);
    return 'Morning summary ready.';
  });

  const active = Boolean(config?.activeTonight);
  const roster = escalated.length > 0;
  const lastCheck = config?.lastColdCheck;

  return (
    <div className="coordinator-page">
      <div className="row-between page-head">
        <div>
          <h1>Coordinator view</h1>
          <p className="hint">Backup person for escalations and cold-night activation.</p>
        </div>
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

      {error && <div className="alert" role="alert">{error}</div>}
      {message && <div className="notice" role="status">{message}</div>}

      <section className={`card snow-cap cold-card ${active ? 'cold-on' : ''}`}>
        <div className="row-between">
          <h2>Cold-night mode</h2>
          {active && <SimulatedBadge label="Patrol active tonight" />}
        </div>
        <p className="cold-state">
          <span className="cold-flake" aria-hidden="true">❄</span> <strong>{active ? 'On tonight. Volunteers are on alert.' : 'Off. No cold-night alert.'}</strong>
        </p>
        {active && (
          <div className="banner banner-active" role="status">
            Patrol active tonight. The public report page shows the banner and the report link.
          </div>
        )}
        <div className="actions">
          <button type="button" className="btn primary big" disabled={busy !== null} onClick={() => setColdNight(!active)}>
            {active ? 'Turn off (manual)' : 'Turn on (manual)'}
          </button>
          <button type="button" className="btn secondary big" disabled={busy !== null} onClick={() => setColdNight(undefined, true)}>
            Simulate cold night
          </button>
        </div>
        <details>
          <summary>How the weather check works</summary>
        <p className="hint">
          An EventBridge schedule runs a Lambda every hour. It reads the forecast minimum for the zone from
          Open-Meteo and turns this on when the minimum is below {config ? config.coldThresholdC : 2} °C.
          This threshold is a configurable default, not a validated safety figure. The manual switches work
          even if the weather check fails.
        </p>
        </details>
        {lastCheck && (
          <p className="hint">
            Last weather check: {formatDateTime(lastCheck.checkedAt)} &middot;{' '}
            {lastCheck.ok
              ? `forecast minimum ${weatherText(lastCheck.minTempC)} (threshold ${weatherText(lastCheck.thresholdC)})`
              : `failed (${lastCheck.error || 'weather service unavailable'})`}
          </p>
        )}
      </section>

      <section className="card">
        <div className="row-between">
          <h2>Cases waiting for you</h2>
          {escalated.some((c) => c.simulated) && <SimulatedBadge label="Simulated data" />}
        </div>
        {escalated.length === 0 && <p className="empty">Nothing is escalated right now.</p>}
        {escalated.map((c) => (
          <article key={c.caseId} className="mini-case">
            <div className="badge-row">
              <span className="badge urgency-badge" style={{ background: urgencyColor(c.urgency) }}>
                {urgencyLabel(c.urgency)}
              </span>
              <StatusPill status={c.status} label={STATUS_LABELS[c.status]} />
              {c.simulated && <SimulatedBadge />}
              {c.unverified && <UnverifiedTag />}
            </div>
            <p className="case-id">{c.caseId} &middot; {formatDateTime(c.createdAt)}</p>
            <p><strong>{c.species}</strong>{c.note && <> &middot; {c.note}</>}</p>
            {c.needsKit.length > 0 && <p className="hint">Kit needed: {c.needsKit.join(', ')}</p>}
            {c.firstAidNote && <p className="hint">First aid (not veterinary care): {c.firstAidNote}</p>}
            <p className="hint">Approximate area: {c.approxLat}, {c.approxLon}</p>
          </article>
        ))}
      </section>

      <section className="card">
        <h2>Demo controls</h2>
        <p className="hint">
          All seeded patrols, cases and movement are simulated demo data. They are never shown as real rescues.
        </p>
        <div className="actions">
          <button type="button" className="btn primary big" disabled={busy !== null} onClick={() => void seed()}>
            {busy === 'seed' ? 'Loading seed...' : 'Load seed data (Simulated)'}
          </button>
          <button type="button" className="btn secondary big" disabled={busy !== null} onClick={() => void simulate()}>
            {busy === 'sim' ? 'Moving...' : 'Move simulated patrols'}
          </button>
        </div>
      </section>

      <section className="card">
        <div className="row-between">
          <h2>Morning summary</h2>
          {summary && (
            <span className={`badge ${summary.source === 'ai' ? 'badge-ai' : 'badge-unverified'}`}>
              {summary.source === 'ai' ? 'Bedrock AI' : 'Rule-based fallback'}
            </span>
          )}
        </div>
        <p className="hint">
          One Bedrock call over the last 24 hours of cases. It uses only the stored numbers and says when
          simulated cases are included. A rule-based summary is used if Bedrock fails.
        </p>
        <button type="button" className="btn primary big" disabled={busy !== null} onClick={() => void morning()}>
          {busy === 'summary' ? 'Generating...' : 'Generate morning summary'}
        </button>
        {summary && (
          <div className="summary-box">
            {summary.simulated && <SimulatedBadge label="Includes simulated data" />}
            <p>{summary.summary}</p>
            <ul className="stats">
              <li>Cases: {summary.stats.totalCases}</li>
              <li>Resolved: {summary.stats.resolved}</li>
              <li>Escalated: {summary.stats.escalated} ({summary.stats.escalationRatePct}%)</li>
              <li>Unsafe: {summary.stats.unsafe}</li>
              <li>False reports: {summary.stats.falseReports}</li>
              <li>Simulated cases: {summary.stats.simulatedCases}</li>
            </ul>
            <p className="hint">
              First aid dispatch support, not veterinary care. Figures cover this demo window only and are
              not real rescue statistics.
            </p>
          </div>
        )}
      </section>
      {roster && <p className="hint center">Coordinator alerts are sent by SNS email. Confirm the subscription email after deploy.</p>}
    </div>
  );
}
