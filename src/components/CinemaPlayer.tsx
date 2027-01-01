import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button as GlisseButton,
  Glass,
  Menu as GlisseMenu,
  type MenuEntry,
  Sheet as GlisseSheet,
  Slider as GlisseSlider,
  Spinner as GlisseSpinner,
  Toolbar as GlisseToolbar,
} from 'glisse';
import {
  Activity,
  AudioLines,
  Bookmark,
  Check,
  ChevronLeft,
  Copy,
  Download,
  ExternalLink,
  Heart,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  Volume1,
  Volume2,
  VolumeX,
  Zap,
} from '@nocoo/basalt/icons';
import { toast } from '@nocoo/basalt';
import type { Client } from '../api/client';
import type {
  CinemaItem,
  PlaybackSessionResponse,
  WatchProgress,
} from '../api/types';
import {
  PLAYER_SPEEDS,
  type SubtitleSize,
  type WebVttCue,
  clampSubtitleOffset,
  computeProgressRatio,
  detectClientMediaCapabilities,
  findActiveCues,
  formatBitrate,
  formatClock,
  formatEpisodeCode,
  formatPlaybackModeBadge,
  formatRemainingClock,
  parseWebVtt,
  resolveSeekStrategy,
  splitBilingualLines,
} from '../viewmodels';
import { useCurationItem } from './curation-context';

type HlsInstance = {
  loadSource(url: string): void;
  attachMedia(video: HTMLVideoElement): void;
  on(event: string, cb: (...args: unknown[]) => void): void;
  destroy(): void;
};

