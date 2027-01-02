import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { LayerCard } from '@nocoo/basalt';
import { THUMB_MEDIUM } from '../api/client';
import type { Book } from '../api/types';
import {
  buildPosterTheme,
  extractPosterMonogram,
  formatBookFormatLabel,
  formatBookVolumeSummary,
  formatBytes,
  formatReaderProgressPct,
} from '../viewmodels';
import {
  CurationActions,
  findIslandScrollRoot,
  hasLoadedCover,
  rememberLoadedCover,
} from './ui';

function resolveBookCoverSrc(
  coverUrl: string | null | undefined,
  size: 'card' | 'detail',
): string | null {
  if (!coverUrl) return null;
  if (size !== 'card') return coverUrl;
  if (!coverUrl.includes('/cover') || /[?&]w=/.test(coverUrl)) {
    return coverUrl;
  }
  const sep = coverUrl.includes('?') ? '&' : '?';
  return `${coverUrl}${sep}w=${THUMB_MEDIUM}`;
}

export function BookCover({
  book,
  size = 'card',
  eager = size === 'detail',
}: {
  book: Pick<
    Book,
    | 'id'
    | 'title'
    | 'category'
    | 'author'
    | 'primaryFormat'
    | 'volumeCount'
    | 'isMultiVolume'
    | 'coverUrl'
    | 'progress'
  >;
  size?: 'card' | 'detail';
  eager?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const imgSrc = resolveBookCoverSrc(book.coverUrl, size);
  const cacheKey = imgSrc ? `book:${imgSrc}` : '';
  const alreadyLoaded = Boolean(cacheKey && hasLoadedCover(cacheKey));

  const [visible, setVisible] = useState(
    () => eager || alreadyLoaded || typeof IntersectionObserver === 'undefined',
  );
  const [failedKey, setFailedKey] = useState('');
  const [loadedKey, setLoadedKey] = useState(() =>
    alreadyLoaded ? cacheKey : '',
  );

  const isFailed = Boolean(cacheKey && failedKey === cacheKey);
  const coverUrl = !isFailed ? imgSrc : null;
  const isLoaded = Boolean(cacheKey && loadedKey === cacheKey);

  useEffect(() => {
    if (eager || alreadyLoaded) {
      setVisible(true);
      return;
    }
    if (visible || !coverUrl) return;
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const scrollRoot = findIslandScrollRoot(node);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { root: scrollRoot, rootMargin: '160px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [eager, alreadyLoaded, visible, coverUrl]);

  useEffect(() => {
    const img = imgRef.current;
    if (
      visible &&
      coverUrl &&
      img &&
      img.complete &&
      img.naturalWidth > 0 &&
      !isLoaded
    ) {
      rememberLoadedCover(cacheKey);
      setLoadedKey(cacheKey);
    }
  }, [visible, coverUrl, cacheKey, isLoaded]);

  let style: CSSProperties | undefined;
  let monogram = '';
  if (!coverUrl) {
    const theme = buildPosterTheme(`book:${book.id || book.title}`);
    monogram = extractPosterMonogram(book.title);
    style = {
      '--poster-base': theme.base,
      '--poster-deep': theme.deep,
      '--poster-glow-a': theme.glowA,
      '--poster-glow-b': theme.glowB,
      '--poster-accent': theme.accent,
      '--poster-ink': theme.ink,
      '--poster-ax': `${theme.glowAX}%`,
      '--poster-ay': `${theme.glowAY}%`,
      '--poster-bx': `${theme.glowBX}%`,
      '--poster-by': `${theme.glowBY}%`,
      '--poster-beam-angle': `${theme.beamAngle}deg`,
    } as CSSProperties;
  }

  return (
    <div
      ref={hostRef}
      className={`book-cover book-cover-${size}${coverUrl ? ' has-cover-img' : ''}`}
      style={style}
      data-has-cover={coverUrl ? 'true' : undefined}
    >
      {coverUrl ? (
        <>
          {!isLoaded && (
            <div className="cover-placeholder" aria-hidden="true" />
          )}
          {visible && (
            <img
              ref={imgRef}
              src={coverUrl}
              alt={book.title}
              loading={eager || alreadyLoaded ? 'eager' : 'lazy'}
              decoding="async"
              className={`book-cover-img${isLoaded ? ' loaded' : ''}`}
              onLoad={() => {
                rememberLoadedCover(cacheKey);
                setLoadedKey(cacheKey);
              }}
              onError={() => setFailedKey(cacheKey)}
            />
          )}
        </>
      ) : (
        <div className="book-spine-card">
          <span className="book-spine-watermark" aria-hidden="true">
            {monogram}
          </span>
          <div className="book-spine-body">
            <span className="book-spine-category">
              <i className="crown-dot" aria-hidden="true" />
              <span>{book.category}</span>
            </span>
            <strong className="book-spine-title">{book.title}</strong>
            {book.author && (
              <span className="book-spine-author">{book.author}</span>
            )}
          </div>
        </div>
      )}
      <span
        className={`book-format-pill book-format-${book.primaryFormat}`}
        aria-hidden="true"
      >
        {formatBookFormatLabel(book.primaryFormat)}
      </span>
      {book.isMultiVolume && (
        <span className="book-vols-pill" aria-hidden="true">
          {book.volumeCount} vols
        </span>
      )}
      {book.progress && book.progress.fraction > 0 && (
        <span
          className="book-cover-progress"
          aria-hidden="true"
          title={`Read ${formatReaderProgressPct(book.progress.fraction)}`}
        >
          <span
            style={{
              width: `${Math.max(4, Math.min(100, Math.round(book.progress.fraction * 100)))}%`,
            }}
          />
        </span>
      )}
    </div>
  );
}

export function BookCard({
  book,
  eager = false,
  onClick,
}: {
  book: Book;
  eager?: boolean;
  onClick: () => void;
}) {
  return (
    <LayerCard padding="none" className="gallery-card book-card">
      <LayerCard.Body className="gallery-card-body">
        <button
          type="button"
          className="card-media book-card-media"
          onClick={onClick}
          aria-label={`Open book ${book.title}`}
        >
          <BookCover book={book} size="card" eager={eager} />
        </button>
        <div className="model-info">
          <button
            type="button"
            className="card-title"
            onClick={onClick}
            title={book.title}
          >
            <h2>{book.title}</h2>
          </button>
          <p className="card-subtitle" title={book.author || book.category}>
            {book.category}
            {book.author ? ` · ${book.author}` : ''}
          </p>
          {(book.note ?? book.markNote) && (
            <p
              className="card-bookmark-note"
              title={book.note ?? book.markNote ?? undefined}
            >
              <span>{book.note ?? book.markNote}</span>
            </p>
          )}
        </div>
      </LayerCard.Body>
      <LayerCard.Footer className="gallery-card-footer">
        <span className="card-meta">
          {formatBookVolumeSummary(book)} · {formatBytes(book.sizeBytes)}
        </span>
        <CurationActions
          kind="book"
          id={book.id}
          title={book.title}
          liked={book.liked}
          marked={book.marked}
          note={book.note ?? book.markNote ?? null}
          stopPropagation
        />
      </LayerCard.Footer>
    </LayerCard>
  );
}
