import { useEffect, useRef, useState } from 'react';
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
import { full, thumb } from '../api/client';
import type { LightboxPhoto } from '../api/types';
import {
  adjacentIndices,
  lightboxState,
  lightboxViewModel,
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
  const [vm] = useState(() =>
    lightboxViewModel({ ...lightboxState(interval), film: false }),
  );
  const [state, setState] = useState(() => vm.open(index, playing));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState('');
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );
  const touch = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [idle, setIdle] = useState(false);

  const count = photos.length;
  const current = Math.min(
    Math.max(0, state.index ?? 0),
    Math.max(0, count - 1),
  );
  const photo = photos[current];
  const currentSrc = photo ? full(photo.albumId, photo.idx) : '';
  const isImageReady = loadedSrc === currentSrc;

  const { liked, marked, toggleLike, toggleMark } = useCurationItem(
    'image',
    photo?.id || '',
    photo?.liked ?? false,
    photo?.marked ?? false,
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        toggleLike();
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMark();
        return;
      }
      if (['ArrowRight', 'ArrowLeft', ' ', '+', '=', '-'].includes(e.key)) {
        e.preventDefault();
        setState(vm.key(e.key, count));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [vm, count, onClose, toggleLike, toggleMark]);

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
    if (!state.playing) return;
    const id = setInterval(() => setState(vm.tick(count)), 100);
    return () => clearInterval(id);
  }, [state.playing, state.interval, count, vm]);

  useEffect(() => {
    for (const i of adjacentIndices(count, current)) {
      const target = photos[i];
      if (!target) continue;
      const image = new Image();
      image.src = full(target.albumId, target.idx);
    }
  }, [photos, count, current]);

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
          if (touch.current !== null && state.zoom === 1)
            setState(
              vm.swipe(touch.current, e.changedTouches[0].clientX, count),
            );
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
              src={thumb(photo.albumId, photo.idx, 640)}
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
              onClick={() => setState(vm.move(-1, count))}
            >
              <ChevronLeft size={22} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="light-nav next"
              aria-label="Next image"
              onClick={() => setState(vm.move(1, count))}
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
          <Hint label="Download original">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="light-btn"
            >
              <a
                href={`${currentSrc}?download=1`}
                download
                aria-label="Download original"
              >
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
                onClick={() => setState(vm.open(i, state.playing))}
              >
                <img
                  loading="lazy"
                  src={thumb(item.albumId, item.idx, 160)}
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
