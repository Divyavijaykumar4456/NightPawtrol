import { getAuthToken, getMockSession } from '../auth';
import { API_URL, isMockMode } from '../mode';
import type {
  CaseStatus, CreateCaseResponse, MorningSummary, Patrol, PublicConfig, PublicStatus,
  QueueResponse, RoleSession, UploadTarget,
} from '../types';
import * as mock from './mock';

class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

function mockSession(): RoleSession {
  const session = getMockSession();
  if (!session) throw new ApiError('Sign in first.', 401);
  return session;
}

const BUSY = new Set([429, 503]);

// AWS answers 429 or 503 when every function slot is in use. Reads are safe to repeat, so they are
// retried after a short random wait. Writes are not: a 503 can also mean the request did run.
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  let response = await fetch(url, init);
  for (let attempt = 1; attempt <= 3 && init.method === 'GET' && BUSY.has(response.status); attempt += 1) {
    const waitMs = 300 * 2 ** attempt * (0.5 + Math.random());
    await new Promise((resolve) => { window.setTimeout(resolve, waitMs); });
    response = await fetch(url, init);
  }
  return response;
}

async function request<T>(method: string, path: string, body?: unknown, auth = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) headers.Authorization = `Bearer ${await getAuthToken()}`;
  let response: Response;
  try {
    response = await fetchWithRetry(`${API_URL}${path}`, {
      method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Network problem. Check your connection and try again.');
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = BUSY.has(response.status) ? 'The service is busy. Wait a moment and try again.' : (data as { error?: string } | null)?.error || `Request failed (${response.status}).`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

export const api = {
  async getPublicConfig(): Promise<PublicConfig> {
    if (isMockMode()) return mock.getPublicConfig();
    return request<PublicConfig>('GET', '/config/public');
  },

  async getUploadUrl(contentType: string): Promise<UploadTarget> {
    if (isMockMode()) return mock.getUploadUrl(contentType);
    return request<UploadTarget>('POST', '/upload-url', { contentType });
  },

  async uploadPhoto(upload: UploadTarget, file: File): Promise<void> {
    if (isMockMode()) {
      mock.rememberMockPhoto(upload.photoKey, file);
      return;
    }
    const form = new FormData();
    Object.entries(upload.fields).forEach(([key, value]) => form.append(key, value));
    form.append('file', file);
    let response: Response;
    try {
      response = await fetch(upload.uploadUrl, { method: 'POST', body: form });
    } catch {
      throw new ApiError('Photo upload failed. Check your network and try again.');
    }
    if (!response.ok) throw new ApiError('Photo upload failed. Use a JPEG, PNG or WebP under 5 MB.');
  },

  async createCase(body: { photoKey: string; lat: number; lon: number; note: string }): Promise<CreateCaseResponse> {
    if (isMockMode()) return mock.createCase(body);
    return request<CreateCaseResponse>('POST', '/cases', body);
  },

  async getPublicStatus(caseId: string): Promise<PublicStatus> {
    if (isMockMode()) return mock.getPublicStatus(caseId);
    return request<PublicStatus>('GET', `/cases/${encodeURIComponent(caseId)}/status`);
  },

  async getQueue(): Promise<QueueResponse> {
    if (isMockMode()) return mock.getQueue(mockSession().username);
    return request<QueueResponse>('GET', '/cases', undefined, true);
  },

  async getPatrols(): Promise<{ patrols: Patrol[] }> {
    if (isMockMode()) return mock.getPatrols();
    return request<{ patrols: Patrol[] }>('GET', '/patrols', undefined, true);
  },

  async acceptCase(caseId: string): Promise<{ caseId: string; status: CaseStatus }> {
    if (isMockMode()) return mock.acceptCase(caseId, mockSession().username);
    return request<{ caseId: string; status: CaseStatus }>('POST', `/cases/${encodeURIComponent(caseId)}/accept`, {}, true);
  },

  async updateCaseStatus(caseId: string, status: CaseStatus, outcome?: string): Promise<{ caseId: string; status: CaseStatus }> {
    if (isMockMode()) return mock.updateCaseStatus(caseId, status, outcome);
    return request<{ caseId: string; status: CaseStatus }>('POST', `/cases/${encodeURIComponent(caseId)}/status`, { status, outcome }, true);
  },

  async adminColdNight(activeTonight?: boolean, simulate?: boolean): Promise<{ activeTonight: boolean; simulated: boolean }> {
    if (isMockMode()) return mock.adminColdNight(activeTonight, simulate);
    return request<{ activeTonight: boolean; simulated: boolean }>('POST', '/admin/cold-night', { activeTonight, simulate }, true);
  },

  async adminSeed(): Promise<{ patrols: number; cases: number; simulated: boolean; note: string }> {
    if (isMockMode()) return mock.adminSeed();
    return request('POST', '/admin/seed', {}, true);
  },

  async adminSimulate(): Promise<{ moved: number; simulated: boolean }> {
    if (isMockMode()) return mock.adminSimulate();
    return request<{ moved: number; simulated: boolean }>('POST', '/admin/simulate', {}, true);
  },

  async adminMorningSummary(): Promise<MorningSummary> {
    if (isMockMode()) return mock.adminMorningSummary();
    return request<MorningSummary>('POST', '/admin/morning-summary', {}, true);
  },
};

export { ApiError };
