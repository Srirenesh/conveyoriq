import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Plus, Send, Trash2 } from 'lucide-react';

import { apiClient, ApiError, downloadApiFile } from '@/services/apiClient';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function QuotationsPage() {
  const queryClient = useQueryClient();
  const [projectId, setProjectId] = useState('');
  const [estimateId, setEstimateId] = useState('');
  const [deliveryTerms, setDeliveryTerms] = useState('Ex-Works, 4-6 Weeks');
  const [paymentTerms, setPaymentTerms] = useState('40% Advance, 60% Prior to Dispatch');
  const [warrantyTerms, setWarrantyTerms] = useState('12 Months against manufacturing defects');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const quotationsQuery = useQuery({ queryKey: ['quotations'], queryFn: () => apiClient.listQuotations() });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.listProjects() });
  const estimatesQuery = useQuery({ queryKey: ['cost-estimates'], queryFn: () => apiClient.listCostEstimates() });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.createQuotation({
        project_id: projectId,
        cost_estimate_id: estimateId,
        delivery_terms: deliveryTerms,
        payment_terms: paymentTerms,
        warranty_terms: warrantyTerms,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Quotation creation failed.'),
  });

  const reqApprovalMutation = useMutation({
    mutationFn: (id: string) => apiClient.requestQuotationApproval(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Request approval failed.'),
  });

  const issueMutation = useMutation({
    mutationFn: (id: string) => apiClient.issueQuotation(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['quotations'] }),
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Issue quotation failed.'),
  });

  const reviseMutation = useMutation({
    mutationFn: (id: string) => apiClient.reviseQuotation(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['quotations'] }),
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Revision creation failed.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteQuotation(id),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete quotation failed.'),
  });

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <Card className="p-4 xl:col-span-8">
        <div className="mb-3 flex items-center gap-2 border-b border-steel-200 pb-2">
          <FileText className="h-4 w-4 text-accent-600" />
          <h1 className="text-sm font-semibold text-steel-900">Customer Quotations</h1>
        </div>

        {errorMsg && <p className="mb-2 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{errorMsg}</p>}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                <th className="px-2 py-2">Quotation</th>
                <th className="px-2 py-2">Customer / Project</th>
                <th className="px-2 py-2">Total</th>
                <th className="px-2 py-2">Status</th>
                <th className="px-2 py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-200">
              {(quotationsQuery.data ?? []).map((q) => (
                <tr key={String(q.id)}>
                  <td className="px-2 py-2 font-mono font-medium">
                    {String(q.quotation_number)} (R{String(q.revision_number)})
                  </td>
                  <td className="px-2 py-2">
                    <div>{String(q.customer_name || '')}</div>
                    <div className="text-[10px] text-steel-500">{String(q.project_code || '')}</div>
                  </td>
                  <td className="px-2 py-2 font-mono tabular-nums">
                    {String(q.currency)} {Number(q.total_amount).toLocaleString()}
                  </td>
                  <td className="px-2 py-2">
                    <Badge tone={q.status === 'issued' || q.status === 'approved' ? 'green' : 'blue'}>
                      {String(q.status)}
                    </Badge>
                  </td>
                  <td className="flex flex-wrap gap-1 px-2 py-2">
                    {q.status === 'draft' && (
                      <Button size="sm" variant="outline" onClick={() => reqApprovalMutation.mutate(String(q.id))}>
                        Request Approval
                      </Button>
                    )}
                    {q.status === 'approved' && (
                      <Button size="sm" onClick={() => issueMutation.mutate(String(q.id))}>
                        <Send className="h-3 w-3" />
                        Issue
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => reviseMutation.mutate(String(q.id))}
                    >
                      Revise
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadApiFile(
                          `/quotations/${String(q.id)}/pdf`,
                          `${String(q.quotation_number)}_R${String(q.revision_number)}.pdf`,
                        )
                      }
                    >
                      <Download className="h-3 w-3" />
                      PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Delete quotation"
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        if (window.confirm(`Delete quotation ${String(q.quotation_number)} (R${String(q.revision_number)})?`)) {
                          deleteMutation.mutate(String(q.id));
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4 text-xs xl:col-span-4">
        <h2 className="mb-3 flex items-center gap-1.5 border-b border-steel-200 pb-2 text-sm font-semibold">
          <Plus className="h-4 w-4 text-accent-600" />
          Generate Quotation from Cost Estimate
        </h2>
        <div className="space-y-2.5">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
          >
            <option value="">Select project...</option>
            {(projectsQuery.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_code} — {p.name}
              </option>
            ))}
          </select>
          <select
            value={estimateId}
            onChange={(e) => setEstimateId(e.target.value)}
            className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
          >
            <option value="">Select cost estimate...</option>
            {(estimatesQuery.data ?? []).map((e) => (
              <option key={String(e.id)} value={String(e.id)}>
                {String(e.id).slice(0, 8)} — {String(e.currency)} {Number(e.total_cost).toLocaleString()}
              </option>
            ))}
          </select>
          <Input value={deliveryTerms} onChange={(e) => setDeliveryTerms(e.target.value)} placeholder="Delivery terms" />
          <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="Payment terms" />
          <Input value={warrantyTerms} onChange={(e) => setWarrantyTerms(e.target.value)} placeholder="Warranty terms" />
          <Button
            className="w-full"
            disabled={!projectId || !estimateId || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            Create Quotation
          </Button>
        </div>
      </Card>
    </div>
  );
}
