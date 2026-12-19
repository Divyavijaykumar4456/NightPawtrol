// Small helpers shared by the winter theme. Display only: nothing here talks to the API.
const SNOW_KEY = 'np-snow';

// The whole app snows harder and frosts over while a cold night is active.
export function showColdNight(active: boolean): void {
  document.documentElement.classList.toggle('cold-night', active);
}

export function initialSnow(): boolean {
  try {
    const saved = localStorage.getItem(SNOW_KEY);
    if (saved) return saved === 'on';
  } catch {
    // Storage can be blocked. Use the system preference.
  }
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function saveSnow(on: boolean): void {
  try {
    localStorage.setItem(SNOW_KEY, on ? 'on' : 'off');
  } catch {
    // Not saved. The switch still works for this visit.
  }
}
