'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CircleDot,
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

interface RouletteGameProps {
  room: RoomState;
  isHost: boolean;
  hostToken: string | null;
  selectedSelfId: string | null;
  onSequentialStateChange?: (state: SequentialAnimationState) => void;
}

const SECTOR_COLORS = [
  '#0f172a', // slate-900
  '#1d4ed8', // blue-700
  '#334155', // slate-700
  '#2563eb', // blue-600
  '#1e3a8a', // blue-900
  '#475569', // slate-600
];

const WHEEL_SIZE = 280;

export default function RouletteGame({
  room,
  isHost,
  hostToken,
  selectedSelfId,
  onSequentialStateChange,
}: RouletteGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  const [isSpinning, setIsSpinning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [frozenSectors, setFrozenSectors] = useState<Seat[] | null>(null);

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

  const activeSectors = useMemo(() => {
    if (frozenSectors && frozenSectors.length > 0) return frozenSectors;
    if (room.controlMode === 'self_pick' && unassignedSeats.length > 0) {
      return unassignedSeats;
    }
    return room.seats;
  }, [frozenSectors, room.controlMode, unassignedSeats, room.seats]);

  const selfParticipant = useMemo(
    () =>
      selectedSelfId
        ? room.participants.find((p) => p.id === selectedSelfId) ?? null
        : null,
    [room.participants, selectedSelfId]
  );

  // Draw the roulette wheel onto canvas at a given rotation (radians)
  function drawWheel(sectors: Seat[], rotationRad: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (canvas.width !== WHEEL_SIZE * dpr || canvas.height !== WHEEL_SIZE * dpr) {
      canvas.width = WHEEL_SIZE * dpr;
      canvas.height = WHEEL_SIZE * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, WHEEL_SIZE, WHEEL_SIZE);

    const cx = WHEEL_SIZE / 2;
    const cy = WHEEL_SIZE / 2;
    const radius = WHEEL_SIZE / 2 - 8;

    const count = Math.max(1, sectors.length);
    const sliceAngle = (Math.PI * 2) / count;

    for (let i = 0; i < count; i += 1) {
      const startAngle = rotationRad + i * sliceAngle;
      const endAngle = startAngle + sliceAngle;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.closePath();

      ctx.fillStyle = SECTOR_COLORS[i % SECTOR_COLORS.length];
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Label
      const seat = sectors[i];
      if (seat) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(startAngle + sliceAngle / 2);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.font = count > 12 ? '600 10px sans-serif' : '700 12px sans-serif';
        ctx.fillText(formatSeatShortLabel(seat), radius - 14, 0);
        ctx.restore();
      }
    }

    // Center hub
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SEAT', cx, cy);

    ctx.restore();
  }

  // Redraw whenever sectors change while idle
  useEffect(() => {
    if (!isSpinning) {
      drawWheel(activeSectors, rotationRef.current);
    }
  }, [activeSectors, isSpinning]);

  // Cleanup animation frame on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  // Reset on waiting
  useEffect(() => {
    if (room.status === 'waiting') {
      setIsSpinning(false);
      setFrozenSectors(null);
      setResultBanner(null);
      setErrorMsg(null);
    }
  }, [room.status]);

  function spinToSector(
    sectors: Seat[],
    targetIndex: number,
    durationMs: number,
    onDone: () => void
  ) {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }

    const count = Math.max(1, sectors.length);
    const sliceAngle = (Math.PI * 2) / count;
    // Top pointer is at -Math.PI / 2 (12 o'clock)
    const targetSectorCenter = targetIndex * sliceAngle + sliceAngle / 2;
    const desiredMod =
      ((-Math.PI / 2 - targetSectorCenter) % (Math.PI * 2) + Math.PI * 2) %
      (Math.PI * 2);

    const startRot = rotationRef.current;
    const currentMod =
      ((startRot % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const deltaMod = (desiredMod - currentMod + Math.PI * 2) % (Math.PI * 2);
    const extraSpins = 5 * Math.PI * 2;
    const endRot = startRot + extraSpins + deltaMod;

    const startTime = performance.now();
    setIsSpinning(true);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - progress, 3);
      const currentRot = startRot + (endRot - startRot) * eased;
      rotationRef.current = currentRot;
      drawWheel(sectors, currentRot);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        setIsSpinning(false);
        onDone();
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }

  // Synchronized host_batch spin animation
  useEffect(() => {
    if (
      room.controlMode !== 'host_batch' ||
      room.status !== 'drawing' ||
      !room.drawSession?.startedAt ||
      room.seats.length === 0
    ) {
      return;
    }

    const sectors = room.seats;
    const targetIndex = (room.drawSession.seed ?? 0) % sectors.length;
    setResultBanner(null);

    spinToSector(sectors, targetIndex, 3000, () => {
      setResultBanner('전체 참가자의 좌석 배정이 완료되었습니다!');
      if (isHost && hostToken) {
        completeDrawSession(room.id, hostToken).catch(() => {});
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.controlMode, room.status, room.drawSession?.startedAt]);

  // Synchronized host_sequential spin animation
  useEffect(() => {
    if (
      room.controlMode !== 'host_sequential' ||
      !room.activeDraw ||
      room.seats.length === 0
    ) {
      return;
    }

    const { participantName, seatId, triggeredAt } = room.activeDraw;
    const targetSeat = seatById.get(seatId);
    const isStale = Date.now() - triggeredAt > 8000;

    if (isStale) {
      setIsSpinning(false);
      setFrozenSectors(null);
      if (targetSeat) {
        setResultBanner(
          `${participantName}님 당첨! ${formatSeatLongLabel(targetSeat)} (${formatSeatShortLabel(targetSeat)})`
        );
      }
      onSequentialStateChange?.({
        isAnimating: false,
        pendingSeatId: null,
        revealedSeatId: seatId,
        triggeredAt,
      });
      return;
    }

    const snapshotSectors = [...room.seats];
    const targetIdx = Math.max(
      0,
      snapshotSectors.findIndex((s) => s.id === seatId)
    );
    setFrozenSectors(snapshotSectors);
    setResultBanner(null);

    onSequentialStateChange?.({
      isAnimating: true,
      pendingSeatId: seatId,
      revealedSeatId: null,
      triggeredAt,
    });

    spinToSector(snapshotSectors, targetIdx, 2600, () => {
      setFrozenSectors(null);
      if (targetSeat) {
        setResultBanner(
          `${participantName}님 당첨! ${formatSeatLongLabel(targetSeat)} (${formatSeatShortLabel(targetSeat)})`
        );
      }
      onSequentialStateChange?.({
        isAnimating: false,
        pendingSeatId: null,
        revealedSeatId: seatId,
        triggeredAt,
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.controlMode, room.activeDraw?.triggeredAt]);

  async function handleStartBatch() {
    if (!hostToken || isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await startHostBatchDraw(room.id, hostToken);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '룰렛 추첨을 시작하지 못했습니다.'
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

  async function handleSelfSpin() {
    if (!selfParticipant || isSubmitting || isSpinning) return;
    if (selfParticipant.assignedSeatId) return;

    setErrorMsg(null);
    setResultBanner(null);
    setIsSubmitting(true);

    const snapshotSectors =
      unassignedSeats.length > 0 ? [...unassignedSeats] : [...room.seats];
    setFrozenSectors(snapshotSectors);

    try {
      const { seat } = await pickSeatTransaction(room.id, selfParticipant.id);
      const targetIdx = Math.max(
        0,
        snapshotSectors.findIndex((s) => s.id === seat.id)
      );
      setIsSubmitting(false);

      spinToSector(snapshotSectors, targetIdx, 3000, () => {
        setFrozenSectors(null);
        setResultBanner(
          `${selfParticipant.name}님 당첨! ${formatSeatLongLabel(seat)} (${formatSeatShortLabel(seat)})`
        );
      });
    } catch (err) {
      setFrozenSectors(null);
      setIsSubmitting(false);
      setErrorMsg(
        err instanceof Error ? err.message : '룰렛 추첨에 실패했습니다.'
      );
    }
  }

  if (room.participants.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center text-xs text-slate-500">
        참가 인원을 1명 이상 등록하면 원판 룰렛을 시작할 수 있습니다.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-gradient-to-b from-slate-50 to-white p-5 sm:p-6">
        <div className="mb-3 flex w-full items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <CircleDot className="h-4 w-4 text-blue-600" />
            원판 룰렛
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-600">
            {room.controlMode === 'self_pick'
              ? `남은 좌석 ${unassignedSeats.length}개`
              : `총 ${room.seats.length}석`}
          </span>
        </div>

        {/* Top Pointer + Canvas Wheel */}
        <div className="relative my-2 flex flex-col items-center">
          {/* Pointer Triangle */}
          <div
            aria-hidden="true"
            className="z-10 -mb-2.5 h-0 w-0 border-x-[11px] border-t-[18px] border-x-transparent border-t-blue-600 drop-shadow-xs"
          />
          <canvas
            ref={canvasRef}
            style={{ width: `${WHEEL_SIZE}px`, height: `${WHEEL_SIZE}px` }}
            className="max-w-full rounded-full shadow-md"
          />
        </div>

        {/* Controls */}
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
                  ? '룰렛 일괄 추첨 시작'
                  : '자율 룰렛 뽑기 시작'}
              </button>
            )}

          {room.controlMode === 'self_pick' &&
            room.status === 'drawing' &&
            (selfParticipant ? (
              selfParticipant.assignedSeatId ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  {selfParticipant.name}님은{' '}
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
                  disabled={isSubmitting || isSpinning}
                  onClick={handleSelfSpin}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.99] disabled:opacity-50"
                >
                  {isSubmitting || isSpinning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {selfParticipant.name}님 룰렛 돌리기
                </button>
              )
            ) : (
              <p className="text-xs font-medium text-blue-700">
                참가자 영역에서 본인 이름을 먼저 선택해 주세요.
              </p>
            ))}
        </div>

        {resultBanner && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{resultBanner}</span>
          </div>
        )}
      </div>

      {errorMsg && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
