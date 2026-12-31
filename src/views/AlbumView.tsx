import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@nocoo/basalt';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { Image as ImageIcon, Play } from '@nocoo/basalt/icons';
import { thumb } from '../api/client';
import type { AlbumDetail, AlbumImage } from '../api/types';
import { albumCaption, computeMasonryAspect, plural } from '../viewmodels';
import { MasonryGrid } from '../components/MasonryGrid';
import { useCurationItem } from '../components/curation-context';
import { Choice, CurationActions, issue } from '../components/ui';

function MasonryPhotoTile({
  image,
  eager,
  onOpen,
}: {
  image: AlbumImage;
  eager: boolean;
  onOpen: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [visible, setVisible] = useState(
    () => eager || typeof IntersectionObserver === 'undefined',
  );
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const { liked, marked } = useCurationItem(
    'image',
    image.id,
    image.liked,
    image.marked,
  );
  const src = thumb(image.albumId, image.idx, 640);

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
      { root: scrollRoot, rootMargin: '120px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    const img = imgRef.current;
    if (visible && img && img.complete && img.naturalWidth > 0 && !loaded) {
      setLoaded(true);
    }
  }, [visible, loaded]);

  return (
    <div ref={hostRef} className="masonry-tile">
      <button
        type="button"
        className="photo-tile-btn"
        onClick={onOpen}
        aria-label={`Open image ${image.idx + 1}`}
      >
        {!loaded && !failed && (
          <div className="cover-placeholder" aria-hidden="true" />
        )}
        {failed ? (
          <div className="cover-media placeholder">
            <ImageIcon size={22} strokeWidth={1.5} aria-hidden="true" />
          </div>
        ) : (
          visible && (
            <img
              ref={imgRef}
              className={`gallery-image natural-photo ${loaded ? 'loaded' : ''}`}
              src={src}
              loading={eager ? 'eager' : 'lazy'}
              decoding="async"
              alt={image.filename}
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
            />
          )
        )}
      </button>
      <div
        className={
          liked || marked
            ? 'photo-curation-overlay pinned'
            : 'photo-curation-overlay'
        }
      >
        <CurationActions
          kind="image"
          id={image.id}
          title={image.filename}
          liked={image.liked}
          marked={image.marked}
          stopPropagation
        />
      </div>
    </div>
  );
}

export function AlbumView({
  album,
  columns,
  setColumns,
  openLight,
  startSlide,
}: {
  album: AlbumDetail;
  columns: number;
  setColumns: (v: number) => void;
  openLight: (index: number) => void;
  startSlide: () => void;
}) {
  const title = album.number === null ? album.title : issue(album.number);
  const caption = albumCaption(album.title, album.modelName || '');

  const getHeight = useCallback(
    (img: AlbumImage, idx: number, colWidth: number) => {
      const dims = album.dimensions?.[idx];
      const aspect = computeMasonryAspect(
        img.width ?? dims?.[0],
        img.height ?? dims?.[1],
      );
      return Math.max(80, Math.round(colWidth / aspect));
    },
    [album.dimensions],
  );

  const renderTile = useCallback(
    (image: AlbumImage, idx: number) => (
      <MasonryPhotoTile
        image={image}
        eager={idx < 12}
        onOpen={() => openLight(idx)}
      />
    ),
    [openLight],
  );

  return (
    <div className="page-stack view-enter">
      <PageHeader
        title={title}
        description={
          <span className="stats-strip">
            {[
              album.modelName,
              album.seriesName,
              album.group,
              caption,
              album.date,
              plural(album.images.length, 'frame'),
            ]
              .filter(Boolean)
              .map((part, i) => (
                <span key={`${part}-${i}`}>
                  {i > 0 && <i aria-hidden="true">·</i>}
                  {part}
                </span>
              ))}
          </span>
        }
        actions={
          <div className="toolbar-controls">
            <CurationActions
              kind="album"
              id={album.id}
              title={title}
              liked={album.liked}
              marked={album.marked}
              variant="outline"
            />
            <Choice
              label="Columns"
              size="sm"
              className="density-select"
              value={String(columns)}
              change={(value) => setColumns(Number(value))}
              options={[2, 3, 4, 5, 6].map((n) => ({
                value: String(n),
                label: `${n} cols`,
              }))}
            />
            <Button
              variant="secondary"
              size="sm"
              icon={<Play size={14} strokeWidth={1.5} aria-hidden="true" />}
              disabled={!album.images.length}
              onClick={startSlide}
            >
              Slideshow
            </Button>
          </div>
        }
      />

      <MasonryGrid
        items={album.images}
        columns={columns}
        gapPx={12}
        getKey={(img) => img.id}
        getHeight={getHeight}
        renderItem={renderTile}
      />
    </div>
  );
}
