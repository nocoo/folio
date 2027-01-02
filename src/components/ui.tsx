import {
  type CSSProperties,
  type ReactNode,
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
import type { PageHeaderProps } from '@nocoo/basalt/components/page-header';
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
  StickyNote,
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

export function hasLoadedCover(key: string) {
  return loadedCovers.has(key);
}

export function rememberLoadedCover(key: string) {
  if (loadedCovers.has(key)) return;
  loadedCovers.add(key);
  if (loadedCovers.size > MAX_LOADED_COVERS) {
    const oldest = loadedCovers.values().next().value;
    if (oldest !== undefined) loadedCovers.delete(oldest);
  }
}

export type StatStripItem = {
  key: string;
  icon?: ReactNode;
  label: string;
  title?: string;
  value?: string;
  core?: boolean;
  wide?: boolean;
};

export function StatsStrip({
  items,
  maxInline = 3,
  popoverTitle,
  popoverMeta,
}: {
  items: readonly StatStripItem[];
  maxInline?: number;
  popoverTitle?: string;
  popoverMeta?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  const coreItems = useMemo(() => {
    if (!items.length) return [];
    const flagged = items.filter((item) => item.core);
    return (flagged.length > 0 ? flagged : items).slice(
      0,
      Math.max(1, maxInline),
    );
  }, [items, maxInline]);

  if (!items.length) return null;

  const extraCount = Math.max(0, items.length - coreItems.length);
  const hasPopover = extraCount > 0 || Boolean(popoverMeta);

  const inlineText = (item: StatStripItem) => {
    if (item.title || !item.value) return item.label;
    return item.label.toLowerCase() === 'size'
      ? item.value
      : `${item.value} ${item.label.toLowerCase()}`;
  };

  const renderInlineEntries = () =>
    coreItems.map((item, i) => (
      <span key={item.key} className="stats-strip-entry">
        {i > 0 && <i aria-hidden="true">·</i>}
        <span className="stats-strip-item">
          {item.icon && (
            <span className="stats-strip-icon" aria-hidden="true">
              {item.icon}
            </span>
          )}
          <span className="stats-strip-label">{inlineText(item)}</span>
        </span>
      </span>
    ));

  if (!hasPopover) {
    return (
      <span className="stats-strip stats-strip-static">
        {renderInlineEntries()}
      </span>
    );
  }

  const triggerLabel = popoverTitle
    ? `${popoverTitle} (${items.length} details)`
    : `View all ${items.length} details`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="stats-strip stats-strip-trigger"
          aria-label={triggerLabel}
          data-extra-count={extraCount}
        >
          <span className="stats-strip-core">{renderInlineEntries()}</span>
          <span className="stats-strip-more" aria-hidden="true">
            {extraCount > 0 ? `+${extraCount}` : 'Info'}
            <ChevronDown
              size={12}
              strokeWidth={1.8}
              className="stats-strip-chevron"
            />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        collisionPadding={12}
        className="stats-popover"
        aria-label={popoverTitle || 'Overview details'}
      >
        <div className="stats-popover-head">
          <span className="stats-popover-title">
            {popoverTitle || 'Overview'}
          </span>
          <span className="stats-popover-count">
            {items.length} {items.length === 1 ? 'metric' : 'metrics'}
          </span>
        </div>
        <dl className="stats-popover-grid">
          {items.map((item) => (
            <div
              key={item.key}
              className={`stats-popover-cell${item.wide ? ' wide' : ''}`}
            >
              {item.icon && (
                <span className="stats-popover-icon" aria-hidden="true">
                  {item.icon}
                </span>
              )}
              <div className="stats-popover-body">
                {item.title || item.value ? (
                  <>
                    <dt className="stats-popover-label">
                      {item.title ?? item.label}
                    </dt>
                    <dd className="stats-popover-value">
                      {item.value ?? item.label}
                    </dd>
                  </>
                ) : (
                  <dd className="stats-popover-value stats-popover-value-solo">
                    {item.label}
                  </dd>
                )}
              </div>
            </div>
          ))}
        </dl>
        {popoverMeta && <div className="stats-popover-meta">{popoverMeta}</div>}
      </PopoverContent>
    </Popover>
  );
}

export type FolioPageHeaderProps = Omit<PageHeaderProps, 'title'> & {
  title: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  stats?: readonly StatStripItem[];
  statsLoading?: boolean;
  statsTitle?: string;
  statsMeta?: ReactNode;
  maxInlineStats?: number;
};

export function FolioPageHeader({
  title,
  description,
  actions,
  filters,
  className = '',
  onBack,
  backLabel = 'Back',
  stats,
  statsLoading = false,
  statsTitle,
  statsMeta,
  maxInlineStats = 3,
}: FolioPageHeaderProps) {
  const computedStatsTitle =
    statsTitle ||
    (typeof title === 'string' ? `${title} overview` : 'Overview');

  return (
    <header
      data-slot="page-header"
      data-size="md"
      className={`basalt-ui folio-page-header${className ? ` ${className}` : ''}`}
    >
      <div className="folio-header-row">
        <div className="folio-header-title-group">
          {onBack && (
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
                  <ArrowLeft size={17} strokeWidth={1.75} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{backLabel}</TooltipContent>
            </Tooltip>
          )}
          <h1 className="folio-header-title">{title}</h1>
        </div>
        {statsLoading ? (
          <div className="folio-header-stats">
            <Skeleton
              height={26}
              width={186}
              className="folio-header-stats-skeleton"
            />
          </div>
        ) : stats && stats.length > 0 ? (
          <div className="folio-header-stats">
            <StatsStrip
              items={stats}
              maxInline={maxInlineStats}
              popoverTitle={computedStatsTitle}
              popoverMeta={statsMeta}
            />
          </div>
        ) : null}
        {actions ? <div className="folio-header-actions">{actions}</div> : null}
      </div>
      {description ? (
        <div className="folio-header-desc">{description}</div>
      ) : null}
      {filters ? <div className="folio-header-filters">{filters}</div> : null}
    </header>
  );
}

export function HorizontalScrollStrip({
  children,
  className = '',
  trackClassName = '',
  role,
  ariaLabel,
  syncKey,
}: {
  children: ReactNode;
  className?: string;
  trackClassName?: string;
  role?: string;
  ariaLabel?: string;
  syncKey?: string | number;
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
    let mo: MutationObserver | undefined;
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(sync);
      mo.observe(el, { childList: true, subtree: false });
    }
    window.addEventListener('resize', sync, { passive: true });
    return () => {
      el.removeEventListener('scroll', sync);
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, [syncKey]);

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
      className={`scroll-strip-wrap${className ? ` ${className}` : ''}`}
      data-fade-left={fade.left ? 'true' : undefined}
      data-fade-right={fade.right ? 'true' : undefined}
    >
      <div
        ref={trackRef}
        className={`scroll-strip-track${trackClassName ? ` ${trackClassName}` : ''}`}
        role={role}
        aria-label={ariaLabel}
        onWheel={handleWheel}
      >
        {children}
      </div>
    </div>
  );
}

