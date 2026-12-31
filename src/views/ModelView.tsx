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
import { Film, Image as ImageIcon } from '@nocoo/basalt/icons';
import type { Album, Model, Video } from '../api/types';
import {
  albumCaption,
  detailItems,
  issueRange,
  paginationKey,
  plural,
  usePagination,
} from '../viewmodels';
import {
  Choice,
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
  const activeTab =
    videos.length && (tab === 'videos' || !albums.length) ? 'videos' : 'albums';
  const items =
    activeTab === 'videos'
      ? detailItems(videos, group, sort)
      : detailItems(albums, group, sort);
  const pagination = usePagination(
    items,
    paginationKey(model.id, activeTab, group, sort),
  );
  const tabGroups = [
    ...new Set((activeTab === 'videos' ? videos : albums).map((i) => i.group)),
  ];
  const multiGroup = tabGroups.length > 1;
  const range = issueRange(model.first, model.latest);

  const stats = [
    { label: 'Sets', value: format(albums.length) },
    { label: 'Films', value: format(videos.length) },
    { label: 'Frames', value: format(model.images) },
    { label: 'Issues', value: range ?? '—' },
  ];

  return (
    <div className="page-stack view-enter">
      <PageHeader
        title={model.name}
        description={model.groups.join(' · ') || undefined}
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
            <Cover album={model.cover} index={model.coverIndex || 0} eager />
          </div>
          <dl className="profile-stats">
            {stats.map((stat) => (
              <div key={stat.label} className="profile-stat">
                <dt>{stat.label}</dt>
                <dd>{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </LayerCard>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          setTab(value);
          setGroup('all');
        }}
      >
        <div className="tabs-toolbar">
          <TabsList>
            <TabsTrigger value="albums">
              Photo sets <Badge>{albums.length}</Badge>
            </TabsTrigger>
            <TabsTrigger value="videos" disabled={!videos.length}>
              Films <Badge>{videos.length}</Badge>
            </TabsTrigger>
          </TabsList>
          <div className="inline-filters">
            {multiGroup && (
              <Choice
                label="Filter group"
                className="compact-select"
                value={group}
                change={setGroup}
                options={[
                  { value: 'all', label: 'All groups' },
                  ...tabGroups.map((g) => ({ value: g, label: g })),
                ]}
              />
            )}
            <Choice
              label="Sort issues"
              className="compact-select"
              value={sort}
              change={setSort}
              options={[
                { value: 'latest', label: 'Latest first' },
                { value: 'oldest', label: 'Oldest first' },
                ...(multiGroup ? [{ value: 'group', label: 'By group' }] : []),
              ]}
            />
          </div>
        </div>

        <TabsContent value="albums">
          {activeTab === 'albums' &&
            (items.length ? (
              <div className="album-grid">
                {(pagination.items as Album[]).map((a, idx) => (
                  <GalleryCard
                    key={a.id}
                    id={a.id}
                    kind="album"
                    title={a.number === null ? 'Editorial' : issue(a.number)}
                    subtitle={albumCaption(a.title, model.name) || undefined}
                    date={dateOf(a)}
                    badge={multiGroup ? a.group : null}
                    album={a.id}
                    index={a.coverIndex || 0}
                    eager={idx < 10}
                    chips={[plural(a.count, 'frame')]}
                    open={() => openAlbum(a)}
                  />
                ))}
              </div>
            ) : (
              <Empty
                className="empty"
                icon={
                  <ImageIcon size={32} strokeWidth={1.5} aria-hidden="true" />
                }
                title="No photo sets"
              />
            ))}
        </TabsContent>

        <TabsContent value="videos">
          {activeTab === 'videos' &&
            (items.length ? (
              <div className="video-list album-grid">
                {(pagination.items as Video[]).map((v) => (
                  <GalleryCard
                    key={v.id}
                    id={v.id}
                    kind="video"
                    title={
                      v.number === null
                        ? albumCaption(v.title, model.name) || v.title
                        : issue(v.number)
                    }
                    subtitle={
                      v.number === null
                        ? undefined
                        : albumCaption(v.title, model.name) || undefined
                    }
                    date={dateOf(v)}
                    badge={multiGroup ? v.group : null}
                    chips={[v.name.split('.').pop()?.toUpperCase() || 'Video']}
                    video
                    open={() => openVideo(v)}
                  />
                ))}
              </div>
            ) : (
              <Empty
                className="empty"
                icon={<Film size={32} strokeWidth={1.5} aria-hidden="true" />}
                title="No films"
              />
            ))}
        </TabsContent>
      </Tabs>

      <PageBar value={pagination} change={pagination.change} />
    </div>
  );
}
