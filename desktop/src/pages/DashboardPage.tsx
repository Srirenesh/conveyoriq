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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-base font-semibold text-steel-900 sm:text-lg">
            Engineering Operations Overview
          </h1>
          <p className="text-xs text-steel-500">
            Signed in as {user?.full_name} ({user?.role})
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="hidden sm:inline-flex"
          onClick={() => {
            typesQuery.refetch();
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Status
        </Button>
      </div>

      <Card className="p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-steel-200 pb-2">
          <h2 className="text-sm font-semibold text-steel-900">
            Registered Conveyor Families
          </h2>
          <span className="shrink-0 text-xs tabular-nums text-steel-500">
            {typesQuery.data?.length ?? 0} modules
          </span>
        </div>

        {/* Mobile card list so all details fit cleanly without awkward narrow table wrapping */}
        <div className="space-y-2.5 sm:hidden">
          {(typesQuery.data ?? []).map((ct) => (
            <div key={ct.id} className="rounded-md border border-steel-200 bg-steel-50/70 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-steel-900">{ct.name}</div>
                  <div className="font-mono text-[11px] uppercase tracking-wide text-steel-500">
                    {ct.code}
                  </div>
                </div>
                <Badge tone={ct.is_active ? 'green' : 'neutral'}>
                  {ct.is_active ? 'Active' : 'Disabled'}
                </Badge>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-steel-600">{ct.description}</p>
            </div>
          ))}
          {typesQuery.isError && (
            <p className="rounded border border-red-200 bg-red-50 p-3 text-xs text-red-600">
              Unable to load conveyor types from central server.
            </p>
          )}
        </div>

        <div className="hidden overflow-x-auto sm:block">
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
