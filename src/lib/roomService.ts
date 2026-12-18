import { get, goOnline, onValue, ref, set, update } from 'firebase/database';
import { getRealtimeDb, isFirebaseConfigured } from '@/lib/firebase';
import {
  ActiveDraw,
  ControlMode,
  DrawMethod,
  DrawSession,
  Participant,
  RoomState,
  RoomStatus,
  Seat,
  TableLayout,
} from '@/types/room';

const ROOMS_PATH = 'rooms';
const MIN_TABLE_COUNT = 1;
const MAX_TABLE_COUNT = 10;
const ROOM_ID_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const HOST_TOKEN_STORAGE_PREFIX = 'teamseat_host_token_';
const SELF_PARTICIPANT_STORAGE_PREFIX = 'teamseat_self_participant_';

function requireDb() {
  if (!isFirebaseConfigured) {
    throw new Error(
      'Firebase 환경 변수가 설정되지 않았습니다. .env.local 파일을 확인해 주세요.'
    );
  }
  const db = getRealtimeDb();
  if (!db) {
    throw new Error(
      'Firebase Realtime Database에 연결할 수 없습니다. 환경 변수 값을 확인해 주세요.'
    );
  }
  return db;
}

export function generateRoomId(length = 6): string {
  let id = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      id += ROOM_ID_ALPHABET[bytes[i] % ROOM_ID_ALPHABET.length];
    }
    return id;
  }
  for (let i = 0; i < length; i += 1) {
    id += ROOM_ID_ALPHABET[Math.floor(Math.random() * ROOM_ID_ALPHABET.length)];
  }
  return id;
}

export function generateToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function generateParticipantId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `p_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function clampTableCount(count: number): number {
  if (!Number.isFinite(count)) return MIN_TABLE_COUNT;
  return Math.max(MIN_TABLE_COUNT, Math.min(MAX_TABLE_COUNT, Math.round(count)));
}

/**
 * Generates seats evenly distributed across `tableCount` tables.
 * Even when `tableCount > participantCount`, each table gets at least 1 seat
 * so empty tables/seats render naturally and remain assignable.
 */
export function generateSeats(
  participantCount: number,
  tableCount: number
): Seat[] {
  const safeTableCount = clampTableCount(tableCount);
  const totalSeats = Math.max(participantCount, safeTableCount);
  const basePerTable = Math.floor(totalSeats / safeTableCount);
  const remainder = totalSeats % safeTableCount;

  const seats: Seat[] = [];
  for (let tableIndex = 0; tableIndex < safeTableCount; tableIndex += 1) {
    const seatsInThisTable = basePerTable + (tableIndex < remainder ? 1 : 0);
    for (let seatNumber = 1; seatNumber <= seatsInThisTable; seatNumber += 1) {
      seats.push({
        id: `T${tableIndex + 1}-S${seatNumber}`,
        tableIndex,
        seatNumber,
        occupantId: null,
      });
    }
  }
  return seats;
}

/**
 * Resolves duplicate participant names by appending incrementing numbers (e.g., 김철수2, 김철수3).
 */
export function resolveUniqueName(
  rawName: string,
  existingNames: string[]
): { finalName: string; wasRenamed: boolean } {
  const trimmed = rawName.trim();
  const normalizedExisting = new Set(existingNames.map((n) => n.trim()));

  if (!normalizedExisting.has(trimmed)) {
    return { finalName: trimmed, wasRenamed: false };
  }

  let suffix = 2;
  while (normalizedExisting.has(`${trimmed}${suffix}`)) {
    suffix += 1;
  }
  return { finalName: `${trimmed}${suffix}`, wasRenamed: true };
}

/**
 * Parses raw text (comma, newline, or semicolon separated) into cleaned names.
 */
export function parseBulkNames(rawInput: string): string[] {
  return rawInput
    .split(/[\n\r,;]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

// LocalStorage helpers (safe for SSR and restricted in-app browsers)
export function saveHostToken(roomId: string, token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${HOST_TOKEN_STORAGE_PREFIX}${roomId}`, token);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function getStoredHostToken(roomId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(`${HOST_TOKEN_STORAGE_PREFIX}${roomId}`);
  } catch {
    return null;
  }
}