export function findIslandScrollRoot(node: HTMLElement): HTMLElement | null {
  const island = node.closest<HTMLElement>('[data-basalt-island]');
  if (!island || typeof window === 'undefined') return null;
  const overflowY = window.getComputedStyle(island).overflowY;
  return overflowY === 'auto' || overflowY === 'scroll' ? island : null;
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

export type LoadingVariant =
  'gallery' | 'cinema' | 'book' | 'timeline_event' | 'photo';

export function Loading({
  columns = 4,
  gridStyle,
  variant = 'gallery',
  rows = 2,
  showYearHeader = false,
}: {
  columns?: number;
  gridStyle?: CSSProperties;
  variant?: LoadingVariant;
  rows?: number;
  showYearHeader?: boolean;
} = {}) {
  const safeCols = Math.max(2, Math.trunc(columns) || 4);
  const count = Math.max(4, safeCols * Math.max(1, rows));

  if (variant === 'cinema') {
    return (
      <div
        className="model-grid cinema-grid skeleton-grid"
        style={gridStyle}
        role="status"
        aria-label="Loading cinema library"
      >
        {Array.from({ length: count }, (_, i) => (
          <LayerCard
            key={i}
            padding="none"
            className="gallery-card cinema-card"
            aria-hidden="true"
          >
            <Skeleton variant="block" className="skeleton-cover-poster" />
            <LayerCard.Footer className="cinema-card-footer">
              <Skeleton height={12} width="46%" />
              <Skeleton height={11} width={44} />
            </LayerCard.Footer>
          </LayerCard>
        ))}
      </div>
    );
  }

  if (variant === 'book') {
    return (
      <div
        className="books-grid skeleton-grid"
        style={gridStyle}
        role="status"
        aria-label="Loading books"
      >
        {Array.from({ length: count }, (_, i) => (
          <LayerCard
            key={i}
            padding="none"
            className="gallery-card"
            aria-hidden="true"
          >
            <LayerCard.Body className="gallery-card-body">
              <Skeleton variant="block" className="skeleton-cover" />
              <div className="model-info skeleton-info">
                <Skeleton height={14} width="70%" />
                <Skeleton height={11} width="48%" />
              </div>
            </LayerCard.Body>
            <LayerCard.Footer className="gallery-card-footer">
              <Skeleton height={11} width="40%" />
            </LayerCard.Footer>
          </LayerCard>
        ))}
      </div>
    );
  }

  if (variant === 'timeline_event') {
    const grid = (
      <div
        className="timeline-event-grid skeleton-grid"
        role={showYearHeader ? undefined : 'status'}
        aria-label={showYearHeader ? undefined : 'Loading timeline events'}
      >
        {Array.from({ length: Math.max(4, safeCols * 2) }, (_, i) => (
          <LayerCard
            key={i}
            padding="none"
            className="gallery-card timeline-event-card"
            aria-hidden="true"
          >
            <LayerCard.Body className="gallery-card-body">
              <Skeleton variant="block" className="skeleton-cover-landscape" />
              <div className="model-info skeleton-info">
                <Skeleton height={15} width="68%" />
              </div>
            </LayerCard.Body>
            <LayerCard.Footer className="gallery-card-footer">
              <Skeleton height={11} width="54%" />
            </LayerCard.Footer>
          </LayerCard>
        ))}
      </div>
    );

    if (!showYearHeader) return grid;

    return (
      <div
        className="timeline-year-sections"
        role="status"
        aria-label="Loading timeline events"
      >
        <section className="timeline-year-section">
          <div className="timeline-year-heading" aria-hidden="true">
            <Skeleton height={22} width={58} />
            <Skeleton height={13} width={150} />
            <span className="timeline-year-heading-rule" />
          </div>
          {grid}
        </section>
      </div>
    );
  }

  if (variant === 'photo') {
    return (
      <div
        className="curated-photo-grid skeleton-grid"
        style={gridStyle}
        role="status"
        aria-label="Loading photos"
      >
        {Array.from({ length: count }, (_, i) => (
          <Skeleton
            key={i}
            variant="block"
            className="curated-photo-card skeleton-photo-card"
            aria-hidden="true"
          />
        ))}
      </div>
    );
  }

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
          <LayerCard.Body className="gallery-card-body">
            <Skeleton variant="block" className="skeleton-cover" />
            <div className="model-info skeleton-info">
              <Skeleton height={15} width="72%" />
            </div>
          </LayerCard.Body>
          <LayerCard.Footer className="gallery-card-footer">
            <Skeleton height={11} width="52%" />
          </LayerCard.Footer>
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
      <div className="skeleton-header" aria-hidden="true">
        <div className="skeleton-title-row">
          <Skeleton width={28} height={28} />
          <Skeleton height={24} width={164} />
          <Skeleton
            height={26}
            width={160}
            className="folio-header-stats-skeleton"
          />
        </div>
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
      <div className="tabs-toolbar" aria-hidden="true">
        <div className="skeleton-pill-row">
          <Skeleton height={32} width={104} />
          <Skeleton height={32} width={88} />
        </div>
      </div>
      <Loading variant="gallery" columns={columns} gridStyle={gridStyle} />
    </div>
  );
}

