import { Amplify } from 'aws-amplify';
import { fetchAuthSession, signIn, signOut } from 'aws-amplify/auth';
import { isLocalBackend, usesDemoSignIn } from './mode';
import type { RoleSession } from './types';

const userPoolId = String(import.meta.env.VITE_COGNITO_USER_POOL_ID || '');
const userPoolClientId = String(import.meta.env.VITE_COGNITO_CLIENT_ID || '');

// Amplify v6 derives the region from the user pool ID prefix (for example ap-south-1_xxxxx).
if (!usesDemoSignIn() && userPoolId && userPoolClientId) {
  Amplify.configure({
    Auth: { Cognito: { userPoolId, userPoolClientId } },
  });
}

const MOCK_ROLE_KEY = 'np-mock-role';
const MOCK_USER_KEY = 'np-mock-user';

export function getMockSession(): RoleSession | null {
  if (!usesDemoSignIn()) return null;
  const role = sessionStorage.getItem(MOCK_ROLE_KEY);
  const username = sessionStorage.getItem(MOCK_USER_KEY);
  if (!role || !username) return null;
  return {
    username,
    role: role === 'coordinator' ? 'coordinator' : 'patrol',
    patrolId: role === 'patrol' ? username : null,
    mock: true,
  };
}

export function setMockSession(username: string, role: 'patrol' | 'coordinator'): RoleSession {
  sessionStorage.setItem(MOCK_ROLE_KEY, role);
  sessionStorage.setItem(MOCK_USER_KEY, username);
  return { username, role, patrolId: role === 'patrol' ? username : null, mock: true };
}

export function clearMockSession(): void {
  sessionStorage.removeItem(MOCK_ROLE_KEY);
  sessionStorage.removeItem(MOCK_USER_KEY);
}

function parseGroups(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    const text = raw.trim().replace(/^\[|\]$/g, '');
    return text
      .split(/[,\s]+/)
      .map((part) => part.replace(/^["']|["']$/g, ''))
      .filter(Boolean);
  }
  return [];
}

export async function getCurrentSession(): Promise<RoleSession | null> {
  if (usesDemoSignIn()) return getMockSession();
  try {
    const session = await fetchAuthSession();
    const payload = session.tokens?.idToken?.payload as Record<string, unknown> | undefined;
    if (!payload) return null;
    const groups = parseGroups(payload['cognito:groups']);
    const role = groups.includes('coordinator') ? 'coordinator' : groups.includes('patrol') ? 'patrol' : null;
    if (!role) return null;
    const username = String(payload['cognito:username'] || payload['username'] || payload['email'] || '');
    return { username, role, patrolId: role === 'patrol' ? username : null, mock: false };
  } catch {
    return null;
  }
}

export async function getAuthToken(): Promise<string> {
  if (isLocalBackend()) return `local:${getMockSession()?.username ?? ''}`;
  if (usesDemoSignIn()) return 'mock-token';
  const session = await fetchAuthSession();
  return session.tokens?.idToken?.toString() || '';
}

export async function signInReal(username: string, password: string): Promise<RoleSession> {
  const result = await signIn({ username, password });
  if (!result.isSignedIn) throw new Error('Sign in did not complete. Ask the coordinator to add your account.');
  const session = await getCurrentSession();
  if (!session) throw new Error('This account has no patrol or coordinator group.');
  return session;
}

export async function signOutSession(): Promise<void> {
  if (usesDemoSignIn()) {
    clearMockSession();
    return;
  }
  await signOut();
}
