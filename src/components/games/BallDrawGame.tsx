'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Dices,
  Loader2,
  Play,
  Sparkles,
} from 'lucide-react';
import {
  completeDrawSession,
  formatSeatLongLabel,
  formatSeatShortLabel,
  pickSeatTransaction,
  startHostBatchDraw,
  startSelfPickDraw,
} from '@/lib/drawEngine';
import { RoomState, Seat } from '@/types/room';

interface SequentialAnimationState {
  isAnimating: boolean;
  pendingSeatId: string | null;
  revealedSeatId: string | null;
  triggeredAt: number | null;
}

interface BallDrawGameProps {
  room: RoomState;
  isHost: boolean;
  hostToken: string | null;
  selectedSelfId: string | null;
  onSequentialStateChange?: (state: SequentialAnimationState) => void;
}

const BALL_PALETTE = [
  'bg-slate-900 text-white border-slate-700',
  'bg-blue-700 text-white border-blue-500',
  'bg-blue-600 text-white border-blue-400',
  'bg-slate-700 text-white border-slate-500',
  'bg-indigo-700 text-white border-indigo-500',
  'bg-sky-700 text-white border-sky-500',
];

export default function BallDrawGame({
  room,
  isHost,
  hostToken,
  selectedSelfId,
  onSequentialStateChange,
}: BallDrawGameProps) {
  const [isMixing, setIsMixing] = useState(false);
  const [revealedCount, setRevealedCount] = useState(0);
  const [featuredBall, setFeaturedBall] = useState<{
    name: string;
    seat: Seat;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const seatById = useMemo(() => {
    const map = new Map<string, Seat>();
    for (const s of room.seats) {
      map.set(s.id, s);
    }
    return map;
  }, [room.seats]);

  const unassignedSeats = useMemo(
    () => room.seats.filter((s) => !s.occupantId),
    [room.seats]
  );

  const selfParticipant = useMemo(
    () =>
      selectedSelfId
        ? room.participants.find((p) => p.id === selectedSelfId) ?? null
        : null,
    [room.participants, selectedSelfId]
  );

  // Reset on waiting
  useEffect(() => {
    if (room.status === 'waiting') {
      setIsMixing(false);
      setRevealedCount(0);
      setFeaturedBall(null);
      setErrorMsg(null);
    }
  }, [room.status]);

  // Synchronized batch animation playback
  useEffect(() => {
    if (
      room.controlMode !== 'host_batch' ||
      room.status !== 'drawing' ||
      !room.drawSession?.startedAt ||
      room.participants.length === 0
    ) {
      return;
    }

    let cancelled = false;
    setIsMixing(true);
    setRevealedCount(0);
    setFeaturedBall(null);

    const timers: number[] = [];
    const mixDuration = 1400;
    const perRevealDelay = Math.max(
      180,
      Math.min(420, Math.floor(2200 / room.participants.length))
    );

    const stopMixTimer = window.setTimeout(() => {
      if (cancelled) return;
      setIsMixing(false);

      room.participants.forEach((p, idx) => {
        const t = window.setTimeout(() => {
          if (cancelled) return;
          setRevealedCount(idx + 1);
          const seat = p.assignedSeatId
            ? seatById.get(p.assignedSeatId)
            : undefined;
          if (seat) {
            setFeaturedBall({ name: p.name, seat });
          }
        }, idx * perRevealDelay);
        timers.push(t);
      });

      const doneTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (isHost && hostToken) {
          completeDrawSession(room.id, hostToken).catch(() => {});
        }
      }, room.participants.length * perRevealDelay + 600);
      timers.push(doneTimer);
    }, mixDuration);
    timers.push(stopMixTimer);

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [
    room.controlMode,
    room.status,
    room.drawSession?.startedAt,
    room.participants,
    room.id,
    seatById,
    isHost,
    hostToken,
  ]);

  // Synchronized host_sequential playback
  useEffect(() => {
    if (room.controlMode !== 'host_sequential' || !room.activeDraw) {
      return;
    }

    const { participantName, seatId, triggeredAt } = room.activeDraw;
    const seat = seatById.get(seatId);
    const isStale = Date.now() - triggeredAt > 8000;

    if (isStale) {
      setIsMixing(false);
      if (seat) {
        setFeaturedBall({ name: participantName, seat });
      }
      onSequentialStateChange?.({
        isAnimating: false,
        pendingSeatId: null,
        revealedSeatId: seatId,
        triggeredAt,
      });
      return;
    }

    setIsMixing(true);
    setFeaturedBall(null);
    onSequentialStateChange?.({
      isAnimating: true,
      pendingSeatId: seatId,
      revealedSeatId: null,
      triggeredAt,
    });

    const timer = window.setTimeout(() => {
      setIsMixing(false);
      if (seat) {
        setFeaturedBall({ name: participantName, seat });
      }
      onSequentialStateChange?.({
        isAnimating: false,
        pendingSeatId: null,
        revealedSeatId: seatId,
        triggeredAt,
      });
    }, 1300);

    return () => {
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.controlMode, room.activeDraw?.triggeredAt]);

  useEffect(() => {
    if (room.status === 'completed' && !isMixing) {
      setRevealedCount(room.participants.length);
    }
  }, [room.status, room.participants.length, isMixing]);

  async function handleStartBatch() {
    if (!hostToken || isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await startHostBatchDraw(room.id, hostToken);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '공뽑기를 시작하지 못했습니다.'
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

  async function handleSelfDrawBall() {
    if (!selfParticipant || isSubmitting) return;
    if (selfParticipant.assignedSeatId) return;

    setErrorMsg(null);
    setIsSubmitting(true);
    setIsMixing(true);
    setFeaturedBall(null);

    try {
      const [{ seat }] = await Promise.all([
        pickSeatTransaction(room.id, selfParticipant.id),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1100)),
      ]);
      setIsMixing(false);
      setFeaturedBall({ name: selfParticipant.name, seat });
    } catch (err) {
      setIsMixing(false);
      setErrorMsg(
        err instanceof Error ? err.message : '공 뽑기에 실패했습니다.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const displayedBalls =
    room.controlMode === 'self_pick' ? unassignedSeats : room.seats;
  const visibleBallPreview = displayedBalls.slice(0, 12);

  if (room.participants.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center text-xs text-slate-500">
        참가 인원을 1명 이상 등록하면 공뽑기 추첨을 시작할 수 있습니다.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Chamber Area */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-b from-slate-50 to-slate-100/80 p-5 text-center sm:p-6">
        <div className="mb-3 flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <Dices className="h-4 w-4 text-blue-600" />
            추첨함
          </span>
          <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-slate-600 shadow-2xs">
            남은 공 {unassignedSeats.length}개 / 총 {room.seats.length}석
          </span>
        </div>

        {/* Capsule Chamber */}
        <div className="mx-auto flex min-h-[168px] max-w-md flex-col items-center justify-center rounded-2xl border-2 border-slate-200 bg-white/90 p-4 shadow-inner">
          {featuredBall && !isMixing ? (
            <div className="flex flex-col items-center py-2 transition-all">
              <div className="flex h-24 w-24 items-center justify-center rounded-full border-4 border-blue-200 bg-gradient-to-br from-blue-600 to-slate-900 text-white shadow-lg">
                <div className="text-center">
                  <span className="block font-mono text-lg font-extrabold tracking-tight">
                    {formatSeatShortLabel(featuredBall.seat)}
                  </span>
                </div>
              </div>
              <p className="mt-3 text-sm font-bold text-slate-900">
                {featuredBall.name}님 → {formatSeatLongLabel(featuredBall.seat)}
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2.5 py-2">
              {visibleBallPreview.length > 0 ? (
                visibleBallPreview.map((seat, idx) => (
                  <div
                    key={seat.id}
                    style={{
                      animationDelay: `${(idx % 5) * 90}ms`,
                    }}
                    className={`flex h-12 w-12 items-center justify-center rounded-full border-2 font-mono text-[11px] font-bold shadow-sm transition-transform ${
                      BALL_PALETTE[idx % BALL_PALETTE.length]
                    } ${isMixing ? 'animate-bounce' : ''}`}
                  >
                    {isMixing ? '?' : formatSeatShortLabel(seat)}
                  </div>
                ))
              ) : (
                <div className="flex flex-col items-center gap-1.5 text-emerald-700">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                  <p className="text-sm font-bold">모든 좌석 추첨이 완료되었습니다</p>
                </div>
              )}
            </div>
          )}

          {isMixing && (
            <p className="mt-2 text-xs font-semibold text-blue-600">
              추첨함에서 공을 섞는 중...
            </p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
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
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                {room.controlMode === 'host_batch'
                  ? '공뽑기 일괄 추첨 시작'
                  : '자율 공뽑기 시작'}
              </button>
            )}

          {room.controlMode === 'self_pick' &&
            room.status === 'drawing' &&
            (selfParticipant ? (
              selfParticipant.assignedSeatId ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  {selfParticipant.name}님은 이미{' '}
                  {seatById.get(selfParticipant.assignedSeatId)
                    ? formatSeatShortLabel(
                        seatById.get(selfParticipant.assignedSeatId)!
                      )
                    : ''}{' '}
                  좌석에 배정되었습니다
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isSubmitting || isMixing}
                  onClick={handleSelfDrawBall}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.99] disabled:opacity-50"
                >
                  {isSubmitting || isMixing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {selfParticipant.name}님 공 뽑기
                </button>
              )
            ) : (
              <p className="text-xs font-medium text-blue-700">
                오른쪽(또는 아래) 참가자 영역에서 본인 이름을 먼저 선택해 주세요.
              </p>
            ))}
        </div>
      </div>

      {errorMsg && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {errorMsg}
        </p>
      )}

      {/* Live Revealed List */}
      {room.status !== 'waiting' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="mb-2.5 text-xs font-bold text-slate-800">
            배정 현황
          </h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {room.participants.map((p, idx) => {
              const shouldShow =
                room.controlMode === 'self_pick'
                  ? Boolean(p.assignedSeatId)
                  : room.controlMode === 'host_sequential'
                  ? Boolean(p.assignedSeatId) &&
                    !(isMixing && room.activeDraw?.participantId === p.id)
                  : idx < revealedCount || room.status === 'completed';
              const seat = p.assignedSeatId
                ? seatById.get(p.assignedSeatId)
                : undefined;

              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
                    shouldShow && seat
                      ? 'border-blue-200 bg-blue-50/70 text-slate-900'
                      : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  <span className="truncate font-semibold">{p.name}</span>
                  <span className="ml-1.5 shrink-0 font-mono text-[11px] font-bold text-blue-700">
                    {shouldShow && seat ? formatSeatShortLabel(seat) : '대기'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
