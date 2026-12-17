'use client';

import { RefObject, useMemo } from 'react';
import { RoomState, Seat, TABLE_LAYOUT_META } from '@/types/room';

interface SeatMapViewProps {
  room: RoomState;
  highlightParticipantId?: string | null;
  latestAssignedSeatId?: string | null;
  pendingRevealSeatId?: string | null;
  captureRef?: RefObject<HTMLDivElement | null>;
}

/**
 * Real-time Seat Map visualization supporting both:
 * - `circle`: trigonometric radial seat placement around each circular table
 * - `rect`: responsive multi-table rectangular cards with facing top/bottom seats
 *
 * Uses explicit hex colors on visual styles so `html2canvas` PNG export works
 * reliably under Tailwind CSS v4 (which otherwise emits `oklch()` colors).
 */
export default function SeatMapView({
  room,
  highlightParticipantId,
  latestAssignedSeatId,
  pendingRevealSeatId,
  captureRef,
}: SeatMapViewProps) {
  const participantMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of room.participants) {
      map.set(p.id, p.name);
    }
    return map;
  }, [room.participants]);

  const seatsByTable = useMemo(() => {
    const grouped: Seat[][] = Array.from({ length: room.tableCount }, () => []);
    for (const seat of room.seats) {
      if (seat.tableIndex >= 0 && seat.tableIndex < room.tableCount) {
        grouped[seat.tableIndex].push(seat);
      }
    }
    for (const tableSeats of grouped) {
      tableSeats.sort((a, b) => a.seatNumber - b.seatNumber);
    }
    return grouped;
  }, [room.seats, room.tableCount]);

  // Hide occupant names while host_batch animation is actively running
  const shouldMaskBatch =
    room.controlMode === 'host_batch' && room.status === 'drawing';

  const assignedCount = room.participants.filter((p) => {
    if (!p.assignedSeatId) return false;
    if (pendingRevealSeatId && p.assignedSeatId === pendingRevealSeatId) {
      return false;
    }
    return true;
  }).length;

  return (
    <div
      ref={captureRef}
      style={{
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        color: '#0f172a',
      }}
      className="rounded-2xl border p-4 shadow-xs sm:p-6"
    >
      {/* Header inside capture area so exported PNG has clean context */}
      <div
        style={{ borderColor: '#f1f5f9' }}
        className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3.5"
      >
        <div>
          <h2
            style={{ color: '#0f172a' }}
            className="text-sm font-bold sm:text-base"
          >
            {room.title} · 자리 배치도
          </h2>
          <p style={{ color: '#64748b' }} className="mt-0.5 text-xs">
            {TABLE_LAYOUT_META[room.tableLayout].label} {room.tableCount}개 · 총{' '}
            {room.seats.length}석 (배정{' '}
            {shouldMaskBatch ? 0 : assignedCount}/{room.participants.length}명)
          </p>
        </div>
        <span
          style={{
            backgroundColor: '#f1f5f9',
            color: '#334155',
          }}
          className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
        >
          TeamSeat
        </span>
      </div>

      {/* Tables Grid */}
      <div
        className={`grid gap-4 ${
          room.tableCount === 1
            ? 'grid-cols-1'
            : 'grid-cols-1 sm:grid-cols-2'
        }`}
      >
        {seatsByTable.map((tableSeats, tableIndex) => (
          <div
            key={`seat-table-${tableIndex}`}
            style={{
              backgroundColor: '#f8fafc',
              borderColor: '#e2e8f0',
            }}
            className="rounded-2xl border p-4"
          >
            <div className="mb-3 flex items-center justify-between">
              <span
                style={{ color: '#0f172a' }}
                className="text-xs font-bold"
              >
                {tableIndex + 1}번 테이블
              </span>
              <span
                style={{ color: '#64748b' }}
                className="text-[11px] font-medium"
              >
                {tableSeats.length}석
              </span>
            </div>

            {room.tableLayout === 'circle' ? (
              <CircularTableDiagram
                tableIndex={tableIndex}
                seats={tableSeats}
                participantMap={participantMap}
                highlightParticipantId={highlightParticipantId}
                latestAssignedSeatId={latestAssignedSeatId}
                pendingRevealSeatId={pendingRevealSeatId}
                shouldMask={shouldMaskBatch}
              />
            ) : (
              <RectangularTableDiagram
                tableIndex={tableIndex}
                seats={tableSeats}
                participantMap={participantMap}
                highlightParticipantId={highlightParticipantId}
                latestAssignedSeatId={latestAssignedSeatId}
                pendingRevealSeatId={pendingRevealSeatId}
                shouldMask={shouldMaskBatch}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

interface TableDiagramProps {
  tableIndex: number;
  seats: Seat[];
  participantMap: Map<string, string>;
  highlightParticipantId?: string | null;
  latestAssignedSeatId?: string | null;
  pendingRevealSeatId?: string | null;
  shouldMask: boolean;
}

function CircularTableDiagram({
  tableIndex,
  seats,
  participantMap,
  highlightParticipantId,
  latestAssignedSeatId,
  pendingRevealSeatId,
  shouldMask,
}: TableDiagramProps) {
  const count = Math.max(1, seats.length);
  const containerSize = count > 8 ? 276 : 244;
  const center = containerSize / 2;
  const seatRadius = count > 8 ? 104 : 88;
  const tableDiameter = count > 8 ? 106 : 96;

  return (
    <div className="flex justify-center overflow-x-auto py-1">
      <div
        className="relative shrink-0"
        style={{ width: `${containerSize}px`, height: `${containerSize}px` }}
      >
        {/* Center Circular Table */}
        <div
          style={{
            width: `${tableDiameter}px`,
            height: `${tableDiameter}px`,
            left: `${center - tableDiameter / 2}px`,
            top: `${center - tableDiameter / 2}px`,
            backgroundColor: '#ffffff',
            borderColor: '#cbd5e1',
            color: '#475569',
          }}
          className="absolute flex flex-col items-center justify-center rounded-full border-2 shadow-2xs"
        >
          <span className="text-xs font-bold">T{tableIndex + 1}</span>
          <span style={{ color: '#94a3b8' }} className="text-[10px]">
            원형
          </span>
        </div>

        {/* Radial Seats using trigonometry */}
        {seats.map((seat, idx) => {
          const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / count;
          const x = center + seatRadius * Math.cos(angle);
          const y = center + seatRadius * Math.sin(angle);

          const isPendingMask =
            shouldMask ||
            (Boolean(pendingRevealSeatId) && seat.id === pendingRevealSeatId);
          const occupantName =
            !isPendingMask && seat.occupantId
              ? participantMap.get(seat.occupantId) ?? null
              : null;
          const isLatest =
            !isPendingMask &&
            Boolean(latestAssignedSeatId) &&
            seat.id === latestAssignedSeatId;
          const isHighlighted =
            !isPendingMask &&
            ((Boolean(highlightParticipantId) &&
              seat.occupantId === highlightParticipantId) ||
              isLatest);

          const bg = isLatest
            ? '#0f172a'
            : isHighlighted
            ? '#2563eb'
            : occupantName
            ? '#eff6ff'
            : '#ffffff';
          const border = isLatest
            ? '#2563eb'
            : isHighlighted
            ? '#1d4ed8'
            : occupantName
            ? '#93c5fd'
            : '#cbd5e1';
          const textColor =
            isLatest || isHighlighted
              ? '#ffffff'
              : occupantName
              ? '#1e3a8a'
              : '#64748b';

          return (
            <div
              key={seat.id}
              style={{
                left: `${x}px`,
                top: `${y}px`,
                transform: 'translate(-50%, -50%)',
                backgroundColor: bg,
                borderColor: border,
                color: textColor,
                minWidth: '58px',
                maxWidth: '76px',
                boxShadow: isLatest
                  ? '0 0 0 4px rgba(37, 99, 235, 0.35)'
                  : undefined,
              }}
              className={`absolute flex flex-col items-center justify-center rounded-xl border px-2 py-1 text-center shadow-2xs transition-all duration-300 ${
                isLatest ? 'z-10 animate-pulse' : ''
              }`}
            >
              <span
                style={{
                  color: isLatest || isHighlighted ? '#93c5fd' : '#94a3b8',
                }}
                className="text-[9px] font-semibold leading-none"
              >
                #{seat.seatNumber}
              </span>
              <span className="mt-0.5 max-w-[64px] truncate text-[11px] font-bold leading-tight">
                {isPendingMask ? '···' : occupantName ?? '빈 좌석'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RectangularTableDiagram({
  tableIndex,
  seats,
  participantMap,
  highlightParticipantId,
  latestAssignedSeatId,
  pendingRevealSeatId,
  shouldMask,
}: TableDiagramProps) {
  const half = Math.ceil(seats.length / 2);
  const topSeats = seats.slice(0, half);
  const bottomSeats = seats.slice(half);

  function renderSeatCard(seat: Seat) {
    const isPendingMask =
      shouldMask ||
      (Boolean(pendingRevealSeatId) && seat.id === pendingRevealSeatId);
    const occupantName =
      !isPendingMask && seat.occupantId
        ? participantMap.get(seat.occupantId) ?? null
        : null;
    const isLatest =
      !isPendingMask &&
      Boolean(latestAssignedSeatId) &&
      seat.id === latestAssignedSeatId;
    const isHighlighted =
      !isPendingMask &&
      ((Boolean(highlightParticipantId) &&
        seat.occupantId === highlightParticipantId) ||
        isLatest);

    const bg = isLatest
      ? '#0f172a'
      : isHighlighted
      ? '#2563eb'
      : occupantName
      ? '#eff6ff'
      : '#ffffff';
    const border = isLatest
      ? '#2563eb'
      : isHighlighted
      ? '#1d4ed8'
      : occupantName
      ? '#93c5fd'
      : '#cbd5e1';
    const textColor =
      isLatest || isHighlighted
        ? '#ffffff'
        : occupantName
        ? '#1e3a8a'
        : '#64748b';

    return (
      <div
        key={seat.id}
        style={{
          backgroundColor: bg,
          borderColor: border,
          color: textColor,
          boxShadow: isLatest
            ? '0 0 0 4px rgba(37, 99, 235, 0.35)'
            : undefined,
        }}
        className={`flex min-w-0 flex-col items-center justify-center rounded-xl border px-2 py-2 text-center shadow-2xs transition-all duration-300 ${
          isLatest ? 'animate-pulse' : ''
        }`}
      >
        <span
          style={{ color: isLatest || isHighlighted ? '#93c5fd' : '#94a3b8' }}
          className="text-[9px] font-semibold leading-none"
        >
          #{seat.seatNumber}
        </span>
        <span className="mt-1 w-full truncate text-xs font-bold leading-tight">
          {isPendingMask ? '···' : occupantName ?? '빈 좌석'}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Top Row Seats */}
      <div
        className="grid gap-1.5"
        style={{
          gridTemplateColumns: `repeat(${Math.max(1, topSeats.length)}, minmax(0, 1fr))`,
        }}
      >
        {topSeats.map((seat) => renderSeatCard(seat))}
      </div>

      {/* Rectangular Table Surface */}
      <div
        style={{
          backgroundColor: '#0f172a',
          color: '#f8fafc',
        }}
        className="flex h-11 items-center justify-center rounded-xl text-xs font-bold tracking-wider shadow-2xs"
      >
        TABLE {tableIndex + 1}
      </div>

      {/* Bottom Row Seats */}
      {bottomSeats.length > 0 && (
        <div
          className="grid gap-1.5"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, bottomSeats.length)}, minmax(0, 1fr))`,
          }}
        >
          {bottomSeats.map((seat) => renderSeatCard(seat))}
        </div>
      )}
    </div>
  );
}
