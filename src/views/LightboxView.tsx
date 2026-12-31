import { useEffect, useRef, useState } from 'react';
import { Button, Progress } from '@nocoo/basalt';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  X,
} from '@nocoo/basalt/icons';
import { full, thumb } from '../api/client';
import type { Album } from '../api/types';
import { adjacent, lightboxState, lightboxViewModel } from '../viewmodels';
import { Choice, Hint } from '../components/ui';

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
  const [vm] = useState(() => lightboxViewModel(lightboxState(interval)));
  const [state, setState] = useState(() => vm.open(index, playing));
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );
  const touch = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const current = state.index ?? 0;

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

  const fullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await box.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div
      className="lightbox"
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label="Image viewer"
    >
      <div className="light-top">
        <strong>
          Folio<span>.</span>
        </strong>
        <div className="light-top-actions">
          <Hint label="Fullscreen">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Fullscreen"
              onClick={() => void fullscreen()}
            >
              <Maximize2 size={18} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </Hint>
          <Hint label="Download original">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Download original"
              asChild
            >
              <a href={`${full(album.id, current)}?download=1`} download>
                <Download size={18} strokeWidth={1.5} aria-hidden="true" />
              </a>
            </Button>
          </Hint>
          <Hint label="Close">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              onClick={onClose}
            >
              <X size={18} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </Hint>
        </div>
      </div>

      <div
        className="light-stage"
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
        <img
          draggable={false}
          src={full(album.id, current)}
          style={{
            transform: `translate(${state.pan.x}px,${state.pan.y}px) scale(${state.zoom})`,
          }}
          alt={album.images[current]}
        />
        <Button
          className="nav prev"
          variant="ghost"
          size="icon"
          aria-label="Previous image"
          onClick={() => setState(vm.move(-1, album.images.length))}
        >
          <ChevronLeft size={26} strokeWidth={1.5} aria-hidden="true" />
        </Button>
        <Button
          className="nav next"
          variant="ghost"
          size="icon"
          aria-label="Next image"
          onClick={() => setState(vm.move(1, album.images.length))}
        >
          <ChevronRight size={26} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>

      <div className="light-controls">
        <div className="light-control-group">
          <Hint label={state.playing ? 'Pause' : 'Play'}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={state.playing ? 'Pause' : 'Play'}
              onClick={() => setState(vm.toggle())}
            >
              {state.playing ? (
                <Pause size={17} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Play size={17} strokeWidth={1.5} aria-hidden="true" />
              )}
            </Button>
          </Hint>
          <Choice
            label="Slideshow interval"
            value={String(state.interval)}
            change={(value) => setState(vm.interval(Number(value)))}
            options={[2, 3, 5].map((n) => ({
              value: String(n),
              label: `${n}s`,
            }))}
          />
          <Button variant="ghost" size="sm" onClick={() => setState(vm.fit())}>
            Fit
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom out"
            onClick={() => setState(vm.zoom(-0.25))}
          >
            <Minus size={17} strokeWidth={1.5} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom in"
            onClick={() => setState(vm.zoom(0.25))}
          >
            <Plus size={17} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </div>
        <span className="light-counter">
          {current + 1} / {album.images.length}
        </span>
        <Button variant="ghost" size="sm" onClick={() => setState(vm.film())}>
          {state.film ? 'Hide filmstrip' : 'Show filmstrip'}
        </Button>
      </div>

      <Progress value={state.progress} aria-label="Slideshow progress" />

      {state.film && (
        <div className="filmstrip">
          {album.images.map((name, i) => (
            <button
              key={name}
              type="button"
              className={i === current ? 'film-thumb selected' : 'film-thumb'}
              onClick={() => setState(vm.open(i, state.playing))}
            >
              <img
                loading="lazy"
                src={thumb(album.id, i, 120)}
                alt={`Image ${i + 1}`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
