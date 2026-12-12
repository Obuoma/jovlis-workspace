import { Construction } from 'lucide-react';
import { Card, EmptyState } from '../../design-system/components/ui';

export function Placeholder({ title }: { title: string }) {
  return <Card><EmptyState icon={Construction} title={`${title} is planned`} body="This area is part of a later phase. It will show your real data once it is built; nothing here is simulated." /></Card>;
}
