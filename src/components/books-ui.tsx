import { type CSSProperties, useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  LayerCard,
} from '@nocoo/basalt';
import {
  BookOpen,
  Building2,
  Download,
  FileText,
  Globe,
  HardDrive,
  Layers,
  User,
} from '@nocoo/basalt/icons';
import type { Book, BookDetailResponse } from '../api/types';
import {
  buildPosterTheme,
  formatBookFormatLabel,
  formatBookVolumeSummary,
  formatBytes,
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
  >;
  size?: 'card' | 'detail';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const coverUrl = !imgFailed ? book.coverUrl : null;
  const theme = buildPosterTheme(`book:${book.id || book.title}`);
  const style = {
    '--poster-base': theme.base,
    '--poster-deep': theme.deep,
    '--poster-glow-a': theme.glowA,
    '--poster-glow-b': theme.glowB,
    '--poster-accent': theme.accent,
    '--poster-ink': theme.ink,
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
          <div className="book-spine-edge" aria-hidden="true" />
          <div className="book-spine-body">
            <span className="book-spine-category">{book.category}</span>
            <strong className="book-spine-title">{book.title}</strong>
            {book.author && (
              <span className="book-spine-author">{book.author}</span>
            )}
            <div className="book-spine-footer">
              <span className="book-spine-fmt">
                {formatBookFormatLabel(book.primaryFormat)}
              </span>
              <span className="book-spine-vols">
                {formatBookVolumeSummary(book)}
              </span>
            </div>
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
    <LayerCard className="folio-card book-card">
      <button
        type="button"
        className="card-hit"
        onClick={onClick}
        aria-label={`Open book ${book.title}`}
      >
        <div className="card-media book-card-media">
          <BookCover book={book} size="card" />
        </div>
        <div className="card-body">
          <div className="card-title-row">
            <span className="card-title" title={book.title}>
              {book.title}
            </span>
          </div>
          <div className="card-sub">
            <span>{book.category}</span>
            {book.author ? <span>· {book.author}</span> : null}
          </div>
          {(book.note ?? book.markNote) && (
            <p
              className="card-bookmark-note"
              title={book.note ?? book.markNote ?? undefined}
            >
              <span>{book.note ?? book.markNote}</span>
            </p>
          )}
        </div>
      </button>
      <div className="card-foot">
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
        />
      </div>
    </LayerCard>
  );
}

export function BookDetailModal({
  open,
  onOpenChange,
  detail,
  loading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: BookDetailResponse | null;
  loading: boolean;
}) {
  const book = detail?.book ?? null;
  const files = detail?.files ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="book-detail-dialog">
        {loading && !book ? (
          <div className="book-detail-loading">Loading book details…</div>
        ) : book ? (
          <>
            <DialogHeader>
              <DialogTitle>{book.title}</DialogTitle>
              <DialogDescription>
                {book.opfTitle && book.opfTitle !== book.title
                  ? `${book.opfTitle} · `
                  : ''}
                {book.category} · {formatBookFormatLabel(book.primaryFormat)}
              </DialogDescription>
            </DialogHeader>

            <div className="book-detail-layout">
              <div className="book-detail-cover">
                <BookCover book={book} size="detail" />
              </div>

              <div className="book-detail-meta">
                <div className="book-meta-grid">
                  <div className="book-meta-row">
                    <Layers size={14} strokeWidth={1.6} aria-hidden="true" />
                    <span className="book-meta-label">Category</span>
                    <span className="book-meta-val">{book.category}</span>
                  </div>
                  <div className="book-meta-row">
                    <BookOpen size={14} strokeWidth={1.6} aria-hidden="true" />
                    <span className="book-meta-label">Format</span>
                    <span className="book-meta-val">
                      {book.formats.map(formatBookFormatLabel).join(' / ')} ·{' '}
                      {formatBookVolumeSummary(book)}
                    </span>
                  </div>
                  <div className="book-meta-row">
                    <HardDrive size={14} strokeWidth={1.6} aria-hidden="true" />
                    <span className="book-meta-label">Size</span>
                    <span className="book-meta-val">
                      {formatBytes(book.sizeBytes)}
                    </span>
                  </div>
                  {book.author && (
                    <div className="book-meta-row">
                      <User size={14} strokeWidth={1.6} aria-hidden="true" />
                      <span className="book-meta-label">Author</span>
                      <span className="book-meta-val">{book.author}</span>
                    </div>
                  )}
                  {book.publisher && (
                    <div className="book-meta-row">
                      <Building2
                        size={14}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span className="book-meta-label">Publisher</span>
                      <span className="book-meta-val">{book.publisher}</span>
                    </div>
                  )}
                  {book.language && (
                    <div className="book-meta-row">
                      <Globe size={14} strokeWidth={1.6} aria-hidden="true" />
                      <span className="book-meta-label">Language</span>
                      <span className="book-meta-val">
                        {book.language.toUpperCase()}
                      </span>
                    </div>
                  )}
                </div>

                <div className="book-detail-curation">
                  <CurationActions
                    kind="book"
                    id={book.id}
                    title={book.title}
                    liked={book.liked}
                    marked={book.marked}
                  />
                </div>
              </div>
            </div>

            <div className="book-files-section">
              <div className="book-files-heading">Files ({files.length})</div>
              <div className="book-files-list">
                {files.map((f) => (
                  <div key={f.id} className="book-file-row">
                    <FileText
                      size={15}
                      strokeWidth={1.6}
                      className="book-file-icon"
                      aria-hidden="true"
                    />
                    <div className="book-file-info">
                      <span className="book-file-name" title={f.filename}>
                        {f.filename}
                      </span>
                      <span className="book-file-meta">
                        <Badge variant="outline">
                          {formatBookFormatLabel(f.format)}
                        </Badge>
                        <span>{formatBytes(f.sizeBytes)}</span>
                      </span>
                    </div>
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      icon={
                        <Download
                          size={14}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      }
                    >
                      <a href={f.downloadUrl} download={f.filename}>
                        Download
                      </a>
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
