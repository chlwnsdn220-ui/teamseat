'use client';

import { FormEvent, useState } from 'react';
import {
  Check,
  CircleDot,
  Dices,
  Edit3,
  GitBranch,
  KeyRound,
  LayoutGrid,
  Minus,
  Plus,
  RectangleHorizontal,
  Settings2,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CONTROL_MODE_META,
  ControlMode,
  DRAW_METHOD_META,
  DrawMethod,
  RoomState,
  TABLE_LAYOUT_META,
  TableLayout,
} from '@/types/room';
import {
  addParticipant,
  addParticipantsBulk,
  removeParticipant,
  updateAllowEveryoneControl,
  updateDrawSettings,
  updateParticipantName,
  updateTableSettings,
} from '@/lib/roomService';

interface HostControlPanelProps {
  room: RoomState;
  hostToken: string | null;
  isTrueHost: boolean;
}

async function copyDelegationLinkSafe(text: string): Promise<boolean> {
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

export default function HostControlPanel({
  room,
  hostToken,
  isTrueHost,
}: HostControlPanelProps) {
  const [inputMode, setInputMode] = useState<'single' | 'bulk'>('single');
  const [singleName, setSingleName] = useState('');
  const [bulkText, setBulkText] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const [isBusy, setIsBusy] = useState(false);
  const [copiedDelegationLink, setCopiedDelegationLink] = useState(false);
  const [notice, setNotice] = useState<{
    type: 'info' | 'error';
    message: string;
  } | null>(null);

  function showNotice(type: 'info' | 'error', message: string) {
    setNotice({ type, message });
  }

  async function handleAddSingle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!singleName.trim() || isBusy) return;

    setIsBusy(true);
    setNotice(null);
    try {
      const { participant, wasRenamed } = await addParticipant(
        room.id,
        hostToken,
        singleName
      );
      setSingleName('');
      if (wasRenamed) {
        showNotice(
          'info',
          `중복된 이름이 있어 '${participant.name}'(으)로 자동 등록되었습니다.`
        );
      }
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '참가자 추가에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleAddBulk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!bulkText.trim() || isBusy) return;

    setIsBusy(true);
    setNotice(null);
    try {
      const { added, renamedNames } = await addParticipantsBulk(
        room.id,
        hostToken,
        bulkText
      );
      setBulkText('');
      if (renamedNames.length > 0) {
        const preview = renamedNames
          .slice(0, 3)
          .map((item) => `${item.original}→${item.resolved}`)
          .join(', ');
        showNotice(
          'info',
          `${added.length}명 등록 완료 (중복 이름 자동 변경: ${preview}${
            renamedNames.length > 3 ? ' 외' : ''
          })`
        );
      } else {
        showNotice('info', `${added.length}명의 참가자가 등록되었습니다.`);
      }
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '일괄 등록에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  function startEditing(participantId: string, currentName: string) {
    setEditingId(participantId);
    setEditingName(currentName);
    setNotice(null);
  }

  async function handleSaveEdit(participantId: string) {
    if (!editingName.trim() || isBusy) return;
    setIsBusy(true);
    setNotice(null);
    try {
      const { finalName, wasRenamed } = await updateParticipantName(
        room.id,
        hostToken,
        participantId,
        editingName
      );
      setEditingId(null);
      setEditingName('');
      if (wasRenamed) {
        showNotice(
          'info',
          `중복된 이름이 있어 '${finalName}'(으)로 변경되었습니다.`
        );
      }
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '이름 수정에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRemoveParticipant(participantId: string) {
    if (isBusy) return;
    setIsBusy(true);
    setNotice(null);
    try {
      await removeParticipant(room.id, hostToken, participantId);
      if (editingId === participantId) {
        setEditingId(null);
      }
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '참가자 삭제에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleTableLayoutChange(tableLayout: TableLayout) {
    if (room.tableLayout === tableLayout || isBusy) return;
    setIsBusy(true);
    setNotice(null);
    try {
      await updateTableSettings(room.id, hostToken, { tableLayout });
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '테이블 유형 변경에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleTableCountChange(nextCount: number) {
    const clamped = Math.max(1, Math.min(10, nextCount));
    if (room.tableCount === clamped || isBusy) return;
    setIsBusy(true);
    setNotice(null);
    try {
      await updateTableSettings(room.id, hostToken, { tableCount: clamped });
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '테이블 개수 변경에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleControlModeChange(controlMode: ControlMode) {
    if (room.controlMode === controlMode || isBusy) return;
    setIsBusy(true);
    setNotice(null);
    try {
      await updateDrawSettings(room.id, hostToken, { controlMode });
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '진행 모드 변경에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDrawMethodChange(drawMethod: DrawMethod) {
    if (room.drawMethod === drawMethod || isBusy) return;
    setIsBusy(true);
    setNotice(null);
    try {
      await updateDrawSettings(room.id, hostToken, { drawMethod });
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '추첨 방식 변경에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCopyDelegationLink() {
    if (!hostToken || typeof window === 'undefined') return;
    const delegationUrl = `${window.location.origin}/room/${room.id}?host=${encodeURIComponent(hostToken)}`;
    const ok = await copyDelegationLinkSafe(delegationUrl);
    if (ok) {
      setCopiedDelegationLink(true);
      showNotice(
        'info',
        '호스트 권한 위임 링크가 복사되었습니다. 다른 기기나 팀원에게 전달해 주세요.'
      );
      window.setTimeout(() => setCopiedDelegationLink(false), 2500);
    } else {
      showNotice('error', '링크 복사에 실패했습니다. 다시 시도해 주세요.');
    }
  }

  async function handleToggleAllowEveryone() {
    if (!hostToken || !isTrueHost || isBusy) return;
    const nextValue = !room.allowEveryoneControl;
    setIsBusy(true);
    setNotice(null);
    try {
      await updateAllowEveryoneControl(room.id, hostToken, nextValue);
      showNotice(
        'info',
        nextValue
          ? '모든 참가자에게 인원 수정 및 추첨 진행 권한이 열렸습니다.'
          : '방장 전용 제어 모드로 전환되었습니다.'
      );
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : '권한 설정 변경에 실패했습니다.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  const drawMethodIcons: Record<DrawMethod, typeof GitBranch> = {
    ladder: GitBranch,
    ball: Dices,
    roulette: CircleDot,
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Panel Header */}
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Settings2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">방장 설정 패널</h2>
            <p className="text-xs text-slate-500">
              변경 사항은 모든 참가자 화면에 즉시 동기화됩니다.
            </p>
          </div>
        </div>
        <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
          {isTrueHost ? 'Host Only' : '공동 관리'}
        </span>
      </div>

      {/* Inline Feedback Notice */}
      {notice && (
        <div
          className={`mx-5 mt-4 flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            notice.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-blue-200 bg-blue-50 text-blue-700'
          }`}
        >
          <span>{notice.message}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="알림 닫기"
            className="ml-2 rounded p-0.5 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="divide-y divide-slate-100">
        {/* 1. Participant Management */}
        <div className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-slate-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                참가 인원 관리
              </h3>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                {room.participants.length}명
              </span>
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setInputMode('single')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  inputMode === 'single'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                개별 입력
              </button>
              <button
                type="button"
                onClick={() => setInputMode('bulk')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  inputMode === 'bulk'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                일괄 등록
              </button>
            </div>
          </div>

          {inputMode === 'single' ? (
            <form onSubmit={handleAddSingle} className="flex gap-2">
              <input
                type="text"
                value={singleName}
                onChange={(e) => setSingleName(e.target.value)}
                placeholder="참가자 이름 입력 (예: 김철수)"
                maxLength={20}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
              <button
                type="submit"
                disabled={isBusy || !singleName.trim()}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                추가
              </button>
            </form>
          ) : (
            <form onSubmit={handleAddBulk} className="space-y-2.5">
              <textarea
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                rows={3}
                placeholder={'이름을 쉼표(,) 또는 줄바꿈으로 구분해 붙여넣으세요.\n예: 김철수, 이영희, 박민수, 정수진'}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  중복 이름은 자동으로 번호(예: 김철수2)가 붙습니다.
                </span>
                <button
                  type="submit"
                  disabled={isBusy || !bulkText.trim()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  명단 일괄 추가
                </button>
              </div>
            </form>
          )}

          {/* Participant List */}
          {room.participants.length > 0 ? (
            <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {room.participants.map((participant, index) => {
                const isEditing = editingId === participant.id;
                return (
                  <li
                    key={participant.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                  >
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveEdit(participant.id);
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          autoFocus
                          maxLength={20}
                          className="w-full rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-sm text-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(participant.id)}
                          aria-label="이름 저장"
                          className="rounded-lg bg-blue-600 p-1.5 text-white hover:bg-blue-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="수정 취소"
                          className="rounded-lg bg-slate-200 p-1.5 text-slate-600 hover:bg-slate-300"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-600">
                            {index + 1}
                          </span>
                          <span className="truncate text-sm font-medium text-slate-800">
                            {participant.name}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              startEditing(participant.id, participant.name)
                            }
                            aria-label={`${participant.name} 이름 수정`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-blue-600"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleRemoveParticipant(participant.id)
                            }
                            aria-label={`${participant.name} 삭제`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-6 text-center text-xs text-slate-500">
              아직 등록된 참가자가 없습니다. 위 입력창에서 팀원 이름을 추가해
              주세요.
            </div>
          )}
        </div>

        {/* 2. Table Layout & Count */}
        <div className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <LayoutGrid className="h-4 w-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              테이블 형태 및 개수
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Table Shape */}
            <div>
              <span className="mb-2 block text-xs font-medium text-slate-500">
                테이블 유형
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(['rect', 'circle'] as TableLayout[]).map((layout) => {
                  const active = room.tableLayout === layout;
                  const Icon =
                    layout === 'circle' ? CircleDot : RectangleHorizontal;
                  return (
                    <button
                      key={layout}
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleTableLayoutChange(layout)}
                      className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                        active
                          ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Icon
                        className={`mb-1.5 h-4 w-4 ${
                          active ? 'text-blue-600' : 'text-slate-500'
                        }`}
                      />
                      <span
                        className={`text-xs font-semibold ${
                          active ? 'text-blue-900' : 'text-slate-800'
                        }`}
                      >
                        {TABLE_LAYOUT_META[layout].label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Table Count */}
            <div>
              <span className="mb-2 block text-xs font-medium text-slate-500">
                테이블 개수 (1~10개)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy || room.tableCount <= 1}
                  onClick={() => handleTableCountChange(room.tableCount - 1)}
                  aria-label="테이블 개수 줄이기"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <div className="flex h-11 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 font-semibold text-slate-900">
                  {room.tableCount}개 테이블
                </div>
                <button
                  type="button"
                  disabled={isBusy || room.tableCount >= 10}
                  onClick={() => handleTableCountChange(room.tableCount + 1)}
                  aria-label="테이블 개수 늘리기"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                총 {room.seats.length}석 자동 배분
                {room.tableCount > room.participants.length &&
                  room.participants.length > 0 &&
                  ' (빈 좌석 포함)'}
              </p>
            </div>
          </div>
        </div>

        {/* 3. Control Mode */}
        <div className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">진행 모드</h3>
          </div>
          <div className="grid grid-cols-1 gap-2.5">
            {(
              ['host_batch', 'host_sequential', 'self_pick'] as ControlMode[]
            ).map((mode) => {
              const active = room.controlMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleControlModeChange(mode)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    active
                      ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-sm font-semibold ${
                        active ? 'text-blue-900' : 'text-slate-900'
                      }`}
                    >
                      {CONTROL_MODE_META[mode].label}
                    </span>
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                        active
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300'
                      }`}
                    >
                      {active && <Check className="h-2.5 w-2.5" />}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    {CONTROL_MODE_META[mode].description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Draw Method */}
        <div className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Dices className="h-4 w-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">추첨 방식</h3>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(['ladder', 'ball', 'roulette'] as DrawMethod[]).map((method) => {
              const active = room.drawMethod === method;
              const Icon = drawMethodIcons[method];
              return (
                <button
                  key={method}
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleDrawMethodChange(method)}
                  className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition ${
                    active
                      ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Icon
                    className={`mb-2 h-4 w-4 ${
                      active ? 'text-blue-600' : 'text-slate-500'
                    }`}
                  />
                  <span
                    className={`text-sm font-semibold ${
                      active ? 'text-blue-900' : 'text-slate-900'
                    }`}
                  >
                    {DRAW_METHOD_META[method].label}
                  </span>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                    {DRAW_METHOD_META[method].description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* 5. Host Delegation & Open Control (Strict Host Only) */}
        {isTrueHost && hostToken && (
          <div className="space-y-3.5 bg-slate-50/50 p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                호스트 권한 공유 및 위임
              </h3>
            </div>

            {/* 5a. Copy Host Delegation Link */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900">
                    다른 기기·팀원에게 호스트 권한 위임
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                    전용 링크로 접속하면 자동으로 방장 권한이 부여됩니다.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyDelegationLink}
                  className={`inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    copiedDelegationLink
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-300 bg-slate-900 text-white hover:bg-blue-700'
                  }`}
                >
                  {copiedDelegationLink ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      위임 링크 복사됨
                    </>
                  ) : (
                    <>
                      <KeyRound className="h-3.5 w-3.5" />
                      호스트 권한 공유/위임 링크 복사
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* 5b. Allow Everyone Control Toggle */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Unlock className="h-3.5 w-3.5 text-blue-600" />
                    <p className="text-xs font-semibold text-slate-900">
                      모두에게 진행/추첨 권한 열기
                    </p>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                    켜두면 일반 참가자도 인원 수정·테이블 변경·추첨 시작을 함께
                    진행할 수 있습니다.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={room.allowEveryoneControl}
                  disabled={isBusy}
                  onClick={handleToggleAllowEveryone}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:opacity-50 ${
                    room.allowEveryoneControl ? 'bg-blue-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                      room.allowEveryoneControl
                        ? 'translate-x-5'
                        : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