export function CinemaTitleSkeleton() {
  return (
    <div
      className="page-stack cinema-detail-page"
      role="status"
      aria-label="Loading cinema title"
    >
      <div className="cinema-detail-topbar" aria-hidden="true">
        <Skeleton height={28} width={76} />
        <Skeleton height={12} width={64} />
      </div>

      <LayerCard padding="none" className="cinema-hero" aria-hidden="true">
        <div className="cinema-hero-inner">
          <div className="cinema-hero-poster-col">
            <Skeleton variant="block" className="skeleton-cover-poster" />
          </div>
          <div className="cinema-hero-meta-col">
            <div className="skeleton-pill-row">
              <Skeleton height={18} width={54} />
              <Skeleton height={18} width={44} />
              <Skeleton height={20} width={72} />
              <Skeleton height={20} width={42} />
            </div>
            <Skeleton height={34} width="58%" />
            <Skeleton height={14} width="34%" />
            <div className="cinema-hero-cta">
              <Skeleton height={36} width={112} />
              <Skeleton height={36} width={36} />
              <Skeleton height={36} width={36} />
              <Skeleton height={32} width={96} />
            </div>
            <div className="skeleton-text-lines">
              <Skeleton height={13} width="92%" />
              <Skeleton height={13} width="76%" />
            </div>
            <div className="cinema-hero-stats">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="cinema-hero-stat">
                  <Skeleton width={28} height={28} />
                  <div className="cinema-hero-stat-body">
                    <Skeleton height={10} width={40} />
                    <Skeleton height={13} width={52} />
                  </div>
                </div>
              ))}
            </div>
            <div className="skeleton-pill-row">
              <Skeleton height={22} width={56} />
              <Skeleton height={22} width={52} />
              <Skeleton height={22} width={64} />
            </div>
          </div>
        </div>
      </LayerCard>

      <div className="tabs-toolbar cinema-seasons-bar" aria-hidden="true">
        <div className="skeleton-pill-row">
          <Skeleton height={32} width={112} />
          <Skeleton height={32} width={104} />
        </div>
      </div>

      <div className="cinema-episode-grid skeleton-grid" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <LayerCard key={i} padding="none" className="cinema-ep-card">
            <Skeleton variant="block" className="skeleton-ep-thumb" />
            <div className="cinema-ep-body">
              <div className="cinema-ep-head">
                <Skeleton height={11} width="46%" />
                <Skeleton height={16} width="72%" />
                <Skeleton height={11} width="84%" />
              </div>
              <div className="skeleton-pill-row">
                <Skeleton height={20} width={42} />
                <Skeleton height={20} width={52} />
                <Skeleton height={20} width={64} />
              </div>
              <div className="cinema-ep-actions">
                <Skeleton height={30} width={68} />
                <Skeleton height={30} width={88} />
              </div>
            </div>
          </LayerCard>
        ))}
      </div>
    </div>
  );
}

