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
import { CurationActions, ModelSkeleton, format } from '../components/ui';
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

  const heroTheme = buildPosterTheme(title.id || title.title);
  const heroVars = {
    '--poster-base': heroTheme.base,
    '--poster-deep': heroTheme.deep,
    '--poster-glow-a': heroTheme.glowA,
    '--poster-glow-b': heroTheme.glowB,
    '--poster-accent': heroTheme.accent,
  } as CSSProperties;

  const renderAttachmentActions = (att: MediaAttachment) => (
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
          const itemAtts = item.attachments || [];

          return (
            <LayerCard key={item.id} className="cinema-episode-card">
              <button
                type="button"
                className="cinema-episode-hit"
                onClick={() => onPlayItem(item, items)}
              >
                <div className="cinema-episode-thumb" style={thumbVars}>
                  <span className="cinema-episode-code">
                    {ep.code || `#${item.partIndex}`}
                  </span>
                  <span className="cinema-episode-play-pill">
                    <Play size={14} strokeWidth={1.8} aria-hidden="true" />
                    {item.progress &&
                    !item.progress.completed &&
                    item.progress.positionSec >= 10
                      ? `Resume ${formatClock(item.progress.positionSec)}`
                      : 'Play'}
                  </span>
                  {progressPct > 0 && (
                    <span
                      className="cinema-episode-progress"
                      aria-hidden="true"
                    >
                      <span style={{ width: `${progressPct}%` }} />
                    </span>
                  )}
                </div>
                <div className="cinema-episode-body">
                  <div className="cinema-episode-title" title={item.title}>
                    {item.title}
                  </div>
                  <div className="cinema-episode-meta">
                    <span>{item.container.toUpperCase()}</span>
                    {item.durationSec ? (
                      <span>· {formatClock(item.durationSec)}</span>
                    ) : null}
                    <span>· {formatBytes(item.sizeBytes)}</span>
                  </div>
                </div>
              </button>
              <div className="cinema-episode-foot">
                <div className="cinema-episode-badges">
                  {item.subtitles.length > 0 && (
                    <Badge variant="outline">
                      <Subtitles
                        size={11}
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />{' '}
                      {item.subtitles.length}
                    </Badge>
                  )}
                  {itemAtts.map((att) =>
                    att.kind === 'image' && onOpenAttachmentImage ? (
                      <Button
                        key={att.id}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onOpenAttachmentImage(att)}
                      >
                        <Paperclip
                          size={12}
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                        {att.filename}
                      </Button>
                    ) : (
                      <Button key={att.id} asChild variant="ghost" size="sm">
                        <a
                          href={att.kind === 'pdf' ? att.url : att.downloadUrl}
                          target={att.kind === 'pdf' ? '_blank' : undefined}
                          rel={att.kind === 'pdf' ? 'noreferrer' : undefined}
                          download={
                            att.kind !== 'pdf' ? att.filename : undefined
                          }
                        >
                          <Paperclip
                            size={12}
                            strokeWidth={1.6}
                            aria-hidden="true"
                          />
                          {att.filename}
                        </a>
                      </Button>
                    ),
                  )}
                </div>
                <div className="cinema-episode-actions">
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
        icon={<Film size={24} strokeWidth={1.4} aria-hidden="true" />}
        title="No matching lessons"
        description="Try another filter keyword."
      />
    );

  return (
    <div className="page-stack view-enter">
      <div className="cinema-hero" style={heroVars}>
        {onBack && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="cinema-hero-back"
            icon={<ArrowLeft size={14} strokeWidth={1.6} aria-hidden="true" />}
            onClick={onBack}
          >
            {backLabel || 'Back'}
          </Button>
        )}

        <div className="cinema-hero-main">
          <div className="cinema-hero-poster">
            <CinemaPoster item={title} size="hero" showBilling={false} />
          </div>

          <div className="cinema-hero-info">
            <div className="cinema-hero-badges">
              <Badge variant="outline">{title.seriesName}</Badge>
              {seasons.length > 0 && (
                <Badge variant="outline">
                  <Layers size={12} strokeWidth={1.6} aria-hidden="true" />{' '}
                  {plural(seasons.length, 'chapter')}
                </Badge>
              )}
              <Badge variant="outline">
                <Film size={12} strokeWidth={1.6} aria-hidden="true" />{' '}
                {plural(items.length, 'lesson')}
              </Badge>
              {(detail.attachments?.length || 0) > 0 && (
                <Badge variant="outline">
                  <Paperclip size={12} strokeWidth={1.6} aria-hidden="true" />{' '}
                  {plural(detail.attachments!.length, 'attachment')}
                </Badge>
              )}
              <Badge variant="outline">
                <HardDrive size={12} strokeWidth={1.6} aria-hidden="true" />{' '}
                {formatBytes(title.sizeBytes)}
              </Badge>
            </div>

            <h1 className="cinema-hero-title">{title.title}</h1>

            <div className="cinema-hero-cta">
              {primaryItem && (
                <Button
                  type="button"
                  size="md"
                  icon={<Play size={15} strokeWidth={1.8} aria-hidden="true" />}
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
              />
            </div>
          </div>
        </div>
      </div>

      {visibleAttachments.length > 0 && (
        <LayerCard className="course-attachments-card">
          <LayerCard.Header divided>
            <LayerCard.Title>
              Course Materials ({format(visibleAttachments.length)})
            </LayerCard.Title>
          </LayerCard.Header>
          <LayerCard.Body className="course-attachments-list">
            {visibleAttachments.map(renderAttachmentActions)}
          </LayerCard.Body>
        </LayerCard>
      )}

      <div className="toolbar">
        <div className="search-field">
          <Search
            size={15}
            strokeWidth={1.6}
            className="search-field-icon"
            aria-hidden="true"
          />
          <Input
            aria-label="Filter lessons"
            placeholder="Filter lessons…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="search-field-input"
          />
          {filter && (
            <button
              type="button"
              className="search-field-clear"
              aria-label="Clear filter"
              onClick={() => setFilter('')}
            >
              <X size={14} strokeWidth={1.6} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {seasons.length > 0 ? (
        <Tabs value={seasonTab} onValueChange={setSeasonTab}>
          <TabsList>
            {seasons.map((s) => (
              <TabsTrigger key={s.id} value={s.id}>
                {s.title} ({s.itemCount})
              </TabsTrigger>
            ))}
          </TabsList>
          {seasons.map((s) => (
            <TabsContent key={s.id} value={s.id}>
              {renderLessonGrid(itemsForView)}
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        renderLessonGrid(itemsForView)
      )}
    </div>
  );
}
