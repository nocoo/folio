import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@nocoo/basalt';
import {
  AlertTriangle,
  Check,
  Film,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Tv,
  Unlock,
  XCircle,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  CinemaTitle,
  CinemaTitleDetailResponse,
  MetadataCandidate,
} from '../api/types';
import { Choice } from './ui';

export function FixMatchModal({
  open,
  onOpenChange,
  client,
  title,
  onUpdated,
  onError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: Client;
  title: CinemaTitle;
  onUpdated: (detail: CinemaTitleDetailResponse) => void;
  onError: (e: unknown) => void;
}) {
  const defaultType: 'multi' | 'movie' | 'tv' =
    title.kind === 'show' ? 'tv' : title.kind === 'movie' ? 'movie' : 'multi';

  const [query, setQuery] = useState(title.originalTitle || title.title);
  const [year, setYear] = useState(title.year ? String(title.year) : '');
  const [type, setType] = useState<'multi' | 'movie' | 'tv'>(defaultType);
  const [searching, setSearching] = useState(false);
  const [applying, setApplying] = useState<string | null>(null);
  const [results, setResults] = useState<MetadataCandidate[] | null>(null);
  const [searchError, setSearchError] = useState('');

  useEffect(() => {
    if (!open) return;
    setQuery(title.originalTitle || title.title);
    setYear(title.year ? String(title.year) : '');
    setType(
      title.kind === 'show' ? 'tv' : title.kind === 'movie' ? 'movie' : 'multi',
    );
    setResults(null);
    setSearchError('');
  }, [
    open,
    title.id,
    title.originalTitle,
    title.title,
    title.year,
    title.kind,
  ]);

  const displayedCandidates = results ?? title.candidates ?? [];

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchError('');
    try {
      const yearNum = /^\d{4}$/.test(year.trim())
        ? Number(year.trim())
        : undefined;
      const res = await client.searchMetadata(q, { type, year: yearNum });
      setResults(res.items);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  };

  const applyCandidate = async (cand: MetadataCandidate) => {
    setApplying(`${cand.mediaType}:${cand.tmdbId}`);
    try {
      const detail = await client.matchTitle(title.id, {
        tmdbId: cand.tmdbId,
        mediaType: cand.mediaType,
      });
      onUpdated(detail);
      onOpenChange(false);
    } catch (err) {
      onError(err);
    } finally {
      setApplying(null);
    }
  };

  const runAction = async (action: 'auto' | 'unmatch' | 'unlock') => {
    setApplying(action);
    try {
      const detail = await client.matchTitle(title.id, { action });
      onUpdated(detail);
      if (action !== 'unlock') onOpenChange(false);
    } catch (err) {
      onError(err);
    } finally {
      setApplying(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" className="fix-match-dialog">
        <DialogHeader>
          <DialogTitle>Fix Metadata Match</DialogTitle>
          <DialogDescription>
            Folder: <code className="fix-match-raw">{title.rawName}</code>
          </DialogDescription>
        </DialogHeader>

        <form className="fix-match-search-bar" onSubmit={handleSearch}>
          <div className="fix-match-query-wrap">
            <Input
              aria-label="TMDB search query or ID"
              placeholder="Title, tmdb:155, tt0468569, or TMDB URL"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Input
            aria-label="Release year"
            placeholder="Year"
            inputMode="numeric"
            maxLength={4}
            className="fix-match-year-input"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
          <Choice
            label="Media type"
            className="fix-match-type-select"
            value={type}
            change={(v) => setType(v as 'multi' | 'movie' | 'tv')}
            options={[
              { value: 'multi', label: 'Any' },
              { value: 'movie', label: 'Film' },
              { value: 'tv', label: 'TV' },
            ]}
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            loading={searching}
            icon={<Search size={14} strokeWidth={1.7} aria-hidden="true" />}
          >
            Search
          </Button>
        </form>

        {searchError && (
          <div className="fix-match-alert" role="alert">
            <AlertTriangle size={14} strokeWidth={1.7} aria-hidden="true" />
            <span>{searchError}</span>
          </div>
        )}

        <div className="fix-match-list">
          <div className="fix-match-list-head">
            <span>
              {results === null
                ? 'Suggested candidates'
                : `Search results (${results.length})`}
            </span>
            {title.tmdbId && (
              <Badge variant="outline">
                Current: {title.tmdbMediaType === 'tv' ? 'TV' : 'TMDB'} #
                {title.tmdbId}
              </Badge>
            )}
          </div>

          {displayedCandidates.length === 0 ? (
            <div className="fix-match-empty">
              No candidates yet. Search by title, <code>tmdb:155</code>,{' '}
              <code>tt0468569</code>, or paste a TMDB link.
            </div>
          ) : (
            <div className="fix-match-candidates">
              {displayedCandidates.map((cand) => {
                const key = `${cand.mediaType}:${cand.tmdbId}`;
                const isCurrent =
                  title.tmdbId === cand.tmdbId &&
                  (!title.tmdbMediaType ||
                    title.tmdbMediaType === cand.mediaType);
                return (
                  <div key={key} className="fix-match-item">
                    <div className="fix-match-thumb">
                      {cand.posterPreviewUrl ? (
                        <img
                          src={cand.posterPreviewUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      ) : cand.mediaType === 'tv' ? (
                        <Tv size={18} strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <Film size={18} strokeWidth={1.5} aria-hidden="true" />
                      )}
                    </div>
                    <div className="fix-match-info">
                      <div className="fix-match-title-row">
                        <strong className="fix-match-title">
                          {cand.title}
                        </strong>
                        {cand.year && (
                          <span className="fix-match-year">{cand.year}</span>
                        )}
                        <Badge variant="outline">
                          {cand.mediaType === 'tv' ? 'TV' : 'Film'}
                        </Badge>
                        {cand.voteAverage && cand.voteAverage > 0 ? (
                          <span className="fix-match-rating">
                            <Star
                              size={11}
                              strokeWidth={1.8}
                              fill="currentColor"
                              aria-hidden="true"
                            />
                            {cand.voteAverage.toFixed(1)}
                          </span>
                        ) : null}
                        {cand.score !== undefined && (
                          <span className="fix-match-score">
                            {Math.round(cand.score * 100)}%
                          </span>
                        )}
                      </div>
                      {cand.originalTitle &&
                        cand.originalTitle !== cand.title && (
                          <div className="fix-match-orig">
                            {cand.originalTitle} · #{cand.tmdbId}
                          </div>
                        )}
                      {cand.conflictNote && (
                        <div className="fix-match-conflict">
                          <AlertTriangle
                            size={12}
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                          <span>{cand.conflictNote}</span>
                        </div>
                      )}
                      {cand.overview && (
                        <p className="fix-match-overview">{cand.overview}</p>
                      )}
                    </div>
                    <div className="fix-match-item-action">
                      <Button
                        type="button"
                        size="sm"
                        variant={isCurrent ? 'outline' : 'default'}
                        loading={applying === key}
                        disabled={applying !== null}
                        icon={
                          <Check
                            size={13}
                            strokeWidth={1.9}
                            aria-hidden="true"
                          />
                        }
                        onClick={() => void applyCandidate(cand)}
                      >
                        {isCurrent ? 'Re-sync' : 'Apply'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="fix-match-footer">
          <div className="fix-match-footer-left">
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={applying === 'auto'}
              disabled={applying !== null}
              icon={<Sparkles size={13} strokeWidth={1.7} aria-hidden="true" />}
              onClick={() => void runAction('auto')}
            >
              Auto-match
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              loading={applying === 'unmatch'}
              disabled={applying !== null}
              icon={<XCircle size={13} strokeWidth={1.7} aria-hidden="true" />}
              onClick={() => void runAction('unmatch')}
            >
              Local only
            </Button>
            {title.metadataLocked && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                loading={applying === 'unlock'}
                disabled={applying !== null}
                icon={<Unlock size={13} strokeWidth={1.7} aria-hidden="true" />}
                onClick={() => void runAction('unlock')}
              >
                Unlock
              </Button>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            icon={<RefreshCw size={13} strokeWidth={1.6} aria-hidden="true" />}
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
