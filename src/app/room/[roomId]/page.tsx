'use client';

import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Download,
  Gamepad2,
  LayoutGrid,
  Loader2,
  Map as MapIcon,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Share2,
  Sparkles,
  Unlock,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import HostControlPanel from '@/components/HostControlPanel';
import SeatMapView from '@/components/SeatMapView';
import ShareResultModal from '@/components/ShareResultModal';
import BallDrawGame from '@/components/games/BallDrawGame';
import LadderGame from '@/components/games/LadderGame';
import RouletteGame from '@/components/games/RouletteGame';
import {
  buildSeatSummaryText,
  formatSeatLongLabel,
  formatSeatShortLabel,
  pickSeatForParticipantByHost,
} from '@/lib/drawEngine';
import { isFirebaseConfigured, missingFirebaseEnvVars } from '@/lib/firebase';
import {
  fetchRoomSnapshot,
  forceReconnectDb,
  getStoredHostToken,
  getStoredSelfParticipantId,
  resetSeatAssignments,
  saveHostToken,
  saveSelfParticipantId,
  subscribeToConnectionState,
  subscribeToRoom,
} from '@/lib/roomService';
import {
  CONTROL_MODE_META,
  DRAW_METHOD_META,
  ROOM_STATUS_META,
  RoomState,
  TABLE_LAYOUT_META,
} from '@/types/room';

interface RoomPageProps {
  params: Promise<{ roomId: string }>;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback for KakaoTalk / restricted in-app browsers
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }
  return false;
}

function RoomPageLoadingFallback() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
      <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      <p className="mt-3 text-sm font-medium text-slate-600">
        실시간 방 정보를 불러오는 중입니다...
      </p>
    </div>
  );
}

export default function RoomPage({ params }: RoomPageProps) {
  return (
    <Suspense fallback={<RoomPageLoadingFallback />}>
      <RoomPageContent params={params} />
    </Suspense>
  );
}

