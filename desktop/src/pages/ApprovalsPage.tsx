import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function ApprovalsPage() {
  const queryClient = useQueryClient();
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const approvalsQuery = useQuery({ queryKey: ['approvals'], queryFn: () => apiClient.listApprovals() });

  const decideMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) =>
      apiClient.decideApproval(id, decision, notes || undefined),
    onSuccess: () => {
      setErrorMsg(null);
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Approval action failed.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteApproval(id),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete approval failed.'),
  });

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-steel-200 pb-2">
        <div className="flex items-center gap-2">
          <CheckSquare className="h-4 w-4 text-accent-600" />
          <h1 className="text-sm font-semibold text-steel-900">Engineering & Management Approvals</h1>
        </div>
        <Input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Decision notes (optional)..."
          className="w-72"
        />
      </div>

      {errorMsg && <p className="mb-2 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{errorMsg}</p>}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
              <th className="px-2 py-2">Type</th>
              <th className="px-2 py-2">Title</th>
              <th className="px-2 py-2">Requested By</th>
              <th className="px-2 py-2">Status</th>
              <th className="px-2 py-2">Decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-steel-200">
            {(approvalsQuery.data ?? []).map((a) => (
              <tr key={String(a.id)}>
                <td className="px-2 py-2 font-mono">{String(a.entity_type)}</td>
                <td className="px-2 py-2 font-medium">{String(a.title)}</td>
                <td className="px-2 py-2 text-steel-600">{String(a.requested_by_username || '—')}</td>
                <td className="px-2 py-2">
                  <Badge tone={a.status === 'approved' ? 'green' : a.status === 'rejected' ? 'red' : 'amber'}>
                    {String(a.status)}
                  </Badge>
                </td>
                <td className="flex gap-1.5 px-2 py-2">
                  {a.status === 'pending' ? (
                    <>
                      <Button
                        size="sm"
                        onClick={() => decideMutation.mutate({ id: String(a.id), decision: 'approved' })}
                      >
                        <ThumbsUp className="h-3 w-3" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => decideMutation.mutate({ id: String(a.id), decision: 'rejected' })}
                      >
                        <ThumbsDown className="h-3 w-3" />
                        Reject
                      </Button>
                    </>
                  ) : (
                    <span className="text-steel-500">By {String(a.decided_by_username || '—')}</span>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Delete approval record"
                    disabled={deleteMutation.isPending}
                    onClick={() => {
                      if (window.confirm(`Delete approval record ${String(a.id).slice(0, 8)}?`)) {
                        deleteMutation.mutate(String(a.id));
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                  </Button>
                </td>
              </tr>
            ))}
            {(approvalsQuery.data?.length ?? 0) === 0 && (
              <tr>
                <td colSpan={5} className="px-2 py-6 text-center text-steel-500">
                  No approval records yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
