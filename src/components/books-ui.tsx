import { type CSSProperties, useState } from 'react';
import { LayerCard } from '@nocoo/basalt';
import type { Book } from '../api/types';
import {
  buildPosterTheme,
  extractPosterMonogram,
  formatBookFormatLabel,
  formatBookVolumeSummary,
  formatBytes,
  formatReaderProgressPct,
} from '../viewmodels';
import { CurationActions } from './ui';

export function BookCover({
  book,
  size = 'card',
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
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const coverUrl = !imgFailed ? book.coverUrl : null;
  const theme = buildPosterTheme(`book:${book.id || book.title}`);
  const monogram = extractPosterMonogram(book.title);
  const style = {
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

  return (
    <div
      className={`book-cover book-cover-${size}${coverUrl ? ' has-cover-img' : ''}`}
      style={style}
      data-has-cover={coverUrl ? 'true' : undefined}
    >
      {coverUrl ? (
        <img
          src={coverUrl}
          alt={book.title}
          loading="lazy"
          decoding="async"
          className="book-cover-img"
          onError={() => setImgFailed(true)}
        />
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
  onClick,
}: {
  book: Book;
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
          <BookCover book={book} size="card" />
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
