import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';

import { apiClient } from '@/services/apiClient';
import { useAppStore } from '@/stores/useAppStore';
import { Badge, Button, Card } from '@/components/ui/primitives';

export function DashboardPage() {
  const { user } = useAppStore();

  const typesQuery = useQuery({
    queryKey: ['conveyor-types'],
    queryFn: () => apiClient.listConveyorTypes(),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-steel-900">Engineering Operations Overview</h1>
          <p className="text-xs text-steel-500">
            Signed in as {user?.full_name} ({user?.role})
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            typesQuery.refetch();
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Status
        </Button>
      </div>

      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between border-b border-steel-200 pb-2">
          <h2 className="text-sm font-semibold text-steel-900">
            Registered Conveyor Families (Central Catalogue)
          </h2>
          <span className="text-xs tabular-nums text-steel-500">
            {typesQuery.data?.length ?? 0} modules
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                <th className="px-2.5 py-2 font-semibold">Code</th>
                <th className="px-2.5 py-2 font-semibold">Conveyor Family</th>
                <th className="px-2.5 py-2 font-semibold">Engineering Scope</th>
                <th className="px-2.5 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-200">
              {(typesQuery.data ?? []).map((ct) => (
                <tr key={ct.id} className="hover:bg-steel-50">
                  <td className="px-2.5 py-2 font-mono text-steel-700">{ct.code}</td>
                  <td className="px-2.5 py-2 font-medium text-steel-900">{ct.name}</td>
                  <td className="px-2.5 py-2 text-steel-600">{ct.description}</td>
                  <td className="px-2.5 py-2">
                    <Badge tone={ct.is_active ? 'green' : 'neutral'}>
                      {ct.is_active ? 'Active' : 'Disabled'}
                    </Badge>
                  </td>
                </tr>
              ))}
              {typesQuery.isError && (
                <tr>
                  <td colSpan={4} className="px-2.5 py-3 text-red-600">
                    Unable to load conveyor types from central server.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
