import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Activity,
  AudioLines,
  Bookmark,
  ChevronLeft,
  Copy,
  Download,
  ExternalLink,
  Film,
  Gauge,
  Heart,
  Keyboard,
  ListVideo,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  TriangleAlert,
  Volume1,
  Volume2,
  VolumeX,
  X,
  Zap,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  CinemaItem,
  PlaybackSessionResponse,
  TimelineAsset,
  Video,
  WatchProgress,
} from '../api/types';
import {
  type BufferGatePhase,
  PLAYER_SPEEDS,
  type StageVideoSource,
  type SubtitleSize,
  type WebVttCue,
  buildHlsConfig,
  cinemaItemToStageSource,
  clampStageValue,
  clampSubtitleOffset,
  computeContiguousBufferAhead,
  computeProgressRatio,
  decideHlsRecovery,
  detectClientMediaCapabilities,
  evaluateBufferGate,
  findActiveCues,
  formatBitrate,
  formatClock,
  formatPlaybackModeBadge,
  formatRemainingClock,
  parseWebVtt,
  resolveHlsEngineOrder,
  resolveSeekStrategy,
  splitBilingualLines,
  studioVideoToStageSource,
  timelineAssetToStageSource,
} from '../viewmodels';
import { useCurationItem } from './curation-context';
import {
  BurstParticles,
  StageHelpOverlay,
  StageMenuItem,
  type StageNoticeItem,
  StageNotices,
  StagePopoverMenu,
  StageSegmented,
  StageSwitchRow,
  useDialogFocusTrap,
  useReducedMotion,
  useStageDockHeight,
  useStageGlassLight,
  useStageTooltips,
  useWakeLock,
} from './stage-ui';

export type PlaybackSource =
  | { kind: 'cinema'; item: CinemaItem; playlist?: CinemaItem[] }
  | { kind: 'video'; video: Video; playlist?: Video[] }
  | { kind: 'timeline'; asset: TimelineAsset; playlist?: TimelineAsset[] };

type HlsInstance = {
  loadSource(url: string): void;
  attachMedia(video: HTMLVideoElement): void;
  startLoad(startPosition?: number): void;
  recoverMediaError(): void;
  swapAudioCodec(): void;
  on(event: string, cb: (...args: unknown[]) => void): void;
  destroy(): void;
};

type FeedbackState = {
  key: number;
  icon: ReactNode;
  text: string;
  meter?: number;
};

type SeekHintState = {
  key: number;
  side: 'l' | 'r';
  delta: number;
};

const PLAYER_SHORTCUTS: readonly [string, string][] = [
  ['Space K', 'Play / pause'],
  ['← →', 'Seek 10s'],
  ['J L', 'Seek 15s'],
  ['0–9', 'Jump to 0–90%'],
  ['↑ ↓', 'Volume'],
  ['M', 'Mute'],
  ['< >', 'Speed'],
  ['C', 'Subtitles on / off'],
  ['[ ]', 'Subtitle timing ∓0.25s'],
  ['I', 'Stream stats'],
  ['N P', 'Next / previous'],
  ['F', 'Fullscreen'],
  ['?', 'Shortcuts'],
  ['Esc', 'Close'],
];

