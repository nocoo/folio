import { Badge } from '@nocoo/basalt';
import { Lock, Users } from '@nocoo/basalt/icons';
import type { Auth, Series, SeriesDomain } from '../api/types';
import {
  type Route,
  defaultRouteForSeries,
  isSeriesLockedByAuth,
  moduleLabel,
} from '../viewmodels';
import { HorizontalScrollStrip } from './ui';

function seriesItemCount(s: Series): number {
  const domain = s.domain || 'visual';
  if (domain === 'cinema' || domain === 'courses' || domain === 'radio') {
    return s.titles ?? 0;
  }
  if (domain === 'timeline') return s.timelineEvents ?? 0;
  if (domain === 'books') return s.books ?? 0;
  return s.models ?? s.albums ?? 0;
}

export function ModuleBar({
  domain,
  series,
  route,
  authStatus,
  totalModels,
  onSelectRoute,
}: {
  domain: SeriesDomain;
  series: Series[];
  route: Route;
  authStatus: Auth | null;
  totalModels?: number;
  onSelectRoute: (next: Route) => void;
}) {
  const isVisual = domain === 'visual';
  const showAllModels =
    isVisual && (series.length > 1 || route.page === 'models');
  if (!showAllModels && series.length <= 1) return null;

  const activeSeriesId =
    route.page === 'series' ||
    route.page === 'cinema' ||
    route.page === 'timeline' ||
    route.page === 'books' ||
    route.page === 'courses' ||
    route.page === 'radio'
      ? route.id
      : '';

  return (
    <nav
      className="module-subnav"
      aria-label={`${moduleLabel(domain)} libraries`}
    >
      <HorizontalScrollStrip
        className="module-subnav-strip"
        trackClassName="module-subnav-track"
        role="tablist"
        syncKey={`${domain}:${series.length}:${activeSeriesId}:${route.page}`}
      >
        {showAllModels && (
          <button
            type="button"
            role="tab"
            aria-selected={route.page === 'models'}
            className={
              route.page === 'models'
                ? 'module-subnav-tab active'
                : 'module-subnav-tab'
            }
            onClick={() => onSelectRoute({ page: 'models' })}
          >
            <Users size={13} strokeWidth={1.6} aria-hidden="true" />
            <span>All Models</span>
            {typeof totalModels === 'number' && totalModels > 0 && (
              <Badge variant="soft" className="module-subnav-count">
                {totalModels}
              </Badge>
            )}
          </button>
        )}
        {series.map((item) => {
          const locked = isSeriesLockedByAuth(authStatus, item);
          const active = route.page !== 'models' && activeSeriesId === item.id;
          const count = seriesItemCount(item);
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={
                active
                  ? locked
                    ? 'module-subnav-tab active locked'
                    : 'module-subnav-tab active'
                  : locked
                    ? 'module-subnav-tab locked'
                    : 'module-subnav-tab'
              }
              onClick={() => onSelectRoute(defaultRouteForSeries(item))}
            >
              {locked && (
                <Lock
                  size={12}
                  strokeWidth={1.75}
                  className="module-subnav-lock"
                  aria-label="PIN protected"
                />
              )}
              <span>{item.name}</span>
              {!locked && count > 0 && (
                <Badge variant="soft" className="module-subnav-count">
                  {count}
                </Badge>
              )}
            </button>
          );
        })}
      </HorizontalScrollStrip>
    </nav>
  );
}
