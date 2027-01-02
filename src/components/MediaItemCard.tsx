import { Badge, LayerCard } from '@nocoo/basalt';
import {
  Film,
  GraduationCap,
  Headphones,
  Play,
  StickyNote,
} from '@nocoo/basalt/icons';
import type { CinemaItem } from '../api/types';
import { formatClock, formatEpisodeCode, moduleLabel } from '../viewmodels';
import { CurationActions } from './ui';

export function MediaItemCard({
  item,
  note,
  onPlay,
  onOpenTitle,
}: {
  item: CinemaItem;
  note?: string | null;
  onPlay?: () => void;
  onOpenTitle?: () => void;
}) {
  const domain = item.domain || 'cinema';
  const epCode = formatEpisodeCode(item.seasonNumber, item.episodeNumber);
  const label = item.episodeName || item.title || item.filename;
  const effectiveNote = note ?? item.note ?? item.markNote ?? null;
  const progressPct =
    item.progress && item.progress.durationSec > 0
      ? Math.min(
          100,
          Math.round(
            (item.progress.positionSec / item.progress.durationSec) * 100,
          ),
        )
      : 0;
  const kindLabel =
    domain === 'radio'
      ? 'Episode'
      : domain === 'courses'
        ? 'Lesson'
        : epCode || 'Episode';

  return (
    <LayerCard padding="none" className="gallery-card media-item-card">
      <LayerCard.Body className="media-item-card-body">
        <button
          type="button"
          className="media-item-cover-btn"
          aria-label={`Play ${label}`}
          onClick={onPlay}
        >
          {item.posterUrl ? (
            <img
              src={item.posterUrl}
              alt=""
              loading="lazy"
              className="media-item-cover-img"
            />
          ) : (
            <span className="media-item-cover-fallback" aria-hidden="true">
              {domain === 'radio' ? (
                <Headphones size={22} strokeWidth={1.5} />
              ) : domain === 'courses' ? (
                <GraduationCap size={22} strokeWidth={1.5} />
              ) : (
                <Film size={22} strokeWidth={1.5} />
              )}
            </span>
          )}
          <span className="media-item-play-overlay" aria-hidden="true">
            <Play size={16} strokeWidth={1.6} fill="currentColor" />
          </span>
          {progressPct > 0 && (
            <span className="media-item-progress-track" aria-hidden="true">
              <span
                className="media-item-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </span>
          )}
        </button>

        <div className="media-item-info">
          <div className="media-item-badges">
            <Badge variant="soft">{moduleLabel(domain)}</Badge>
            <Badge variant="outline">{kindLabel}</Badge>
          </div>
          <button
            type="button"
            className="card-title"
            onClick={onPlay}
            title={label}
          >
            <h2>{label}</h2>
          </button>
          {item.titleName &&
            (onOpenTitle ? (
              <button
                type="button"
                className="card-subtitle card-subtitle-link"
                onClick={onOpenTitle}
                title={item.titleName}
              >
                {item.titleName}
              </button>
            ) : (
              <p className="card-subtitle" title={item.titleName}>
                {item.titleName}
              </p>
            ))}
          {effectiveNote && (
            <p className="card-bookmark-note" title={effectiveNote}>
              <StickyNote size={11} strokeWidth={1.6} aria-hidden="true" />
              <span>{effectiveNote}</span>
            </p>
          )}
        </div>
      </LayerCard.Body>
      <LayerCard.Footer className="gallery-card-footer">
        <span className="card-meta">
          {item.durationSec
            ? formatClock(item.durationSec)
            : item.container.toUpperCase()}
          {item.seriesName ? ` · ${item.seriesName}` : ''}
        </span>
        <CurationActions
          kind="media_item"
          id={item.id}
          title={label}
          liked={item.liked}
          marked={item.marked}
          note={effectiveNote}
          stopPropagation
        />
      </LayerCard.Footer>
    </LayerCard>
  );
}
