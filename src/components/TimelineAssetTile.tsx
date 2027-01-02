import { useEffect, useRef, useState } from 'react';
import { Disc, Film, Image as ImageIcon, Play } from '@nocoo/basalt/icons';
import { THUMB_MEDIUM, timelineLiveUrl, timelineThumbUrl } from '../api/client';
import type { TimelineAsset } from '../api/types';
import { type ImageLoadQueue, formatClock } from '../viewmodels';
import { useCurationItem } from './curation-context';
import { CurationActions, findIslandScrollRoot } from './ui';

export function TimelineAssetTile({
  asset,
  index,
  eager,
  previewSrc,
  loadQueue,
  showEventMeta = false,
  onOpen,
  onOpenEvent,
}: {
  asset: TimelineAsset;
  index: number;
  eager: boolean;
  previewSrc?: string;
  loadQueue: ImageLoadQueue;
  showEventMeta?: boolean;
  onOpen: () => void;
  onOpenEvent?: (eventId: string) => void;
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
  const [liveHover, setLiveHover] = useState(false);
  const [liveReady, setLiveReady] = useState(false);

  const { liked, marked } = useCurationItem(
    'timeline_asset',
    asset.id,
    asset.liked,
    asset.marked,
  );

  const src = timelineThumbUrl(asset.id, THUMB_MEDIUM, asset.mtimeMs);
  const isVideo = asset.kind === 'video';
  const isLive = asset.kind === 'live_photo' && asset.hasLiveVideo;
  const isRawOnly = asset.kind === 'raw_photo';

  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const scrollRoot = findIslandScrollRoot(node);
    const observer = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((entry) => entry.isIntersecting));
      },
      { root: scrollRoot, rootMargin: '200px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (loaded || failed) {
      loadQueue.release(asset.id);
      return;
    }
    if (granted) return;
    if (inView) {
      loadQueue.acquire(asset.id, index, () => setGranted(true));
    } else {
      loadQueue.cancel(asset.id);
    }
  }, [inView, granted, loaded, failed, asset.id, index, loadQueue]);

  useEffect(() => {
    return () => {
      loadQueue.cancel(asset.id);
      loadQueue.release(asset.id);
    };
  }, [asset.id, loadQueue]);

  useEffect(() => {
    const img = imgRef.current;
    if (granted && img && img.complete && img.naturalWidth > 0 && !loaded) {
      setLoaded(true);
      loadQueue.release(asset.id);
    }
  }, [granted, loaded, asset.id, loadQueue]);

  const dateTag = asset.eventDate || asset.effectiveDate || String(asset.year);

  return (
    <div
      ref={hostRef}
      className={`masonry-tile timeline-tile${isVideo ? ' timeline-tile-video' : ''}${isRawOnly ? ' timeline-tile-raw' : ''}`}
      onMouseEnter={isLive ? () => setLiveHover(true) : undefined}
      onMouseLeave={
        isLive
          ? () => {
              setLiveHover(false);
              setLiveReady(false);
            }
          : undefined
      }
    >
      <button
        type="button"
        className="photo-tile-btn"
        onClick={onOpen}
        aria-label={
          isVideo ? `Play video ${asset.filename}` : `Open ${asset.filename}`
        }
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
            {isVideo ? (
              <Film size={22} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ImageIcon size={22} strokeWidth={1.5} aria-hidden="true" />
            )}
          </div>
        ) : (
          granted && (
            <img
              ref={imgRef}
              className={`gallery-image natural-photo ${loaded ? 'loaded' : ''}`}
              src={src}
              loading={eager ? 'eager' : 'lazy'}
              decoding="async"
              alt={asset.filename}
              onLoad={() => {
                setLoaded(true);
                loadQueue.release(asset.id);
              }}
              onError={() => {
                setFailed(true);
                loadQueue.release(asset.id);
              }}
            />
          )
        )}

        {isLive && liveHover && (
          <video
            className={`timeline-live-hover-video${liveReady ? ' ready' : ''}`}
            src={timelineLiveUrl(asset.id, asset.mtimeMs)}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            aria-hidden="true"
            onCanPlay={() => setLiveReady(true)}
            onError={() => setLiveHover(false)}
          />
        )}

        {isVideo && (
          <span className="timeline-video-orb" aria-hidden="true">
            <Play size={18} strokeWidth={0} fill="currentColor" />
          </span>
        )}
      </button>

      <div className="timeline-tile-badges" aria-hidden="true">
        {isLive && (
          <span
            className={`tl-badge tl-badge-live${liveReady ? ' active' : ''}`}
          >
            <Disc size={11} strokeWidth={2} />
            LIVE
          </span>
        )}
        {isRawOnly && (
          <span className="tl-badge tl-badge-raw-only">
            {asset.rawFormat || 'RAW'}
          </span>
        )}
        {!isRawOnly && asset.hasRaw && (
          <span className="tl-badge tl-badge-raw">
            {asset.rawFormat || 'RAW'}
          </span>
        )}
        {isVideo && (
          <span className="tl-badge tl-badge-video">
            {asset.durationSec
              ? formatClock(asset.durationSec)
              : (asset.ext || 'VID').toUpperCase()}
          </span>
        )}
      </div>

      {showEventMeta && (
        <div className="timeline-tile-foot">
          {onOpenEvent ? (
            <button
              type="button"
              className="timeline-tile-event-link"
              onClick={(e) => {
                e.stopPropagation();
                onOpenEvent(asset.eventId);
              }}
              title={`${dateTag} · ${asset.eventTitle}`}
            >
              <span className="timeline-tile-date">{dateTag}</span>
              {asset.eventTitle && asset.eventTitle !== dateTag && (
                <span className="timeline-tile-ev-title">
                  {asset.eventTitle}
                </span>
              )}
            </button>
          ) : (
            <span className="timeline-tile-event-link">
              <span className="timeline-tile-date">{dateTag}</span>
            </span>
          )}
        </div>
      )}

      <div
        className={
          liked || marked
            ? 'photo-curation-overlay pinned'
            : 'photo-curation-overlay'
        }
      >
        <CurationActions
          kind="timeline_asset"
          id={asset.id}
          title={asset.filename}
          liked={asset.liked}
          marked={asset.marked}
          stopPropagation
        />
      </div>
    </div>
  );
}
