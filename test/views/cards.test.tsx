import { test, expect } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@nocoo/basalt';
import { GalleryCard, Loading, PageBar } from '../../src/components/ui';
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
  expect(html).toContain('aria-label="Like No.1300"');
  expect(html).toContain('aria-label="Mark No.1300"');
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
});
