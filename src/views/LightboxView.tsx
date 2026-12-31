import { useEffect, useRef, useState } from 'react';
import { Button } from '@nocoo/basalt';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  GalleryHorizontalEnd,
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
import type { Album } from '../api/types';
import { adjacent, lightboxState, lightboxViewModel } from '../viewmodels';
import { Hint, issue } from '../components/ui';

const INTERVALS = [2, 3, 5] as const;

export function LightboxView({
  album,
  index,
  interval,
  playing = false,
  onClose,
}: {
  album: Album;
  index: number;
  interval: number;
  playing?: boolean;
  onClose: () => void;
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
  const current = state.index ?? 0;
  const currentSrc = full(album.id, current);
  const isImageReady = loadedSrc === currentSrc;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
      if (['ArrowRight', 'ArrowLeft', ' ', '+', '=', '-'].includes(e.key)) {
        e.preventDefault();
        setState(vm.key(e.key, album.images.length));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [vm, album, onClose]);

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
    const id = setInterval(() => setState(vm.tick(album.images.length)), 100);
    return () => clearInterval(id);
  }, [state.playing, state.interval, album, vm]);

  useEffect(() => {
    for (const i of adjacent(album, current)) {
      const image = new Image();
      image.src = full(album.id, i);
    }
  }, [album, current]);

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
              vm.swipe(
                touch.current,
                e.changedTouches[0].clientX,
                album.images.length,
              ),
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
              key={`preview:${current}`}
              aria-hidden="true"
              alt=""
              draggable={false}
              src={thumb(album.id, current, 640)}
              className="light-preview"
            />
          )}
          <img
            key={currentSrc}
            draggable={false}
            src={currentSrc}
            className={`light-photo ${isImageReady ? 'ready' : ''}`}
            onLoad={() => setLoadedSrc(currentSrc)}
            alt={album.images[current]}
          />
        </div>

        <button
          type="button"
          className="light-nav prev"
          aria-label="Previous image"
          onClick={() => setState(vm.move(-1, album.images.length))}
        >
          <ChevronLeft size={22} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="light-nav next"
          aria-label="Next image"
          onClick={() => setState(vm.move(1, album.images.length))}
        >
          <ChevronRight size={22} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <div className="light-hud">
        <div className="light-meta">
          <span className="light-title">
            {album.number === null ? 'Editorial' : issue(album.number)}
          </span>
          <span className="light-counter">
            {current + 1} / {album.images.length}
          </span>
        </div>

        <div className="light-toolbar" role="toolbar" aria-label="Viewer tools">
          <Hint label={state.playing ? 'Pause slideshow' : 'Play slideshow'}>
            <Button
              variant="ghost"
              size="icon-sm"
              className={`light-btn ${state.playing ? 'active' : ''}`}
              aria-label={state.playing ? 'Pause' : 'Play'}
              onClick={() => setState(vm.toggle())}
            >
              {state.playing ? (
                <Pause size={16} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Play size={16} strokeWidth={1.75} aria-hidden="true" />
              )}
            </Button>
          </Hint>

          <Hint label="Slideshow interval">
            <Button
              variant="ghost"
              size="sm"
              className="light-btn light-pill-text"
              aria-label={`Slideshow interval ${state.interval} seconds`}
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
              onClick={() => setState(vm.zoom(-0.25))}
            >
              <ZoomOut size={16} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </Hint>

          <Hint label="Reset zoom">
            <Button
              variant="ghost"
              size="sm"
              className="light-btn light-pill-text desktop-only"
              aria-label="Fit to screen"
              onClick={() => setState(vm.fit())}
            >
              {zoomPercent === 100 ? (
                <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                `${zoomPercent}%`
              )}
            </Button>
          </Hint>

          <Hint label="Zoom in">
            <Button
              variant="ghost"
              size="icon-sm"
              className="light-btn desktop-only"
              aria-label="Zoom in"
              onClick={() => setState(vm.zoom(0.25))}
            >
              <ZoomIn size={16} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </Hint>

          <span className="light-sep" aria-hidden="true" />

          <Hint label={state.film ? 'Hide filmstrip' : 'Show filmstrip'}>
            <Button
              variant="ghost"
              size="icon-sm"
              className={`light-btn ${state.film ? 'active' : ''}`}
              aria-label={state.film ? 'Hide filmstrip' : 'Show filmstrip'}
              aria-pressed={state.film}
              onClick={() => setState(vm.film())}
            >
              <GalleryHorizontalEnd
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Button>
          </Hint>

          <Hint label="Download original">
            <Button
              variant="ghost"
              size="icon-sm"
              className="light-btn"
              aria-label="Download original"
              asChild
            >
              <a href={`${currentSrc}?download=1`} download>
                <Download size={16} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </Button>
          </Hint>

          <Hint label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="light-btn desktop-only"
              aria-label="Fullscreen"
              onClick={() => void toggleFullscreen()}
            >
              {isFullscreen ? (
                <Minimize2 size={16} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Maximize2 size={16} strokeWidth={1.75} aria-hidden="true" />
              )}
            </Button>
          </Hint>

          <span className="light-sep" aria-hidden="true" />

          <Hint label="Close (Esc)">
            <Button
              variant="ghost"
              size="icon-sm"
              className="light-btn"
              aria-label="Close"
              onClick={onClose}
            >
              <X size={17} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </Hint>
        </div>
      </div>

      {state.film && (
        <div className="filmstrip-dock">
          <div className="filmstrip">
            {album.images.map((name, i) => (
              <button
                key={name}
                type="button"
                className={i === current ? 'film-thumb selected' : 'film-thumb'}
                aria-label={`Show image ${i + 1}`}
                aria-current={i === current ? 'true' : undefined}
                onClick={() => setState(vm.open(i, state.playing))}
              >
                <img
                  loading="lazy"
                  decoding="async"
                  src={thumb(album.id, i, 120)}
                  alt=""
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {state.playing && (
        <div
          className="light-progress"
          role="progressbar"
          aria-label="Slideshow progress"
          aria-valuenow={Math.round(state.progress)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ width: `${Math.min(100, state.progress)}%` }} />
        </div>
      )}
    </div>
  );
}
