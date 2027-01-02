import { type CSSProperties, useState } from 'react';
import {
  Button,
  Input,
  LayerCard,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@nocoo/basalt';
import {
  AlertTriangle,
  ChevronDown,
  Clapperboard,
  Film,
  GraduationCap,
  HardDrive,
  Headphones,
  Layers,
  Star,
  Subtitles,
  Tv,
} from '@nocoo/basalt/icons';
import type { CinemaTitle } from '../api/types';
import {
  YEAR_PRESETS,
  type YearRange,
  buildPosterTheme,
  extractPosterMonogram,
  formatBytes,
  formatRating,
  formatSubtitleSummary,
  formatTitleKindLabel,
  formatYearRangeLabel,
  hasYearRangeFilter,
  isSameYearRange,
  parseNonNegativeInt,
  plural,
} from '../viewmodels';
import { CurationActions } from './ui';

export function YearRangeFilter({
  label,
  placeholder = 'All years',
  value,
  onChange,
  className = '',
  size,
}: {
  label: string;
  placeholder?: string;
  value: YearRange;
  onChange: (next: YearRange) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const [open, setOpen] = useState(false);
  const active = hasYearRangeFilter(value);
  const triggerText = formatYearRangeLabel(value, placeholder);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={active ? 'secondary' : 'outline'}
          size={size === 'sm' ? 'sm' : undefined}
          className={`multi-filter-trigger${className ? ` ${className}` : ''}`}
          aria-label={label}
          aria-expanded={open}
          data-active={active ? 'true' : undefined}
        >
          <span className="multi-filter-trigger-text">{triggerText}</span>
          <ChevronDown
            size={14}
            strokeWidth={1.6}
            className="multi-filter-chevron"
            aria-hidden="true"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="set-filter-popover"
        role="dialog"
        aria-label={label}
      >
        <div className="set-filter-section">
          <span className="set-filter-heading">Decades</span>
          <div className="set-filter-presets">
            <Button
              type="button"
              size="sm"
              variant={!active ? 'secondary' : 'outline'}
              data-selected={!active ? 'true' : undefined}
              aria-pressed={!active}
              onClick={() => onChange({})}
            >
              Any
            </Button>
            {YEAR_PRESETS.map((preset) => {
              const selected = isSameYearRange(value, preset.range);
              return (
                <Button
                  key={preset.id}
                  type="button"
                  size="sm"
                  variant={selected ? 'secondary' : 'outline'}
                  data-selected={selected ? 'true' : undefined}
                  aria-pressed={selected}
                  onClick={() => onChange({ ...preset.range })}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>
        </div>

        <div className="set-filter-section">
          <span className="set-filter-heading">Custom range</span>
          <div className="set-filter-inputs">
            <Input
              type="number"
              inputMode="numeric"
              min={1900}
              max={2099}
              aria-label="Minimum year"
              placeholder="From"
              value={value.min === undefined ? '' : String(value.min)}
              onChange={(e) =>
                onChange({ ...value, min: parseNonNegativeInt(e.target.value) })
              }
            />
            <span className="set-filter-sep" aria-hidden="true">
              –
            </span>
            <Input
              type="number"
              inputMode="numeric"
              min={1900}
              max={2099}
              aria-label="Maximum year"
              placeholder="To"
              value={value.max === undefined ? '' : String(value.max)}
              onChange={(e) =>
                onChange({ ...value, max: parseNonNegativeInt(e.target.value) })
              }
            />
          </div>
        </div>

        <div className="multi-filter-footer">
          <span className="multi-filter-count">{triggerText}</span>
          {active && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange({})}
            >
              Clear
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CinemaPoster({
  item,
  size = 'card',
  showBilling = true,
  className = '',
}: {
  item: Pick<
    CinemaTitle,
    | 'id'
    | 'title'
    | 'originalTitle'
    | 'year'
    | 'kind'
    | 'resolution'
    | 'hdrTag'
    | 'primaryContainer'
    | 'seasonCount'
    | 'itemCount'
    | 'seriesName'
    | 'domain'
    | 'posterUrl'
    | 'rating'
    | 'matchStatus'
  >;
  size?: 'card' | 'hero';
  showBilling?: boolean;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const posterUrl = !imgFailed ? item.posterUrl || null : null;
  const ratingText = formatRating(item.rating);
  const needsReview = item.matchStatus === 'needs_review';

  const theme = buildPosterTheme(item.id || item.title);
  const monogram = extractPosterMonogram(
    item.title,
    item.originalTitle,
    item.year,
  );
  const posterVars = {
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

  const kickerParts = [
    item.resolution,
    item.hdrTag,
    item.primaryContainer ? item.primaryContainer.toUpperCase() : null,
  ].filter(Boolean);

  const billingLabel =
    item.domain === 'courses'
      ? `${item.seasonCount > 0 ? `${item.seasonCount} ${item.seasonCount === 1 ? 'CHAPTER' : 'CHAPTERS'} · ` : ''}${item.itemCount} ${item.itemCount === 1 ? 'LESSON' : 'LESSONS'}`
      : item.domain === 'radio'
        ? `${item.seasonCount > 0 ? `${item.seasonCount} ${item.seasonCount === 1 ? 'SEASON' : 'SEASONS'} · ` : ''}${item.itemCount} ${item.itemCount === 1 ? 'EPISODE' : 'EPISODES'}`
        : item.kind === 'show'
          ? `${item.seasonCount > 0 ? `${item.seasonCount} ${item.seasonCount === 1 ? 'SEASON' : 'SEASONS'} · ` : ''}${item.itemCount} ${item.itemCount === 1 ? 'EPISODE' : 'EPISODES'}`
          : item.kind === 'collection'
            ? `COLLECTION · ${item.itemCount} TITLES`
            : 'FEATURE PRESENTATION';

  const eyebrowLabel =
    item.domain === 'courses'
      ? 'VIDEO COURSE'
      : item.domain === 'radio'
        ? 'AUDIO PROGRAM'
        : item.kind === 'show'
          ? 'TELEVISION SERIES'
          : item.kind === 'collection'
            ? 'CURATED EDITION'
            : 'THEATRICAL EDITION';

  return (
    <div
      className={`cinema-poster cinema-poster-${size}${posterUrl ? ' has-poster-img' : ''}${className ? ` ${className}` : ''}`}
      style={posterVars}
      data-poster-palette={theme.id}
      data-has-poster={posterUrl ? 'true' : undefined}
    >
      <div className="cinema-poster-halo" aria-hidden="true" />
      <div className="cinema-poster-beam" aria-hidden="true" />
      <div className="cinema-poster-grain" aria-hidden="true" />
      {!posterUrl && (
        <span className="cinema-poster-watermark" aria-hidden="true">
          {monogram}
        </span>
      )}

      {posterUrl && (
        <img
          key={posterUrl}
          className="cinema-poster-img"
          src={posterUrl}
          alt={item.title}
          loading={size === 'hero' ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setImgFailed(true)}
        />
      )}

      <div className="cinema-poster-top">
        <div className="cinema-poster-specs">
          {kickerParts.length > 0 ? (
            kickerParts.slice(0, posterUrl ? 2 : 3).map((part) => (
              <span key={part} className="cinema-poster-spec-chip">
                {part}
              </span>
            ))
          ) : (
            <span className="cinema-poster-spec-chip">
              {formatTitleKindLabel(item.kind).toUpperCase()}
            </span>
          )}
          {needsReview && size === 'card' && (
            <span
              className="cinema-poster-review-chip"
              title="Metadata match needs review"
            >
              <AlertTriangle size={10} strokeWidth={2} aria-hidden="true" />
            </span>
          )}
        </div>
        {ratingText ? (
          <span
            className="cinema-poster-rating"
            aria-label={`Rated ${ratingText}`}
          >
            <Star
              size={10}
              strokeWidth={2}
              fill="currentColor"
              aria-hidden="true"
            />
            {ratingText}
          </span>
        ) : (
          item.year && <span className="cinema-poster-year">{item.year}</span>
        )}
      </div>

      {posterUrl ? (
        size === 'card' && (
          <div className="cinema-poster-caption">
            <h2 className="cinema-poster-caption-title" title={item.title}>
              {item.title}
            </h2>
            {item.year && (
              <span className="cinema-poster-caption-year">{item.year}</span>
            )}
          </div>
        )
      ) : (
        <>
          <div className="cinema-poster-center">
            <span className="cinema-poster-eyebrow">
              <i className="crown-dot" aria-hidden="true" />
              {eyebrowLabel}
            </span>
            {size === 'card' ? (
              <h2 className="cinema-poster-title" title={item.title}>
                {item.title}
              </h2>
            ) : (
              <div className="cinema-poster-title" title={item.title}>
                {item.title}
              </div>
            )}
            {item.originalTitle && (
              <p className="cinema-poster-subtitle" title={item.originalTitle}>
                {item.originalTitle}
              </p>
            )}
          </div>

          {showBilling && (
            <div className="cinema-poster-billing">
              <span className="cinema-poster-rule" aria-hidden="true" />
              <span className="cinema-poster-credits">{billingLabel}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function CinemaCard({
  item,
  showSeries = false,
  onOpen,
}: {
  item: CinemaTitle;
  showSeries?: boolean;
  onOpen: () => void;
}) {
  const subLabel = formatSubtitleSummary(item);
  const kindIcon =
    item.domain === 'courses' ? (
      <GraduationCap size={12} strokeWidth={1.7} aria-hidden="true" />
    ) : item.domain === 'radio' ? (
      <Headphones size={12} strokeWidth={1.7} aria-hidden="true" />
    ) : item.kind === 'show' ? (
      <Tv size={12} strokeWidth={1.7} aria-hidden="true" />
    ) : item.kind === 'collection' ? (
      <Layers size={12} strokeWidth={1.7} aria-hidden="true" />
    ) : (
      <Film size={12} strokeWidth={1.7} aria-hidden="true" />
    );

  const countLabel =
    item.domain === 'courses'
      ? item.seasonCount > 0
        ? `${item.seasonCount} ch · ${plural(item.itemCount, 'lesson')}`
        : plural(item.itemCount, 'lesson')
      : item.domain === 'radio'
        ? item.seasonCount > 0
          ? `${item.seasonCount} seasons · ${plural(item.itemCount, 'episode')}`
          : plural(item.itemCount, 'episode')
        : item.kind === 'show'
          ? item.seasonCount > 0
            ? `${item.seasonCount} 季 · ${item.itemCount} 集`
            : `共 ${item.itemCount} 集`
          : item.kind === 'collection'
            ? plural(item.itemCount, 'video')
            : showSeries
              ? item.seriesName
              : formatTitleKindLabel(item.kind);

  return (
    <LayerCard
      padding="none"
      className="gallery-card cinema-card"
      data-cinema-card="true"
      data-cinema-kind={item.kind}
      data-resolution={item.resolution || undefined}
    >
      <div className="cinema-card-poster-wrap">
        <button
          type="button"
          className="cinema-card-trigger"
          aria-label={`Open ${item.title}`}
          onClick={onOpen}
        >
          <CinemaPoster item={item} size="card" />
        </button>

        <div className="cinema-card-actions">
          <CurationActions
            kind="title"
            id={item.id}
            title={item.title}
            liked={item.liked}
            marked={item.marked}
            note={item.note ?? item.markNote ?? null}
            stopPropagation
          />
        </div>
      </div>

      <LayerCard.Footer className="cinema-card-footer">
        <div className="cinema-card-meta">
          <span className="cinema-meta-item cinema-meta-primary">
            {item.domain === 'courses' ||
            item.domain === 'radio' ||
            item.year ? (
              kindIcon
            ) : (
              <Clapperboard size={12} strokeWidth={1.7} aria-hidden="true" />
            )}
            {countLabel}
          </span>
          {subLabel && (
            <span className="cinema-meta-item cinema-sub-pill">
              <Subtitles size={11} strokeWidth={1.7} aria-hidden="true" />
              {subLabel}
            </span>
          )}
        </div>
        <span className="cinema-size-tag">
          <HardDrive size={11} strokeWidth={1.6} aria-hidden="true" />
          {formatBytes(item.sizeBytes)}
        </span>
      </LayerCard.Footer>
    </LayerCard>
  );
}
