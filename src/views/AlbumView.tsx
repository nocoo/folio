import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@nocoo/basalt';
import {
  Calendar,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Play,
  Users,
} from '@nocoo/basalt/icons';
import { type Client, THUMB_MEDIUM, thumbById } from '../api/client';
import type { AlbumDetail, AlbumImage } from '../api/types';
import {
  type ImageLoadQueue,
  type PageStateCache,
  albumCaption,
  computeMasonryAspect,
  createImageLoadQueue,
  formatBytes,
  plural,
} from '../viewmodels';
import { MasonryGrid } from '../components/MasonryGrid';
import { useCurationItem } from '../components/curation-context';
import {
  Choice,
  CurationActions,
  FolioPageHeader,
  type StatStripItem,
  findIslandScrollRoot,
  format,
  issue,
} from '../components/ui';

function MasonryPhotoTile({
  image,
  eager,
  previewSrc,
  loadQueue,
  onOpen,
}: {
  image: AlbumImage;
  eager: boolean;
  previewSrc?: string;
  loadQueue: ImageLoadQueue;
  onOpen: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [inView, setInView] = useState(
    () => eager || typeof IntersectionObserver === 'undefined',
  );
  const [granted, setGranted] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const { liked, marked } = useCurationItem(
    'image',
    image.id,
    image.liked,
    image.marked,
  );
  const src = thumbById(image.id, THUMB_MEDIUM, image.mtimeMs);

  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const scrollRoot = findIslandScrollRoot(node);
    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = entries.some((entry) => entry.isIntersecting);
        setInView(intersecting);
      },
      { root: scrollRoot, rootMargin: '200px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Acquire a bounded concurrency slot only while near the viewport; cancel if scrolled past.
  useEffect(() => {
    if (loaded || failed) {
      loadQueue.release(image.id);
      return;
    }
    if (granted) return;
    if (inView) {
      loadQueue.acquire(image.id, image.idx, () => setGranted(true));
    } else {
      loadQueue.cancel(image.id);
    }
  }, [inView, granted, loaded, failed, image.id, image.idx, loadQueue]);

  useEffect(() => {
    return () => {
      loadQueue.cancel(image.id);
      loadQueue.release(image.id);
    };
  }, [image.id, loadQueue]);

  useEffect(() => {
    const img = imgRef.current;
    if (granted && img && img.complete && img.naturalWidth > 0 && !loaded) {
      setLoaded(true);
      loadQueue.release(image.id);
    }
  }, [granted, loaded, image.id, loadQueue]);

  return (
    <div ref={hostRef} className="masonry-tile">
      <button
        type="button"
        className="photo-tile-btn"
        onClick={onOpen}
        aria-label={`Open image ${image.idx + 1}`}
      >
        {!loaded && !failed && !previewSrc && (
          <div className="cover-placeholder" aria-hidden="true" />
        )}
        {!loaded && !failed && previewSrc && (
          <img
            src={previewSrc}
            alt=""
            aria-hidden="true"
            decoding="async"
            className="gallery-image natural-photo exif-preview"
          />
        )}
        {failed ? (
          <div className="cover-media placeholder">
            <ImageIcon size={22} strokeWidth={1.5} aria-hidden="true" />
          </div>
        ) : (
          granted && (
            <img
              ref={imgRef}
              className={`gallery-image natural-photo ${loaded ? 'loaded' : ''}`}
              src={src}
              loading={eager ? 'eager' : 'lazy'}
              decoding="async"
              alt={image.filename}
              onLoad={() => {
                setLoaded(true);
                loadQueue.release(image.id);
              }}
              onError={() => {
                setFailed(true);
                loadQueue.release(image.id);
              }}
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
  client,
  album,
  columns,
  setColumns,
  pageCache,
  onBack,
  backLabel,
  openLight,
  startSlide,
}: {
  client: Client;
  album: AlbumDetail;
  columns: number;
  setColumns: (v: number) => void;
  pageCache?: PageStateCache;
  onBack?: () => void;
  backLabel?: string;
  openLight: (index: number) => void;
  startSlide: () => void;
}) {
  const title = album.number === null ? album.title : issue(album.number);
  const caption = albumCaption(album.title, album.modelName || '');
  const previewKey = `album-previews:${album.id}`;
  const [previews, setPreviews] = useState<Record<string, string>>(
    () => pageCache?.get<Record<string, string>>(previewKey) ?? {},
  );

  const [loadQueue] = useState(() => createImageLoadQueue(6));
  useEffect(() => {
    loadQueue.clear();
    return () => loadQueue.clear();
  }, [album.id, loadQueue]);

  // Fetch instant EXIF previews in 1–2 ms batch chunks so viewport frames paint immediately.
  useEffect(() => {
    const cached = pageCache?.get<Record<string, string>>(previewKey);
    if (cached) {
      setPreviews(cached);
      return;
    }
    let cancelled = false;
    setPreviews({});
    if (!album.images.length) return;
    const chunkSize = 48;
    const merged: Record<string, string> = {};
    const loadChunks = async () => {
      for (let offset = 0; offset < album.images.length; offset += chunkSize) {
        if (cancelled) return;
        try {
          const res = await client.albumPreviews(album.id, {
            offset,
            limit: chunkSize,
          });
          if (cancelled) return;
          if (res?.previews && Object.keys(res.previews).length) {
            Object.assign(merged, res.previews);
            setPreviews((prev) => ({ ...prev, ...res.previews }));
          }
        } catch {
          return;
        }
      }
      if (!cancelled) pageCache?.set(previewKey, merged);
    };
    void loadChunks();
    return () => {
      cancelled = true;
    };
  }, [client, album.id, album.images.length, previewKey, pageCache]);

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
        previewSrc={previews[image.id]}
        loadQueue={loadQueue}
        onOpen={() => openLight(idx)}
      />
    ),
    [openLight, previews, loadQueue],
  );

  const headerStats: StatStripItem[] = [
    ...(album.modelName
      ? [
          {
            key: 'model',
            core: true,
            icon: <Users size={12} strokeWidth={1.6} />,
            label: album.modelName,
            title: 'Model',
            value: album.modelName,
          },
        ]
      : []),
    {
      key: 'frames',
      core: true,
      icon: <ImageIcon size={12} strokeWidth={1.6} />,
      label: plural(album.images.length, 'frame'),
      title: 'Frames',
      value: format(album.images.length),
    },
    ...(album.sizeBytes
      ? [
          {
            key: 'size',
            core: true,
            icon: <HardDrive size={12} strokeWidth={1.6} />,
            label: formatBytes(album.sizeBytes),
            title: 'Storage',
            value: formatBytes(album.sizeBytes),
          },
        ]
      : []),
    ...(album.seriesName
      ? [
          {
            key: 'series',
            core: !album.sizeBytes,
            icon: <Layers size={12} strokeWidth={1.6} />,
            label: album.seriesName,
            title: 'Series',
            value: album.seriesName,
          },
        ]
      : []),
    ...(album.group
      ? [
          {
            key: 'group',
            icon: <FolderOpen size={12} strokeWidth={1.6} />,
            label: album.group,
            title: 'Group',
            value: album.group,
          },
        ]
      : []),
    ...(album.date
      ? [
          {
            key: 'date',
            icon: <Calendar size={12} strokeWidth={1.6} />,
            label: album.date,
            title: 'Date',
            value: album.date,
          },
        ]
      : []),
    ...(caption
      ? [
          {
            key: 'caption',
            label: caption,
            title: 'Caption',
            value: caption,
            wide: true,
          },
        ]
      : []),
  ];

  return (
    <div className="page-stack view-enter">
      <FolioPageHeader
        title={title}
        stats={headerStats}
        onBack={onBack}
        backLabel={backLabel}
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
