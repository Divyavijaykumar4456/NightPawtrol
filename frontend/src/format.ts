export function urgencyColor(urgency: number | null | undefined): string {
  if (urgency == null) return '#64748b';
  if (urgency >= 4) return '#dc2626';
  if (urgency === 3) return '#d97706';
  if (urgency === 2) return '#0891b2';
  return '#16a34a';
}

export function urgencyLabel(urgency: number | null | undefined): string {
  if (urgency == null) return 'Waiting for triage';
  if (urgency >= 5) return `Urgency ${urgency}/5 - critical`;
  if (urgency === 4) return `Urgency ${urgency}/5 - high`;
  if (urgency === 3) return `Urgency ${urgency}/5 - medium`;
  return `Urgency ${urgency}/5 - low`;
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function weatherText(minTempC: number | undefined): string {
  return minTempC == null ? 'not available' : `${minTempC.toFixed(1)} °C`;
}
