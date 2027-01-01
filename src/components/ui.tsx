import {
  type CSSProperties,
  type Ref,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Button,
  Checkbox,
  Input,
  LayerCard,
  Pagination,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@nocoo/basalt';
import {
  PageHeader,
  type PageHeaderProps,
} from '@nocoo/basalt/components/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@nocoo/basalt/components/select';
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowUpNarrowWide,
  Bookmark,
  ChevronDown,
  Heart,
  Image as ImageIcon,
  Play,
  Search,
  X,
} from '@nocoo/basalt/icons';
import type { EntityType, PageResult } from '../api/types';
import { thumb } from '../api/client';
import {
  type MultiFilterOption,
  SET_COUNT_PRESETS,
  type ScrollFadeState,
  type SetCountRange,
  type SortFieldOption,
  clearVisibleValues,
  computeScrollFade,
  filterMultiOptions,
  formatMultiTriggerLabel,
  formatSetCountLabel,
  formatSortFieldLabel,
  hasSetCountFilter,
  isSameSetCountRange,
  letters,
  parseNonNegativeInt,
  parseSortValue,
  selectSortField,
  selectVisibleValues,
  toggleMultiValue,
  toggleSortOrder,
} from '../viewmodels';
import { useCurationItem } from './curation-context';

const loadedCovers = new Set<string>();
const MAX_LOADED_COVERS = 600;

function rememberLoadedCover(key: string) {
  if (loadedCovers.has(key)) return;
  loadedCovers.add(key);
  if (loadedCovers.size > MAX_LOADED_COVERS) {
    const oldest = loadedCovers.values().next().value;
    if (oldest !== undefined) loadedCovers.delete(oldest);
  }
}

export type StatStripItem = {
  key: string;
  icon?: React.ReactNode;
  label: string;
};

export function StatsStrip({ items }: { items: readonly StatStripItem[] }) {
  return (
    <span className="stats-strip">
      {items.map((item, i) => (
        <span key={item.key} className="stats-strip-entry">
          {i > 0 && <i aria-hidden="true">·</i>}
          <span className="stats-strip-item">
            {item.icon && (
              <span className="stats-strip-icon" aria-hidden="true">
                {item.icon}
              </span>
            )}
            <span>{item.label}</span>
          </span>
        </span>
      ))}
    </span>
  );
}

export function FolioPageHeader({
  onBack,
  backLabel = 'Back',
  ...props
}: PageHeaderProps & {
  onBack?: () => void;
  backLabel?: string;
}) {
  if (!onBack) return <PageHeader {...props} />;
  return (
    <div className="page-header-with-back">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="page-back-btn"
            aria-label={backLabel}
            onClick={onBack}
          >
            <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{backLabel}</TooltipContent>
      </Tooltip>
      <PageHeader {...props} />
    </div>
  );
}

