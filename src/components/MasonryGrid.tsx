import {
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  computeMasonryPositions,
  resolveMasonryColumns,
} from '../viewmodels/masonryViewModel';

const WINDOWING_THRESHOLD = 160;
const WINDOWING_OVERSCAN_PX = 2400;

function findScrollContainer(node: HTMLElement): HTMLElement | null {
  const island = node.closest<HTMLElement>('[data-basalt-island]');
  if (!island || typeof window === 'undefined') return null;
  const overflowY = window.getComputedStyle(island).overflowY;
  return overflowY === 'auto' || overflowY === 'scroll' ? island : null;
}

/**
 * Deterministic single-layer waterfall masonry grid:
 * - Positions are computed once from container width + known item aspect ratios (zero per-card
 *   ResizeObserver feedback loops, zero reflows while images stream in from a NAS).
 * - Uses native left/top coordinates (never transform: translate3d) to prevent compositor flicker.
 * - Enables viewport windowing (>160 items, 2400px overscan) to keep huge albums smooth.
 */
export function MasonryGrid<T>({
  items,
  columns,
  gapPx = 12,
  minCardWidth = 170,
  getKey,
  getHeight,
  renderItem,
  className = '',
}: {
  readonly items: readonly T[];
  readonly columns: number;
  readonly gapPx?: number;
  readonly minCardWidth?: number;
  readonly getKey: (item: T, index: number) => string;
  readonly getHeight: (item: T, index: number, colWidth: number) => number;
  readonly renderItem: (item: T, index: number) => ReactNode;
  readonly className?: string;
}) {
  const hasItems = items.length > 0;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [visibleRange, setVisibleRange] = useState<{
    top: number;
    bottom: number;
  } | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!hasItems) {
      setContainerWidth(0);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(
        el.clientWidth || el.getBoundingClientRect().width,
      );
      // Ignore tiny 1px subpixel jitter when scrollbars appear/disappear.
      setContainerWidth((prev) => (Math.abs(prev - next) <= 1 ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasItems]);

  const keys = useMemo(
    () => items.map((item, idx) => getKey(item, idx)),
    [getKey, items],
  );
  const cols = resolveMasonryColumns(
    containerWidth,
    columns,
    minCardWidth,
    gapPx,
  );
  const useAbsolute = containerWidth > 0 && items.length > 0;
  const useWindowing = useAbsolute && items.length > WINDOWING_THRESHOLD;

  useLayoutEffect(() => {
    if (!useWindowing) {
      setVisibleRange(null);
      return;
    }
    const container = containerRef.current;
    if (!container || typeof window === 'undefined') return;
    const scrollRoot = findScrollContainer(container);
    let rafId: number | null = null;

    const computeWindow = () => {
      rafId = null;
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vpTop = scrollRoot ? scrollRoot.getBoundingClientRect().top : 0;
      const vpBottom = scrollRoot
        ? scrollRoot.getBoundingClientRect().bottom
        : window.innerHeight;
      const relTop = vpTop - rect.top - WINDOWING_OVERSCAN_PX;
      const relBottom = vpBottom - rect.top + WINDOWING_OVERSCAN_PX;
      const qTop = Math.floor(relTop / 240) * 240;
      const qBottom = Math.ceil(relBottom / 240) * 240;
      setVisibleRange((prev) =>
        prev && prev.top === qTop && prev.bottom === qBottom
          ? prev
          : { top: qTop, bottom: qBottom },
      );
    };
    const schedule = () => {
      if (rafId === null) rafId = window.requestAnimationFrame(computeWindow);
    };
    computeWindow();
    const target: HTMLElement | Window = scrollRoot ?? window;
    target.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      target.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [useWindowing, containerWidth]);

  const layout = useMemo(() => {
    if (!useAbsolute) return null;
    return computeMasonryPositions(
      items.length,
      cols,
      containerWidth,
      gapPx,
      (idx, colWidth) => getHeight(items[idx], idx, colWidth),
    );
  }, [useAbsolute, items, cols, containerWidth, gapPx, getHeight]);

  const handleFocusCapture = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      setFocusedKey(
        target?.closest<HTMLElement>('[data-masonry-key]')?.dataset
          .masonryKey ?? null,
      );
    },
    [],
  );

  const handleBlurCapture = useCallback((event: FocusEvent<HTMLDivElement>) => {
    const related =
      event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (!related || !containerRef.current?.contains(related)) {
      setFocusedKey(null);
    }
  }, []);

  if (!hasItems) return null;

  return (
    <div
      ref={containerRef}
      className={`masonry-grid ${className}`}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      style={
        layout
          ? { position: 'relative', height: `${layout.totalHeight}px` }
          : {
              display: 'grid',
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gap: `${gapPx}px`,
            }
      }
    >
      {items.map((item, idx) => {
        const key = keys[idx];
        const placement = layout?.placements[idx];
        const height = placement
          ? getHeight(item, idx, placement.width)
          : undefined;
        if (
          useWindowing &&
          visibleRange &&
          placement &&
          height !== undefined &&
          key !== focusedKey
        ) {
          if (
            placement.y + height < visibleRange.top ||
            placement.y > visibleRange.bottom
          ) {
            return null;
          }
        }
        const style: CSSProperties | undefined = placement
          ? {
              position: 'absolute',
              left: `${placement.x}px`,
              top: `${placement.y}px`,
              width: `${placement.width}px`,
              height: `${height}px`,
            }
          : undefined;
        return (
          <div
            key={key}
            data-masonry-key={key}
            style={style}
            className="masonry-cell"
          >
            {renderItem(item, idx)}
          </div>
        );
      })}
    </div>
  );
}
