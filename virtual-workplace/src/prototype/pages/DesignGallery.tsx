import { useState } from 'react';
import { Inbox, Plus } from 'lucide-react';
import { Badge, Button, Card, EmptyState, IllustrativeNote, Kbd, Metric, Progress } from '../../design-system/components/ui';
import { usePreferences } from '../../design-system/theme';
import { ErrorNotice, LockNotice, Skeleton } from './common';
import { PROGRAMMES } from '../registry';

const TOKENS = ['--bg', '--sidebar', '--surface', '--surface-2', '--surface-elevated', '--surface-hover', '--border', '--text', '--text-2', '--brand', '--accent', '--success', '--warning', '--danger', '--info'];

/** Living reference for the shared components, their states and the colour tokens. */
export function DesignGallery() {
  const { resolved } = usePreferences();
  const [loading, setLoading] = useState(false);
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <IllustrativeNote />
      <Card title={`Colour tokens (${resolved} theme)`}>
        <ul className="grid grid-cols-3 gap-2 md:grid-cols-5">
          {TOKENS.map((t) => (
            <li key={t} className="text-[12px]"><div className="h-10 rounded-md border border-line" style={{ background: `var(${t})` }} /><code className="font-mono text-text-2">{t}</code></li>
          ))}
        </ul>
        <div className="mt-4 grid grid-cols-5 gap-2">
          {PROGRAMMES.map((p) => (
            <div key={p.code} className="text-[12px]"><div className="h-6 rounded-md" style={{ background: `var(${p.accentVar})` }} /><span style={{ color: `var(${p.accentTextVar})` }} className="font-medium">{p.workspace}</span></div>
          ))}
        </div>
      </Card>
      <Card title="Buttons">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={Plus}>Primary</Button><Button>Secondary</Button><Button variant="ghost">Ghost</Button><Button variant="danger">Danger</Button>
          <Button disabled>Disabled</Button><Button size="sm">Small</Button>
          <Button onClick={() => { setLoading(true); setTimeout(() => setLoading(false), 1200); }}>{loading ? 'Saving…' : 'Loading state'}</Button>
        </div>
      </Card>
      <Card title="Badges and keys">
        <div className="flex flex-wrap items-center gap-2"><Badge>Neutral</Badge><Badge tone="brand">Brand</Badge><Badge tone="success">Success</Badge><Badge tone="warning">Warning</Badge><Badge tone="danger">Danger</Badge><Badge tone="info">Info</Badge><Kbd>Ctrl K</Kbd></div>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Metric and progress"><Metric label="Example metric" value="12" sub="Illustrative value" /><div className="mt-3"><Progress value={40} label="Example progress" /></div></Card>
        <Card title="Loading"><Skeleton lines={4} /></Card>
        <Card title="Empty"><EmptyState icon={Inbox} title="Nothing here yet" body="Empty states explain what will appear and how to start." /></Card>
        <Card title="Locked and error">
          <div className="space-y-2">
            <LockNotice decision={{ reason: 'lesson_incomplete', message: 'Complete the lesson that teaches this feature to unlock it.' }} />
            <LockNotice decision={{ reason: 'level_too_low', message: 'This feature opens at Level 2.', upgrade_plan: 'Professional' }} />
            <ErrorNotice error={{ reason: 'network', message: 'Could not reach the Simulation Lab.' }} onRetry={() => undefined} />
          </div>
        </Card>
      </div>
    </div>
  );
}
