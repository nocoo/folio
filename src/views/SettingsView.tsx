import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  Input,
  LayerCard,
  Switch,
} from '@nocoo/basalt';
import {
  AlertTriangle,
  Check,
  FolderPlus,
  Globe,
  HardDrive,
  Image,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from '@nocoo/basalt/icons';
import type { Client } from '../api/client';
import type {
  MediaRoot,
  MetadataStatusResponse,
  MetadataTestResponse,
  PinScopes,
  SeriesDomain,
  SeriesPayload,
  SeriesUiPreset,
  Settings,
} from '../api/types';
import {
  CANONICAL_MODULES,
  formatBytes,
  moduleLabel,
  plural,
} from '../viewmodels';
import { Choice, FolioPageHeader, SettingsSkeleton } from '../components/ui';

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
  client,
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
  client?: Client;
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
    domain?: 'cinema' | 'timeline' | 'books' | 'courses' | 'radio';
    uiPreset: SeriesUiPreset;
    rootId: string | null;
    dir: string;
    kind:
      | 'cinema_folder'
      | 'cinema_tv'
      | 'timeline_year'
      | 'books'
      | 'courses'
      | 'radio';
    group: string;
  }) => Promise<void>;
  onToggleSeries?: (id: string, enabled: boolean) => Promise<void>;
  onDeleteSeries?: (id: string) => Promise<void>;
}) {
  const roots: MediaRoot[] = settings?.roots ?? [];
  const allSeries = settings?.series ?? [];
  const isManagedDomain = (d?: string) =>
    d === 'cinema' ||
    d === 'timeline' ||
    d === 'books' ||
    d === 'courses' ||
    d === 'radio';
  const visualSeries = allSeries.filter((s) => !isManagedDomain(s.domain));
  const managedSeries = allSeries.filter((s) => isManagedDomain(s.domain));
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
    | 'cinema_folder'
    | 'cinema_tv'
    | 'timeline_year'
    | 'books'
    | 'courses'
    | 'radio'
  >('cinema_folder');
  const [savingLib, setSavingLib] = useState(false);

  const [tmdbTokenInput, setTmdbTokenInput] = useState('');
  const [tmdbProxyInput, setTmdbProxyInput] = useState(
    settings?.tmdbProxyUrl || '',
  );
  const [tmdbApiBaseInput, setTmdbApiBaseInput] = useState(
    settings?.tmdbApiBase || 'https://api.themoviedb.org',
  );
  const [tmdbImageBaseInput, setTmdbImageBaseInput] = useState(
    settings?.tmdbImageBase || 'https://image.tmdb.org',
  );
  const [metaStatus, setMetaStatus] = useState<MetadataStatusResponse | null>(
    null,
  );
  const [testResult, setTestResult] = useState<MetadataTestResponse | null>(
    null,
  );
  const [testingConn, setTestingConn] = useState(false);
  const [metaBusy, setMetaBusy] = useState(false);

  useEffect(() => {
    setTmdbProxyInput(settings?.tmdbProxyUrl || '');
    setTmdbApiBaseInput(settings?.tmdbApiBase || 'https://api.themoviedb.org');
    setTmdbImageBaseInput(settings?.tmdbImageBase || 'https://image.tmdb.org');
  }, [settings?.tmdbProxyUrl, settings?.tmdbApiBase, settings?.tmdbImageBase]);

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    let timer: number | undefined;
    const poll = () => {
      void client
        .metadataStatus()
        .then((res) => {
          if (cancelled) return;
          setMetaStatus(res);
          if (res.job.running) {
            timer = window.setTimeout(poll, 1800);
          }
        })
        .catch(() => {});
    };
    poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [client, settings?.tmdbTokenConfigured]);

  const handleSaveTmdb = () => {
    const patch: Partial<Settings> = {
      tmdbProxyUrl: tmdbProxyInput.trim(),
      tmdbApiBase: tmdbApiBaseInput.trim(),
      tmdbImageBase: tmdbImageBaseInput.trim(),
    };
    if (tmdbTokenInput.trim()) {
      patch.tmdbToken = tmdbTokenInput.trim();
      setTmdbTokenInput('');
    }
    save(patch);
  };

  const handleClearTmdbToken = () => {
    setTmdbTokenInput('');
    save({ tmdbToken: '' });
  };

  const handleTestTmdb = async () => {
    if (!client) return;
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await client.testMetadataConnection({
        ...(tmdbTokenInput.trim() ? { tmdbToken: tmdbTokenInput.trim() } : {}),
        tmdbProxyUrl: tmdbProxyInput.trim(),
        tmdbApiBase: tmdbApiBaseInput.trim(),
        tmdbImageBase: tmdbImageBaseInput.trim(),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        status: 500,
        error: err instanceof Error ? err.message : 'Connection test failed',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleStartScrape = async (
    mode: 'missing' | 'review' | 'stale' | 'all',
  ) => {
    if (!client) return;
    setMetaBusy(true);
    try {
      await client.startMetadataScrape({ mode });
      setMetaStatus(await client.metadataStatus());
    } finally {
      setMetaBusy(false);
    }
  };

  const handleStopScrape = async () => {
    if (!client) return;
    await client.stopMetadataScrape();
    setMetaStatus(await client.metadataStatus());
  };

  const handleClearArtworkCache = async () => {
    if (!client) return;
    setMetaBusy(true);
    try {
      await client.clearArtworkCache();
      setMetaStatus(await client.metadataStatus());
    } finally {
      setMetaBusy(false);
    }
  };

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
    const defaultsDot = libKind === 'timeline_year' || libKind === 'books';
    const effectiveDir = libDir.trim() || (defaultsDot ? '.' : '');
    if (
      !onAddCinemaLibrary ||
      !libId.trim() ||
      !libName.trim() ||
      !effectiveDir
    )
      return;
    setSavingLib(true);
    try {
      const domain =
        libKind === 'timeline_year'
          ? 'timeline'
          : libKind === 'books'
            ? 'books'
            : libKind === 'courses'
              ? 'courses'
              : libKind === 'radio'
                ? 'radio'
                : 'cinema';
      const uiPreset: SeriesUiPreset =
        libKind === 'timeline_year'
          ? 'timeline'
          : libKind === 'books'
            ? 'books'
            : libKind === 'courses'
              ? 'courses'
              : libKind === 'radio'
                ? 'radio'
                : libPreset;
      const group =
        domain === 'timeline'
          ? 'Timeline'
          : domain === 'books'
            ? 'Books'
            : domain === 'courses'
              ? 'Courses'
              : domain === 'radio'
                ? 'Radio'
                : libName.trim();
      await onAddCinemaLibrary({
        id: libId.trim().toLowerCase(),
        name: libName.trim(),
        domain,
        uiPreset,
        rootId: libRootId || null,
        dir: effectiveDir,
        kind: libKind,
        group,
      });
      setLibId('');
      setLibName('');
      setLibDir('');
    } finally {
      setSavingLib(false);
    }
  };

  const pinScopes: PinScopes = settings?.pinScopes ?? {
    domains: CANONICAL_MODULES.map((m) => m.domain),
    seriesIds: [],
  };
  const pinEnabled = settings?.pinEnabled ?? true;
  const protectedDomainSet = new Set<SeriesDomain>(pinScopes.domains);
  const protectedSeriesSet = new Set<string>(pinScopes.seriesIds);
  const enabledAllSeries = allSeries.filter((s) => s.enabled);

  const updatePinScopes = (next: PinScopes) => {
    save({ pinScopes: next });
  };

  const toggleProtectedDomain = (domain: SeriesDomain, checked: boolean) => {
    const nextDomains = checked
      ? [...new Set([...pinScopes.domains, domain])]
      : pinScopes.domains.filter((d) => d !== domain);
    updatePinScopes({
      domains: nextDomains,
      seriesIds: pinScopes.seriesIds,
    });
  };

  const toggleProtectedSeries = (seriesId: string, checked: boolean) => {
    const nextSeriesIds = checked
      ? [...new Set([...pinScopes.seriesIds, seriesId])]
      : pinScopes.seriesIds.filter((id) => id !== seriesId);
    updatePinScopes({
      domains: pinScopes.domains,
      seriesIds: nextSeriesIds,
    });
  };

  const hasAnyProtection =
    pinEnabled &&
    (pinScopes.domains.length > 0 || pinScopes.seriesIds.length > 0);
  const protectionSummary = !pinEnabled
    ? 'PIN protection disabled — all modules open'
    : !hasAnyProtection
      ? 'No modules selected — all modules open'
      : `Protecting ${plural(pinScopes.domains.length, 'module')}${
          pinScopes.seriesIds.length > 0
            ? ` · ${plural(pinScopes.seriesIds.length, 'library')}`
            : ''
        }`;

  if (!settings) {
    return <SettingsSkeleton />;
  }

  return (
    <div className="page-stack settings-stack view-enter">
      <FolioPageHeader title="Settings" onBack={onBack} backLabel={backLabel} />

      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>Access &amp; Privacy</LayerCard.Title>
        </LayerCard.Header>
        <LayerCard.Body className="settings-body">
          <label className="setting-row inline">
            <span>PIN lock</span>
            <Switch
              aria-label="PIN lock"
              checked={pinEnabled}
              onCheckedChange={(checked) => save({ pinEnabled: checked })}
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
              disabled={!pinEnabled}
              onBlur={(e) => {
                if (e.target.value !== settings?.pin)
                  save({ pin: e.target.value });
              }}
            />
          </label>

          <div className="pin-scope-section">
            <div className="pin-scope-header">
              <div>
                <span className="pin-scope-title">Protected modules</span>
                <p className="pin-scope-desc">
                  Choose which modules require your PIN. Unchecked modules open
                  immediately; unlocking once opens all protected modules in the
                  session.
                </p>
              </div>
              <div className="pin-scope-presets">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!pinEnabled}
                  onClick={() =>
                    updatePinScopes({
                      domains: CANONICAL_MODULES.map((m) => m.domain),
                      seriesIds: [],
                    })
                  }
                >
                  All
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!pinEnabled}
                  onClick={() =>
                    updatePinScopes({
                      domains: ['visual'],
                      seriesIds: [],
                    })
                  }
                >
                  Galleries only
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!pinEnabled}
                  onClick={() =>
                    updatePinScopes({
                      domains: [],
                      seriesIds: [],
                    })
                  }
                >
                  None
                </Button>
              </div>
            </div>

            <div className="pin-scope-grid">
              {CANONICAL_MODULES.map((mod) => {
                const checked = protectedDomainSet.has(mod.domain);
                return (
                  <label
                    key={mod.domain}
                    className={`pin-scope-item${checked ? ' checked' : ''}${!pinEnabled ? ' disabled' : ''}`}
                  >
                    <Checkbox
                      checked={checked}
                      disabled={!pinEnabled}
                      aria-label={`Protect ${mod.label}`}
                      onCheckedChange={(val) =>
                        toggleProtectedDomain(mod.domain, Boolean(val))
                      }
                    />
                    <span className="pin-scope-item-copy">
                      <strong>{mod.label}</strong>
                      <span>{mod.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>

            {enabledAllSeries.length > 0 && (
              <details className="pin-advanced-details">
                <summary>
                  Advanced: protect individual libraries
                  {pinScopes.seriesIds.length > 0 && (
                    <Badge variant="soft">{pinScopes.seriesIds.length}</Badge>
                  )}
                </summary>
                <div className="pin-series-list">
                  {enabledAllSeries.map((s) => {
                    const dom = (s.domain || 'visual') as SeriesDomain;
                    const viaDomain = protectedDomainSet.has(dom);
                    const explicit = protectedSeriesSet.has(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`pin-series-item${!pinEnabled ? ' disabled' : ''}`}
                      >
                        <Checkbox
                          checked={viaDomain || explicit}
                          disabled={!pinEnabled || viaDomain}
                          aria-label={`Protect library ${s.name}`}
                          onCheckedChange={(val) =>
                            toggleProtectedSeries(s.id, Boolean(val))
                          }
                        />
                        <span className="pin-series-name">{s.name}</span>
                        <Badge variant="outline">{moduleLabel(dom)}</Badge>
                        {viaDomain && (
                          <span className="pin-series-hint">via module</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        </LayerCard.Body>
        <LayerCard.Footer className="setting-footer">
          <span className="setting-meta">{protectionSummary}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={!hasAnyProtection}
            icon={<Lock size={15} strokeWidth={1.5} aria-hidden="true" />}
            onClick={lock}
          >
            Lock now
          </Button>
        </LayerCard.Footer>
      </LayerCard>

      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>Galleries Archive</LayerCard.Title>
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
          <LayerCard.Title>Media Roots &amp; Libraries</LayerCard.Title>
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
                        : s.domain === 'books'
                          ? `${s.books || 0} books`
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
                Add library (Cinema / Timeline / Books / Courses / Radio)
              </span>
              <div className="cinema-settings-grid">
                <Input
                  aria-label="Library ID"
                  placeholder="ID (e.g. books, courses, radio)"
                  value={libId}
                  onChange={(e) => setLibId(e.target.value)}
                />
                <Input
                  aria-label="Library name"
                  placeholder="Name (e.g. Books or Radio)"
                  value={libName}
                  onChange={(e) => setLibName(e.target.value)}
                />
                <Input
                  aria-label="Relative directory"
                  placeholder={
                    libKind === 'timeline_year' || libKind === 'books'
                      ? 'Subdir (default .)'
                      : 'Subdir (e.g. courses, audio, anime)'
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
                      | 'cinema_folder'
                      | 'cinema_tv'
                      | 'timeline_year'
                      | 'books'
                      | 'courses'
                      | 'radio';
                    setLibKind(next);
                    if (next === 'timeline_year') {
                      setLibPreset('timeline');
                      if (!libDir.trim()) setLibDir('.');
                    } else if (next === 'books') {
                      setLibPreset('books');
                      if (!libDir.trim()) setLibDir('.');
                    } else if (next === 'courses') {
                      setLibPreset('courses');
                    } else if (next === 'radio') {
                      setLibPreset('radio');
                    } else if (
                      libPreset === 'timeline' ||
                      libPreset === 'books' ||
                      libPreset === 'courses' ||
                      libPreset === 'radio'
                    ) {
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
                    {
                      value: 'books',
                      label: 'Contract D · Books (Category / Work)',
                    },
                    {
                      value: 'courses',
                      label: 'Contract E1 · Courses (Video + Materials)',
                    },
                    {
                      value: 'radio',
                      label: 'Contract E2 · Radio (Audio + Transcripts)',
                    },
                  ]}
                />
                {(libKind === 'cinema_folder' || libKind === 'cinema_tv') && (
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
                    (libKind !== 'timeline_year' &&
                      libKind !== 'books' &&
                      !libDir.trim())
                  }
                >
                  Add library
                </Button>
              </div>
            </form>
          )}
        </LayerCard.Body>
      </LayerCard>

      {client && (
        <LayerCard>
          <LayerCard.Header divided>
            <LayerCard.Title>
              Cinema Metadata &amp; Poster Cache (TMDB)
            </LayerCard.Title>
          </LayerCard.Header>
          <LayerCard.Body className="settings-body">
            <label className="setting-row">
              <span>
                <KeyRound
                  size={13}
                  strokeWidth={1.6}
                  style={{ marginRight: 6, verticalAlign: '-2px' }}
                  aria-hidden="true"
                />
                TMDB Token (v4 Bearer or v3 API Key)
              </span>
              <div className="tmdb-token-row">
                <Input
                  type="password"
                  aria-label="TMDB API token"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    settings?.tmdbTokenConfigured
                      ? `Configured (${settings.tmdbTokenMask || '***'}) — enter to replace`
                      : 'Paste TMDB Read Access Token or v3 key'
                  }
                  className="setting-input mono-input"
                  value={tmdbTokenInput}
                  onChange={(e) => setTmdbTokenInput(e.target.value)}
                />
                {settings?.tmdbTokenConfigured && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleClearTmdbToken}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </label>

            <label className="setting-row">
              <span>
                <Globe
                  size={13}
                  strokeWidth={1.6}
                  style={{ marginRight: 6, verticalAlign: '-2px' }}
                  aria-hidden="true"
                />
                HTTP Proxy URL (optional, e.g. http://127.0.0.1:7890)
              </span>
              <Input
                aria-label="TMDB HTTP proxy URL"
                spellCheck={false}
                placeholder="http://127.0.0.1:7890"
                className="setting-input mono-input"
                value={tmdbProxyInput}
                onChange={(e) => setTmdbProxyInput(e.target.value)}
              />
            </label>

            <div className="tmdb-base-grid">
              <label className="setting-row">
                <span>TMDB API Base URL</span>
                <Input
                  aria-label="TMDB API Base URL"
                  spellCheck={false}
                  className="setting-input mono-input"
                  value={tmdbApiBaseInput}
                  onChange={(e) => setTmdbApiBaseInput(e.target.value)}
                />
              </label>
              <label className="setting-row">
                <span>TMDB Image Base URL</span>
                <Input
                  aria-label="TMDB Image Base URL"
                  spellCheck={false}
                  className="setting-input mono-input"
                  value={tmdbImageBaseInput}
                  onChange={(e) => setTmdbImageBaseInput(e.target.value)}
                />
              </label>
            </div>

            <label className="setting-row inline">
              <span>Auto-enrich new Cinema titles after scan</span>
              <Switch
                aria-label="Auto-enrich Cinema metadata"
                checked={settings?.tmdbAutoScrape ?? true}
                onCheckedChange={(tmdbAutoScrape) => save({ tmdbAutoScrape })}
              />
            </label>

            {testResult && (
              <div
                className={`tmdb-test-banner ${testResult.ok ? 'ok' : 'err'}`}
                role="status"
              >
                {testResult.ok ? (
                  <>
                    <Check size={14} strokeWidth={2} aria-hidden="true" />
                    <span>
                      TMDB reachable ({testResult.authMode} ·{' '}
                      {testResult.latencyMs} ms
                      {testResult.proxyConfigured ? ' · via proxy' : ''})
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle
                      size={14}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span>{testResult.error || 'Connection failed'}</span>
                  </>
                )}
              </div>
            )}

            {metaStatus && (
              <LayerCard.Well className="tmdb-stats-well">
                <div className="tmdb-stats-row">
                  <Badge variant="outline">
                    Matched {metaStatus.summary.matched}/
                    {metaStatus.summary.total}
                  </Badge>
                  <Badge variant="outline">
                    Needs review {metaStatus.summary.needsReview}
                  </Badge>
                  <Badge variant="outline">
                    Pending {metaStatus.summary.pending}
                  </Badge>
                  <Badge variant="outline">
                    <Image
                      size={11}
                      strokeWidth={1.7}
                      style={{ marginRight: 4 }}
                      aria-hidden="true"
                    />
                    Posters {metaStatus.summary.withPoster} · Cache{' '}
                    {metaStatus.cache.files} files (
                    {formatBytes(metaStatus.cache.bytes)})
                  </Badge>
                </div>
                {metaStatus.job.running && (
                  <div className="tmdb-job-progress" role="status">
                    <span>
                      Scraping {metaStatus.job.processed}/{metaStatus.job.total}
                      {metaStatus.job.currentTitle
                        ? ` · ${metaStatus.job.currentTitle}`
                        : ''}
                    </span>
                    <span>
                      +{metaStatus.job.matched} matched ·{' '}
                      {metaStatus.job.artworkDownloaded} images cached
                    </span>
                  </div>
                )}
                {!metaStatus.job.running && metaStatus.job.lastError && (
                  <div className="tmdb-job-error">
                    Last error: {metaStatus.job.lastError}
                  </div>
                )}
              </LayerCard.Well>
            )}
          </LayerCard.Body>
          <LayerCard.Footer className="setting-footer tmdb-footer-actions">
            <div className="tmdb-footer-group">
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={handleSaveTmdb}
              >
                Save TMDB config
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                loading={testingConn}
                onClick={() => void handleTestTmdb()}
              >
                Test connection
              </Button>
            </div>
            <div className="tmdb-footer-group">
              {metaStatus?.job.running ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  icon={<Square size={12} strokeWidth={2} aria-hidden="true" />}
                  onClick={() => void handleStopScrape()}
                >
                  Stop
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={metaBusy}
                    disabled={!settings?.tmdbTokenConfigured}
                    icon={
                      <Sparkles
                        size={13}
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                    }
                    onClick={() => void handleStartScrape('missing')}
                  >
                    Enrich missing
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={metaBusy}
                    disabled={!settings?.tmdbTokenConfigured}
                    onClick={() => void handleStartScrape('review')}
                  >
                    Retry pending/review
                  </Button>
                </>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={metaBusy || metaStatus?.job.running}
                onClick={() => void handleClearArtworkCache()}
              >
                Clear cache
              </Button>
            </div>
          </LayerCard.Footer>
        </LayerCard>
      )}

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
