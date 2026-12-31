import { Badge, Button, Input, LayerCard, Switch } from '@nocoo/basalt';
import { PageHeader } from '@nocoo/basalt/components/page-header';
import { SectionRule } from '@nocoo/basalt/components/section-rule';
import { Lock, RefreshCw } from '@nocoo/basalt/icons';
import type { Settings, Index } from '../api/types';
import { Choice } from '../components/ui';

export function SettingsView({
  settings,
  data,
  scanning,
  save,
  scan,
  lock,
}: {
  settings: Settings | null;
  data: Index;
  scanning: boolean;
  save: (patch: Partial<Settings>) => void;
  scan: () => void;
  lock: () => void;
}) {
  return (
    <div className="page-stack settings-stack">
      <PageHeader
        title="Settings"
        description="Access control, media directories, and studio browsing preferences."
      />

      <SectionRule title="Access & privacy" />
      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>Session protection</LayerCard.Title>
          <LayerCard.Description>
            PIN settings are stored locally in DATA_DIR/settings.json.
          </LayerCard.Description>
        </LayerCard.Header>
        <LayerCard.Body className="settings-body">
          <label className="setting-row">
            <span>PIN protection</span>
            <Switch
              aria-label="PIN protection"
              checked={settings?.pinEnabled ?? true}
              onCheckedChange={(pinEnabled) => save({ pinEnabled })}
            />
          </label>
          <label className="setting-row">
            <span>PIN (plain text)</span>
            <Input
              key={settings?.pin || 'pin'}
              aria-label="PIN (plain text)"
              defaultValue={settings?.pin || ''}
              maxLength={8}
              className="setting-input"
              onBlur={(e) => {
                if (e.target.value !== settings?.pin)
                  save({ pin: e.target.value });
              }}
            />
          </label>
          <div className="setting-actions">
            <Button
              variant="outline"
              size="sm"
              icon={<Lock size={15} strokeWidth={1.5} aria-hidden="true" />}
              onClick={lock}
            >
              Lock immediately
            </Button>
          </div>
        </LayerCard.Body>
      </LayerCard>

      <SectionRule title="Media library" />
      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>Read-only archive root</LayerCard.Title>
          <LayerCard.Description>
            Last scan:{' '}
            {data.scannedAt
              ? new Date(data.scannedAt).toLocaleString()
              : 'Never'}{' '}
            · {data.duration} ms
          </LayerCard.Description>
        </LayerCard.Header>
        <LayerCard.Body className="settings-body">
          <label className="setting-row">
            <span>Media root</span>
            <Input
              key={settings?.mediaRoot || 'root'}
              defaultValue={settings?.mediaRoot || ''}
              className="setting-input"
              onBlur={(e) => {
                if (e.target.value !== settings?.mediaRoot)
                  save({ mediaRoot: e.target.value });
              }}
            />
          </label>
          <div className="source-list">
            {settings?.series
              ?.filter((s) => s.enabled)
              .flatMap((s) =>
                s.sources.map((source) => (
                  <div key={`${s.id}:${source.dir}`} className="source-row">
                    <span>{source.dir}</span>
                    <Badge variant="outline">
                      {source.group} · {source.kind}
                    </Badge>
                  </div>
                )),
              )}
          </div>
          <div className="setting-actions">
            <Button
              variant="outline"
              size="sm"
              loading={scanning}
              icon={
                <RefreshCw size={15} strokeWidth={1.5} aria-hidden="true" />
              }
              onClick={scan}
            >
              {scanning ? 'Scanning…' : 'Rescan index'}
            </Button>
          </div>
        </LayerCard.Body>
      </LayerCard>

      <SectionRule title="Browsing preferences" />
      <LayerCard>
        <LayerCard.Body className="settings-body">
          <label className="setting-row">
            <span>Slideshow interval</span>
            <Choice
              label="Slideshow interval"
              value={String(settings?.slideInterval || 3)}
              change={(value) => save({ slideInterval: Number(value) })}
              options={[2, 3, 5].map((n) => ({
                value: String(n),
                label: `${n} seconds`,
              }))}
            />
          </label>
          <label className="setting-row">
            <span>Grid columns</span>
            <Choice
              label="Grid columns"
              value={String(settings?.gridColumns || 4)}
              change={(value) => save({ gridColumns: Number(value) })}
              options={[2, 3, 4, 5, 6].map((n) => ({
                value: String(n),
                label: `${n} columns`,
              }))}
            />
          </label>
        </LayerCard.Body>
      </LayerCard>

      <SectionRule title="Series configuration" />
      <LayerCard>
        <LayerCard.Header divided>
          <LayerCard.Title>Adapter registry preview</LayerCard.Title>
          <LayerCard.Description>
            Defaults live in server/domain/series/defaults.json;
            DATA_DIR/series.json overrides them on restart.
          </LayerCard.Description>
        </LayerCard.Header>
        <LayerCard.Body>
          <pre className="config-pre">
            {JSON.stringify(settings?.series || [], null, 2)}
          </pre>
        </LayerCard.Body>
      </LayerCard>
    </div>
  );
}
