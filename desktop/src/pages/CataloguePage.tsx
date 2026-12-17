import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers, Plus, Search, Trash2 } from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function CataloguePage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [partNumber, setPartNumber] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<'fabricated' | 'purchased' | 'standard'>('purchased');
  const [materialName, setMaterialName] = useState('');
  const [dimensions, setDimensions] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [supplierId, setSupplierId] = useState('');
  const [price, setPrice] = useState('0');
  const [leadTime, setLeadTime] = useState('7');
  const [initialStock, setInitialStock] = useState('0');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const componentsQuery = useQuery({
    queryKey: ['components', search],
    queryFn: () => apiClient.listComponents(search || undefined),
  });
  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiClient.listSuppliers(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.createComponent({
        part_number: partNumber,
        description,
        category,
        material_name: materialName || undefined,
        dimensions: dimensions || undefined,
        unit,
        supplier_id: supplierId || undefined,
        purchase_price: Number(price) || 0,
        lead_time_days: Number(leadTime) || 7,
        initial_stock: Number(initialStock) || 0,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setPartNumber('');
      setDescription('');
      queryClient.invalidateQueries({ queryKey: ['components'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to add component.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteComponent(id),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['components'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete component failed.'),
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="p-4 lg:col-span-2">
        <div className="mb-3 flex items-center justify-between border-b border-steel-200 pb-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent-600" />
            <h1 className="text-sm font-semibold text-steel-900">Component Master Catalogue</h1>
          </div>
          <div className="relative w-60">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-steel-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search part number..."
              className="pl-8"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                <th className="px-2 py-2 font-semibold">Part No.</th>
                <th className="px-2 py-2 font-semibold">Description</th>
                <th className="px-2 py-2 font-semibold">Category</th>
                <th className="px-2 py-2 font-semibold">Supplier</th>
                <th className="px-2 py-2 font-semibold">Price</th>
                <th className="px-2 py-2 font-semibold">Lead</th>
                <th className="px-2 py-2 font-semibold">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-200">
              {(componentsQuery.data ?? []).map((c) => (
                <tr key={String(c.id)} className="hover:bg-steel-50">
                  <td className="px-2 py-2 font-mono font-medium">{String(c.part_number)}</td>
                  <td className="px-2 py-2">
                    <div>{String(c.description)}</div>
                    <div className="text-[10px] text-steel-500">
                      {String(c.material_name || '')} {String(c.dimensions || '')}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <Badge tone="blue">{String(c.category)}</Badge>
                  </td>
                  <td className="px-2 py-2 text-steel-600">{String(c.supplier_name || '—')}</td>
                  <td className="px-2 py-2 font-mono tabular-nums">
                    {String(c.currency)} {Number(c.purchase_price).toFixed(2)}
                  </td>
                  <td className="px-2 py-2 tabular-nums">{String(c.lead_time_days)}d</td>
                  <td className="px-2 py-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (window.confirm(`Delete component ${String(c.part_number)}?`)) {
                          deleteMutation.mutate(String(c.id));
                        }
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </td>
                </tr>
              ))}
              {(componentsQuery.data?.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={6} className="px-2 py-6 text-center text-steel-500">
                    No catalogue components added yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="mb-3 flex items-center gap-1.5 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
          <Plus className="h-4 w-4 text-accent-600" />
          Add Catalogue Component
        </h2>
        <div className="space-y-2.5 text-xs">
          <Input value={partNumber} onChange={(e) => setPartNumber(e.target.value)} placeholder="Part No. (e.g. STD-MTR-0P37KW)" />
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Component description" />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as 'fabricated' | 'purchased' | 'standard')}
              className="h-8 rounded border border-steel-300 bg-white px-2 text-xs"
            >
              <option value="purchased">Purchased</option>
              <option value="fabricated">Fabricated</option>
              <option value="standard">Standard</option>
            </select>
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Unit (pcs/m/kg)" />
          </div>
          <Input value={materialName} onChange={(e) => setMaterialName(e.target.value)} placeholder="Material (e.g. Mild Steel / PU)" />
          <Input value={dimensions} onChange={(e) => setDimensions(e.target.value)} placeholder="Dimensions spec" />
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
          >
            <option value="">No supplier assigned</option>
            {(suppliersQuery.data ?? []).map((s) => (
              <option key={String(s.id)} value={String(s.id)}>
                {String(s.code)} — {String(s.name)}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-0.5 block text-[10px] text-steel-500">Unit Price</label>
              <Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div>
              <label className="mb-0.5 block text-[10px] text-steel-500">Lead (d)</label>
              <Input type="number" value={leadTime} onChange={(e) => setLeadTime(e.target.value)} />
            </div>
            <div>
              <label className="mb-0.5 block text-[10px] text-steel-500">Opening Qty</label>
              <Input type="number" value={initialStock} onChange={(e) => setInitialStock(e.target.value)} />
            </div>
          </div>
          {errorMsg && <p className="text-red-600">{errorMsg}</p>}
          <Button
            className="w-full"
            disabled={!partNumber || !description || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            Save Component & Register Inventory
          </Button>
        </div>
      </Card>
    </div>
  );
}
