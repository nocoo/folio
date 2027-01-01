import {
  type CSSProperties,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type GridKind,
  PAGE_SIZE,
  alignPageSize,
  resolveGridColumns,
} from '../viewmodels';

const RESIZE_DEBOUNCE_MS = 120;

export type GridPaginationState = {
  ref: (node: HTMLElement | null) => void;
  columns: number;
  pageSize: number;
  ready: boolean;
  gridStyle: CSSProperties | undefined;
};

export function useGridPagination(
  kind: GridKind = 'gallery',
  options?: {
    initialPageSize?: number;
    onPageSizeChange?: (previousPageSize: number, nextPageSize: number) => void;
  },
): GridPaginationState {
  const initialPageSize = options?.initialPageSize;
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [columns, setColumns] = useState(5);
  const [measured, setMeasured] = useState(false);
  const [ready, setReady] = useState(false);
  const [pageSize, setPageSize] = useState(() => initialPageSize ?? PAGE_SIZE);

  const hasInitialPageSizeRef = useRef(initialPageSize !== undefined);
  const hasMountedRef = useRef(false);
  const prevKindRef = useRef(kind);
  const committedPageSizeRef = useRef(pageSize);
  const lastWidthRef = useRef(-1);
  const lastViewportRef = useRef(-1);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPageSizeChangeRef = useRef(options?.onPageSizeChange);
  onPageSizeChangeRef.current = options?.onPageSizeChange;

  const ref = useCallback((el: HTMLElement | null) => {
    setNode((prev) => (prev === el ? prev : el));
  }, []);

  useLayoutEffect(() => {
    if (!node) return;

    const clearTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const apply = (immediate: boolean, notifyResize: boolean) => {
      const width = Math.round(
        node.clientWidth || node.getBoundingClientRect().width,
      );
      const viewport =
        typeof window !== 'undefined' ? Math.round(window.innerWidth) : 0;

      if (!immediate && width <= 0) return;

      if (
        !immediate &&
        lastWidthRef.current > 0 &&
        Math.abs(width - lastWidthRef.current) <= 1 &&
        viewport === lastViewportRef.current
      ) {
        return;
      }

      lastWidthRef.current = width;
      lastViewportRef.current = viewport;

      const nextCols = resolveGridColumns(width, viewport, kind);
      const nextSize = alignPageSize(nextCols);

      setColumns(nextCols);
      setMeasured(width > 0);
      setReady(true);

      clearTimer();

      if (immediate) {
        const prevSize = committedPageSizeRef.current;
        committedPageSizeRef.current = nextSize;
        setPageSize(nextSize);
        if (notifyResize && prevSize !== nextSize) {
          onPageSizeChangeRef.current?.(prevSize, nextSize);
        }
      } else if (committedPageSizeRef.current !== nextSize) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          const prevSize = committedPageSizeRef.current;
          if (prevSize === nextSize) return;
          committedPageSizeRef.current = nextSize;
          setPageSize(nextSize);
          onPageSizeChangeRef.current?.(prevSize, nextSize);
        }, RESIZE_DEBOUNCE_MS);
      }
    };

    const isInitial = !hasMountedRef.current;
    const kindChanged = prevKindRef.current !== kind;
    hasMountedRef.current = true;
    prevKindRef.current = kind;

    if (isInitial) {
      apply(true, hasInitialPageSizeRef.current);
    } else if (kindChanged) {
      apply(true, false);
    } else {
      apply(false, true);
    }

    const handleResize = () => apply(false, true);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize);
      observer.observe(node);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleResize);
    }

    return () => {
      clearTimer();
      observer?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleResize);
      }
    };
  }, [node, kind]);

  const gridStyle = useMemo<CSSProperties | undefined>(
    () =>
      measured
        ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }
        : undefined,
    [measured, columns],
  );

  return { ref, columns, pageSize, ready, gridStyle };
}
