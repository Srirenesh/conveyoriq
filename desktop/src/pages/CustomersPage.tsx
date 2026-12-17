import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, Plus, Search, Trash2 } from 'lucide-react';
import type { CustomerSummary } from '@conveyoriq/shared';

import { apiClient, ApiError } from '@/services/apiClient';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

const customerSchema = z.object({
  company_name: z.string().min(2, 'Company name is required'),
  contact_person: z.string().min(2, 'Contact person is required'),
  email: z.string().optional(),
  phone: z.string().optional(),
  industry: z.string().optional(),
  tax_id: z.string().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
});

type CustomerFormValues = z.infer<typeof customerSchema>;

export function CustomersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CustomerSummary | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const customersQuery = useQuery({
    queryKey: ['customers', search],
    queryFn: () => apiClient.listCustomers(search || undefined),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
  });

  const createMutation = useMutation({
    mutationFn: (values: CustomerFormValues) => apiClient.createCustomer(values),
    onSuccess: (created) => {
      setErrorMsg(null);
      reset();
      setSelected(created);
      queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create customer.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteCustomer(id),
    onSuccess: (_, deletedId) => {
      setErrorMsg(null);
      if (selected?.id === deletedId) setSelected(null);
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['enquiries'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      queryClient.invalidateQueries({ queryKey: ['prod-orders'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to delete customer.');
    },
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="p-4 lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-steel-200 pb-2.5">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-accent-600" />
            <h1 className="text-sm font-semibold text-steel-900">Customer Directory</h1>
            <span className="text-xs tabular-nums text-steel-500">
              ({customersQuery.data?.length ?? 0})
            </span>
          </div>
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-steel-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code or company..."
              className="pl-8"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                <th className="px-2.5 py-2 font-semibold">Code</th>
                <th className="px-2.5 py-2 font-semibold">Company</th>
                <th className="px-2.5 py-2 font-semibold">Contact</th>
                <th className="px-2.5 py-2 font-semibold">Industry</th>
                <th className="px-2.5 py-2 font-semibold">Status</th>
                <th className="px-2.5 py-2 font-semibold">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-200">
              {(customersQuery.data ?? []).map((c) => (
                <tr
                  key={c.id}
                  onClick={() => setSelected(c)}
                  className={`cursor-pointer hover:bg-steel-50 ${
                    selected?.id === c.id ? 'bg-blue-50/70' : ''
                  }`}
                >
                  <td className="px-2.5 py-2 font-mono text-steel-700">{c.code}</td>
                  <td className="px-2.5 py-2 font-medium text-steel-900">{c.company_name}</td>
                  <td className="px-2.5 py-2 text-steel-700">
                    <div>{c.contact_person}</div>
                    {c.email && <div className="text-[11px] text-steel-500">{c.email}</div>}
                  </td>
                  <td className="px-2.5 py-2 text-steel-600">{c.industry || '—'}</td>
                  <td className="px-2.5 py-2">
                    <Badge tone={c.is_active ? 'green' : 'neutral'}>
                      {c.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </td>
                  <td className="px-2.5 py-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Delete customer ${c.company_name}?`)) {
                          deleteMutation.mutate(c.id);
                        }
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </td>
                </tr>
              ))}
              {!customersQuery.isLoading && (customersQuery.data?.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={5} className="px-2.5 py-6 text-center text-steel-500">
                    No customers found. Create a customer record on the right.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {selected && (
          <div className="mt-4 rounded border border-steel-200 bg-steel-50 p-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-steel-900">
                {selected.code} — {selected.company_name}
              </div>
              <span className="text-[11px] tabular-nums text-steel-500">v{selected.version}</span>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-2 text-steel-600">
              <div>Phone: {selected.phone || '—'}</div>
              <div>Tax ID: {selected.tax_id || '—'}</div>
              <div className="col-span-2">Address: {selected.address || '—'}</div>
              {selected.notes && <div className="col-span-2">Notes: {selected.notes}</div>}
            </div>
          </div>
        )}
      </Card>

      <Card className="p-4">
        <h2 className="mb-3 flex items-center gap-1.5 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
          <Plus className="h-4 w-4 text-accent-600" />
          New Customer Record
        </h2>
        <form onSubmit={handleSubmit((v) => createMutation.mutate(v))} className="space-y-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-steel-700">Company Name *</label>
            <Input {...register('company_name')} placeholder="Acme Logistics Ltd." />
            {errors.company_name && (
              <p className="text-[11px] text-red-600">{errors.company_name.message}</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-steel-700">Contact Person *</label>
            <Input {...register('contact_person')} placeholder="Rahul Sharma" />
            {errors.contact_person && (
              <p className="text-[11px] text-red-600">{errors.contact_person.message}</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-steel-700">Email</label>
              <Input {...register('email')} placeholder="ops@acme.com" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-steel-700">Phone</label>
              <Input {...register('phone')} placeholder="+91 98..." />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-steel-700">Industry</label>
              <Input {...register('industry')} placeholder="Automotive / FMCG" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-steel-700">Tax / GST ID</label>
              <Input {...register('tax_id')} placeholder="GSTIN / VAT" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-steel-700">Site / Billing Address</label>
            <Input {...register('address')} placeholder="Plant 2, Industrial Estate" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-steel-700">Notes</label>
            <Input {...register('notes')} placeholder="Preferred standards or delivery notes" />
          </div>
          {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}
          <Button type="submit" className="w-full" disabled={createMutation.isPending}>
            {createMutation.isPending ? 'Saving...' : 'Save Customer'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
