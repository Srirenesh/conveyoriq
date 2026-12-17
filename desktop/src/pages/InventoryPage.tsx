import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Package, Trash2 } from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function InventoryPage() {
  const queryClient = useQueryClient();
  const [selectedInvId, setSelectedInvId] = useState('');
  const [txType, setTxType] = useState<'receipt' | 'issue' | 'reserve' | 'release' | 'adjust'>('receipt');
  const [qty, setQty] = useState('1');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const invQuery = useQuery({ queryKey: ['inventory'], queryFn: () => apiClient.listInventory() });
  const txQuery = useQuery({ queryKey: ['stock-tx'], queryFn: () => apiClient.listStockTransactions() });

  const txMutation = useMutation({
    mutationFn: () =>
      apiClient.postStockTransaction({
        inventory_id: selectedInvId,
        tx_type: txType,
        quantity: Number(qty) || 1,
        notes: notes || undefined,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['stock-tx'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Stock transaction failed.'),
  });

  const deleteInvMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteInventoryItem(id),
    onSuccess: (_, id) => {
      setErrorMsg(null);
      if (selectedInvId === id) setSelectedInvId('');
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['stock-tx'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete inventory item failed.'),
  });

  const deleteTxMutation = useMutation({
    mutationFn: (txId: string) => apiClient.deleteStockTransaction(txId),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['stock-tx'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete transaction failed.'),
  });

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <Card className="p-4 xl:col-span-8">
        <div className="mb-3 flex items-center gap-2 border-b border-steel-200 pb-2">
          <Package className="h-4 w-4 text-accent-600" />
          <h1 className="text-sm font-semibold text-steel-900">Central Inventory & Stock Levels</h1>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                <th className="px-2 py-2">Part No.</th>
                <th className="px-2 py-2">On Hand</th>
                <th className="px-2 py-2">Reserved</th>
                <th className="px-2 py-2">Available</th>
                <th className="px-2 py-2">Incoming</th>
                <th className="px-2 py-2">Alert</th>
                <th className="px-2 py-2">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-200">
              {(invQuery.data ?? []).map((item) => (
                <tr
                  key={String(item.id)}
                  onClick={() => setSelectedInvId(String(item.id))}
                  className={`cursor-pointer hover:bg-steel-50 ${
                    selectedInvId === String(item.id) ? 'bg-blue-50/70' : ''
                  }`}
                >
                  <td className="px-2 py-2">
                    <div className="font-mono font-medium">{String(item.part_number || '—')}</div>
                    <div className="text-[10px] text-steel-500">{String(item.description || '')}</div>
                  </td>
                  <td className="px-2 py-2 tabular-nums">{String(item.on_hand_qty)}</td>
                  <td className="px-2 py-2 tabular-nums">{String(item.reserved_qty)}</td>
                  <td className="px-2 py-2 font-semibold tabular-nums">{String(item.available_qty)}</td>
                  <td className="px-2 py-2 tabular-nums">{String(item.incoming_qty)}</td>
                  <td className="px-2 py-2">
                    <Badge tone={item.needs_reorder ? 'red' : 'green'}>
                      {item.needs_reorder ? 'Reorder' : 'OK'}
                    </Badge>
                  </td>
                  <td className="px-2 py-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Delete inventory record ${String(item.part_number || item.id)}?`)) {
                          deleteInvMutation.mutate(String(item.id));
                        }
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="space-y-4 xl:col-span-4">
        <Card className="p-4 text-xs">
          <h2 className="mb-2 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
            Post Transactional Stock Movement
          </h2>
          <div className="space-y-2.5">
            <select
              value={selectedInvId}
              onChange={(e) => setSelectedInvId(e.target.value)}
              className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
            >
              <option value="">Select inventory item...</option>
              {(invQuery.data ?? []).map((i) => (
                <option key={String(i.id)} value={String(i.id)}>
                  {String(i.part_number)} (Avail: {String(i.available_qty)})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as typeof txType)}
                className="h-8 rounded border border-steel-300 bg-white px-2 text-xs"
              >
                <option value="receipt">Receipt (+)</option>
                <option value="reserve">Reserve</option>
                <option value="issue">Issue (-)</option>
                <option value="release">Release Reservation</option>
                <option value="adjust">Adjust On-Hand</option>
              </select>
              <Input type="number" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Qty" />
            </div>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reference / Project note" />
            {errorMsg && <p className="text-red-600">{errorMsg}</p>}
            <Button
              className="w-full"
              disabled={!selectedInvId || txMutation.isPending}
              onClick={() => txMutation.mutate()}
            >
              Execute Stock Transaction
            </Button>
          </div>
        </Card>

        <Card className="p-4 text-xs">
          <h2 className="mb-2 border-b border-steel-200 pb-1.5 font-semibold text-steel-900">
            Recent Stock Ledger
          </h2>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {(txQuery.data ?? []).map((t) => (
              <div key={String(t.id)} className="flex items-center justify-between rounded bg-steel-50 px-2 py-1.5">
                <span>
                  <strong>{String(t.tx_type).toUpperCase()}</strong> ({String(t.quantity)})
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-steel-500">{String(t.actor_username || '')}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    title="Delete stock ledger entry"
                    onClick={() => {
                      if (window.confirm(`Delete ${String(t.tx_type).toUpperCase()} ledger entry?`)) {
                        deleteTxMutation.mutate(String(t.id));
                      }
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