function RoomPageContent({ params }: RoomPageProps) {
  const { roomId: rawRoomId } = use(params);
  const roomId = rawRoomId.toUpperCase();

  const seatMapCaptureRef = useRef<HTMLDivElement | null>(null);

  const [room, setRoom] = useState<RoomState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [hostToken, setHostToken] = useState<string | null>(null);
  const [selectedSelfId, setSelectedSelfId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [delegationToast, setDelegationToast] = useState<string | null>(null);

  // Realtime connection & manual refresh state
  const [isConnected, setIsConnected] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const wasDisconnectedRef = useRef<boolean>(false);

  const [activeTab, setActiveTab] = useState<'draw' | 'seatmap'>('draw');
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareInitialAction, setShareInitialAction] = useState<
    'png' | 'text' | null
  >(null);

  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Sequential host draw state
  const [isPickingSequential, setIsPickingSequential] = useState(false);
  const [sequentialError, setSequentialError] = useState<string | null>(null);
  const [isSequentialAnimating, setIsSequentialAnimating] = useState(false);
  const [pendingRevealSeatId, setPendingRevealSeatId] = useState<string | null>(
    null
  );
  const [latestAssignedSeatId, setLatestAssignedSeatId] = useState<
    string | null
  >(null);
  const [sequentialResultBanner, setSequentialResultBanner] = useState<
    string | null
  >(null);
  const highlightTimerRef = useRef<number | null>(null);

  // Hydrate hostToken (including ?host=<token> delegation) & self-selected participant
  useEffect(() => {
    let resolvedToken = getStoredHostToken(roomId);

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      const queryHostToken = url.searchParams.get('host')?.trim();
      if (queryHostToken) {
        saveHostToken(roomId, queryHostToken);
        resolvedToken = queryHostToken;
        // Strip ?host=... from URL immediately for security & clean sharing
        url.searchParams.delete('host');
        const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
        window.history.replaceState({}, '', cleanUrl);
        setDelegationToast(
          '호스트 권한을 전달받았습니다. 이제 이 기기에서도 방을 관리할 수 있습니다.'
        );
      }
    }

    setHostToken(resolvedToken);
    setSelectedSelfId(getStoredSelfParticipantId(roomId));
  }, [roomId]);

  // Force-fetch latest room state from Firebase RTDB
  const refreshRoom = useCallback(async () => {
    if (!isFirebaseConfigured) return;
    setIsRefreshing(true);
    try {
      forceReconnectDb();
      const latest = await fetchRoomSnapshot(roomId);
      setRoom(latest);
      setErrorMessage(null);
    } catch {
      // Keep current state if transient network hiccup
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 350);
    }
  }, [roomId]);

  // Subscribe to realtime room updates
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    const unsubscribe = subscribeToRoom(
      roomId,
      (nextRoom) => {
        setRoom(nextRoom);
        setIsLoading(false);
      },
      (err) => {
        setErrorMessage(err.message);
        setIsLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [roomId]);

  // Monitor Firebase `.info/connected` and refresh on reconnect
  useEffect(() => {
    if (!isFirebaseConfigured) return;

    const unsubscribe = subscribeToConnectionState((connected) => {
      setIsConnected(connected);
      if (!connected) {
        wasDisconnectedRef.current = true;
      } else if (wasDisconnectedRef.current) {
        wasDisconnectedRef.current = false;
        void refreshRoom();
      }
    });

    return () => {
      unsubscribe();
    };
  }, [refreshRoom]);

  // Mobile / KakaoTalk in-app browser foreground resume handling
  useEffect(() => {
    if (!isFirebaseConfigured || typeof document === 'undefined') return;

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void refreshRoom();
      }
    };

    const handleOnlineOrShow = () => {
      void refreshRoom();
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('pageshow', handleOnlineOrShow);
    window.addEventListener('online', handleOnlineOrShow);

    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('pageshow', handleOnlineOrShow);
      window.removeEventListener('online', handleOnlineOrShow);
    };
  }, [refreshRoom]);

  const isTrueHost = Boolean(room && hostToken && room.hostToken === hostToken);
  const canControl = Boolean(isTrueHost || room?.allowEveryoneControl);

  const validSelectedSelfId = useMemo(() => {
    if (!room || !selectedSelfId) return null;
    return room.participants.some((p) => p.id === selectedSelfId)
      ? selectedSelfId
      : null;
  }, [room, selectedSelfId]);

  const seatById = useMemo(() => {
    const map = new Map<string, RoomState['seats'][number]>();
    if (!room) return map;
    for (const s of room.seats) {
      map.set(s.id, s);
    }
    return map;
  }, [room]);

  // Clear local sequential banners when room returns to waiting
  useEffect(() => {
    if (room?.status === 'waiting') {
      setIsSequentialAnimating(false);
      setPendingRevealSeatId(null);
      setLatestAssignedSeatId(null);
      setSequentialResultBanner(null);
      setSequentialError(null);
    }
  }, [room?.status]);

  // Cleanup highlight timer on unmount
  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // Also briefly highlight newly picked seats in self_pick mode
  useEffect(() => {
    const pickedSeatId = room?.drawSession?.lastPick?.seatId;
    if (room?.controlMode !== 'self_pick' || !pickedSeatId) return;
    setLatestAssignedSeatId(pickedSeatId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setLatestAssignedSeatId(null);
    }, 2800);
  }, [room?.controlMode, room?.drawSession?.lastPick?.pickedAt, room?.drawSession?.lastPick?.seatId]);

  const handleSequentialStateChange = useCallback(
    (state: {
      isAnimating: boolean;
      pendingSeatId: string | null;
      revealedSeatId: string | null;
      triggeredAt: number | null;
    }) => {
      setIsSequentialAnimating(state.isAnimating);
      setPendingRevealSeatId(state.pendingSeatId);

      if (!state.isAnimating && state.revealedSeatId) {
        setLatestAssignedSeatId(state.revealedSeatId);
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current);
        }
        highlightTimerRef.current = window.setTimeout(() => {
          setLatestAssignedSeatId(null);
        }, 2800);

        const activeDraw = room?.activeDraw;
        const revealedSeat = seatById.get(state.revealedSeatId);
        if (activeDraw && revealedSeat) {
          setSequentialResultBanner(
            `${activeDraw.participantName}님 → ${formatSeatLongLabel(
              revealedSeat
            )} 배정!`
          );
        }
      }
    },
    [room?.activeDraw, seatById]
  );

  async function handleHostSequentialPick(participantId: string) {
    if (!canControl || isPickingSequential || isSequentialAnimating) return;
    setSequentialError(null);
    setSequentialResultBanner(null);
    setIsPickingSequential(true);
    setActiveTab('draw');
    try {
      await pickSeatForParticipantByHost(roomId, hostToken, participantId);
    } catch (err) {
      setSequentialError(
        err instanceof Error ? err.message : '추첨 실행에 실패했습니다.'
      );
    } finally {
      setIsPickingSequential(false);
    }
  }

  async function handleCopyLink() {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/room/${roomId}`;
    const ok = await copyTextSafe(shareUrl);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    }
  }

  async function handleQuickCopySummary() {
    if (!room) return;
    const summary = buildSeatSummaryText(room);
    const ok = await copyTextSafe(summary);
    if (ok) {
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
    }
  }

  function handleOpenShareModal(action: 'png' | 'text' | null) {
    setShareInitialAction(action);
    setShareModalOpen(true);
  }

  function handleSelectSelf(participantId: string) {
    setSelectedSelfId(participantId);
    saveSelfParticipantId(roomId, participantId);
  }

  async function handleConfirmReset() {
    if (!canControl || isResetting) return;
    setIsResetting(true);
    try {
      await resetSeatAssignments(roomId, hostToken);
      setShowResetConfirm(false);
      setActiveTab('draw');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : '초기화에 실패했습니다.'
      );
    } finally {
      setIsResetting(false);
    }
  }

  // 1. Missing Firebase env fallback
  if (!isFirebaseConfigured) {
    return (
      <div className="min-h-dvh bg-slate-50 px-4 py-12">
        <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="space-y-2">
              <h1 className="text-base font-bold text-slate-900">
                Firebase 환경 변수가 설정되지 않았습니다
              </h1>
              <p className="text-xs leading-relaxed text-slate-600">
                실시간 대기실 기능을 사용하려면{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                  .env.local.example
                </code>
                을 참고하여{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                  .env.local
                </code>{' '}
                파일에 아래 키를 설정한 뒤 서버를 재시작해 주세요.
              </p>
              <ul className="list-disc pl-4 font-mono text-xs text-amber-800">
                {missingFirebaseEnvVars.map((envKey) => (
                  <li key={envKey}>{envKey}</li>
                ))}
              </ul>
              <Link
                href="/"
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                홈으로 돌아가기
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Loading state
  if (isLoading) {
    return <RoomPageLoadingFallback />;
  }

  // 3. Error or Room not found
  if (errorMessage || !room) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">
            {errorMessage ? '연결 오류가 발생했습니다' : '방을 찾을 수 없습니다'}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {errorMessage ||
              `입력하신 방 코드(${roomId})가 존재하지 않거나 종료된 방입니다.`}
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            <ArrowLeft className="h-4 w-4" />새 방 만들기
          </Link>
        </div>
      </div>
    );
  }

  const statusMeta = ROOM_STATUS_META[room.status];
  const lastPickSeat = room.drawSession?.lastPick?.seatId
    ? seatById.get(room.drawSession.lastPick.seatId)
    : null;

  return (
    <div className="min-h-dvh bg-slate-50 pb-14">
      {/* Top Room Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/"
              aria-label="TeamSeat 홈으로"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white transition hover:bg-blue-700"
            >
              <LayoutGrid className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
                  {room.title}
                </h1>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                >
                  {statusMeta.label}
                </span>
                {isTrueHost && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                    <Crown className="h-3 w-3 text-amber-400" />
                    방장
                  </span>
                )}
                {room.allowEveryoneControl && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                    <Unlock className="h-3 w-3" />
                    공동 관리
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span>
                  코드{' '}
                  <span className="font-mono font-semibold text-slate-700">
                    {room.id}
                  </span>{' '}
                  · {room.participants.length}명 ·{' '}
                  {TABLE_LAYOUT_META[room.tableLayout].label} {room.tableCount}
                  개
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                    isConnected ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  {isConnected ? (
                    <>
                      <Wifi className="h-3 w-3" />
                      실시간 연결됨
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3 w-3" />
                      재연결 중...
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => void refreshRoom()}
              disabled={isRefreshing}
              aria-label="방 상태 새로고침"
              title="최신 상태 새로고침"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">새로고침</span>
            </button>
            {canControl && room.status !== 'waiting' && (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">다시 뽑기</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyLink}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                copiedLink
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700'
              }`}
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  복사됨
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  링크 복사
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Host Delegation Acquisition Toast */}
      {delegationToast && (
        <div className="mx-auto mt-3 max-w-5xl px-4 sm:px-6">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
            <span className="flex items-center gap-2">
              <Crown className="h-4 w-4 shrink-0 text-amber-500" />
              {delegationToast}
            </span>
            <button
              type="button"
              onClick={() => setDelegationToast(null)}
              className="rounded px-2 py-0.5 text-[11px] text-emerald-700 hover:bg-emerald-100"
            >
              닫기
            </button>
          </div>
        </div>
      )}

      {/* Completed Result Share Banner */}
      {room.status === 'completed' && !isSequentialAnimating && (
        <div className="mx-auto mt-4 max-w-5xl px-4 sm:px-6">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-blue-200 bg-slate-900 p-4 text-white shadow-sm sm:flex-row sm:items-center sm:px-5">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <p className="text-sm font-bold">
                  모든 자리 배정이 완료되었습니다!
                </p>
                <p className="text-xs text-slate-300">
                  배치표 PNG 이미지나 카톡용 텍스트로 팀원들에게 결과를 공유해
                  보세요.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenShareModal('png')}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 sm:flex-none"
              >
                <Download className="h-3.5 w-3.5" />
                PNG 저장
              </button>
              <button
                type="button"
                onClick={handleQuickCopySummary}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20 sm:flex-none"
              >
                {copiedSummary ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    텍스트 복사됨
                  </>
                ) : (
                  <>
                    <MessageSquareText className="h-3.5 w-3.5" />
                    카톡 텍스트 복사
                  </>
                )}
              </button>
              {canControl && (
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(true)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-white/20 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  다시 뽑기
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Grid */}
      <main className="mx-auto mt-5 grid max-w-5xl grid-cols-1 gap-6 px-4 sm:px-6 lg:grid-cols-12">
        {/* Left / Primary Column */}
        <div className="space-y-5 lg:col-span-7">
          {/* View Switcher Tabs + Share Button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
              <button
                type="button"
                onClick={() => setActiveTab('draw')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  activeTab === 'draw'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Gamepad2 className="h-3.5 w-3.5" />
                추첨 화면
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('seatmap')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  activeTab === 'seatmap'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                실시간 자리 배치도
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleOpenShareModal(null)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-blue-400 hover:text-blue-700"
            >
              <Share2 className="h-3.5 w-3.5" />
              결과 공유
            </button>
          </div>

          {/* Live Self-Pick Activity Banner */}
          {room.controlMode === 'self_pick' &&
            room.drawSession?.lastPick &&
            room.status === 'drawing' && (
              <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900">
                <span>
                  방금{' '}
                  <strong>{room.drawSession.lastPick.participantName}</strong>
                  님이{' '}
                  <strong className="font-mono">
                    {lastPickSeat
                      ? formatSeatShortLabel(lastPickSeat)
                      : room.drawSession.lastPick.seatId}
                  </strong>{' '}
                  좌석을 뽑았습니다!
                </span>
              </div>
            )}

          {/* Host Sequential Draw Controls & Spectator Live Status */}
          {room.controlMode === 'host_sequential' && (
            <section className="rounded-2xl border border-blue-200 bg-white p-4 shadow-xs sm:p-5">
              {/* Live status strip for both Host and Spectators */}
              {isSequentialAnimating && room.activeDraw ? (
                <div className="mb-3 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-bold text-blue-900">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
                  <span>
                    현재 [{room.activeDraw.participantName}]님 자리 추첨 중...
                  </span>
                </div>
              ) : sequentialResultBanner ? (
                <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{sequentialResultBanner}</span>
                </div>
              ) : !canControl ? (
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700">
                  <Sparkles className="h-4 w-4 shrink-0 text-blue-600" />
                  <span>
                    {room.status === 'completed'
                      ? '모든 참가자의 순차 추첨이 완료되었습니다.'
                      : '방장이 추첨할 참가자를 선택하면 실시간으로 게임이 재생됩니다.'}
                  </span>
                </div>
              ) : null}

              {canControl && (
                <div>
                  <div className="mb-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-blue-600" />
                      <h2 className="text-xs font-bold text-slate-900 sm:text-sm">
                        한 명씩 추첨하기
                      </h2>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      남은 인원{' '}
                      {
                        room.participants.filter((p) => !p.assignedSeatId)
                          .length
                      }
                      명 / {room.participants.length}명
                    </span>
                  </div>

                  {sequentialError && (
                    <p className="mb-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                      {sequentialError}
                    </p>
                  )}

                  {room.participants.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {room.participants.map((p) => {
                        const isCurrentlyDrawing =
                          isSequentialAnimating &&
                          room.activeDraw?.participantId === p.id;
                        const isAssigned =
                          Boolean(p.assignedSeatId) && !isCurrentlyDrawing;
                        const assignedSeat = p.assignedSeatId
                          ? seatById.get(p.assignedSeatId)
                          : null;
                        const disabled =
                          isAssigned ||
                          isCurrentlyDrawing ||
                          isSequentialAnimating ||
                          isPickingSequential;

                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={disabled}
                            onClick={() => handleHostSequentialPick(p.id)}
                            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                              isCurrentlyDrawing
                                ? 'border-blue-600 bg-blue-600 text-white shadow-sm animate-pulse'
                                : isAssigned
                                ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                                : 'border-blue-300 bg-white text-slate-800 shadow-2xs hover:border-blue-600 hover:bg-blue-50 hover:text-blue-900 disabled:cursor-not-allowed disabled:opacity-50'
                            }`}
                          >
                            {isCurrentlyDrawing ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                {p.name} 추첨 중...
                              </>
                            ) : isAssigned ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                <span>{p.name}</span>
                                {assignedSeat && (
                                  <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                                    {formatSeatShortLabel(assignedSeat)}
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <span>{p.name}</span>
                                <span className="text-[10px] font-medium text-blue-600">
                                  추첨
                                </span>
                              </>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      오른쪽 방장 설정 패널에서 참가자를 먼저 등록해 주세요.
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Active Draw Stage (visible on 'draw' tab) */}
          {activeTab === 'draw' && (
            <section
              id="draw-stage-slot"
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {DRAW_METHOD_META[room.drawMethod].label}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {CONTROL_MODE_META[room.controlMode].label} ·{' '}
                    {DRAW_METHOD_META[room.drawMethod].description}
                  </p>
                </div>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  {room.participants.length}명 참여
                </span>
              </div>

              {room.drawMethod === 'ladder' && (
                <LadderGame
                  room={room}
                  isHost={canControl}
                  hostToken={hostToken}
                  selectedSelfId={validSelectedSelfId}
                  onSequentialStateChange={handleSequentialStateChange}
                />
              )}
              {room.drawMethod === 'ball' && (
                <BallDrawGame
                  room={room}
                  isHost={canControl}
                  hostToken={hostToken}
                  selectedSelfId={validSelectedSelfId}
                  onSequentialStateChange={handleSequentialStateChange}
                />
              )}
              {room.drawMethod === 'roulette' && (
                <RouletteGame
                  room={room}
                  isHost={canControl}
                  hostToken={hostToken}
                  selectedSelfId={validSelectedSelfId}
                  onSequentialStateChange={handleSequentialStateChange}
                />
              )}
            </section>
          )}

          {/* Real-time Seat Map (Always mounted so PNG capture works from any tab) */}
          <SeatMapView
            room={room}
            highlightParticipantId={validSelectedSelfId}
            latestAssignedSeatId={latestAssignedSeatId}
            pendingRevealSeatId={pendingRevealSeatId}
            captureRef={seatMapCaptureRef}
          />
        </div>

        {/* Right Column: Host Control Panel OR Participant Panel */}
        <div className="space-y-5 lg:col-span-5">
          {/* Self-pick name selector for both Host (if participating) and Participants */}
          {room.controlMode === 'self_pick' && (
            <section className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 shadow-2xs sm:p-5">
              <div className="flex items-center gap-2 text-blue-900">
                <UserCheck className="h-4 w-4 text-blue-600" />
                <h2 className="text-xs font-bold sm:text-sm">
                  내 이름 선택 (각자 직접 뽑기)
                </h2>
              </div>
              <p className="mt-1 text-xs text-blue-700">
                아래 명단에서 본인 이름을 선택한 뒤 추첨 화면에서 직접 자리를
                뽑아 주세요.
              </p>

              {room.participants.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {room.participants.map((p) => {
                    const isMe = validSelectedSelfId === p.id;
                    const seat = p.assignedSeatId
                      ? seatById.get(p.assignedSeatId)
                      : null;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectSelf(p.id)}
                        className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          isMe
                            ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                            : seat
                            ? 'border-slate-200 bg-white/80 text-slate-500'
                            : 'border-blue-200 bg-white text-slate-800 hover:border-blue-400'
                        }`}
                      >
                        {isMe ? `✓ ${p.name} (나)` : p.name}
                        {seat && (
                          <span
                            className={`ml-1.5 font-mono text-[10px] ${
                              isMe ? 'text-blue-100' : 'text-blue-600'
                            }`}
                          >
                            {formatSeatShortLabel(seat)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500">
                  아직 등록된 참가자가 없습니다.
                </p>
              )}
            </section>
          )}

          {canControl ? (
            <HostControlPanel
              room={room}
              hostToken={hostToken}
              isTrueHost={isTrueHost}
            />
          ) : (
            <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                    <Users className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      참가자 현황
                    </h2>
                    <p className="text-xs text-slate-500">
                      방장의 설정과 추첨 결과가 실시간으로 동기화됩니다.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-4 p-5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <span className="text-[11px] font-medium text-slate-500">
                      진행 모드
                    </span>
                    <p className="mt-0.5 text-xs font-bold text-slate-900">
                      {CONTROL_MODE_META[room.controlMode].label}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <span className="text-[11px] font-medium text-slate-500">
                      추첨 방식
                    </span>
                    <p className="mt-0.5 text-xs font-bold text-slate-900">
                      {DRAW_METHOD_META[room.drawMethod].label}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="mb-2.5 flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-700">
                      참가자 명단
                    </h3>
                    <span className="text-xs font-semibold text-blue-600">
                      총 {room.participants.length}명
                    </span>
                  </div>
                  {room.participants.length > 0 ? (
                    <ul className="grid grid-cols-2 gap-2">
                      {room.participants.map((p, index) => {
                        const isMe = validSelectedSelfId === p.id;
                        const seat = p.assignedSeatId
                          ? seatById.get(p.assignedSeatId)
                          : null;
                        const hideSeat =
                          (room.controlMode === 'host_batch' &&
                            room.status === 'drawing') ||
                          (isSequentialAnimating &&
                            room.activeDraw?.participantId === p.id);
                        return (
                          <li
                            key={p.id}
                            className={`flex items-center justify-between gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                              isMe
                                ? 'border-blue-300 bg-blue-50 text-blue-900'
                                : 'border-slate-200 bg-slate-50/60 text-slate-800'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-semibold text-slate-600">
                                {index + 1}
                              </span>
                              <span className="truncate">
                                {p.name}
                                {isMe && ' (나)'}
                              </span>
                            </div>
                            {seat && !hideSeat && (
                              <span className="shrink-0 font-mono text-[10px] font-bold text-blue-600">
                                {formatSeatShortLabel(seat)}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
                      방장이 참가자 명단을 입력하면 여기에 실시간으로
                      표시됩니다.
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Share Result Modal (PNG Export + KakaoTalk Summary) */}
      <ShareResultModal
        isOpen={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        room={room}
        captureRef={seatMapCaptureRef}
        initialAction={shareInitialAction}
      />

      {/* Host Reset Confirmation Dialog */}
      {showResetConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                <RotateCcw className="h-5 w-5" />
              </div>
              <div>
                <h2
                  id="reset-confirm-title"
                  className="text-base font-bold text-slate-900"
                >
                  좌석 배정을 초기화할까요?
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  현재 배정된 모든 좌석 결과가 초기화되며, 모든 참가자의 화면이
                  대기 상태로 돌아갑니다.
                </p>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={isResetting}
                onClick={() => setShowResetConfirm(false)}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={handleConfirmReset}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
              >
                {isResetting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                초기화 후 다시 뽑기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
