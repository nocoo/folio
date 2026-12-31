import { useState } from 'react';
import {
  Badge,
  Button,
  LayerCard,
  Pagination,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@nocoo/basalt';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@nocoo/basalt/components/select';
import {
  ArrowRight,
  Film,
  Heart,
  Image as ImageIcon,
  Play,
} from '@nocoo/basalt/icons';
import { useFavorite } from '../viewmodels/favoritesViewModel';
import type { paginate } from '../viewmodels/paginationViewModel';
import { thumb } from '../api/client';

export function Cover({
  album,
  index = 0,
  className = '',
}: {
  album: string | null;
  index?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState('');
  const [loaded, setLoaded] = useState('');
  const key = `${album}:${index}`;
  return album && failed !== key ? (
    <img
      className={`${className} gallery-image ${loaded === key ? 'loaded' : ''}`}
      src={thumb(album, index)}
      loading="lazy"
      onLoad={() => setLoaded(key)}
      onError={() => setFailed(key)}
      alt=""
    />
  ) : (
    <div className={`placeholder ${className}`}>
      <ImageIcon size={28} strokeWidth={1.5} aria-hidden="true" />
      <span>FOLIO</span>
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

export function Loading() {
  return (
    <div
      className="model-grid skeleton-grid"
      role="status"
      aria-label="Loading archive"
    >
      {Array.from({ length: 8 }, (_, i) => (
        <LayerCard
          key={i}
          padding="none"
          className="gallery-card"
          aria-hidden="true"
        >
          <Skeleton variant="block" className="skeleton-cover" />
          <LayerCard.Body>
            <Skeleton height={16} />
            <Skeleton height={12} width="65%" />
          </LayerCard.Body>
        </LayerCard>
      ))}
    </div>
  );
}

export function GalleryCard({
  id,
  title,
  subtitle,
  date,
  badge,
  album,
  index = 0,
  chips,
  open,
  kind = 'album',
  video = false,
}: {
  id: string;
  title: string;
  subtitle?: string;
  date?: string | null;
  badge: string;
  album?: string | null;
  index?: number;
  chips: string[];
  open: () => void;
  kind?: 'model' | 'album' | 'video';
  video?: boolean;
}) {
  const favorite = useFavorite(id);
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
              <div className="placeholder">
                <Film size={28} strokeWidth={1.5} aria-hidden="true" />
                <span>FILM</span>
              </div>
            ) : (
              <Cover album={album || null} index={index} />
            )}
            <Badge className="card-index">{badge}</Badge>
            <span className="card-arrow" aria-hidden="true">
              {video ? (
                <Play size={16} strokeWidth={1.5} />
              ) : (
                <ArrowRight size={16} strokeWidth={1.5} />
              )}
            </span>
          </div>
        </button>
        <div className="model-info">
          <button type="button" className="card-title" onClick={open}>
            <h2>{title}</h2>
          </button>
          {subtitle && <p className="card-subtitle">{subtitle}</p>}
          {date && (
            <span className="card-date" aria-label={`Date ${date}`}>
              {date}
            </span>
          )}
        </div>
      </LayerCard.Body>
      <LayerCard.Footer className="gallery-card-footer">
        <div className="card-chips">
          {chips.map((chip) => (
            <Badge key={chip} variant="outline">
              {chip}
            </Badge>
          ))}
        </div>
        <Hint label={favorite.active ? 'Remove favorite' : 'Add to favorites'}>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={
              favorite.active
                ? `Remove ${title} from favorites`
                : `Add ${title} to favorites`
            }
            aria-pressed={favorite.active}
            className={favorite.active ? 'favorite active' : 'favorite'}
            onClick={favorite.toggle}
          >
            <Heart
              size={15}
              strokeWidth={1.5}
              fill={favorite.active ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </Button>
        </Hint>
      </LayerCard.Footer>
    </LayerCard>
  );
}

export function Choice({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  change: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={change}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function PageBar({
  value,
  change,
}: {
  value: ReturnType<typeof paginate>;
  change: (page: number) => void;
}) {
  return (
    <div className="pagination-bar">
      <span aria-live="polite" className="pagination-summary">
        Showing {value.start}–{value.end} of {value.total}
      </span>
      <Pagination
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
