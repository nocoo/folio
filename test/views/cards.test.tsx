import { test, expect } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@nocoo/basalt';
import {
  AlbumSkeleton,
  CinemaTitleSkeleton,
  FolioPageHeader,
  GalleryCard,
  HorizontalScrollStrip,
  Loading,
  MasonrySkeleton,
  ModelSkeleton,
  PageBar,
  SettingsSkeleton,
  StatsStrip,
} from '../../src/components/ui';
import { paginate } from '../../src/viewmodels';

test('gallery cards expose Basalt structure and accessible favorite actions', () => {
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <GalleryCard
        id="album"
        title="No.1300"
        subtitle="Clara Lin"
        date="2026-01-02"
        badge="Editorial"
        album={null}
        chips={['12 frames', 'Clara Lin']}
        open={() => {}}
      />
    </TooltipProvider>,
  );
  expect(html).toContain('data-card-structured="true"');
  expect(html).toContain('data-slot="card-body"');
  expect(html).toContain('data-slot="card-footer"');
  expect(html).toContain('aria-label="Open No.1300"');
  expect(html).toContain('aria-label="Add No.1300 to Favorites"');
  expect(html).toContain('aria-label="Bookmark No.1300"');
  expect(html).toContain('aria-pressed="false"');
  expect(html).toContain('2026-01-02');
  expect(html).toContain('12 frames');
});

test('pagination and skeletons render accessible Basalt states', () => {
  const value = paginate(
    Array.from({ length: 125 }, (_, i) => i),
    2,
  );
  const html = renderToStaticMarkup(
    <PageBar value={value} change={() => {}} />,
  );
  expect(html).toContain('Showing 101–125 of 125');
  expect(html).toContain('aria-live="polite"');
  expect(html).toContain('data-slot="pagination"');
  expect(html).toContain('aria-label="Previous page"');
  expect(html).toContain('aria-label="Next page"');
  expect(html).toContain('aria-current="page"');
  const skeleton = renderToStaticMarkup(<Loading />);
  expect(skeleton).toContain('aria-label="Loading archive"');
  expect(skeleton.match(/data-slot="skeleton"/g)).toHaveLength(24);
  const alignedSkeleton = renderToStaticMarkup(<Loading columns={6} />);
  expect(alignedSkeleton.match(/data-slot="skeleton"/g)).toHaveLength(36);

  // Route-matched skeleton variants mirror actual grid classes and aspect ratios
  const cinemaSkel = renderToStaticMarkup(
    <Loading variant="cinema" columns={4} />,
  );
  expect(cinemaSkel).toContain('cinema-grid');
  expect(cinemaSkel).toContain('skeleton-cover-poster');
  expect(cinemaSkel).toContain('cinema-card-footer');

  const eventSkel = renderToStaticMarkup(
    <Loading variant="timeline_event" columns={4} showYearHeader />,
  );
  expect(eventSkel).toContain('timeline-year-sections');
  expect(eventSkel).toContain('timeline-event-grid');
  expect(eventSkel).toContain('skeleton-cover-landscape');

  const photoSkel = renderToStaticMarkup(
    <Loading variant="photo" columns={5} />,
  );
  expect(photoSkel).toContain('curated-photo-grid');
  expect(photoSkel).toContain('skeleton-photo-card');

  const titleDetailSkel = renderToStaticMarkup(<CinemaTitleSkeleton />);
  expect(titleDetailSkel).toContain('aria-label="Loading cinema title"');
  expect(titleDetailSkel).toContain('cinema-hero');
  expect(titleDetailSkel).toContain('skeleton-cover-poster');
  expect(titleDetailSkel).toContain('cinema-episode-grid');
  expect(titleDetailSkel).toContain('skeleton-ep-thumb');

  const masonrySkel = renderToStaticMarkup(
    <MasonrySkeleton columns={4} preset="mixed" showHeader showFilters />,
  );
  expect(masonrySkel).toContain('photo-skeleton-col');
  expect(masonrySkel).toContain('aspect-ratio:3 / 2');

  const albumSkel = renderToStaticMarkup(<AlbumSkeleton columns={3} />);
  expect(albumSkel).toContain('aria-label="Loading photo set"');
  expect(albumSkel).toContain('aspect-ratio:3 / 4');

  const modelSkel = renderToStaticMarkup(<ModelSkeleton columns={4} />);
  expect(modelSkel).toContain('aria-label="Loading subject"');
  expect(modelSkel).toContain('profile-cover');

  const settingsSkel = renderToStaticMarkup(<SettingsSkeleton />);
  expect(settingsSkel).toContain('aria-label="Loading settings"');
  expect(settingsSkel).toContain('settings-stack');
});

test('compact FolioPageHeader places 2-3 core stats beside h1 with popup trigger and horizontal scroll strips', () => {
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <FolioPageHeader
        title="Movies"
        onBack={() => {}}
        stats={[
          {
            key: 'titles',
            core: true,
            label: '108 titles',
            title: 'Titles',
            value: '108',
          },
          {
            key: 'videos',
            core: true,
            label: '109 videos',
            title: 'Videos',
            value: '109',
          },
          {
            key: 'size',
            core: true,
            label: '11.4 MB',
            title: 'Storage',
            value: '11.4 MB',
          },
          {
            key: 'subtitles',
            label: '54 subtitles',
            title: 'Subtitles',
            value: '54',
          },
          {
            key: 'uhd',
            label: '40 4K',
            title: '4K UHD',
            value: '40',
          },
        ]}
        filters={
          <HorizontalScrollStrip
            className="filters-strip"
            trackClassName="filters-row"
          >
            <span>Filter A</span>
          </HorizontalScrollStrip>
        }
      />
    </TooltipProvider>,
  );

  // Heading remains pure text without embedded stat copy
  expect(html).toContain('<h1 class="folio-header-title">Movies</h1>');
  // Core 3 stats render inline with +2 overflow popover trigger
  expect(html).toContain('108 titles');
  expect(html).toContain('109 videos');
  expect(html).toContain('11.4 MB');
  expect(html).toContain('data-extra-count="2"');
  expect(html).toContain('+2');
  expect(html).not.toContain('54 subtitles');
  // Scroll strip renders horizontal track wrapper
  expect(html).toContain('scroll-strip-wrap filters-strip');
  expect(html).toContain('scroll-strip-track filters-row');

  // Supports label + value shorthand (used by Books/Courses/Radio views)
  const shorthand = renderToStaticMarkup(
    <StatsStrip
      items={[
        { key: 'works', label: 'Works', value: '42', core: true },
        { key: 'size', label: 'Size', value: '1.8 GB', core: true },
      ]}
    />,
  );
  expect(shorthand).toContain('42 works');
  expect(shorthand).toContain('1.8 GB');
  expect(shorthand).toContain('stats-strip-static');
});
