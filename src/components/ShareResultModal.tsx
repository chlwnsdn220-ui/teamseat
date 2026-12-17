'use client';

import { RefObject, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  X,
} from 'lucide-react';
import { buildSeatSummaryText } from '@/lib/drawEngine';
import { RoomState } from '@/types/room';

interface ShareResultModalProps {
  isOpen: boolean;
  onClose: () => void;
  room: RoomState;
  captureRef: RefObject<HTMLDivElement | null>;
  initialAction?: 'png' | 'text' | null;
}

async function copyToClipboardSafe(text: string): Promise<boolean> {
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

export default function ShareResultModal({
  isOpen,
  onClose,
  room,
  captureRef,
  initialAction = null,
}: ShareResultModalProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);

  const summaryText = useMemo(() => buildSeatSummaryText(room), [room]);

  async function handleGenerateAndDownloadPng() {
    if (!captureRef.current) {
      setCaptureError(
        '자리 배치도 영역을 찾을 수 없습니다. 배치도 탭에서 다시 시도해 주세요.'
      );
      return;
    }

    setIsGenerating(true);
    setCaptureError(null);

    try {
      const html2canvas = (await import('html2canvas')).default;
      const canvas = await html2canvas(captureRef.current, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      const dataUrl = canvas.toDataURL('image/png');
      setPreviewDataUrl(dataUrl);

      // Trigger automatic download (browsers that support it will save immediately;
      // KakaoTalk in-app browsers can long-press the preview image below)
      try {
        const link = document.createElement('a');
        const safeTitle = (room.title || 'teamseat')
          .replace(/[^a-zA-Z0-9가-힣_-]/g, '_')
          .slice(0, 30);
        link.download = `${safeTitle}_자리배치.png`;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {
        // Fallback preview is already shown
      }
    } catch (err) {
      console.error('[TeamSeat] PNG capture error:', err);
      setCaptureError(
        '이미지 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleCopySummary() {
    const ok = await copyToClipboardSafe(summaryText);
    if (ok) {
      setCopiedText(true);
      window.setTimeout(() => setCopiedText(false), 2000);
    }
  }

  // Trigger initial action automatically when opened from quick-action buttons
  useEffect(() => {
    if (!isOpen) {
      setPreviewDataUrl(null);
      setCaptureError(null);
      setCopiedText(false);
      return;
    }

    if (initialAction === 'png') {
      void handleGenerateAndDownloadPng();
    } else if (initialAction === 'text') {
      void handleCopySummary();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialAction]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white shadow-xl sm:rounded-2xl">
        {/* Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
          <h2
            id="share-modal-title"
            className="text-base font-bold text-slate-900"
          >
            자리 배치 결과 공유
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* 1. KakaoTalk Text Summary */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <MessageSquareText className="h-4 w-4 text-blue-600" />
                카카오톡용 텍스트 요약
              </span>
              <button
                type="button"
                onClick={handleCopySummary}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  copiedText
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700'
                }`}
              >
                {copiedText ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    복사 완료!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    카톡용 텍스트 복사
                  </>
                )}
              </button>
            </div>
            <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-sans text-xs leading-relaxed text-slate-800">
              {summaryText}
            </pre>
          </div>

          {/* 2. PNG Image Export + KakaoTalk In-App Fallback */}
          <div className="space-y-2.5 border-t border-slate-100 pt-5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <ImageIcon className="h-4 w-4 text-blue-600" />
                배치표 이미지 저장 (PNG)
              </span>
              <button
                type="button"
                disabled={isGenerating}
                onClick={handleGenerateAndDownloadPng}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    생성 중...
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    PNG 저장하기
                  </>
                )}
              </button>
            </div>

            {captureError && (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {captureError}
              </p>
            )}

            {previewDataUrl ? (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-600">
                  카카오톡 인앱 브라우저에서 자동 저장이 안 될 경우,{' '}
                  <strong className="text-slate-900">
                    아래 이미지를 길게 눌러
                  </strong>{' '}
                  사진첩에 저장해 주세요.
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewDataUrl}
                  alt="자리 배치 결과 이미지 미리보기"
                  className="w-full rounded-lg border border-slate-200 bg-white shadow-2xs"
                />
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-4 text-center text-xs text-slate-500">
                &ldquo;PNG 저장하기&rdquo; 버튼을 누르면 고해상도 배치표 이미지가
                생성됩니다.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
