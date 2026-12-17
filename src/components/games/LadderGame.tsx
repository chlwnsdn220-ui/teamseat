'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  Loader2,
  Play,
  Sparkles,
} from 'lucide-react';
import {
  completeDrawSession,
  formatSeatLongLabel,
  formatSeatShortLabel,
  generateLadderLayout,
  pickSeatTransaction,
  startHostBatchDraw,
  startSelfPickDraw,
  traceLadderPath,
} from '@/lib/drawEngine';
import { RoomState, Seat } from '@/types/room';

interface SequentialAnimationState {
  isAnimating: boolean;
  pendingSeatId: string | null;
  revealedSeatId: string | null;
  triggeredAt: number | null;
}

interface LadderGameProps {
  room: RoomState;
  isHost: boolean;
  hostToken: string | null;
  selectedSelfId: string | null;
  onSequentialStateChange?: (state: SequentialAnimationState) => void;
}

const COL_WIDTH = 86;
const LADDER_HEIGHT = 270;
const TOP_PADDING = 16;
const BOTTOM_PADDING = 16;

export default function LadderGame({
  room,
  isHost,
  hostToken,
  selectedSelfId,
  onSequentialStateChange,
}: LadderGameProps) {
  const [activeParticipantId, setActiveParticipantId] = useState<string | null>(
    null
  );
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [isAnimating, setIsAnimating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selfPickedSeat, setSelfPickedSeat] = useState<Seat | null>(null);

  const participants = room.participants;
  const colCount = participants.length;
  const seed =
    room.controlMode === 'host_sequential' && room.activeDraw
      ? room.activeDraw.seed
      : room.drawSession?.seed ?? 202601;

  const seatById = useMemo(() => {
    const map = new Map<string, Seat>();
    for (const s of room.seats) {
      map.set(s.id, s);
    }
    return map;
  }, [room.seats]);

  const ladderLayout = useMemo(
    () => generateLadderLayout(colCount, seed, 12),
    [colCount, seed]
  );

  // Precompute trace paths for each column
  const traces = useMemo(() => {
    return participants.map((_, colIdx) =>
      traceLadderPath(colIdx, ladderLayout)
    );
  }, [participants, ladderLayout]);

  // Bottom seat IDs aligned with column indices 0..colCount-1
  const bottomSeatIds = useMemo(() => {
    if (
      room.controlMode === 'host_sequential' &&
      room.activeDraw &&
      colCount > 0
    ) {
      const targetCol = participants.findIndex(
        (p) => p.id === room.activeDraw?.participantId
      );
      const targetEndCol =
        targetCol >= 0 ? traces[targetCol]?.endCol ?? 0 : 0;
      const otherSeats = room.seats
        .filter((s) => s.id !== room.activeDraw?.seatId)
        .map((s) => s.id);
      const ordered = new Array<string>(colCount).fill('');
      ordered[targetEndCol] = room.activeDraw.seatId;
      let cursor = 0;
      for (let i = 0; i < colCount; i += 1) {
        if (!ordered[i]) {
          ordered[i] = otherSeats[cursor] ?? '';
          cursor += 1;
        }
      }
      return ordered;
    }

    const fromSession = room.drawSession?.ladderSeatOrder;
    if (fromSession && fromSession.length === colCount) {
      return fromSession;
    }
    return room.seats.slice(0, colCount).map((s) => s.id);
  }, [
    room.controlMode,
    room.activeDraw,
    room.drawSession?.ladderSeatOrder,
    room.seats,
    colCount,
    participants,
    traces,
  ]);

  // Reset local animation state when returning to waiting
  useEffect(() => {
    if (room.status === 'waiting') {
      setActiveParticipantId(null);
      setRevealedIds(new Set());
      setIsAnimating(false);
      setSelfPickedSeat(null);
      setErrorMsg(null);
    }
  }, [room.status]);

  // Synchronized batch animation playback when host triggers host_batch draw
  useEffect(() => {
    if (
      room.controlMode !== 'host_batch' ||
      room.status !== 'drawing' ||
      !room.drawSession?.startedAt ||
      participants.length === 0
    ) {
      return;
    }

    let cancelled = false;
    setIsAnimating(true);
    setRevealedIds(new Set());

    const stepDelayMs = Math.max(
      180,
      Math.min(480, Math.floor(2600 / participants.length))
    );
    const timers: number[] = [];

    participants.forEach((p, idx) => {
      const t = window.setTimeout(() => {
        if (cancelled) return;
        setActiveParticipantId(p.id);
        setRevealedIds((prev) => {
          const next = new Set(prev);
          next.add(p.id);
          return next;
        });
      }, idx * stepDelayMs);
      timers.push(t);
    });

    const finishTimer = window.setTimeout(() => {
      if (cancelled) return;
      setIsAnimating(false);
      if (isHost && hostToken) {
        completeDrawSession(room.id, hostToken).catch(() => {
          // Ignore if already completed
        });
      }
    }, participants.length * stepDelayMs + 700);
    timers.push(finishTimer);

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [
    room.controlMode,
    room.status,
    room.drawSession?.startedAt,
    room.id,
    participants,
    isHost,
    hostToken,
  ]);

  // Synchronized host_sequential playback when host clicks a single participant
  useEffect(() => {
    if (room.controlMode !== 'host_sequential' || !room.activeDraw) {
      return;
    }

    const { participantId, seatId, triggeredAt } = room.activeDraw;
    const isStale = Date.now() - triggeredAt > 8000;

    setActiveParticipantId(participantId);

    if (isStale) {
      setIsAnimating(false);
      setRevealedIds((prev) => new Set(prev).add(participantId));
      onSequentialStateChange?.({
        isAnimating: false,
        pendingSeatId: null,
        revealedSeatId: seatId,
        triggeredAt,
      });
      return;
    }

    setIsAnimating(true);
    onSequentialStateChange?.({
      isAnimating: true,
      pendingSeatId: seatId,
      revealedSeatId: null,
      triggeredAt,
    });

    const timer = window.setTimeout(() => {
      setIsAnimating(false);
      setRevealedIds((prev) => new Set(prev).add(participantId));
      onSequentialStateChange?.({
        isAnimating: false,
        pendingSeatId: null,
        revealedSeatId: seatId,
        triggeredAt,
      });
    }, 1400);

    return () => {
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.controlMode, room.activeDraw?.triggeredAt]);

  // In completed state, mark all revealed (unless sequential animation is still finishing)
  useEffect(() => {
    if (room.status === 'completed' && !isAnimating) {
      setRevealedIds(new Set(participants.map((p) => p.id)));
    }
  }, [room.status, participants, isAnimating]);

  async function handleStartBatch() {
    if (!hostToken || isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await startHostBatchDraw(room.id, hostToken);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '사다리 추첨을 시작하지 못했습니다.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleStartSelfPick() {
    if (!hostToken || isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await startSelfPickDraw(room.id, hostToken);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '자율 뽑기를 시작하지 못했습니다.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSelfPickTap(participantId: string, colIdx: number) {
    if (room.controlMode !== 'self_pick' || room.status !== 'drawing') return;
    if (participantId !== selectedSelfId) {
      setErrorMsg('본인 이름을 선택한 뒤 자신의 사다리를 눌러 주세요.');
      return;
    }

    const participant = participants.find((p) => p.id === participantId);
    if (!participant) return;
    if (participant.assignedSeatId) {
      setActiveParticipantId(participantId);
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);
    setActiveParticipantId(participantId);

    try {
      const endCol = traces[colIdx]?.endCol ?? colIdx;
      const preferredSeatId = bottomSeatIds[endCol] || undefined;
      const { seat } = await pickSeatTransaction(
        room.id,
        participantId,
        preferredSeatId
      );
      setSelfPickedSeat(seat);
      setRevealedIds((prev) => new Set(prev).add(participantId));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '좌석 뽑기에 실패했습니다.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleParticipantClick(participantId: string, colIdx: number) {
    if (room.controlMode === 'self_pick' && room.status === 'drawing') {
      void handleSelfPickTap(participantId, colIdx);
      return;
    }
    setActiveParticipantId(participantId);
    setRevealedIds((prev) => new Set(prev).add(participantId));
  }

  const svgWidth = Math.max(300, colCount * COL_WIDTH);
  const usableHeight = LADDER_HEIGHT - TOP_PADDING - BOTTOM_PADDING;
  const rowStep = usableHeight / ladderLayout.rowCount;

  function getColX(col: number): number {
    if (colCount <= 1) return svgWidth / 2;
    const step = svgWidth / colCount;
    return step * col + step / 2;
  }

  function getRowY(row: number): number {
    return TOP_PADDING + row * rowStep;
  }

  const activeColIdx = activeParticipantId
    ? participants.findIndex((p) => p.id === activeParticipantId)
    : -1;
  const activeTrace = activeColIdx >= 0 ? traces[activeColIdx] : null;
  const activePathD = activeTrace
    ? activeTrace.points
        .map(
          (pt, idx) =>
            `${idx === 0 ? 'M' : 'L'} ${getColX(pt.col).toFixed(1)} ${getRowY(
              pt.row
            ).toFixed(1)}`
        )
        .join(' ')
    : null;

  const selfParticipant = selectedSelfId
    ? participants.find((p) => p.id === selectedSelfId) ?? null
    : null;
  const selfColIdx = selectedSelfId
    ? participants.findIndex((p) => p.id === selectedSelfId)
    : -1;

  if (colCount === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center text-xs text-slate-500">
        참가 인원을 1명 이상 등록하면 사다리 타기를 시작할 수 있습니다.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-blue-600" />
          <span className="text-xs font-semibold text-slate-800">
            {room.status === 'waiting'
              ? '사다리 타기 준비 완료'
              : room.status === 'drawing'
              ? room.controlMode === 'host_batch'
                ? '모든 참가자의 사다리 경로를 추적 중...'
                : '본인 이름을 클릭해 사다리를 타세요!'
              : '이름을 클릭하면 이동 경로를 다시 확인할 수 있습니다.'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {room.status === 'waiting' &&
            isHost &&
            room.controlMode !== 'host_sequential' && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={
                  room.controlMode === 'host_batch'
                    ? handleStartBatch
                    : handleStartSelfPick
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {room.controlMode === 'host_batch'
                  ? '사다리 추첨 시작'
                  : '자율 뽑기 시작'}
              </button>
            )}

          {room.controlMode === 'self_pick' &&
            room.status === 'drawing' &&
            selfParticipant &&
            !selfParticipant.assignedSeatId && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() =>
                  handleSelfPickTap(selfParticipant.id, Math.max(0, selfColIdx))
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {selfParticipant.name}님 사다리 타기
              </button>
            )}
        </div>
      </div>

      {errorMsg && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {errorMsg}
        </p>
      )}

      {/* Self Pick Result Banner */}
      {selfPickedSeat && (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>
            배정 완료! {formatSeatLongLabel(selfPickedSeat)} (
            {formatSeatShortLabel(selfPickedSeat)})
          </span>
        </div>
      )}

      {/* Scrollable Ladder Canvas */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
        {colCount >= 8 && (
          <p className="mb-2 text-[11px] text-slate-400">
            ← 좌우로 스크롤하여 전체 인원을 확인할 수 있습니다 →
          </p>
        )}

        <div style={{ width: `${svgWidth}px`, minWidth: '100%' }}>
          {/* Top Row: Participant Names */}
          <div
            className="grid gap-1"
            style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
          >
            {participants.map((p, idx) => {
              const isActive = activeParticipantId === p.id;
              const isAssigned = Boolean(p.assignedSeatId);
              const isMe = selectedSelfId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleParticipantClick(p.id, idx)}
                  className={`mx-auto flex min-h-[40px] w-[92%] flex-col items-center justify-center rounded-xl border px-1.5 py-1.5 text-center transition ${
                    isActive
                      ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                      : isMe
                      ? 'border-blue-400 bg-blue-50 text-blue-900'
                      : isAssigned && room.status !== 'waiting'
                      ? 'border-slate-300 bg-slate-100 text-slate-800 hover:border-blue-400'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50/50'
                  }`}
                >
                  <span className="w-full truncate text-xs font-bold">
                    {p.name}
                  </span>
                  {isAssigned &&
                    (room.status === 'completed' ||
                      room.controlMode === 'self_pick' ||
                      revealedIds.has(p.id)) && (
                      <span
                        className={`mt-0.5 text-[10px] font-semibold ${
                          isActive ? 'text-blue-100' : 'text-blue-600'
                        }`}
                      >
                        {p.assignedSeatId && seatById.get(p.assignedSeatId)
                          ? formatSeatShortLabel(seatById.get(p.assignedSeatId)!)
                          : ''}
                      </span>
                    )}
                </button>
              );
            })}
          </div>

          {/* Middle SVG: Vertical Rails + Rungs + Highlighted Trace */}
          <svg
            width={svgWidth}
            height={LADDER_HEIGHT}
            viewBox={`0 0 ${svgWidth} ${LADDER_HEIGHT}`}
            className="block w-full select-none"
          >
            {/* Vertical lines */}
            {participants.map((p, col) => (
              <line
                key={`v-${p.id}`}
                x1={getColX(col)}
                y1={TOP_PADDING}
                x2={getColX(col)}
                y2={LADDER_HEIGHT - BOTTOM_PADDING}
                stroke="#cbd5e1"
                strokeWidth={3}
                strokeLinecap="round"
              />
            ))}

            {/* Horizontal rungs (hidden while waiting to keep suspense) */}
            {room.status !== 'waiting' &&
              ladderLayout.rungs.map((rung, idx) => (
                <line
                  key={`r-${rung.row}-${rung.col}-${idx}`}
                  x1={getColX(rung.col)}
                  y1={getRowY(rung.row)}
                  x2={getColX(rung.col + 1)}
                  y2={getRowY(rung.row)}
                  stroke="#94a3b8"
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              ))}

            {/* Masked overlay while waiting */}
            {room.status === 'waiting' && (
              <g>
                <rect
                  x={12}
                  y={LADDER_HEIGHT / 2 - 26}
                  width={svgWidth - 24}
                  height={52}
                  rx={12}
                  fill="#f8fafc"
                  stroke="#cbd5e1"
                  strokeDasharray="6 4"
                />
                <text
                  x={svgWidth / 2}
                  y={LADDER_HEIGHT / 2 + 4}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="12"
                  fontWeight="600"
                >
                  추첨을 시작하면 사다리 경로가 공개됩니다
                </text>
              </g>
            )}

            {/* Active Highlighted Trace Path */}
            {room.status !== 'waiting' && activePathD && (
              <>
                <path
                  d={activePathD}
                  fill="none"
                  stroke="#93c5fd"
                  strokeWidth={9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.45}
                />
                <path
                  key={`trace-${activeParticipantId}-${room.drawSession?.startedAt ?? 0}`}
                  d={activePathD}
                  fill="none"
                  stroke="#1d4ed8"
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            )}
          </svg>

          {/* Bottom Row: Seat Labels */}
          <div
            className="grid gap-1"
            style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
          >
            {bottomSeatIds.map((seatId, bottomIdx) => {
              const seat = seatById.get(seatId);
              const isHighlighted =
                activeTrace !== null && activeTrace.endCol === bottomIdx;
              const isRevealed =
                room.status === 'completed' ||
                isHighlighted ||
                (seat?.occupantId &&
                  (room.controlMode === 'self_pick' ||
                    revealedIds.has(seat.occupantId)));

              return (
                <div
                  key={`bottom-${seatId}-${bottomIdx}`}
                  className={`mx-auto flex min-h-[40px] w-[92%] flex-col items-center justify-center rounded-xl border px-1.5 py-1.5 text-center transition ${
                    isHighlighted
                      ? 'border-blue-600 bg-slate-900 text-white shadow-sm'
                      : isRevealed
                      ? 'border-blue-200 bg-blue-50 text-blue-900'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                  }`}
                >
                  <span className="font-mono text-xs font-bold">
                    {seat ? formatSeatShortLabel(seat) : `S-${bottomIdx + 1}`}
                  </span>
                  {isAnimating && isHighlighted && (
                    <span className="text-[10px] text-blue-300">매칭!</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
