import type {
  CinemaItem,
  ClientMediaCapabilities,
  PlaybackMode,
  Video,
} from '../api/types';
import { formatEpisodeCode } from './cinemaViewModel';

export type StageVideoSource = {
  kind: 'cinema' | 'video' | 'timeline';
  id: string;
  curationKind: 'media_item' | 'video' | 'timeline_asset';
  title: string;
  collectionTitle: string;
  subtitle: string;
  filename: string;
  container: string;
  code: string | null;
  durationSec: number;
  liked: boolean;
  marked: boolean;
  supportsProgress: boolean;
  progress: CinemaItem['progress'];
  fallbackDownloadUrl: string;
};

export function cinemaItemToStageSource(item: CinemaItem): StageVideoSource {
  const code =
    item.seasonNumber !== null || item.episodeNumber !== null
      ? formatEpisodeCode(item.seasonNumber, item.episodeNumber, item.partIndex)
      : null;
  return {
    kind: 'cinema',
    id: item.id,
    curationKind: 'media_item',
    title: item.title,
    collectionTitle: item.titleName || item.title,
    subtitle: item.seriesName,
    filename: item.filename,
    container: item.container,
    code,
    durationSec: item.durationSec || 0,
    liked: item.liked,
    marked: item.marked,
    supportsProgress: true,
    progress: item.progress ?? null,
    fallbackDownloadUrl: `/api/cinema/items/${encodeURIComponent(item.id)}/stream?download=1`,
  };
}

export function studioVideoToStageSource(video: Video): StageVideoSource {
  const dot = video.name.lastIndexOf('.');
  const container = dot > 0 ? video.name.slice(dot + 1).toLowerCase() : 'mp4';
  const code =
    video.number !== null
      ? `No.${String(video.number).padStart(3, '0')}`
      : video.group || null;
  return {
    kind: 'video',
    id: video.id,
    curationKind: 'video',
    title: video.title,
    collectionTitle: video.modelName || video.seriesName || 'Films',
    subtitle: [video.modelName, video.seriesName].filter(Boolean).join(' · '),
    filename: video.name,
    container,
    code,
    durationSec: 0,
    liked: Boolean(video.liked),
    marked: Boolean(video.marked),
    supportsProgress: false,
    progress: null,
    fallbackDownloadUrl: `/api/video/${encodeURIComponent(video.id)}/stream?download=1`,
  };
}

export const PLAYER_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export const SUBTITLE_SIZES = ['sm', 'md', 'lg'] as const;
export type SubtitleSize = (typeof SUBTITLE_SIZES)[number];

export type WebVttCue = {
  startSec: number;
  endSec: number;
  topAligned: boolean;
  text: string;
};

export type BilingualCueLines = {
  primary: string;
  secondary: string | null;
};

export function detectClientMediaCapabilities(
  env: {
    mediaSource?: { isTypeSupported?: (mime: string) => boolean } | null;
    video?: { canPlayType?: (mime: string) => string } | null;
    matchMedia?: ((q: string) => { matches: boolean }) | null;
  } = {},
): ClientMediaCapabilities {
  const ms =
    env.mediaSource !== undefined
      ? env.mediaSource
      : typeof MediaSource !== 'undefined'
        ? MediaSource
        : typeof self !== 'undefined' &&
            'ManagedMediaSource' in self &&
            (
              self as unknown as {
                ManagedMediaSource?: {
                  isTypeSupported?: (mime: string) => boolean;
                };
              }
            ).ManagedMediaSource
          ? (
              self as unknown as {
                ManagedMediaSource: {
                  isTypeSupported?: (mime: string) => boolean;
                };
              }
            ).ManagedMediaSource
          : null;
  const video =
    env.video !== undefined
      ? env.video
      : typeof document !== 'undefined'
        ? document.createElement('video')
        : null;
  const mm =
    env.matchMedia !== undefined
      ? env.matchMedia
      : typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia.bind(window)
        : null;

  const canPlay = (mime: string) => {
    const res = video?.canPlayType?.(mime) || '';
    return res === 'probably' || res === 'maybe';
  };
  const mse = (mime: string) => Boolean(ms?.isTypeSupported?.(mime));

  const hevc =
    mse('video/mp4; codecs="hvc1.1.6.L120.90"') ||
    canPlay('video/mp4; codecs="hvc1.1.6.L120.90"');
  const hevc10 =
    mse('video/mp4; codecs="hvc1.2.4.L150.90"') ||
    canPlay('video/mp4; codecs="hvc1.2.4.L150.90"');
  const dolbyVision =
    canPlay('video/mp4; codecs="dvh1.08.06"') ||
    mse('video/mp4; codecs="dvh1.08.06"');
  const hdr = Boolean(mm?.('(dynamic-range: high)')?.matches);
  const vp9 =
    mse('video/mp4; codecs="vp09.00.41.08"') ||
    canPlay('video/webm; codecs="vp9"');
  const av1 =
    mse('video/mp4; codecs="av01.0.08M.08"') ||
    canPlay('video/mp4; codecs="av01.0.08M.08"');
  const ac3 =
    canPlay('audio/mp4; codecs="ac-3"') || mse('audio/mp4; codecs="ac-3"');
  const eac3 =
    canPlay('audio/mp4; codecs="ec-3"') || mse('audio/mp4; codecs="ec-3"');
  const opus =
    canPlay('audio/mp4; codecs="opus"') || mse('audio/webm; codecs="opus"');
  const hlsNative = canPlay('application/vnd.apple.mpegurl');

  return {
    hevc,
    hevc10,
    hdr,
    dolbyVision,
    vp9,
    av1,
    ac3,
    eac3,
    opus,
    hlsNative,
  };
}

