import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Check, X } from '@nocoo/basalt/icons';
import {
  type WakeLockController,
  type WakeLockLike,
  clampStageValue,
  createWakeLockController,
} from '../viewmodels';

export type StageNoticeItem = {
  key: number;
  id?: string;
  text: string;
  icon: ReactNode;
  duration: number;
  action?: {
    label: string;
    icon?: ReactNode;
    onClick: () => void;
  };
};

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    )
      return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

export function useWakeLock(active: boolean) {
  const ctrlRef = useRef<WakeLockController | null>(null);
  useEffect(() => {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const doc = typeof document !== 'undefined' ? document : undefined;
    const wakeLock =
      nav && 'wakeLock' in nav
        ? (nav as unknown as { wakeLock?: WakeLockLike }).wakeLock
        : null;
    const ctrl = createWakeLockController({ wakeLock, doc });
    ctrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      if (ctrlRef.current === ctrl) ctrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    ctrlRef.current?.setActive(active);
  }, [active]);
}

export function useStageDockHeight(
  stageRef: React.RefObject<HTMLElement | null>,
  dockWrapRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const stage = stageRef.current;
    const dock = dockWrapRef.current;
    if (!stage || !dock || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      stage.style.setProperty('--dock-h', `${dock.offsetHeight}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(dock);
    return () => observer.disconnect();
  }, [stageRef, dockWrapRef]);
}

export function useStageGlassLight(
  stageRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onMove = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const g = target?.closest?.('.fs-glass') as HTMLElement | null;
      if (!g) return;
      const r = g.getBoundingClientRect();
      g.style.setProperty('--mx', `${e.clientX - r.left}px`);
      g.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    stage.addEventListener('pointermove', onMove, { passive: true });
    return () => stage.removeEventListener('pointermove', onMove);
  }, [stageRef]);
}

export function useStageTooltips(
  stageRef: React.RefObject<HTMLElement | null>,
) {
  const [tip, setTip] = useState<{
    text: string;
    kbd?: string;
    left: number;
    top: number;
  } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentElRef = useRef<HTMLElement | null>(null);
  const tipElRef = useRef<HTMLDivElement>(null);

  const hide = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    currentElRef.current = null;
    setTip(null);
  }, []);

  const show = useCallback((el: HTMLElement) => {
    const text = el.dataset.tip;
    if (!text) return;
    currentElRef.current = el;
    const r = el.getBoundingClientRect();
    setTip({
      text,
      kbd: el.dataset.kbd,
      left: r.left + r.width / 2,
      top: r.top,
    });
  }, []);

  useLayoutEffect(() => {
    const el = currentElRef.current;
    const tipEl = tipElRef.current;
    if (!tip || !el || !tipEl) return;
    const r = el.getBoundingClientRect();
    const tr = tipEl.getBoundingClientRect();
    const below = r.top < 90;
    const left = clampStageValue(
      r.left + r.width / 2 - tr.width / 2,
      8,
      window.innerWidth - tr.width - 8,
    );
    const top = below ? r.bottom + 10 : r.top - tr.height - 10;
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${top}px`;
  }, [tip]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onOver = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const el = target?.closest?.('[data-tip]') as HTMLElement | null;
      if (!el || el === currentElRef.current) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(
        () => show(el),
        currentElRef.current ? 0 : 420,
      );
    };
    const onOut = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const el = target?.closest?.('[data-tip]') as HTMLElement | null;
      if (el && !el.contains(e.relatedTarget as Node | null)) hide();
    };
    const onFocusIn = (e: FocusEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.(
        '[data-tip]',
      ) as HTMLElement | null;
      if (el && el.matches(':focus-visible')) show(el);
    };
    stage.addEventListener('pointerover', onOver);
    stage.addEventListener('pointerout', onOut);
    stage.addEventListener('focusin', onFocusIn);
    stage.addEventListener('focusout', hide);
    stage.addEventListener('pointerdown', hide);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      stage.removeEventListener('pointerover', onOver);
      stage.removeEventListener('pointerout', onOut);
      stage.removeEventListener('focusin', onFocusIn);
      stage.removeEventListener('focusout', hide);
      stage.removeEventListener('pointerdown', hide);
    };
  }, [stageRef, show, hide]);

  const tooltipNode = tip ? (
    <div ref={tipElRef} className="fs-tip fs-glass strong on" role="tooltip">
      <span>{tip.text}</span>
      {tip.kbd && <kbd>{tip.kbd}</kbd>}
    </div>
  ) : null;

  return { tooltipNode, hideTooltip: hide };
}

export function useDialogFocusTrap(
  containerRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    containerRef.current?.focus({ preventScroll: true });
  }, [containerRef]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const container = containerRef.current;
      if (!container) return;
      const focusables = [
        ...container.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => el.offsetParent !== null);
      if (!focusables.length) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === container || !container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [containerRef]);
}

