// Local simulated backend for demo and preview without AWS. Every record is labelled Simulated.
import type {
  CaseStatus, CreateCaseResponse, MorningSummary, Patrol, PublicConfig, PublicStatus,
  QueueCase, QueueResponse, UploadTarget,
} from '../types';

const STORAGE_KEY = 'np-mock-state-v2';
const CENTER = { lat: 12.9716, lon: 77.5946 };
const FULL_KIT = ['blanket', 'straw', 'heat pack', 'carrier', 'milk replacer', 'first aid'];
const OPEN: CaseStatus[] = ['REPORTED', 'TRIAGED', 'ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE', 'ESCALATED'];
const CLOSED: CaseStatus[] = ['RESOLVED', 'UNSAFE', 'FALSE_REPORT'];
const TRANSITIONS: Record<CaseStatus, CaseStatus[]> = {
  REPORTED: ['TRIAGED', 'FALSE_REPORT'],
  TRIAGED: ['ASSIGNED', 'ACCEPTED', 'FALSE_REPORT', 'UNSAFE'],
  ASSIGNED: ['ACCEPTED', 'ESCALATED'],
  ESCALATED: ['ACCEPTED', 'UNSAFE', 'FALSE_REPORT'],
  ACCEPTED: ['EN_ROUTE', 'UNSAFE', 'FALSE_REPORT'],
  EN_ROUTE: ['ON_SCENE', 'UNSAFE', 'FALSE_REPORT'],
  ON_SCENE: ['RESOLVED', 'UNSAFE', 'FALSE_REPORT'],
  RESOLVED: [],
  UNSAFE: [],
  FALSE_REPORT: [],
};
const TIMEOUT_SECONDS = 20;
const MAX_ACTIVE = 2;

interface MockCase extends QueueCase {
  taskToken?: string;
  baseRadiusKm: number;
  currentRadiusKm: number;
}

interface MockState {
  cases: MockCase[];
  patrols: Patrol[];
  activeTonight: boolean;
  coldNightSimulated: boolean;
  lastColdCheck: PublicConfig['lastColdCheck'];
  lastMorningSummary?: MorningSummary | null;
  seeded?: boolean;
}

const mockPhotos = new Map<string, string>();
const timers = new Map<string, number[]>();

function nowIso(): string {
  return new Date().toISOString();
}

function blankState(): MockState {
  return {
    cases: [], patrols: [], activeTonight: false, coldNightSimulated: false,
    lastColdCheck: null, lastMorningSummary: null, seeded: false,
  };
}

function load(): MockState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...blankState(), ...(JSON.parse(raw) as MockState) };
  } catch {
    // ignore broken storage
  }
  return blankState();
}

let state: MockState = load();
const listeners = new Set<() => void>();

function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage may be full with data URLs; state still lives in memory
  }
  listeners.forEach((fn) => fn());
}