export function formatClock(seconds: number): string {
  const safe =
    Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${mins}:${pad(secs)}`;
}

export function formatRemainingClock(
  currentSec: number,
  durationSec: number,
): string {
  const rem = Math.max(0, (durationSec || 0) - (currentSec || 0));
  return `-${formatClock(rem)}`;
}

export function formatBitrate(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)} Mbps`;
  return `${Math.round(bps / 1000)} kbps`;
}

export function formatPlaybackModeBadge(
  mode: PlaybackMode,
  resolution?: string | null,
): string {
  const base =
    mode === 'direct'
      ? 'Direct Play'
      : mode === 'remux'
        ? 'Zero-Copy Remux'
        : mode === 'audio_transcode'
          ? 'Audio Transcode'
          : mode === 'transcode'
            ? 'Transcode'
            : 'External Player';
  return resolution ? `${base} · ${resolution}` : base;
}

export function computeProgressRatio(
  positionSec: number,
  durationSec: number,
): number {
  if (
    !Number.isFinite(positionSec) ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return 0;
  }
  return Math.max(0, Math.min(1, positionSec / durationSec));
}

export function resolveResumeCandidate(
  items: readonly CinemaItem[],
): CinemaItem | null {
  if (!items.length) return null;
  let best: CinemaItem | null = null;
  let bestUpdated = -1;
  for (const item of items) {
    const p = item.progress;
    if (p && !p.completed && p.positionSec >= 10 && p.updatedAt > bestUpdated) {
      best = item;
      bestUpdated = p.updatedAt;
    }
  }
  return best || items[0];
}

export function clampSubtitleOffset(offsetSec: number): number {
  if (!Number.isFinite(offsetSec)) return 0;
  return Math.max(-30, Math.min(30, Math.round(offsetSec * 4) / 4));
}

function parseVttTimestamp(raw: string): number | null {
  const clean = raw.trim();
  const full = /^(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})$/.exec(clean);
  if (full) {
    const ms = Number(full[4].padEnd(3, '0').slice(0, 3));
    return (
      Number(full[1]) * 3600 +
      Number(full[2]) * 60 +
      Number(full[3]) +
      ms / 1000
    );
  }
  const short = /^(\d{1,2}):(\d{2})[.,](\d{1,3})$/.exec(clean);
  if (short) {
    const ms = Number(short[3].padEnd(3, '0').slice(0, 3));
    return Number(short[1]) * 60 + Number(short[2]) + ms / 1000;
  }
  return null;
}

export function parseWebVtt(vttText: string): WebVttCue[] {
  const blocks = String(vttText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split(/\n{2,}/);
  const cues: WebVttCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;
    const timing = lines[timingIdx];
    const [left, right] = timing.split('-->');
    const startSec = parseVttTimestamp(left || '');
    const rightParts = (right || '').trim().split(/\s+/);
    const endSec = parseVttTimestamp(rightParts[0] || '');
    if (startSec === null || endSec === null || endSec <= startSec) continue;
    const settings = rightParts.slice(1).join(' ');
    const topAligned = /\bline:\s*(?:0|[1-2]?\d)%/i.test(settings);
    const text = lines
      .slice(timingIdx + 1)
      .join('\n')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .trim();
    if (!text) continue;
    cues.push({ startSec, endSec, topAligned, text });
  }
  return cues;
}

