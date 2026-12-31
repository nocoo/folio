import { useEffect, useMemo, useState } from 'react';
import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from '@nocoo/basalt';
import { Empty } from '@nocoo/basalt/components/empty';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { Bookmark, Heart } from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type { Album, Index, Model, Video } from '../api/types';
import {
  type CurationAction,
  type CurationStore,
  albumCaption,
  firstNonEmptyTab,
  issueRange,
  plural,
} from '../viewmodels';
import { GalleryCard, Loading, issue } from '../components/ui';

type ResolvedAlbum = { album: Album; subjectName: string };
type ResolvedVideo = { video: Video; subjectName: string };

export function CurationView({
  action,
  data,
  store,
  client,
  openModel,
  openAlbum,
  openVideo,
}: {
  action: CurationAction;
  data: Index;
  store: CurationStore;
  client: Client;
  openModel: (m: Model) => void;
  openAlbum: (a: Album) => void;
  openVideo: (v: Video) => void;
}) {
  const bucket = action === 'like' ? store.likes : store.marks;
  const [tab, setTab] = useState<'models' | 'albums' | 'videos'>(() =>
    firstNonEmptyTab(bucket),
  );
  const [resolvedAlbums, setResolvedAlbums] = useState<
    Record<string, ResolvedAlbum>
  >({});
  const [resolvedVideos, setResolvedVideos] = useState<
    Record<string, ResolvedVideo>
  >({});
  const [loadingAlbums, setLoadingAlbums] = useState(false);
  const [loadingVideos, setLoadingVideos] = useState(false);

  const modelSet = useMemo(() => new Set(bucket.models), [bucket.models]);
  const models = useMemo(
    () => data.models.filter((m) => modelSet.has(m.id)),
    [data.models, modelSet],
  );

  const albumOwner = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of data.models) {
      for (const a of m.albums) {
        map.set(typeof a === 'string' ? a : a.id, m.name);
      }
    }
    return map;
  }, [data.models]);

  const videoOwnerModel = useMemo(() => {
    const map = new Map<string, Model>();
    for (const m of data.models) {
      for (const v of m.videos) {
        map.set(typeof v === 'string' ? v : v.id, m);
      }
    }
    return map;
  }, [data.models]);

  useEffect(() => {
    const missing = bucket.albums.filter((id) => !resolvedAlbums[id]);
    if (!missing.length) return;
    let cancelled = false;
    setLoadingAlbums(true);
    void Promise.all(
      missing.map(async (id) => {
        try {
          const album = await client.album(id);
          return [
            id,
            { album, subjectName: albumOwner.get(id) || 'Studio' },
          ] as const;
        } catch {
          return null;
        }
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        setResolvedAlbums((prev) => {
          const next = { ...prev };
          for (const entry of entries) {
            if (entry) next[entry[0]] = entry[1];
          }
          return next;
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingAlbums(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bucket.albums, client, albumOwner, resolvedAlbums]);

  useEffect(() => {
    const missing = bucket.videos.filter((id) => !resolvedVideos[id]);
    if (!missing.length) return;
    const ownerIds = new Set<string>();
    for (const id of missing) {
      const owner = videoOwnerModel.get(id);
      if (owner) ownerIds.add(owner.id);
    }
    if (!ownerIds.size) return;
    let cancelled = false;
    setLoadingVideos(true);
    void Promise.all(
      [...ownerIds].map(async (modelId) => {
        try {
          return await client.model(modelId);
        } catch {
          return null;
        }
      }),
    )
      .then((loadedModels) => {
        if (cancelled) return;
        setResolvedVideos((prev) => {
          const next = { ...prev };
          for (const m of loadedModels) {
            if (!m) continue;
            for (const v of m.videos as Video[]) {
              if (typeof v !== 'string') {
                next[v.id] = { video: v, subjectName: m.name };
              }
            }
          }
          return next;
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingVideos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bucket.videos, client, videoOwnerModel, resolvedVideos]);

  const albums = bucket.albums
    .map((id) => resolvedAlbums[id])
    .filter((item): item is ResolvedAlbum => !!item);

  const videos = bucket.videos
    .map((id) => resolvedVideos[id])
    .filter((item): item is ResolvedVideo => !!item);

  const isLike = action === 'like';
  const title = isLike ? 'Likes' : 'Marks';
  const emptyIcon = isLike ? (
    <Heart size={32} strokeWidth={1.5} aria-hidden="true" />
  ) : (
    <Bookmark size={32} strokeWidth={1.5} aria-hidden="true" />
  );
  const empty = (label: string) => (
    <Empty
      className="empty"
      icon={emptyIcon}
      title={`No ${isLike ? 'liked' : 'marked'} ${label}`}
    />
  );

  return (
    <div className="page-stack view-enter">
      <PageHeader title={title} />

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as 'models' | 'albums' | 'videos')}
      >
        <div className="tabs-toolbar">
          <TabsList>
            <TabsTrigger value="models">
              Subjects <Badge>{models.length}</Badge>
            </TabsTrigger>
            <TabsTrigger value="albums">
              Photo sets <Badge>{bucket.albums.length}</Badge>
            </TabsTrigger>
            <TabsTrigger value="videos">
              Films <Badge>{bucket.videos.length}</Badge>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="models">
          {tab === 'models' &&
            (models.length ? (
              <div className="model-grid">
                {models.map((m, idx) => (
                  <GalleryCard
                    key={m.id}
                    id={m.id}
                    kind="model"
                    title={m.name}
                    album={m.cover}
                    index={m.coverIndex || 0}
                    eager={idx < 8}
                    badge={issueRange(m.first, m.latest)}
                    chips={[
                      plural(m.albums.length, 'set'),
                      plural(m.images, 'frame'),
                    ]}
                    open={() => openModel(m)}
                  />
                ))}
              </div>
            ) : (
              empty('subjects')
            ))}
        </TabsContent>

        <TabsContent value="albums">
          {tab === 'albums' &&
            (loadingAlbums && !albums.length ? (
              <Loading />
            ) : albums.length ? (
              <div className="album-grid">
                {albums.map(({ album, subjectName }, idx) => (
                  <GalleryCard
                    key={album.id}
                    id={album.id}
                    kind="album"
                    title={
                      album.number === null ? 'Editorial' : issue(album.number)
                    }
                    subtitle={subjectName}
                    badge={album.group}
                    album={album.id}
                    index={album.coverIndex || 0}
                    eager={idx < 8}
                    chips={[plural(album.count, 'frame')]}
                    open={() => openAlbum(album)}
                  />
                ))}
              </div>
            ) : (
              empty('photo sets')
            ))}
        </TabsContent>

        <TabsContent value="videos">
          {tab === 'videos' &&
            (loadingVideos && !videos.length ? (
              <Loading />
            ) : videos.length ? (
              <div className="video-list album-grid">
                {videos.map(({ video, subjectName }) => (
                  <GalleryCard
                    key={video.id}
                    id={video.id}
                    kind="video"
                    title={
                      video.number === null
                        ? albumCaption(video.title, subjectName) || video.title
                        : issue(video.number)
                    }
                    subtitle={subjectName}
                    badge={video.group}
                    chips={[
                      video.name.split('.').pop()?.toUpperCase() || 'Video',
                    ]}
                    video
                    open={() => openVideo(video)}
                  />
                ))}
              </div>
            ) : (
              empty('films')
            ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}
