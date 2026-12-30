import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Share2,
  X,
} from 'lucide-react';
import { useT } from '../../i18n/dict';
import {
  composeIgStoryCard,
  type IgStoryCardResult,
} from '../../utils/igStoryComposer';
import {
  buildDirectScenarioUrl,
  buildSocialShareUrl,
} from '../../utils/scenarioUrl';
import type { CameraMode, ThemeMode } from '../../types/tad';

export interface ScenarioShareModalProps {
  open: boolean;
  theme: ThemeMode;
  code: string;
  title: string;
  categoryLabel: string;
  description: string;
  clearWidthM?: number;
  weatherText?: string | null;
  cameraMode: CameraMode;
  playheadSec: number;
  onCaptureScene: () => HTMLCanvasElement | null;
  onClose: () => void;
}

const MODAL_SPRING = { type: 'spring' as const, stiffness: 390, damping: 32, mass: 0.9 };

export function ScenarioShareModal({
  open,
  theme,
  code,
  title,
  categoryLabel,
  description,
  clearWidthM,
  weatherText,
  cameraMode,
  playheadSec,
  onCaptureScene,
  onClose,
}: ScenarioShareModalProps) {
  const { locale } = useT();
  const isEn = locale === 'en';

  const [copied, setCopied] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [storyCard, setStoryCard] = useState<IgStoryCardResult | null>(null);

  const directUrl = useMemo(() => buildDirectScenarioUrl(code), [code]);
  const shareUrl = useMemo(() => buildSocialShareUrl(code), [code]);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const canNativeShareFile = useMemo(() => {
    if (!storyCard || typeof navigator === 'undefined') return false;
    if (typeof navigator.canShare !== 'function' || typeof File === 'undefined') {
      return false;
    }
    try {
      const f = new File([storyCard.blob], storyCard.fileName, { type: 'image/png' });
      return navigator.canShare({ files: [f] });
    } catch {
      return false;
    }
  }, [storyCard]);

  // Reset transient state when switching scenario, theme, or closing modal
  useEffect(() => {
    if (!open) {
      setCopied(false);
      setCardError(null);
      setStoryCard(null);
    }
  }, [open, code, theme]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const shareText = isEn
    ? `TAD Taiwan ${code} — ${title} (1:1 Metric 3D Road Physics)`
    : `TAD Taiwan ${code}｜${title}（1:1 台灣道路物理 3D 模擬）`;

  const threadsIntentUrl = `https://www.threads.net/intent/post?text=${encodeURIComponent(
    `${shareText}\n${shareUrl}`
  )}`;

  const xIntentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(
    shareText
  )}&url=${encodeURIComponent(shareUrl)}`;

  const handleCopyLink = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }, [shareUrl]);

  const handleNativeShare = useCallback(async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: `TAD Taiwan ${code} — ${title}`,
        text: shareText,
        url: shareUrl,
      });
    } catch {
      // user cancelled native share sheet
    }
  }, [canNativeShare, code, title, shareText, shareUrl]);

  const handleGenerateStoryCard = useCallback(async () => {
    setGenerating(true);
    setCardError(null);
    try {
      const snapshot = onCaptureScene();
      if (!snapshot) {
        throw new Error(
          isEn
            ? '3D canvas is not ready yet. Please try again in a moment.'
            : '3D 畫布尚未就緒，請稍候再試一次。'
        );
      }
      const result = await composeIgStoryCard({
        theme,
        locale,
        code,
        title,
        categoryLabel,
        description,
        clearWidthM,
        weatherText,
        cameraMode,
        playheadSec,
        sceneSnapshot: snapshot,
      });
      setStoryCard(result);
    } catch (err) {
      setCardError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to generate PNG card.'
            : '產出分享圖失敗，請重試。'
      );
    } finally {
      setGenerating(false);
    }
  }, [
    onCaptureScene,
    theme,
    locale,
    code,
    title,
    categoryLabel,
    description,
    clearWidthM,
    weatherText,
    cameraMode,
    playheadSec,
    isEn,
  ]);

  const handleDownloadCard = useCallback(() => {
    if (!storyCard) return;
    const url = URL.createObjectURL(storyCard.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = storyCard.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [storyCard]);

  const handleShareCardFile = useCallback(async () => {
    if (!storyCard || !canNativeShareFile) return;
    try {
      const file = new File([storyCard.blob], storyCard.fileName, { type: 'image/png' });
      await navigator.share({
        title: `TAD Taiwan ${code}`,
        text: shareText,
        files: [file],
      });
    } catch {
      // cancelled
    }
  }, [storyCard, canNativeShareFile, code, shareText]);

  return (
    <AnimatePresence>
      {open && (
        <div
          data-testid="scenario-share-modal-backdrop"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[var(--bg-overlay-scrim)] backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            key="scenario-share-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-modal-heading"
            data-testid="scenario-share-modal"
            data-lenis-prevent
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={MODAL_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="surface-matte-stone tad-specular-top w-full max-w-[460px] max-h-[90dvh] overflow-y-auto tad-scroll rounded-[14px] text-[var(--color-text-primary)]"
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-[var(--color-border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-mono-tech text-[10.5px] tracking-[0.14em] uppercase text-[var(--color-gold)]">
                  {isEn ? 'SHARE SCENARIO' : '分享此模擬情境'}
                </div>
                <h2
                  id="share-modal-heading"
                  className="text-[14.5px] font-semibold text-[var(--color-text-primary)] truncate mt-0.5"
                >
                  <span className="font-mono-tech text-[var(--color-brand-orange)] mr-1.5">
                    {code}
                  </span>
                  <span>{title}</span>
                </h2>
              </div>

              <button
                type="button"
                data-testid="share-modal-close"
                aria-label={isEn ? 'Close share dialog' : '關閉分享視窗'}
                onClick={onClose}
                className="w-8 h-8 rounded-[8px] surface-inset inline-flex items-center justify-center text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* 1. Direct URL Copy */}
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--color-text-secondary)]">
                  {isEn ? 'Direct Scenario Link' : '情境獨立連結'}
                </div>
                <div className="flex items-center gap-2">
                  <div
                    data-testid="share-direct-url-display"
                    title={directUrl}
                    className="surface-inset flex-1 min-w-0 h-9 px-3 rounded-[8px] flex items-center font-mono-tech text-[11.5px] text-[var(--color-text-secondary)] truncate select-all"
                  >
                    {directUrl.replace(/^https?:\/\//, '')}
                  </div>
                  <button
                    type="button"
                    data-testid="share-copy-link-btn"
                    onClick={() => void handleCopyLink()}
                    className={`h-9 px-3.5 rounded-[8px] text-[12px] font-semibold inline-flex items-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer shrink-0 ${
                      copied
                        ? 'bg-[var(--status-safe)] text-[#F5F1E8]'
                        : 'bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)]'
                    }`}
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>
                      {copied
                        ? isEn
                          ? 'Copied'
                          : '已複製'
                        : isEn
                          ? 'Copy Link'
                          : '複製連結'}
                    </span>
                  </button>
                </div>
              </div>

              {/* 2 & 3 & 4. Threads, X, and Conditional System Native Share */}
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={threadsIntentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="share-threads-btn"
                  className="surface-inset h-9 px-3 rounded-[8px] inline-flex items-center justify-center gap-1.5 text-[12px] font-medium text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] transition-all"
                >
                  <span>{isEn ? 'Share on Threads' : '分享至 Threads'}</span>
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>

                <a
                  href={xIntentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="share-x-btn"
                  className="surface-inset h-9 px-3 rounded-[8px] inline-flex items-center justify-center gap-1.5 text-[12px] font-medium text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] transition-all"
                >
                  <span>{isEn ? 'Share on X' : '分享至 X'}</span>
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>

                {canNativeShare && (
                  <button
                    type="button"
                    data-testid="share-native-btn"
                    onClick={() => void handleNativeShare()}
                    className="col-span-2 surface-inset h-9 px-3 rounded-[8px] inline-flex items-center justify-center gap-1.5 text-[12px] font-medium text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[var(--color-gold)]" />
                    <span>{isEn ? 'System Native Share' : '使用系統原生分享'}</span>
                  </button>
                )}
              </div>

              {/* 5. Instagram Story 1080×1920px PNG Generator */}
              <div className="pt-3 border-t border-[var(--color-border-subtle)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[12.5px] font-semibold text-[var(--color-text-primary)]">
                      {isEn
                        ? 'Instagram Story Share Card (1080 × 1920)'
                        : '產生 Instagram 限時動態分享卡（1080 × 1920）'}
                    </div>
                    <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                      {isEn
                        ? 'Captures the live 3D frame synchronously with a local QR code. Save image and share to Instagram Stories.'
                        : '同步擷取目前 3D 模擬實景與本地 QR Code；儲存後分享至 Instagram 限時動態。'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="share-generate-ig-btn"
                  disabled={generating}
                  onClick={() => void handleGenerateStoryCard()}
                  className="surface-brushed-metal w-full h-10 px-4 rounded-[9px] inline-flex items-center justify-center gap-2 text-[12.5px] font-semibold text-[var(--color-text-primary)] hover:border-[var(--color-brand-orange)] active:scale-[0.98] disabled:opacity-55 transition-all cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-[var(--color-brand-orange)] shrink-0" />
                  <span>
                    {generating
                      ? isEn
                        ? 'Rendering 1080 × 1920 PNG…'
                        : '正在合成 1080 × 1920 PNG…'
                      : storyCard
                        ? isEn
                          ? 'Re-capture Current 3D Frame'
                          : '重新擷取目前 3D 畫面'
                        : isEn
                          ? 'Generate 1080 × 1920 Story Card'
                          : '產生 1080 × 1920 限動分享卡'}
                  </span>
                </button>

                {cardError && (
                  <div className="text-[11.5px] text-[var(--status-danger)] px-3 py-2 rounded-[8px] surface-inset">
                    {cardError}
                  </div>
                )}

                {storyCard && (
                  <div
                    data-testid="ig-story-result"
                    className="space-y-3 pt-1"
                  >
                    <div className="surface-inset rounded-[10px] p-2.5 flex justify-center">
                      <img
                        src={storyCard.dataUrl}
                        alt={`TAD Taiwan ${code} Instagram Story Card`}
                        data-testid="ig-story-preview-img"
                        data-card-width={storyCard.width}
                        data-card-height={storyCard.height}
                        data-qr-url={storyCard.qrUrl}
                        className="max-h-[300px] w-auto rounded-[8px] border border-[var(--color-border)] shadow-md"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canNativeShareFile && (
                        <button
                          type="button"
                          data-testid="share-native-file-btn"
                          onClick={() => void handleShareCardFile()}
                          className="flex-1 h-9 px-3 rounded-[8px] bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Share Image' : '分享圖片檔'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid="share-download-ig-btn"
                        onClick={handleDownloadCard}
                        className={`${
                          canNativeShareFile
                            ? 'flex-1 surface-inset text-[var(--color-text-primary)]'
                            : 'w-full bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)]'
                        } h-9 px-3 rounded-[8px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer`}
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isEn ? 'Download 1080×1920 PNG' : '一鍵下載 PNG（儲存後分享至 IG 限動）'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
