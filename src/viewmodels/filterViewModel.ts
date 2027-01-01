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
