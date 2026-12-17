import { get, ref, runTransaction, update } from 'firebase/database';
import { getRealtimeDb, isFirebaseConfigured } from '@/lib/firebase';
import { generateSeats } from '@/lib/roomService';
import {
  ActiveDraw,
  ControlMode,
  DrawPickEvent,
  DrawSession,
  Participant,
  RoomState,
  Seat,
} from '@/types/room';

const ROOMS_PATH = 'rooms';

export interface LadderRung {
  row: number; // 1 .. rowCount - 1
  col: number; // connects col and col + 1
}

export interface LadderPoint {
  col: number;
  row: number;
}

export interface LadderLayout {
  columnCount: number;
  rowCount: number;
  rungs: LadderRung[];
}

/**
 * Mulberry32 deterministic PRNG so all connected clients replay identical
 * ladder rungs and shuffle order from a shared `seed`.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateSeed(): number {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] || Date.now();
  }
  return Math.floor(Math.random() * 0xffffffff) || Date.now();
}

/**
 * Unbiased Fisher-Yates shuffle returning a new array.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = Math.random
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return result;
}

export function formatSeatShortLabel(
  seat: Pick<Seat, 'tableIndex' | 'seatNumber'>
): string {
  return `T${seat.tableIndex + 1}-${seat.seatNumber}`;
}

export function formatSeatLongLabel(
  seat: Pick<Seat, 'tableIndex' | 'seatNumber'>
): string {
  return `${seat.tableIndex + 1}번 테이블 · ${seat.seatNumber}번 좌석`;
}

/**
 * Generates a valid non-overlapping ladder (no adjacent rungs on the same row).
 */
export function generateLadderLayout(
  columnCount: number,
  seed: number,
  rowCount = 12
): LadderLayout {
  if (columnCount < 2) {
    return { columnCount, rowCount, rungs: [] };
  }

  const rng = createSeededRng(seed);
  const rungs: LadderRung[] = [];
  const gapCounts = new Array<number>(columnCount - 1).fill(0);

  for (let row = 1; row < rowCount; row += 1) {
    let col = 0;
    while (col < columnCount - 1) {
      if (rng() < 0.42) {
        rungs.push({ row, col });
        gapCounts[col] += 1;
        col += 2; // Skip next column to prevent adjacent rungs on same row
      } else {
        col += 1;
      }
    }
  }

  // Ensure every adjacent column pair has at least 1 rung for visual variety
  for (let col = 0; col < columnCount - 1; col += 1) {
    if (gapCounts[col] === 0) {
      for (let attempt = 0; attempt < rowCount; attempt += 1) {
        const candidateRow = 1 + ((col * 3 + attempt) % (rowCount - 1));
        const hasConflict = rungs.some(
          (r) =>
            r.row === candidateRow &&
            (r.col === col || r.col === col - 1 || r.col === col + 1)
        );
        if (!hasConflict) {
          rungs.push({ row: candidateRow, col });
          gapCounts[col] += 1;
          break;
        }
      }
    }
  }

  rungs.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
  return { columnCount, rowCount, rungs };
}

/**
 * Traces the path from `startCol` down through `layout` to the bottom column.
 */
export function traceLadderPath(
  startCol: number,
  layout: LadderLayout
): { endCol: number; points: LadderPoint[] } {
  let currentCol = startCol;
  const points: LadderPoint[] = [{ col: currentCol, row: 0 }];

  for (let row = 1; row < layout.rowCount; row += 1) {
    const rightRung = layout.rungs.find(
      (r) => r.row === row && r.col === currentCol
    );
    const leftRung = layout.rungs.find(
      (r) => r.row === row && r.col === currentCol - 1
    );

    if (rightRung) {
      points.push({ col: currentCol, row });
      currentCol += 1;
      points.push({ col: currentCol, row });
    } else if (leftRung) {
      points.push({ col: currentCol, row });
      currentCol -= 1;
      points.push({ col: currentCol, row });
    }
  }

  points.push({ col: currentCol, row: layout.rowCount });
  return { endCol: currentCol, points };
}

/**
 * Computes bottom-row seat order so that tracing column `i` in `layout`
 * lands exactly on `assignments[participants[i].id]`.
 */
export function buildLadderSeatOrderForAssignments(
  participants: Participant[],
  assignments: Record<string, string>,
  seed: number
): string[] {
  const layout = generateLadderLayout(participants.length, seed);
  const bottomOrder = new Array<string>(participants.length).fill('');

  participants.forEach((participant, startCol) => {
    const { endCol } = traceLadderPath(startCol, layout);
    bottomOrder[endCol] = assignments[participant.id] ?? '';
  });

  return bottomOrder;
}

/**
 * Formats the KakaoTalk-friendly summary text for sharing.
 */
