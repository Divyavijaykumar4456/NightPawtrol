export type CaseStatus =
  | 'REPORTED'
  | 'TRIAGED'
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'EN_ROUTE'
  | 'ON_SCENE'
  | 'RESOLVED'
  | 'ESCALATED'
  | 'UNSAFE'
  | 'FALSE_REPORT';

export type Species = 'dog' | 'cat' | 'cow' | 'bird' | 'other' | 'unknown';
export type PatrolStatus = 'available' | 'busy' | 'off';

export interface LastColdCheck {
  checkedAt: string;
  ok: boolean;
  minTempC?: number;
  thresholdC?: number;
  activeTonight?: boolean;
  source?: string;
  error?: string;
}

export interface PublicConfig {
  activeTonight: boolean;
  zone: string;
  zoneCenterLat: number;
  zoneCenterLon: number;
  coldThresholdC: number;
  escalationTimeoutSeconds: number;
  lastColdCheck?: LastColdCheck | null;
}

export interface PublicStatus {
  caseId: string;
  status: CaseStatus;
  createdAt: string;
  updatedAt?: string;
  urgency: number | null;
  species: Species;
  conditionTags: string[];
  needsKit: string[];
  firstAidNote: string | null;
  triageSource: 'ai' | 'fallback' | null;
  unverified: boolean;
  confidence: number | null;
  approxLat: number | null;
  approxLon: number | null;
  assignedPatrolName: string | null;
  etaMinutes: number | null;
  escalationLevel: number;
  outcome: string | null;
  simulated: boolean;
  duplicateOf: string | null;
  isAnimal?: boolean;
}

export interface QueueCase {
  caseId: string;
  status: CaseStatus;
  createdAt: string;
  updatedAt?: string;
  urgency: number | null;
  species: Species;
  conditionTags: string[];
  needsKit: string[];
  firstAidNote: string | null;
  triageSource: 'ai' | 'fallback' | null;
  unverified: boolean;
  note: string;
  photoUrl: string | null;
  approxLat: number | null;
  approxLon: number | null;
  exactLat: number | null;
  exactLon: number | null;
  distanceKm: number | null;
  etaMinutes: number | null;
  assignedPatrolId: string | null;
  assignedPatrolName: string | null;
  escalationLevel: number;
  simulated: boolean;
  zone?: string;
  outcome?: string | null;
  acceptedAt?: string;
  resolvedAt?: string;
}

export interface Patrol {
  patrolId: string;
  name: string;
  zone: string;
  lat: number;
  lon: number;
  status: PatrolStatus;
  kit: string[];
  activeCases: number;
  onShift: boolean;
  simulated: boolean;
}

export interface QueueResponse {
  cases: QueueCase[];
  caller: { username: string; patrolId: string | null; groups: string[] };
  generatedAt: string;
  escalationTimeoutSeconds: number;
}

export interface RoleSession {
  username: string;
  role: 'patrol' | 'coordinator';
  patrolId: string | null;
  mock: boolean;
}

export interface UploadTarget {
  uploadUrl: string;
  fields: Record<string, string>;
  photoKey: string;
  maxBytes: number;
  expiresInSeconds: number;
}

export interface CreateCaseResponse {
  caseId: string;
  status: CaseStatus;
  duplicateOf: string | null;
  possibleDuplicate: boolean;
  simulated: boolean;
}

export interface MorningSummary {
  generatedAt: string;
  summary: string;
  source: 'ai' | 'fallback';
  simulated: boolean;
  stats: {
    windowHours: number;
    totalCases: number;
    resolved: number;
    escalated: number;
    escalationRatePct: number;
    unsafe: number;
    falseReports: number;
    avgMinutesToAccept: number | null;
    avgMinutesToResolve: number | null;
    simulatedCases: number;
    includesSimulatedData: boolean;
  };
}

export const KIT_ITEMS = ['blanket', 'straw', 'heat pack', 'carrier', 'milk replacer', 'first aid'] as const;

export const STATUS_LABELS: Record<CaseStatus, string> = {
  REPORTED: 'Report received',
  TRIAGED: 'Triaged',
  ASSIGNED: 'Patrol alerted',
  ACCEPTED: 'Accepted by patrol',
  EN_ROUTE: 'On the way',
  ON_SCENE: 'On scene',
  RESOLVED: 'Resolved',
  ESCALATED: 'Escalated to coordinator',
  UNSAFE: 'Scene unsafe',
  FALSE_REPORT: 'False report',
};
