import { useEffect, useRef, useState } from 'react';
import { LayerCard } from '@nocoo/basalt';
import { Calendar, Image as ImageIcon } from '@nocoo/basalt/icons';
import { THUMB_MEDIUM, timelineThumbUrl } from '../api/client';
import type { TimelineEvent } from '../api/types';
import { formatTimelineDate, timelineEventMetaLine } from '../viewmodels';
import { CurationActions, findIslandScrollRoot } from './ui';

export function TimelineEventCard({
  event,
  eager = false,
  onOpen,
}: {
  event: TimelineEvent;
  eager?: boolean;
  onOpen: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [visible, setVisible] = useState(
    () => eager || typeof IntersectionObserver === 'undefined',
  );
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const coverSrc = event.coverAssetId
    ? timelineThumbUrl(event.coverAssetId, THUMB_MEDIUM, event.latestMtimeMs)
    : null;

  useEffect(() => {
    if (visible || !coverSrc) return;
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
  }, [visible, coverSrc]);

  useEffect(() => {
    const img = imgRef.current;
    if (visible && img && img.complete && img.naturalWidth > 0 && !loaded) {
      setLoaded(true);
    }
  }, [visible, loaded]);

  const dateLabel = formatTimelineDate(
    event.eventDate,
    event.effectiveDate,
    event.year,
  );
  const meta = timelineEventMetaLine(event);
  const badges: { key: string; label: string; tone: string }[] = [];
  if (event.liveCount > 0)
    badges.push({
      key: 'live',
      label: `LIVE ${event.liveCount}`,
      tone: 'live',
    });
  if (event.videoCount > 0)
    badges.push({
      key: 'vid',
      label: `VID ${event.videoCount}`,
      tone: 'video',
    });
  if (event.rawOnlyCount > 0)
    badges.push({
      key: 'raw-only',
      label: `RAW ${event.rawOnlyCount}`,
      tone: 'raw-only',
    });
  else if (event.rawCount > 0)
    badges.push({ key: 'raw', label: `RAW ${event.rawCount}`, tone: 'raw' });

  return (
    <LayerCard padding="none" className="gallery-card timeline-event-card">
      <LayerCard.Body className="gallery-card-body">
        <button
          type="button"
          className="card-media"
          onClick={onOpen}
          aria-label={`Open ${event.title}`}
        >
          <div ref={hostRef} className="cover timeline-event-cover">
            {!coverSrc || failed ? (
              <div className="cover-media placeholder">
                <ImageIcon size={22} strokeWidth={1.5} aria-hidden="true" />
              </div>
            ) : (
              <div className="cover-media">
                {!loaded && (
                  <div className="cover-placeholder" aria-hidden="true" />
                )}
                {visible && (
                  <img
                    ref={imgRef}
                    className={`gallery-image ${loaded ? 'loaded' : ''}`}
                    src={coverSrc}
                    loading={eager ? 'eager' : 'lazy'}
                    decoding="async"
                    onLoad={() => setLoaded(true)}
                    onError={() => setFailed(true)}
                    alt=""
                  />
                )}
              </div>
            )}
            <span className="card-index timeline-event-date-pill">
              <Calendar size={11} strokeWidth={1.8} aria-hidden="true" />
              {dateLabel}
            </span>
            {badges.length > 0 && (
              <span className="timeline-event-badges" aria-hidden="true">
                {badges.slice(0, 3).map((b) => (
                  <span key={b.key} className={`tl-badge tl-badge-${b.tone}`}>
                    {b.label}
                  </span>
                ))}
              </span>
            )}
          </div>
        </button>

        <div className="model-info">
          <button type="button" className="card-title" onClick={onOpen}>
            <h2>{event.title}</h2>
          </button>
          {event.folderName !== event.title && (
            <p className="card-subtitle" title={event.folderName}>
              {event.folderName}
            </p>
          )}
          {(event.note ?? event.markNote) && (
            <p
              className="card-bookmark-note"
              title={event.note ?? event.markNote ?? undefined}
            >
              <span>{event.note ?? event.markNote}</span>
            </p>
          )}
        </div>
      </LayerCard.Body>
      <LayerCard.Footer className="gallery-card-footer">
        <span className="card-meta" title={meta}>
          {meta}
        </span>
        <CurationActions
          kind="timeline_event"
          id={event.id}
          title={event.title}
          liked={event.liked}
          marked={event.marked}
          note={event.note ?? event.markNote ?? null}
          stopPropagation
        />
      </LayerCard.Footer>
    </LayerCard>
  );
}
