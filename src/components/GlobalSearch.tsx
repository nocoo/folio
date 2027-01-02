import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandItemMeta,
  CommandItemTrailing,
  CommandList,
  CommandPalette,
  CommandSeparator,
  Spinner,
} from '@nocoo/basalt';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Camera,
  Film,
  FolderOpen,
  GraduationCap,
  Headphones,
  Image as ImageIcon,
  Lock,
  Play,
  Radio,
  Search,
  Users,
} from '@nocoo/basalt/icons';
import {
  type Client,
  THUMB_SMALL,
  thumb,
  thumbById,
  timelineThumbUrl,
} from '../api/client';
import type {
  AlbumSummary,
  Book,
  CinemaItem,
  CinemaTitle,
  ImageItem,
  Model,
  SearchResponse,
  Series,
  TimelineAsset,
  TimelineEvent,
  Video,
} from '../api/types';
import {
  emptySearchResponse,
  moduleLabel,
  plural,
  searchViewModel,
} from '../viewmodels';
import { issue } from './ui';

export function GlobalSearch({
  open,
  onOpenChange,
  client,
  onSelectSeries,
  onSelectModel,
  onSelectTitle,
  onSelectMediaItem,
  onSelectBook,
  onSelectTimelineEvent,
  onSelectTimelineAsset,
  onSelectAlbum,
  onSelectVideo,
  onSelectImage,
  onViewAll,
  onRequestUnlock,
  onError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: Client;
  onSelectSeries: (s: Series) => void;
  onSelectModel: (m: Model) => void;
  onSelectTitle?: (t: CinemaTitle) => void;
  onSelectMediaItem?: (item: CinemaItem) => void;
  onSelectBook?: (b: Book) => void;
  onSelectTimelineEvent?: (ev: TimelineEvent) => void;
  onSelectTimelineAsset?: (asset: TimelineAsset, list: TimelineAsset[]) => void;
  onSelectAlbum: (a: AlbumSummary) => void;
  onSelectVideo: (v: Video) => void;
  onSelectImage: (img: ImageItem, list: ImageItem[]) => void;
  onViewAll: (query: string) => void;
  onRequestUnlock?: () => void;
  onError: (e: unknown) => void;
}) {
  const [vm] = useState(() => searchViewModel(client));
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResponse>(() =>
    emptySearchResponse(''),
  );
  const [failed, setFailed] = useState(false);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const reqId = ++reqIdRef.current;
    vm.cancel();
    setResult(emptySearchResponse(''));
    setFailed(false);
    if (!open) {
      setLoading(false);
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      void vm
        .queryPalette(trimmed, 5)
        .then((next) => {
          if (reqId === reqIdRef.current && next) {
            setResult(next);
          }
        })
        .catch((err) => {
          if (reqId === reqIdRef.current) {
            setResult(emptySearchResponse(''));
            setFailed(true);
            onError(err);
          }
        })
        .finally(() => {
          if (reqId === reqIdRef.current) setLoading(false);
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      vm.cancel();
    };
  }, [open, query, vm, onError]);

  const closeAnd = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const trimmed = query.trim();
  const hasQuery = trimmed.length > 0;
  const matched =
    open && hasQuery && !loading && !failed && result.query === trimmed;
  const hasResults = matched && result.counts.total > 0;
  const excludedLocked = result.excludedLockedCount ?? 0;

  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      shouldFilter={false}
      size="lg"
      className="folio-search-palette"
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search Cinema, Moments, Galleries, Books, Courses & Radio…"
        trailing={loading ? <Spinner size="sm" /> : null}
      />
      <CommandList label="Global search results">
        {!hasQuery ? (
          <div className="search-palette-hint">
            <Search size={18} strokeWidth={1.5} aria-hidden="true" />
            <span>
              Type a title, episode, book, author, event, model or filename to
              search across Folio.
            </span>
          </div>
        ) : failed ? (
          <CommandEmpty>Search failed for “{trimmed}”.</CommandEmpty>
        ) : !loading && matched && !hasResults ? (
          <CommandEmpty>No matches for “{trimmed}”.</CommandEmpty>
        ) : null}

        {matched && (result.titles?.length || 0) > 0 && onSelectTitle && (
          <CommandGroup heading={`Titles · ${result.counts.title || 0}`}>
            {(result.titles || []).map((t) => (
              <CommandItem
                key={`title:${t.id}`}
                value={`title:${t.id}`}
                onSelect={() => closeAnd(() => onSelectTitle(t))}
              >
                {t.domain === 'courses' ? (
                  <GraduationCap
                    size={15}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                ) : t.domain === 'radio' ? (
                  <Radio size={15} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Film size={15} strokeWidth={1.5} aria-hidden="true" />
                )}
                <span className="search-item-label">{t.title}</span>
                <CommandItemMeta>
                  {t.seriesName}
                  {t.year ? ` · ${t.year}` : ''}
                  {t.resolution ? ` · ${t.resolution}` : ''}
                </CommandItemMeta>
                <CommandItemTrailing>
                  <Badge variant="outline">{moduleLabel(t.domain)}</Badge>
                </CommandItemTrailing>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {matched &&
          (result.mediaItems?.length || 0) > 0 &&
          onSelectMediaItem && (
            <CommandGroup
              heading={`Episodes & Lessons · ${result.counts.media_item || 0}`}
            >
              {(result.mediaItems || []).map((mi) => (
                <CommandItem
                  key={`media_item:${mi.id}`}
                  value={`media_item:${mi.id}`}
                  onSelect={() => closeAnd(() => onSelectMediaItem(mi))}
                >
                  {mi.domain === 'radio' ? (
                    <Headphones
                      size={15}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : (
                    <Play size={15} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span className="search-item-label">
                    {mi.episodeName || mi.title || mi.filename}
                  </span>
                  <CommandItemMeta>
                    {mi.titleName} · {mi.seriesName}
                  </CommandItemMeta>
                  <CommandItemTrailing>
                    <Badge variant="outline">{moduleLabel(mi.domain)}</Badge>
                  </CommandItemTrailing>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

        {matched && (result.books?.length || 0) > 0 && onSelectBook && (
          <CommandGroup heading={`Books · ${result.counts.book || 0}`}>
            {(result.books || []).map((b) => (
              <CommandItem
                key={`book:${b.id}`}
                value={`book:${b.id}`}
                onSelect={() => closeAnd(() => onSelectBook(b))}
              >
                <BookOpen size={15} strokeWidth={1.5} aria-hidden="true" />
                <span className="search-item-label">{b.title}</span>
                <CommandItemMeta>
                  {b.category}
                  {b.author ? ` · ${b.author}` : ''}
                </CommandItemMeta>
                <CommandItemTrailing>
                  <Badge variant="outline">
                    {b.primaryFormat.toUpperCase()}
                  </Badge>
                </CommandItemTrailing>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {matched &&
          (result.timelineEvents?.length || 0) > 0 &&
          onSelectTimelineEvent && (
            <CommandGroup
              heading={`Moments · Events · ${result.counts.timeline_event || 0}`}
            >
              {(result.timelineEvents || []).map((ev) => (
                <CommandItem
                  key={`timeline_event:${ev.id}`}
                  value={`timeline_event:${ev.id}`}
                  onSelect={() => closeAnd(() => onSelectTimelineEvent(ev))}
                >
                  {ev.coverAssetId ? (
                    <img
                      src={timelineThumbUrl(
                        ev.coverAssetId,
                        THUMB_SMALL,
                        ev.latestMtimeMs,
                      )}
                      alt=""
                      className="search-item-thumb"
                    />
                  ) : (
                    <Calendar size={15} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span className="search-item-label">{ev.title}</span>
                  <CommandItemMeta>
                    {ev.eventDate || ev.effectiveDate} · {ev.seriesName}
                  </CommandItemMeta>
                  <CommandItemTrailing>
                    <Badge variant="outline">
                      {plural(ev.assetCount, 'item')}
                    </Badge>
                  </CommandItemTrailing>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

        {matched &&
          (result.timelineAssets?.length || 0) > 0 &&
          onSelectTimelineAsset && (
            <CommandGroup
              heading={`Moments · Media · ${result.counts.timeline_asset || 0}`}
            >
              {(result.timelineAssets || []).map((asset) => (
                <CommandItem
                  key={`timeline_asset:${asset.id}`}
                  value={`timeline_asset:${asset.id}`}
                  onSelect={() =>
                    closeAnd(() =>
                      onSelectTimelineAsset(asset, result.timelineAssets || []),
                    )
                  }
                >
                  <img
                    src={timelineThumbUrl(asset.id, THUMB_SMALL, asset.mtimeMs)}
                    alt=""
                    className="search-item-thumb"
                  />
                  <span className="search-item-label">{asset.filename}</span>
                  <CommandItemMeta>
                    {asset.eventDate || asset.effectiveDate} ·{' '}
                    {asset.eventTitle}
                  </CommandItemMeta>
                  <CommandItemTrailing>
                    <Badge variant="outline">
                      {asset.kind === 'live_photo'
                        ? 'LIVE'
                        : asset.kind === 'raw_photo'
                          ? asset.rawFormat || 'RAW'
                          : asset.kind === 'video'
                            ? 'VID'
                            : 'PHOTO'}
                    </Badge>
                  </CommandItemTrailing>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

        {matched && result.models.length > 0 && (
          <CommandGroup heading={`Galleries · Models · ${result.counts.model}`}>
            {result.models.map((m) => (
              <CommandItem
                key={`model:${m.id}`}
                value={`model:${m.id}`}
                onSelect={() => closeAnd(() => onSelectModel(m))}
              >
                {m.cover ? (
                  <img
                    src={thumb(m.cover, m.coverIndex, THUMB_SMALL)}
                    alt=""
                    className="search-item-thumb"
                  />
                ) : (
                  <Users size={15} strokeWidth={1.5} aria-hidden="true" />
                )}
                <span className="search-item-label">{m.name}</span>
                <CommandItemMeta>
                  {plural(m.albumCount, 'set')}
                  {m.seriesCount > 1 ? ` · ${m.seriesCount} libraries` : ''}
                </CommandItemMeta>
                <CommandItemTrailing>
                  <Badge variant="outline">Model</Badge>
                </CommandItemTrailing>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {matched && result.albums.length > 0 && (
          <CommandGroup heading={`Galleries · Sets · ${result.counts.album}`}>
            {result.albums.map((a) => (
              <CommandItem
                key={`album:${a.id}`}
                value={`album:${a.id}`}
                onSelect={() => closeAnd(() => onSelectAlbum(a))}
              >
                {a.cover ? (
                  <img
                    src={thumb(a.id, a.coverIndex, THUMB_SMALL)}
                    alt=""
                    className="search-item-thumb"
                  />
                ) : (
                  <FolderOpen size={15} strokeWidth={1.5} aria-hidden="true" />
                )}
                <span className="search-item-label">{a.title}</span>
                <CommandItemMeta>
                  {a.modelName} · {a.seriesName}
                </CommandItemMeta>
                <CommandItemTrailing>
                  <Badge variant="outline">{plural(a.count, 'frame')}</Badge>
                </CommandItemTrailing>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {matched && result.videos.length > 0 && (
          <CommandGroup heading={`Galleries · Reels · ${result.counts.video}`}>
            {result.videos.map((v) => (
              <CommandItem
                key={`video:${v.id}`}
                value={`video:${v.id}`}
                onSelect={() => closeAnd(() => onSelectVideo(v))}
              >
                <Film size={15} strokeWidth={1.5} aria-hidden="true" />
                <span className="search-item-label">{v.title}</span>
                <CommandItemMeta>
                  {v.modelName} · {v.group}
                </CommandItemMeta>
                <CommandItemTrailing>
                  <Badge variant="outline">Reel</Badge>
                </CommandItemTrailing>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {matched && result.images.length > 0 && (
          <CommandGroup heading={`Galleries · Photos · ${result.counts.image}`}>
            {result.images.map((img) => (
              <CommandItem
                key={`image:${img.id}`}
                value={`image:${img.id}`}
                onSelect={() =>
                  closeAnd(() => onSelectImage(img, result.images))
                }
              >
                <img
                  src={thumbById(img.id, THUMB_SMALL)}
                  alt=""
                  className="search-item-thumb"
                />
                <span className="search-item-label">{img.filename}</span>
                <CommandItemMeta>
                  {img.modelName} ·{' '}
                  {img.albumNumber !== null
                    ? issue(img.albumNumber)
                    : img.albumTitle}
                </CommandItemMeta>
                <CommandItemTrailing>
                  <ImageIcon size={14} strokeWidth={1.5} aria-hidden="true" />
                </CommandItemTrailing>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {matched && result.series.length > 0 && (
          <CommandGroup heading={`Libraries · ${result.counts.series}`}>
            {result.series.map((s) => (
              <CommandItem
                key={`series:${s.id}`}
                value={`series:${s.id}`}
                onSelect={() => closeAnd(() => onSelectSeries(s))}
              >
                <Camera size={15} strokeWidth={1.5} aria-hidden="true" />
                <span className="search-item-label">{s.name}</span>
                <CommandItemMeta>
                  {s.domain === 'cinema'
                    ? plural(s.titles || 0, 'title')
                    : s.domain === 'courses'
                      ? plural(s.titles || 0, 'course')
                      : s.domain === 'radio'
                        ? plural(s.titles || 0, 'show')
                        : s.domain === 'books'
                          ? plural(s.books || 0, 'book')
                          : s.domain === 'timeline'
                            ? `${plural(s.timelineEvents || 0, 'event')} · ${plural(s.timelineAssets || 0, 'item')}`
                            : `${plural(s.models, 'model')} · ${plural(s.albums, 'set')}`}
                </CommandItemMeta>
                <CommandItemTrailing>
                  <Badge variant="outline">{moduleLabel(s.domain)}</Badge>
                </CommandItemTrailing>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {matched && (hasResults || excludedLocked > 0) && (
          <>
            <CommandSeparator alwaysRender />
            <CommandGroup heading="Actions">
              {hasResults && (
                <CommandItem
                  value={`view-all:${trimmed}`}
                  onSelect={() => closeAnd(() => onViewAll(trimmed))}
                >
                  <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span className="search-item-label">
                    View all {result.counts.total.toLocaleString('en-US')}{' '}
                    results for “{trimmed}”
                  </span>
                </CommandItem>
              )}
              {excludedLocked > 0 && onRequestUnlock && (
                <CommandItem
                  value="unlock-protected"
                  onSelect={() => closeAnd(() => onRequestUnlock())}
                >
                  <Lock size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span className="search-item-label">
                    Unlock {plural(excludedLocked, 'protected library')} to
                    search all content
                  </span>
                </CommandItem>
              )}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandPalette>
  );
}
