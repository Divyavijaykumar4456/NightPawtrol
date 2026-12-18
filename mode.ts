// Local simulated demo mode is used only when VITE_API_URL is not set.
export function isMockMode(): boolean {
  return !String(import.meta.env.VITE_API_URL || '').trim();
}

// Local backup: the real backend code on this computer (local/server.py), without Cognito.
export function isLocalBackend(): boolean {
  return !isMockMode() && import.meta.env.VITE_LOCAL_AUTH === '1';
}

export function usesDemoSignIn(): boolean {
  return isMockMode() || isLocalBackend();
}

export const API_URL = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/$/, '');