export function CinemaPlayer({
  client,
  item,
  playlist = [],
  onSelectItem,
  onProgressChange,
  onClose,
}: {
  client: Client;
  item: CinemaItem;
  playlist?: CinemaItem[];
  onSelectItem?: (next: CinemaItem) => void;
  onProgressChange?: (itemId: string, progress: WatchProgress) => void;
  onClose: () => void;
}) {
  const { liked, marked, toggleLike, toggleMark } = useCurationItem(
    'media_item',
    item.id,
    item.liked,
    item.marked,
  );

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<HlsInstance | null>(null);
  const sessionRef = useRef<PlaybackSessionResponse | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedPosRef = useRef<number>(-1);
  const pendingResumeRef = useRef<number | null>(null);
  const launchSeqRef = useRef<number>(0);

  const clientCaps = useMemo(() => detectClientMediaCapabilities(), []);

  const [session, setSession] = useState<PlaybackSessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.durationSec || 0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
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
  const [resumeBannerSec, setResumeBannerSec] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);

  const currentIndex = useMemo(
    () => playlist.findIndex((p) => p.id === item.id),
    [playlist, item.id],
  );
  const prevItem = currentIndex > 0 ? playlist[currentIndex - 1] : null;
  const nextItem =
    currentIndex >= 0 && currentIndex < playlist.length - 1
      ? playlist[currentIndex + 1]
      : null;

  const flashFeedback = useCallback((label: string) => {
    setFeedback(label);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 950);
  }, []);

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused && !episodesOpen) {
        setControlsVisible(false);
      }
    }, 2800);
  }, [episodesOpen]);

  const persistProgress = useCallback(
    (posSec: number, durSec: number, useBeacon = false) => {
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
          `/api/cinema/items/${encodeURIComponent(item.id)}/progress`,
          new Blob([JSON.stringify(payload)], { type: 'application/json' }),
        );
        return;
      }
      void client
        .saveWatchProgress(item.id, payload)
        .then((res) => onProgressChange?.(item.id, res.progress))
        .catch(() => {});
    },
    [client, item.id, onProgressChange],
  );

  const destroyHlsClient = useCallback(() => {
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
  }, []);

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
        const res = await client.startPlayback(item.id, {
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

        // If auto-resuming on Direct Play, seek locally once metadata loads.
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

        // If HLS needs to start at resume offset, restart session once cleanly at resume point.
        if (
          targetResume > 0 &&
          res.protocol === 'hls' &&
          Math.abs(res.startOffset - targetResume) > 5
        ) {
          const resumed = await client.startPlayback(item.id, {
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
          setDuration(resumed.durationSec || item.durationSec || 0);
          setCurrentTime(resumed.startOffset);
          setAudioIndex(resumed.selectedAudioIndex);
          setResumeBannerSec(targetResume);
          setTimeout(() => setResumeBannerSec(null), 6000);
          if (resumed.subtitles.length > 0 && activeSubId === null) {
            setActiveSubId(resumed.subtitles[0].id);
          }
          setLoading(false);
          return;
        }

        sessionRef.current = res;
        setSession(res);
        setDuration(res.durationSec || item.durationSec || 0);
        setAudioIndex(res.selectedAudioIndex);
        if (targetResume > 0 && res.protocol === 'progressive') {
          pendingResumeRef.current = targetResume;
          setCurrentTime(targetResume);
          setResumeBannerSec(targetResume);
          setTimeout(() => setResumeBannerSec(null), 6000);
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
      client,
      clientCaps,
      item.id,
      item.durationSec,
      activeSubId,
      closeActiveServerSession,
    ],
  );

  // Reset per-item state and start session on item change
  useEffect(() => {
    lastSavedPosRef.current = -1;
    setActiveSubId(null);
    setSubCues([]);
    setSubOffset(0);
    setQuality('auto');
    setAudioIndex(null);
    setUpNextDismissed(false);
    setResumeBannerSec(null);
    setBufferedEnd(0);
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
  }, [item.id]);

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

    const attach = async () => {
      setBuffering(true);
      if (session.protocol === 'progressive') {
        video.src = session.streamUrl;
        video.load();
        void video.play().catch(() => {});
        return;
      }

      // HLS-fMP4: Safari native HLS or lazy-loaded hls.js with tight bandwidth caps
      if (clientCaps.hlsNative) {
        video.src = session.streamUrl;
        video.load();
        void video.play().catch(() => {});
        return;
      }

      const mod = await import('hls.js');
      if (cancelled) return;
      const HlsCtor = mod.default;
      if (!HlsCtor.isSupported()) {
        video.src = session.streamUrl;
        video.load();
        void video.play().catch(() => {});
        return;
      }

      const hls = new HlsCtor({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 20,
        maxMaxBufferLength: 30,
        maxBufferSize: 60 * 1000 * 1000,
        startFragPrefetch: true,
        backBufferLength: 20,
      });
      hlsRef.current = hls as unknown as HlsInstance;
      hls.loadSource(session.streamUrl);
      hls.attachMedia(video);
      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
        if (!cancelled) void video.play().catch(() => {});
      });
      hls.on(HlsCtor.Events.ERROR, (_ev, data) => {
        if (cancelled) return;
        const detail = data as { fatal?: boolean; details?: string };
        if (detail?.fatal) {
          setErrorMsg(
            `Stream playback error (${detail.details || 'fatal'}). Try compatibility transcode or external player.`,
          );
          setBuffering(false);
        }
      });
    };

    void attach();
    return () => {
      cancelled = true;
      destroyHlsClient();
    };
  }, [session, clientCaps.hlsNative, destroyHlsClient]);

  // Load selected WebVTT subtitle cues (zero re-fetch when offset changes!)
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

  // Periodic progress persistence every 10s while playing
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const v = videoRef.current;
      const s = sessionRef.current;
      if (!v || !s) return;
      const pos = (s.startOffset || 0) + (v.currentTime || 0);
      const dur = s.durationSec || v.duration || duration;
      persistProgress(pos, dur);
    }, 10_000);
    return () => clearInterval(timer);
  }, [playing, duration, persistProgress]);

  // Track fullscreen changes
  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => {});
      flashFeedback('Play');
    } else {
      v.pause();
      flashFeedback('Paused');
    }
    wakeControls();
  }, [flashFeedback, wakeControls]);

  const seekTo = useCallback(
    (targetSec: number) => {
      const v = videoRef.current;
      const s = sessionRef.current;
      if (!s) return;
      const clamped = Math.max(
        0,
        Math.min(duration || s.durationSec || targetSec, targetSec),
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

  const stepSeek = useCallback(
    (delta: number) => {
      seekTo(currentTime + delta);
      flashFeedback(delta > 0 ? `+${delta}s` : `${delta}s`);
    },
    [currentTime, seekTo, flashFeedback],
  );

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
    wakeControls();
  }, [wakeControls]);

  const togglePiP = useCallback(() => {
    const v = videoRef.current as
      | (HTMLVideoElement & {
          requestPictureInPicture?: () => Promise<void>;
        })
      | null;
    if (!v) return;
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => {});
    } else if (v.requestPictureInPicture) {
      void v.requestPictureInPicture().catch(() => {});
    }
  }, []);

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

  // Comprehensive cinema keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
        if (episodesOpen) {
          setEpisodesOpen(false);
          return;
        }
        if (!document.fullscreenElement) {
          e.preventDefault();
          handleClose();
        }
        return;
      }
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSeek(-10);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepSeek(10);
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        stepSeek(-15);
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        stepSeek(15);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMuted(false);
        setVolume((v) => {
          const next = Math.min(1, Math.round((v + 0.1) * 10) / 10);
          flashFeedback(`Volume ${Math.round(next * 100)}%`);
          return next;
        });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.max(0, Math.round((v - 0.1) * 10) / 10);
          flashFeedback(`Volume ${Math.round(next * 100)}%`);
          return next;
        });
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setMuted((m) => {
          flashFeedback(!m ? 'Muted' : 'Unmuted');
          return !m;
        });
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        if (activeSubId) {
          setActiveSubId(null);
          flashFeedback('Subtitles off');
        } else if (session?.subtitles.length) {
          setActiveSubId(session.subtitles[0].id);
          flashFeedback('Subtitles on');
        }
      } else if (e.key === '[') {
        e.preventDefault();
        setSubOffset((o) => {
          const next = clampSubtitleOffset(o - 0.25);
          flashFeedback(`Subtitle ${next >= 0 ? '+' : ''}${next.toFixed(2)}s`);
          return next;
        });
      } else if (e.key === ']') {
        e.preventDefault();
        setSubOffset((o) => {
          const next = clampSubtitleOffset(o + 0.25);
          flashFeedback(`Subtitle ${next >= 0 ? '+' : ''}${next.toFixed(2)}s`);
          return next;
        });
      } else if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setShowStats((s) => !s);
      } else if (e.key.toLowerCase() === 'n' && nextItem && onSelectItem) {
        e.preventDefault();
        onSelectItem(nextItem);
      } else if (e.key.toLowerCase() === 'p' && prevItem && onSelectItem) {
        e.preventDefault();
        onSelectItem(prevItem);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    episodesOpen,
    handleClose,
    togglePlay,
    stepSeek,
    toggleFullscreen,
    activeSubId,
    session,
    flashFeedback,
    nextItem,
    prevItem,
    onSelectItem,
  ]);

  const displayTime = scrubValue !== null ? scrubValue : currentTime;
  const activeCues = useMemo(
    () => (activeSubId ? findActiveCues(subCues, displayTime, subOffset) : []),
    [activeSubId, subCues, displayTime, subOffset],
  );
  const topCues = activeCues.filter((c) => c.topAligned);
  const bottomCues = activeCues.filter((c) => !c.topAligned);
  const activeSubTrack = session?.subtitles.find((s) => s.id === activeSubId);

  const showUpNext =
    Boolean(nextItem && onSelectItem) &&
    !upNextDismissed &&
    duration > 30 &&
    duration - currentTime <= 15 &&
    duration - currentTime > 0;

  const epCode =
    item.seasonNumber !== null || item.episodeNumber !== null
      ? formatEpisodeCode(item.seasonNumber, item.episodeNumber, item.partIndex)
      : null;

  const modeBadge = session
    ? formatPlaybackModeBadge(session.mode, session.resolution)
    : 'Preparing…';

  // Glisse Menu entries
  const externalMenuItems: MenuEntry[] = session
    ? [
        {
          label: 'Open in IINA',
          icon: <ExternalLink size={14} strokeWidth={1.6} />,
          onSelect: () => {
            window.location.href = session.externalPlayers.iina;
          },
        },
        {
          label: 'Open in Infuse',
          icon: <ExternalLink size={14} strokeWidth={1.6} />,
          onSelect: () => {
            window.location.href = session.externalPlayers.infuse;
          },
        },
        {
          label: 'Open in VLC',
          icon: <ExternalLink size={14} strokeWidth={1.6} />,
          onSelect: () => {
            window.location.href = session.externalPlayers.vlc;
          },
        },
        'separator',
        {
          label: 'Copy direct stream URL',
          icon: <Copy size={14} strokeWidth={1.6} />,
          onSelect: () => {
            void navigator.clipboard
              ?.writeText(session.externalUrl)
              .then(() => toast.success('Direct stream URL copied (valid 4h)'))
              .catch(() => toast(session.externalUrl));
          },
        },
        {
          label: 'Download original',
          icon: <Download size={14} strokeWidth={1.6} />,
          onSelect: () => {
            const a = document.createElement('a');
            a.href = session.downloadUrl;
            a.download = item.filename;
            a.click();
          },
        },
      ]
    : [];

  const audioMenuItems: MenuEntry[] = (session?.audioTracks || []).map((t) => ({
    label: `${t.title || t.lang.toUpperCase() || `Track ${t.index + 1}`} · ${t.codec.toUpperCase()} ${t.channels}ch`,
    icon:
      t.index === (audioIndex ?? session?.selectedAudioIndex ?? 0) ? (
        <Check size={14} strokeWidth={2} />
      ) : undefined,
    onSelect: () => {
      setAudioIndex(t.index);
      void launchSession({
        nextQuality: quality,
        nextAudioIndex: t.index,
        startSec: currentTime,
      });
    },
  }));

  const subtitleMenuItems: MenuEntry[] = [
    {
      label: 'Off',
      icon:
        activeSubId === null ? <Check size={14} strokeWidth={2} /> : undefined,
      onSelect: () => setActiveSubId(null),
    },
    ...(session?.subtitles || []).map((s) => ({
      label: s.label,
      icon:
        activeSubId === s.id ? <Check size={14} strokeWidth={2} /> : undefined,
      onSelect: () => setActiveSubId(s.id),
    })),
    ...(activeSubId
      ? ([
          'separator',
          {
            label: `Timing -0.25s (${subOffset >= 0 ? '+' : ''}${subOffset.toFixed(2)}s)`,
            onSelect: () => setSubOffset((o) => clampSubtitleOffset(o - 0.25)),
          },
          {
            label: `Timing +0.25s (${subOffset >= 0 ? '+' : ''}${subOffset.toFixed(2)}s)`,
            onSelect: () => setSubOffset((o) => clampSubtitleOffset(o + 0.25)),
          },
          {
            label: 'Reset timing (0.00s)',
            onSelect: () => setSubOffset(0),
          },
          'separator',
          {
            label: 'Size: Small',
            icon:
              subSize === 'sm' ? (
                <Check size={14} strokeWidth={2} />
              ) : undefined,
            onSelect: () => setSubSize('sm'),
          },
          {
            label: 'Size: Medium',
            icon:
              subSize === 'md' ? (
                <Check size={14} strokeWidth={2} />
              ) : undefined,
            onSelect: () => setSubSize('md'),
          },
          {
            label: 'Size: Large',
            icon:
              subSize === 'lg' ? (
                <Check size={14} strokeWidth={2} />
              ) : undefined,
            onSelect: () => setSubSize('lg'),
          },
        ] as MenuEntry[])
      : []),
  ];

  const qualityAndSpeedItems: MenuEntry[] = [
    ...(
      session?.qualityOptions || [{ id: 'auto', label: 'Auto (Original)' }]
    ).map((q) => ({
      label: q.label,
      icon: quality === q.id ? <Check size={14} strokeWidth={2} /> : undefined,
      onSelect: () => {
        setQuality(q.id);
        void launchSession({
          nextQuality: q.id,
          nextAudioIndex: audioIndex,
          startSec: currentTime,
        });
      },
    })),
    'separator',
    ...PLAYER_SPEEDS.map((sp) => ({
      label: `Speed ${sp}×`,
      icon: speed === sp ? <Check size={14} strokeWidth={2} /> : undefined,
      onSelect: () => setSpeed(sp),
    })),
  ];

  const bufferedPct =
    duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div
      ref={stageRef}
      className={`cinema-player-stage${controlsVisible ? ' hud-visible' : ' hud-hidden'}`}
      data-theme="dark"
      data-cinema-player="true"
      data-playback-mode={session?.mode || 'loading'}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      onMouseMove={wakeControls}
      onTouchStart={wakeControls}
    >
      {/* Live video element marked as Glisse optical backdrop */}
      {session && session.protocol !== 'external' && (
        <video
          ref={videoRef}
          data-glisse-backdrop=""
          className="cp-video"
          playsInline
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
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
            }
          }}
          onPlay={() => {
            setPlaying(true);
            setBuffering(false);
            wakeControls();
          }}
          onPause={() => {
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
          onWaiting={() => setBuffering(true)}
          onPlaying={() => setBuffering(false)}
          onCanPlay={() => setBuffering(false)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            const s = sessionRef.current;
            const absTime = (s?.startOffset || 0) + (v.currentTime || 0);
            setCurrentTime(absTime);
            if (v.buffered.length > 0) {
              const end =
                (s?.startOffset || 0) + v.buffered.end(v.buffered.length - 1);
              setBufferedEnd(end);
            }
          }}
          onEnded={() => {
            setPlaying(false);
            setControlsVisible(true);
            persistProgress(duration, duration);
            if (nextItem && onSelectItem && !upNextDismissed) {
              onSelectItem(nextItem);
            }
          }}
          onError={() => {
            setBuffering(false);
            if (session.protocol === 'progressive' && quality === 'auto') {
              // Automatically escalate to server HLS remux/transcode if native playback fails
              setErrorMsg(
                'Browser could not decode this stream natively. Try compatibility transcode or an external player.',
              );
            }
          }}
        >
          {/* Mirror active WebVTT onto native <track> for Safari/iOS fullscreen */}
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

      {/* Subtle cinema vignettes only at top & bottom edges for glass legibility */}
      <div className="cp-vignette-top" aria-hidden="true" />
      <div className="cp-vignette-bottom" aria-hidden="true" />

      {/* Bilingual cinema subtitle stage */}
      {topCues.length > 0 && (
        <div
          className={`cp-sub-stage cp-sub-top cp-sub-${subSize}`}
          aria-live="off"
        >
          {topCues.map((cue, idx) => {
            const split = splitBilingualLines(cue.text);
            return (
              <div key={`t-${idx}`} className="cp-sub-cue">
                <span className="cp-sub-primary">{split.primary}</span>
                {split.secondary && (
                  <span className="cp-sub-secondary">{split.secondary}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {bottomCues.length > 0 && (
        <div
          className={`cp-sub-stage cp-sub-bottom cp-sub-${subSize}`}
          aria-live="off"
        >
          {bottomCues.map((cue, idx) => {
            const split = splitBilingualLines(cue.text);
            return (
              <div key={`b-${idx}`} className="cp-sub-cue">
                <span className="cp-sub-primary">{split.primary}</span>
                {split.secondary && (
                  <span className="cp-sub-secondary">{split.secondary}</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Top Floating Liquid Glass Chrome */}
      <header className="cp-top-bar">
        <div className="cp-top-left">
          <GlisseButton
            size="lg"
            icon={<ChevronLeft size={18} strokeWidth={1.8} />}
            aria-label="Close player"
            onClick={handleClose}
          />
          <Glass variant="regular" className="cp-title-pill">
            <div className="cp-title-line">
              {epCode && <span className="cp-ep-pill">{epCode}</span>}
              <strong className="cp-title-text" title={item.title}>
                {item.titleName || item.title}
              </strong>
            </div>
            <div className="cp-meta-line">
              <span className="cp-mode-chip">
                <Zap size={11} strokeWidth={2} aria-hidden="true" />
                {modeBadge}
              </span>
              {session?.video?.isHdr && (
                <span className="cp-hdr-chip">
                  {session.video.isDolbyVision ? 'DoVi' : 'HDR'}
                </span>
              )}
              {session?.nasCpuHint && (
                <span className="cp-cpu-chip">NAS {session.nasCpuHint}</span>
              )}
            </div>
          </Glass>
        </div>

        <div className="cp-top-right">
          <GlisseToolbar
            aria-label="Player actions"
            items={[
              [
                {
                  label: liked ? 'Unlike' : 'Like',
                  icon: (
                    <Heart
                      size={16}
                      strokeWidth={1.7}
                      fill={liked ? 'currentColor' : 'none'}
                    />
                  ),
                  pressed: liked,
                  onSelect: toggleLike,
                },
                {
                  label: marked ? 'Unmark' : 'Mark',
                  icon: (
                    <Bookmark
                      size={16}
                      strokeWidth={1.7}
                      fill={marked ? 'currentColor' : 'none'}
                    />
                  ),
                  pressed: marked,
                  onSelect: toggleMark,
                },
                {
                  label: 'Stream stats',
                  icon: <Activity size={16} strokeWidth={1.7} />,
                  pressed: showStats,
                  onSelect: () => setShowStats((s) => !s),
                },
                {
                  label: 'Picture in Picture',
                  icon: <PictureInPicture2 size={16} strokeWidth={1.7} />,
                  onSelect: togglePiP,
                },
              ],
            ]}
          />
          {externalMenuItems.length > 0 && (
            <GlisseMenu
              aria-label="External players and download"
              icon={<ExternalLink size={16} strokeWidth={1.7} />}
              items={externalMenuItems}
            />
          )}
        </div>
      </header>

      {/* Stream Telemetry Liquid Glass Card */}
      {showStats && session && (
        <Glass variant="regular" className="cp-stats-card">
          <div className="cp-stats-head">
            <strong>Playback Telemetry</strong>
            <span>{session.nasCpuHint}</span>
          </div>
          <dl className="cp-stats-grid">
            <dt>Engine</dt>
            <dd>
              {modeBadge} ({session.protocol.toUpperCase()})
            </dd>
            <dt>Video</dt>
            <dd>
              {session.video.codec
                ? `${session.video.codec.toUpperCase()} ${session.video.width}×${session.video.height}${session.video.bitDepth > 8 ? ` ${session.video.bitDepth}-bit` : ''}`
                : item.container.toUpperCase()}
            </dd>
            <dt>Bitrate</dt>
            <dd>{formatBitrate(session.bitrate) || 'Auto'}</dd>
            <dt>Buffer</dt>
            <dd>{Math.max(0, Math.round(bufferedEnd - currentTime))}s ahead</dd>
            {session.reasons.length > 0 && (
              <>
                <dt>Decision</dt>
                <dd>{session.reasons.join(' · ')}</dd>
              </>
            )}
          </dl>
        </Glass>
      )}

      {/* Center Lens: Loading / Buffering / Paused / Error / External-Only */}
      <div className="cp-center-layer">
        {(loading || buffering) &&
          !errorMsg &&
          session?.protocol !== 'external' && (
            <Glass variant="clear" className="cp-center-spinner">
              <GlisseSpinner size="lg" aria-label="Buffering video" />
            </Glass>
          )}

        {!loading &&
          !buffering &&
          !playing &&
          !errorMsg &&
          session &&
          session.protocol !== 'external' && (
            <GlisseButton
              size="lg"
              variant="glass"
              className="cp-center-play"
              icon={<Play size={26} strokeWidth={1.8} />}
              aria-label="Play"
              onClick={togglePlay}
            />
          )}

        {feedback && (
          <Glass variant="regular" className="cp-feedback-pill" role="status">
            {feedback}
          </Glass>
        )}

        {(errorMsg || session?.protocol === 'external') && (
          <Glass variant="regular" className="cp-fallback-card" role="status">
            <h3>
              {session?.protocol === 'external'
                ? 'Play in Native Cinema App'
                : 'Stream Playback Notice'}
            </h3>
            <p>{errorMsg || session?.reasons.join(' · ')}</p>
            <div className="cp-fallback-actions">
              {session && (
                <>
                  <GlisseButton
                    variant="filled"
                    icon={<ExternalLink size={15} strokeWidth={1.7} />}
                    onClick={() => {
                      window.location.href = session.externalPlayers.iina;
                    }}
                  >
                    Open in IINA
                  </GlisseButton>
                  <GlisseButton
                    onClick={() => {
                      window.location.href = session.externalPlayers.infuse;
                    }}
                  >
                    Infuse
                  </GlisseButton>
                  <GlisseButton
                    onClick={() => {
                      window.location.href = session.externalPlayers.vlc;
                    }}
                  >
                    VLC
                  </GlisseButton>
                  {session.qualityOptions.some((q) => q.id === '1080p') &&
                    quality === 'auto' && (
                      <GlisseButton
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
                      </GlisseButton>
                    )}
                </>
              )}
              <GlisseButton
                icon={<Download size={15} strokeWidth={1.7} />}
                onClick={() => {
                  const a = document.createElement('a');
                  a.href =
                    session?.downloadUrl ||
                    `/api/cinema/items/${encodeURIComponent(item.id)}/stream?download=1`;
                  a.download = item.filename;
                  a.click();
                }}
              >
                Download
              </GlisseButton>
            </div>
          </Glass>
        )}
      </div>

      {/* Resume Notification Glass Pill */}
      {resumeBannerSec !== null && (
        <div className="cp-resume-wrap">
          <Glass variant="regular" className="cp-resume-pill">
            <span>Resumed at {formatClock(resumeBannerSec)}</span>
          </Glass>
          <GlisseButton
            size="sm"
            onClick={() => {
              setResumeBannerSec(null);
              seekTo(0);
            }}
          >
            Start over
          </GlisseButton>
        </div>
      )}

      {/* Up Next Liquid Glass Card */}
      {showUpNext && nextItem && onSelectItem && (
        <Glass variant="regular" className="cp-upnext-card">
          <span className="cp-upnext-label">
            Up Next · {Math.max(1, Math.ceil(duration - currentTime))}s
          </span>
          <strong>{nextItem.title}</strong>
          <div className="cp-upnext-actions">
            <GlisseButton
              variant="filled"
              size="sm"
              icon={<SkipForward size={14} strokeWidth={1.8} />}
              onClick={() => onSelectItem(nextItem)}
            >
              Play Next
            </GlisseButton>
            <GlisseButton size="sm" onClick={() => setUpNextDismissed(true)}>
              Cancel
            </GlisseButton>
          </div>
        </Glass>
      )}

      {/* Bottom Floating Liquid Glass Controls (zero nested glass!) */}
      {session?.protocol !== 'external' && (
        <footer className="cp-bottom-dock">
          {/* Timeline row with Glisse magnifying-lens Slider */}
          <div className="cp-timeline-row">
            <Glass variant="clear" className="cp-time-pill">
              {formatClock(displayTime)}
            </Glass>

            <div className="cp-scrubber-wrap">
              <div
                className="cp-buffer-fill"
                style={{ width: `${bufferedPct}%` }}
                aria-hidden="true"
              />
              <GlisseSlider
                aria-label="Seek timeline"
                min={0}
                max={Math.max(1, Math.round(duration))}
                step={1}
                value={Math.min(
                  Math.max(1, Math.round(duration)),
                  Math.round(displayTime),
                )}
                onValueChange={(val) => {
                  setScrubValue(val);
                  wakeControls();
                }}
                onPointerUp={() => {
                  if (scrubValue !== null) {
                    const target = scrubValue;
                    setScrubValue(null);
                    seekTo(target);
                  }
                }}
                onKeyUp={(e) => {
                  if (
                    scrubValue !== null &&
                    (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                  ) {
                    const target = scrubValue;
                    setScrubValue(null);
                    seekTo(target);
                  }
                }}
              />
            </div>

            <Glass
              variant="clear"
              interactive
              role="button"
              tabIndex={0}
              className="cp-time-pill"
              aria-label="Toggle remaining time"
              onClick={() => setShowRemaining((r) => !r)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setShowRemaining((r) => !r);
                }
              }}
            >
              {showRemaining
                ? formatRemainingClock(displayTime, duration)
                : formatClock(duration)}
            </Glass>
          </div>

          {/* Transport & Settings Controls Row */}
          <div className="cp-controls-row">
            <div className="cp-controls-left">
              <GlisseButton
                variant="filled"
                size="lg"
                icon={
                  playing ? (
                    <Pause size={18} strokeWidth={2} />
                  ) : (
                    <Play size={18} strokeWidth={2} />
                  )
                }
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={togglePlay}
              />

              <GlisseToolbar
                aria-label="Transport controls"
                items={[
                  [
                    ...(prevItem && onSelectItem
                      ? [
                          {
                            label: 'Previous episode',
                            icon: <SkipBack size={16} strokeWidth={1.7} />,
                            onSelect: () => onSelectItem(prevItem),
                          },
                        ]
                      : []),
                    {
                      label: 'Rewind 10 seconds',
                      icon: <RotateCcw size={16} strokeWidth={1.7} />,
                      onSelect: () => stepSeek(-10),
                    },
                    {
                      label: 'Forward 10 seconds',
                      icon: <RotateCw size={16} strokeWidth={1.7} />,
                      onSelect: () => stepSeek(10),
                    },
                    ...(nextItem && onSelectItem
                      ? [
                          {
                            label: 'Next episode',
                            icon: <SkipForward size={16} strokeWidth={1.7} />,
                            onSelect: () => onSelectItem(nextItem),
                          },
                        ]
                      : []),
                  ],
                ]}
              />

              <div className="cp-volume-cluster">
                <GlisseButton
                  icon={
                    muted || volume === 0 ? (
                      <VolumeX size={16} strokeWidth={1.7} />
                    ) : volume < 0.5 ? (
                      <Volume1 size={16} strokeWidth={1.7} />
                    ) : (
                      <Volume2 size={16} strokeWidth={1.7} />
                    )
                  }
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  onClick={() => setMuted((m) => !m)}
                />
                <div className="cp-volume-slider">
                  <GlisseSlider
                    aria-label="Volume"
                    min={0}
                    max={100}
                    step={1}
                    value={muted ? 0 : Math.round(volume * 100)}
                    onValueChange={(v) => {
                      setMuted(v === 0);
                      setVolume(v / 100);
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="cp-controls-right">
              {audioMenuItems.length > 1 && (
                <GlisseMenu
                  aria-label="Audio track"
                  icon={<AudioLines size={16} strokeWidth={1.7} />}
                  items={audioMenuItems}
                />
              )}

              {(session?.subtitles.length || 0) > 0 && (
                <GlisseMenu
                  aria-label="Subtitles"
                  icon={<Subtitles size={16} strokeWidth={1.7} />}
                  items={subtitleMenuItems}
                />
              )}

              <GlisseMenu
                aria-label="Quality and speed"
                icon={<SlidersHorizontal size={16} strokeWidth={1.7} />}
                items={qualityAndSpeedItems}
              />

              {playlist.length > 1 && onSelectItem && (
                <GlisseButton
                  icon={<ListVideo size={16} strokeWidth={1.7} />}
                  aria-label="Episodes"
                  onClick={() => setEpisodesOpen(true)}
                />
              )}

              <GlisseButton
                icon={
                  fullscreen ? (
                    <Minimize size={16} strokeWidth={1.7} />
                  ) : (
                    <Maximize size={16} strokeWidth={1.7} />
                  )
                }
                aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                onClick={toggleFullscreen}
              />
            </div>
          </div>
        </footer>
      )}

      {/* Glisse Liquid Glass Episodes Sheet */}
      {playlist.length > 1 && onSelectItem && (
        <GlisseSheet
          open={episodesOpen}
          onOpenChange={setEpisodesOpen}
          title={item.titleName || 'Episodes'}
          closeButton
          snapPoints={[0.55, 0.85]}
        >
          <div className="cp-episode-sheet-list">
            {playlist.map((ep) => {
              const code = formatEpisodeCode(
                ep.seasonNumber,
                ep.episodeNumber,
                ep.partIndex,
              );
              const isCurrent = ep.id === item.id;
              const pct = ep.progress
                ? Math.round(
                    computeProgressRatio(
                      ep.progress.positionSec,
                      ep.progress.durationSec,
                    ) * 100,
                  )
                : 0;
              return (
                <button
                  key={ep.id}
                  type="button"
                  className={`cp-episode-sheet-row${isCurrent ? ' active' : ''}`}
                  onClick={() => {
                    setEpisodesOpen(false);
                    if (!isCurrent) onSelectItem(ep);
                  }}
                >
                  <span className="cp-episode-sheet-code">{code}</span>
                  <span className="cp-episode-sheet-main">
                    <strong>{ep.title}</strong>
                    <small>{ep.filename}</small>
                    {pct > 0 && (
                      <span className="cp-episode-sheet-bar">
                        <span style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </span>
                  {isCurrent && <span className="cp-episode-now">Playing</span>}
                </button>
              );
            })}
          </div>
        </GlisseSheet>
      )}
    </div>
  );
}
