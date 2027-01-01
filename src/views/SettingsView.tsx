import { useState } from 'react';
import { Badge, Button, Input, LayerCard, Switch } from '@nocoo/basalt';
import {
  FolderPlus,
  HardDrive,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
} from '@nocoo/basalt/icons';
import type {
  MediaRoot,
  SeriesPayload,
  SeriesUiPreset,
  Settings,
} from '../api/types';
import { Choice, FolioPageHeader } from '../components/ui';

const scannedLabel = (data: SeriesPayload) => {
  const last = data.stats.lastScan;
  return last?.finishedAt
    ? `Indexed ${new Date(last.finishedAt).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })} · ${last.duration} ms`
    : 'Not indexed yet';
};

export function SettingsView({
  settings,
  data,
  scanning,
  onBack,
  backLabel,
  save,
  scan,
  lock,
  onAddRoot,
  onDeleteRoot,
  onAddCinemaLibrary,
  onToggleSeries,
  onDeleteSeries,
}: {
  settings: Settings | null;
  data: SeriesPayload;
  scanning: boolean;
  onBack?: () => void;
  backLabel?: string;
  save: (patch: Partial<Settings>) => void;
  scan: () => void;
  lock: () => void;
  onAddRoot?: (root: {
    id: string;
    name: string;
    path: string;
  }) => Promise<void>;
  onDeleteRoot?: (id: string) => Promise<void>;
  onAddCinemaLibrary?: (config: {
    id: string;
    name: string;
    domain?: 'cinema' | 'timeline';
    uiPreset: SeriesUiPreset;
    rootId: string | null;
    dir: string;
    kind: 'cinema_folder' | 'cinema_tv' | 'timeline_year';
    group: string;
  }) => Promise<void>;
  onToggleSeries?: (id: string, enabled: boolean) => Promise<void>;
  onDeleteSeries?: (id: string) => Promise<void>;
}) {
  const roots: MediaRoot[] = settings?.roots ?? [];
  const allSeries = settings?.series ?? [];
  const visualSeries = allSeries.filter(
    (s) => s.domain !== 'cinema' && s.domain !== 'timeline',
  );
  const managedSeries = allSeries.filter(
    (s) => s.domain === 'cinema' || s.domain === 'timeline',
  );
  const sources = visualSeries
    .filter((s) => s.enabled)
    .flatMap((s) => s.sources.map((source) => ({ id: s.id, ...source })));

  const [rootId, setRootId] = useState('');
  const [rootName, setRootName] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [savingRoot, setSavingRoot] = useState(false);

  const [libId, setLibId] = useState('');
  const [libName, setLibName] = useState('');
  const [libPreset, setLibPreset] = useState<SeriesUiPreset>('movie');
  const [libRootId, setLibRootId] = useState<string>('');
  const [libDir, setLibDir] = useState('');
  const [libKind, setLibKind] = useState<
    'cinema_folder' | 'cinema_tv' | 'timeline_year'
  >('cinema_folder');
  const [savingLib, setSavingLib] = useState(false);

  const handleAddRoot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddRoot || !rootId.trim() || !rootPath.trim()) return;
    setSavingRoot(true);
    try {
      await onAddRoot({
        id: rootId.trim().toLowerCase(),
        name: rootName.trim() || rootId.trim(),
        path: rootPath.trim(),
      });
      setRootId('');
      setRootName('');
      setRootPath('');
    } finally {
      setSavingRoot(false);
    }
  };

  const handleAddLibrary = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveDir =
      libDir.trim() || (libKind === 'timeline_year' ? '.' : '');
    if (
      !onAddCinemaLibrary ||
      !libId.trim() ||
      !libName.trim() ||
      !effectiveDir
    )
      return;
    setSavingLib(true);
    try {
      const isTimeline = libKind === 'timeline_year';
      await onAddCinemaLibrary({
        id: libId.trim().toLowerCase(),
        name: libName.trim(),
        domain: isTimeline ? 'timeline' : 'cinema',
        uiPreset: isTimeline ? 'timeline' : libPreset,
        rootId: libRootId || null,
        dir: effectiveDir,
        kind: libKind,
        group: isTimeline ? 'Timeline' : libName.trim(),
      });
      setLibId('');
      setLibName('');
      setLibDir('');
    } finally {
      setSavingLib(false);
    }
  };

  return (
    <div className="page-stack settings-stack view-enter">
      <FolioPageHeader title="Settings" onBack={onBack} backLabel={backLabel} />

      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>Access</LayerCard.Title>
        </LayerCard.Header>
        <LayerCard.Body className="settings-body">
          <label className="setting-row inline">
            <span>PIN lock</span>
            <Switch
              aria-label="PIN lock"
              checked={settings?.pinEnabled ?? true}
              onCheckedChange={(pinEnabled) => save({ pinEnabled })}
            />
          </label>
          <label className="setting-row">
            <span>PIN</span>
            <Input
              key={settings?.pin || 'pin'}
              aria-label="PIN"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={settings?.pin || ''}
              maxLength={8}
              className="setting-input"
              disabled={settings ? !settings.pinEnabled : false}
              onBlur={(e) => {
                if (e.target.value !== settings?.pin)
                  save({ pin: e.target.value });
              }}
            />
          </label>
        </LayerCard.Body>
        <LayerCard.Footer className="setting-footer">
          <Button
            variant="outline"
            size="sm"
            icon={<Lock size={15} strokeWidth={1.5} aria-hidden="true" />}
            onClick={lock}
          >
            Lock now
          </Button>
        </LayerCard.Footer>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>Visual Archive</LayerCard.Title>
        </LayerCard.Header>
        <LayerCard.Body className="settings-body">
          <label className="setting-row">
            <span>Default media root</span>
            <Input
              key={settings?.mediaRoot || 'root'}
              aria-label="Media root"
              spellCheck={false}
              defaultValue={settings?.mediaRoot || ''}
              className="setting-input mono-input"
              onBlur={(e) => {
                if (e.target.value !== settings?.mediaRoot)
                  save({ mediaRoot: e.target.value });
              }}
            />
          </label>
          {sources.length > 0 && (
            <LayerCard.Well className="source-list">
              {sources.map((source) => (
                <div key={`${source.id}:${source.dir}`} className="source-row">
                  <span className="source-dir" title={source.dir}>
                    {source.dir}
                  </span>
                  <Badge variant="outline">
                    {source.group} · {source.kind}
                  </Badge>
                </div>
              ))}
            </LayerCard.Well>
          )}
        </LayerCard.Body>
        <LayerCard.Footer className="setting-footer">
          <span className="setting-meta">{scannedLabel(data)}</span>
          <Button
            variant="outline"
            size="sm"
            loading={scanning}
            icon={<RefreshCw size={15} strokeWidth={1.5} aria-hidden="true" />}
            onClick={scan}
          >
            Rescan
          </Button>
        </LayerCard.Footer>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>
            Media Roots, Cinema &amp; Timeline Libraries
          </LayerCard.Title>
        </LayerCard.Header>
        <LayerCard.Body className="settings-body">
          {roots.length > 0 && (
            <LayerCard.Well className="source-list">
              {roots.map((r) => (
                <div key={r.id} className="source-row">
                  <span className="source-dir" title={r.path}>
                    <HardDrive
                      size={13}
                      strokeWidth={1.6}
                      style={{ marginRight: 6, verticalAlign: '-2px' }}
                      aria-hidden="true"
                    />
                    <strong>{r.id}</strong> · {r.path}
                  </span>
                  <div className="cinema-settings-row-actions">
                    <Badge variant="outline">{r.name}</Badge>
                    {onDeleteRoot && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove root ${r.id}`}
                        onClick={() => void onDeleteRoot(r.id)}
                      >
                        <Trash2
                          size={14}
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </LayerCard.Well>
          )}

          {onAddRoot && (
            <form className="cinema-settings-form" onSubmit={handleAddRoot}>
              <span className="cinema-settings-heading">Add media root</span>
              <div className="cinema-settings-grid">
                <Input
                  aria-label="Root ID"
                  placeholder="Root ID (e.g. movies)"
                  value={rootId}
                  onChange={(e) => setRootId(e.target.value)}
                />
                <Input
                  aria-label="Root label"
                  placeholder="Label (e.g. Cinema Volume)"
                  value={rootName}
                  onChange={(e) => setRootName(e.target.value)}
                />
                <Input
                  aria-label="Root directory path"
                  placeholder="/path/to/movies"
                  className="mono-input"
                  value={rootPath}
                  onChange={(e) => setRootPath(e.target.value)}
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  loading={savingRoot}
                  icon={<Plus size={14} strokeWidth={1.6} aria-hidden="true" />}
                  disabled={!rootId.trim() || !rootPath.trim()}
                >
                  Add root
                </Button>
              </div>
            </form>
          )}

          {managedSeries.length > 0 && (
            <LayerCard.Well className="source-list">
              {managedSeries.map((s) => (
                <div key={s.id} className="source-row">
                  <span className="source-dir">
                    <strong>{s.name}</strong>
                    {' · '}
                    {s.sources
                      .map((src) => `${src.dir} (${src.kind})`)
                      .join(', ')}
                  </span>
                  <div className="cinema-settings-row-actions">
                    <Badge variant="outline">
                      {s.rootId || 'default'} ·{' '}
                      {s.domain === 'timeline'
                        ? `${s.timelineEvents || 0} events · ${s.timelineAssets || 0} items`
                        : `${s.titles || 0} titles`}
                    </Badge>
                    {onToggleSeries && (
                      <Switch
                        aria-label={`Enable ${s.name}`}
                        checked={s.enabled}
                        onCheckedChange={(checked) =>
                          void onToggleSeries(s.id, checked)
                        }
                      />
                    )}
                    {onDeleteSeries && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove library ${s.name}`}
                        onClick={() => void onDeleteSeries(s.id)}
                      >
                        <Trash2
                          size={14}
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </LayerCard.Well>
          )}

          {onAddCinemaLibrary && (
            <form className="cinema-settings-form" onSubmit={handleAddLibrary}>
              <span className="cinema-settings-heading">
                Add Cinema or Timeline library (Contract A / B / C)
              </span>
              <div className="cinema-settings-grid">
                <Input
                  aria-label="Library ID"
                  placeholder="ID (e.g. timeline or anime)"
                  value={libId}
                  onChange={(e) => setLibId(e.target.value)}
                />
                <Input
                  aria-label="Library name"
                  placeholder="Name (e.g. Photo Timeline)"
                  value={libName}
                  onChange={(e) => setLibName(e.target.value)}
                />
                <Input
                  aria-label="Relative directory"
                  placeholder={
                    libKind === 'timeline_year'
                      ? 'Subdir (default .)'
                      : 'Subdir (e.g. anime or .)'
                  }
                  className="mono-input"
                  value={libDir}
                  onChange={(e) => setLibDir(e.target.value)}
                />
                <Choice
                  label="Directory structure contract"
                  value={libKind}
                  change={(v) => {
                    const next = v as
                      'cinema_folder' | 'cinema_tv' | 'timeline_year';
                    setLibKind(next);
                    if (next === 'timeline_year') {
                      setLibPreset('timeline');
                      if (!libDir.trim()) setLibDir('.');
                    } else if (libPreset === 'timeline') {
                      setLibPreset('movie');
                    }
                  }}
                  options={[
                    {
                      value: 'cinema_folder',
                      label: 'Contract A · 1-level Cinema',
                    },
                    {
                      value: 'cinema_tv',
                      label: 'Contract B · 3-level TV',
                    },
                    {
                      value: 'timeline_year',
                      label: 'Contract C · Year / Event Timeline',
                    },
                  ]}
                />
                {libKind !== 'timeline_year' && (
                  <Choice
                    label="Category preset"
                    value={libPreset}
                    change={(v) => setLibPreset(v as SeriesUiPreset)}
                    options={[
                      { value: 'movie', label: 'Movies' },
                      { value: 'tv', label: 'TV' },
                      { value: 'education', label: 'Education' },
                      { value: 'children', label: 'Children' },
                    ]}
                  />
                )}
                <Choice
                  label="Media root"
                  value={libRootId || '__default__'}
                  change={(v) => setLibRootId(v === '__default__' ? '' : v)}
                  options={[
                    { value: '__default__', label: 'Default media root' },
                    ...roots.map((r) => ({
                      value: r.id,
                      label: `${r.id} (${r.name})`,
                    })),
                  ]}
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  loading={savingLib}
                  icon={
                    <FolderPlus
                      size={14}
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                  }
                  disabled={
                    !libId.trim() ||
                    !libName.trim() ||
                    (libKind !== 'timeline_year' && !libDir.trim())
                  }
                >
                  Add library
                </Button>
              </div>
            </form>
          )}
        </LayerCard.Body>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>Viewing</LayerCard.Title>
        </LayerCard.Header>
        <LayerCard.Body className="settings-body">
          <div className="setting-row inline">
            <span>Slideshow interval</span>
            <Choice
              label="Slideshow interval"
              className="setting-select"
              value={String(settings?.slideInterval || 3)}
              change={(value) => save({ slideInterval: Number(value) })}
              options={[2, 3, 5].map((n) => ({
                value: String(n),
                label: `${n} s`,
              }))}
            />
          </div>
          <div className="setting-row inline">
            <span>Photo columns</span>
            <Choice
              label="Photo columns"
              className="setting-select"
              value={String(settings?.gridColumns || 4)}
              change={(value) => save({ gridColumns: Number(value) })}
              options={[2, 3, 4, 5, 6].map((n) => ({
                value: String(n),
                label: `${n} cols`,
              }))}
            />
          </div>
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
