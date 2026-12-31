import type { CSSProperties } from 'react';
import { Button } from '@nocoo/basalt';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { Play } from '@nocoo/basalt/icons';
import type { Album } from '../api/types';
import { Choice, Cover, issue } from '../components/ui';

export function AlbumView({
  album,
  grid,
  setGrid,
  open,
}: {
  album: Album;
  grid: number;
  setGrid: (v: number) => void;
  open: (i: number, playing?: boolean) => void;
}) {
  return (
    <div className="page-stack">
      <PageHeader
        title={
          album.number === null ? 'Editorial Session' : issue(album.number)
        }
        description={`${album.title} · ${album.group} · ${album.count} frames`}
        actions={
          <div className="album-actions">
            <Choice
              label="Grid"
              value={String(grid)}
              change={(value) => setGrid(Number(value))}
              options={[2, 3, 4, 5, 6].map((n) => ({
                value: String(n),
                label: `${n} cols`,
              }))}
            />
            <Button
              size="sm"
              icon={<Play size={15} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => open(0, true)}
            >
              Slideshow
            </Button>
          </div>
        }
      />
      <div
        className="photo-grid"
        style={{ '--photo-columns': grid } as CSSProperties}
      >
        {album.images.map((name, i) => (
          <button
            key={name}
            type="button"
            className="photo-tile"
            onClick={() => open(i)}
            aria-label={`Open image ${i + 1}`}
          >
            <Cover album={album.id} index={i} />
            <span className="photo-index">
              {String(i + 1).padStart(2, '0')}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