export function Cover({
  album,
  index = 0,
  className = '',
  eager = false,
}: {
  album: string | null;
  index?: number;
  className?: string;
  eager?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const key = `${album}:${index}`;
  const alreadyLoaded = !!album && loadedCovers.has(key);
  const [visible, setVisible] = useState(
    () => eager || alreadyLoaded || typeof IntersectionObserver === 'undefined',
  );
  const [failed, setFailed] = useState('');
  const [loaded, setLoaded] = useState(() => (alreadyLoaded ? key : ''));
  const isLoaded = loaded === key;
  const isFailed = failed === key;

  useEffect(() => {
    if (visible || !album) return;
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const scrollRoot = node.closest('.folio-island');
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
  }, [visible, album]);

  useEffect(() => {
    const img = imgRef.current;
    if (visible && img && img.complete && img.naturalWidth > 0 && !isLoaded) {
      rememberLoadedCover(key);
      setLoaded(key);
    }
  }, [visible, key, isLoaded]);

  if (!album || isFailed) {
    return (
      <div className={`cover-media placeholder ${className}`}>
        <ImageIcon size={22} strokeWidth={1.5} aria-hidden="true" />
      </div>
    );
  }

  return (
    <div ref={hostRef} className={`cover-media ${className}`}>
      {!isLoaded && <div className="cover-placeholder" aria-hidden="true" />}
      {visible && (
        <img
          ref={imgRef}
          className={`gallery-image ${isLoaded ? 'loaded' : ''}`}
          src={thumb(album, index)}
          loading={eager || alreadyLoaded ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => {
            rememberLoadedCover(key);
            setLoaded(key);
          }}
          onError={() => setFailed(key)}
          alt=""
        />
      )}
    </div>
  );
}

export function Hint({
  label,
  children,
}: {
  label: string;
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function Loading({
  columns = 4,
  gridStyle,
}: {
  columns?: number;
  gridStyle?: CSSProperties;
} = {}) {
  const count = Math.max(4, Math.trunc(columns) * 2);
  return (
    <div
      className="model-grid skeleton-grid"
      style={gridStyle}
      role="status"
      aria-label="Loading archive"
    >
      {Array.from({ length: count }, (_, i) => (
        <LayerCard
          key={i}
          padding="none"
          className="gallery-card"
          aria-hidden="true"
        >
          <Skeleton variant="block" className="skeleton-cover" />
          <LayerCard.Body className="skeleton-body">
            <Skeleton height={15} width="72%" />
            <Skeleton height={11} width="52%" />
          </LayerCard.Body>
        </LayerCard>
      ))}
    </div>
  );
}

export function ModelSkeleton({
  containerRef,
  columns,
  gridStyle,
}: {
  containerRef?: Ref<HTMLDivElement>;
  columns?: number;
  gridStyle?: CSSProperties;
} = {}) {
  return (
    <div
      ref={containerRef}
      className="page-stack"
      role="status"
      aria-label="Loading subject"
    >
      <div className="skeleton-header">
        <Skeleton height={26} width={180} />
        <Skeleton height={14} width={120} />
      </div>
      <LayerCard className="profile-card">
        <div className="profile-layout">
          <Skeleton variant="block" className="profile-cover" />
          <div className="profile-stats">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="profile-stat">
                <Skeleton width={32} height={32} />
                <div className="profile-stat-body">
                  <Skeleton height={11} width={40} />
                  <Skeleton height={20} width={56} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </LayerCard>
      <Loading columns={columns} gridStyle={gridStyle} />
    </div>
  );
}

const SKELETON_RATIOS = ['3 / 4', '2 / 3', '4 / 5', '3 / 4', '1 / 1', '2 / 3'];

export function AlbumSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <div className="page-stack" role="status" aria-label="Loading photo set">
      <div className="skeleton-header">
        <Skeleton height={26} width={140} />
        <Skeleton height={14} width={200} />
      </div>
      <div
        className="photo-skeleton"
        style={{ '--photo-columns': columns } as React.CSSProperties}
      >
        {Array.from({ length: 12 }, (_, i) => (
          <Skeleton
            key={i}
            variant="block"
            className="photo-tile-skeleton"
            style={{ aspectRatio: SKELETON_RATIOS[i % SKELETON_RATIOS.length] }}
          />
        ))}
      </div>
    </div>
  );
}

export function CurationActions({
  kind,
  id,
  title,
  liked: initialLiked = false,
  marked: initialMarked = false,
  variant = 'ghost',
  stopPropagation = false,
  className = '',
}: {
  kind: EntityType;
  id: string;
  title: string;
  liked?: boolean;
  marked?: boolean;
  variant?: 'ghost' | 'outline';
  stopPropagation?: boolean;
  className?: string;
}) {
  const { liked, marked, toggleLike, toggleMark } = useCurationItem(
    kind,
    id,
    initialLiked,
    initialMarked,
  );
  return (
    <div
      className={`curation-actions ${className}`.trim()}
      onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
    >
      <Hint label={liked ? 'Unlike' : 'Like'}>
        <Button
          size="icon-sm"
          variant={variant}
          aria-label={liked ? `Unlike ${title}` : `Like ${title}`}
          aria-pressed={liked}
          className={
            liked
              ? 'curation-btn curation-like active'
              : 'curation-btn curation-like'
          }
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            toggleLike();
          }}
        >
          <Heart
            size={15}
            strokeWidth={1.6}
            fill={liked ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </Button>
      </Hint>
      <Hint label={marked ? 'Remove mark' : 'Mark for later'}>
        <Button
          size="icon-sm"
          variant={variant}
          aria-label={marked ? `Unmark ${title}` : `Mark ${title}`}
          aria-pressed={marked}
          className={
            marked
              ? 'curation-btn curation-mark active'
              : 'curation-btn curation-mark'
          }
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            toggleMark();
          }}
        >
          <Bookmark
            size={15}
            strokeWidth={1.6}
            fill={marked ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </Button>
      </Hint>
    </div>
  );
}