export function StageNotices({
  notices,
  onDismiss,
}: {
  notices: StageNoticeItem[];
  onDismiss: (key: number) => void;
}) {
  if (!notices.length) return null;
  return (
    <div className="fs-notices" role="status" aria-live="polite">
      {notices.map((n) => (
        <div
          key={n.key}
          className={`fs-notice fs-glass strong${n.action ? ' has-action' : ''}`}
          data-id={n.id}
        >
          {n.icon}
          <span>{n.text}</span>
          {n.action && (
            <>
              <span
                className="drain"
                style={{ '--d': `${n.duration}ms` } as React.CSSProperties}
              >
                <span />
              </span>
              <button
                type="button"
                className="fs-pill-btn"
                onClick={() => {
                  n.action?.onClick();
                  onDismiss(n.key);
                }}
              >
                {n.action.icon}
                {n.action.label}
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

export function StagePopoverMenu({
  anchorEl,
  label,
  onClose,
  children,
}: {
  anchorEl: HTMLElement | null;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || !anchorEl) return;
    const r = anchorEl.getBoundingClientRect();
    const mr = el.getBoundingClientRect();
    const above = r.top > window.innerHeight / 2;
    const left = clampStageValue(
      r.left + r.width / 2 - mr.width / 2,
      12,
      window.innerWidth - mr.width - 12,
    );
    const top = above ? r.top - mr.height - 12 : r.bottom + 12;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.setProperty(
      '--origin',
      `${r.left + r.width / 2 - left}px ${above ? '100%' : '0%'}`,
    );
  }, [anchorEl, children]);

  useEffect(() => {
    if (!anchorEl) return;
    const el = menuRef.current;
    el?.querySelector('button')?.focus({ preventScroll: true });
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!el || !target) return;
      if (!el.contains(target) && !anchorEl.contains(target)) {
        onClose();
      }
    };
    const timer = setTimeout(() => {
      document.addEventListener('pointerdown', onPointer, true);
    });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, [anchorEl, onClose]);

  if (!anchorEl) return null;

  return (
    <div
      ref={menuRef}
      className="fs-menu fs-glass strong"
      role="menu"
      aria-label={label}
    >
      {children}
    </div>
  );
}

export function StageMenuItem({
  icon,
  label,
  meta,
  checked,
  onSelect,
}: {
  icon?: ReactNode;
  label: string;
  meta?: string;
  checked?: boolean;
  onSelect: () => void;
}) {
  const isRadio = checked !== undefined;
  return (
    <button
      type="button"
      className="fs-menu-item"
      role={isRadio ? 'menuitemradio' : 'menuitem'}
      aria-checked={isRadio ? checked : undefined}
      onClick={onSelect}
    >
      <span className={checked ? 'ck' : undefined}>
        {checked ? (
          <Check size={16} strokeWidth={2} aria-hidden="true" />
        ) : (
          icon
        )}
      </span>
      <span>{label}</span>
      <span className="meta">{meta}</span>
    </button>
  );
}

export function StageSwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="fs-switch-row fs-menu-item"
      style={{ display: 'flex' }}
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <span>{label}</span>
      <span className="fs-switch" aria-checked={checked} />
    </button>
  );
}

export function StageSegmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly [T, string][];
  value: T;
  onChange: (val: T) => void;
  label: string;
}) {
  const groupRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const group = groupRef.current;
    const lens = lensRef.current;
    if (!group || !lens) return;
    const active = group.querySelector<HTMLButtonElement>(
      'button[aria-pressed="true"]',
    );
    if (!active) return;
    lens.style.width = `${active.offsetWidth}px`;
    lens.style.transform = `translateX(${active.offsetLeft - 3}px)`;
  }, [value, options]);

  return (
    <div ref={groupRef} className="fs-seg" role="group" aria-label={label}>
      <span ref={lensRef} className="fs-lens" />
      {options.map(([optValue, text]) => (
        <button
          key={String(optValue)}
          type="button"
          aria-pressed={optValue === value}
          onClick={() => onChange(optValue)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function StageHelpOverlay({
  open,
  items,
  onClose,
}: {
  open: boolean;
  items: readonly [string, string][];
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fs-help"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fs-help-card fs-glass strong">
        <h2>
          Keyboard shortcuts
          <button
            type="button"
            className="fs-btn"
            aria-label="Close shortcuts"
            style={
              {
                '--fs-ctrl': '32px',
                '--fs-icon': '15px',
              } as React.CSSProperties
            }
            onClick={onClose}
          >
            <X size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </h2>
        <div className="fs-help-grid">
          {items.map(([keys, desc]) => (
            <div key={desc}>
              <span>{desc}</span>
              <span>
                {keys.split(' ').map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function BurstParticles({ activeKey }: { activeKey: number }) {
  if (activeKey <= 0) return null;
  return (
    <span key={activeKey} className="fs-burst" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <i key={i} style={{ '--a': `${i * 45}deg` } as React.CSSProperties} />
      ))}
    </span>
  );
}
