import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Input,
  LayerCard,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Clock,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  HardDrive,
  Layers,
  Lock,
  Play,
  Search,
  Star,
  Subtitles,
  Tv,
  Wand2,
  X,
} from '@nocoo/basalt/icons';
import { type Client, cinemaStreamUrl } from '../api/client';
import type { CinemaItem, CinemaTitleDetailResponse } from '../api/types';
import {
  buildPosterTheme,
  computeProgressRatio,
  formatBytes,
  formatClock,
  formatEpisodeDisplay,
  formatMatchStatusLabel,
  formatRating,
  formatRuntime,
  formatTitleKindLabel,
  plural,
  resolveResumeCandidate,
} from '../viewmodels';
import {
  CinemaTitleSkeleton,
  CurationActions,
  HorizontalScrollStrip,
  format,
} from '../components/ui';
import { CinemaPoster } from '../components/cinema-ui';
import { FixMatchModal } from '../components/FixMatchModal';
import { useCurationController } from '../components/curation-context';

export function CinemaTitleView({
  client,
  titleId,
  scanRevision,
  onBack,
  backLabel,
  onPlayItem,
  onLoaded,
  onError,
}: {
  client: Client;
  titleId: string;
  scanRevision: number;
  onBack?: () => void;
  backLabel?: string;
  onPlayItem: (item: CinemaItem, playlist: CinemaItem[]) => void;
  onLoaded?: (detail: CinemaTitleDetailResponse) => void;
  onError: (e: unknown) => void;
}) {
  const curationController = useCurationController();
  const [detail, setDetail] = useState<CinemaTitleDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [seasonTab, setSeasonTab] = useState<string>('');
  const [filter, setFilter] = useState('');
  const [fixMatchOpen, setFixMatchOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const readGen = curationController?.beginRead() ?? 0;
    void client
      .title(titleId)
      .then((res) => {
        if (cancelled) return;
        curationController?.syncFromRead(readGen, [
          {
            type: 'title',
            id: res.title.id,
            liked: res.title.liked,
            marked: res.title.marked,
          },
          ...res.items.map((it) => ({
            type: 'media_item' as const,
            id: it.id,
            liked: it.liked,
            marked: it.marked,
          })),
        ]);
        setDetail(res);
        onLoaded?.(res);
        if (res.seasons.length > 0) {
          setSeasonTab((prev) =>
            res.seasons.some((s) => s.id === prev) ? prev : res.seasons[0].id,
          );
        } else {
          setSeasonTab('');
        }
      })
      .catch((err) => {
        if (!cancelled) onError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, titleId, scanRevision, curationController, onLoaded, onError]);

  const itemsForView = useMemo(() => {
    if (!detail) return [];
    const base =
      detail.seasons.length > 0 && seasonTab
        ? detail.items.filter((i) => i.seasonId === seasonTab)
        : detail.items;
    const q = filter.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.filename.toLowerCase().includes(q) ||
        (i.airDate && i.airDate.includes(q)),
    );
  }, [detail, seasonTab, filter]);

  if (loading && !detail) return <CinemaTitleSkeleton />;
  if (!detail) return null;

  const { title, seasons, items } = detail;
  const isEpisodic = title.kind === 'show' || seasons.length > 0;
  const primaryItem = resolveResumeCandidate(items);
  const primaryEp = primaryItem
    ? formatEpisodeDisplay(
        primaryItem.seasonNumber,
        primaryItem.episodeNumber,
        primaryItem.partIndex,
      )
    : null;
  const resumeProgress =
    primaryItem?.progress &&
    !primaryItem.progress.completed &&
    primaryItem.progress.positionSec >= 10
      ? primaryItem.progress
      : null;

  const heroTheme = buildPosterTheme(title.id || title.title);
  const heroVars = {
    '--poster-base': heroTheme.base,
    '--poster-deep': heroTheme.deep,
    '--poster-glow-a': heroTheme.glowA,
    '--poster-glow-b': heroTheme.glowB,
    '--poster-accent': heroTheme.accent,
  } as CSSProperties;

  const stats = [
    {
      label: 'Format',
      value: formatTitleKindLabel(title.kind),
      icon:
        title.kind === 'show' ? (
          <Tv size={14} strokeWidth={1.6} aria-hidden="true" />
        ) : (
          <Film size={14} strokeWidth={1.6} aria-hidden="true" />
        ),
    },
    ...(title.year
      ? [
          {
            label: 'Release',
            value: title.releaseDate || String(title.year),
            icon: <Calendar size={14} strokeWidth={1.6} aria-hidden="true" />,
          },
        ]
      : []),
    ...(formatRuntime(title.runtimeMin)
      ? [
          {
            label: isEpisodic ? 'Episode' : 'Runtime',
            value: formatRuntime(title.runtimeMin) || '',
            icon: <Clock size={14} strokeWidth={1.6} aria-hidden="true" />,
          },
        ]
      : []),
    ...(seasons.length > 0
      ? [
          {
            label: 'Seasons',
            value: format(seasons.length),
            icon: <Layers size={14} strokeWidth={1.6} aria-hidden="true" />,
          },
        ]
      : []),
    {
      label: isEpisodic ? 'Episodes' : 'Videos',
      value: format(items.length),
      icon: <Film size={14} strokeWidth={1.6} aria-hidden="true" />,
    },
    {
      label: 'Subtitles',
      value: format(title.subtitleCount),
      icon: <Subtitles size={14} strokeWidth={1.6} aria-hidden="true" />,
    },
    {
      label: 'Size',
      value: formatBytes(title.sizeBytes),
      icon: <HardDrive size={14} strokeWidth={1.6} aria-hidden="true" />,
    },
  ];

  const renderEpisodeGrid = (list: CinemaItem[]) =>
    list.length ? (
      <div
        className={
          isEpisodic
            ? 'cinema-episode-grid'
            : 'cinema-episode-grid cinema-edition-grid'
        }
      >
        {list.map((item) => {
          const ep = formatEpisodeDisplay(
            item.seasonNumber,
            item.episodeNumber,
            item.partIndex,
          );
          const epTheme = buildPosterTheme(`${title.id}:${item.id}`);
          const thumbVars = {
            '--poster-base': heroTheme.base,
            '--poster-deep': heroTheme.deep,
            '--poster-glow-a': heroTheme.glowA,
            '--poster-glow-b': epTheme.glowB,
            '--poster-accent': heroTheme.accent,
            '--poster-ax': `${epTheme.glowAX}%`,
            '--poster-ay': `${epTheme.glowAY}%`,
            '--poster-bx': `${epTheme.glowBX}%`,
            '--poster-by': `${epTheme.glowBY}%`,
          } as CSSProperties;
          const progressPct = item.progress
            ? Math.round(
                computeProgressRatio(
                  item.progress.positionSec,
                  item.progress.durationSec,
                ) * 100,
              )
            : 0;
          const isResumable = progressPct > 0 && !item.progress?.completed;
          const headingLabel = isEpisodic
            ? `${ep.zhLabel}${ep.seasonLabel ? ` · ${ep.code}` : ''}`
            : item.partIndex > 0 && items.length > 1
              ? `${ep.zhLabel} · ${ep.code}`
              : '正片';

          return (
            <LayerCard
              key={item.id}
              padding="none"
              className="cinema-ep-card"
              data-cinema-episode="true"
            >
              <button
                type="button"
                className={`cinema-ep-thumb${item.stillUrl ? ' has-ep-still' : ''}`}
                style={thumbVars}
                aria-label={`Play ${headingLabel} ${item.episodeName || item.title}`}
                onClick={() => onPlayItem(item, items)}
              >
                <div className="cinema-ep-thumb-halo" aria-hidden="true" />
                {item.stillUrl ? (
                  <img
                    className="cinema-ep-still"
                    src={item.stillUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <span
                    className="cinema-ep-thumb-watermark"
                    aria-hidden="true"
                  >
                    {ep.shortNumber}
                  </span>
                )}

                <div className="cinema-ep-thumb-top">
                  <span className="cinema-ep-pill-code">{ep.badge}</span>
                  {item.resolution && (
                    <span className="cinema-ep-pill-spec">
                      {item.resolution}
                    </span>
                  )}
                </div>

                <span className="cinema-ep-play-orb" aria-hidden="true">
                  <Play size={16} strokeWidth={2} fill="currentColor" />
                </span>

                <div className="cinema-ep-thumb-bottom">
                  <span className="cinema-ep-thumb-zh">{ep.zhLabel}</span>
                  {item.progress?.completed ? (
                    <span className="cinema-ep-status-tag">已看</span>
                  ) : isResumable ? (
                    <span className="cinema-ep-status-tag">
                      {formatClock(item.progress?.positionSec || 0)}
                    </span>
                  ) : null}
                </div>

                {isResumable && (
                  <div
                    className="cinema-ep-progress"
                    aria-label={`Watched ${progressPct}%`}
                  >
                    <span style={{ width: `${progressPct}%` }} />
                  </div>
                )}
              </button>

              <div className="cinema-ep-body">
                <div className="cinema-ep-head">
                  <div className="cinema-ep-kicker">
                    <span className="cinema-ep-label">{headingLabel}</span>
                    {item.airDate && (
                      <span className="cinema-ep-date">{item.airDate}</span>
                    )}
                    <span className="cinema-ep-size">
                      {formatBytes(item.sizeBytes)}
                    </span>
                  </div>
                  <strong
                    className="cinema-ep-title"
                    title={item.episodeName || item.title}
                  >
                    {item.episodeName || item.title}
                  </strong>
                  {item.episodeOverview && (
                    <p className="cinema-ep-overview">{item.episodeOverview}</p>
                  )}
                  <div className="cinema-ep-file" title={item.filename}>
                    {item.filename}
                  </div>
                </div>

                <div className="cinema-ep-specs">
                  {item.container && (
                    <Badge variant="outline">
                      {item.container.toUpperCase()}
                    </Badge>
                  )}
                  {item.hdrTag && (
                    <Badge variant="outline">{item.hdrTag}</Badge>
                  )}
                  {item.videoCodec && (
                    <Badge variant="outline">{item.videoCodec}</Badge>
                  )}
                  {item.audioCodec && (
                    <Badge variant="outline">{item.audioCodec}</Badge>
                  )}
                  {item.subtitles.map((sub) => (
                    <Badge
                      key={sub.id}
                      variant="outline"
                      className="cinema-sub-badge"
                      title={sub.filename}
                    >
                      <Subtitles
                        size={11}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      {sub.format.toUpperCase()}
                      {sub.lang ? ` · ${sub.lang}` : ''}
                    </Badge>
                  ))}
                </div>

                <div className="cinema-ep-actions">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    icon={
                      <Play size={13} strokeWidth={1.8} aria-hidden="true" />
                    }
                    onClick={() => onPlayItem(item, items)}
                  >
                    {isResumable ? 'Resume' : 'Play'}
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <a
                      href={cinemaStreamUrl(item.id, true)}
                      download
                      aria-label={`Download ${item.filename}`}
                    >
                      <Download
                        size={13}
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                      Download
                    </a>
                  </Button>
                  <div className="cinema-ep-curation">
                    <CurationActions
                      kind="media_item"
                      id={item.id}
                      title={item.title}
                      liked={item.liked}
                      marked={item.marked}
                    />
                  </div>
                </div>
              </div>
            </LayerCard>
          );
        })}
      </div>
    ) : (
      <Empty
        className="empty"
        icon={<Film size={32} strokeWidth={1.5} aria-hidden="true" />}
        title="No matching files"
      />
    );

  return (
    <div className="page-stack view-enter cinema-detail-page">
      {onBack && (
        <div className="cinema-detail-topbar">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="cinema-back-btn"
            icon={<ArrowLeft size={15} strokeWidth={1.7} aria-hidden="true" />}
            onClick={onBack}
          >
            {backLabel || 'Back'}
          </Button>
          <span className="cinema-detail-crumb">{title.seriesName}</span>
        </div>
      )}

      <LayerCard
        padding="none"
        className={`cinema-hero${title.backdropUrl ? ' has-backdrop' : ''}`}
        style={heroVars}
      >
        {title.backdropUrl && (
          <img
            className="cinema-hero-backdrop"
            src={title.backdropUrl}
            alt=""
            decoding="async"
          />
        )}
        <div className="cinema-hero-ambient" aria-hidden="true" />

        <div className="cinema-hero-inner">
          <div className="cinema-hero-poster-col">
            <CinemaPoster item={title} size="hero" />
          </div>

          <div className="cinema-hero-meta-col">
            <div className="cinema-hero-eyebrow">
              <span>{formatTitleKindLabel(title.kind).toUpperCase()}</span>
              {title.year && <span>{title.year}</span>}
              {formatRating(title.rating) && (
                <span className="cinema-hero-rating">
                  <Star
                    size={12}
                    strokeWidth={2}
                    fill="currentColor"
                    aria-hidden="true"
                  />
                  {formatRating(title.rating)}
                  {title.voteCount ? (
                    <small> ({format(title.voteCount)})</small>
                  ) : null}
                </span>
              )}
              {title.resolution && (
                <span className="cinema-hero-spec">{title.resolution}</span>
              )}
              {title.hdrTag && (
                <span className="cinema-hero-spec">{title.hdrTag}</span>
              )}
              {title.containers.map((c) => (
                <span key={c} className="cinema-hero-spec">
                  {c.toUpperCase()}
                </span>
              ))}
              {title.matchStatus === 'needs_review' && (
                <span className="cinema-hero-review-pill">
                  <AlertTriangle size={11} strokeWidth={2} aria-hidden="true" />
                  Needs review
                </span>
              )}
              {title.metadataLocked && (
                <span
                  className="cinema-hero-spec"
                  title={`Metadata locked (${formatMatchStatusLabel(title.matchStatus)})`}
                >
                  <Lock size={10} strokeWidth={2} aria-hidden="true" /> Locked
                </span>
              )}
            </div>

            <h1 className="cinema-hero-title">{title.title}</h1>
            {title.originalTitle && (
              <p className="cinema-hero-original">{title.originalTitle}</p>
            )}
            {title.tagline && (
              <p className="cinema-hero-tagline">“{title.tagline}”</p>
            )}

            <div className="cinema-hero-cta">
              {primaryItem && (
                <Button
                  type="button"
                  variant="default"
                  size="md"
                  icon={
                    <Play
                      size={15}
                      strokeWidth={2}
                      fill="currentColor"
                      aria-hidden="true"
                    />
                  }
                  onClick={() => onPlayItem(primaryItem, items)}
                >
                  {resumeProgress
                    ? `Resume ${isEpisodic && primaryEp ? `${primaryEp.code} · ` : ''}${formatClock(resumeProgress.positionSec)}`
                    : isEpisodic && primaryEp
                      ? `Play ${primaryEp.code}`
                      : 'Play'}
                </Button>
              )}
              <CurationActions
                kind="title"
                id={title.id}
                title={title.title}
                liked={title.liked}
                marked={title.marked}
                variant="outline"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={<Wand2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => setFixMatchOpen(true)}
              >
                {title.matchStatus === 'needs_review'
                  ? 'Review Match'
                  : 'Fix Match'}
              </Button>
            </div>

            {title.overview && (
              <p className="cinema-hero-plot">{title.overview}</p>
            )}

            {((title.directors && title.directors.length > 0) ||
              (title.cast && title.cast.length > 0)) && (
              <div className="cinema-hero-credits">
                {title.directors && title.directors.length > 0 && (
                  <div className="cinema-credit-line">
                    <span className="cinema-credit-label">
                      {isEpisodic ? 'Creator' : 'Director'}
                    </span>
                    <span>{title.directors.join(', ')}</span>
                  </div>
                )}
                {title.cast && title.cast.length > 0 && (
                  <div className="cinema-credit-line">
                    <span className="cinema-credit-label">Cast</span>
                    <span>
                      {title.cast
                        .slice(0, 6)
                        .map((c) => c.name)
                        .join(' · ')}
                    </span>
                  </div>
                )}
              </div>
            )}

            <dl className="cinema-hero-stats">
              {stats.map((stat) => (
                <div key={stat.label} className="cinema-hero-stat">
                  <span className="cinema-hero-stat-icon" aria-hidden="true">
                    {stat.icon}
                  </span>
                  <div className="cinema-hero-stat-body">
                    <dt>{stat.label}</dt>
                    <dd>{stat.value}</dd>
                  </div>
                </div>
              ))}
            </dl>

            {(title.videoCodecTag ||
              title.audioTag ||
              title.collectionName ||
              title.genres.length > 0 ||
              title.tmdbId ||
              title.imdbId) && (
              <div className="cinema-overview-tags">
                {title.collectionName && (
                  <Badge variant="soft">{title.collectionName}</Badge>
                )}
                {title.videoCodecTag && (
                  <Badge variant="outline">{title.videoCodecTag}</Badge>
                )}
                {title.audioTag && (
                  <Badge variant="outline">{title.audioTag}</Badge>
                )}
                {title.genres.map((g) => (
                  <Badge key={g} variant="soft">
                    {g}
                  </Badge>
                ))}
                {title.tmdbId && (
                  <a
                    className="cinema-ext-link"
                    href={`https://www.themoviedb.org/${title.tmdbMediaType === 'tv' ? 'tv' : 'movie'}/${title.tmdbId}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    TMDB <ExternalLink size={11} aria-hidden="true" />
                  </a>
                )}
                {title.imdbId && (
                  <a
                    className="cinema-ext-link"
                    href={`https://www.imdb.com/title/${title.imdbId}/`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    IMDb <ExternalLink size={11} aria-hidden="true" />
                  </a>
                )}
              </div>
            )}

            <div className="cinema-folder-path">
              <FolderOpen size={13} strokeWidth={1.6} aria-hidden="true" />
              <code>{title.relDir}</code>
            </div>
          </div>
        </div>
      </LayerCard>

      <FixMatchModal
        open={fixMatchOpen}
        onOpenChange={setFixMatchOpen}
        client={client}
        title={title}
        onUpdated={(next) => {
          setDetail(next);
          onLoaded?.(next);
        }}
        onError={onError}
      />

      {seasons.length > 0 ? (
        <Tabs value={seasonTab} onValueChange={setSeasonTab}>
          <div className="tabs-toolbar cinema-seasons-bar">
            <HorizontalScrollStrip
              className="tabs-scroll-strip"
              trackClassName="tabs-scroll-track"
              syncKey={seasons.length}
            >
              <TabsList className="scroll-tabs-list">
                {seasons.map((s) => (
                  <TabsTrigger key={s.id} value={s.id}>
                    {s.title} <Badge>{s.itemCount} 集</Badge>
                  </TabsTrigger>
                ))}
              </TabsList>
            </HorizontalScrollStrip>

            <div className="search-field cinema-item-search">
              <Search
                size={14}
                strokeWidth={1.5}
                className="search-icon"
                aria-hidden="true"
              />
              <Input
                type="search"
                size="sm"
                aria-label="Filter episodes"
                placeholder="Filter episodes…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              {filter && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="search-clear"
                  aria-label="Clear filter"
                  onClick={() => setFilter('')}
                >
                  <X size={13} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>

          {seasons.map((s) => (
            <TabsContent key={s.id} value={s.id}>
              {seasonTab === s.id && renderEpisodeGrid(itemsForView)}
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <section className="gallery-section">
          <div className="tabs-toolbar cinema-seasons-bar">
            <span className="cinema-list-heading">
              {items.length > 1
                ? `${plural(itemsForView.length, 'edition')} · 共 ${itemsForView.length} 个文件`
                : '正片版本'}
            </span>
            {items.length > 6 && (
              <div className="search-field cinema-item-search">
                <Search
                  size={14}
                  strokeWidth={1.5}
                  className="search-icon"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  size="sm"
                  aria-label="Filter videos"
                  placeholder="Filter videos…"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                {filter && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="search-clear"
                    aria-label="Clear filter"
                    onClick={() => setFilter('')}
                  >
                    <X size={13} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                )}
              </div>
            )}
          </div>
          {renderEpisodeGrid(itemsForView)}
        </section>
      )}
    </div>
  );
}
