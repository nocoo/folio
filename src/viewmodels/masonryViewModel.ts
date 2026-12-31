export const MIN_MASONRY_ASPECT = 0.42;
export const MAX_MASONRY_ASPECT = 2.4;

export interface MasonryPlacement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly column: number;
}

export function computeMasonryAspect(
  pixelWidth: number | null | undefined,
  pixelHeight: number | null | undefined,
  fallback = 3 / 4,
): number {
  if (
    typeof pixelWidth === 'number' &&
    typeof pixelHeight === 'number' &&
    pixelWidth > 0 &&
    pixelHeight > 0
  ) {
    return Math.min(
      MAX_MASONRY_ASPECT,
      Math.max(MIN_MASONRY_ASPECT, pixelWidth / pixelHeight),
    );
  }
  return fallback;
}

export function resolveMasonryColumns(
  containerWidth: number,
  preferredCols: number,
  minCardWidth = 170,
  gapPx = 12,
): number {
  const safePreferred = Math.max(
    1,
    Math.min(8, Math.trunc(preferredCols) || 4),
  );
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return safePreferred;
  }
  if (containerWidth < 480) return Math.min(2, safePreferred);
  const maxFit = Math.max(
    2,
    Math.floor((containerWidth + gapPx) / (minCardWidth + gapPx)),
  );
  return Math.max(2, Math.min(safePreferred, maxFit));
}

export function computeMasonryPositions(
  itemCount: number,
  columnCount: number,
  containerWidth: number,
  gapPx: number,
  getHeight: (index: number, colWidth: number) => number,
): {
  readonly placements: readonly MasonryPlacement[];
  readonly totalHeight: number;
} {
  const safeCols = Math.max(1, columnCount);
  const colWidth = Math.max(
    1,
    (containerWidth - gapPx * (safeCols - 1)) / safeCols,
  );
  const colHeights = new Array<number>(safeCols).fill(0);
  const placements: MasonryPlacement[] = [];

  for (let i = 0; i < itemCount; i += 1) {
    let shortestCol = 0;
    let shortestY = colHeights[0] ?? 0;
    for (let c = 1; c < safeCols; c += 1) {
      const h = colHeights[c] ?? 0;
      if (h < shortestY) {
        shortestY = h;
        shortestCol = c;
      }
    }
    const y = shortestY > 0 ? shortestY + gapPx : 0;
    const x = shortestCol * (colWidth + gapPx);
    const height = Math.max(1, getHeight(i, colWidth));
    placements.push({ x, y, width: colWidth, column: shortestCol });
    colHeights[shortestCol] = y + height;
  }

  let totalHeight = 0;
  for (const h of colHeights) {
    if (h > totalHeight) totalHeight = h;
  }
  return { placements, totalHeight };
}