export function GalleryCard({
  id,
  title,
  subtitle,
  onSubtitleClick,
  date,
  badge,
  album,
  index = 0,
  chips,
  open,
  kind = 'album',
  video = false,
  eager = false,
  liked = false,
  marked = false,
}: {
  id: string;
  title: string;
  subtitle?: string;
  onSubtitleClick?: () => void;
  date?: string | null;
  badge?: string | null;
  album?: string | null;
  index?: number;
  chips: string[];
  open: () => void;
  kind?: 'series' | 'model' | 'album' | 'video';
  video?: boolean;
  eager?: boolean;
  liked?: boolean;
  marked?: boolean;
}) {
  return (
    <LayerCard padding="none" className={`gallery-card ${kind}-card`}>
      <LayerCard.Body className="gallery-card-body">
        <button
          type="button"
          className="card-media"
          onClick={open}
          aria-label={`Open ${title}`}
        >
          <div className="cover">
            {video ? (
              <div className="placeholder film-placeholder">
                <span className="film-play" aria-hidden="true">
                  <Play size={18} strokeWidth={1.5} fill="currentColor" />
                </span>
              </div>
            ) : (
              <Cover album={album || null} index={index} eager={eager} />
            )}
            {badge && <span className="card-index">{badge}</span>}
          </div>
        </button>
        <div className="model-info">
          <button type="button" className="card-title" onClick={open}>
            <h2>{title}</h2>
          </button>
          {subtitle &&
            (onSubtitleClick ? (
              <button
                type="button"
                className="card-subtitle card-subtitle-link"
                onClick={onSubtitleClick}
              >
                {subtitle}
              </button>
            ) : (
              <p className="card-subtitle">{subtitle}</p>
            ))}
          {date && <time className="card-date">{date}</time>}
        </div>
      </LayerCard.Body>
      <LayerCard.Footer className="gallery-card-footer">
        <span className="card-meta" title={chips.join(' · ')}>
          {chips.map((chip, i) => (
            <span key={`${chip}-${i}`} className="card-chip">
              {i > 0 && ' · '}
              {chip}
            </span>
          ))}
        </span>
        <CurationActions
          kind={kind}
          id={id}
          title={title}
          liked={liked}
          marked={marked}
        />
      </LayerCard.Footer>
    </LayerCard>
  );
}

