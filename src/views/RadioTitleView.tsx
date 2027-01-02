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
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  HardDrive,
  Headphones,
  Image as ImageIcon,
  Layers,
  Paperclip,
  Play,
  Radio,
  Search,
  Volume2,
  X,
} from '@nocoo/basalt/icons';
import { type Client, cinemaStreamUrl } from '../api/client';
import type {
  CinemaItem,
  CinemaTitleDetailResponse,
  MediaAttachment,
} from '../api/types';
import {
  buildPosterTheme,
  computeProgressRatio,
  formatBytes,
  formatClock,
  formatEpisodeDisplay,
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
import { useCurationController } from '../components/curation-context';

export function RadioTitleView({
  client,
  titleId,
  scanRevision,
  activeAudioItemId,
  onBack,
  backLabel,
  onPlayAudio,
  onOpenAttachmentImage,
  onLoaded,
  onError,
}: {
  client: Client;
  titleId: string;
  scanRevision: number;
  activeAudioItemId?: string | null;
  onBack?: () => void;
  backLabel?: string;
  onPlayAudio: (
    item: CinemaItem,
    playlist: CinemaItem[],
    posterUrl?: string | null,
  ) => void;
  onOpenAttachmentImage: (att: MediaAttachment) => void;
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

  const showLevelAttachments = useMemo(() => {
    if (!detail?.attachments?.length) return [];
    return detail.attachments.filter((a) => {
      if (a.itemId) return false;
      if (detail.seasons.length > 0 && seasonTab && a.seasonId) {
        return a.seasonId === seasonTab;
      }
      return true;
    });
  }, [detail, seasonTab]);

  if (loading && !detail) return <CinemaTitleSkeleton />;
  if (!detail) return null;

  const { title, seasons, items } = detail;
  const primaryItem = resolveResumeCandidate(items);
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

  const heroStats = [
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
      label: 'Episodes',
      value: format(items.length),
      icon: <Headphones size={14} strokeWidth={1.6} aria-hidden="true" />,
    },
    ...((detail.attachments?.length || 0) > 0
      ? [
          {
            label: 'Notes',
            value: format(detail.attachments!.length),
            icon: <Paperclip size={14} strokeWidth={1.6} aria-hidden="true" />,
          },
        ]
      : []),
    {
      label: 'Size',
      value: formatBytes(title.sizeBytes),
      icon: <HardDrive size={14} strokeWidth={1.6} aria-hidden="true" />,
    },
  ];

  const renderEpisodeList = (list: CinemaItem[]) =>
    list.length ? (
      <div className="radio-episode-list">
        {list.map((item) => {
          const ep = formatEpisodeDisplay(
            item.seasonNumber,
            item.episodeNumber,
            item.partIndex,
          );
          const isCurrent = activeAudioItemId === item.id;
          const pct = item.progress
            ? Math.round(
                computeProgressRatio(
                  item.progress.positionSec,
                  item.durationSec || item.progress.durationSec || 0,
                ) * 100,
              )
            : 0;
          const atts = item.attachments || [];

          return (
            <LayerCard
              key={item.id}
              padding="none"
              className={`radio-episode-row${isCurrent ? ' is-playing' : ''}`}
            >
              <div className="radio-episode-main">
                <Button
                  type="button"
                  variant={isCurrent ? 'default' : 'outline'}
                  size="icon-sm"
                  className="radio-episode-play-btn"
                  aria-label={`Play ${item.title}`}
                  onClick={() =>
                    onPlayAudio(item, items, title.posterUrl || null)
                  }
                >
                  {isCurrent ? (
                    <Volume2 size={15} strokeWidth={1.8} aria-hidden="true" />
                  ) : (
                    <Play size={15} strokeWidth={1.8} aria-hidden="true" />
                  )}
                </Button>

                <div
                  className="radio-episode-info"
                  onClick={() =>
                    onPlayAudio(item, items, title.posterUrl || null)
                  }
                >
                  <div className="radio-episode-title-line">
                    <span className="radio-episode-idx">
                      {ep.code || `#${item.partIndex}`}
                    </span>
                    <strong className="radio-episode-title" title={item.title}>
                      {item.title}
                    </strong>
                    {isCurrent && (
                      <Badge variant="soft" tone="info">
                        Playing
                      </Badge>
                    )}
                    {item.progress?.completed && (
                      <Badge variant="outline">Done</Badge>
                    )}
                  </div>

                  <div className="radio-episode-sub">
                    <span>{item.container.toUpperCase()}</span>
                    {item.durationSec || item.progress?.durationSec ? (
                      <span>
                        ·{' '}
                        {formatClock(
                          item.durationSec || item.progress?.durationSec || 0,
                        )}
                      </span>
                    ) : null}
                    {item.progress &&
                    !item.progress.completed &&
                    item.progress.positionSec > 0 ? (
                      <span>
                        · {formatClock(item.progress.positionSec)} played
                      </span>
                    ) : null}
                    <span>· {formatBytes(item.sizeBytes)}</span>
                  </div>

                  {pct > 0 && (
                    <div className="radio-progress-track" aria-hidden="true">
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>

                <div className="radio-episode-actions">
                  {atts.map((att) =>
                    att.kind === 'image' ? (
                      <Button
                        key={att.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        icon={
                          <ImageIcon
                            size={13}
                            strokeWidth={1.6}
                            aria-hidden="true"
                          />
                        }
                        onClick={() => onOpenAttachmentImage(att)}
                      >
                        Mindmap
                      </Button>
                    ) : (
                      <div key={att.id} className="radio-att-pair">
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          icon={
                            <FileText
                              size={13}
                              strokeWidth={1.6}
                              aria-hidden="true"
                            />
                          }
                        >
                          <a href={att.url} target="_blank" rel="noreferrer">
                            {att.ext.toUpperCase()}
                          </a>
                        </Button>
                        <Button
                          asChild
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Download ${att.filename}`}
                        >
                          <a href={att.downloadUrl} download={att.filename}>
                            <Download
                              size={13}
                              strokeWidth={1.6}
                              aria-hidden="true"
                            />
                          </a>
                        </Button>
                      </div>
                    ),
                  )}
                  <CurationActions
                    kind="media_item"
                    id={item.id}
                    title={item.title}
                    liked={item.liked}
                    marked={item.marked}
                  />
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Download ${item.filename}`}
                  >
                    <a
                      href={cinemaStreamUrl(item.id, true)}
                      download={item.filename}
                    >
                      <Download
                        size={14}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                    </a>
                  </Button>
                </div>
              </div>
            </LayerCard>
          );
        })}
      </div>
    ) : (
      <Empty
        className="empty"
        icon={<Radio size={32} strokeWidth={1.5} aria-hidden="true" />}
        title="No matching episodes"
        description="Try another filter keyword."
      />
    );

  const filterSearchField = (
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
          type="button"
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

      <LayerCard padding="none" className="cinema-hero" style={heroVars}>
        <div className="cinema-hero-ambient" aria-hidden="true" />

        <div className="cinema-hero-inner">
          <div className="cinema-hero-poster-col">
            <CinemaPoster item={title} size="hero" showBilling={false} />
          </div>

          <div className="cinema-hero-meta-col">
            <div className="cinema-hero-eyebrow">
              <span>AUDIO PROGRAM</span>
              {title.containers.map((c) => (
                <span key={c} className="cinema-hero-spec">
                  {c.toUpperCase()}
                </span>
              ))}
            </div>

            <h1 className="cinema-hero-title">{title.title}</h1>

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
                  onClick={() =>
                    onPlayAudio(primaryItem, items, title.posterUrl || null)
                  }
                >
                  {resumeProgress
                    ? `Resume · ${formatClock(resumeProgress.positionSec)}`
                    : 'Listen Now'}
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

            <dl className="cinema-hero-stats">
              {heroStats.map((stat) => (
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

            <div className="cinema-folder-path">
              <FolderOpen size={13} strokeWidth={1.6} aria-hidden="true" />
              <code>{title.relDir}</code>
            </div>
          </div>
        </div>
      </LayerCard>

      {showLevelAttachments.length > 0 && (
        <LayerCard className="course-attachments-card">
          <LayerCard.Header divided>
            <LayerCard.Title>
              Show Notes &amp; Attachments (
              {format(showLevelAttachments.length)})
            </LayerCard.Title>
          </LayerCard.Header>
          <LayerCard.Body className="course-attachments-list">
            {showLevelAttachments.map((att) => (
              <div key={att.id} className="course-attachment-row">
                <div className="course-attachment-meta">
                  {att.kind === 'image' ? (
                    <ImageIcon size={15} strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <FileText size={15} strokeWidth={1.6} aria-hidden="true" />
                  )}
                  <span className="course-attachment-name" title={att.filename}>
                    {att.filename}
                  </span>
                  <span className="course-attachment-size">
                    {formatBytes(att.sizeBytes)}
                  </span>
                </div>
                <div className="course-attachment-btns">
                  {att.kind === 'image' ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenAttachmentImage(att)}
                    >
                      Preview
                    </Button>
                  ) : att.kind === 'pdf' ? (
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      icon={
                        <ExternalLink
                          size={13}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      }
                    >
                      <a href={att.url} target="_blank" rel="noreferrer">
                        Open
                      </a>
                    </Button>
                  ) : null}
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    icon={
                      <Download
                        size={13}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    }
                  >
                    <a href={att.downloadUrl} download={att.filename}>
                      Download
                    </a>
                  </Button>
                </div>
              </div>
            ))}
          </LayerCard.Body>
        </LayerCard>
      )}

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
                    {s.title} <Badge>{s.itemCount}</Badge>
                  </TabsTrigger>
                ))}
              </TabsList>
            </HorizontalScrollStrip>

            {filterSearchField}
          </div>

          {seasons.map((s) => (
            <TabsContent key={s.id} value={s.id}>
              {seasonTab === s.id && renderEpisodeList(itemsForView)}
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <section className="gallery-section">
          <div className="tabs-toolbar cinema-seasons-bar">
            <span className="cinema-list-heading">
              {plural(itemsForView.length, 'episode')}
            </span>
            {items.length > 1 && filterSearchField}
          </div>
          {renderEpisodeList(itemsForView)}
        </section>
      )}
    </div>
  );
}