export function buildSeatSummaryText(room: RoomState): string {
  const participantMap = new Map<string, string>();
  for (const p of room.participants) {
    participantMap.set(p.id, p.name);
  }

  const lines: string[] = [`[${room.title || '부서 회식'} 자리 배치 결과]`];

  for (let tableIndex = 0; tableIndex < room.tableCount; tableIndex += 1) {
    const tableSeats = room.seats
      .filter((s) => s.tableIndex === tableIndex)
      .sort((a, b) => a.seatNumber - b.seatNumber);

    const names = tableSeats
      .map((s) => (s.occupantId ? participantMap.get(s.occupantId) : null))
      .filter((name): name is string => Boolean(name));

    lines.push(
      `- ${tableIndex + 1}번 테이블: ${
        names.length > 0 ? names.join(', ') : '(빈 테이블)'
      }`
    );
  }

  return lines.join('\n');
}

function requireDb() {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase 환경 변수가 설정되지 않았습니다.');
  }
  const db = getRealtimeDb();
  if (!db) {
    throw new Error('Firebase Realtime Database에 연결할 수 없습니다.');
  }
  return db;
}

interface RawRoom {
  id: string;
  hostToken: string;
  status: 'waiting' | 'drawing' | 'completed';
  controlMode: ControlMode;
  drawMethod: 'ladder' | 'ball' | 'roulette';
  tableLayout: 'circle' | 'rect';
  tableCount: number;
  participants?: Record<string, Participant> | Participant[] | null;
  seats?: Record<string, Seat> | Seat[] | null;
  drawSession?: DrawSession | null;
  activeDraw?: ActiveDraw | null;
}