export function findActiveCues(
  cues: readonly WebVttCue[],
  currentSec: number,
  offsetSec = 0,
): WebVttCue[] {
  if (!cues.length || !Number.isFinite(currentSec)) return [];
  const t = currentSec - (Number.isFinite(offsetSec) ? offsetSec : 0);
  const active: WebVttCue[] = [];
  for (const cue of cues) {
    if (t >= cue.startSec && t <= cue.endSec) {
      active.push(cue);
    }
  }
  return active;
}

const CJK_CHAR_RE = /[\u3400-\u9fff\uf900-\ufaff]/u;
const LATIN_CHAR_RE = /[A-Za-z]/;

export function splitBilingualLines(text: string): BilingualCueLines {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 2) {
    const firstCjk = CJK_CHAR_RE.test(lines[0]);
    const secondCjk = CJK_CHAR_RE.test(lines[1]);
    const firstLatin = LATIN_CHAR_RE.test(lines[0]);
    const secondLatin = LATIN_CHAR_RE.test(lines[1]);
    if (firstCjk && !secondCjk && secondLatin) {
      return { primary: lines[0], secondary: lines[1] };
    }
    if (secondCjk && !firstCjk && firstLatin) {
      return { primary: lines[1], secondary: lines[0] };
    }
  }
  return { primary: lines.join('\n'), secondary: null };
}

export function resolveSeekStrategy({
  targetSec,
  startOffset,
  bufferedRanges,
  protocol,
}: {
  targetSec: number;
  startOffset: number;
  bufferedRanges: readonly [number, number][];
  protocol: 'progressive' | 'hls' | 'external';
}):
  | { type: 'native'; videoTime: number }
  | { type: 'restart_hls'; startSec: number } {
  const clamped = Math.max(0, targetSec);
  if (protocol === 'progressive') {
    return { type: 'native', videoTime: clamped };
  }
  const rel = clamped - startOffset;
  if (rel >= 0) {
    for (const [bStart, bEnd] of bufferedRanges) {
      if (rel >= Math.max(0, bStart - 0.5) && rel <= bEnd + 1.5) {
        return { type: 'native', videoTime: rel };
      }
    }
  }
  return { type: 'restart_hls', startSec: clamped };
}

export type BufferGatePhase = 'startup' | 'rebuffering';

export type BufferGateResult = {
  ready: boolean;
  pct: number;
  targetSec: number;
};

/**
 * Computes contiguous forward buffered seconds from `currentTime`,
 * tolerating micro-gaps up to `holeToleranceSec` without inflating
 * the number across a disjoint future range.
 */
export function computeContiguousBufferAhead(
  ranges: readonly [number, number][],
  currentTime: number,
  holeToleranceSec = 0.5,
): number {
  if (!ranges.length || !Number.isFinite(currentTime)) return 0;
  const pos = Math.max(0, currentTime);
  const sorted = [...ranges]
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    .sort((a, b) => a[0] - b[0]);
  if (!sorted.length) return 0;

  let cursor = pos;
  let matched = false;
  for (const [start, end] of sorted) {
    if (end <= cursor) continue;
    if (start <= cursor + holeToleranceSec) {
      cursor = Math.max(cursor, end);
      matched = true;
    } else {
      break;
    }
  }
  return matched ? Math.max(0, cursor - pos) : 0;
}

/**
 * Shaka/YouTube-style rebuffering hysteresis gate: prevents stuttering
 * "play 0.2s -> stall -> play 0.2s" loops by waiting for a healthy runway
 * before starting or resuming playback.
 */
export function evaluateBufferGate({
  phase,
  bufferAheadSec,
  durationSec,
  currentTime,
  isEnded = false,
}: {
  phase: BufferGatePhase;
  bufferAheadSec: number;
  durationSec: number;
  currentTime: number;
  isEnded?: boolean;
}): BufferGateResult {
  const safeAhead =
    Number.isFinite(bufferAheadSec) && bufferAheadSec > 0 ? bufferAheadSec : 0;
  const remaining =
    Number.isFinite(durationSec) && durationSec > 0
      ? Math.max(0, durationSec - Math.max(0, currentTime))
      : Infinity;

  const baseTarget = phase === 'startup' ? 2.5 : 4.0;
  const shortClipCap =
    Number.isFinite(durationSec) && durationSec > 0 && durationSec < 12
      ? Math.min(1.0, durationSec * 0.4)
      : baseTarget;
  const targetSec = Math.max(
    0.4,
    Math.min(shortClipCap, Math.max(0.4, remaining - 0.5)),
  );

  if (isEnded || (Number.isFinite(remaining) && remaining <= 1.0)) {
    return { ready: true, pct: 100, targetSec };
  }
  const pct = Math.min(100, Math.round((safeAhead / targetSec) * 100));
  return {
    ready: safeAhead >= targetSec,
    pct,
    targetSec,
  };
}