export function subscribeMock(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function rememberMockPhoto(photoKey: string, file: File): void {
  mockPhotos.set(photoKey, URL.createObjectURL(file));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dphi = ((lat2 - lat1) * Math.PI) / 180;
  const dlon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dphi / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dlon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function etaMinutes(distanceKm: number): number {
  return Math.max(1, Math.round((distanceKm / 25) * 60 + 2));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function moveToward(lat: number, lon: number, tLat: number, tLon: number, stepKm: number): [number, number] {
  const d = haversineKm(lat, lon, tLat, tLon);
  if (d === 0 || d <= stepKm) return [tLat, tLon];
  const f = stepKm / d;
  return [Number((lat + (tLat - lat) * f).toFixed(6)), Number((lon + (tLon - lon) * f).toFixed(6))];
}

function scorePatrol(patrol: Patrol, c: MockCase, radiusKm: number) {
  const dist = haversineKm(patrol.lat, patrol.lon, c.approxLat as number, c.approxLon as number);
  let reason: string | null = null;
  if (!patrol.onShift) reason = 'off shift';
  else if (patrol.status !== 'available') reason = 'not available';
  else if (patrol.activeCases >= MAX_ACTIVE) reason = 'at capacity';
  else if (dist > radiusKm) reason = 'outside radius';
  else if (c.needsKit.some((item) => !patrol.kit.includes(item))) reason = 'kit does not cover needs';
  const proximity = Math.max(0, 1 - dist / radiusKm);
  const availability = Math.max(0, 1 - patrol.activeCases / MAX_ACTIVE);
  const kitMatch = c.needsKit.length ? c.needsKit.filter((i) => patrol.kit.includes(i)).length / c.needsKit.length : 1;
  const score = reason ? 0 : 0.5 * proximity + 0.25 * availability + 0.25 * kitMatch;
  return { patrol, dist, eligible: reason === null, score, eta: etaMinutes(dist) };
}

function pickPatrol(c: MockCase, radiusKm: number) {
  const eligible = state.patrols
    .map((p) => scorePatrol(p, c, radiusKm))
    .filter((s) => s.eligible)
    .sort((a, b) => b.score - a.score || a.dist - b.dist);
  return eligible[0] ?? null;
}

function clearTimers(caseId: string): void {
  (timers.get(caseId) ?? []).forEach((id) => window.clearTimeout(id));
  timers.delete(caseId);
}

function findCase(caseId: string): MockCase {
  const c = state.cases.find((item) => item.caseId === caseId);
  if (!c) throw new Error('Case not found.');
  return c;
}

function triageFromNote(note: string) {
  const t = note.toLowerCase();
  const tags: string[] = [];
  if (/newborn|kitten|puppy|tiny|baby/.test(t)) tags.push('newborn');
  if (/hurt|injur|bleed|limp|wing|wound/.test(t)) tags.push('injured');
  if (/rain|wet|soak|water/.test(t)) tags.push('soaked');
  if (/shiver|cold|freez|shaking/.test(t)) tags.push('shivering');
  if (/thin|skinny|weak/.test(t)) tags.push('thin');
  if (/growl|bite|aggressive/.test(t)) tags.push('aggressive');
  if (tags.length === 0) tags.push('unclear');
  let species: QueueCase['species'] = 'unknown';
  if (/kitten|cat|meow/.test(t)) species = 'cat';
  else if (/puppy|dog|bark/.test(t)) species = 'dog';
  else if (/cow|calf|bull/.test(t)) species = 'cow';
  else if (/bird|crow|pigeon|sparrow|wing/.test(t)) species = 'bird';
  let urgency = tags.some((tag) => ['newborn', 'injured', 'soaked'].includes(tag)) ? 4 : 2;
  if (tags.includes('aggressive')) urgency = 2;
  if (tags.includes('unclear')) urgency = 3;
  const kit = new Set<string>();
  if (tags.includes('newborn')) { kit.add('heat pack'); kit.add('milk replacer'); kit.add('carrier'); }
  if (tags.includes('soaked') || tags.includes('shivering')) { kit.add('blanket'); kit.add('heat pack'); }
  if (tags.includes('injured')) { kit.add('first aid'); kit.add('carrier'); }
  if (kit.size === 0) kit.add('blanket');
  return {
    species,
    conditionTags: tags,
    urgency,
    needsKit: Array.from(kit),
    firstAidNote: 'Keep a safe distance and keep the animal warm only if it is safe to do so. Contact a local vet or rescue group for help.',
  };
}

function scheduleEscalation(caseId: string, attempt: number): void {
  const id = window.setTimeout(() => {
    const c = state.cases.find((item) => item.caseId === caseId);
    if (!c || c.status !== 'ASSIGNED') return;
    if (attempt === 0) {
      c.escalationLevel = 1;
      c.currentRadiusKm = c.baseRadiusKm * 2;
      c.status = 'ESCALATED';
      c.assignedPatrolId = null;
      c.assignedPatrolName = null;
      c.updatedAt = nowIso();
      save();
      scheduleEscalation(caseId, 1);
    } else {
      c.status = 'ESCALATED';
      c.escalationLevel = 2;
      c.updatedAt = nowIso();
      save();
    }
  }, TIMEOUT_SECONDS * 1000);
  timers.set(caseId, [...(timers.get(caseId) ?? []), id]);
}

async function runWorkflow(caseId: string): Promise<void> {
  await delay(1200);
  const c = state.cases.find((item) => item.caseId === caseId);
  if (!c || c.status !== 'REPORTED') return;
  const triage = triageFromNote(c.note);
  Object.assign(c, triage, { status: 'TRIAGED', triageSource: 'fallback', unverified: true, updatedAt: nowIso() });
  save();
  await delay(700);
  const current = state.cases.find((item) => item.caseId === caseId);
  if (!current || current.status !== 'TRIAGED') return;
  const pick = pickPatrol(current, current.baseRadiusKm);
  if (pick) {
    current.status = 'ASSIGNED';
    current.assignedPatrolId = pick.patrol.patrolId;
    current.assignedPatrolName = pick.patrol.name;
    current.etaMinutes = pick.eta;
    current.updatedAt = nowIso();
    save();
    scheduleEscalation(caseId, 0);
  } else {
    current.status = 'ESCALATED';
    current.escalationLevel = 2;
    current.updatedAt = nowIso();
    save();
  }
}

function publicView(c: MockCase): PublicStatus {
  return {
    caseId: c.caseId, status: c.status, createdAt: c.createdAt, updatedAt: c.updatedAt,
    urgency: c.urgency, species: c.species, conditionTags: c.conditionTags, needsKit: c.needsKit,
    firstAidNote: c.firstAidNote, triageSource: c.triageSource, unverified: c.unverified,
    confidence: null, approxLat: c.approxLat, approxLon: c.approxLon,
    assignedPatrolName: c.assignedPatrolName, etaMinutes: c.etaMinutes,
    escalationLevel: c.escalationLevel, outcome: c.outcome ?? null, simulated: c.simulated, duplicateOf: null,
  };
}

function patrolView(c: MockCase, username: string): QueueCase {
  const exact = c.assignedPatrolId === username && ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(c.status);
  const me = state.patrols.find((p) => p.patrolId === username);
  const dist = me && c.approxLat != null && c.approxLon != null
    ? haversineKm(me.lat, me.lon, c.approxLat, c.approxLon) : null;
  return {
    ...c,
    photoUrl: c.photoUrl || (c.exactLat != null ? mockPhotos.get(`photo-${c.caseId}`) ?? null : null),
    exactLat: exact ? c.approxLat : null,
    exactLon: exact ? c.approxLon : null,
    distanceKm: dist != null ? round2(dist) : null,
    etaMinutes: me && c.approxLat != null && c.approxLon != null && ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE'].includes(c.status)
      ? etaMinutes(haversineKm(me.lat, me.lon, c.approxLat, c.approxLon)) : c.etaMinutes,
  };
}

export async function getPublicConfig(): Promise<PublicConfig> {
  return {
    activeTonight: state.activeTonight,
    zone: 'zone-central',
    zoneCenterLat: CENTER.lat,
    zoneCenterLon: CENTER.lon,
    coldThresholdC: 2,
    escalationTimeoutSeconds: TIMEOUT_SECONDS,
    lastColdCheck: state.lastColdCheck,
  };
}

export async function getUploadUrl(_contentType: string): Promise<UploadTarget> {
  const photoKey = `photos/mock/${Date.now()}-${Math.random().toString(16).slice(2, 8)}.jpg`;
  return { uploadUrl: 'mock://local', fields: {}, photoKey, maxBytes: 5 * 1024 * 1024, expiresInSeconds: 300 };
}

export async function createCase(body: { photoKey: string; lat: number; lon: number; note: string }): Promise<CreateCaseResponse> {
  const now = nowIso();
  const caseId = `np-${Math.random().toString(16).slice(2, 10)}`;
  const photoUrl = mockPhotos.get(body.photoKey) ?? null;
  const c: MockCase = {
    caseId, status: 'REPORTED', createdAt: now, updatedAt: now, urgency: null, species: 'unknown',
    conditionTags: [], needsKit: [], firstAidNote: null, triageSource: null, unverified: false,
    note: body.note, photoUrl, approxLat: round2(body.lat), approxLon: round2(body.lon),
    exactLat: null, exactLon: null, distanceKm: null, etaMinutes: null,
    assignedPatrolId: null, assignedPatrolName: null, escalationLevel: 0,
    simulated: true, baseRadiusKm: 3, currentRadiusKm: 3,
  };
  state.cases.unshift(c);
  save();
  void runWorkflow(caseId);
  return { caseId, status: 'REPORTED', duplicateOf: null, possibleDuplicate: false, simulated: true };
}

export async function getPublicStatus(caseId: string): Promise<PublicStatus> {
  return publicView(findCase(caseId));
}

export async function getQueue(username: string): Promise<QueueResponse> {
  const myPatrol = state.patrols.find((p) => p.patrolId === username) ?? null;
  const cases = state.cases
    .filter((c) => OPEN.includes(c.status))
    .map((c) => patrolView(c, username))
    .sort((a, b) => (b.urgency ?? 0) - (a.urgency ?? 0)
      || (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999)
      || a.createdAt.localeCompare(b.createdAt));
  return {
    cases,
    caller: { username, patrolId: myPatrol ? username : null, groups: myPatrol ? ['patrol'] : ['coordinator'] },
    generatedAt: nowIso(),
    escalationTimeoutSeconds: TIMEOUT_SECONDS,
  };
}

export async function getPatrols(): Promise<{ patrols: Patrol[] }> {
  return { patrols: state.patrols.map((p) => ({ ...p })) };
}

export async function acceptCase(caseId: string, username: string): Promise<{ caseId: string; status: CaseStatus }> {
  const c = findCase(caseId);
  if (c.status === 'ACCEPTED' && c.assignedPatrolId === username) return { caseId, status: 'ACCEPTED' };
  if (CLOSED.includes(c.status)) throw new Error('This case is already closed.');
  if (!TRANSITIONS[c.status].includes('ACCEPTED')) throw new Error(`Cannot accept a case in status ${c.status}.`);
  clearTimers(caseId);
  c.status = 'ACCEPTED';
  c.assignedPatrolId = username;
  c.assignedPatrolName = state.patrols.find((p) => p.patrolId === username)?.name ?? username;
  c.acceptedAt = nowIso();
  c.updatedAt = nowIso();
  const patrol = state.patrols.find((p) => p.patrolId === username);
  if (patrol) patrol.activeCases += 1;
  save();
  return { caseId, status: 'ACCEPTED' };
}

export async function updateCaseStatus(caseId: string, status: CaseStatus, outcome?: string): Promise<{ caseId: string; status: CaseStatus }> {
  const c = findCase(caseId);
  if (!TRANSITIONS[c.status].includes(status)) throw new Error(`Cannot change status from ${c.status} to ${status}.`);
  if (status === 'RESOLVED' && (!outcome || !outcome.trim())) throw new Error('outcome is required when resolving a case.');
  c.status = status;
  c.updatedAt = nowIso();
  if (outcome?.trim()) c.outcome = outcome.trim();
  if (status === 'RESOLVED') {
    c.resolvedAt = nowIso();
    clearTimers(caseId);
  }
  if (CLOSED.includes(status) && c.assignedPatrolId) {
    const patrol = state.patrols.find((p) => p.patrolId === c.assignedPatrolId);
    if (patrol) patrol.activeCases = Math.max(0, patrol.activeCases - 1);
  }
  save();
  return { caseId, status };
}

export async function adminColdNight(activeTonight?: boolean, simulate?: boolean): Promise<{ activeTonight: boolean; simulated: boolean }> {
  const active = simulate ? true : activeTonight !== undefined ? activeTonight : !state.activeTonight;
  state.activeTonight = active;
  state.coldNightSimulated = Boolean(simulate);
  save();
  return { activeTonight: active, simulated: Boolean(simulate) };
}

function seedState(): void {
  state.cases.forEach((c) => clearTimers(c.caseId));
  state.cases = [];
  const base = Date.now();
  const at = (minutesAgo: number) => new Date(base - minutesAgo * 60000).toISOString();
  state.patrols = [
    { patrolId: 'patrol-1', name: 'Patrol Team 1 - North', zone: 'zone-central', lat: CENTER.lat + 0.012, lon: CENTER.lon + 0.004, status: 'available', kit: [...FULL_KIT], activeCases: 0, onShift: true, simulated: true },
    { patrolId: 'patrol-2', name: 'Patrol Team 2 - East', zone: 'zone-central', lat: CENTER.lat + 0.002, lon: CENTER.lon + 0.018, status: 'available', kit: ['blanket', 'first aid', 'carrier', 'heat pack'], activeCases: 0, onShift: true, simulated: true },
    { patrolId: 'patrol-3', name: 'Patrol Team 3 - Market', zone: 'zone-central', lat: CENTER.lat - 0.006, lon: CENTER.lon + 0.009, status: 'busy', kit: [...FULL_KIT], activeCases: 1, onShift: true, simulated: true },
    { patrolId: 'patrol-4', name: 'Patrol Team 4 - Off shift', zone: 'zone-central', lat: CENTER.lat - 0.013, lon: CENTER.lon - 0.010, status: 'off', kit: ['blanket', 'first aid'], activeCases: 0, onShift: false, simulated: true },
  ];
  const mk = (partial: Partial<MockCase> & { caseId: string }): MockCase => ({
    status: 'TRIAGED', createdAt: at(10), updatedAt: at(5), urgency: 4, species: 'dog',
    conditionTags: [], needsKit: [], firstAidNote: null, triageSource: 'fallback', unverified: true,
    note: '', photoUrl: null, approxLat: CENTER.lat, approxLon: CENTER.lon, exactLat: null, exactLon: null,
    distanceKm: null, etaMinutes: null, assignedPatrolId: null, assignedPatrolName: null,
    escalationLevel: 0, simulated: true, outcome: null, baseRadiusKm: 3, currentRadiusKm: 3, ...partial,
  });
  state.cases = [
    mk({ caseId: 'seed-case-1', status: 'RESOLVED', createdAt: at(180), updatedAt: at(150), acceptedAt: at(170), resolvedAt: at(150), approxLat: round2(CENTER.lat + 0.004), approxLon: round2(CENTER.lon + 0.003), photoUrl: '/demo/dog_box.png', note: 'Small dog hiding in a cardboard box, fur is wet.', species: 'dog', conditionTags: ['soaked', 'shivering'], urgency: 4, needsKit: ['blanket', 'heat pack'], firstAidNote: 'Move the animal to a dry, sheltered spot and cover it with a blanket. Contact a local vet or rescue group if it stays weak.', assignedPatrolId: 'patrol-1', assignedPatrolName: 'Patrol Team 1 - North', etaMinutes: 6, outcome: 'Warmed and handed to a local rescuer.' }),
    mk({ caseId: 'seed-case-2', status: 'RESOLVED', createdAt: at(300), updatedAt: at(270), acceptedAt: at(293), resolvedAt: at(270), approxLat: round2(CENTER.lat - 0.005), approxLon: round2(CENTER.lon + 0.006), photoUrl: '/demo/kitten_street.png', note: 'Tiny kitten alone near the bus stop, shivering.', species: 'cat', conditionTags: ['newborn', 'shivering'], urgency: 4, needsKit: ['heat pack', 'milk replacer', 'carrier'], firstAidNote: 'Keep the kitten warm and do not feed a cold kitten. Call a vet or an experienced rescuer for newborn care.', assignedPatrolId: 'patrol-2', assignedPatrolName: 'Patrol Team 2 - East', etaMinutes: 5, outcome: 'Taken to a partner vet for a check-up.' }),
    mk({ caseId: 'seed-case-3', status: 'RESOLVED', createdAt: at(420), updatedAt: at(390), acceptedAt: at(414), resolvedAt: at(390), approxLat: round2(CENTER.lat + 0.009), approxLon: round2(CENTER.lon - 0.004), photoUrl: '/demo/bird_ground.png', note: 'Bird sitting on the pavement, one wing looks hurt.', species: 'bird', conditionTags: ['injured'], urgency: 4, needsKit: ['first aid', 'carrier'], firstAidNote: 'Place the bird in a quiet, dark carrier without handling the wing. Contact a wildlife rescuer or vet.', assignedPatrolId: 'patrol-3', assignedPatrolName: 'Patrol Team 3 - Market', etaMinutes: 7, outcome: 'Placed in a safe carrier and handed to a rescuer.' }),
    mk({ caseId: 'seed-case-4', status: 'UNSAFE', createdAt: at(120), updatedAt: at(110), acceptedAt: at(116), approxLat: round2(CENTER.lat - 0.011), approxLon: round2(CENTER.lon + 0.002), photoUrl: '/demo/dog_box.png', note: 'Dog growling near the market entrance.', species: 'dog', conditionTags: ['aggressive'], urgency: 2, needsKit: ['first aid'], firstAidNote: 'Do not approach an aggressive dog. Keep people away and call a trained rescuer.', assignedPatrolId: 'patrol-1', assignedPatrolName: 'Patrol Team 1 - North', etaMinutes: 8, outcome: 'Scene unsafe. Patrol kept a safe distance and informed the coordinator.' }),
    mk({ caseId: 'seed-case-5', status: 'FALSE_REPORT', createdAt: at(240), updatedAt: at(230), approxLat: round2(CENTER.lat + 0.002), approxLon: round2(CENTER.lon + 0.014), note: 'Something moving near the bins, not sure what it is.', species: 'unknown', conditionTags: ['unclear'], urgency: 1, needsKit: [], outcome: 'No animal was found at the location.' }),
    mk({ caseId: 'seed-case-6', status: 'ESCALATED', createdAt: at(40), updatedAt: at(20), approxLat: round2(CENTER.lat - 0.008), approxLon: round2(CENTER.lon - 0.012), photoUrl: '/demo/cow_street.png', note: 'Thin cow standing in the rain near the empty lot, shaking.', species: 'cow', conditionTags: ['soaked', 'thin'], urgency: 4, needsKit: ['blanket', 'straw'], firstAidNote: 'Offer dry bedding and a windbreak only if it is safe to do so. Call a vet or cattle rescue group.', escalationLevel: 2 }),
    mk({ caseId: 'seed-case-7', status: 'TRIAGED', createdAt: at(2), updatedAt: at(2), approxLat: round2(CENTER.lat + 0.007), approxLon: round2(CENTER.lon + 0.008), photoUrl: '/demo/kitten_street.png', note: 'Very small kitten crying under a parked scooter.', species: 'cat', conditionTags: ['newborn'], urgency: 4, needsKit: ['heat pack', 'milk replacer', 'carrier'], firstAidNote: 'Keep the kitten warm and away from wind. Call a vet or rescuer for newborn care.' }),
  ];
  state.seeded = true;
}

export async function adminSeed(): Promise<{ patrols: number; cases: number; simulated: boolean; note: string }> {
  seedState();
  save();
  return {
    patrols: state.patrols.length, cases: state.cases.length, simulated: true,
    note: 'All seeded patrols and cases are simulated demo data. Local triage uses simple rules, not Bedrock.',
  };
}

export async function adminSimulate(): Promise<{ moved: number; simulated: boolean }> {
  let moved = 0;
  for (const patrol of state.patrols) {
    if (!patrol.simulated || !patrol.onShift) continue;
    const target = state.cases.find((c) => c.assignedPatrolId === patrol.patrolId
      && ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE'].includes(c.status) && c.approxLat != null && c.approxLon != null);
    if (!target) continue;
    const [lat, lon] = moveToward(patrol.lat, patrol.lon, target.approxLat as number, target.approxLon as number, 0.3);
    patrol.lat = lat;
    patrol.lon = lon;
    moved += 1;
  }
  save();
  return { moved, simulated: true };
}

export async function adminMorningSummary(): Promise<MorningSummary> {
  const recent = state.cases;
  const total = recent.length;
  const resolved = recent.filter((c) => c.status === 'RESOLVED').length;
  const escalated = recent.filter((c) => c.escalationLevel >= 1 || c.status === 'ESCALATED').length;
  const simulatedCases = recent.filter((c) => c.simulated).length;
  const stats = {
    windowHours: 24, totalCases: total, resolved, escalated,
    escalationRatePct: total ? Math.round((escalated / total) * 1000) / 10 : 0,
    unsafe: recent.filter((c) => c.status === 'UNSAFE').length,
    falseReports: recent.filter((c) => c.status === 'FALSE_REPORT').length,
    avgMinutesToAccept: null, avgMinutesToResolve: null, simulatedCases,
    includesSimulatedData: simulatedCases > 0,
  };
  const result: MorningSummary = {
    generatedAt: nowIso(),
    source: 'fallback',
    simulated: stats.includesSimulatedData,
    stats,
    summary: `Last 24 hours: ${total} cases, ${resolved} resolved, ${escalated} escalated (${stats.escalationRatePct}%). Simulated cases included: ${simulatedCases} of ${total}. Local demo mode uses a rule-based summary. This is first aid dispatch support, not veterinary care.`,
  };
  state.lastMorningSummary = result;
  save();
  return result;
}
