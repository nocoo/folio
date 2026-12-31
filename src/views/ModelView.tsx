import {
  Badge,
  LayerCard,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@nocoo/basalt/components/select';
import type { Album, Model, Video } from '../api/types';
import { detailItems, paginationKey, usePagination } from '../viewmodels';
import {
  Cover,
  CurationActions,
  GalleryCard,
  PageBar,
  format,
  issue,
} from '../components/ui';

const dateOf = (item: { date?: string | null; title: string }) =>
  item.date || item.title.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] || null;

export function ModelView({
  model,
  tab,
  setTab,
  group,
  setGroup,
  sort,
  setSort,
  openAlbum,
  openVideo,
}: {
  model: Model;
  tab: string;
  setTab: (v: string) => void;
  group: string;
  setGroup: (v: string) => void;
  sort: string;
  setSort: (v: string) => void;
  openAlbum: (v: Album) => void;
  openVideo: (v: Video) => void;
}) {
  const albums = model.albums as Album[];
  const videos = model.videos as Video[];
  const items =
    tab === 'videos'
      ? detailItems(videos, group, sort)
      : detailItems(albums, group, sort);
  const pagination = usePagination(
    items,
    paginationKey(model.id, tab, group, sort),
  );

  return (
    <div className="page-stack view-enter">
      <PageHeader
        title={model.name}
        description={`${model.series} · ${model.groups.join(' · ')}`}
        actions={
          <CurationActions
            kind="model"
            id={model.id}
            title={model.name}
            variant="outline"
          />
        }
      />

      <LayerCard className="profile-card">
        <div className="profile-layout">
          <div className="profile-cover">
            <Cover album={model.cover} index={model.coverIndex || 0} />
          </div>
          <div className="profile-stats">
            <div className="profile-stat">
              <strong>{albums.length}</strong>
              <span>Photo sets</span>
            </div>
            <div className="profile-stat">
              <strong>{format(model.images)}</strong>
              <span>Frames</span>
            </div>
            <div className="profile-stat">
              <strong>{videos.length}</strong>
              <span>Films</span>
            </div>
            <div className="profile-stat">
              <strong>
                {model.first === null
                  ? '—'
                  : model.first === model.latest
                    ? issue(model.first)
                    : `${issue(model.first)} – ${issue(model.latest)}`}
              </strong>
              <span>Issue range</span>
            </div>
          </div>
        </div>
      </LayerCard>

      <Tabs value={tab} onValueChange={setTab}>
        <div className="tabs-toolbar">
          <TabsList>
            <TabsTrigger value="albums">
              Photo sets <Badge>{albums.length}</Badge>
            </TabsTrigger>
            <TabsTrigger value="videos">
              Films <Badge>{videos.length}</Badge>
            </TabsTrigger>
          </TabsList>
          <div className="inline-filters">
            <Select value={group} onValueChange={setGroup}>
              <SelectTrigger
                aria-label="Filter group"
                className="compact-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All groups</SelectItem>
                {model.groups.map((g) => (
                  <SelectItem key={g} value={g}>
                    {g}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger
                aria-label="Sort issues"
                className="compact-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="latest">Latest first</SelectItem>
                <SelectItem value="oldest">Oldest first</SelectItem>
                <SelectItem value="group">Group</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="gallery-section">
          <SectionRule
            title={
              tab === 'videos'
                ? `${items.length} Films`
                : `${items.length} Photo sets`
            }
          />

          <TabsContent value="albums">
            {tab === 'albums' && (
              <>
                <div className="album-grid">
                  {(pagination.items as Album[]).map((a, idx) => (
                    <GalleryCard
                      key={a.id}
                      id={a.id}
                      kind="album"
                      title={a.number === null ? 'Editorial' : issue(a.number)}
                      subtitle={a.title}
                      date={dateOf(a)}
                      badge={a.group}
                      album={a.id}
                      index={a.coverIndex || 0}
                      eager={idx < 10}
                      chips={[`${a.count} frames`, model.name]}
                      open={() => openAlbum(a)}
                    />
                  ))}
                </div>
                {!items.length && (
                  <Empty
                    className="empty"
                    title="No photo sets yet."
                    description="Try another group or refresh the index."
                  />
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="videos">
            {tab === 'videos' && (
              <>
                <div className="video-list album-grid">
                  {(pagination.items as Video[]).map((v) => (
                    <GalleryCard
                      key={v.id}
                      id={v.id}
                      kind="video"
                      title={v.title}
                      subtitle={model.name}
                      date={dateOf(v)}
                      badge={v.number === null ? v.group : issue(v.number)}
                      chips={[
                        v.group,
                        v.name.split('.').pop()?.toUpperCase() || 'Video',
                      ]}
                      video
                      open={() => openVideo(v)}
                    />
                  ))}
                </div>
                {!items.length && (
                  <Empty
                    className="empty"
                    title="No films yet."
                    description="Try another group or refresh the index."
                  />
                )}
              </>
            )}
          </TabsContent>
        </div>
      </Tabs>

      {items.length > 0 && (
        <PageBar value={pagination} change={pagination.change} />
      )}
    </div>
  );
}
