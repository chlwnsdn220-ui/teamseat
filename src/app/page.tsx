'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  LayoutGrid,
  Link2,
  Loader2,
  Sparkles,
  Users,
} from 'lucide-react';
import { isFirebaseConfigured, missingFirebaseEnvVars } from '@/lib/firebase';
import { createRoom } from '@/lib/roomService';

const TITLE_PRESETS = [
  '부서 정기 회식',
  '신입사원 환영 회식',
  '분기 마감 팀 회식',
  '송년회 자리배치',
];

export default function HomePage() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleCreateRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!isFirebaseConfigured) {
      setErrorMessage(
        'Firebase 환경 변수가 설정되지 않았습니다. .env.local.example을 참고해 .env.local 파일을 작성해 주세요.'
      );
      return;
    }

    setIsCreating(true);
    try {
      const { roomId } = await createRoom(title || '부서 회식 자리배치');
      router.push(`/room/${roomId}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '방을 생성하는 중 문제가 발생했습니다.'
      );
      setIsCreating(false);
    }
  }

  function handleJoinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setErrorMessage('올바른 6자리 방 코드를 입력해 주세요.');
      return;
    }
    router.push(`/room/${cleaned}`);
  }

  return (
    <div className="min-h-dvh bg-slate-50 flex flex-col">
      {/* Top minimal navigation */}
      <header className="w-full border-b border-slate-200/80 bg-white/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs">
              <LayoutGrid className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight text-slate-900">
                TeamSeat
              </span>
              <span className="ml-2 hidden rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 sm:inline-block">
                회식 자리배치
              </span>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500">
            실시간 팀 좌석 추첨
          </span>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-8 text-center">
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
            <Sparkles className="h-3.5 w-3.5" />
            별도 로그인 없이 링크로 바로 참여
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            부서 회식 자리,
            <br className="sm:hidden" /> 공정하고 깔끔하게
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base">
            방장이 인원과 테이블을 설정하고 링크를 공유하면,
            <br className="hidden sm:inline" /> 모든 팀원이 실시간으로 자리배치
            현황을 확인할 수 있습니다.
          </p>
        </div>

        {/* Firebase Env Missing Warning */}
        {!isFirebaseConfigured && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 shadow-xs">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="space-y-1.5">
                <p className="font-semibold">
                  Firebase Realtime Database 설정이 필요합니다
                </p>
                <p className="text-xs leading-relaxed text-amber-800">
                  프로젝트 루트의{' '}
                  <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px]">
                    .env.local.example
                  </code>{' '}
                  파일을{' '}
                  <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px]">
                    .env.local
                  </code>
                  로 복사한 뒤 아래 환경 변수를 입력해 주세요.
                </p>
                <ul className="list-disc pl-4 font-mono text-[11px] text-amber-800">
                  {missingFirebaseEnvVars.map((envKey) => (
                    <li key={envKey}>{envKey}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* Create Room Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <form onSubmit={handleCreateRoom} className="space-y-5">
            <div>
              <label
                htmlFor="room-title"
                className="mb-1.5 block text-sm font-semibold text-slate-800"
              >
                회식 제목
              </label>
              <input
                id="room-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="예: 2026 상반기 마케팅팀 회식"
                maxLength={50}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {TITLE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTitle(preset)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {errorMessage && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={isCreating}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isCreating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />방 생성 중...
                </>
              ) : (
                <>
                  새 자리배치 방 만들기
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Divider */}
          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-medium text-slate-400">
              또는 초대 코드로 참여
            </span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          {/* Join by Code */}
          <form onSubmit={handleJoinRoom} className="flex gap-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="6자리 방 코드 (예: K8M4P2)"
              maxLength={8}
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 font-mono text-sm uppercase tracking-wider text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
            <button
              type="submit"
              className="min-h-[44px] shrink-0 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50"
            >
              입장
            </button>
          </form>
        </section>

        {/* Feature Highlights */}
        <section className="mt-8 grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
            <div className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Link2 className="h-4 w-4" />
            </div>
            <p className="text-xs font-semibold text-slate-800">링크 공유</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              카카오톡에서 바로 접속
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
            <div className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Users className="h-4 w-4" />
            </div>
            <p className="text-xs font-semibold text-slate-800">자동 좌석 계산</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              인원·테이블 균등 배분
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
            <div className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Sparkles className="h-4 w-4" />
            </div>
            <p className="text-xs font-semibold text-slate-800">실시간 동기화</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              새로고침 없이 즉시 반영
            </p>
          </div>
        </section>
      </main>

      <footer className="py-5 text-center text-xs text-slate-400">
        TeamSeat · 깔끔한 부서 회식 자리배치
      </footer>
    </div>
  );
}
