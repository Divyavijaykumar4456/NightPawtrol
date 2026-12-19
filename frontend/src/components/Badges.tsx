export function SimulatedBadge({ label = 'Simulated' }: { label?: string }) {
  return <span className="badge badge-simulated" title="Demo data, not a real rescue">{label}</span>;
}

export function UnverifiedTag() {
  return <span className="badge badge-unverified" title="A simple fallback triage was used">unverified</span>;
}

export function StatusPill({ status, label }: { status: string; label: string }) {
  return <span className={`badge status-${status.toLowerCase()}`}>{label}</span>;
}