export function saveSelfParticipantId(roomId: string, participantId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${SELF_PARTICIPANT_STORAGE_PREFIX}${roomId}`,
      participantId
    );
  } catch {
    // Ignore storage errors
  }
}

export function getStoredSelfParticipantId(roomId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(
      `${SELF_PARTICIPANT_STORAGE_PREFIX}${roomId}`
    );
  } catch {
    return null;
  }
}

interface RawFirebaseRoom {
  id: string;
  title: string;
  hostToken: string;
  allowEveryoneControl?: boolean;
  status: RoomStatus;
  controlMode: ControlMode;
  drawMethod: DrawMethod;
  tableLayout: TableLayout;
  tableCount: number;
  participants?: Record<string, Participant> | Participant[] | null;
  seats?: Record<string, Seat> | Seat[] | null;
  drawSession?: DrawSession | null;
  activeDraw?: ActiveDraw | null;
  createdAt: number;
}

function normalizeParticipants(
  raw: RawFirebaseRoom['participants']
): Participant[] {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw.filter(Boolean) : Object.values(raw);
  return list
    .filter((p): p is Participant => Boolean(p && p.id && p.name))
    .map((p) => ({
      id: p.id,
      name: p.name,
      assignedSeatId: p.assignedSeatId ?? null,
      joinedAt: typeof p.joinedAt === 'number' ? p.joinedAt : 0,
    }))
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

function normalizeSeats(
  raw: RawFirebaseRoom['seats'],
  participantCount: number,
  tableCount: number
): Seat[] {
  if (!raw) {
    return generateSeats(participantCount, tableCount);
  }
  const list = Array.isArray(raw) ? raw.filter(Boolean) : Object.values(raw);
  if (list.length === 0) {
    return generateSeats(participantCount, tableCount);
  }
  return list.map((s) => ({
    id: s.id,
    tableIndex: s.tableIndex,
    seatNumber: s.seatNumber,
    occupantId: s.occupantId ?? null,
  }));
}

function normalizeRoomState(raw: RawFirebaseRoom): RoomState {
  const tableCount = clampTableCount(raw.tableCount ?? 2);
  const participants = normalizeParticipants(raw.participants);
  const seats = normalizeSeats(raw.seats, participants.length, tableCount);

  return {
    id: raw.id,
    title: raw.title || '부서 회식 자리배치',
    hostToken: raw.hostToken,
    allowEveryoneControl: Boolean(raw.allowEveryoneControl),
    status: raw.status || 'waiting',
    controlMode: raw.controlMode || 'host_batch',
    drawMethod: raw.drawMethod || 'ladder',
    tableLayout: raw.tableLayout || 'rect',
    tableCount,
    participants,
    seats,
    drawSession: raw.drawSession ?? null,
    activeDraw: raw.activeDraw ?? null,
    createdAt: raw.createdAt || Date.now(),
  };
}

function participantsToRecord(
  participants: Participant[]
): Record<string, Participant> {
  const record: Record<string, Participant> = {};
  for (const p of participants) {
    record[p.id] = p;
  }
  return record;
}

/**
 * Verifies that the caller can control the room:
 * - Either holds the matching `hostToken`, OR
 * - `room.allowEveryoneControl` is enabled (unless `requireStrictHost` is true).
 */
async function verifyHostPermission(
  roomId: string,
  hostToken: string | null | undefined,
  options?: { requireStrictHost?: boolean }
): Promise<RoomState> {
  const db = requireDb();
  const roomRef = ref(db, `${ROOMS_PATH}/${roomId}`);
  const snapshot = await get(roomRef);

  if (!snapshot.exists()) {
    throw new Error('존재하지 않는 방입니다.');
  }

  const room = normalizeRoomState(snapshot.val() as RawFirebaseRoom);
  const isStrictHost = Boolean(hostToken && room.hostToken === hostToken);

  if (options?.requireStrictHost) {
    if (!isStrictHost) {
      throw new Error('원래 방장만 권한 설정을 변경할 수 있습니다.');
    }
    return room;
  }

  if (!isStrictHost && !room.allowEveryoneControl) {
    throw new Error('방장 권한이 없습니다.');
  }
  return room;
}

/**
 * Forces Firebase Realtime Database client to reconnect (helpful after mobile
 * or KakaoTalk in-app browser backgrounding suspends WebSockets).
 */
export function forceReconnectDb(): void {
  const db = getRealtimeDb();
  if (!db) return;
  try {
    goOnline(db);
  } catch {
    // Ignore reconnect errors
  }
}

/**
 * Fetches the latest room snapshot directly from Firebase RTDB.
 */
export async function fetchRoomSnapshot(
  roomId: string
): Promise<RoomState | null> {
  const db = requireDb();
  const snapshot = await get(ref(db, `${ROOMS_PATH}/${roomId}`));
  if (!snapshot.exists()) {
    return null;
  }
  return normalizeRoomState(snapshot.val() as RawFirebaseRoom);
}

/**
 * Subscribes to Firebase Realtime Database `.info/connected` state.
 */
export function subscribeToConnectionState(
  onChange: (connected: boolean) => void
): () => void {
  if (!isFirebaseConfigured) {
    onChange(false);
    return () => {};
  }
  const db = getRealtimeDb();
  if (!db) {
    onChange(false);
    return () => {};
  }
  const connectedRef = ref(db, '.info/connected');
  return onValue(connectedRef, (snap) => {
    onChange(snap.val() === true);
  });
}

export async function createRoom(
  title: string
): Promise<{ roomId: string; hostToken: string }> {
  const db = requireDb();
  const cleanTitle = title.trim() || '우리 팀 회식 자리배치';

  // Ensure roomId uniqueness (up to 5 attempts)
  let roomId = generateRoomId();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await get(ref(db, `${ROOMS_PATH}/${roomId}`));
    if (!existing.exists()) break;
    roomId = generateRoomId();
  }

  const hostToken = generateToken();
  const initialTableCount = 2;
  const initialSeats = generateSeats(0, initialTableCount);

  const payload: RawFirebaseRoom = {
    id: roomId,
    title: cleanTitle,
    hostToken,
    allowEveryoneControl: false,
    status: 'waiting',
    controlMode: 'host_batch',
    drawMethod: 'ladder',
    tableLayout: 'rect',
    tableCount: initialTableCount,
    participants: {},
    seats: initialSeats,
    createdAt: Date.now(),
  };

  await set(ref(db, `${ROOMS_PATH}/${roomId}`), payload);
  saveHostToken(roomId, hostToken);

  return { roomId, hostToken };
}

export function subscribeToRoom(
  roomId: string,
  onData: (room: RoomState | null) => void,
  onError?: (error: Error) => void
): () => void {
  if (!isFirebaseConfigured) {
    onError?.(
      new Error(
        'Firebase 환경 변수가 설정되지 않았습니다. .env.local 파일을 확인해 주세요.'
      )
    );
    return () => {};
  }

  const db = getRealtimeDb();
  if (!db) {
    onError?.(new Error('Firebase Realtime Database 초기화에 실패했습니다.'));
    return () => {};
  }

  const roomRef = ref(db, `${ROOMS_PATH}/${roomId}`);
  const unsubscribe = onValue(
    roomRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      const raw = snapshot.val() as RawFirebaseRoom;
      onData(normalizeRoomState(raw));
    },
    (error) => {
      onError?.(
        error instanceof Error
          ? error
          : new Error('실시간 방 정보를 불러오지 못했습니다.')
      );
    }
  );

  return unsubscribe;
}

export async function addParticipant(
  roomId: string,
  hostToken: string | null,
  rawName: string
): Promise<{ participant: Participant; wasRenamed: boolean }> {
  const trimmed = rawName.trim();
  if (!trimmed) {
    throw new Error('참가자 이름을 입력해 주세요.');
  }

  const room = await verifyHostPermission(roomId, hostToken);
  const existingNames = room.participants.map((p) => p.name);
  const { finalName, wasRenamed } = resolveUniqueName(trimmed, existingNames);

  const newParticipant: Participant = {
    id: generateParticipantId(),
    name: finalName,
    assignedSeatId: null,
    joinedAt: Date.now(),
  };

  const nextParticipants = [
    ...room.participants.map((p) => ({ ...p, assignedSeatId: null })),
    newParticipant,
  ];
  const nextSeats = generateSeats(nextParticipants.length, room.tableCount);

  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), {
    participants: participantsToRecord(nextParticipants),
    seats: nextSeats,
    status: 'waiting',
  });

  return { participant: newParticipant, wasRenamed };
}

export async function addParticipantsBulk(
  roomId: string,
  hostToken: string | null,
  rawInput: string
): Promise<{
  added: Participant[];
  renamedNames: Array<{ original: string; resolved: string }>;
}> {
  const parsedNames = parseBulkNames(rawInput);
  if (parsedNames.length === 0) {
    throw new Error('등록할 이름을 입력해 주세요. (쉼표 또는 줄바꿈 구분)');
  }

  const room = await verifyHostPermission(roomId, hostToken);
  const existingNames = room.participants.map((p) => p.name);
  const baseTime = Date.now();

  const added: Participant[] = [];
  const renamedNames: Array<{ original: string; resolved: string }> = [];

  parsedNames.forEach((rawName, index) => {
    const { finalName, wasRenamed } = resolveUniqueName(rawName, existingNames);
    existingNames.push(finalName);

    if (wasRenamed) {
      renamedNames.push({ original: rawName, resolved: finalName });
    }

    added.push({
      id: generateParticipantId(),
      name: finalName,
      assignedSeatId: null,
      joinedAt: baseTime + index,
    });
  });

  const nextParticipants = [
    ...room.participants.map((p) => ({ ...p, assignedSeatId: null })),
    ...added,
  ];
  const nextSeats = generateSeats(nextParticipants.length, room.tableCount);

  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), {
    participants: participantsToRecord(nextParticipants),
    seats: nextSeats,
    status: 'waiting',
  });

  return { added, renamedNames };
}

export async function updateParticipantName(
  roomId: string,
  hostToken: string | null,
  participantId: string,
  rawNewName: string
): Promise<{ finalName: string; wasRenamed: boolean }> {
  const trimmed = rawNewName.trim();
  if (!trimmed) {
    throw new Error('이름은 비워둘 수 없습니다.');
  }

  const room = await verifyHostPermission(roomId, hostToken);
  const target = room.participants.find((p) => p.id === participantId);
  if (!target) {
    throw new Error('해당 참가자를 찾을 수 없습니다.');
  }

  const otherNames = room.participants
    .filter((p) => p.id !== participantId)
    .map((p) => p.name);
  const { finalName, wasRenamed } = resolveUniqueName(trimmed, otherNames);

  const db = requireDb();
  await update(
    ref(db, `${ROOMS_PATH}/${roomId}/participants/${participantId}`),
    { name: finalName }
  );

  return { finalName, wasRenamed };
}

export async function removeParticipant(
  roomId: string,
  hostToken: string | null,
  participantId: string
): Promise<void> {
  const room = await verifyHostPermission(roomId, hostToken);
  const nextParticipants = room.participants
    .filter((p) => p.id !== participantId)
    .map((p) => ({ ...p, assignedSeatId: null }));
  const nextSeats = generateSeats(nextParticipants.length, room.tableCount);

  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), {
    participants:
      nextParticipants.length > 0 ? participantsToRecord(nextParticipants) : null,
    seats: nextSeats,
    drawSession: null,
    activeDraw: null,
    status: 'waiting',
  });
}

export async function updateTableSettings(
  roomId: string,
  hostToken: string | null,
  settings: { tableLayout?: TableLayout; tableCount?: number }
): Promise<void> {
  const room = await verifyHostPermission(roomId, hostToken);
  const nextLayout = settings.tableLayout ?? room.tableLayout;
  const nextCount =
    settings.tableCount !== undefined
      ? clampTableCount(settings.tableCount)
      : room.tableCount;

  const nextParticipants = room.participants.map((p) => ({
    ...p,
    assignedSeatId: null,
  }));
  const nextSeats = generateSeats(nextParticipants.length, nextCount);

  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), {
    tableLayout: nextLayout,
    tableCount: nextCount,
    participants:
      nextParticipants.length > 0 ? participantsToRecord(nextParticipants) : null,
    seats: nextSeats,
    status: 'waiting',
  });
}

export async function updateDrawSettings(
  roomId: string,
  hostToken: string | null,
  settings: { controlMode?: ControlMode; drawMethod?: DrawMethod }
): Promise<void> {
  const room = await verifyHostPermission(roomId, hostToken);
  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), {
    controlMode: settings.controlMode ?? room.controlMode,
    drawMethod: settings.drawMethod ?? room.drawMethod,
  });
}

export async function updateRoomTitle(
  roomId: string,
  hostToken: string | null,
  title: string
): Promise<void> {
  await verifyHostPermission(roomId, hostToken);
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    throw new Error('방 제목을 입력해 주세요.');
  }
  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), {
    title: cleanTitle,
  });
}

export async function updateRoomStatus(
  roomId: string,
  hostToken: string | null,
  status: RoomStatus
): Promise<void> {
  await verifyHostPermission(roomId, hostToken);
  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), { status });
}

export async function updateAllowEveryoneControl(
  roomId: string,
  hostToken: string,
  allowEveryoneControl: boolean
): Promise<void> {
  await verifyHostPermission(roomId, hostToken, { requireStrictHost: true });
  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), {
    allowEveryoneControl,
  });
}

export async function resetSeatAssignments(
  roomId: string,
  hostToken: string | null
): Promise<void> {
  const room = await verifyHostPermission(roomId, hostToken);
  const nextParticipants = room.participants.map((p) => ({
    ...p,
    assignedSeatId: null,
  }));
  const nextSeats = generateSeats(nextParticipants.length, room.tableCount);

  const db = requireDb();
  await update(ref(db, `${ROOMS_PATH}/${roomId}`), {
    participants:
      nextParticipants.length > 0 ? participantsToRecord(nextParticipants) : null,
    seats: nextSeats,
    drawSession: null,
    activeDraw: null,
    status: 'waiting',
  });
}
