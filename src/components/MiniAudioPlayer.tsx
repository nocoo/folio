import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@nocoo/basalt';
import {
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Pause,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from '@nocoo/basalt/icons';
import { type Client, cinemaStreamUrl } from '../api/client';
import type { CinemaItem, MediaAttachment } from '../api/types';
import {
  type AudioPlaybackSpeed,
  type AudioQueueItem,
  type MiniAudioState,
  clampAudioSeek,
  formatAudioSpeed,
  formatClock,
  nextAudioSpeed,
  resolveAdjacentQueueIndex,
  shouldMarkAudioCompleted,
} from '../viewmodels';

export type { AudioQueueItem, MiniAudioState };

export function MiniAudioPlayer({
  client,
  state,
  onChangeIndex,
  onOpenShow,
  onOpenAttachmentImage,
  onProgressSynced,
  onClose,
}: {
  client: Client;
  state: MiniAudioState;
  onChangeIndex: (nextIndex: number) => void;
  onOpenShow: (titleId: string) => void;
  onOpenAttachmentImage: (att: MediaAttachment) => void;
  onProgressSynced?: (
    itemId: string,
    positionSec: number,
    durationSec: number,
    completed: boolean,
  ) => void;
  onClose: () => void;
}) {
  const current = state.queue[state.currentIndex];
  const item: CinemaItem | undefined = current?.item;
  const itemId = item?.id ?? '';
  const savedItemPos =
    item?.progress && !item.progress.completed && item.progress.positionSec > 0
      ? item.progress.positionSec
      : 0;
  const initialDur = item?.durationSec || item?.progress?.durationSec || 0;
  const autoPlay = state.autoPlay !== false;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSyncAtRef = useRef(0);
  const pendingResumeRef = useRef<number>(0);

  const [playing, setPlaying] = useState(Boolean(state.autoPlay ?? true));
  const [positionSec, setPositionSec] = useState(savedItemPos);
  const [durationSec, setDurationSec] = useState(initialDur);
  const [speed, setSpeed] = useState<AudioPlaybackSpeed>(1);
  const [muted, setMuted] = useState(false);

  const speedRef = useRef(speed);
  speedRef.current = speed;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const syncProgress = (
    targetItemId: string,
    pos: number,
    dur: number,
    force = false,
    completedOverride?: boolean,
  ) => {
    const now = Date.now();
    if (!force && now - lastSyncAtRef.current < 4500) return;
    lastSyncAtRef.current = now;
    const roundedPos = Math.max(0, Math.round(pos));
    const roundedDur = Math.max(0, Math.round(dur));
    const completed =
      completedOverride !== undefined
        ? completedOverride
        : shouldMarkAudioCompleted(roundedPos, roundedDur);
    onProgressSynced?.(targetItemId, roundedPos, roundedDur, completed);
    void client
      .saveWatchProgress(targetItemId, {
        positionSec: roundedPos,
        durationSec: roundedDur,
        completed,
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!itemId) return;
    pendingResumeRef.current = savedItemPos;
    setPositionSec(savedItemPos);
    setDurationSec(initialDur);
    lastSyncAtRef.current = 0;

    const audio = audioRef.current;
    if (audio) {
      audio.playbackRate = speedRef.current;
      audio.muted = mutedRef.current;
      if (autoPlay) {
        void audio.play().then(
          () => setPlaying(true),
          () => setPlaying(false),
        );
      }
    }
  }, [itemId, savedItemPos, initialDur, autoPlay]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = muted;
  }, [muted]);

  if (!item) return null;

  const prevIdx = resolveAdjacentQueueIndex(state.queue, item.id, -1);
  const nextIdx = resolveAdjacentQueueIndex(state.queue, item.id, 1);
  const attachments = item.attachments || [];

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    } else {
      audio.pause();
      setPlaying(false);
      syncProgress(
        item.id,
        audio.currentTime,
        audio.duration || durationSec,
        true,
      );
    }
  };

  const seekTo = (nextTime: number) => {
    const audio = audioRef.current;
    const effectiveDur = audio?.duration || durationSec;
    const clamped = clampAudioSeek(nextTime, effectiveDur);
    if (audio) audio.currentTime = clamped;
    setPositionSec(clamped);
    syncProgress(item.id, clamped, effectiveDur, true);
  };

  const handleClose = () => {
    const audio = audioRef.current;
    if (audio) {
      syncProgress(
        item.id,
        audio.currentTime,
        audio.duration || durationSec,
        true,
      );
      audio.pause();
    }
    onClose();
  };

  return (
    <aside
      className="mini-audio-player"
      role="region"
      aria-label="Audio player"
      data-testid="mini-audio-player"
    >
      <audio
        ref={audioRef}
        src={cinemaStreamUrl(item.id)}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDurationSec(el.duration);
          }
          if (pendingResumeRef.current > 0) {
            el.currentTime = clampAudioSeek(
              pendingResumeRef.current,
              el.duration || durationSec,
            );
            pendingResumeRef.current = 0;
          }
          el.playbackRate = speed;
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const dur =
            Number.isFinite(el.duration) && el.duration > 0
              ? el.duration
              : durationSec;
          setPositionSec(el.currentTime);
          if (dur !== durationSec && dur > 0) setDurationSec(dur);
          syncProgress(item.id, el.currentTime, dur, false);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(e) => {
          const el = e.currentTarget;
          const dur =
            Number.isFinite(el.duration) && el.duration > 0
              ? el.duration
              : durationSec;
          syncProgress(item.id, dur, dur, true, true);
          if (nextIdx >= 0) {
            onChangeIndex(nextIdx);
          } else {
            setPlaying(false);
          }
        }}
      />

      <div className="mini-audio-track">
        <button
          type="button"
          className="mini-audio-thumb-btn"
          onClick={() => onOpenShow(item.titleId)}
          aria-label={`Open ${item.titleName || item.title}`}
        >
          {current.posterUrl ? (
            <img src={current.posterUrl} alt="" className="mini-audio-thumb" />
          ) : (
            <span className="mini-audio-thumb-fallback">
              <Radio size={16} strokeWidth={1.6} aria-hidden="true" />
            </span>
          )}
        </button>
        <div className="mini-audio-meta">
          <button
            type="button"
            className="mini-audio-title"
            title={item.title}
            onClick={() => onOpenShow(item.titleId)}
          >
            {item.title}
          </button>
          <span className="mini-audio-show" title={item.titleName}>
            {item.titleName || item.seriesName}
          </span>
        </div>
      </div>

      <div className="mini-audio-center">
        <div className="mini-audio-controls">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Previous episode"
            disabled={prevIdx < 0}
            onClick={() => {
              if (prevIdx >= 0) {
                syncProgress(item.id, positionSec, durationSec, true);
                onChangeIndex(prevIdx);
              }
            }}
          >
            <SkipBack size={15} strokeWidth={1.6} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Rewind 15 seconds"
            onClick={() => seekTo(positionSec - 15)}
          >
            <RotateCcw size={14} strokeWidth={1.6} aria-hidden="true" />
            <span>15</span>
          </Button>
          <Button
            type="button"
            variant="default"
            size="icon-sm"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={togglePlay}
          >
            {playing ? (
              <Pause size={15} strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <Play size={15} strokeWidth={1.8} aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Forward 15 seconds"
            onClick={() => seekTo(positionSec + 15)}
          >
            <span>15</span>
            <RotateCw size={14} strokeWidth={1.6} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Next episode"
            disabled={nextIdx < 0}
            onClick={() => {
              if (nextIdx >= 0) {
                syncProgress(item.id, positionSec, durationSec, true);
                onChangeIndex(nextIdx);
              }
            }}
          >
            <SkipForward size={15} strokeWidth={1.6} aria-hidden="true" />
          </Button>
        </div>

        <div className="mini-audio-scrub">
          <span className="mini-audio-time">{formatClock(positionSec)}</span>
          <input
            type="range"
            className="mini-audio-range"
            style={
              {
                '--p': `${durationSec > 0 ? Math.min(100, (positionSec / durationSec) * 100) : 0}%`,
              } as CSSProperties
            }
            aria-label="Seek audio position"
            min={0}
            max={Math.max(1, Math.round(durationSec || 1))}
            value={Math.min(
              Math.round(positionSec),
              Math.max(1, Math.round(durationSec || 1)),
            )}
            onChange={(e) => seekTo(Number(e.target.value))}
          />
          <span className="mini-audio-time">
            {durationSec > 0 ? formatClock(durationSec) : '--:--'}
          </span>
        </div>
      </div>

      <div className="mini-audio-right">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Playback speed"
          onClick={() => setSpeed((prev) => nextAudioSpeed(prev))}
        >
          {formatAudioSpeed(speed)}
        </Button>

        {attachments.length > 0 && (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Episode attachments"
                icon={
                  <Paperclip size={13} strokeWidth={1.6} aria-hidden="true" />
                }
              >
                {attachments.length}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="mini-audio-att-popover">
              <div className="mini-audio-att-list">
                {attachments.map((att) => (
                  <div key={att.id} className="mini-audio-att-row">
                    {att.kind === 'image' ? (
                      <ImageIcon
                        size={14}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    ) : (
                      <FileText
                        size={14}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    )}
                    <span className="mini-audio-att-name">{att.filename}</span>
                    {att.kind === 'image' ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onOpenAttachmentImage(att)}
                      >
                        View
                      </Button>
                    ) : (
                      <Button asChild variant="ghost" size="sm">
                        <a href={att.url} target="_blank" rel="noreferrer">
                          <ExternalLink
                            size={13}
                            strokeWidth={1.6}
                            aria-hidden="true"
                          />
                        </a>
                      </Button>
                    )}
                    <Button asChild variant="ghost" size="sm">
                      <a href={att.downloadUrl} download={att.filename}>
                        <Download
                          size={13}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      </a>
                    </Button>
                  </div>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={muted ? 'Unmute' : 'Mute'}
          onClick={() => setMuted((m) => !m)}
        >
          {muted ? (
            <VolumeX size={15} strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <Volume2 size={15} strokeWidth={1.6} aria-hidden="true" />
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close audio player"
          onClick={handleClose}
        >
          <X size={15} strokeWidth={1.6} aria-hidden="true" />
        </Button>
      </div>
    </aside>
  );
}