const PORTRAIT_MASONRY_RATIOS = [
  ['3 / 4', '2 / 3', '4 / 5'],
  ['2 / 3', '4 / 5', '3 / 4'],
  ['4 / 5', '3 / 4', '2 / 3'],
  ['3 / 4', '3 / 4', '2 / 3'],
  ['2 / 3', '3 / 4', '4 / 5'],
  ['4 / 5', '2 / 3', '3 / 4'],
];

const MIXED_MASONRY_RATIOS = [
  ['3 / 2', '3 / 4', '4 / 3'],
  ['3 / 4', '4 / 3', '3 / 2'],
  ['4 / 3', '2 / 3', '16 / 10'],
  ['4 / 5', '3 / 2', '3 / 4'],
  ['16 / 10', '3 / 4', '4 / 3'],
  ['2 / 3', '3 / 2', '4 / 5'],
];

export function MasonrySkeleton({
  columns = 4,
  preset = 'portrait',
  showHeader = false,
  showFilters = false,
}: {
  columns?: number;
  preset?: 'portrait' | 'mixed';
  showHeader?: boolean;
  showFilters?: boolean;
}) {
  const colCount = Math.min(6, Math.max(2, Math.trunc(columns) || 4));
  const patterns =
    preset === 'mixed' ? MIXED_MASONRY_RATIOS : PORTRAIT_MASONRY_RATIOS;

  const grid = (
    <div
      className="photo-skeleton"
      style={{ '--photo-columns': colCount } as React.CSSProperties}
      role={showHeader ? undefined : 'status'}
      aria-label={
        showHeader
          ? undefined
          : preset === 'mixed'
            ? 'Loading timeline'
            : 'Loading photos'
      }
    >
      {Array.from({ length: colCount }, (_, colIdx) => {
        const colRatios = patterns[colIdx % patterns.length];
        return (
          <div key={colIdx} className="photo-skeleton-col" aria-hidden="true">
            {colRatios.map((ratio, tileIdx) => (
              <Skeleton
                key={tileIdx}
                variant="block"
                className="photo-tile-skeleton"
                style={{ aspectRatio: ratio }}
              />
            ))}
          </div>
        );
      })}
    </div>
  );

  if (!showHeader) return grid;

  return (
    <div
      className="page-stack"
      role="status"
      aria-label={
        preset === 'mixed' ? 'Loading timeline event' : 'Loading photo set'
      }
    >
      <div className="skeleton-header" aria-hidden="true">
        <div className="skeleton-header-bar">
          <div className="skeleton-title-row">
            <Skeleton width={28} height={28} />
            <Skeleton height={24} width={164} />
            <Skeleton
              height={26}
              width={184}
              className="folio-header-stats-skeleton"
            />
          </div>
          <div className="skeleton-pill-row">
            <Skeleton height={30} width={30} />
            <Skeleton height={30} width={30} />
            <Skeleton height={30} width={88} />
          </div>
        </div>
        {showFilters && (
          <div className="skeleton-pill-row">
            <Skeleton height={30} width={104} />
            <Skeleton height={30} width={82} />
            <Skeleton height={30} width={82} />
          </div>
        )}
      </div>
      {grid}
    </div>
  );
}