export function Choice({
  label,
  value,
  options,
  change,
  className = '',
  size,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  change: (value: string) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <Select value={value} onValueChange={change}>
      <SelectTrigger aria-label={label} className={className} size={size}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="choice-content" collisionPadding={12}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function MultiFilter({
  label,
  placeholder,
  summaryLabel,
  searchPlaceholder = 'Filter options…',
  emptyLabel = 'No matching options',
  options,
  value,
  onChange,
  className = '',
  size,
}: {
  label: string;
  placeholder: string;
  summaryLabel: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  options: readonly MultiFilterOption[];
  value: readonly string[];
  onChange: (next: string[]) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(
    () => filterMultiOptions(options, query),
    [options, query],
  );
  const selectedSet = useMemo(() => new Set(value), [value]);
  const triggerText = useMemo(
    () =>
      formatMultiTriggerLabel(value, options, { placeholder, summaryLabel }),
    [value, options, placeholder, summaryLabel],
  );
  const hasQuery = query.trim().length > 0;
  const allVisibleSelected =
    visible.length > 0 && visible.every((opt) => selectedSet.has(opt.value));
  const anyVisibleSelected = visible.some((opt) => selectedSet.has(opt.value));

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery('');
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size === 'sm' ? 'sm' : 'md'}
          aria-label={label}
          data-active={value.length > 0 ? 'true' : undefined}
          className={`multi-filter-trigger${className ? ` ${className}` : ''}`}
        >
          <span className="multi-filter-trigger-text">{triggerText}</span>
          <ChevronDown
            size={14}
            strokeWidth={1.5}
            className="multi-filter-chevron"
            aria-hidden="true"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="multi-filter-popover"
        aria-label={label}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <div className="multi-filter-search">
          <Search
            size={14}
            strokeWidth={1.5}
            className="multi-filter-search-icon"
            aria-hidden="true"
          />
          <Input
            ref={inputRef}
            type="search"
            aria-label={`${label} keyword filter`}
            placeholder={searchPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && visible.length === 1) {
                e.preventDefault();
                onChange(toggleMultiValue(value, visible[0].value));
              }
            }}
          />
          {hasQuery && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="multi-filter-search-clear"
              aria-label="Clear filter search"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
            >
              <X size={13} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          )}
        </div>

        <div className="multi-filter-list" role="group" aria-label={label}>
          {visible.length > 0 ? (
            visible.map((option) => {
              const checked = selectedSet.has(option.value);
              return (
                <label
                  key={option.value}
                  className="multi-filter-item"
                  data-checked={checked ? 'true' : 'false'}
                >
                  <Checkbox
                    size="sm"
                    checked={checked}
                    onCheckedChange={() =>
                      onChange(toggleMultiValue(value, option.value))
                    }
                  />
                  <span className="multi-filter-label" title={option.label}>
                    {option.label}
                  </span>
                  {option.meta ? (
                    <span className="multi-filter-meta">{option.meta}</span>
                  ) : null}
                </label>
              );
            })
          ) : (
            <div className="multi-filter-empty">{emptyLabel}</div>
          )}
        </div>

        <div className="multi-filter-footer">
          <span className="multi-filter-count">
            {value.length > 0
              ? `${value.length} selected`
              : `${options.length} options`}
          </span>
          <div className="multi-filter-actions">
            {visible.length > 0 && !allVisibleSelected && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onChange(selectVisibleValues(value, visible))}
              >
                {hasQuery ? 'Select matches' : 'Select all'}
              </Button>
            )}
            {(hasQuery ? anyVisibleSelected : value.length > 0) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  onChange(clearVisibleValues(value, visible, hasQuery))
                }
              >
                {hasQuery ? 'Clear matches' : 'Clear'}
              </Button>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function SetCountFilter({
  label = 'Filter by set count',
  placeholder = 'All sets',
  value,
  onChange,
  className = '',
  size,
}: {
  label?: string;
  placeholder?: string;
  value: SetCountRange;
  onChange: (next: SetCountRange) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const [open, setOpen] = useState(false);
  const active = hasSetCountFilter(value);
  const triggerText = formatSetCountLabel(value, placeholder);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size === 'sm' ? 'sm' : 'md'}
          aria-label={label}
          data-active={active ? 'true' : undefined}
          className={`multi-filter-trigger${className ? ` ${className}` : ''}`}
        >
          <span className="multi-filter-trigger-text">{triggerText}</span>
          <ChevronDown
            size={14}
            strokeWidth={1.5}
            className="multi-filter-chevron"
            aria-hidden="true"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="set-filter-popover"
        aria-label={label}
      >
        <div className="set-filter-section">
          <span className="set-filter-heading">Photo sets</span>
          <div className="set-filter-presets" role="group" aria-label="Presets">
            {SET_COUNT_PRESETS.map((preset) => {
              const selected = isSameSetCountRange(value, preset.range);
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
              min={0}
              aria-label="Minimum sets"
              placeholder="Min"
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
              min={0}
              aria-label="Maximum sets"
              placeholder="Max"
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

export function SortControl({
  label,
  value,
  fields,
  onChange,
  className = '',
  size,
}: {
  label: string;
  value: string;
  fields: readonly SortFieldOption[];
  onChange: (next: string) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const fallback = {
    sort: fields[0]?.sort || 'albums',
    order: fields[0]?.defaultOrder || ('desc' as const),
  };
  const parsed = parseSortValue(value, fallback);
  const activeField = fields.find((f) => f.sort === parsed.sort) ?? fields[0];
  const activeSort = activeField?.sort ?? fallback.sort;
  const reversed = !!activeField && parsed.order !== activeField.defaultOrder;
  const toggleLabel =
    parsed.order === 'desc'
      ? 'Descending — switch to ascending'
      : 'Ascending — switch to descending';

  return (
    <div className={`sort-control${className ? ` ${className}` : ''}`}>
      <Choice
        label={label}
        size={size}
        className="sort-control-select"
        value={activeSort}
        change={(nextSort) => onChange(selectSortField(nextSort, fields))}
        options={fields.map((field) => ({
          value: field.sort,
          label: formatSortFieldLabel(field, activeSort, parsed.order),
        }))}
      />
      <Hint label={toggleLabel}>
        <Button
          type="button"
          variant="outline"
          size={size === 'sm' ? 'icon-sm' : 'icon'}
          className="sort-order-btn"
          aria-label={toggleLabel}
          aria-pressed={reversed}
          data-order={parsed.order}
          onClick={() => onChange(toggleSortOrder(value, fields))}
        >
          {parsed.order === 'desc' ? (
            <ArrowDownWideNarrow
              size={15}
              strokeWidth={1.6}
              aria-hidden="true"
            />
          ) : (
            <ArrowUpNarrowWide size={15} strokeWidth={1.6} aria-hidden="true" />
          )}
        </Button>
      </Hint>
    </div>
  );
}

export function AlphabetBar({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState<ScrollFadeState>({
    left: false,
    right: false,
  });

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const sync = () => {
      const next = computeScrollFade(
        el.scrollLeft,
        el.scrollWidth,
        el.clientWidth,
      );
      setFade((prev) =>
        prev.left === next.left && prev.right === next.right ? prev : next,
      );
    };
    sync();
    el.addEventListener('scroll', sync, { passive: true });
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(sync);
      ro.observe(el);
    }
    window.addEventListener('resize', sync, { passive: true });
    return () => {
      el.removeEventListener('scroll', sync);
      ro?.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, []);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 2) return;
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (
      (e.deltaY > 0 && el.scrollLeft < maxScroll - 1) ||
      (e.deltaY < 0 && el.scrollLeft > 1)
    ) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  };

  return (
    <div
      className="alphabet-wrap"
      data-fade-left={fade.left ? 'true' : undefined}
      data-fade-right={fade.right ? 'true' : undefined}
    >
      <div
        ref={trackRef}
        className="alphabet"
        role="group"
        aria-label="Filter by letter"
        onWheel={handleWheel}
      >
        <Button
          variant={!value ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={!value}
          onClick={() => onChange('')}
        >
          All
        </Button>
        {letters.map((l) => (
          <Button
            key={l}
            size="sm"
            variant={value === l ? 'secondary' : 'ghost'}
            aria-pressed={value === l}
            onClick={() => onChange(value === l ? '' : l)}
          >
            {l}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function PageBar({
  value,
  change,
  placement = 'bottom',
  compact = false,
}: {
  value: Pick<
    PageResult<unknown>,
    'page' | 'pages' | 'start' | 'end' | 'total'
  >;
  change: (page: number) => void;
  placement?: 'top' | 'bottom';
  compact?: boolean;
}) {
  if (value.pages <= 1) return null;
  const navLabel = placement === 'top' ? 'Top pagination' : 'Bottom pagination';
  return (
    <div
      className={`pagination-bar pagination-bar--${placement}${compact ? ' pagination-bar--compact' : ''}`}
      data-pagination-placement={placement}
    >
      <span aria-live="polite" className="pagination-summary">
        {compact
          ? `${value.start}–${value.end} / ${format(value.total)}`
          : `Showing ${value.start}–${value.end} of ${format(value.total)}`}
      </span>
      <Pagination
        aria-label={navLabel}
        page={value.page}
        pageCount={value.pages}
        onPageChange={change}
        showPageNumbers
        siblingCount={0}
      />
    </div>
  );
}

export const issue = (value: number | null) =>
  value === null ? '—' : `No.${String(value).padStart(3, '0')}`;

export const format = (value: number) => value.toLocaleString('en-US');
