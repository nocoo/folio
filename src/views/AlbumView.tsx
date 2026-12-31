import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@nocoo/basalt';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { Image as ImageIcon, Play } from '@nocoo/basalt/icons';
import { thumb } from '../api/client';
import type { Album } from '../api/types';
import { computeMasonryAspect } from '../viewmodels';
import { MasonryGrid } from '../components/MasonryGrid';
import { Choice, issue } from '../components/ui';

function MasonryPhotoTile({
  albumId,
  index,
  name,
  eager,
  aspect,
  onAspect,
  onOpen,
}: {
  albumId: string;
  index: number;
  name: string;
  eager: boolean;
  aspect: number;
  onAspect: (ratio: number) => void;
  onOpen: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [visible, setVisible] = useState(
    () => eager || typeof IntersectionObserver === 'undefined',
  );
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const src = thumb(albumId, index, 640);

  useEffect(() => {
    if (visible) return;
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const scrollRoot = node.closest('[data-basalt-island]');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { root: scrollRoot, rootMargin: '480px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  const handleLoad = useCallback(
    (img: HTMLImageElement) => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        onAspect(computeMasonryAspect(img.naturalWidth, img.naturalHeight));
      }
      setLoaded(true);
    },
    [onAspect],
  );

  useEffect(() => {
    const img = imgRef.current;
    if (visible && img && img.complete && img.naturalWidth > 0 && !loaded) {
      handleLoad(img);
    }
  }, [visible, loaded, handleLoad]);

  return (
    <div
      ref={hostRef}
      className="masonry-tile"
      style={{ aspectRatio: String(aspect) }}
    >
      <button
        type="button"
        className="photo-tile-btn"
        onClick={onOpen}
        aria-label={`Open image ${index + 1}`}
      >
        {!loaded && !failed && (
          <div className="cover-shimmer" aria-hidden="true">
            <ImageIcon
              size={22}
              strokeWidth={1.5}
              className="cover-shimmer-icon"
            />
          </div>
        )}
        {failed ? (
          <div className="cover-media placeholder">
            <ImageIcon size={24} strokeWidth={1.5} aria-hidden="true" />
            <span>FOLIO</span>
          </div>
        ) : (
          visible && (
            <img
              ref={imgRef}
              className={`gallery-image natural-photo ${loaded ? 'loaded' : ''}`}
              src={src}
              loading={eager ? 'eager' : 'lazy'}
              decoding="async"
              onLoad={(e) => handleLoad(e.currentTarget)}
              onError={() => setFailed(true)}
              alt={name}
            />
          )
        )}
        <span className="photo-index">
          {String(index + 1).padStart(2, '0')}
        </span>
      </button>
    </div>
  );
}

export function AlbumView({
  album,
  grid,
  setGrid,
  open,
}: {
  album: Album;
  grid: number;
  setGrid: (v: number) => void;
  open: (i: number, playing?: boolean) => void;
}) {
  const [aspects, setAspects] = useState<Record<string, number>>({});

  const recordAspect = useCallback((key: string, ratio: number) => {
    setAspects((prev) =>
      prev[key] !== undefined && Math.abs(prev[key] - ratio) < 0.01
        ? prev
        : { ...prev, [key]: ratio },
    );
  }, []);

  const getKey = useCallback(
    (name: string, index: number) => `${album.id}:${index}:${name}`,
    [album.id],
  );

  const estimateHeight = useCallback(
    (name: string, index: number, colWidth: number) => {
      const key = `${album.id}:${index}:${name}`;
      const ratio = aspects[key] ?? 3 / 4;
      return Math.round(colWidth / ratio);
    },
    [album.id, aspects],
  );

  return (
    <div className="page-stack view-enter">
      <PageHeader
        title={
          album.number === null ? 'Editorial Session' : issue(album.number)
        }
        description={`${album.title} · ${album.group} · ${album.count} frames`}
        actions={
          <div className="album-actions">
            <Choice
              label="Grid"
              className="grid-select"
              value={String(grid)}
              change={(value) => setGrid(Number(value))}
              options={[2, 3, 4, 5, 6].map((n) => ({
                value: String(n),
                label: `${n} cols`,
              }))}
            />
            <Button
              size="sm"
              className="nowrap-btn"
              icon={<Play size={15} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => open(0, true)}
            >
              Slideshow
            </Button>
          </div>
        }
      />

      <MasonryGrid
        className="photo-grid"
        items={album.images}
        columns={grid}
        gapPx={12}
        minCardWidth={160}
        getKey={getKey}
        estimateHeight={estimateHeight}
        renderItem={(name, i) => {
          const key = getKey(name, i);
          return (
            <MasonryPhotoTile
              albumId={album.id}
              index={i}
              name={name}
              eager={i < 8}
              aspect={aspects[key] ?? 3 / 4}
              onAspect={(ratio) => recordAspect(key, ratio)}
              onOpen={() => open(i)}
            />
          );
        }}
      />
    </div>
  );
}
