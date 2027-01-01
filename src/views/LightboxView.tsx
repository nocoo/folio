import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@nocoo/basalt';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  GalleryHorizontalEnd,
  Heart,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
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
  type LightboxState,
  lightboxState,
  lightboxViewModel,
  preloadIndices,
  shouldUseHdPreview,
} from '../viewmodels';
import { useCurationItem } from '../components/curation-context';
import { Hint } from '../components/ui';

const INTERVALS = [2, 3, 5] as const;

export function LightboxView({
  photos,
  index,
  interval,
  playing = false,
  onClose,
  onOpenAlbum,
}: {
  photos: LightboxPhoto[];
  index: number;
  interval: number;
  playing?: boolean;
  onClose: () => void;
  onOpenAlbum?: (albumId: string) => void;
}) {
  const initialIdx = Math.min(
    Math.max(0, index),
    Math.max(0, photos.length - 1),
  );
  const [vm] = useState(() =>
    lightboxViewModel({ ...lightboxState(interval), film: false }),
  );
  const [state, setState] = useState(() => vm.open(initialIdx, playing));
  const [selectedId, setSelectedId] = useState<string | null>(
    () => photos[initialIdx]?.id ?? null,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [preferOriginal, setPreferOriginal] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState('');
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );
  const touch = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [idle, setIdle] = useState(false);

  const count = photos.length;
  const foundIdx = selectedId
    ? photos.findIndex((p) => p.id === selectedId)
    : -1;
  const fallbackIdx = Math.min(
    Math.max(0, state.index ?? 0),
    Math.max(0, count - 1),
  );
  const current = count === 0 ? -1 : foundIdx !== -1 ? foundIdx : fallbackIdx;
  const photo = current >= 0 ? photos[current] : undefined;

  const applyNav = useCallback(
    (next: LightboxState) => {
      setState(next);
      if (next.index !== null && photos[next.index]) {
        setSelectedId(photos[next.index].id);
      }
    },
    [photos],
  );

  // Reconcile numeric index or close when the incoming photos array changes.
  useEffect(() => {
    if (count === 0) {
      onClose();
      return;
    }
    if (foundIdx === -1 && photo) {
      setSelectedId(photo.id);
      setState(vm.open(current, state.playing));
      return;
    }
    if (foundIdx !== -1 && state.index !== foundIdx) {
      setState(vm.syncIndex(foundIdx));
    }
  }, [
    count,
    foundIdx,
    current,
    photo,
    state.index,
    state.playing,
    vm,
    onClose,
  ]);

  const hdEligible = shouldUseHdPreview(photo);
  const usingHdPreview = hdEligible && !preferOriginal && state.zoom <= 1;
  const currentSrc = photo
    ? usingHdPreview
      ? thumbById(photo.id, THUMB_HD, photo.mtimeMs)
      : fullById(photo.id, photo.mtimeMs)
    : '';
  const downloadSrc = photo ? `${fullById(photo.id)}?download=1` : '';
  const isImageReady = loadedSrc === currentSrc;

  const { liked, marked, toggleLike, toggleMark } = useCurationItem(
    'image',
    photo?.id || '',
    photo?.liked ?? false,
    photo?.marked ?? false,
  );

  // Move focus into dialog on open (parent clears inert and restores opener focus on close).
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!photo) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const container = box.current;
        if (!container) return;
        const focusables = [
          ...container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        ].filter((el) => el.offsetParent !== null);
        if (!focusables.length) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || active === container || !container.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
          return;
        }
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.key === 'l' || e.key === 'L') && !e.repeat) {
        e.preventDefault();
        toggleLike();
        return;
      }
      if ((e.key === 'm' || e.key === 'M') && !e.repeat) {
        e.preventDefault();
        toggleMark();
        return;
      }
      if (e.key === ' ') {
        const activeTag = (document.activeElement?.tagName || '').toUpperCase();
        if (activeTag === 'BUTTON' || activeTag === 'A') return;
        e.preventDefault();
        if (vm.state.index !== current) vm.syncIndex(current);
        applyNav(vm.key(e.key, count));
        return;
      }
      if (['ArrowRight', 'ArrowLeft', '+', '=', '-'].includes(e.key)) {
        e.preventDefault();
        if (vm.state.index !== current) vm.syncIndex(current);
        applyNav(vm.key(e.key, count));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [photo, vm, count, current, onClose, toggleLike, toggleMark, applyNav]);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (node.querySelector('.light-hud:hover, .filmstrip-dock:hover'))
          arm();
        else setIdle(true);
      }, 2800);
    };
    const wake = () => {
      setIdle(false);
      arm();
    };
    arm();
    node.addEventListener('pointermove', wake, { passive: true });
    node.addEventListener('pointerdown', wake, { passive: true });
    node.addEventListener('focusin', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer);
      node.removeEventListener('pointermove', wake);
      node.removeEventListener('pointerdown', wake);
      node.removeEventListener('focusin', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    if (!state.playing || !photo) return;
    const id = setInterval(() => {
      if (vm.state.index !== current) vm.syncIndex(current);
      applyNav(vm.tick(count));
    }, 100);
    return () => clearInterval(id);
  }, [state.playing, state.interval, count, current, photo, vm, applyNav]);

  // Smart cancellable preloading: prefetch [+1, +2, -1] and abort immediately on rapid navigation.
  useEffect(() => {
    if (current < 0 || !count) return;
    const ac = new AbortController();
    const targets = preloadIndices(count, current)
      .map((i) => photos[i])
      .filter(Boolean);
    for (const target of targets) {
      const url =
        shouldUseHdPreview(target) && !preferOriginal
          ? thumbById(target.id, THUMB_HD, target.mtimeMs)
          : fullById(target.id, target.mtimeMs);
      void fetch(url, {
        signal: ac.signal,
        credentials: 'same-origin',
      })
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => {});
    }
    return () => ac.abort();
  }, [photos, count, current, preferOriginal]);

  useEffect(() => {
    if (!state.film) return;
    box.current?.querySelector('.film-thumb.selected')?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }, [state.film, current]);

  if (!photo) return null;

  const toggleFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await box.current?.requestFullscreen?.().catch(() => {});
  };

  const cycleInterval = () => {
    const next =
      INTERVALS[(INTERVALS.indexOf(state.interval as 2 | 3 | 5) + 1) % 3];
    setState(vm.interval(next));
  };

  const zoomPercent = Math.round(state.zoom * 100);

  return (
    <div
      className={idle ? 'lightbox idle' : 'lightbox'}
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Image viewer"
    >
      <div
        className={`light-stage ${state.film ? 'with-filmstrip' : ''}`}
        onWheel={(e) => setState(vm.zoom(e.deltaY < 0 ? 0.12 : -0.12))}
        onDoubleClick={() => setState(state.zoom === 1 ? vm.zoom(1) : vm.fit())}
        onTouchStart={(e) => {
          touch.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touch.current !== null && state.zoom === 1) {
            if (vm.state.index !== current) vm.syncIndex(current);
            applyNav(
              vm.swipe(touch.current, e.changedTouches[0].clientX, count),
            );
          }
          touch.current = null;
        }}
        onPointerDown={(e) => {
          if (state.zoom > 1) {
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              px: state.pan.x,
              py: state.pan.y,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => {
          if (drag.current)
            setState(
              vm.pan(
                drag.current.px + e.clientX - drag.current.x,
                drag.current.py + e.clientY - drag.current.y,
              ),
            );
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
      >
        <div
          className="light-canvas"
          style={{
            transform: `translate(${state.pan.x}px,${state.pan.y}px) scale(${state.zoom})`,
          }}
        >
          {!isImageReady && (
            <img
              key={`preview:${photo.id}`}
              aria-hidden="true"
              alt=""
              draggable={false}
              src={thumbById(photo.id, THUMB_MEDIUM, photo.mtimeMs)}
              className="light-preview"
            />
          )}
          <img
            key={currentSrc}
            draggable={false}
            src={currentSrc}
            className={`light-photo ${isImageReady ? 'ready' : ''}`}
            onLoad={() => setLoadedSrc(currentSrc)}
            alt={photo.filename}
          />
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              className="light-nav prev"
              aria-label="Previous image"
              onClick={() => {
                if (vm.state.index !== current) vm.syncIndex(current);
                applyNav(vm.move(-1, count));
              }}
            >
              <ChevronLeft size={22} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="light-nav next"
              aria-label="Next image"
              onClick={() => {
                if (vm.state.index !== current) vm.syncIndex(current);
                applyNav(vm.move(1, count));
              }}
            >
              <ChevronRight size={22} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      <div className="light-hud">
        <div className="light-meta">
          <span className="light-title">{photo.title}</span>
          {photo.subtitle && (
            <span className="light-subtitle">{photo.subtitle}</span>
          )}
          <span className="light-counter">
            {current + 1} / {count}
          </span>
        </div>

        <div className="light-toolbar">
          <Hint label={liked ? 'Unlike (L)' : 'Like (L)'}>
            <Button
              variant="ghost"
              size="icon-sm"
              className={
                liked
                  ? 'light-btn curation-like active'
                  : 'light-btn curation-like'
              }
              aria-label={liked ? 'Unlike image' : 'Like image'}
              aria-pressed={liked}
              onClick={toggleLike}
            >
              <Heart
                size={15}
                strokeWidth={1.6}
                fill={liked ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </Button>
          </Hint>
          <Hint label={marked ? 'Remove mark (M)' : 'Mark (M)'}>
            <Button
              variant="ghost"
              size="icon-sm"
              className={
                marked
                  ? 'light-btn curation-mark active'
                  : 'light-btn curation-mark'
              }
              aria-label={marked ? 'Unmark image' : 'Mark image'}
              aria-pressed={marked}
              onClick={toggleMark}
            >
              <Bookmark
                size={15}
                strokeWidth={1.6}
                fill={marked ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </Button>
          </Hint>
          {onOpenAlbum && (
            <Hint label="Open album">
              <Button
                variant="ghost"
                size="icon-sm"
                className="light-btn"
                aria-label="Open owning album"
                onClick={() => {
                  onClose();
                  onOpenAlbum(photo.albumId);
                }}
              >
                <ExternalLink size={15} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </Hint>
          )}

          <span className="light-sep" aria-hidden="true" />

          <Hint label={state.playing ? 'Pause slideshow' : 'Play slideshow'}>
            <Button
              variant="ghost"
              size="icon-sm"
              className={state.playing ? 'light-btn active' : 'light-btn'}
              aria-label={state.playing ? 'Pause' : 'Play'}
              onClick={() => setState(vm.toggle())}
            >
              {state.playing ? (
                <Pause size={15} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Play size={15} strokeWidth={1.5} aria-hidden="true" />
              )}
            </Button>
          </Hint>
          <Hint label={`Slide interval (${state.interval}s)`}>
            <Button
              variant="ghost"
              size="sm"
              className="light-btn light-pill-text desktop-only"
              aria-label={`Slide interval ${state.interval} seconds`}
              onClick={cycleInterval}
            >
              {state.interval}s
            </Button>
          </Hint>

          <span className="light-sep desktop-only" aria-hidden="true" />

          <Hint label="Zoom out">
            <Button
              variant="ghost"
              size="icon-sm"
              className="light-btn desktop-only"
              aria-label="Zoom out"
              disabled={state.zoom <= 1}
              onClick={() => setState(vm.zoom(-0.25))}
            >
              <ZoomOut size={15} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </Hint>
          <Hint label="Reset zoom">
            <Button
              variant="ghost"
              size="sm"
              className="light-btn light-pill-text desktop-only"
              aria-label={`Zoom ${zoomPercent} percent`}
              disabled={state.zoom === 1}
              onClick={() => setState(vm.fit())}
            >
              {state.zoom > 1 ? (
                `${zoomPercent}%`
              ) : (
                <RotateCcw size={13} strokeWidth={1.5} aria-hidden="true" />
              )}
            </Button>
          </Hint>
          <Hint label="Zoom in">
            <Button
              variant="ghost"
              size="icon-sm"
              className="light-btn desktop-only"
              aria-label="Zoom in"
              disabled={state.zoom >= 4}
              onClick={() => setState(vm.zoom(0.25))}
            >
              <ZoomIn size={15} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </Hint>

          <span className="light-sep desktop-only" aria-hidden="true" />

          <Hint label={state.film ? 'Hide filmstrip' : 'Show filmstrip'}>
            <Button
              variant="ghost"
              size="icon-sm"
              className={state.film ? 'light-btn active' : 'light-btn'}
              aria-label={state.film ? 'Hide filmstrip' : 'Show filmstrip'}
              aria-pressed={state.film}
              onClick={() => setState(vm.film())}
            >
              <GalleryHorizontalEnd
                size={15}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </Button>
          </Hint>
          <Hint label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="light-btn desktop-only"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              onClick={() => void toggleFullscreen()}
            >
              {isFullscreen ? (
                <Minimize2 size={15} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Maximize2 size={15} strokeWidth={1.5} aria-hidden="true" />
              )}
            </Button>
          </Hint>
          {hdEligible && (
            <Hint
              label={
                usingHdPreview
                  ? 'HD preview · click for full original'
                  : 'Viewing full original · click for fast HD preview'
              }
            >
              <Button
                variant="ghost"
                size="sm"
                className={
                  usingHdPreview
                    ? 'light-btn light-pill-text'
                    : 'light-btn light-pill-text active'
                }
                aria-label={
                  usingHdPreview
                    ? 'Load original full resolution'
                    : 'Switch to HD preview'
                }
                aria-pressed={!usingHdPreview}
                onClick={() => setPreferOriginal((prev) => !prev)}
              >
                {usingHdPreview ? 'HD' : 'RAW'}
              </Button>
            </Hint>
          )}
          <Hint label="Download original">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="light-btn"
            >
              <a href={downloadSrc} download aria-label="Download original">
                <Download size={15} strokeWidth={1.5} aria-hidden="true" />
              </a>
            </Button>
          </Hint>

          <span className="light-sep" aria-hidden="true" />

          <Hint label="Close viewer">
            <Button
              variant="ghost"
              size="icon-sm"
              className="light-btn"
              aria-label="Close"
              onClick={onClose}
            >
              <X size={16} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </Hint>
        </div>

        {state.playing && (
          <div className="light-progress" aria-hidden="true">
            <div style={{ width: `${state.progress}%` }} />
          </div>
        )}
      </div>

      {state.film && (
        <div className="filmstrip-dock">
          <div className="filmstrip">
            {photos.map((item, i) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Image ${i + 1}`}
                aria-current={i === current}
                className={i === current ? 'film-thumb selected' : 'film-thumb'}
                onClick={() => applyNav(vm.open(i, state.playing))}
              >
                <img
                  loading="lazy"
                  src={thumbById(item.id, THUMB_SMALL, item.mtimeMs)}
                  alt=""
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
