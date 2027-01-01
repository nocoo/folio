import { Badge, Button, Input, LayerCard, Switch } from '@nocoo/basalt';
import { Lock, RefreshCw } from '@nocoo/basalt/icons';
import type { SeriesPayload, Settings } from '../api/types';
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
}: {
  settings: Settings | null;
  data: SeriesPayload;
  scanning: boolean;
  onBack?: () => void;
  backLabel?: string;
  save: (patch: Partial<Settings>) => void;
  scan: () => void;
  lock: () => void;
}) {
  const sources =
    settings?.series
      ?.filter((s) => s.enabled)
      .flatMap((s) => s.sources.map((source) => ({ id: s.id, ...source }))) ??
    [];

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
          <LayerCard.Title>Library</LayerCard.Title>
        </LayerCard.Header>
        <LayerCard.Body className="settings-body">
          <label className="setting-row">
            <span>Media root</span>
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
                label: String(n),
              }))}
            />
          </div>
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
