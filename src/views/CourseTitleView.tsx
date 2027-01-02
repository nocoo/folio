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
  FileArchive,
  FileText,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Paperclip,
  Play,
  Search,
  Subtitles,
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

function attachmentIcon(kind: MediaAttachment['kind']) {
  if (kind === 'image')
    return <ImageIcon size={15} strokeWidth={1.6} aria-hidden="true" />;
  if (kind === 'archive')
    return <FileArchive size={15} strokeWidth={1.6} aria-hidden="true" />;
  return <FileText size={15} strokeWidth={1.6} aria-hidden="true" />;
}

export function CourseTitleView({
  client,
  titleId,
  scanRevision,
  onBack,
  backLabel,
  onPlayItem,
  onOpenAttachmentImage,
  onLoaded,
  onError,
}: {
  client: Client;
  titleId: string;
  scanRevision: number;
  onBack?: () => void;
  backLabel?: string;
  onPlayItem: (item: CinemaItem, playlist: CinemaItem[]) => void;
  onOpenAttachmentImage?: (att: MediaAttachment) => void;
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
        i.filename.toLowerCase().includes(q),
    );
  }, [detail, seasonTab, filter]);

  const visibleAttachments = useMemo(() => {
    if (!detail?.attachments?.length) return [];
    if (detail.seasons.length > 0 && seasonTab) {
      return detail.attachments.filter(
        (a) => !a.seasonId || a.seasonId === seasonTab,
      );
    }
    return detail.attachments;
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
            label: 'Chapters',
            value: format(seasons.length),
            icon: <Layers size={14} strokeWidth={1.6} aria-hidden="true" />,
          },
        ]
      : []),
    {
      label: 'Lessons',
      value: format(items.length),
      icon: <Film size={14} strokeWidth={1.6} aria-hidden="true" />,
    },
    ...((detail.attachments?.length || 0) > 0
      ? [
          {
            label: 'Materials',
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

  const renderAttachmentRow = (att: MediaAttachment) => (
    <div key={att.id} className="course-attachment-row">
      <div className="course-attachment-meta">
        {attachmentIcon(att.kind)}
        <span className="course-attachment-name" title={att.filename}>
          {att.filename}
        </span>
        <span className="course-attachment-size">
          {formatBytes(att.sizeBytes)}
        </span>
      </div>
      <div className="course-attachment-btns">
        {att.kind === 'image' && onOpenAttachmentImage ? (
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
              <ExternalLink size={13} strokeWidth={1.6} aria-hidden="true" />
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
          icon={<Download size={13} strokeWidth={1.6} aria-hidden="true" />}
        >
          <a href={att.downloadUrl} download={att.filename}>
            Download
          </a>
        </Button>
      </div>
    </div>
  );

  const renderLessonGrid = (list: CinemaItem[]) =>
    list.length ? (
      <div className="cinema-episode-grid">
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
                  item.durationSec || item.progress.durationSec || 0,
                ) * 100,
              )
            : 0;
          const isResumable =
            progressPct > 0 &&
            !item.progress?.completed &&
            (item.progress?.positionSec || 0) >= 10;
          const lessonCode =
            ep.badge || `L${String(item.partIndex).padStart(2, '0')}`;
          const itemAtts = item.attachments || [];

          return (
            <LayerCard
              key={item.id}
              padding="none"
              className="cinema-ep-card"
              data-cinema-episode="true"
            >
              <button
                type="button"
                className="cinema-ep-thumb"
                style={thumbVars}
                aria-label={`Play ${item.title}`}
                onClick={() => onPlayItem(item, items)}
              >
                <div className="cinema-ep-thumb-halo" aria-hidden="true" />
                <span className="cinema-ep-thumb-watermark" aria-hidden="true">
                  {ep.shortNumber}
                </span>

                <div className="cinema-ep-thumb-top">
                  <span className="cinema-ep-pill-code">{lessonCode}</span>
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
                  {item.durationSec ? (
                    <span className="cinema-ep-thumb-zh">
                      {formatClock(item.durationSec)}
                    </span>
                  ) : (
                    <span />
                  )}
                  {item.progress?.completed ? (
                    <span className="cinema-ep-status-tag">Done</span>
                  ) : isResumable ? (
                    <span className="cinema-ep-status-tag">
                      {formatClock(item.progress?.positionSec || 0)}
                    </span>
                  ) : null}
                </div>

                {progressPct > 0 && !item.progress?.completed && (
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
                    <span className="cinema-ep-label">
                      Lesson {ep.shortNumber}
                    </span>
                    {item.durationSec ? (
                      <span className="cinema-ep-date">
                        {formatClock(item.durationSec)}
                      </span>
                    ) : null}
                    <span className="cinema-ep-size">
                      {formatBytes(item.sizeBytes)}
                    </span>
                  </div>
                  <strong className="cinema-ep-title" title={item.title}>
                    {item.title}
                  </strong>
                  <div className="cinema-ep-file" title={item.filename}>
                    {item.filename}
                  </div>
                </div>

                <div className="cinema-ep-specs">
                  <Badge variant="outline">
                    {item.container.toUpperCase()}
                  </Badge>
                  {item.subtitles.length > 0 && (
                    <Badge variant="outline" className="cinema-sub-badge">
                      <Subtitles
                        size={11}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      {item.subtitles.length}
                    </Badge>
                  )}
                  {itemAtts.map((att) =>
                    att.kind === 'image' && onOpenAttachmentImage ? (
                      <button
                        key={att.id}
                        type="button"
                        className="course-att-chip"
                        onClick={() => onOpenAttachmentImage(att)}
                        title={att.filename}
                      >
                        <Paperclip
                          size={11}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <span>{att.filename}</span>
                      </button>
                    ) : (
                      <a
                        key={att.id}
                        className="course-att-chip"
                        href={att.kind === 'pdf' ? att.url : att.downloadUrl}
                        target={att.kind === 'pdf' ? '_blank' : undefined}
                        rel={att.kind === 'pdf' ? 'noreferrer' : undefined}
                        download={att.kind !== 'pdf' ? att.filename : undefined}
                        title={att.filename}
                      >
                        <Paperclip
                          size={11}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        <span>{att.filename}</span>
                      </a>
                    ),
                  )}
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
                      download={item.filename}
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
        title="No matching lessons"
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
        aria-label="Filter lessons"
        placeholder="Filter lessons…"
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
            <CinemaPoster item={title} size="hero" />
          </div>

          <div className="cinema-hero-meta-col">
            <div className="cinema-hero-eyebrow">
              <span>VIDEO COURSE</span>
              {title.resolution && (
                <span className="cinema-hero-spec">{title.resolution}</span>
              )}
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
                  onClick={() => onPlayItem(primaryItem, items)}
                >
                  {resumeProgress
                    ? `Resume · ${formatClock(resumeProgress.positionSec)}`
                    : 'Start Course'}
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

      {visibleAttachments.length > 0 && (
        <LayerCard className="course-attachments-card">
          <LayerCard.Header divided>
            <LayerCard.Title>
              Course Materials ({format(visibleAttachments.length)})
            </LayerCard.Title>
          </LayerCard.Header>
          <LayerCard.Body className="course-attachments-list">
            {visibleAttachments.map(renderAttachmentRow)}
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
              {seasonTab === s.id && renderLessonGrid(itemsForView)}
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <section className="gallery-section">
          <div className="tabs-toolbar cinema-seasons-bar">
            <span className="cinema-list-heading">
              {plural(itemsForView.length, 'lesson')}
            </span>
            {items.length > 1 && filterSearchField}
          </div>
          {renderLessonGrid(itemsForView)}
        </section>
      )}
    </div>
  );
}