export function CinemaPlayer({
  client,
  source,
  onSelectCinemaItem,
  onSelectVideo,
  onSelectTimelineAsset,
  onProgressChange,
  onClose,
}: {
  client: Client;
  source: PlaybackSource;
  onSelectCinemaItem?: (next: CinemaItem) => void;
  onSelectVideo?: (next: Video) => void;
  onSelectTimelineAsset?: (next: TimelineAsset) => void;
  onProgressChange?: (itemId: string, progress: WatchProgress) => void;
  onClose: () => void;
}) {
  const currentEntry: StageVideoSource = useMemo(
    () =>
      source.kind === 'cinema'
        ? cinemaItemToStageSource(source.item)
        : source.kind === 'timeline'
          ? timelineAssetToStageSource(source.asset)
          : studioVideoToStageSource(source.video),
    [source],
  );

  const playlistEntries: StageVideoSource[] = useMemo(() => {
    if (source.kind === 'cinema') {
      const list = source.playlist?.length ? source.playlist : [source.item];
      return list.map(cinemaItemToStageSource);
    }
    if (source.kind === 'timeline') {
      const list = source.playlist?.length ? source.playlist : [source.asset];
      return list.map(timelineAssetToStageSource);
    }
    const list = source.playlist?.length ? source.playlist : [source.video];
    return list.map(studioVideoToStageSource);
  }, [source]);

  const { liked, marked, toggleLike, toggleMark } = useCurationItem(
    currentEntry.curationKind,
    currentEntry.id,
    currentEntry.liked,
    currentEntry.marked,
  );

  const stageRef = useRef<HTMLDivElement>(null);
  const dockWrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const volRailRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  const hlsRef = useRef<HlsInstance | null>(null);
  const sessionRef = useRef<PlaybackSessionResponse | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedPosRef = useRef<number>(-1);
  const pendingResumeRef = useRef<number | null>(null);
  const launchSeqRef = useRef<number>(0);
  const userPausedRef = useRef<boolean>(false);
  const gatePhaseRef = useRef<BufferGatePhase | null>(null);
  const gateWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hlsEndedRef = useRef<boolean>(false);
  const scrubValueRef = useRef<number | null>(null);
  const recoveryStateRef = useRef({
    networkRetries: 0,
    mediaRetries: 0,
    lastMediaRecoveryMs: 0,
  });

  const reduced = useReducedMotion();
  useDialogFocusTrap(stageRef);
  useStageDockHeight(stageRef, dockWrapRef);
  useStageGlassLight(stageRef);
  const { tooltipNode, hideTooltip } = useStageTooltips(stageRef);

  const clientCaps = useMemo(() => detectClientMediaCapabilities(), []);

  const [session, setSession] = useState<PlaybackSessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [bufferPct, setBufferPct] = useState<number>(0);
  const [bufferAhead, setBufferAhead] = useState<number>(0);
  const [engineLabel, setEngineLabel] = useState<string>('');
  const [stallCount, setStallCount] = useState<number>(0);
  const [recoveryCount, setRecoveryCount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(currentEntry.durationSec || 0);
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);

  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [quality, setQuality] = useState('auto');
  const [audioIndex, setAudioIndex] = useState<number | null>(null);

  const [activeSubId, setActiveSubId] = useState<string | null>(null);
  const [subCues, setSubCues] = useState<WebVttCue[]>([]);
  const [subOffset, setSubOffset] = useState(0);
  const [subSize, setSubSize] = useState<SubtitleSize>('md');

  const [controlsVisible, setControlsVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [ambientOn, setAmbientOn] = useState(true);
  const [ambientReady, setAmbientReady] = useState(false);
  const [autoNext, setAutoNext] = useState(true);
  const [upNextDismissed, setUpNextDismissed] = useState(false);

  const [openMenu, setOpenMenu] = useState<{
    kind: 'external' | 'audio' | 'subs' | 'settings';
    anchor: HTMLElement;
  } | null>(null);

  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const feedbackSeqRef = useRef(0);
  const [seekHint, setSeekHint] = useState<SeekHintState | null>(null);
  const seekHintSeqRef = useRef(0);
  const [likeBurstKey, setLikeBurstKey] = useState(0);
  const [markBurstKey, setMarkBurstKey] = useState(0);

  const [notices, setNotices] = useState<StageNoticeItem[]>([]);
  const noticeSeqRef = useRef(0);

  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverFrac, setHoverFrac] = useState(0);
  const [hoverLeft, setHoverLeft] = useState(0);
  const [scrubbingRail, setScrubbingRail] = useState(false);

  const currentIndex = useMemo(
    () => playlistEntries.findIndex((p) => p.id === currentEntry.id),
    [playlistEntries, currentEntry.id],
  );
  const prevEntry = currentIndex > 0 ? playlistEntries[currentIndex - 1] : null;
  const nextEntry =
    currentIndex >= 0 && currentIndex < playlistEntries.length - 1
      ? playlistEntries[currentIndex + 1]
      : null;

  const selectEntry = useCallback(
    (entry: StageVideoSource) => {
      if (source.kind === 'cinema' && onSelectCinemaItem) {
        const match = source.playlist?.find((p) => p.id === entry.id);
        if (match) onSelectCinemaItem(match);
      } else if (source.kind === 'timeline' && onSelectTimelineAsset) {
        const match = source.playlist?.find((p) => p.id === entry.id);
        if (match) onSelectTimelineAsset(match);
      } else if (source.kind === 'video' && onSelectVideo) {
        const match = source.playlist?.find((p) => p.id === entry.id);
        if (match) onSelectVideo(match);
      }
    },
    [source, onSelectCinemaItem, onSelectTimelineAsset, onSelectVideo],
  );

  const canSwitchPlaylist =
    playlistEntries.length > 1 &&
    ((source.kind === 'cinema' && Boolean(onSelectCinemaItem)) ||
      (source.kind === 'timeline' && Boolean(onSelectTimelineAsset)) ||
      (source.kind === 'video' && Boolean(onSelectVideo)));

  const pushNotice = useCallback(
    ({
      id,
      text,
      icon,
      duration: durMs = 2600,
      action,
    }: {
      id?: string;
      text: string;
      icon: ReactNode;
      duration?: number;
      action?: StageNoticeItem['action'];
    }) => {
      const key = ++noticeSeqRef.current;
      setNotices((prev) => {
        const filtered = id ? prev.filter((n) => n.id !== id) : prev;
        return [
          { key, id, text, icon, duration: durMs, action },
          ...filtered,
        ].slice(0, 3);
      });
      setTimeout(() => {
        setNotices((prev) => prev.filter((n) => n.key !== key));
      }, durMs);
    },
    [],
  );

  const flashFeedback = useCallback(
    (icon: ReactNode, text: string, meter?: number) => {
      const key = ++feedbackSeqRef.current;
      setFeedback({ key, icon, text, meter });
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = setTimeout(() => setFeedback(null), 950);
    },
    [],
  );

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      const v = videoRef.current;
      const stage = stageRef.current;
      if (
        v &&
        !v.paused &&
        !episodesOpen &&
        !showStats &&
        !helpOpen &&
        !openMenu &&
        !errorMsg &&
        !stage?.querySelector(
          '.fs-chrome:hover, .fs-sheet:hover, .fs-menu:hover',
        )
      ) {
        setControlsVisible(false);
      }
    }, 2800);
  }, [episodesOpen, showStats, helpOpen, openMenu, errorMsg]);

  const persistProgress = useCallback(
    (posSec: number, durSec: number, useBeacon = false) => {
      if (!currentEntry.supportsProgress) return;
      const rounded = Math.max(0, Math.floor(posSec));
      if (rounded < 2 && lastSavedPosRef.current < 0) return;
      if (Math.abs(rounded - lastSavedPosRef.current) < 2 && !useBeacon) return;
      lastSavedPosRef.current = rounded;
      const payload = {
        positionSec: rounded,
        durationSec: Math.max(0, Math.floor(durSec)),
      };
      if (
        useBeacon &&
        typeof navigator !== 'undefined' &&
        navigator.sendBeacon
      ) {
        navigator.sendBeacon(
          `/api/cinema/items/${encodeURIComponent(currentEntry.id)}/progress`,
          new Blob([JSON.stringify(payload)], { type: 'application/json' }),
        );
        return;
      }
      void client
        .saveWatchProgress(currentEntry.id, payload)
        .then((res) => onProgressChange?.(currentEntry.id, res.progress))
        .catch(() => {});
    },
    [client, currentEntry.id, currentEntry.supportsProgress, onProgressChange],
  );

  const clearGateWatchdog = useCallback(() => {
    if (gateWatchdogRef.current) {
      clearTimeout(gateWatchdogRef.current);
      gateWatchdogRef.current = null;
    }
  }, []);

  const readBufferRanges = useCallback((video: HTMLVideoElement) => {
    const ranges: [number, number][] = [];
    for (let i = 0; i < video.buffered.length; i++) {
      ranges.push([video.buffered.start(i), video.buffered.end(i)]);
    }
    return ranges;
  }, []);

  const syncBufferMetrics = useCallback(
    (video: HTMLVideoElement) => {
      const ranges = readBufferRanges(video);
      const ahead = computeContiguousBufferAhead(ranges, video.currentTime);
      setBufferAhead(ahead);
      const phase = gatePhaseRef.current;
      if (!phase) return ahead;

      const s = sessionRef.current;
      const totalDur = s?.durationSec || video.duration || duration || 0;
      const absNow = (s?.startOffset || 0) + (video.currentTime || 0);
      const gate = evaluateBufferGate({
        phase,
        bufferAheadSec: ahead,
        durationSec: totalDur,
        currentTime: absNow,
        isEnded: video.ended || hlsEndedRef.current,
      });
      setBufferPct(gate.pct);

      if (gate.ready || video.readyState >= 4) {
        gatePhaseRef.current = null;
        clearGateWatchdog();
        setBuffering(false);
        setBufferPct(100);
        if (!userPausedRef.current && video.paused) {
          void video.play().catch(() => {});
        }
      }
      return ahead;
    },
    [clearGateWatchdog, duration, readBufferRanges],
  );

  const armBufferGate = useCallback(
    (phase: BufferGatePhase, video: HTMLVideoElement) => {
      gatePhaseRef.current = phase;
      setBuffering(true);
      setBufferPct(0);
      clearGateWatchdog();
      gateWatchdogRef.current = setTimeout(() => {
        gateWatchdogRef.current = null;
        if (gatePhaseRef.current === phase) {
          const v = videoRef.current;
          if (v && v.readyState >= 3) {
            gatePhaseRef.current = null;
            setBuffering(false);
            if (!userPausedRef.current && v.paused) {
              void v.play().catch(() => {});
            }
          }
        }
      }, 3500);
      syncBufferMetrics(video);
    },
    [clearGateWatchdog, syncBufferMetrics],
  );

  const destroyHlsClient = useCallback(() => {
    clearGateWatchdog();
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    gatePhaseRef.current = null;
    hlsEndedRef.current = false;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const v = videoRef.current;
    if (v) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
  }, [clearGateWatchdog]);

  const closeActiveServerSession = useCallback(
    (sid: string | null, useBeacon = false) => {
      if (!sid) return;
      if (
        useBeacon &&
        typeof navigator !== 'undefined' &&
        navigator.sendBeacon
      ) {
        navigator.sendBeacon(
          `/api/playback/sessions/${encodeURIComponent(sid)}/close`,
          '{}',
        );
        return;
      }
      void client.closePlaybackSession(sid).catch(() => {});
    },
    [client],
  );

  const startPlaybackApi = useCallback(
    (options: {
      client?: ReturnType<typeof detectClientMediaCapabilities>;
      quality?: string;
      audioIndex?: number | null;
      startSec?: number;
      previousSessionId?: string | null;
    }) =>
      currentEntry.kind === 'cinema'
        ? client.startPlayback(currentEntry.id, options)
        : currentEntry.kind === 'timeline'
          ? client.startTimelinePlayback(currentEntry.id, options)
          : client.startVideoPlayback(currentEntry.id, options),
    [client, currentEntry.id, currentEntry.kind],
  );

  const seekToRef = useRef<(sec: number) => void>(() => {});

  const launchSession = useCallback(
    async ({
      nextQuality,
      nextAudioIndex,
      startSec,
      autoResume = false,
    }: {
      nextQuality: string;
      nextAudioIndex: number | null;
      startSec: number;
      autoResume?: boolean;
    }) => {
      setLoading(true);
      setErrorMsg(null);
      const seq = ++launchSeqRef.current;
      const prevSid = sessionRef.current?.sessionId || null;

      try {
        const res = await startPlaybackApi({
          client: clientCaps,
          quality: nextQuality,
          audioIndex: nextAudioIndex,
          startSec,
          previousSessionId: prevSid,
        });
        if (launchSeqRef.current !== seq) {
          if (res.sessionId) closeActiveServerSession(res.sessionId, false);
          return;
        }

        let targetResume = 0;
        if (
          autoResume &&
          res.progress &&
          !res.progress.completed &&
          res.progress.positionSec >= 10 &&
          (!res.durationSec || res.progress.positionSec < res.durationSec - 15)
        ) {
          targetResume = res.progress.positionSec;
        }

        if (
          targetResume > 0 &&
          res.protocol === 'hls' &&
          Math.abs(res.startOffset - targetResume) > 5
        ) {
          const resumed = await startPlaybackApi({
            client: clientCaps,
            quality: nextQuality,
            audioIndex: nextAudioIndex,
            startSec: targetResume,
            previousSessionId: res.sessionId,
          });
          if (launchSeqRef.current !== seq) {
            if (resumed.sessionId) {
              closeActiveServerSession(resumed.sessionId, false);
            }
            return;
          }
          sessionRef.current = resumed;
          setSession(resumed);
          setDuration(resumed.durationSec || currentEntry.durationSec || 0);
          setCurrentTime(resumed.startOffset);
          setAudioIndex(resumed.selectedAudioIndex);
          pushNotice({
            id: 'resume',
            icon: <RotateCcw size={16} strokeWidth={1.8} aria-hidden="true" />,
            text: `Resumed at ${formatClock(targetResume)}`,
            duration: 6000,
            action: {
              label: 'Start over',
              onClick: () => seekToRef.current(0),
            },
          });
          if (resumed.subtitles.length > 0 && activeSubId === null) {
            setActiveSubId(resumed.subtitles[0].id);
          }
          setLoading(false);
          return;
        }

        sessionRef.current = res;
        setSession(res);
        setDuration(res.durationSec || currentEntry.durationSec || 0);
        setAudioIndex(res.selectedAudioIndex);
        if (targetResume > 0 && res.protocol === 'progressive') {
          pendingResumeRef.current = targetResume;
          setCurrentTime(targetResume);
          pushNotice({
            id: 'resume',
            icon: <RotateCcw size={16} strokeWidth={1.8} aria-hidden="true" />,
            text: `Resumed at ${formatClock(targetResume)}`,
            duration: 6000,
            action: {
              label: 'Start over',
              onClick: () => seekToRef.current(0),
            },
          });
        } else {
          pendingResumeRef.current = null;
          setCurrentTime(res.startOffset);
        }
        if (res.subtitles.length > 0 && activeSubId === null) {
          setActiveSubId(res.subtitles[0].id);
        }
      } catch (err) {
        setErrorMsg((err as Error).message || 'Failed to start playback');
      } finally {
        setLoading(false);
      }
    },
    [
      startPlaybackApi,
      clientCaps,
      currentEntry.durationSec,
      activeSubId,
      closeActiveServerSession,
      pushNotice,
    ],
  );

  // Reset per-item state and start playback session on item change
  useEffect(() => {
    lastSavedPosRef.current = -1;
    setActiveSubId(null);
    setSubCues([]);
    setSubOffset(0);
    setQuality('auto');
    setAudioIndex(null);
    setUpNextDismissed(false);
    setBufferAhead(0);
    setBufferPct(0);
    setStallCount(0);
    setRecoveryCount(0);
    setAmbientReady(false);
    userPausedRef.current = false;
    void launchSession({
      nextQuality: 'auto',
      nextAudioIndex: null,
      startSec: 0,
      autoResume: true,
    });

    return () => {
      launchSeqRef.current += 1;
      destroyHlsClient();
      const activeSess = sessionRef.current;
      sessionRef.current = null;
      if (activeSess?.sessionId) {
        closeActiveServerSession(activeSess.sessionId, false);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEntry.id, currentEntry.kind]);

  // Beacon cleanup on page unload so NAS never keeps orphaned FFmpeg processes
  useEffect(() => {
    const onUnload = () => {
      const s = sessionRef.current;
      const v = videoRef.current;
      if (v && s) {
        persistProgress(
          (s.startOffset || 0) + (v.currentTime || 0),
          s.durationSec || v.duration || 0,
          true,
        );
      }
      if (s?.sessionId) closeActiveServerSession(s.sessionId, true);
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [persistProgress, closeActiveServerSession]);

  // Attach media stream to <video> whenever session changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !session || session.protocol === 'external') return;
    destroyHlsClient();
    let cancelled = false;
    recoveryStateRef.current = {
      networkRetries: 0,
      mediaRetries: 0,
      lastMediaRecoveryMs: 0,
    };
    setBufferAhead(0);
    setBufferPct(0);

    const attach = async () => {
      armBufferGate('startup', video);
      if (session.protocol === 'progressive') {
        setEngineLabel('Direct Range 206');
        video.src = session.streamUrl;
        video.load();
        return;
      }

      const mod = await import('hls.js');
      if (cancelled) return;
      const HlsCtor = mod.default;
      const engine = resolveHlsEngineOrder({
        hlsJsSupported: HlsCtor.isSupported(),
        hlsNative: clientCaps.hlsNative,
      });

      if (engine === 'native') {
        setEngineLabel('Native HLS');
        video.src = session.streamUrl;
        video.load();
        return;
      }

      if (engine === 'unsupported') {
        gatePhaseRef.current = null;
        clearGateWatchdog();
        setBuffering(false);
        setErrorMsg(
          'This browser does not support HLS playback. Open the stream in IINA, Infuse, or VLC.',
        );
        return;
      }

      const usingMms =
        typeof MediaSource === 'undefined' &&
        typeof self !== 'undefined' &&
        'ManagedMediaSource' in self;
      if (usingMms) {
        (
          video as HTMLVideoElement & { disableRemotePlayback?: boolean }
        ).disableRemotePlayback = true;
      }
      setEngineLabel(usingMms ? 'hls.js (MMS)' : 'hls.js (MSE)');

      const hls = new HlsCtor(buildHlsConfig());
      hlsRef.current = hls as unknown as HlsInstance;
      hls.loadSource(session.streamUrl);
      hls.attachMedia(video);

      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        syncBufferMetrics(video);
      });

      hls.on(HlsCtor.Events.LEVEL_UPDATED, (_ev, data) => {
        if (cancelled) return;
        const details = (data as { details?: { live?: boolean } })?.details;
        if (details && details.live === false) {
          hlsEndedRef.current = true;
          syncBufferMetrics(video);
        }
      });

      hls.on(HlsCtor.Events.FRAG_BUFFERED, () => {
        if (cancelled) return;
        recoveryStateRef.current.networkRetries = 0;
        syncBufferMetrics(video);
      });

      hls.on(HlsCtor.Events.ERROR, (_ev, data) => {
        if (cancelled) return;
        const detail = data as {
          type?: string;
          fatal?: boolean;
          details?: string;
        };
        const decision = decideHlsRecovery({
          type: detail?.type || '',
          fatal: Boolean(detail?.fatal),
          details: detail?.details,
          networkRetries: recoveryStateRef.current.networkRetries,
          mediaRetries: recoveryStateRef.current.mediaRetries,
          nowMs: Date.now(),
          lastMediaRecoveryMs: recoveryStateRef.current.lastMediaRecoveryMs,
        });

        if (decision.action === 'ignore') return;
        if (decision.action === 'retry_network') {
          recoveryStateRef.current.networkRetries = decision.nextRetries;
          setRecoveryCount((c) => c + 1);
          setBuffering(true);
          if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            if (!cancelled) hlsRef.current?.startLoad();
          }, decision.delayMs);
          return;
        }
        if (decision.action === 'recover_media') {
          recoveryStateRef.current.mediaRetries = decision.nextRetries;
          recoveryStateRef.current.lastMediaRecoveryMs = Date.now();
          setRecoveryCount((c) => c + 1);
          setBuffering(true);
          if (decision.swapAudio) {
            hlsRef.current?.swapAudioCodec();
          }
          hlsRef.current?.recoverMediaError();
          return;
        }
        gatePhaseRef.current = null;
        clearGateWatchdog();
        setErrorMsg(decision.message);
        setBuffering(false);
      });
    };

    void attach();
    return () => {
      cancelled = true;
      destroyHlsClient();
    };
  }, [
    session,
    clientCaps.hlsNative,
    destroyHlsClient,
    armBufferGate,
    clearGateWatchdog,
    syncBufferMetrics,
  ]);

  // Ambient light sampling from live video frame
  useEffect(() => {
    if (!ambientOn) return;
    let raf = 0;
    let lastSample = 0;
    const paint = (ts: number) => {
      const v = videoRef.current;
      const canvas = ambientCanvasRef.current;
      if (v && canvas && v.readyState >= 2 && ts - lastSample > 160) {
        lastSample = ts;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          try {
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            setAmbientReady((prev) => (prev ? prev : true));
          } catch {
            // Canvas tainting is ignored safely
          }
        }
      }
      raf = requestAnimationFrame(paint);
    };
    raf = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(raf);
  }, [ambientOn, session]);

  // Load selected WebVTT subtitle cues
  useEffect(() => {
    if (!activeSubId || !session) {
      setSubCues([]);
      return;
    }
    const track = session.subtitles.find((s) => s.id === activeSubId);
    if (!track) {
      setSubCues([]);
      return;
    }
    let cancelled = false;
    void fetch(track.url, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((vtt) => {
        if (!cancelled && vtt) setSubCues(parseWebVtt(vtt));
      })
      .catch(() => {
        if (!cancelled) setSubCues([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSubId, session]);

  // Sync volume, mute, playbackRate
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    v.playbackRate = speed;
  }, [volume, muted, speed, session]);

  // Keep screen awake while video playback is active; release on pause/ended/close.
  useWakeLock(playing);

  // Periodic progress persistence every 10s while playing
  useEffect(() => {
    if (!playing || !currentEntry.supportsProgress) return;
    const timer = setInterval(() => {
      const v = videoRef.current;
      const s = sessionRef.current;
      if (!v || !s) return;
      const pos = (s.startOffset || 0) + (v.currentTime || 0);
      const dur = s.durationSec || v.duration || duration;
      persistProgress(pos, dur);
    }, 10_000);
    return () => clearInterval(timer);
  }, [playing, duration, currentEntry.supportsProgress, persistProgress]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Auto-scroll playlist tray to active item
  useEffect(() => {
    if (!episodesOpen) return;
    stripRef.current?.querySelector('.fs-ep.current')?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: reduced ? 'instant' : 'smooth',
    });
  }, [episodesOpen, currentEntry.id, reduced]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || errorMsg || session?.protocol === 'external') return;
    if (v.paused) {
      userPausedRef.current = false;
      gatePhaseRef.current = null;
      clearGateWatchdog();
      setBuffering(false);
      void v.play().catch(() => {});
      flashFeedback(
        <Play size={18} strokeWidth={1.8} aria-hidden="true" />,
        'Play',
      );
    } else {
      userPausedRef.current = true;
      gatePhaseRef.current = null;
      clearGateWatchdog();
      setBuffering(false);
      v.pause();
      flashFeedback(
        <Pause size={18} strokeWidth={1.8} aria-hidden="true" />,
        'Paused',
      );
    }
    wakeControls();
  }, [
    clearGateWatchdog,
    errorMsg,
    session?.protocol,
    flashFeedback,
    wakeControls,
  ]);

  const seekTo = useCallback(
    (targetSec: number) => {
      const v = videoRef.current;
      const s = sessionRef.current;
      if (!s) return;
      const clamped = clampStageValue(
        targetSec,
        0,
        duration || s.durationSec || targetSec,
      );
      const ranges: [number, number][] = [];
      if (v) {
        for (let i = 0; i < v.buffered.length; i++) {
          ranges.push([v.buffered.start(i), v.buffered.end(i)]);
        }
      }
      const strat = resolveSeekStrategy({
        targetSec: clamped,
        startOffset: s.startOffset || 0,
        bufferedRanges: ranges,
        protocol: s.protocol,
      });
      if (strat.type === 'native') {
        if (v) v.currentTime = strat.videoTime;
        setCurrentTime(clamped);
      } else {
        setCurrentTime(clamped);
        void launchSession({
          nextQuality: quality,
          nextAudioIndex: audioIndex,
          startSec: strat.startSec,
          autoResume: false,
        });
      }
      wakeControls();
    },
    [duration, quality, audioIndex, launchSession, wakeControls],
  );
  seekToRef.current = seekTo;

  const stepSeek = useCallback(
    (delta: number) => {
      seekTo(currentTime + delta);
      const key = ++seekHintSeqRef.current;
      setSeekHint({ key, side: delta < 0 ? 'l' : 'r', delta });
      setTimeout(() => {
        setSeekHint((cur) => (cur?.key === key ? null : cur));
      }, 720);
      flashFeedback(
        delta < 0 ? (
          <RotateCcw size={18} strokeWidth={1.8} aria-hidden="true" />
        ) : (
          <RotateCw size={18} strokeWidth={1.8} aria-hidden="true" />
        ),
        delta > 0 ? `+${delta}s` : `${delta}s`,
      );
    },
    [currentTime, seekTo, flashFeedback],
  );

  const toggleFullscreen = useCallback(async () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      await el.requestFullscreen().catch(() => {});
    }
    wakeControls();
  }, [wakeControls]);

  const togglePiP = useCallback(async () => {
    const v = videoRef.current as
      | (HTMLVideoElement & { requestPictureInPicture?: () => Promise<void> })
      | null;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      }
    } catch {
      pushNotice({
        id: 'pip',
        icon: (
          <PictureInPicture2 size={16} strokeWidth={1.8} aria-hidden="true" />
        ),
        text: 'Picture in Picture is unavailable here',
      });
    }
  }, [pushNotice]);

  const handleClose = useCallback(() => {
    const v = videoRef.current;
    const s = sessionRef.current;
    if (v && s) {
      persistProgress(
        (s.startOffset || 0) + (v.currentTime || 0),
        s.durationSec || v.duration || duration,
      );
    }
    destroyHlsClient();
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [duration, persistProgress, destroyHlsClient, onClose]);

  const applyVolume = useCallback(
    (nextVol: number, announce = true) => {
      const clamped = clampStageValue(Math.round(nextVol * 100) / 100, 0, 1);
      setVolume(clamped);
      setMuted(clamped === 0);
      if (announce) {
        const ico =
          clamped === 0 ? (
            <VolumeX size={18} strokeWidth={1.8} aria-hidden="true" />
          ) : clamped < 0.5 ? (
            <Volume1 size={18} strokeWidth={1.8} aria-hidden="true" />
          ) : (
            <Volume2 size={18} strokeWidth={1.8} aria-hidden="true" />
          );
        flashFeedback(ico, `${Math.round(clamped * 100)}%`, clamped * 100);
      }
    },
    [flashFeedback],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (!next && volume === 0) setVolume(0.5);
      flashFeedback(
        next ? (
          <VolumeX size={18} strokeWidth={1.8} aria-hidden="true" />
        ) : (
          <Volume2 size={18} strokeWidth={1.8} aria-hidden="true" />
        ),
        next ? 'Muted' : 'Unmuted',
      );
      return next;
    });
  }, [volume, flashFeedback]);

  const handleToggleLike = useCallback(() => {
    const next = !liked;
    toggleLike();
    if (next) setLikeBurstKey((k) => k + 1);
    flashFeedback(
      <Heart
        size={18}
        strokeWidth={1.8}
        fill={next ? 'currentColor' : 'none'}
        aria-hidden="true"
      />,
      next ? 'Liked' : 'Like removed',
    );
  }, [liked, toggleLike, flashFeedback]);

  const handleToggleMark = useCallback(() => {
    const next = !marked;
    toggleMark();
    if (next) setMarkBurstKey((k) => k + 1);
    flashFeedback(
      <Bookmark
        size={18}
        strokeWidth={1.8}
        fill={next ? 'currentColor' : 'none'}
        aria-hidden="true"
      />,
      next ? 'Marked' : 'Mark removed',
    );
  }, [marked, toggleMark, flashFeedback]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable) &&
        target.getAttribute('type') !== 'range'
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (helpOpen) {
          setHelpOpen(false);
          return;
        }
        if (openMenu) {
          setOpenMenu(null);
          return;
        }
        if (episodesOpen) {
          setEpisodesOpen(false);
          return;
        }
        if (showStats) {
          setShowStats(false);
          return;
        }
        if (!document.fullscreenElement) {
          handleClose();
        }
        return;
      }

      const activeTag = (document.activeElement?.tagName || '').toUpperCase();
      if (e.key === ' ' && (activeTag === 'BUTTON' || activeTag === 'A'))
        return;

      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (/^[0-9]$/.test(k) && duration > 0) {
        e.preventDefault();
        seekTo((duration * Number(k)) / 10);
        return;
      }

      if (
        target?.closest?.('.fs-rail') &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        return;
      }

      if (e.key === ' ' || k === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSeek(-10);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepSeek(10);
      } else if (k === 'j') {
        e.preventDefault();
        stepSeek(-15);
      } else if (k === 'l') {
        e.preventDefault();
        stepSeek(15);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        applyVolume(volume + 0.1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        applyVolume(volume - 0.1);
      } else if (k === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (k === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      } else if (k === 'c') {
        e.preventDefault();
        if (activeSubId) {
          setActiveSubId(null);
          flashFeedback(
            <Subtitles size={18} strokeWidth={1.8} aria-hidden="true" />,
            'Subtitles off',
          );
        } else if (session?.subtitles.length) {
          setActiveSubId(session.subtitles[0].id);
          flashFeedback(
            <Subtitles size={18} strokeWidth={1.8} aria-hidden="true" />,
            'Subtitles on',
          );
        }
      } else if (e.key === '[') {
        e.preventDefault();
        setSubOffset((o) => {
          const next = clampSubtitleOffset(o - 0.25);
          flashFeedback(
            <Subtitles size={18} strokeWidth={1.8} aria-hidden="true" />,
            `Subtitle ${next >= 0 ? '+' : ''}${next.toFixed(2)}s`,
          );
          return next;
        });
      } else if (e.key === ']') {
        e.preventDefault();
        setSubOffset((o) => {
          const next = clampSubtitleOffset(o + 0.25);
          flashFeedback(
            <Subtitles size={18} strokeWidth={1.8} aria-hidden="true" />,
            `Subtitle ${next >= 0 ? '+' : ''}${next.toFixed(2)}s`,
          );
          return next;
        });
      } else if (k === '<') {
        e.preventDefault();
        const next =
          PLAYER_SPEEDS[Math.max(0, PLAYER_SPEEDS.indexOf(speed as 1) - 1)];
        setSpeed(next);
        flashFeedback(
          <Gauge size={18} strokeWidth={1.8} aria-hidden="true" />,
          `${next}×`,
        );
      } else if (k === '>') {
        e.preventDefault();
        const next =
          PLAYER_SPEEDS[
            Math.min(
              PLAYER_SPEEDS.length - 1,
              PLAYER_SPEEDS.indexOf(speed as 1) + 1,
            )
          ];
        setSpeed(next);
        flashFeedback(
          <Gauge size={18} strokeWidth={1.8} aria-hidden="true" />,
          `${next}×`,
        );
      } else if (k === 'i') {
        e.preventDefault();
        setShowStats((s) => !s);
      } else if (k === 'n' && nextEntry && canSwitchPlaylist) {
        e.preventDefault();
        selectEntry(nextEntry);
      } else if (k === 'p' && prevEntry && canSwitchPlaylist) {
        e.preventDefault();
        selectEntry(prevEntry);
      } else if (e.key === '?') {
        e.preventDefault();
        setHelpOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    helpOpen,
    openMenu,
    episodesOpen,
    showStats,
    handleClose,
    duration,
    seekTo,
    togglePlay,
    stepSeek,
    applyVolume,
    volume,
    toggleMute,
    toggleFullscreen,
    activeSubId,
    session,
    flashFeedback,
    speed,
    nextEntry,
    prevEntry,
    canSwitchPlaylist,
    selectEntry,
  ]);

  const displayTime = scrubValue !== null ? scrubValue : currentTime;
  const activeCues = useMemo(
    () => (activeSubId ? findActiveCues(subCues, displayTime, subOffset) : []),
    [activeSubId, subCues, displayTime, subOffset],
  );
  const topCues = activeCues.filter((c) => c.topAligned);
  const bottomCues = activeCues.filter((c) => !c.topAligned);
  const activeSubTrack = session?.subtitles.find((s) => s.id === activeSubId);

  const hoverCueText = useMemo(() => {
    if (hoverTime === null || !activeSubId) return '';
    const cues = findActiveCues(subCues, hoverTime, subOffset);
    if (!cues.length) return '';
    const first = splitBilingualLines(cues[0].text).primary;
    return first.length > 32 ? `${first.slice(0, 32)}…` : first;
  }, [hoverTime, activeSubId, subCues, subOffset]);

  const showUpNext =
    Boolean(nextEntry && canSwitchPlaylist) &&
    autoNext &&
    !upNextDismissed &&
    !showStats &&
    !errorMsg &&
    duration > 30 &&
    duration - currentTime <= 15 &&
    duration - currentTime > 0;

  const modeBadge = session
    ? formatPlaybackModeBadge(session.mode, session.resolution)
    : 'Preparing…';

  const progressPct =
    duration > 0 ? clampStageValue((displayTime / duration) * 100, 0, 100) : 0;
  const bufferedPct =
    duration > 0
      ? clampStageValue(((currentTime + bufferAhead) / duration) * 100, 0, 100)
      : 0;

  const railDragRef = useRef(false);
  const volDragRef = useRef(false);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef(0);

  const railFrac = (clientX: number, el: HTMLElement | null) => {
    const r = el?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return clampStageValue((clientX - r.left) / r.width, 0, 1);
  };

  const hasSubMenu =
    (session?.subtitles.length || 0) > 0 ||
    (session?.bitmapSubtitles.length || 0) > 0;
  const audioTracks = session?.audioTracks || [];
  const selectedAudio = audioIndex ?? session?.selectedAudioIndex ?? 0;

  const stageClass = [
    'folio-stage',
    'player',
    ambientOn ? 'ambient-on' : '',
    controlsVisible ? 'hud-visible' : 'idle',
    session?.protocol === 'external' ? 'external' : '',
    errorMsg ? 'has-error' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={stageRef}
      className={stageClass}
      tabIndex={-1}
      data-theme="dark"
      data-cinema-player="true"
      data-playback-mode={session?.mode || 'loading'}
      role="dialog"
      aria-modal="true"
      aria-label={currentEntry.title}
      onMouseMove={wakeControls}
      onTouchStart={wakeControls}
    >
      <div className="fs-ambient" aria-hidden="true">
        <canvas
          ref={ambientCanvasRef}
          width={48}
          height={27}
          className={ambientReady ? 'on' : undefined}
        />
      </div>

      {session && session.protocol !== 'external' && (
        <video
          ref={videoRef}
          data-glisse-backdrop={controlsVisible ? '' : undefined}
          className="fs-video"
          preload="auto"
          playsInline
          onPointerUp={(e) => {
            if (e.pointerType === 'touch') {
              const now = performance.now();
              const x = e.clientX / Math.max(1, window.innerWidth);
              if (now - lastTapRef.current < 300 && (x < 0.35 || x > 0.65)) {
                stepSeek(x < 0.35 ? -10 : 10);
                lastTapRef.current = 0;
                return;
              }
              lastTapRef.current = now;
              setControlsVisible((v) => !v);
              return;
            }
            if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
            clickTimerRef.current = setTimeout(togglePlay, 200);
          }}
          onDoubleClick={(e) => {
            e.preventDefault();
            if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
            void toggleFullscreen();
          }}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (
              session.protocol === 'progressive' &&
              Number.isFinite(v.duration) &&
              v.duration > 0
            ) {
              setDuration(v.duration);
            }
            if (pendingResumeRef.current !== null) {
              const target = pendingResumeRef.current;
              pendingResumeRef.current = null;
              v.currentTime = target;
            } else if (
              session.protocol === 'hls' &&
              engineLabel === 'Native HLS' &&
              v.currentTime > 1.5
            ) {
              v.currentTime = 0;
            }
            syncBufferMetrics(v);
          }}
          onProgress={(e) => syncBufferMetrics(e.currentTarget)}
          onCanPlay={(e) => syncBufferMetrics(e.currentTarget)}
          onCanPlayThrough={(e) => {
            const v = e.currentTarget;
            if (gatePhaseRef.current) {
              gatePhaseRef.current = null;
              clearGateWatchdog();
              setBuffering(false);
              setBufferPct(100);
              if (!userPausedRef.current && v.paused) {
                void v.play().catch(() => {});
              }
            }
            syncBufferMetrics(v);
          }}
          onPlay={() => {
            setPlaying(true);
            setBuffering(false);
            wakeControls();
          }}
          onPause={() => {
            if (gatePhaseRef.current === 'rebuffering') return;
            setPlaying(false);
            setControlsVisible(true);
            const v = videoRef.current;
            const s = sessionRef.current;
            if (v && s) {
              persistProgress(
                (s.startOffset || 0) + (v.currentTime || 0),
                s.durationSec || v.duration || duration,
              );
            }
          }}
          onWaiting={(e) => {
            const v = e.currentTarget;
            if (userPausedRef.current || v.seeking) {
              setBuffering(true);
              return;
            }
            const ahead = syncBufferMetrics(v);
            const s = sessionRef.current;
            const totalDur = s?.durationSec || v.duration || duration || 0;
            const absNow = (s?.startOffset || 0) + (v.currentTime || 0);
            const remaining = totalDur > 0 ? totalDur - absNow : Infinity;
            if (ahead < 0.75 && remaining > 2.5 && !hlsEndedRef.current) {
              setStallCount((c) => c + 1);
              if (!v.paused) v.pause();
              armBufferGate('rebuffering', v);
            } else {
              setBuffering(true);
            }
          }}
          onPlaying={(e) => {
            gatePhaseRef.current = null;
            clearGateWatchdog();
            setPlaying(true);
            setBuffering(false);
            syncBufferMetrics(e.currentTarget);
            wakeControls();
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            const s = sessionRef.current;
            const absTime = (s?.startOffset || 0) + (v.currentTime || 0);
            setCurrentTime(absTime);
            syncBufferMetrics(v);
          }}
          onEnded={() => {
            setPlaying(false);
            setControlsVisible(true);
            persistProgress(duration, duration);
            if (
              autoNext &&
              nextEntry &&
              canSwitchPlaylist &&
              !upNextDismissed
            ) {
              selectEntry(nextEntry);
            }
          }}
          onError={() => {
            setBuffering(false);
            if (session.protocol === 'progressive' && quality === 'auto') {
              setErrorMsg(
                'Browser could not decode this stream natively. Try compatibility transcode or an external player.',
              );
            }
          }}
        >
          {activeSubTrack && (
            <track
              key={activeSubTrack.id}
              kind="subtitles"
              src={activeSubTrack.url}
              label={activeSubTrack.label}
              srcLang={activeSubTrack.lang || 'und'}
              default={false}
            />
          )}
        </video>
      )}

      <div className="fs-vignette" aria-hidden="true" />

      {topCues.length > 0 && (
        <div className={`fs-subs top ${subSize}`} aria-live="off">
          {topCues.map((cue, idx) => {
            const split = splitBilingualLines(cue.text);
            return (
              <div key={`t-${idx}`} className="cue">
                <span className="p">{split.primary}</span>
                {split.secondary && (
                  <span className="s">{split.secondary}</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {bottomCues.length > 0 && (
        <div className={`fs-subs ${subSize}`} aria-live="off">
          {bottomCues.map((cue, idx) => {
            const split = splitBilingualLines(cue.text);
            return (
              <div key={`b-${idx}`} className="cue">
                <span className="p">{split.primary}</span>
                {split.secondary && (
                  <span className="s">{split.secondary}</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {seekHint && (
        <div
          key={seekHint.key}
          className={`fs-seek-hint ${seekHint.side}`}
          aria-hidden="true"
        >
          <div>
            {seekHint.delta < 0 ? (
              <RotateCcw size={26} strokeWidth={1.8} />
            ) : (
              <RotateCw size={26} strokeWidth={1.8} />
            )}
            <span className="fs-num">
              {seekHint.delta < 0
                ? `−${Math.abs(seekHint.delta)}s`
                : `+${seekHint.delta}s`}
            </span>
          </div>
        </div>
      )}

      <header className="fs-topbar fs-chrome hides">
        <div className="fs-top-left">
          <button
            type="button"
            className="fs-btn fs-glass fs-back"
            aria-label="Close player"
            data-tip="Close"
            data-kbd="Esc"
            onClick={() => {
              hideTooltip();
              handleClose();
            }}
          >
            <ChevronLeft size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <div className="fs-title-cap fs-glass">
            <div className="t1">
              {currentEntry.code && (
                <span className="fs-chip ep-code">{currentEntry.code}</span>
              )}
              <strong
                key={currentEntry.id}
                className="fs-swap"
                title={currentEntry.filename}
              >
                {currentEntry.title}
              </strong>
            </div>
            <div className="t2">
              <span className="fs-chip">
                <Zap size={11} strokeWidth={2} aria-hidden="true" />
                {modeBadge}
              </span>
              {session?.video?.isHdr && (
                <span className="fs-chip gold">
                  {session.video.isDolbyVision ? 'DoVi' : 'HDR'}
                </span>
              )}
              {session?.nasCpuHint && (
                <span className="fs-chip">NAS {session.nasCpuHint}</span>
              )}
              {currentEntry.subtitle && (
                <>
                  <i className="dot" aria-hidden="true" />
                  <span>{currentEntry.subtitle}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="fs-top-right">
          <div
            className="fs-group fs-glass"
            role="toolbar"
            aria-label="Player actions"
          >
            <button
              type="button"
              className={`fs-btn like${liked ? ' on' : ''}${likeBurstKey ? ' pop' : ''}`}
              aria-label={liked ? 'Unlike' : 'Like'}
              aria-pressed={liked}
              data-tip={liked ? 'Unlike' : 'Like'}
              onClick={handleToggleLike}
            >
              <Heart
                size={18}
                strokeWidth={1.7}
                fill={liked ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <BurstParticles activeKey={likeBurstKey} />
            </button>
            <button
              type="button"
              className={`fs-btn mark${marked ? ' on' : ''}${markBurstKey ? ' pop' : ''}`}
              aria-label={marked ? 'Unmark' : 'Mark'}
              aria-pressed={marked}
              data-tip={marked ? 'Unmark' : 'Mark'}
              onClick={handleToggleMark}
            >
              <Bookmark
                size={18}
                strokeWidth={1.7}
                fill={marked ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <BurstParticles activeKey={markBurstKey} />
            </button>
            <span className="fs-sep" aria-hidden="true" />
            <button
              type="button"
              className={`fs-btn${showStats ? ' on' : ''}`}
              aria-label="Stream stats"
              aria-pressed={showStats}
              data-tip="Stream stats"
              data-kbd="I"
              onClick={() => setShowStats((s) => !s)}
            >
              <Activity size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fs-btn desk"
              aria-label="Picture in Picture"
              data-tip="Picture in Picture"
              onClick={() => void togglePiP()}
            >
              <PictureInPicture2
                size={18}
                strokeWidth={1.7}
                aria-hidden="true"
              />
            </button>
            {session && (
              <button
                type="button"
                className={`fs-btn${openMenu?.kind === 'external' ? ' on' : ''}`}
                aria-haspopup="menu"
                aria-expanded={openMenu?.kind === 'external'}
                aria-label="External players and download"
                data-tip="Open with…"
                onClick={(e) => {
                  const anchor = e.currentTarget;
                  setOpenMenu((cur) =>
                    cur?.kind === 'external'
                      ? null
                      : { kind: 'external', anchor },
                  );
                }}
              >
                <ExternalLink size={18} strokeWidth={1.7} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className={`fs-btn desk${helpOpen ? ' on' : ''}`}
              aria-label="Keyboard shortcuts"
              aria-pressed={helpOpen}
              data-tip="Shortcuts"
              data-kbd="?"
              onClick={() => setHelpOpen((o) => !o)}
            >
              <Keyboard size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div className="fs-center">
        {(loading || buffering) &&
          !errorMsg &&
          session?.protocol !== 'external' && (
            <div
              className="fs-spin fs-glass"
              role="status"
              aria-label="Buffering video"
            >
              <div className="arc" />
              <span className="fs-num">
                {!loading && bufferPct > 0 && bufferPct < 100
                  ? `Buffering ${bufferPct}% · ${bufferAhead.toFixed(1)}s`
                  : 'Preparing stream…'}
              </span>
            </div>
          )}

        {!loading &&
          !buffering &&
          !playing &&
          !errorMsg &&
          session &&
          session.protocol !== 'external' && (
            <button
              type="button"
              className="fs-btn fs-glass lg fs-big-play"
              aria-label="Play"
              onClick={togglePlay}
            >
              <Play
                size={30}
                strokeWidth={0}
                fill="currentColor"
                aria-hidden="true"
                style={{ marginLeft: '3px' }}
              />
            </button>
          )}

        {feedback && (
          <div
            key={feedback.key}
            className="fs-feedback fs-glass"
            role="status"
          >
            {feedback.icon}
            <span className="fs-num">{feedback.text}</span>
            {feedback.meter !== undefined && (
              <div className="fs-meter">
                <span style={{ width: `${feedback.meter}%` }} />
              </div>
            )}
          </div>
        )}

        {(errorMsg || session?.protocol === 'external') && (
          <div className="fs-fallback fs-glass strong" role="status">
            <div className="ico">
              {session?.protocol === 'external' ? (
                <Film size={20} strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <TriangleAlert size={20} strokeWidth={1.8} aria-hidden="true" />
              )}
            </div>
            <h3>
              {session?.protocol === 'external'
                ? 'Play in Native Cinema App'
                : 'Stream Playback Notice'}
            </h3>
            <p>{errorMsg || session?.reasons.join(' · ')}</p>
            <div className="row">
              {session && (
                <>
                  <button
                    type="button"
                    className="fs-pill-btn solid"
                    onClick={() => {
                      window.location.href = session.externalPlayers.iina;
                    }}
                  >
                    <ExternalLink
                      size={14}
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                    Open in IINA
                  </button>
                  <button
                    type="button"
                    className="fs-pill-btn"
                    onClick={() => {
                      window.location.href = session.externalPlayers.infuse;
                    }}
                  >
                    Infuse
                  </button>
                  <button
                    type="button"
                    className="fs-pill-btn"
                    onClick={() => {
                      window.location.href = session.externalPlayers.vlc;
                    }}
                  >
                    VLC
                  </button>
                  {session.qualityOptions.some((q) => q.id === '1080p') &&
                    quality === 'auto' && (
                      <button
                        type="button"
                        className="fs-pill-btn"
                        onClick={() => {
                          setQuality('1080p');
                          setErrorMsg(null);
                          void launchSession({
                            nextQuality: '1080p',
                            nextAudioIndex: audioIndex,
                            startSec: currentTime,
                          });
                        }}
                      >
                        Transcode 1080p
                      </button>
                    )}
                </>
              )}
              <a
                className="fs-pill-btn"
                href={session?.downloadUrl || currentEntry.fallbackDownloadUrl}
                download={currentEntry.filename}
              >
                <Download size={14} strokeWidth={1.8} aria-hidden="true" />
                Download
              </a>
            </div>
          </div>
        )}
      </div>

      <StageNotices
        notices={notices}
        onDismiss={(key) =>
          setNotices((prev) => prev.filter((n) => n.key !== key))
        }
      />

      {showUpNext && nextEntry && (
        <aside className="fs-upnext fs-glass strong" aria-label="Up next">
          <div className="fs-upnext-top">
            <div className="ring" aria-hidden="true">
              <svg viewBox="0 0 34 34">
                <circle className="bg" cx="17" cy="17" r="14" />
                <circle
                  className="fg"
                  cx="17"
                  cy="17"
                  r="14"
                  style={{
                    strokeDashoffset: `${88 * (1 - clampStageValue((duration - currentTime) / 15, 0, 1))}`,
                  }}
                />
              </svg>
              <b className="fs-num">
                {Math.max(1, Math.ceil(duration - currentTime))}
              </b>
            </div>
            <div className="meta">
              <span>
                Up next · {Math.max(1, Math.ceil(duration - currentTime))}s
              </span>
              <strong>
                {nextEntry.code ? `${nextEntry.code} · ` : ''}
                {nextEntry.title}
              </strong>
              <span>{nextEntry.filename}</span>
            </div>
          </div>
          <div className="row">
            <button
              type="button"
              className="fs-pill-btn solid"
              onClick={() => selectEntry(nextEntry)}
            >
              <SkipForward size={14} strokeWidth={1.8} aria-hidden="true" />
              Play Next
            </button>
            <button
              type="button"
              className="fs-pill-btn"
              onClick={() => setUpNextDismissed(true)}
            >
              Cancel
            </button>
          </div>
        </aside>
      )}

      {showStats && session && (
        <aside
          className="fs-sheet fs-glass strong cp-stats-card"
          aria-label="Playback telemetry"
        >
          <div className="fs-sheet-head">
            <div>
              <h2>Playback Telemetry</h2>
              <p className="sub">{currentEntry.filename}</p>
            </div>
            <button
              type="button"
              className="fs-btn"
              aria-label="Close stats"
              onClick={() => setShowStats(false)}
            >
              <X size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          <dl>
            <dt>Engine</dt>
            <dd>
              {modeBadge}
              {engineLabel ? ` · ${engineLabel}` : ''}
            </dd>
            <dt>Video</dt>
            <dd>
              {session.video.codec
                ? `${session.video.codec.toUpperCase()} ${session.video.width}×${session.video.height}${session.video.bitDepth > 8 ? ` ${session.video.bitDepth}-bit` : ''}`
                : currentEntry.container.toUpperCase()}
            </dd>
            {audioTracks[selectedAudio] && (
              <>
                <dt>Audio</dt>
                <dd>
                  {audioTracks[selectedAudio].title ||
                    audioTracks[selectedAudio].lang.toUpperCase() ||
                    `Track ${selectedAudio + 1}`}{' '}
                  · {audioTracks[selectedAudio].codec.toUpperCase()}{' '}
                  {audioTracks[selectedAudio].channels}ch
                </dd>
              </>
            )}
            <dt>Bitrate</dt>
            <dd>{formatBitrate(session.bitrate) || 'Auto'}</dd>
          </dl>
          <dl>
            <dt>Buffer</dt>
            <dd>
              {bufferAhead.toFixed(1)}s ahead
              {stallCount > 0 ? ` · ${stallCount} stalls` : ''}
              {recoveryCount > 0 ? ` · ${recoveryCount} recoveries` : ''}
              <div className="fs-meter">
                <span
                  style={{
                    width: `${clampStageValue((bufferAhead / 30) * 100, 0, 100)}%`,
                  }}
                />
              </div>
            </dd>
            <dt>Speed</dt>
            <dd>{speed}×</dd>
            <dt>Subtitles</dt>
            <dd>
              {activeSubTrack
                ? `${activeSubTrack.label} · ${subOffset >= 0 ? '+' : ''}${subOffset.toFixed(2)}s`
                : 'Off'}
            </dd>
            {session.reasons.length > 0 && (
              <>
                <dt>Decision</dt>
                <dd>{session.reasons.join(' · ')}</dd>
              </>
            )}
            <dt>NAS</dt>
            <dd>{session.nasCpuHint}</dd>
          </dl>
        </aside>
      )}

      {session?.protocol !== 'external' && (
        <div ref={dockWrapRef} className="fs-dock-wrap fs-chrome hides">
          {episodesOpen && canSwitchPlaylist && (
            <section
              className="fs-tray fs-glass"
              aria-label={currentEntry.collectionTitle || 'Episodes'}
            >
              <div className="fs-tray-head">
                <span>
                  <strong>{currentEntry.collectionTitle || 'Playlist'}</strong>
                  {currentEntry.subtitle && (
                    <span>{currentEntry.subtitle}</span>
                  )}
                </span>
                <span className="fs-num">
                  {currentIndex + 1} / {playlistEntries.length}
                </span>
              </div>
              <div ref={stripRef} className="fs-strip">
                {playlistEntries.map((ep, idx) => {
                  const isCurrent = ep.id === currentEntry.id;
                  const pct = isCurrent
                    ? progressPct
                    : ep.progress
                      ? Math.round(
                          computeProgressRatio(
                            ep.progress.positionSec,
                            ep.progress.durationSec,
                          ) * 100,
                        )
                      : 0;
                  const code = ep.code || `#${idx + 1}`;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      className={`fs-ep${isCurrent ? ' current' : ''}`}
                      aria-current={isCurrent}
                      onClick={() => {
                        setEpisodesOpen(false);
                        if (!isCurrent) selectEntry(ep);
                      }}
                    >
                      <span className="art">
                        <span className="fs-chip code ep-code">{code}</span>
                        {isCurrent && (
                          <span className="now" aria-hidden="true">
                            <i />
                            <i />
                            <i />
                          </span>
                        )}
                        {pct > 0 && (
                          <span className="bar">
                            <span style={{ width: `${pct}%` }} />
                          </span>
                        )}
                      </span>
                      <strong>{ep.title}</strong>
                      <small>
                        {isCurrent
                          ? 'Playing'
                          : ep.progress?.completed
                            ? 'Watched'
                            : ep.filename}
                      </small>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="fs-dock fs-glass">
            <div className="fs-rail-row">
              <span className="fs-time-pill fs-num">
                {formatClock(displayTime)}
              </span>

              <div
                ref={railRef}
                className={`fs-rail${scrubbingRail ? ' dragging' : ''}`}
                role="slider"
                tabIndex={0}
                aria-label="Seek timeline"
                aria-valuemin={0}
                aria-valuemax={Math.max(1, Math.round(duration))}
                aria-valuenow={Math.round(displayTime)}
                aria-valuetext={`${formatClock(displayTime)} of ${formatClock(duration)}`}
                onPointerMove={(e) => {
                  const r = railRef.current?.getBoundingClientRect();
                  const f = railFrac(e.clientX, railRef.current);
                  setHoverFrac(f);
                  if (duration > 0 && r) {
                    setHoverTime(f * duration);
                    setHoverLeft(
                      clampStageValue(
                        f * r.width,
                        56,
                        Math.max(56, r.width - 56),
                      ),
                    );
                  }
                  if (railDragRef.current && duration > 0) {
                    const next = f * duration;
                    scrubValueRef.current = next;
                    setScrubValue(next);
                    wakeControls();
                  }
                }}
                onPointerLeave={() => {
                  if (!railDragRef.current) setHoverTime(null);
                }}
                onPointerDown={(e) => {
                  railDragRef.current = true;
                  setScrubbingRail(true);
                  e.currentTarget.setPointerCapture(e.pointerId);
                  if (duration > 0) {
                    const f = railFrac(e.clientX, railRef.current);
                    const next = f * duration;
                    scrubValueRef.current = next;
                    setScrubValue(next);
                    wakeControls();
                  }
                }}
                onPointerUp={(e) => {
                  if (!railDragRef.current) return;
                  railDragRef.current = false;
                  setScrubbingRail(false);
                  const f = railFrac(e.clientX, railRef.current);
                  const target =
                    scrubValueRef.current !== null
                      ? scrubValueRef.current
                      : f * duration;
                  scrubValueRef.current = null;
                  setScrubValue(null);
                  if (duration > 0) seekTo(target);
                }}
                onPointerCancel={() => {
                  railDragRef.current = false;
                  setScrubbingRail(false);
                  scrubValueRef.current = null;
                  setScrubValue(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    const dir = e.key === 'ArrowLeft' ? -1 : 1;
                    stepSeek(dir * (e.shiftKey ? 30 : 5));
                  }
                }}
              >
                <div className="track">
                  <div
                    className="buffer"
                    style={{ width: `${bufferedPct}%` }}
                  />
                </div>
                <div
                  className="hover-fill"
                  style={{ width: `${hoverFrac * 100}%` }}
                />
                <div className="fill" style={{ width: `${progressPct}%` }} />
                <div className="knob" style={{ left: `${progressPct}%` }} />

                {hoverTime !== null && (
                  <div
                    className="fs-preview compact fs-glass strong ready"
                    style={{ left: `${hoverLeft}px` }}
                  >
                    <div className="cap">
                      <b className="fs-num">{formatClock(hoverTime)}</b>
                      {hoverCueText && <span>“{hoverCueText}”</span>}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="fs-time-pill fs-num dim"
                aria-label="Toggle remaining time"
                data-tip="Toggle remaining time"
                onClick={() => setShowRemaining((r) => !r)}
              >
                {showRemaining
                  ? formatRemainingClock(displayTime, duration)
                  : formatClock(duration)}
              </button>
            </div>

            <div className="fs-dock-row">
              <div className="fs-cluster">
                {canSwitchPlaylist && (
                  <button
                    type="button"
                    className="fs-btn desk"
                    aria-label="Previous item"
                    data-tip="Previous"
                    data-kbd="P"
                    disabled={!prevEntry}
                    onClick={() => prevEntry && selectEntry(prevEntry)}
                  >
                    <SkipBack size={18} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="fs-btn"
                  aria-label="Rewind 10 seconds"
                  data-tip="Back 10s"
                  data-kbd="←"
                  onClick={() => stepSeek(-10)}
                >
                  <RotateCcw size={18} strokeWidth={1.7} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="fs-btn primary"
                  aria-label={playing ? 'Pause' : 'Play'}
                  data-tip={playing ? 'Pause' : 'Play'}
                  data-kbd="K"
                  onClick={togglePlay}
                >
                  {playing ? (
                    <Pause
                      size={18}
                      strokeWidth={0}
                      fill="currentColor"
                      aria-hidden="true"
                    />
                  ) : (
                    <Play
                      size={18}
                      strokeWidth={0}
                      fill="currentColor"
                      aria-hidden="true"
                    />
                  )}
                </button>
                <button
                  type="button"
                  className="fs-btn"
                  aria-label="Forward 10 seconds"
                  data-tip="Forward 10s"
                  data-kbd="→"
                  onClick={() => stepSeek(10)}
                >
                  <RotateCw size={18} strokeWidth={1.7} aria-hidden="true" />
                </button>
                {canSwitchPlaylist && (
                  <button
                    type="button"
                    className="fs-btn desk"
                    aria-label="Next item"
                    data-tip="Next"
                    data-kbd="N"
                    disabled={!nextEntry}
                    onClick={() => nextEntry && selectEntry(nextEntry)}
                  >
                    <SkipForward
                      size={18}
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                  </button>
                )}

                <div className="fs-vol desk">
                  <button
                    type="button"
                    className="fs-btn"
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    data-tip={muted ? 'Unmute' : 'Mute'}
                    data-kbd="M"
                    onClick={toggleMute}
                  >
                    {muted || volume === 0 ? (
                      <VolumeX size={18} strokeWidth={1.7} aria-hidden="true" />
                    ) : volume < 0.5 ? (
                      <Volume1 size={18} strokeWidth={1.7} aria-hidden="true" />
                    ) : (
                      <Volume2 size={18} strokeWidth={1.7} aria-hidden="true" />
                    )}
                  </button>
                  <div className="fs-vol-rail">
                    <div
                      ref={volRailRef}
                      className="fs-rail"
                      role="slider"
                      tabIndex={0}
                      aria-label="Volume"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={muted ? 0 : Math.round(volume * 100)}
                      onPointerDown={(e) => {
                        volDragRef.current = true;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        applyVolume(
                          railFrac(e.clientX, volRailRef.current),
                          false,
                        );
                      }}
                      onPointerMove={(e) => {
                        if (!volDragRef.current) return;
                        applyVolume(
                          railFrac(e.clientX, volRailRef.current),
                          false,
                        );
                      }}
                      onPointerUp={() => {
                        volDragRef.current = false;
                      }}
                      onPointerCancel={() => {
                        volDragRef.current = false;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                          e.preventDefault();
                          e.stopPropagation();
                          applyVolume(
                            volume + (e.key === 'ArrowLeft' ? -0.05 : 0.05),
                          );
                        }
                      }}
                    >
                      <div className="track" />
                      <div
                        className="fill"
                        style={{
                          width: `${(muted ? 0 : volume) * 100}%`,
                        }}
                      />
                      <div
                        className="knob"
                        style={{
                          left: `${(muted ? 0 : volume) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="grow" />

              <div className="fs-cluster">
                {speed !== 1 && (
                  <button
                    type="button"
                    className="fs-btn text fs-num"
                    aria-label={`Playback speed ${speed}x`}
                    data-tip="Playback speed"
                    onClick={(e) => {
                      const anchor = e.currentTarget;
                      setOpenMenu((cur) =>
                        cur?.kind === 'settings'
                          ? null
                          : { kind: 'settings', anchor },
                      );
                    }}
                  >
                    {speed}×
                  </button>
                )}

                {audioTracks.length > 1 && (
                  <button
                    type="button"
                    className={`fs-btn${openMenu?.kind === 'audio' ? ' on' : ''}`}
                    aria-haspopup="menu"
                    aria-expanded={openMenu?.kind === 'audio'}
                    aria-label="Audio track"
                    data-tip="Audio track"
                    onClick={(e) => {
                      const anchor = e.currentTarget;
                      setOpenMenu((cur) =>
                        cur?.kind === 'audio'
                          ? null
                          : { kind: 'audio', anchor },
                      );
                    }}
                  >
                    <AudioLines
                      size={18}
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                  </button>
                )}

                {hasSubMenu && (
                  <button
                    type="button"
                    className={`fs-btn${activeSubId || openMenu?.kind === 'subs' ? ' on' : ''}`}
                    aria-haspopup="menu"
                    aria-expanded={openMenu?.kind === 'subs'}
                    aria-label="Subtitles"
                    data-tip="Subtitles"
                    data-kbd="C"
                    onClick={(e) => {
                      const anchor = e.currentTarget;
                      setOpenMenu((cur) =>
                        cur?.kind === 'subs' ? null : { kind: 'subs', anchor },
                      );
                    }}
                  >
                    <Subtitles size={18} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  className={`fs-btn${openMenu?.kind === 'settings' ? ' on' : ''}`}
                  aria-haspopup="menu"
                  aria-expanded={openMenu?.kind === 'settings'}
                  aria-label="Quality and speed"
                  data-tip="Quality & speed"
                  onClick={(e) => {
                    const anchor = e.currentTarget;
                    setOpenMenu((cur) =>
                      cur?.kind === 'settings'
                        ? null
                        : { kind: 'settings', anchor },
                    );
                  }}
                >
                  <SlidersHorizontal
                    size={18}
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                </button>

                {canSwitchPlaylist && (
                  <button
                    type="button"
                    className={`fs-btn${episodesOpen ? ' on' : ''}`}
                    aria-pressed={episodesOpen}
                    aria-label="Episodes"
                    data-tip={
                      currentEntry.kind === 'cinema' ? 'Episodes' : 'Films'
                    }
                    onClick={() => setEpisodesOpen((o) => !o)}
                  >
                    <ListVideo size={18} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  className="fs-btn desk"
                  aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  data-tip={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  data-kbd="F"
                  onClick={() => void toggleFullscreen()}
                >
                  {fullscreen ? (
                    <Minimize2 size={18} strokeWidth={1.7} aria-hidden="true" />
                  ) : (
                    <Maximize2 size={18} strokeWidth={1.7} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <StagePopoverMenu
        anchorEl={openMenu?.anchor ?? null}
        label={
          openMenu?.kind === 'external'
            ? 'External players and download'
            : openMenu?.kind === 'audio'
              ? 'Audio track'
              : openMenu?.kind === 'subs'
                ? 'Subtitles'
                : 'Quality and speed'
        }
        onClose={() => setOpenMenu(null)}
      >
        {openMenu?.kind === 'external' && session && (
          <>
            <StageMenuItem
              icon={
                <ExternalLink size={16} strokeWidth={1.7} aria-hidden="true" />
              }
              label="Open in IINA"
              onSelect={() => {
                setOpenMenu(null);
                window.location.href = session.externalPlayers.iina;
              }}
            />
            <StageMenuItem
              icon={
                <ExternalLink size={16} strokeWidth={1.7} aria-hidden="true" />
              }
              label="Open in Infuse"
              onSelect={() => {
                setOpenMenu(null);
                window.location.href = session.externalPlayers.infuse;
              }}
            />
            <StageMenuItem
              icon={
                <ExternalLink size={16} strokeWidth={1.7} aria-hidden="true" />
              }
              label="Open in VLC"
              onSelect={() => {
                setOpenMenu(null);
                window.location.href = session.externalPlayers.vlc;
              }}
            />
            <div className="fs-menu-sep" />
            <StageMenuItem
              icon={<Copy size={16} strokeWidth={1.7} aria-hidden="true" />}
              label="Copy direct stream URL"
              meta="4h"
              onSelect={() => {
                setOpenMenu(null);
                void navigator.clipboard
                  ?.writeText(session.externalUrl)
                  .then(() =>
                    pushNotice({
                      id: 'copy-url',
                      icon: (
                        <Copy size={16} strokeWidth={1.8} aria-hidden="true" />
                      ),
                      text: 'Direct stream URL copied (valid 4h)',
                    }),
                  )
                  .catch(() =>
                    pushNotice({
                      id: 'copy-url',
                      icon: (
                        <Copy size={16} strokeWidth={1.8} aria-hidden="true" />
                      ),
                      text: session.externalUrl,
                    }),
                  );
              }}
            />
            <StageMenuItem
              icon={<Download size={16} strokeWidth={1.7} aria-hidden="true" />}
              label="Download original"
              onSelect={() => {
                setOpenMenu(null);
                const a = document.createElement('a');
                a.href = session.downloadUrl;
                a.download = currentEntry.filename;
                a.click();
              }}
            />
          </>
        )}

        {openMenu?.kind === 'audio' && (
          <>
            <div className="fs-menu-label">
              <span>Audio track</span>
            </div>
            {audioTracks.map((t) => (
              <StageMenuItem
                key={t.index}
                label={`${t.title || t.lang.toUpperCase() || `Track ${t.index + 1}`} · ${t.codec.toUpperCase()} ${t.channels}ch`}
                checked={t.index === selectedAudio}
                onSelect={() => {
                  setOpenMenu(null);
                  setAudioIndex(t.index);
                  void launchSession({
                    nextQuality: quality,
                    nextAudioIndex: t.index,
                    startSec: currentTime,
                  });
                }}
              />
            ))}
          </>
        )}

        {openMenu?.kind === 'subs' && (
          <>
            <div className="fs-menu-label">
              <span>Subtitles</span>
              <span>C</span>
            </div>
            <StageMenuItem
              label="Off"
              checked={activeSubId === null}
              onSelect={() => {
                setActiveSubId(null);
                setOpenMenu(null);
              }}
            />
            {(session?.subtitles || []).map((s) => (
              <StageMenuItem
                key={s.id}
                label={s.label}
                checked={activeSubId === s.id}
                onSelect={() => {
                  setActiveSubId(s.id);
                  setOpenMenu(null);
                }}
              />
            ))}
            {activeSubId && (
              <>
                <div className="fs-menu-sep" />
                <div className="fs-menu-label">
                  <span>Timing</span>
                  <span>[ ]</span>
                </div>
                <div className="fs-stepper">
                  <button
                    type="button"
                    className="fs-btn"
                    aria-label="Subtitles earlier"
                    onClick={() =>
                      setSubOffset((o) => clampSubtitleOffset(o - 0.25))
                    }
                  >
                    −
                  </button>
                  <output className="fs-num">
                    {subOffset >= 0 ? '+' : ''}
                    {subOffset.toFixed(2)}s
                  </output>
                  <button
                    type="button"
                    className="fs-btn"
                    aria-label="Subtitles later"
                    onClick={() =>
                      setSubOffset((o) => clampSubtitleOffset(o + 0.25))
                    }
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className="fs-pill-btn"
                    onClick={() => setSubOffset(0)}
                  >
                    Reset
                  </button>
                </div>
                <div className="fs-menu-label">
                  <span>Size</span>
                </div>
                <StageSegmented
                  label="Subtitle size"
                  options={[
                    ['sm', 'Small'],
                    ['md', 'Medium'],
                    ['lg', 'Large'],
                  ]}
                  value={subSize}
                  onChange={setSubSize}
                />
              </>
            )}
            {(session?.bitmapSubtitles.length || 0) > 0 && (
              <div className="fs-menu-note">
                Image-based subtitles (
                {session?.bitmapSubtitles[0].format.toUpperCase()}) require
                IINA, Infuse, or VLC.
              </div>
            )}
          </>
        )}

        {openMenu?.kind === 'settings' && (
          <>
            <div className="fs-menu-label">
              <span>Quality</span>
            </div>
            {(
              session?.qualityOptions || [
                { id: 'auto', label: 'Auto (Original)' },
              ]
            ).map((q) => (
              <StageMenuItem
                key={q.id}
                label={q.label}
                meta={q.id === 'auto' ? 'Direct' : 'Transcode'}
                checked={quality === q.id}
                onSelect={() => {
                  setQuality(q.id);
                  setOpenMenu(null);
                  void launchSession({
                    nextQuality: q.id,
                    nextAudioIndex: audioIndex,
                    startSec: currentTime,
                  });
                }}
              />
            ))}
            <div className="fs-menu-label">
              <span>Speed</span>
              <span>&lt; &gt;</span>
            </div>
            <StageSegmented
              label="Playback speed"
              options={PLAYER_SPEEDS.map((sp) => [sp, `${sp}×`] as const)}
              value={speed}
              onChange={setSpeed}
            />
            <div className="fs-menu-sep" />
            <StageSwitchRow
              label="Ambient light"
              checked={ambientOn}
              onChange={setAmbientOn}
            />
            {canSwitchPlaylist && (
              <StageSwitchRow
                label="Autoplay next"
                checked={autoNext}
                onChange={setAutoNext}
              />
            )}
            <div className="fs-menu-sep" />
            <StageMenuItem
              icon={<Keyboard size={16} strokeWidth={1.7} aria-hidden="true" />}
              label="Keyboard shortcuts"
              meta="?"
              onSelect={() => {
                setOpenMenu(null);
                setHelpOpen(true);
              }}
            />
          </>
        )}
      </StagePopoverMenu>

      <StageHelpOverlay
        open={helpOpen}
        items={PLAYER_SHORTCUTS}
        onClose={() => setHelpOpen(false)}
      />

      {tooltipNode}
    </div>
  );
}
