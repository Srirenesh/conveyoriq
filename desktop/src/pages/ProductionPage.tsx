import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Factory, Plus, Trash2 } from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

const STAGES = [
  'planned',
  'material_reserved',
  'cutting_welding',
  'machining_painting',
  'assembly',
  'qc_testing',
  'ready_to_dispatch',
  'dispatched',
] as const;

export function ProductionPage() {
  const queryClient = useQueryClient();
  const [projectId, setProjectId] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ordersQuery = useQuery({ queryKey: ['prod-orders'], queryFn: () => apiClient.listProductionOrders() });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.listProjects() });

  const releaseMutation = useMutation({
    mutationFn: () =>
      apiClient.releaseProductionOrder({
        project_id: projectId,
        target_date: targetDate || undefined,
        notes: notes || undefined,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['prod-orders'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Production release blocked.'),
  });

  const updateStageMutation = useMutation({
    mutationFn: ({ id, stage, version }: { id: string; stage: string; version: number }) => {
      const idx = STAGES.indexOf(stage as (typeof STAGES)[number]);
      const pct = Math.round(((idx + 1) / STAGES.length) * 100);
      return apiClient.updateProductionOrder(id, { stage, progress_pct: pct, version });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['prod-orders'] }),
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Stage update failed.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteProductionOrder(id),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['prod-orders'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete production order failed.'),
  });

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <Card className="p-4 xl:col-span-8">
        <div className="mb-3 flex items-center gap-2 border-b border-steel-200 pb-2">
          <Factory className="h-4 w-4 text-accent-600" />
          <h1 className="text-sm font-semibold text-steel-900">Production Work Orders</h1>
        </div>
        {errorMsg && <p className="mb-2 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{errorMsg}</p>}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                <th className="px-2 py-2">Order No.</th>
                <th className="px-2 py-2">Project</th>
                <th className="px-2 py-2">Stage</th>
                <th className="px-2 py-2">Progress</th>
                <th className="px-2 py-2">Update Stage</th>
                <th className="px-2 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-200">
              {(ordersQuery.data ?? []).map((o) => (
                <tr key={String(o.id)}>
                  <td className="px-2 py-2 font-mono font-medium">{String(o.order_number)}</td>
                  <td className="px-2 py-2">
                    <div>{String(o.project_code || '')}</div>
                    <div className="text-[10px] text-steel-500">{String(o.project_name || '')}</div>
                  </td>
                  <td className="px-2 py-2">
                    <Badge tone="blue">{String(o.stage)}</Badge>
                  </td>
                  <td className="px-2 py-2 font-mono tabular-nums">{String(o.progress_pct)}%</td>
                  <td className="px-2 py-2">
                    <select
                      value={String(o.stage)}
                      onChange={(e) =>
                        updateStageMutation.mutate({
                          id: String(o.id),
                          stage: e.target.value,
                          version: Number(o.version),
                        })
                      }
                      className="h-7 rounded border border-steel-300 bg-white px-1.5 text-xs"
                    >
                      {STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Delete production order"
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        if (window.confirm(`Delete production order ${String(o.order_number)}?`)) {
                          deleteMutation.mutate(String(o.id));
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                    </Button>
                  </td>
                </tr>
              ))}
              {(ordersQuery.data?.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={6} className="px-2 py-6 text-center text-steel-500">
                    No production orders released yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4 text-xs xl:col-span-4">
        <h2 className="mb-3 flex items-center gap-1.5 border-b border-steel-200 pb-2 text-sm font-semibold">
          <Plus className="h-4 w-4 text-accent-600" />
          Release Project to Manufacturing
        </h2>
        <div className="space-y-2.5">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
          >
            <option value="">Select approved project...</option>
            {(projectsQuery.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_code} — {p.name}
              </option>
            ))}
          </select>
          <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shop floor release notes" />
          <Button
            className="w-full"
            disabled={!projectId || releaseMutation.isPending}
            onClick={() => releaseMutation.mutate()}
          >
            Release Work Order
          </Button>
          <p className="text-[11px] text-steel-500">
            Requires Engineering Approval on at least one conveyor configuration inside the project.
          </p>
        </div>
      </Card>
    </div>
  );
}
