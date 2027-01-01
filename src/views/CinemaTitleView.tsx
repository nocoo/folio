import { useEffect, useMemo, useState } from 'react';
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
  Calendar,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  Layers,
  Play,
  Search,
  Subtitles,
  Tv,
  X,
} from '@nocoo/basalt/icons';
import { type Client, cinemaStreamUrl } from '../api/client';
import type { CinemaItem, CinemaTitleDetailResponse } from '../api/types';
import {
  computeProgressRatio,
  formatBytes,
  formatClock,
  formatEpisodeCode,
  formatTitleKindLabel,
  plural,
  resolveResumeCandidate,
} from '../viewmodels';
import {
  CurationActions,
  FolioPageHeader,
  ModelSkeleton,
  format,
} from '../components/ui';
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

  if (loading && !detail) return <ModelSkeleton />;
  if (!detail) return null;

  const { title, seasons, items } = detail;
  const primaryItem = resolveResumeCandidate(items);
  const resumeProgress =
    primaryItem?.progress &&
    !primaryItem.progress.completed &&
    primaryItem.progress.positionSec >= 10
      ? primaryItem.progress
      : null;
  const stats = [
    {
      label: 'Type',
      value: formatTitleKindLabel(title.kind),
      icon:
        title.kind === 'show' ? (
          <Tv size={15} strokeWidth={1.6} aria-hidden="true" />
        ) : (
          <Film size={15} strokeWidth={1.6} aria-hidden="true" />
        ),
    },
    ...(title.year
      ? [
          {
            label: 'Year',
            value: String(title.year),
            icon: <Calendar size={15} strokeWidth={1.6} aria-hidden="true" />,
          },
        ]
      : []),
    ...(seasons.length > 0
      ? [
          {
            label: 'Seasons',
            value: format(seasons.length),
            icon: <Layers size={15} strokeWidth={1.6} aria-hidden="true" />,
          },
        ]
      : []),
    {
      label: title.kind === 'show' ? 'Episodes' : 'Videos',
      value: format(items.length),
      icon: <Film size={15} strokeWidth={1.6} aria-hidden="true" />,
    },
    {
      label: 'Subtitles',
      value: format(title.subtitleCount),
      icon: <Subtitles size={15} strokeWidth={1.6} aria-hidden="true" />,
    },
    {
      label: 'Size',
      value: formatBytes(title.sizeBytes),
      icon: <HardDrive size={15} strokeWidth={1.6} aria-hidden="true" />,
    },
  ];

  const renderItemList = (list: CinemaItem[]) =>
    list.length ? (
      <div className="cinema-item-list">
        {list.map((item) => {
          const code = formatEpisodeCode(
            item.seasonNumber,
            item.episodeNumber,
            item.partIndex,
          );
          const progressPct = item.progress
            ? Math.round(
                computeProgressRatio(
                  item.progress.positionSec,
                  item.progress.durationSec,
                ) * 100,
              )
            : 0;
          return (
            <LayerCard key={item.id} className="cinema-item-row">
              <div className="cinema-item-main">
                <span className="cinema-ep-code">{code}</span>
                <div className="cinema-item-info">
                  <div className="cinema-item-title-line">
                    <strong className="cinema-item-title">{item.title}</strong>
                    {item.airDate && (
                      <span className="cinema-item-date">{item.airDate}</span>
                    )}
                    {item.progress?.completed ? (
                      <Badge variant="soft">Watched</Badge>
                    ) : progressPct > 0 ? (
                      <span className="cinema-item-date">
                        {formatClock(item.progress?.positionSec || 0)}
                      </span>
                    ) : null}
                  </div>
                  <div className="cinema-item-file" title={item.filename}>
                    {item.filename}
                  </div>
                  {progressPct > 0 && !item.progress?.completed && (
                    <div
                      className="cinema-progress-track"
                      aria-label={`Watched ${progressPct}%`}
                    >
                      <span style={{ width: `${progressPct}%` }} />
                    </div>
                  )}
                  <div className="cinema-item-badges">
                    {item.container && (
                      <Badge variant="outline">
                        {item.container.toUpperCase()}
                      </Badge>
                    )}
                    {item.resolution && (
                      <Badge variant="soft">{item.resolution}</Badge>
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
                </div>
              </div>

              <div className="cinema-item-actions">
                <span className="cinema-item-size">
                  {formatBytes(item.sizeBytes)}
                </span>
                <CurationActions
                  kind="media_item"
                  id={item.id}
                  title={item.title}
                  liked={item.liked}
                  marked={item.marked}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  icon={<Play size={14} strokeWidth={1.6} aria-hidden="true" />}
                  onClick={() => onPlayItem(item, items)}
                >
                  {progressPct > 0 && !item.progress?.completed
                    ? 'Resume'
                    : 'Play'}
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a
                    href={cinemaStreamUrl(item.id, true)}
                    download
                    aria-label={`Download ${item.filename}`}
                  >
                    <Download size={14} strokeWidth={1.6} aria-hidden="true" />
                    Download
                  </a>
                </Button>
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
    <div className="page-stack view-enter">
      <FolioPageHeader
        title={title.title}
        description={
          title.originalTitle
            ? `${title.originalTitle}${title.year ? ` · ${title.year}` : ''}`
            : title.year
              ? `${title.seriesName} · ${title.year}`
              : title.seriesName
        }
        onBack={onBack}
        backLabel={backLabel}
        actions={
          <div className="cinema-header-actions">
            {primaryItem && (
              <Button
                type="button"
                variant="default"
                size="sm"
                icon={<Play size={14} strokeWidth={1.8} aria-hidden="true" />}
                onClick={() => onPlayItem(primaryItem, items)}
              >
                {resumeProgress
                  ? `Resume ${formatClock(resumeProgress.positionSec)}`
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
          </div>
        }
      />

      <LayerCard className="cinema-overview-card">
        <dl className="profile-stats">
          {stats.map((stat) => (
            <div key={stat.label} className="profile-stat">
              <span className="profile-stat-icon" aria-hidden="true">
                {stat.icon}
              </span>
              <div className="profile-stat-body">
                <dt className="profile-stat-label">{stat.label}</dt>
                <dd className="profile-stat-value">{stat.value}</dd>
              </div>
            </div>
          ))}
        </dl>

        <div className="cinema-overview-tags">
          {title.resolution && <Badge variant="soft">{title.resolution}</Badge>}
          {title.hdrTag && <Badge variant="outline">{title.hdrTag}</Badge>}
          {title.containers.map((c) => (
            <Badge key={c} variant="outline">
              {c.toUpperCase()}
            </Badge>
          ))}
          {title.videoCodecTag && (
            <Badge variant="outline">{title.videoCodecTag}</Badge>
          )}
          {title.audioTag && <Badge variant="outline">{title.audioTag}</Badge>}
          {title.genres.map((g) => (
            <Badge key={g} variant="outline">
              {g}
            </Badge>
          ))}
        </div>

        {title.overview && (
          <p className="cinema-overview-plot">{title.overview}</p>
        )}

        <div className="cinema-folder-path">
          <FolderOpen size={13} strokeWidth={1.6} aria-hidden="true" />
          <code>{title.relDir}</code>
        </div>
      </LayerCard>

      {seasons.length > 0 ? (
        <Tabs value={seasonTab} onValueChange={setSeasonTab}>
          <div className="tabs-toolbar">
            <TabsList>
              {seasons.map((s) => (
                <TabsTrigger key={s.id} value={s.id}>
                  {s.title} <Badge>{s.itemCount}</Badge>
                </TabsTrigger>
              ))}
            </TabsList>

            <div className="search-field cinema-item-search">
              <Search
                size={15}
                strokeWidth={1.5}
                className="search-icon"
                aria-hidden="true"
              />
              <Input
                type="search"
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
                  <X size={14} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>

          {seasons.map((s) => (
            <TabsContent key={s.id} value={s.id}>
              {seasonTab === s.id && renderItemList(itemsForView)}
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <section className="gallery-section">
          {items.length > 6 && (
            <div className="tabs-toolbar">
              <span className="cinema-list-heading">
                {plural(itemsForView.length, 'video')}
              </span>
              <div className="search-field cinema-item-search">
                <Search
                  size={15}
                  strokeWidth={1.5}
                  className="search-icon"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Filter files"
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
                    <X size={14} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          )}
          {renderItemList(itemsForView)}
        </section>
      )}
    </div>
  );
}
