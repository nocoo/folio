import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Disc,
  Download,
  FolderOpen,
  GalleryHorizontalEnd,
  Heart,
  Image as ImageIcon,
  Info,
  Keyboard,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Timer,
  X,
  ZoomIn,
  ZoomOut,
} from '@nocoo/basalt/icons';
import {
  THUMB_HD,
  THUMB_MEDIUM,
  THUMB_SMALL,
  fullById,
  thumbById,
} from '../api/client';
import type { LightboxPhoto } from '../api/types';
import {
  SLIDESHOW_INTERVALS,
  type SlideshowTransition,
  buildShuffleOrder,
  clampPanOffset,
  clampStageValue,
  computeMinimapRect,
  computeRotationFit,
  computeZoomAtPoint,
  formatMegapixels,
  formatStageBytes,
  preloadIndices,
  shouldUseHdPreview,
} from '../viewmodels';
import { useCurationItem } from '../components/curation-context';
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
} from '../components/stage-ui';

const LIGHTBOX_SHORTCUTS: readonly [string, string][] = [
  ['← →', 'Previous / next image'],
  ['Home End', 'First / last image'],
  ['Space', 'Play / pause slideshow'],
  ['+ −', 'Zoom in / out'],
  ['0', 'Fit to screen'],
  ['Dbl-click', 'Zoom to point / fit'],
  ['R', 'Rotate view'],
  ['V', 'Play / pause Live Photo'],
  ['L', 'Like'],
  ['M', 'Mark'],
  ['I', 'Info panel'],
  ['G', 'Filmstrip'],
  ['F', 'Fullscreen'],
  ['?', 'Shortcuts'],
  ['Esc', 'Exit slideshow / close'],
];

type ShotEntry = {
  uid: number;
  photo: LightboxPhoto;
  dir: number;
  kind: 'init' | 'nav' | 'scrub';
  leaving: boolean;
  kx: string;
  ky: string;
};

type FeedbackState = {
  key: number;
  icon: ReactNode;
  text: string;
};

