import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Truck } from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function SuppliersPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [leadDays, setLeadDays] = useState('7');
  const [prCompId, setPrCompId] = useState('');
  const [prQty, setPrQty] = useState('10');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const suppliersQuery = useQuery({ queryKey: ['suppliers'], queryFn: () => apiClient.listSuppliers() });
  const componentsQuery = useQuery({ queryKey: ['components'], queryFn: () => apiClient.listComponents() });
  const prsQuery = useQuery({ queryKey: ['purchase-reqs'], queryFn: () => apiClient.listPurchaseRequisitions() });

  const createSupplier = useMutation({
    mutationFn: () =>
      apiClient.createSupplier({
        name,
        contact_person: contact || undefined,
        email: email || undefined,
        phone: phone || undefined,
        lead_time_days_default: Number(leadDays) || 7,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setName('');
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create supplier.'),
  });

  const createPr = useMutation({
    mutationFn: () =>
      apiClient.createPurchaseRequisition({
        component_id: prCompId,
        requested_qty: Number(prQty) || 1,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['purchase-reqs'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to submit PR.'),
  });

  const deleteSupplierMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteSupplier(id),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete supplier failed.'),
  });

  const deletePrMutation = useMutation({
    mutationFn: (id: string) => apiClient.deletePurchaseRequisition(id),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['purchase-reqs'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete PR failed.'),
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="p-4 lg:col-span-2">
        <div className="mb-3 flex items-center gap-2 border-b border-steel-200 pb-2">
          <Truck className="h-4 w-4 text-accent-600" />
          <h1 className="text-sm font-semibold text-steel-900">Suppliers & Purchase Requisitions</h1>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                <th className="px-2 py-2">Code</th>
                <th className="px-2 py-2">Supplier Name</th>
                <th className="px-2 py-2">Contact</th>
                <th className="px-2 py-2">Default Lead</th>
                <th className="px-2 py-2">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-200">
              {(suppliersQuery.data ?? []).map((s) => (
                <tr key={String(s.id)}>
                  <td className="px-2 py-2 font-mono">{String(s.code)}</td>
                  <td className="px-2 py-2 font-medium">{String(s.name)}</td>
                  <td className="px-2 py-2 text-steel-600">{String(s.contact_person || '—')}</td>
                  <td className="px-2 py-2 tabular-nums">{String(s.lead_time_days_default)}d</td>
                  <td className="px-2 py-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (window.confirm(`Delete supplier ${String(s.name)}?`)) {
                          deleteSupplierMutation.mutate(String(s.id));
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

        <h2 className="mb-2 mt-5 border-b border-steel-200 pb-1.5 text-xs font-semibold text-steel-900">
          Purchase Requisitions
        </h2>
        <div className="space-y-1.5 text-xs">
          {(prsQuery.data ?? []).map((pr) => (
            <div key={String(pr.id)} className="flex items-center justify-between rounded bg-steel-50 px-2.5 py-1.5">
              <span>
                <strong className="font-mono">{String(pr.pr_number)}</strong> • {String(pr.part_number)} x{' '}
                {String(pr.requested_qty)}
              </span>
              <div className="flex items-center gap-1.5">
                <Badge tone="blue">{String(pr.status)}</Badge>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (window.confirm(`Delete ${String(pr.pr_number)}?`)) {
                      deletePrMutation.mutate(String(pr.id));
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

      <div className="space-y-4">
        <Card className="p-4 text-xs">
          <h2 className="mb-2 flex items-center gap-1.5 border-b border-steel-200 pb-2 text-sm font-semibold">
            <Plus className="h-4 w-4 text-accent-600" />
            Add Supplier
          </h2>
          <div className="space-y-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Supplier Name *" />
            <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contact Person" />
            <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" />
            <Input type="number" value={leadDays} onChange={(e) => setLeadDays(e.target.value)} placeholder="Lead Time (days)" />
            <Button className="w-full" disabled={!name || createSupplier.isPending} onClick={() => createSupplier.mutate()}>
              Save Supplier
            </Button>
          </div>
        </Card>

        <Card className="p-4 text-xs">
          <h2 className="mb-2 border-b border-steel-200 pb-2 text-sm font-semibold">
            Raise Purchase Requisition
          </h2>
          <div className="space-y-2">
            <select
              value={prCompId}
              onChange={(e) => setPrCompId(e.target.value)}
              className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
            >
              <option value="">Select component...</option>
              {(componentsQuery.data ?? []).map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.part_number)} — {String(c.description)}
                </option>
              ))}
            </select>
            <Input type="number" value={prQty} onChange={(e) => setPrQty(e.target.value)} placeholder="Requested Qty" />
            {errorMsg && <p className="text-red-600">{errorMsg}</p>}
            <Button className="w-full" disabled={!prCompId || createPr.isPending} onClick={() => createPr.mutate()}>
              Submit Purchase Requisition
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