function normalizeParticipantsList(
  raw: RawRoom['participants']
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

function normalizeSeatsList(
  raw: RawRoom['seats'],
  participantCount: number,
  tableCount: number
): Seat[] {
  if (!raw) return generateSeats(participantCount, tableCount);
  const list = Array.isArray(raw) ? raw.filter(Boolean) : Object.values(raw);
  if (list.length === 0) return generateSeats(participantCount, tableCount);
  return list.map((s) => ({
    id: s.id,
    tableIndex: s.tableIndex,
    seatNumber: s.seatNumber,
    occupantId: s.occupantId ?? null,
  }));
}

function toParticipantRecord(
  participants: Participant[]
): Record<string, Participant> {
  const rec: Record<string, Participant> = {};
  for (const p of participants) {
    rec[p.id] = p;
  }
  return rec;
}

/**
 * Host Batch Draw:
 * Computes a fair Fisher-Yates 1:1 mapping for all participants and writes the
 * final mapping + synchronized `drawSession` seed to Firebase RTDB so every
 * connected client replays the same animation and reveals the same result.
 */
export async function startHostBatchDraw(
  roomId: string,
  hostToken: string
): Promise<DrawSession> {
  if (!hostToken) {
    throw new Error('방장 권한이 없습니다.');
  }
  const db = requireDb();
  const roomRef = ref(db, `${ROOMS_PATH}/${roomId}`);
  const snap = await get(roomRef);

  if (!snap.exists()) {
    throw new Error('존재하지 않는 방입니다.');
  }

  const raw = snap.val() as RawRoom;
  if (raw.hostToken !== hostToken) {
    throw new Error('방장 권한이 일치하지 않습니다.');
  }

  const participants = normalizeParticipantsList(raw.participants);
  if (participants.length === 0) {
    throw new Error('추첨할 참가자를 먼저 등록해 주세요.');
  }

  const freshSeats = generateSeats(participants.length, raw.tableCount || 2);
  const seed = generateSeed();
  const rng = createSeededRng(seed);
  const shuffledSeats = fisherYatesShuffle(freshSeats, rng);

  const assignments: Record<string, string> = {};
  const seatOccupantMap = new Map<string, string>();

  participants.forEach((participant, index) => {
    const seat = shuffledSeats[index];
    if (seat) {
      assignments[participant.id] = seat.id;
      seatOccupantMap.set(seat.id, participant.id);
    }
  });

  const nextParticipants = participants.map((p) => ({
    ...p,
    assignedSeatId: assignments[p.id] ?? null,
  }));

  const nextSeats = freshSeats.map((s) => ({
    ...s,
    occupantId: seatOccupantMap.get(s.id) ?? null,
  }));

  const ladderSeatOrder = buildLadderSeatOrderForAssignments(
    nextParticipants,
    assignments,
    seed
  );

  const drawSession: DrawSession = {
    seed,
    startedAt: Date.now(),
    method: raw.drawMethod || 'ladder',
    assignments,
    ladderSeatOrder,
    lastPick: null,
  };

  await update(roomRef, {
    participants: toParticipantRecord(nextParticipants),
    seats: nextSeats,
    drawSession,
    activeDraw: null,
    status: 'drawing',
  });

  return drawSession;
}

/**
 * Transitions the room from `drawing` to `completed` (host-verified).
 */
export async function completeDrawSession(
  roomId: string,
  hostToken: string
): Promise<void> {
  if (!hostToken) {
    throw new Error('방장 권한이 없습니다.');
  }
  const db = requireDb();
  const roomRef = ref(db, `${ROOMS_PATH}/${roomId}`);
  const snap = await get(roomRef);
  if (!snap.exists()) {
    throw new Error('존재하지 않는 방입니다.');
  }
  const raw = snap.val() as RawRoom;
  if (raw.hostToken !== hostToken) {
    throw new Error('방장 권한이 일치하지 않습니다.');
  }
  await update(roomRef, { status: 'completed' });
}

/**
 * Host starts `self_pick` mode so each participant can pick their own seat
 * concurrently via `pickSeatTransaction`.
 */
export async function startSelfPickDraw(
  roomId: string,
  hostToken: string
): Promise<DrawSession> {
  if (!hostToken) {
    throw new Error('방장 권한이 없습니다.');
  }
  const db = requireDb();
  const roomRef = ref(db, `${ROOMS_PATH}/${roomId}`);
  const snap = await get(roomRef);

  if (!snap.exists()) {
    throw new Error('존재하지 않는 방입니다.');
  }

  const raw = snap.val() as RawRoom;
  if (raw.hostToken !== hostToken) {
    throw new Error('방장 권한이 일치하지 않습니다.');
  }

  const participants = normalizeParticipantsList(raw.participants);
  if (participants.length === 0) {
    throw new Error('추첨할 참가자를 먼저 등록해 주세요.');
  }

  const freshSeats = generateSeats(participants.length, raw.tableCount || 2);
  const seed = generateSeed();
  const rng = createSeededRng(seed);
  const shuffledSeats = fisherYatesShuffle(freshSeats, rng);
  const ladderSeatOrder = shuffledSeats
    .slice(0, participants.length)
    .map((s) => s.id);

  const nextParticipants = participants.map((p) => ({
    ...p,
    assignedSeatId: null,
  }));

  const drawSession: DrawSession = {
    seed,
    startedAt: Date.now(),
    method: raw.drawMethod || 'ladder',
    ladderSeatOrder,
    lastPick: null,
  };

  await update(roomRef, {
    participants: toParticipantRecord(nextParticipants),
    seats: freshSeats,
    drawSession,
    status: 'drawing',
  });

  return drawSession;
}

/**
 * Atomic Firebase Realtime Database transaction for `self_pick` mode.
 * Prevents duplicate seat assignment even when multiple participants tap
 * simultaneously.
 */
export async function pickSeatTransaction(
  roomId: string,
  participantId: string,
  preferredSeatId?: string
): Promise<{ seat: Seat; alreadyAssigned: boolean; completedAll: boolean }> {
  const db = requireDb();
  const roomRef = ref(db, `${ROOMS_PATH}/${roomId}`);

  let assignedSeat: Seat | null = null;
  let alreadyAssigned = false;
  let completedAll = false;
  let txErrorMessage: string | null = null;

  const result = await runTransaction(roomRef, (currentData: RawRoom | null) => {
    if (!currentData) {
      return currentData;
    }

    const participants = normalizeParticipantsList(currentData.participants);
    const seats = normalizeSeatsList(
      currentData.seats,
      participants.length,
      currentData.tableCount || 2
    );

    const targetParticipant = participants.find((p) => p.id === participantId);
    if (!targetParticipant) {
      txErrorMessage = '참가자 정보를 찾을 수 없습니다.';
      return; // abort transaction
    }

    // Already assigned — return existing seat safely
    if (targetParticipant.assignedSeatId) {
      const existingSeat = seats.find(
        (s) => s.id === targetParticipant.assignedSeatId
      );
      if (existingSeat) {
        assignedSeat = existingSeat;
        alreadyAssigned = true;
      }
      return; // abort without modifying DB
    }

    const availableSeats = seats.filter((s) => !s.occupantId);
    if (availableSeats.length === 0) {
      txErrorMessage = '남은 좌석이 없습니다.';
      return; // abort transaction
    }

    let chosenSeat: Seat | undefined;
    if (preferredSeatId) {
      chosenSeat = availableSeats.find((s) => s.id === preferredSeatId);
    }
    if (!chosenSeat) {
      const randomIndex = Math.floor(Math.random() * availableSeats.length);
      chosenSeat = availableSeats[randomIndex];
    }

    const updatedParticipants = participants.map((p) =>
      p.id === participantId ? { ...p, assignedSeatId: chosenSeat.id } : p
    );

    const updatedSeats = seats.map((s) =>
      s.id === chosenSeat.id ? { ...s, occupantId: participantId } : s
    );

    const allAssigned = updatedParticipants.every((p) =>
      Boolean(p.assignedSeatId)
    );

    assignedSeat = { ...chosenSeat, occupantId: participantId };
    completedAll = allAssigned;

    const lastPick: DrawPickEvent = {
      participantId,
      participantName: targetParticipant.name,
      seatId: chosenSeat.id,
      pickedAt: Date.now(),
    };

    return {
      ...currentData,
      participants: toParticipantRecord(updatedParticipants),
      seats: updatedSeats,
      status: allAssigned ? 'completed' : 'drawing',
      drawSession: {
        ...(currentData.drawSession ?? {
          seed: generateSeed(),
          startedAt: Date.now(),
          method: currentData.drawMethod || 'ladder',
        }),
        lastPick,
      },
    };
  });

  if (alreadyAssigned && assignedSeat) {
    return {
      seat: assignedSeat,
      alreadyAssigned: true,
      completedAll: false,
    };
  }

  if (txErrorMessage) {
    throw new Error(txErrorMessage);
  }

  if (!result.committed || !assignedSeat) {
    throw new Error('좌석 배정에 실패했습니다. 다시 시도해 주세요.');
  }

  return {
    seat: assignedSeat,
    alreadyAssigned: false,
    completedAll,
  };
}

/**
 * Host Sequential Draw:
 * Verifies `hostToken` and atomically assigns 1 random unassigned seat to the
 * specified `participantId` via Firebase `runTransaction`. Records `activeDraw`
 * so all connected clients replay the exact same game animation simultaneously.
 */
export async function pickSeatForParticipantByHost(
  roomId: string,
  hostToken: string,
  participantId: string
): Promise<{
  seat: Seat;
  participantName: string;
  completedAll: boolean;
  activeDraw: ActiveDraw;
}> {
  if (!hostToken || hostToken.trim().length === 0) {
    throw new Error('방장 권한이 없습니다.');
  }

  const db = requireDb();
  const roomRef = ref(db, `${ROOMS_PATH}/${roomId}`);

  let assignedSeat: Seat | null = null;
  let assignedName = '';
  let completedAll = false;
  let createdActiveDraw: ActiveDraw | null = null;
  let txErrorMessage: string | null = null;

  const result = await runTransaction(roomRef, (currentData: RawRoom | null) => {
    if (!currentData) {
      return currentData;
    }

    if (currentData.hostToken !== hostToken) {
      txErrorMessage = '방장 권한이 일치하지 않습니다.';
      return;
    }

    const participants = normalizeParticipantsList(currentData.participants);
    const seats = normalizeSeatsList(
      currentData.seats,
      participants.length,
      currentData.tableCount || 2
    );

    const targetParticipant = participants.find((p) => p.id === participantId);
    if (!targetParticipant) {
      txErrorMessage = '선택한 참가자를 찾을 수 없습니다.';
      return;
    }

    if (targetParticipant.assignedSeatId) {
      txErrorMessage = `${targetParticipant.name}님은 이미 좌석이 배정되었습니다.`;
      return;
    }

    const availableSeats = seats.filter((s) => !s.occupantId);
    if (availableSeats.length === 0) {
      txErrorMessage = '남은 좌석이 없습니다.';
      return;
    }

    const seed = generateSeed();
    const rng = createSeededRng(seed);
    const chosenSeat = fisherYatesShuffle(availableSeats, rng)[0];

    const updatedParticipants = participants.map((p) =>
      p.id === participantId ? { ...p, assignedSeatId: chosenSeat.id } : p
    );

    const updatedSeats = seats.map((s) =>
      s.id === chosenSeat.id ? { ...s, occupantId: participantId } : s
    );

    const allAssigned = updatedParticipants.every((p) =>
      Boolean(p.assignedSeatId)
    );

    const activeDraw: ActiveDraw = {
      participantId: targetParticipant.id,
      participantName: targetParticipant.name,
      seatId: chosenSeat.id,
      method: currentData.drawMethod || 'ladder',
      seed,
      triggeredAt: Date.now(),
    };

    assignedSeat = { ...chosenSeat, occupantId: participantId };
    assignedName = targetParticipant.name;
    completedAll = allAssigned;
    createdActiveDraw = activeDraw;

    return {
      ...currentData,
      participants: toParticipantRecord(updatedParticipants),
      seats: updatedSeats,
      status: allAssigned ? 'completed' : 'drawing',
      activeDraw,
    };
  });

  if (txErrorMessage) {
    throw new Error(txErrorMessage);
  }

  if (!result.committed || !assignedSeat || !createdActiveDraw) {
    throw new Error('순차 추첨 배정에 실패했습니다. 다시 시도해 주세요.');
  }

  return {
    seat: assignedSeat,
    participantName: assignedName,
    completedAll,
    activeDraw: createdActiveDraw,
  };
}