export function AlbumSkeleton({ columns = 4 }: { columns?: number }) {
  return <MasonrySkeleton columns={columns} preset="portrait" showHeader />;
}

export function SettingsSkeleton() {
  return (
    <div
      className="page-stack settings-stack"
      role="status"
      aria-label="Loading settings"
    >
      <div className="skeleton-header" aria-hidden="true">
        <Skeleton height={28} width={120} />
      </div>
      {Array.from({ length: 3 }, (_, i) => (
        <LayerCard key={i} aria-hidden="true">
          <LayerCard.Header divided>
            <Skeleton height={18} width={160 + i * 32} />
          </LayerCard.Header>
          <LayerCard.Body className="settings-body">
            <Skeleton height={36} width="100%" />
            <Skeleton height={36} width="100%" />
          </LayerCard.Body>
        </LayerCard>
      ))}
    </div>
  );
}

export function CurationActions({
  kind,
  id,
  title,
  liked: initialLiked = false,
  marked: initialMarked = false,
  note: initialNote = null,
  variant = 'ghost',
  stopPropagation = false,
  className = '',
}: {
  kind: EntityType;
  id: string;
  title: string;
  liked?: boolean;
  marked?: boolean;
  note?: string | null;
  variant?: 'ghost' | 'outline';
  stopPropagation?: boolean;
  className?: string;
}) {
  const { liked, marked, note, toggleLike, toggleMark, saveNote } =
    useCurationItem(kind, id, initialLiked, initialMarked, initialNote);
  const [noteOpen, setNoteOpen] = useState(false);
  const [draft, setDraft] = useState(note ?? '');
  const [savingNote, setSavingNote] = useState(false);

  const openNoteEditor = (open: boolean) => {
    setNoteOpen(open);
    if (open) setDraft(note ?? '');
  };

  const commitNote = async (value: string | null) => {
    setSavingNote(true);
    try {
      await saveNote(value);
      setNoteOpen(false);
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div
      className={`curation-actions ${className}`.trim()}
      onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
    >
      <Hint label={liked ? 'Remove from Favorites' : 'Add to Favorites'}>
        <Button
          size="icon-sm"
          variant={variant}
          aria-label={
            liked
              ? `Remove ${title} from Favorites`
              : `Add ${title} to Favorites`
          }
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
      <Hint label={marked ? 'Remove Bookmark' : 'Bookmark for later'}>
        <Button
          size="icon-sm"
          variant={variant}
          aria-label={
            marked ? `Remove Bookmark for ${title}` : `Bookmark ${title}`
          }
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
      {marked && (
        <Popover open={noteOpen} onOpenChange={openNoteEditor}>
          <PopoverTrigger asChild>
            <Button
              size="icon-sm"
              variant={variant}
              aria-label={
                note
                  ? `Edit bookmark note for ${title}`
                  : `Add bookmark note for ${title}`
              }
              title={note || 'Add bookmark note'}
              className={
                note
                  ? 'curation-btn curation-note active'
                  : 'curation-btn curation-note'
              }
              onClick={(e) => {
                if (stopPropagation) e.stopPropagation();
              }}
            >
              <StickyNote size={14} strokeWidth={1.6} aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={6}
            className="curation-note-popover"
            onClick={(e) => e.stopPropagation()}
          >
            <form
              className="curation-note-form"
              onSubmit={(e) => {
                e.preventDefault();
                void commitNote(draft);
              }}
            >
              <label
                className="curation-note-label"
                htmlFor={`note-${kind}-${id}`}
              >
                Bookmark note
              </label>
              <Input
                id={`note-${kind}-${id}`}
                size="sm"
                placeholder="Add a short reminder…"
                value={draft}
                maxLength={240}
                onChange={(e) => setDraft(e.target.value)}
              />
              <div className="curation-note-actions">
                {note && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={savingNote}
                    onClick={() => void commitNote(null)}
                  >
                    Clear
                  </Button>
                )}
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  loading={savingNote}
                >
                  Save
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      )}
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
  note = null,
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
  note?: string | null;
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
          {note && (
            <p className="card-bookmark-note" title={note}>
              <StickyNote size={11} strokeWidth={1.6} aria-hidden="true" />
              <span>{note}</span>
            </p>
          )}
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
          note={note}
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
      <SelectTrigger
        aria-label={label}
        className={
          className
            ? `folio-select-trigger ${className}`
            : 'folio-select-trigger'
        }
        size={size}
      >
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
  return (
    <HorizontalScrollStrip
      className="alphabet-wrap"
      trackClassName="alphabet"
      role="group"
      ariaLabel="Filter by letter"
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
    </HorizontalScrollStrip>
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
        className="pagination-nav"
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