function formatModifiedDate(ms?: number | null): string | null {
  if (!ms || !Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function photoThumbSrcFor(item: LightboxPhoto, width: number): string {
  if (item.thumbUrl) {
    return item.thumbUrl.replace(/([?&]w=)\d+/, `$1${width}`);
  }
  return thumbById(item.id, width, item.mtimeMs);
}

export function LightboxView({
  photos,
  index,
  interval: initialInterval,
  playing: initialPlaying = false,
  onClose,
  onOpenAlbum,
  openAlbumLabel = 'Open album',
}: {
  photos: LightboxPhoto[];
  index: number;
  interval: number;
  playing?: boolean;
  onClose: () => void;
  onOpenAlbum?: (albumId: string) => void;
  openAlbumLabel?: string;
}) {
  const count = photos.length;
  const initialIdx = clampStageValue(index, 0, Math.max(0, count - 1));

  const stageRef = useRef<HTMLDivElement>(null);
  const dockWrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const plateRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLDivElement>(null);

  const reduced = useReducedMotion();
  useDialogFocusTrap(stageRef);
  useStageDockHeight(stageRef, dockWrapRef);
  useStageGlassLight(stageRef);
  const { tooltipNode, hideTooltip } = useStageTooltips(stageRef);

  const [selectedId, setSelectedId] = useState<string | null>(
    () => photos[initialIdx]?.id ?? null,
  );
  const [fallbackIdx, setFallbackIdx] = useState(initialIdx);

  const foundIdx = selectedId
    ? photos.findIndex((p) => p.id === selectedId)
    : -1;
  const current =
    count === 0
      ? -1
      : foundIdx !== -1
        ? foundIdx
        : clampStageValue(fallbackIdx, 0, count - 1);
  const photo = current >= 0 ? photos[current] : undefined;

  useEffect(() => {
    if (count === 0) {
      onClose();
      return;
    }
    if (foundIdx === -1 && photo) {
      setSelectedId(photo.id);
      setFallbackIdx(current);
    }
  }, [count, foundIdx, current, photo, onClose]);

  const [slideshow, setSlideshow] = useState(initialPlaying);
  const [playing, setPlaying] = useState(initialPlaying);
  const [intervalSec, setIntervalSec] = useState<number>(() =>
    (SLIDESHOW_INTERVALS as readonly number[]).includes(initialInterval)
      ? initialInterval
      : 3,
  );
  const [transition, setTransition] = useState<SlideshowTransition>('drift');
  const [shuffle, setShuffle] = useState(false);
  const [shuffleOrder, setShuffleOrder] = useState<number[] | null>(null);
  const [loop, setLoop] = useState(true);
  const [slideProgress, setSlideProgress] = useState(0);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [instantTransform, setInstantTransform] = useState(false);
  const [panning, setPanning] = useState(false);
  const [rotation, setRotation] = useState(0);

  const [preferOriginal, setPreferOriginal] = useState(false);
  const [alwaysOriginal, setAlwaysOriginal] = useState(false);
  const [livePlaying, setLivePlaying] = useState(false);
  const [ambientOn, setAmbientOn] = useState(true);
  const [filmOpen, setFilmOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLElement | null>(
    null,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [idle, setIdle] = useState(false);

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverLeft, setHoverLeft] = useState(0);
  const [hoverFrac, setHoverFrac] = useState(0);
  const [scrubbingRail, setScrubbingRail] = useState(false);

  const [loadedSrcs, setLoadedSrcs] = useState<Record<string, boolean>>({});
  const [shots, setShots] = useState<ShotEntry[]>(() =>
    photo
      ? [
          {
            uid: 1,
            photo,
            dir: 1,
            kind: 'init',
            leaving: false,
            kx: `${(initialIdx % 2 ? -1 : 1) * 2.2}%`,
            ky: `${(initialIdx % 3 ? 1 : -1) * 1.6}%`,
          },
        ]
      : [],
  );
  const shotSeqRef = useRef(2);
  const lastShotPhotoIdRef = useRef<string | null>(photo?.id ?? null);

  const [ambientLayers, setAmbientLayers] = useState<[string, string]>(() => {
    const first = photo ? photoThumbSrcFor(photo, THUMB_MEDIUM) : '';
    return [first, ''];
  });
  const [ambientFlip, setAmbientFlip] = useState<0 | 1>(0);

  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const feedbackSeqRef = useRef(0);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [likeBurstKey, setLikeBurstKey] = useState(0);
  const [markBurstKey, setMarkBurstKey] = useState(0);

  const [notices, setNotices] = useState<StageNoticeItem[]>([]);
  const noticeSeqRef = useRef(0);

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));

  useEffect(() => {
    const onResize = () =>
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const { liked, marked, toggleLike, toggleMark } = useCurationItem(
    photo?.entityType || 'image',
    photo?.id || '',
    photo?.liked ?? false,
    photo?.marked ?? false,
  );

  const hdEligible = !photo?.viewUrl && shouldUseHdPreview(photo);
  const effectivePreferOriginal = preferOriginal || alwaysOriginal;
  const usingHdPreview = hdEligible && !effectivePreferOriginal && zoom <= 1;

  const photoSrcFor = useCallback(
    (item: LightboxPhoto, forceOriginal = false) => {
      if (item.viewUrl) return item.viewUrl;
      const useHd =
        shouldUseHdPreview(item) &&
        !forceOriginal &&
        !effectivePreferOriginal &&
        zoom <= 1;
      return useHd
        ? thumbById(item.id, THUMB_HD, item.mtimeMs)
        : fullById(item.id, item.mtimeMs);
    },
    [effectivePreferOriginal, zoom],
  );

  const currentSrc = photo ? photoSrcFor(photo) : '';
  const downloadSrc = photo
    ? photo.downloadUrl || `${fullById(photo.id)}?download=1`
    : '';
  const hasLivePhoto = Boolean(photo?.liveVideoUrl);
  const hasCompanionRaw = Boolean(photo?.rawDownloadUrl);

  useEffect(() => {
    setLivePlaying(false);
  }, [photo?.id]);

  const showFeedback = useCallback((ico: ReactNode, text: string) => {
    const key = ++feedbackSeqRef.current;
    setFeedback({ key, icon: ico, text });
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 950);
  }, []);

  const pushNotice = useCallback(
    (text: string, ico: ReactNode, id?: string, duration = 2600) => {
      const key = ++noticeSeqRef.current;
      setNotices((prev) => {
        const filtered = id ? prev.filter((n) => n.id !== id) : prev;
        return [{ key, id, text, icon: ico, duration }, ...filtered].slice(
          0,
          3,
        );
      });
      setTimeout(() => {
        setNotices((prev) => prev.filter((n) => n.key !== key));
      }, duration);
    },
    [],
  );

  const nextIndex = useMemo(() => {
    if (count <= 0) return -1;
    if (shuffle && shuffleOrder && shuffleOrder.length === count) {
      const pos = shuffleOrder.indexOf(current);
      return pos >= 0 ? shuffleOrder[(pos + 1) % count] : 0;
    }
    if (current + 1 < count) return current + 1;
    return loop ? 0 : current;
  }, [count, shuffle, shuffleOrder, current, loop]);

  const spawnShot = useCallback(
    (
      nextPhoto: LightboxPhoto,
      idx: number,
      dir: number,
      kind: 'nav' | 'scrub',
    ) => {
      const uid = shotSeqRef.current++;
      const kx = `${(idx % 2 ? -1 : 1) * 2.2}%`;
      const ky = `${(idx % 3 ? 1 : -1) * 1.6}%`;
      setShots((prev) => [
        ...prev.map((s) => ({ ...s, leaving: true, dir })),
        { uid, photo: nextPhoto, dir, kind, leaving: false, kx, ky },
      ]);
      const thumbUrl = photoThumbSrcFor(nextPhoto, THUMB_MEDIUM);
      setAmbientFlip((prevFlip) => {
        const nextFlip: 0 | 1 = prevFlip === 0 ? 1 : 0;
        setAmbientLayers((layers) => {
          const copy: [string, string] = [...layers] as [string, string];
          copy[nextFlip] = thumbUrl;
          return copy;
        });
        return nextFlip;
      });
      setTimeout(() => {
        setShots((prev) => prev.filter((s) => !s.leaving || s.uid === uid));
      }, 1600);
    },
    [],
  );

  useEffect(() => {
    if (!photo) return;
    if (lastShotPhotoIdRef.current === photo.id) {
      // Keep photo metadata (e.g. liked/marked) fresh without re-animating
      setShots((prev) =>
        prev.map((s) => (s.photo.id === photo.id ? { ...s, photo } : s)),
      );
      return;
    }
    lastShotPhotoIdRef.current = photo.id;
    spawnShot(photo, current, 1, 'nav');
  }, [photo, current, spawnShot]);

  const go = useCallback(
    (n: number, dir?: number, kind: 'nav' | 'scrub' = 'nav') => {
      if (!count) return;
      const targetIdx = loop
        ? ((n % count) + count) % count
        : clampStageValue(n, 0, count - 1);
      if (targetIdx === current) return;
      const nextPhoto = photos[targetIdx];
      if (!nextPhoto) return;
      const effectiveDir = dir ?? (targetIdx > current ? 1 : -1);
      lastShotPhotoIdRef.current = nextPhoto.id;
      setSelectedId(nextPhoto.id);
      setFallbackIdx(targetIdx);
      setSlideProgress(0);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setRotation(0);
      setInstantTransform(false);
      spawnShot(nextPhoto, targetIdx, effectiveDir, kind);
    },
    [count, loop, current, photos, spawnShot],
  );

  const step = useCallback(
    (delta: number) => go(current + delta, delta),
    [go, current],
  );

  const fit = useCallback(() => {
    setInstantTransform(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const zoomTo = useCallback(
    (
      nextZoom: number,
      cx = viewport.w / 2,
      cy = viewport.h / 2,
      instant = false,
    ) => {
      if (!photo) return;
      const { bw, bh } = computeRotationFit(
        photo.width || 1200,
        photo.height || 1600,
        viewport.w,
        viewport.h,
        rotation,
      );
      const result = computeZoomAtPoint({
        zoom,
        nextZoom,
        pan,
        cx,
        cy,
        viewportWidth: viewport.w,
        viewportHeight: viewport.h,
        boxWidth: bw,
        boxHeight: bh,
      });
      setInstantTransform(instant);
      setZoom(result.zoom);
      setPan(result.pan);
    },
    [photo, viewport, rotation, zoom, pan],
  );

  const rotateView = useCallback(() => {
    setRotation((r) => r + 90);
    setInstantTransform(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const runViewTransition = useCallback(
    (fn: () => void) => {
      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => void;
      };
      if (typeof doc.startViewTransition === 'function' && !reduced) {
        doc.startViewTransition(fn);
      } else {
        fn();
      }
    },
    [reduced],
  );

  const enterSlideshow = useCallback(() => {
    runViewTransition(() => {
      setSlideshow(true);
      setRotation(0);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setInfoOpen(false);
      setFilmOpen(false);
      setSettingsAnchor(null);
      if (shuffle) {
        setShuffleOrder(buildShuffleOrder(count, current));
      }
    });
    setPlaying(true);
  }, [runViewTransition, shuffle, count, current]);

  const exitSlideshow = useCallback(() => {
    setPlaying(false);
    setSlideProgress(0);
    runViewTransition(() => {
      setSlideshow(false);
    });
  }, [runViewTransition]);

  const togglePlay = useCallback(() => {
    if (!slideshow) {
      enterSlideshow();
      return;
    }
    setPlaying((prev) => {
      const next = !prev;
      showFeedback(
        next ? (
          <Play size={18} strokeWidth={1.8} aria-hidden="true" />
        ) : (
          <Pause size={18} strokeWidth={1.8} aria-hidden="true" />
        ),
        next ? `Slideshow · ${intervalSec}s` : 'Paused',
      );
      return next;
    });
  }, [slideshow, enterSlideshow, showFeedback, intervalSec]);

  const handleToggleLike = useCallback(() => {
    const nextLiked = !liked;
    toggleLike();
    if (nextLiked) setLikeBurstKey((k) => k + 1);
    showFeedback(
      <Heart
        size={18}
        strokeWidth={1.8}
        fill={nextLiked ? 'currentColor' : 'none'}
        aria-hidden="true"
      />,
      nextLiked ? 'Liked' : 'Like removed',
    );
  }, [liked, toggleLike, showFeedback]);

  const handleToggleMark = useCallback(() => {
    const nextMarked = !marked;
    toggleMark();
    if (nextMarked) setMarkBurstKey((k) => k + 1);
    showFeedback(
      <Bookmark
        size={18}
        strokeWidth={1.8}
        fill={nextMarked ? 'currentColor' : 'none'}
        aria-hidden="true"
      />,
      nextMarked ? 'Marked' : 'Mark removed',
    );
  }, [marked, toggleMark, showFeedback]);

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      await stageRef.current?.requestFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Clamp pan on viewport resize
  useEffect(() => {
    if (!photo || zoom <= 1.01) return;
    const { bw, bh } = computeRotationFit(
      photo.width || 1200,
      photo.height || 1600,
      viewport.w,
      viewport.h,
      rotation,
    );
    setPan((prev) =>
      clampPanOffset(prev, zoom, bw, bh, viewport.w, viewport.h),
    );
  }, [viewport, photo, zoom, rotation]);

  // Idle chrome auto-hide
  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (
          settingsAnchor ||
          helpOpen ||
          infoOpen ||
          node.querySelector(
            '.fs-chrome:hover, .fs-sheet:hover, .fs-menu:hover',
          )
        ) {
          arm();
        } else {
          setIdle(true);
        }
      }, 2800);
    };
    const wake = () => {
      setIdle(false);
      arm();
    };
    arm();
    node.addEventListener('pointermove', wake, { passive: true });
    node.addEventListener('pointerdown', wake, { passive: true });
    node.addEventListener('wheel', wake, { passive: true });
    node.addEventListener('touchstart', wake, { passive: true });
    node.addEventListener('focusin', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer);
      node.removeEventListener('pointermove', wake);
      node.removeEventListener('pointerdown', wake);
      node.removeEventListener('wheel', wake);
      node.removeEventListener('touchstart', wake);
      node.removeEventListener('focusin', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [settingsAnchor, helpOpen, infoOpen]);

  // Keep screen awake during active photo slideshow playback; release on pause/stop.
  useWakeLock(slideshow && playing);

  // Slideshow RAF timer
  useEffect(() => {
    if (!slideshow || !playing || !photo) return;
    let raf = 0;
    let lastTs = 0;
    let progress = slideProgress;
    const tick = (ts: number) => {
      const dt = lastTs ? ts - lastTs : 0;
      lastTs = ts;
      progress += dt / (intervalSec * 1000);
      if (progress >= 1) {
        if (nextIndex === current && !loop) {
          setPlaying(false);
          setSlideProgress(1);
          pushNotice(
            'End of album',
            <Timer size={16} strokeWidth={1.8} aria-hidden="true" />,
            'end-of-album',
          );
          return;
        }
        progress = 0;
        setSlideProgress(0);
        go(nextIndex, 1);
        return;
      }
      setSlideProgress(progress);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    slideshow,
    playing,
    photo,
    intervalSec,
    nextIndex,
    current,
    loop,
    go,
    slideProgress,
    pushNotice,
  ]);

  // Smart cancellable preloading: [+1, +2, -1]
  useEffect(() => {
    if (current < 0 || !count) return;
    const ac = new AbortController();
    const targets = preloadIndices(count, current)
      .map((i) => photos[i])
      .filter(Boolean);
    for (const target of targets) {
      const url = photoSrcFor(target);
      void fetch(url, { signal: ac.signal, credentials: 'same-origin' })
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => {});
    }
    return () => ac.abort();
  }, [photos, count, current, photoSrcFor]);

  // Auto-scroll filmstrip to active thumb
  useEffect(() => {
    if (!filmOpen) return;
    stripRef.current?.querySelector('.fs-thumb.current')?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: reduced ? 'instant' : 'smooth',
    });
  }, [filmOpen, current, reduced]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!photo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (helpOpen) {
          setHelpOpen(false);
          return;
        }
        if (settingsAnchor) {
          setSettingsAnchor(null);
          return;
        }
        if (infoOpen) {
          setInfoOpen(false);
          return;
        }
        if (filmOpen) {
          setFilmOpen(false);
          return;
        }
        if (zoom > 1.01) {
          fit();
          return;
        }
        if (slideshow) {
          exitSlideshow();
          return;
        }
        onClose();
        return;
      }

      const activeTag = (document.activeElement?.tagName || '').toUpperCase();
      if (e.key === ' ' && (activeTag === 'BUTTON' || activeTag === 'A'))
        return;

      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if ((k === 'l' || k === 'm') && e.repeat) return;

      if (slideshow && ['+', '=', '-', '0', 'r', 'g'].includes(k)) return;

      const actions: Record<string, () => void> = {
        ArrowRight: () => step(1),
        ArrowLeft: () => step(-1),
        Home: () => go(0, -1),
        End: () => go(count - 1, 1),
        ' ': togglePlay,
        '+': () => zoomTo(zoom + 0.5),
        '=': () => zoomTo(zoom + 0.5),
        '-': () => zoomTo(zoom - 0.5),
        '0': fit,
        r: rotateView,
        v: () => {
          if (!photo.liveVideoUrl) return;
          setLivePlaying((prev) => {
            const next = !prev;
            showFeedback(
              <Disc size={18} strokeWidth={1.8} aria-hidden="true" />,
              next ? 'Live Photo' : 'Still frame',
            );
            return next;
          });
        },
        l: handleToggleLike,
        m: handleToggleMark,
        i: () => setInfoOpen((o) => !o),
        g: () => setFilmOpen((o) => !o),
        f: () => void toggleFullscreen(),
        '?': () => setHelpOpen((o) => !o),
      };
      const fn = actions[k];
      if (!fn) return;
      if (
        (e.target as HTMLElement | null)?.closest?.('.fs-rail') &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        return;
      }
      e.preventDefault();
      fn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    photo,
    helpOpen,
    settingsAnchor,
    infoOpen,
    filmOpen,
    zoom,
    slideshow,
    count,
    step,
    go,
    togglePlay,
    zoomTo,
    fit,
    rotateView,
    handleToggleLike,
    handleToggleMark,
    showFeedback,
    toggleFullscreen,
    exitSlideshow,
    onClose,
  ]);

  // Rail pointer scrubbing
  const railDragRef = useRef(false);
  const railFrac = (clientX: number) => {
    const r = railRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return clampStageValue((clientX - r.left) / r.width, 0, 1);
  };
  const updateRailHover = (clientX: number) => {
    const r = railRef.current?.getBoundingClientRect();
    if (!r) return;
    const f = railFrac(clientX);
    const k = clampStageValue(Math.floor(f * count), 0, Math.max(0, count - 1));
    const p = photos[k];
    const fw = p && (p.width || 1) > (p.height || 1) ? 150 : 90;
    const half = (fw + 10) / 2;
    setHoverFrac(f);
    setHoverIdx(k);
    setHoverLeft(
      clampStageValue(
        f * r.width,
        half - r.left + 8,
        viewport.w - r.left - half - 8,
      ),
    );
  };

  // Canvas drag pan + touch swipe/dismiss
  const dragRef = useRef<{
    x: number;
    y: number;
    px: number;
    py: number;
    type: string;
    moved: boolean;
  } | null>(null);

  if (!photo) return null;

  const rotFit = computeRotationFit(
    photo.width || 1200,
    photo.height || 1600,
    viewport.w,
    viewport.h,
    rotation,
  );
  const zoomPercent = Math.round(zoom * 100);
  const railFraction = slideshow
    ? (current + slideProgress) / count
    : (current + 1) / count;
  const nextPhoto = nextIndex >= 0 ? photos[nextIndex] : undefined;
  const hoverPhoto = hoverIdx !== null ? photos[hoverIdx] : undefined;
  const hoverWidth =
    hoverPhoto && (hoverPhoto.width || 1) > (hoverPhoto.height || 1) ? 150 : 90;
  const hoverHeight = hoverPhoto
    ? (hoverWidth * (hoverPhoto.height || 1600)) / (hoverPhoto.width || 1200)
    : 120;

  const minimapRect =
    zoom > 1.01
      ? computeMinimapRect({
          pan,
          zoom,
          boxWidth: rotFit.bw,
          boxHeight: rotFit.bh,
          viewportWidth: viewport.w,
          viewportHeight: viewport.h,
        })
      : null;
  const oddRotation = Math.abs(Math.round(rotation / 90)) % 2 === 1;
  const minimapBoxW = 132;
  const minimapBoxH = (minimapBoxW * rotFit.bh) / Math.max(1, rotFit.bw);

  const stageClass = [
    'folio-stage',
    'viewer',
    ambientOn ? 'ambient-on' : '',
    idle ? 'idle' : '',
    slideshow ? 'slideshow' : '',
    slideshow && !playing ? 'paused' : '',
    slideshow ? `t-${transition}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={stageRef}
      className={stageClass}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Image viewer"
    >
      <div className="fs-ambient" aria-hidden="true">
        <i
          className={ambientFlip === 0 && ambientLayers[0] ? 'on' : undefined}
          style={
            ambientLayers[0]
              ? { backgroundImage: `url("${ambientLayers[0]}")` }
              : undefined
          }
        />
        <i
          className={ambientFlip === 1 && ambientLayers[1] ? 'on' : undefined}
          style={
            ambientLayers[1]
              ? { backgroundImage: `url("${ambientLayers[1]}")` }
              : undefined
          }
        />
      </div>

      <div
        ref={canvasRef}
        className={`fs-canvas${zoom > 1.01 ? ' zoomed' : ''}${panning ? ' panning' : ''}`}
        onWheel={(e) => {
          if (slideshow) return;
          e.preventDefault();
          const k = e.ctrlKey ? 0.012 : 0.0024;
          zoomTo(zoom * Math.exp(-e.deltaY * k), e.clientX, e.clientY, true);
        }}
        onDoubleClick={(e) => {
          if (slideshow) return;
          if (zoom > 1.01) fit();
          else zoomTo(2.2, e.clientX, e.clientY);
        }}
        onPointerDown={(e) => {
          dragRef.current = {
            x: e.clientX,
            y: e.clientY,
            px: pan.x,
            py: pan.y,
            type: e.pointerType,
            moved: false,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          if (zoom > 1.01) setPanning(true);
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (Math.hypot(dx, dy) > 6) d.moved = true;
          if (zoom > 1.01) {
            setInstantTransform(true);
            setPan(
              clampPanOffset(
                { x: d.px + dx, y: d.py + dy },
                zoom,
                rotFit.bw,
                rotFit.bh,
                viewport.w,
                viewport.h,
              ),
            );
          } else if (
            d.type === 'touch' &&
            dy > 0 &&
            Math.abs(dy) > Math.abs(dx) &&
            plateRef.current &&
            stageRef.current
          ) {
            stageRef.current.classList.add('dismissing');
            plateRef.current.classList.add('dismissing');
            plateRef.current.style.transform = `translate(${dx * 0.4}px, ${dy}px) scale(${1 - Math.min(dy, 400) / 1600})`;
            stageRef.current.style.background = `rgb(6 7 10 / ${1 - Math.min(dy, 300) / 420})`;
          }
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          dragRef.current = null;
          setPanning(false);
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (zoom <= 1.01 && d.type === 'touch') {
            if (stageRef.current?.classList.contains('dismissing')) {
              stageRef.current.classList.remove('dismissing');
              plateRef.current?.classList.remove('dismissing');
              stageRef.current.style.background = '';
              if (dy > 140) {
                onClose();
                return;
              }
              if (plateRef.current) {
                plateRef.current.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
              }
            } else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
              step(dx < 0 ? 1 : -1);
            } else if (!d.moved) {
              setIdle((prev) => !prev);
            }
          }
        }}
      >
        <div
          ref={plateRef}
          className={`fs-plate${instantTransform ? ' instant' : ''}`}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {shots.map((shot) => {
            const fullSrc = shot.leaving
              ? photoSrcFor(shot.photo)
              : shot.photo.id === photo.id
                ? currentSrc
                : photoSrcFor(shot.photo);
            const preSrc = photoThumbSrcFor(shot.photo, THUMB_MEDIUM);
            const showLiveVideo =
              !shot.leaving &&
              shot.photo.id === photo.id &&
              livePlaying &&
              Boolean(shot.photo.liveVideoUrl);
            const ready = Boolean(loadedSrcs[fullSrc]);
            const shotClasses = [
              'fs-shot',
              shot.kind === 'init' ? '' : 'enter',
              shot.kind === 'scrub' ? 'scrub' : '',
              shot.leaving ? 'leave' : '',
              ready ? 'ready' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const activeRot = shot.leaving ? 0 : rotation;
            const activeScale = shot.leaving ? 1 : rotFit.scale;

            return (
              <div
                key={shot.uid}
                className={shotClasses}
                style={{ '--dir': shot.dir } as React.CSSProperties}
              >
                <div
                  className="kb"
                  style={
                    {
                      '--kx': shot.kx,
                      '--ky': shot.ky,
                      '--kb': `${intervalSec + 1.6}s`,
                    } as React.CSSProperties
                  }
                >
                  <div
                    className="rot"
                    style={{
                      transform: `rotate(${activeRot}deg) scale(${activeScale})`,
                    }}
                  >
                    <img
                      className="pre"
                      src={preSrc}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                    />
                    <img
                      className={shot.leaving ? 'photo' : 'photo light-photo'}
                      src={fullSrc}
                      alt={shot.photo.filename}
                      draggable={false}
                      onLoad={() =>
                        setLoadedSrcs((prev) =>
                          prev[fullSrc] ? prev : { ...prev, [fullSrc]: true },
                        )
                      }
                    />
                    {showLiveVideo && shot.photo.liveVideoUrl && (
                      <video
                        className="photo light-photo fs-live-video"
                        src={shot.photo.liveVideoUrl}
                        autoPlay
                        loop
                        playsInline
                        onError={() => setLivePlaying(false)}
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="fs-vignette" aria-hidden="true" />

      {count > 1 && (
        <>
          <div className="fs-edge prev vw-only">
            <button
              type="button"
              className="fs-btn fs-glass"
              aria-label="Previous image"
              data-tip="Previous"
              data-kbd="←"
              disabled={!loop && !slideshow && current === 0}
              onClick={() => step(-1)}
            >
              <ChevronLeft size={22} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          <div className="fs-edge next vw-only">
            <button
              type="button"
              className="fs-btn fs-glass"
              aria-label="Next image"
              data-tip="Next"
              data-kbd="→"
              disabled={!loop && !slideshow && current === count - 1}
              onClick={() => step(1)}
            >
              <ChevronRight size={22} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        </>
      )}

      <div
        className={`fs-caption fs-chrome${slideshow ? ' show' : ''}`}
        aria-live="polite"
      >
        <h2 key={photo.id} className="fs-caption-title fs-swap">
          {photo.title}
        </h2>
        <p>
          {photo.subtitle && (
            <>
              <span>{photo.subtitle}</span>
              <i className="dot" aria-hidden="true" />
            </>
          )}
          <span className="fs-num">
            {current + 1} of {count}
          </span>
        </p>
      </div>

      <header className="fs-topbar fs-chrome hides">
        <div className="fs-top-left">
          <button
            type="button"
            className="fs-btn fs-glass fs-back"
            aria-label="Close"
            data-tip="Close"
            data-kbd="Esc"
            onClick={() => {
              hideTooltip();
              onClose();
            }}
          >
            <ChevronLeft size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <div className="fs-title-cap fs-glass">
            <div className="t1">
              <strong key={photo.title} className="fs-swap" title={photo.title}>
                {photo.title}
              </strong>
              {hasLivePhoto && <span className="fs-chip gold">LIVE</span>}
              {hasCompanionRaw && (
                <span className="fs-chip">{photo.rawFormat || 'RAW'}</span>
              )}
              {liked && <span className="fs-chip red">Liked</span>}
              {marked && <span className="fs-chip gold">Marked</span>}
            </div>
            <div className="t2">
              {photo.subtitle && (
                <>
                  <span>{photo.subtitle}</span>
                  <i className="dot" aria-hidden="true" />
                </>
              )}
              <span className="fs-num">
                {current + 1} / {count}
              </span>
            </div>
          </div>
        </div>

        <div className="fs-top-right">
          <div
            className="fs-group fs-glass"
            role="toolbar"
            aria-label="Image actions"
          >
            <button
              type="button"
              className={`fs-btn like${liked ? ' on' : ''}${likeBurstKey ? ' pop' : ''}`}
              aria-label={liked ? 'Unlike image' : 'Like image'}
              aria-pressed={liked}
              data-tip={liked ? 'Unlike' : 'Like'}
              data-kbd="L"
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
              aria-label={marked ? 'Unmark image' : 'Mark image'}
              aria-pressed={marked}
              data-tip={marked ? 'Remove mark' : 'Mark'}
              data-kbd="M"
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
            {onOpenAlbum && (
              <button
                type="button"
                className="fs-btn"
                aria-label={openAlbumLabel}
                data-tip={openAlbumLabel}
                onClick={() => {
                  onClose();
                  onOpenAlbum(photo.albumId);
                }}
              >
                <FolderOpen size={18} strokeWidth={1.7} aria-hidden="true" />
              </button>
            )}
            <span className="fs-sep" aria-hidden="true" />
            <button
              type="button"
              className={`fs-btn${infoOpen ? ' on' : ''}`}
              aria-label="Image info"
              aria-pressed={infoOpen}
              data-tip="Info"
              data-kbd="I"
              onClick={() => setInfoOpen((o) => !o)}
            >
              <Info size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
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
        {feedback && (
          <div
            key={feedback.key}
            className="fs-feedback fs-glass"
            role="status"
          >
            {feedback.icon}
            <span className="fs-num">{feedback.text}</span>
          </div>
        )}
      </div>

      <StageNotices
        notices={notices}
        onDismiss={(key) =>
          setNotices((prev) => prev.filter((n) => n.key !== key))
        }
      />

      {minimapRect && !slideshow && (
        <div className="fs-minimap fs-glass strong fs-chrome hides">
          <div
            ref={minimapRef}
            className="mm"
            style={{ height: `${minimapBoxH}px` }}
            onPointerDown={(e) => {
              const mmEl = minimapRef.current;
              if (!mmEl) return;
              const move = (ev: PointerEvent | React.PointerEvent) => {
                const r = mmEl.getBoundingClientRect();
                const fx = (ev.clientX - r.left) / r.width - 0.5;
                const fy = (ev.clientY - r.top) / r.height - 0.5;
                setInstantTransform(true);
                setPan(
                  clampPanOffset(
                    { x: -fx * rotFit.bw * zoom, y: -fy * rotFit.bh * zoom },
                    zoom,
                    rotFit.bw,
                    rotFit.bh,
                    viewport.w,
                    viewport.h,
                  ),
                );
              };
              move(e);
              const onUp = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', onUp);
              };
              window.addEventListener('pointermove', move);
              window.addEventListener('pointerup', onUp);
            }}
          >
            <img
              src={photoThumbSrcFor(photo, THUMB_SMALL)}
              alt=""
              className={oddRotation ? 'q' : undefined}
              style={
                {
                  '--r': `${rotation}deg`,
                  ...(oddRotation
                    ? {
                        '--qw': `${minimapBoxH}px`,
                        '--qh': `${minimapBoxW}px`,
                      }
                    : {}),
                } as React.CSSProperties
              }
            />
            <span
              className="view"
              style={{
                left: `${minimapRect.leftPct}%`,
                top: `${minimapRect.topPct}%`,
                width: `${minimapRect.widthPct}%`,
                height: `${minimapRect.heightPct}%`,
              }}
            />
          </div>
          <div className="mm-cap">
            <span>Navigator</span>
            <span className="fs-num">{zoomPercent}%</span>
          </div>
        </div>
      )}

      {infoOpen && (
        <aside className="fs-sheet fs-glass strong" aria-label="Image info">
          <div className="fs-sheet-head">
            <div>
              <h2>{photo.filename}</h2>
              <p className="sub">
                Image {current + 1} of {count}
              </p>
            </div>
            <button
              type="button"
              className="fs-btn"
              aria-label="Close info"
              onClick={() => setInfoOpen(false)}
            >
              <X size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          <dl>
            <dt>Dimensions</dt>
            <dd>
              {photo.width && photo.height
                ? `${photo.width} × ${photo.height}${
                    formatMegapixels(photo.width, photo.height)
                      ? ` · ${formatMegapixels(photo.width, photo.height)}`
                      : ''
                  }`
                : 'Unknown'}
            </dd>
            {formatStageBytes(photo.sizeBytes) && (
              <>
                <dt>File size</dt>
                <dd>{formatStageBytes(photo.sizeBytes)}</dd>
              </>
            )}
            {formatModifiedDate(photo.mtimeMs) && (
              <>
                <dt>Modified</dt>
                <dd>{formatModifiedDate(photo.mtimeMs)}</dd>
              </>
            )}
            <dt>Orientation</dt>
            <dd>
              {(photo.width || 0) > (photo.height || 0)
                ? 'Landscape'
                : 'Portrait'}
              {rotation % 360
                ? ` · view rotated ${((rotation % 360) + 360) % 360}°`
                : ''}
            </dd>
          </dl>
          <dl>
            <dt>Title</dt>
            <dd>{photo.title}</dd>
            {photo.subtitle && (
              <>
                <dt>Details</dt>
                <dd>{photo.subtitle}</dd>
              </>
            )}
            <dt>Curation</dt>
            <dd>
              {liked || marked ? (
                <>
                  {liked && <span className="fs-chip red">Liked</span>}{' '}
                  {marked && <span className="fs-chip gold">Marked</span>}
                </>
              ) : (
                <span style={{ color: 'var(--fs-plume-3)' }}>None</span>
              )}
            </dd>
          </dl>
          <dl>
            <dt>Source</dt>
            <dd>
              {photo.isRawOnly
                ? `Pure RAW (${photo.rawFormat || 'RAW'} preview)`
                : hdEligible
                  ? usingHdPreview
                    ? 'HD preview (fast)'
                    : 'Full original'
                  : 'Original'}
            </dd>
            {hasCompanionRaw && !photo.isRawOnly && (
              <>
                <dt>RAW negative</dt>
                <dd>
                  {photo.rawFormat || 'RAW'}
                  {formatStageBytes(photo.rawSizeBytes)
                    ? ` · ${formatStageBytes(photo.rawSizeBytes)}`
                    : ''}
                </dd>
              </>
            )}
            <dt>Zoom</dt>
            <dd>{zoom > 1.01 ? `${zoomPercent}%` : 'Fit to screen'}</dd>
          </dl>
          <div className="actions">
            {onOpenAlbum && (
              <button
                type="button"
                className="fs-pill-btn"
                onClick={() => {
                  onClose();
                  onOpenAlbum(photo.albumId);
                }}
              >
                <FolderOpen size={14} strokeWidth={1.8} aria-hidden="true" />
                {openAlbumLabel}
              </button>
            )}
            {photo.rawDownloadUrl && !photo.isRawOnly && (
              <a className="fs-pill-btn" href={photo.rawDownloadUrl} download>
                <Download size={14} strokeWidth={1.8} aria-hidden="true" />
                Download {photo.rawFormat || 'RAW'}
              </a>
            )}
            <a
              className="fs-pill-btn"
              href={downloadSrc}
              download={photo.filename}
            >
              <Download size={14} strokeWidth={1.8} aria-hidden="true" />
              {photo.isRawOnly
                ? `Download ${photo.rawFormat || 'RAW'}`
                : 'Download original'}
            </a>
          </div>
        </aside>
      )}

      <div ref={dockWrapRef} className="fs-dock-wrap fs-chrome hides">
        {filmOpen && !slideshow && (
          <section className="fs-tray fs-glass" aria-label="Filmstrip">
            <div className="fs-tray-head">
              <span>
                <strong>{photo.title}</strong>
                {photo.subtitle && <span>{photo.subtitle}</span>}
              </span>
              <span className="fs-num">
                {current + 1} / {count}
              </span>
            </div>
            <div ref={stripRef} className="fs-strip">
              {photos.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`Image ${i + 1}`}
                  aria-current={i === current}
                  className={`fs-thumb${(item.width || 0) > (item.height || 0) ? ' wide' : ''}${i === current ? ' current' : ''}`}
                  onClick={() => go(i)}
                >
                  <img
                    loading="lazy"
                    src={photoThumbSrcFor(item, THUMB_SMALL)}
                    alt=""
                  />
                  <span className="flag">
                    {item.liked && <i className="like" />}
                    {item.marked && <i className="mark" />}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="fs-dock fs-vdock fs-glass">
          <div className="d-rail fs-rail-row">
            <span className="fs-time-pill fs-num">{current + 1}</span>
            <div
              ref={railRef}
              className={`fs-rail${scrubbingRail ? ' dragging' : ''}`}
              role="slider"
              tabIndex={0}
              aria-label="Album position"
              aria-valuemin={1}
              aria-valuemax={count}
              aria-valuenow={current + 1}
              aria-valuetext={`Image ${current + 1} of ${count}`}
              onPointerMove={(e) => {
                updateRailHover(e.clientX);
                if (railDragRef.current) {
                  const f = railFrac(e.clientX);
                  const k = clampStageValue(
                    Math.floor(f * count),
                    0,
                    Math.max(0, count - 1),
                  );
                  if (k !== current) go(k, k > current ? 1 : -1, 'scrub');
                }
              }}
              onPointerLeave={() => {
                if (!railDragRef.current) setHoverIdx(null);
              }}
              onPointerDown={(e) => {
                railDragRef.current = true;
                setScrubbingRail(true);
                e.currentTarget.setPointerCapture(e.pointerId);
                const f = railFrac(e.clientX);
                const k = clampStageValue(
                  Math.floor(f * count),
                  0,
                  Math.max(0, count - 1),
                );
                updateRailHover(e.clientX);
                if (k !== current) go(k, k > current ? 1 : -1, 'scrub');
              }}
              onPointerUp={() => {
                railDragRef.current = false;
                setScrubbingRail(false);
              }}
              onPointerCancel={() => {
                railDragRef.current = false;
                setScrubbingRail(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault();
                  e.stopPropagation();
                  const dir = e.key === 'ArrowLeft' ? -1 : 1;
                  step(e.shiftKey ? dir * 5 : dir);
                }
              }}
            >
              <div className="track" />
              <div
                className="hover-fill"
                style={{ width: `${hoverFrac * 100}%` }}
              />
              <div
                className="fill"
                style={{ width: `${railFraction * 100}%` }}
              />
              {count <= 80 && count > 1 && (
                <div className="ticks" aria-hidden="true">
                  {photos.slice(1).map((item, idx) => (
                    <i
                      key={item.id}
                      style={{ left: `${((idx + 1) / count) * 100}%` }}
                    />
                  ))}
                </div>
              )}
              <div className="marks" aria-hidden="true">
                {photos.map((item, idx) => {
                  const x = `${((idx + 0.5) / count) * 100}%`;
                  return (
                    <span key={item.id}>
                      {item.liked && <i className="like" style={{ left: x }} />}
                      {item.marked && (
                        <i className="mark" style={{ left: x }} />
                      )}
                    </span>
                  );
                })}
              </div>
              <div
                className="knob"
                style={{ left: `${railFraction * 100}%` }}
              />
              {hoverPhoto && hoverIdx !== null && (
                <div
                  className="fs-preview fs-glass strong ready"
                  style={{ left: `${hoverLeft}px` }}
                >
                  <span
                    className="frame"
                    style={{
                      width: `${hoverWidth}px`,
                      height: `${hoverHeight}px`,
                      backgroundImage: `url("${photoThumbSrcFor(hoverPhoto, THUMB_SMALL)}")`,
                    }}
                  />
                  <div className="cap">
                    <b className="fs-num">
                      {hoverIdx + 1} / {count}
                    </b>
                    {(hoverPhoto.liked || hoverPhoto.marked) && (
                      <span>{hoverPhoto.liked ? 'Liked' : 'Marked'}</span>
                    )}
                  </div>
                </div>
              )}
            </div>
            <span className="fs-time-pill fs-num dim">{count}</span>
            {nextPhoto && (
              <span
                className="fs-next-peek ss-only"
                data-tip="Up next"
                style={{
                  backgroundImage: `url("${photoThumbSrcFor(nextPhoto, THUMB_SMALL)}")`,
                }}
              />
            )}
          </div>

          <div className="d-left fs-cluster">
            <button
              type="button"
              className="fs-btn vw-only"
              aria-label="Previous image"
              data-tip="Previous"
              data-kbd="←"
              disabled={count < 2 || (!loop && current === 0)}
              onClick={() => step(-1)}
            >
              <SkipBack size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fs-btn primary"
              aria-label={
                slideshow && playing
                  ? 'Pause slideshow'
                  : slideshow
                    ? 'Resume slideshow'
                    : 'Play slideshow'
              }
              data-tip={
                slideshow && playing
                  ? 'Pause slideshow'
                  : slideshow
                    ? 'Resume slideshow'
                    : 'Play slideshow'
              }
              data-kbd="Space"
              onClick={togglePlay}
            >
              {slideshow && playing ? (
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
              className="fs-btn vw-only"
              aria-label="Next image"
              data-tip="Next"
              data-kbd="→"
              disabled={count < 2 || (!loop && current === count - 1)}
              onClick={() => step(1)}
            >
              <SkipForward size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>

          <div className="d-mid fs-cluster vw-only">
            <button
              type="button"
              className="fs-btn desk"
              aria-label="Zoom out"
              data-tip="Zoom out"
              data-kbd="−"
              disabled={zoom <= 1.01}
              onClick={() => zoomTo(zoom - 0.5)}
            >
              <ZoomOut size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fs-btn text desk fs-zoom-pill fs-num"
              aria-label="Reset zoom"
              data-tip="Fit to screen"
              data-kbd="0"
              disabled={zoom <= 1.01}
              onClick={fit}
            >
              {zoom > 1.01 ? `${zoomPercent}%` : 'Fit'}
            </button>
            <button
              type="button"
              className="fs-btn desk"
              aria-label="Zoom in"
              data-tip="Zoom in"
              data-kbd="+"
              disabled={zoom >= 4}
              onClick={() => zoomTo(zoom + 0.5)}
            >
              <ZoomIn size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fs-btn desk"
              aria-label="Rotate"
              data-tip="Rotate view"
              data-kbd="R"
              onClick={rotateView}
            >
              <RotateCw size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>

          <div className="d-right fs-cluster">
            <button
              type="button"
              className={`fs-btn like ss-only${liked ? ' on' : ''}`}
              aria-label={liked ? 'Unlike' : 'Like'}
              aria-pressed={liked}
              data-tip={liked ? 'Unlike' : 'Like'}
              data-kbd="L"
              onClick={handleToggleLike}
            >
              <Heart
                size={18}
                strokeWidth={1.7}
                fill={liked ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="fs-btn text ss-only fs-num"
              aria-label={`Slide interval ${intervalSec} seconds`}
              data-tip="Slide interval"
              onClick={() => {
                const idx = SLIDESHOW_INTERVALS.indexOf(
                  intervalSec as (typeof SLIDESHOW_INTERVALS)[number],
                );
                const next =
                  SLIDESHOW_INTERVALS[(idx + 1) % SLIDESHOW_INTERVALS.length];
                setIntervalSec(next);
                showFeedback(
                  <Timer size={18} strokeWidth={1.8} aria-hidden="true" />,
                  `Every ${next}s`,
                );
              }}
            >
              {intervalSec}s
            </button>
            <button
              type="button"
              className={`fs-btn ss-only${shuffle ? ' on' : ''}`}
              aria-label="Shuffle"
              aria-pressed={shuffle}
              data-tip="Shuffle"
              onClick={() => {
                const next = !shuffle;
                setShuffle(next);
                setShuffleOrder(
                  next ? buildShuffleOrder(count, current) : null,
                );
                showFeedback(
                  <Shuffle size={18} strokeWidth={1.8} aria-hidden="true" />,
                  next ? 'Shuffle on' : 'Shuffle off',
                );
              }}
            >
              <Shuffle size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>

            {hasLivePhoto && (
              <button
                type="button"
                className={`fs-btn text vw-only${livePlaying ? ' on' : ''}`}
                aria-label={
                  livePlaying
                    ? 'Stop Live Photo motion'
                    : 'Play Live Photo motion'
                }
                aria-pressed={livePlaying}
                data-tip={livePlaying ? 'Stop Live Photo' : 'Play Live Photo'}
                data-kbd="V"
                onClick={() => {
                  setLivePlaying((prev) => {
                    const next = !prev;
                    showFeedback(
                      <Disc size={18} strokeWidth={1.8} aria-hidden="true" />,
                      next ? 'Live Photo' : 'Still frame',
                    );
                    return next;
                  });
                }}
              >
                <Disc size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>LIVE</span>
              </button>
            )}
            {photo.rawDownloadUrl && !photo.isRawOnly && (
              <a
                className="fs-btn text vw-only"
                href={photo.rawDownloadUrl}
                download
                aria-label={`Download ${photo.rawFormat || 'RAW'} original`}
                data-tip={`Download ${photo.rawFormat || 'RAW'}${formatStageBytes(photo.rawSizeBytes) ? ` · ${formatStageBytes(photo.rawSizeBytes)}` : ''}`}
              >
                {photo.rawFormat || 'RAW'}
              </a>
            )}
            {hdEligible && (
              <button
                type="button"
                className={`fs-btn text vw-only${!usingHdPreview ? ' on' : ''}`}
                aria-label={
                  usingHdPreview
                    ? 'Load original full resolution'
                    : 'Switch to HD preview'
                }
                aria-pressed={!usingHdPreview}
                data-tip={
                  usingHdPreview
                    ? 'HD preview · click for full original'
                    : 'Viewing full original · click for fast HD preview'
                }
                onClick={() => {
                  const nextPrefer = usingHdPreview;
                  setPreferOriginal(nextPrefer);
                  if (!nextPrefer) setAlwaysOriginal(false);
                  showFeedback(
                    <ImageIcon
                      size={18}
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />,
                    nextPrefer ? 'Full original' : 'HD preview',
                  );
                }}
              >
                {usingHdPreview ? 'HD' : 'RAW'}
              </button>
            )}
            <button
              type="button"
              className={`fs-btn vw-only${filmOpen ? ' on' : ''}`}
              aria-label={filmOpen ? 'Hide filmstrip' : 'Show filmstrip'}
              aria-pressed={filmOpen}
              data-tip="Filmstrip"
              data-kbd="G"
              onClick={() => setFilmOpen((o) => !o)}
            >
              <GalleryHorizontalEnd
                size={18}
                strokeWidth={1.7}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className={`fs-btn${settingsAnchor ? ' on' : ''}`}
              aria-haspopup="menu"
              aria-expanded={Boolean(settingsAnchor)}
              aria-label="Viewer settings"
              data-tip="Settings"
              onClick={(e) => {
                const btn = e.currentTarget;
                setSettingsAnchor((cur) => (cur === btn ? null : btn));
              }}
            >
              <SlidersHorizontal
                size={18}
                strokeWidth={1.7}
                aria-hidden="true"
              />
            </button>
            <a
              className="fs-btn vw-only"
              href={downloadSrc}
              download={photo.filename}
              aria-label="Download original"
              data-tip="Download original"
            >
              <Download size={18} strokeWidth={1.7} aria-hidden="true" />
            </a>
            <button
              type="button"
              className="fs-btn desk"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              data-tip={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              data-kbd="F"
              onClick={() => void toggleFullscreen()}
            >
              {isFullscreen ? (
                <Minimize2 size={18} strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Maximize2 size={18} strokeWidth={1.7} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className="fs-btn ss-only"
              aria-label="Exit slideshow"
              data-tip="Exit slideshow"
              data-kbd="Esc"
              onClick={exitSlideshow}
            >
              <X size={18} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div
        className="fs-hair"
        style={{ '--p': railFraction } as React.CSSProperties}
        aria-hidden="true"
      />

      <StagePopoverMenu
        anchorEl={settingsAnchor}
        label="Viewer settings"
        onClose={() => setSettingsAnchor(null)}
      >
        <div className="fs-menu-label">
          <span>Slide interval</span>
        </div>
        <StageSegmented
          label="Slide interval"
          options={SLIDESHOW_INTERVALS.map((v) => [v, `${v}s`] as const)}
          value={intervalSec}
          onChange={setIntervalSec}
        />
        <div className="fs-menu-label">
          <span>Transition</span>
        </div>
        <StageSegmented
          label="Transition"
          options={[
            ['drift', 'Drift'],
            ['fade', 'Fade'],
            ['slide', 'Slide'],
          ]}
          value={transition}
          onChange={setTransition}
        />
        <StageSwitchRow
          label="Shuffle"
          checked={shuffle}
          onChange={(next) => {
            setShuffle(next);
            setShuffleOrder(next ? buildShuffleOrder(count, current) : null);
          }}
        />
        <StageSwitchRow label="Loop album" checked={loop} onChange={setLoop} />
        <div className="fs-menu-sep" />
        <div className="fs-menu-label">
          <span>Display</span>
        </div>
        <StageSwitchRow
          label="Ambient light"
          checked={ambientOn}
          onChange={setAmbientOn}
        />
        {hdEligible && (
          <StageSwitchRow
            label="Always load original"
            checked={alwaysOriginal}
            onChange={setAlwaysOriginal}
          />
        )}
        <div className="fs-menu-sep" />
        <StageMenuItem
          icon={<Keyboard size={16} strokeWidth={1.7} aria-hidden="true" />}
          label="Keyboard shortcuts"
          meta="?"
          onSelect={() => {
            setSettingsAnchor(null);
            setHelpOpen(true);
          }}
        />
      </StagePopoverMenu>

      <StageHelpOverlay
        open={helpOpen}
        items={LIGHTBOX_SHORTCUTS}
        onClose={() => setHelpOpen(false)}
      />

      {tooltipNode}
    </div>
  );
}