export type HlsRecoveryAction =
  | { action: 'ignore' }
  | { action: 'retry_network'; delayMs: number; nextRetries: number }
  | { action: 'recover_media'; swapAudio: boolean; nextRetries: number }
  | { action: 'fatal'; message: string };

export function decideHlsRecovery({
  type,
  fatal,
  details,
  networkRetries,
  mediaRetries,
  nowMs = Date.now(),
  lastMediaRecoveryMs = 0,
}: {
  type: string;
  fatal: boolean;
  details?: string;
  networkRetries: number;
  mediaRetries: number;
  nowMs?: number;
  lastMediaRecoveryMs?: number;
}): HlsRecoveryAction {
  if (!fatal) return { action: 'ignore' };
  if (type === 'networkError') {
    if (networkRetries < 6) {
      const delayMs = Math.min(4000, 400 * 2 ** networkRetries);
      return {
        action: 'retry_network',
        delayMs,
        nextRetries: networkRetries + 1,
      };
    }
    return {
      action: 'fatal',
      message: `Network interrupted (${details || 'networkError'}). Check NAS connection or try an external player.`,
    };
  }
  if (type === 'mediaError') {
    // Reset media retry budget if previous recovery was over 30s ago.
    const effectiveRetries =
      lastMediaRecoveryMs > 0 && nowMs - lastMediaRecoveryMs > 30_000
        ? 0
        : mediaRetries;
    if (effectiveRetries < 3) {
      return {
        action: 'recover_media',
        swapAudio: effectiveRetries === 1,
        nextRetries: effectiveRetries + 1,
      };
    }
    return {
      action: 'fatal',
      message: `Media decode error (${details || 'mediaError'}). Try 1080p compatibility transcode or an external player.`,
    };
  }
  return {
    action: 'fatal',
    message: `Stream playback error (${details || type || 'fatal'}). Try compatibility transcode or external player.`,
  };
}

export function resolveHlsEngineOrder({
  hlsJsSupported,
  hlsNative,
}: {
  hlsJsSupported: boolean;
  hlsNative: boolean;
}): 'hls.js' | 'native' | 'unsupported' {
  // Always prefer hls.js (MSE on Chrome/Firefox/Edge/macOS Safari, MMS on iOS 17.1+ Safari)
  // over black-box native HLS so VOD-style EVENT streams never snap to live edge.
  if (hlsJsSupported) return 'hls.js';
  if (hlsNative) return 'native';
  return 'unsupported';
}

/**
 * Jellyfin/NAS-grade hls.js configuration:
 * - Strictly anchored at startPosition=0 with live-edge chasing disabled
 * - Deep forward buffer (60s-120s / 256MB for 4K remuxes) + bounded 45s back-buffer
 * - Generous NAS HDD wake-up timeouts & exponential retry policies
 */
export function buildHlsConfig() {
  const retryPolicy = {
    maxNumRetry: 6,
    retryDelayMs: 600,
    maxRetryDelayMs: 4000,
    backoff: 'exponential' as const,
  };
  return {
    enableWorker: true,
    preferManagedMediaSource: true,
    lowLatencyMode: false,
    startPosition: 0,
    liveSyncDurationCount: 3,
    liveMaxLatencyDurationCount: Number.POSITIVE_INFINITY,
    maxLiveSyncPlaybackRate: 1,
    maxBufferLength: 60,
    maxMaxBufferLength: 120,
    maxBufferSize: 256 * 1000 * 1000,
    backBufferLength: 45,
    maxBufferHole: 0.8,
    nudgeOffset: 0.1,
    nudgeMaxRetry: 8,
    highBufferWatchdogPeriod: 2,
    startFragPrefetch: true,
    fragLoadPolicy: {
      default: {
        maxTimeToFirstByteMs: 20_000,
        maxLoadTimeMs: 60_000,
        timeoutRetry: retryPolicy,
        errorRetry: retryPolicy,
      },
    },
    manifestLoadPolicy: {
      default: {
        maxTimeToFirstByteMs: 20_000,
        maxLoadTimeMs: 30_000,
        timeoutRetry: retryPolicy,
        errorRetry: retryPolicy,
      },
    },
    playlistLoadPolicy: {
      default: {
        maxTimeToFirstByteMs: 20_000,
        maxLoadTimeMs: 30_000,
        timeoutRetry: retryPolicy,
        errorRetry: retryPolicy,
      },
    },
  };
}
