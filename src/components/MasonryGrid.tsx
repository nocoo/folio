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

function MasonryCell({
  itemKey,
  style,
  registerNode,
  children,
}: {
  readonly itemKey: string;
  readonly style: CSSProperties | undefined;
  readonly registerNode: (key: string, node: HTMLDivElement | null) => void;
  readonly children: ReactNode;
}) {
  const refCallback = useCallback(
    (node: HTMLDivElement | null) => {
      registerNode(itemKey, node);
    },
    [itemKey, registerNode],
  );
  return (
    <div
      data-masonry-key={itemKey}
      ref={refCallback}
      style={style}
      className="masonry-cell"
    >
      {children}
    </div>
  );
}

/**
 * Single-layer DOM waterfall masonry grid (adapted from nocoo/picky):
 * - Uses native left/top coordinates (never transform: translate3d) so image decoding and text stay
 *   crisp with zero compositor flicker.
 * - Observes actual container width and card heights via ResizeObserver so natural portrait,
 *   landscape, and square ratios flow cleanly without cropping.
 * - Enables viewport windowing (>160 items, 2400px overscan) to keep huge albums smooth.
 */
export function MasonryGrid<T>({
  items,
  columns,
  gapPx = 12,
  minCardWidth = 170,
  getKey,
  estimateHeight,
  renderItem,
  className = '',
}: {
  readonly items: readonly T[];
  readonly columns: number;
  readonly gapPx?: number;
  readonly minCardWidth?: number;
  readonly getKey: (item: T, index: number) => string;
  readonly estimateHeight: (item: T, index: number, colWidth: number) => number;
  readonly renderItem: (item: T, index: number) => ReactNode;
  readonly className?: string;
}) {
  const hasItems = items.length > 0;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const containerWidthRef = useRef<number>(0);
  const itemElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const itemObserverRef = useRef<ResizeObserver | null>(null);

  const [containerWidth, setContainerWidth] = useState(0);
  const [measuredHeights, setMeasuredHeights] = useState<
    Record<string, number>
  >({});
  const [visibleRange, setVisibleRange] = useState<{
    top: number;
    bottom: number;
  } | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  containerWidthRef.current = containerWidth;

  useLayoutEffect(() => {
    if (!hasItems) {
      containerWidthRef.current = 0;
      setContainerWidth(0);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(
        el.getBoundingClientRect().width || el.clientWidth,
      );
      containerWidthRef.current = next;
      setContainerWidth((prev) => (prev === next ? prev : next));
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

  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      if (containerWidthRef.current <= 0) return;
      setMeasuredHeights((prev) => {
        let changed = false;
        let next = prev;
        for (const entry of entries) {
          const target = entry.target as HTMLElement;
          const key = target.dataset.masonryKey;
          if (!key) continue;
          const h = Math.ceil(target.getBoundingClientRect().height);
          if (h > 0 && prev[key] !== h) {
            if (!changed) {
              next = { ...prev };
              changed = true;
            }
            next[key] = h;
          }
        }
        return changed ? next : prev;
      });
    });
    itemObserverRef.current = observer;
    for (const el of itemElementsRef.current.values()) observer.observe(el);
    return () => {
      observer.disconnect();
      itemObserverRef.current = null;
    };
  }, []);

  const registerNode = useCallback(
    (key: string, node: HTMLDivElement | null) => {
      const prev = itemElementsRef.current.get(key);
      if (prev && prev !== node) {
        itemObserverRef.current?.unobserve(prev);
        itemElementsRef.current.delete(key);
      }
      if (node) {
        itemElementsRef.current.set(key, node);
        itemObserverRef.current?.observe(node);
        if (containerWidthRef.current > 0) {
          const h = Math.ceil(node.getBoundingClientRect().height);
          if (h > 0) {
            setMeasuredHeights((p) => (p[key] === h ? p : { ...p, [key]: h }));
          }
        }
      }
    },
    [],
  );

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
      (idx, colWidth) => {
        const key = keys[idx];
        const measured = key ? measuredHeights[key] : undefined;
        if (measured && measured > 0) return measured;
        return estimateHeight(items[idx], idx, colWidth);
      },
    );
  }, [
    useAbsolute,
    items,
    cols,
    containerWidth,
    gapPx,
    keys,
    measuredHeights,
    estimateHeight,
  ]);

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
        if (useWindowing && visibleRange && placement && key !== focusedKey) {
          const estH =
            measuredHeights[key] ?? estimateHeight(item, idx, placement.width);
          if (
            placement.y + estH < visibleRange.top ||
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
            }
          : undefined;
        return (
          <MasonryCell
            key={key}
            itemKey={key}
            style={style}
            registerNode={registerNode}
          >
            {renderItem(item, idx)}
          </MasonryCell>
        );
      })}
    </div>
  );
}
