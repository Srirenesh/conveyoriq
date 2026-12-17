import { NAVIGATION_ITEMS } from '@/features/navigation';
import { Badge, Card } from '@/components/ui/primitives';

export function ModuleWorkspacePage({ routeId }: { routeId: string }) {
  const item = NAVIGATION_ITEMS.find((n) => n.id === routeId);

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between border-b border-steel-200 pb-3">
        <div>
          <h1 className="text-base font-semibold text-steel-900">
            {item?.label ?? 'Engineering Module'}
          </h1>
          <p className="mt-0.5 text-xs text-steel-500">
            Registered in desktop navigation shell. Scheduled for implementation in Phase{' '}
            {item?.phase ?? '2+'}.
          </p>
        </div>
        <Badge tone="blue">Phase {item?.phase ?? 'TBD'} Module</Badge>
      </div>
      <div className="mt-4 rounded border border-steel-200 bg-steel-50 p-3 text-xs text-steel-700">
        No placeholder business data or fake operational metrics are rendered here. Backend APIs,
        database tables, and desktop workflows for <strong>{item?.label}</strong> will be activated
        in Phase {item?.phase}.
      </div>
    </Card>
  );
}
