import { useState } from 'react';
import {
  Badge,
  Button,
  Input,
  LayerCard,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@nocoo/basalt';
import {
  Calendar,
  ChevronDown,
  Clapperboard,
  Film,
  HardDrive,
  Layers,
  Subtitles,
  Tv,
} from '@nocoo/basalt/icons';
import type { CinemaTitle } from '../api/types';
import {
  YEAR_PRESETS,
  type YearRange,
  formatBytes,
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
    item.kind === 'show' ? (
      <Tv size={13} strokeWidth={1.6} aria-hidden="true" />
    ) : item.kind === 'collection' ? (
      <Layers size={13} strokeWidth={1.6} aria-hidden="true" />
    ) : (
      <Film size={13} strokeWidth={1.6} aria-hidden="true" />
    );

  const countLabel =
    item.kind === 'show'
      ? `${plural(item.seasonCount, 'season')} · ${plural(item.itemCount, 'ep')}`
      : item.kind === 'collection'
        ? plural(item.itemCount, 'video')
        : formatTitleKindLabel(item.kind);

  const subtitleLine = showSeries
    ? item.originalTitle
      ? `${item.seriesName} · ${item.originalTitle}`
      : item.seriesName
    : item.originalTitle || undefined;

  return (
    <LayerCard
      padding="none"
      className="gallery-card cinema-card"
      data-cinema-card="true"
      data-cinema-kind={item.kind}
      data-resolution={item.resolution || undefined}
    >
      <div className="cinema-card-top">
        <div className="cinema-card-kicker">
          {item.year ? (
            <span className="cinema-year-tag">
              <Calendar size={11} strokeWidth={1.7} aria-hidden="true" />
              {item.year}
            </span>
          ) : (
            <span className="cinema-kind-tag">
              {kindIcon}
              {formatTitleKindLabel(item.kind)}
            </span>
          )}
          {item.resolution && (
            <Badge
              variant={item.resolution === '4K' ? 'soft' : 'outline'}
              className="cinema-spec-badge"
            >
              {item.resolution}
            </Badge>
          )}
          {item.hdrTag && (
            <Badge variant="outline" className="cinema-spec-badge">
              {item.hdrTag}
            </Badge>
          )}
          {item.primaryContainer && (
            <span className="cinema-format-tag">
              {item.primaryContainer.toUpperCase()}
            </span>
          )}
        </div>

        <div className="cinema-card-actions">
          <CurationActions
            kind="title"
            id={item.id}
            title={item.title}
            liked={item.liked}
            marked={item.marked}
            stopPropagation
          />
        </div>
      </div>

      <button
        type="button"
        className="cinema-card-trigger"
        aria-label={`Open ${item.title}`}
        onClick={onOpen}
      >
        <h2 className="cinema-card-title" title={item.title}>
          {item.title}
        </h2>
        {subtitleLine && (
          <p className="cinema-card-subtitle" title={subtitleLine}>
            {subtitleLine}
          </p>
        )}
      </button>

      <LayerCard.Footer className="cinema-card-footer">
        <div className="cinema-card-meta">
          <span className="cinema-meta-item">
            {item.year ? (
              kindIcon
            ) : (
              <Clapperboard size={12} strokeWidth={1.6} aria-hidden="true" />
            )}
            {countLabel}
          </span>
          {subLabel && (
            <span className="cinema-meta-item cinema-sub-pill">
              <Subtitles size={12} strokeWidth={1.6} aria-hidden="true" />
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
