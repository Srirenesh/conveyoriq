import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, Plus, Trash2 } from 'lucide-react';

import { apiClient, ApiError, downloadApiFile } from '@/services/apiClient';
import { Badge, Button, Card } from '@/components/ui/primitives';

export function BomPage() {
  const queryClient = useQueryClient();
  const [configId, setConfigId] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.listProjects() });
  const bomsQuery = useQuery({ queryKey: ['boms'], queryFn: () => apiClient.listBoms() });

  const allConfigs = (projectsQuery.data ?? []).flatMap((p) =>
    p.configurations.map((c) => ({
      id: c.id,
      label: `${p.project_code} • ${c.tag_number || c.name} (${c.conveyor_type_code})`,
    })),
  );

  const generateMutation = useMutation({
    mutationFn: () => apiClient.generateBom(configId),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['boms'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'BOM generation failed.'),
  });

  const approveMutation = useMutation({
    mutationFn: (bomId: string) => apiClient.approveBom(bomId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['boms'] }),
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'BOM approval failed.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (bomId: string) => apiClient.deleteBom(bomId),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['boms'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'BOM delete failed.'),
  });

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-2 p-3.5">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-accent-600" />
          <h1 className="text-sm font-semibold text-steel-900">Bill of Materials (BOM) Management</h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={configId}
            onChange={(e) => setConfigId(e.target.value)}
            className="h-8 min-w-[260px] rounded border border-steel-300 bg-white px-2 text-xs"
          >
            <option value="">Select project configuration...</option>
            {allConfigs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            disabled={!configId || generateMutation.isPending}
            onClick={() => generateMutation.mutate()}
          >
            <Plus className="h-3.5 w-3.5" />
            Generate BOM
          </Button>
        </div>
      </Card>

      {errorMsg && <p className="rounded border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">{errorMsg}</p>}

      {(bomsQuery.data ?? []).map((bom) => {
        const items = (bom.items as Array<Record<string, unknown>>) || [];
        return (
          <Card key={String(bom.id)} className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-steel-200 pb-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold">BOM R{String(bom.revision_number)}</span>
                <Badge tone={bom.status === 'approved' ? 'green' : 'blue'}>{String(bom.status)}</Badge>
                <span className="text-xs tabular-nums text-steel-600">
                  Total Catalogue Value: {Number(bom.total_material_cost).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {bom.status !== 'approved' && (
                  <Button size="sm" variant="secondary" onClick={() => approveMutation.mutate(String(bom.id))}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve BOM
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => downloadApiFile(`/bom/${String(bom.id)}/export?format=xlsx`, `BOM_R${String(bom.revision_number)}.xlsx`)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Excel (.xlsx)
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => downloadApiFile(`/bom/${String(bom.id)}/export?format=pdf`, `BOM_R${String(bom.revision_number)}.pdf`)}
                >
                  <Download className="h-3.5 w-3.5" />
                  PDF
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    if (window.confirm(`Delete BOM R${String(bom.revision_number)}?`)) {
                      deleteMutation.mutate(String(bom.id));
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                    <th className="px-2 py-1.5">#</th>
                    <th className="px-2 py-1.5">Part Number</th>
                    <th className="px-2 py-1.5">Description</th>
                    <th className="px-2 py-1.5">Category</th>
                    <th className="px-2 py-1.5">Qty</th>
                    <th className="px-2 py-1.5">Stock Avail</th>
                    <th className="px-2 py-1.5">Unit Price</th>
                    <th className="px-2 py-1.5">Lead</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-steel-200">
                  {items.map((item) => (
                    <tr key={String(item.id)}>
                      <td className="px-2 py-1.5 tabular-nums">{String(item.line_no)}</td>
                      <td className="px-2 py-1.5 font-mono">{String(item.part_number)}</td>
                      <td className="px-2 py-1.5">{String(item.description)}</td>
                      <td className="px-2 py-1.5">{String(item.category)}</td>
                      <td className="px-2 py-1.5 tabular-nums">
                        {String(item.quantity)} {String(item.unit)}
                      </td>
                      <td className="px-2 py-1.5 tabular-nums">{String(item.stock_available ?? 0)}</td>
                      <td className="px-2 py-1.5 font-mono tabular-nums">{Number(item.unit_price).toFixed(2)}</td>
                      <td className="px-2 py-1.5 tabular-nums">{String(item.lead_time_days)}d</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}
      {(bomsQuery.data?.length ?? 0) === 0 && (
        <Card className="p-6 text-xs text-steel-500">
          Select a project configuration above and click <strong>Generate BOM</strong>.
        </Card>
      )}
    </div>
  );
}
