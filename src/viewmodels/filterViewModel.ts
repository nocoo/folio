export type MultiFilterOption = {
  value: string;
  label: string;
  meta?: string;
  keywords?: string;
};

export function filterMultiOptions(
  options: readonly MultiFilterOption[],
  query: string,
): MultiFilterOption[] {
  const tokens = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [...options];
  return options.filter((option) => {
    const haystack =
      `${option.label} ${option.meta ?? ''} ${option.keywords ?? ''} ${option.value}`.toLocaleLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

export function toggleMultiValue(
  selected: readonly string[],
  value: string,
): string[] {
  return selected.includes(value)
    ? selected.filter((item) => item !== value)
    : [...selected, value];
}

export function selectVisibleValues(
  selected: readonly string[],
  visible: readonly MultiFilterOption[],
): string[] {
  const next = new Set(selected);
  for (const option of visible) next.add(option.value);
  return [...next];
}

export function clearVisibleValues(
  selected: readonly string[],
  visible: readonly MultiFilterOption[],
  filtered: boolean,
): string[] {
  if (!filtered) return [];
  const remove = new Set(visible.map((option) => option.value));
  return selected.filter((item) => !remove.has(item));
}

export function formatMultiTriggerLabel(
  selected: readonly string[],
  options: readonly MultiFilterOption[],
  { placeholder, summaryLabel }: { placeholder: string; summaryLabel: string },
): string {
  if (selected.length === 0) return placeholder;
  if (selected.length === 1) {
    return (
      options.find((option) => option.value === selected[0])?.label ??
      selected[0]
    );
  }
  return `${summaryLabel} (${selected.length})`;
}

export type SetCountRange = {
  min?: number;
  max?: number;
};

export type SetCountPreset = {
  id: string;
  label: string;
  range: SetCountRange;
};

export const SET_COUNT_PRESETS: readonly SetCountPreset[] = [
  { id: 'any', label: 'Any', range: {} },
  { id: '1', label: '1 set', range: { min: 1, max: 1 } },
  { id: '2+', label: '2+', range: { min: 2 } },
  { id: '5+', label: '5+', range: { min: 5 } },
  { id: '10+', label: '10+', range: { min: 10 } },
  { id: '20+', label: '20+', range: { min: 20 } },
  { id: '50+', label: '50+', range: { min: 50 } },
];

export function parseNonNegativeInt(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) ? n : undefined;
}

export function hasSetCountFilter(range: SetCountRange): boolean {
  return range.min !== undefined || range.max !== undefined;
}

export function isSameSetCountRange(
  a: SetCountRange,
  b: SetCountRange,
): boolean {
  return a.min === b.min && a.max === b.max;
}

export function formatSetCountLabel(
  range: SetCountRange,
  placeholder = 'All sets',
): string {
  const { min, max } = range;
  if (min === undefined && max === undefined) return placeholder;
  if (min !== undefined && max !== undefined) {
    if (min === max) return `${min} ${min === 1 ? 'set' : 'sets'}`;
    return `${min}–${max} sets`;
  }
  if (min !== undefined) return `${min}+ sets`;
  return `≤ ${max} ${max === 1 ? 'set' : 'sets'}`;
}

export type ScrollFadeState = {
  left: boolean;
  right: boolean;
};

export function computeScrollFade(
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
  threshold = 2,
): ScrollFadeState {
  if (scrollWidth <= clientWidth + threshold) {
    return { left: false, right: false };
  }
  return {
    left: scrollLeft > threshold,
    right: scrollLeft + clientWidth < scrollWidth - threshold,
  };
}

export type RectBox = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export function computeFabDodgeOffset(
  fabRect: RectBox,
  obstacleRect: RectBox,
  gap = 12,
): number {
  const horizOverlap =
    fabRect.left < obstacleRect.right + gap &&
    fabRect.right > obstacleRect.left - gap;
  if (!horizOverlap) return 0;
  const vertOverlap =
    fabRect.top < obstacleRect.bottom + gap &&
    fabRect.bottom > obstacleRect.top - gap;
  if (!vertOverlap) return 0;
  return -Math.ceil(fabRect.bottom - obstacleRect.top + gap);
}
