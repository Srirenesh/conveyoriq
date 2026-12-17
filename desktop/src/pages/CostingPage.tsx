import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DollarSign, Layers, Plus, Save, Trash2 } from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import { Button, Card, Input } from '@/components/ui/primitives';

interface MaterialDraftLine {
  localId: string;
  material_id?: string | null;
  name: string;
  grade: string;
  quantity: string;
  unit: string;
  unit_cost: string;
}

const MATERIAL_UNITS = ['kg', 'm', 'sqm', 'pcs', 'sheet', 'lot'];

export function CostingPage() {
  const queryClient = useQueryClient();
  const [projectId, setProjectId] = useState('');
  const [bomId, setBomId] = useState('');
  const [rawKg, setRawKg] = useState('220');
  const [fabHr, setFabHr] = useState('14');
  const [weldHr, setWeldHr] = useState('8');
  const [machHr, setMachHr] = useState('4');
  const [paintSqm, setPaintSqm] = useState('10');
  const [asmHr, setAsmHr] = useState('10');
  const [labHr, setLabHr] = useState('12');
  const [engHr, setEngHr] = useState('6');
  const [rateEdits, setRateEdits] = useState<Record<string, string>>({});

  // Materials attached to this cost estimate
  const [estimateMaterials, setEstimateMaterials] = useState<MaterialDraftLine[]>([]);

  // Company Saved Materials quick-add form
  const [matName, setMatName] = useState('');
  const [matGrade, setMatGrade] = useState('');
  const [matUnit, setMatUnit] = useState('kg');
  const [matUnitCost, setMatUnitCost] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ratesQuery = useQuery({ queryKey: ['cost-rates'], queryFn: () => apiClient.listCostRates() });
  const estimatesQuery = useQuery({ queryKey: ['cost-estimates'], queryFn: () => apiClient.listCostEstimates() });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.listProjects() });
  const bomsQuery = useQuery({ queryKey: ['boms'], queryFn: () => apiClient.listBoms() });
  const materialsQuery = useQuery({ queryKey: ['materials'], queryFn: () => apiClient.listMaterials() });

  const updateRateMutation = useMutation({
    mutationFn: ({ key, val }: { key: string; val: number }) => apiClient.updateCostRate(key, val),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['cost-rates'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Rate update failed.'),
  });

  const createMaterialMutation = useMutation({
    mutationFn: () =>
      apiClient.createMaterial({
        name: matName.trim(),
        grade: matGrade.trim() || undefined,
        unit: matUnit,
        unit_cost: Number(matUnitCost) || 0,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setMatName('');
      setMatGrade('');
      setMatUnitCost('');
      queryClient.invalidateQueries({ queryKey: ['materials'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to save material.'),
  });

  const deleteMaterialMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteMaterial(id),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['materials'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete material failed.'),
  });

  const createEstimateMutation = useMutation({
    mutationFn: () =>
      apiClient.createCostEstimate({
        project_id: projectId,
        bom_id: bomId || null,
        raw_material_kg: Number(rawKg) || 0,
        fabrication_hours: Number(fabHr) || 0,
        welding_hours: Number(weldHr) || 0,
        machining_hours: Number(machHr) || 0,
        painting_sqm: Number(paintSqm) || 0,
        assembly_hours: Number(asmHr) || 0,
        labour_hours: Number(labHr) || 0,
        engineering_hours: Number(engHr) || 0,
        materials: estimateMaterials
          .filter((m) => m.name.trim() && (Number(m.quantity) || 0) > 0)
          .map((m) => ({
            material_id: m.material_id || null,
            name: m.name.trim(),
            grade: m.grade.trim() || null,
            quantity: Number(m.quantity) || 0,
            unit: m.unit || 'kg',
            unit_cost: Number(m.unit_cost) || 0,
          })),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['cost-estimates'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Cost calculation failed.'),
  });

  const deleteEstimateMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteCostEstimate(id),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['cost-estimates'] });
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      queryClient.invalidateQueries({ queryKey: ['profit-loss'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete cost estimate failed.'),
  });

  const addBlankMaterialRow = () => {
    setEstimateMaterials((prev) => [
      ...prev,
      {
        localId: `mat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        material_id: null,
        name: '',
        grade: '',
        quantity: '1',
        unit: 'kg',
        unit_cost: '0',
      },
    ]);
  };

  const addSavedMaterialToEstimate = (materialId: string) => {
    const found = (materialsQuery.data ?? []).find((m) => String(m.id) === materialId);
    if (!found) return;
    setEstimateMaterials((prev) => [
      ...prev,
      {
        localId: `mat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        material_id: String(found.id),
        name: String(found.name),
        grade: found.grade ? String(found.grade) : '',
        quantity: '1',
        unit: String(found.unit || 'kg'),
        unit_cost: String(found.unit_cost ?? 0),
      },
    ]);
  };

  const updateMaterialRow = (localId: string, patch: Partial<MaterialDraftLine>) => {
    setEstimateMaterials((prev) => prev.map((m) => (m.localId === localId ? { ...m, ...patch } : m)));
  };

  const removeMaterialRow = (localId: string) => {
    setEstimateMaterials((prev) => prev.filter((m) => m.localId !== localId));
  };

  const addedMaterialsTotal = estimateMaterials.reduce(
    (sum, m) => sum + (Number(m.quantity) || 0) * (Number(m.unit_cost) || 0),
    0,
  );

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <div className="space-y-4 xl:col-span-5">
        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2 border-b border-steel-200 pb-2">
            <DollarSign className="h-4 w-4 text-accent-600" />
            <h1 className="text-sm font-semibold text-steel-900">Configurable Company Cost Rates</h1>
          </div>
          <div className="space-y-1.5 text-xs">
            {(ratesQuery.data ?? []).map((r) => {
              const key = String(r.rate_key);
              const currentVal = rateEdits[key] ?? String(r.rate_value);
              return (
                <div key={key} className="flex items-center justify-between gap-2 rounded bg-steel-50 px-2.5 py-1.5">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-steel-900">{String(r.label)}</div>
                    <div className="text-[10px] text-steel-500">{String(r.unit)}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      className="w-24 text-right font-mono"
                      value={currentVal}
                      onChange={(e) => setRateEdits((prev) => ({ ...prev, [key]: e.target.value }))}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateRateMutation.mutate({ key, val: Number(currentVal) || 0 })}
                    >
                      <Save className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="p-4 text-xs">
          <div className="mb-3 flex items-center gap-2 border-b border-steel-200 pb-2">
            <Layers className="h-4 w-4 text-accent-600" />
            <h2 className="text-sm font-semibold text-steel-900">
              Saved Materials Master ({materialsQuery.data?.length ?? 0})
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <Input
              value={matName}
              onChange={(e) => setMatName(e.target.value)}
              placeholder="Material name (e.g. MS Plate)"
            />
            <Input
              value={matGrade}
              onChange={(e) => setMatGrade(e.target.value)}
              placeholder="Grade (e.g. IS 2062 / SS 304)"
            />
            <select
              value={matUnit}
              onChange={(e) => setMatUnit(e.target.value)}
              className="h-8 rounded border border-steel-300 bg-white px-2 text-xs"
            >
              {MATERIAL_UNITS.map((u) => (
                <option key={u} value={u}>
                  Unit: {u}
                </option>
              ))}
            </select>
            <Input
              type="number"
              value={matUnitCost}
              onChange={(e) => setMatUnitCost(e.target.value)}
              placeholder="Unit Cost (INR)"
            />
          </div>
          <Button
            size="sm"
            className="mt-2 w-full"
            disabled={!matName.trim() || createMaterialMutation.isPending}
            onClick={() => createMaterialMutation.mutate()}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Material to Master List
          </Button>

          <div className="mt-3 max-h-52 space-y-1.5 overflow-y-auto">
            {(materialsQuery.data ?? []).map((m) => (
              <div
                key={String(m.id)}
                className="flex items-center justify-between gap-2 rounded bg-steel-50 px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-steel-900">
                    {String(m.name)} {m.grade ? `(${String(m.grade)})` : ''}
                  </div>
                  <div className="font-mono text-[10px] text-steel-500">
                    {String(m.code)} • {String(m.currency)} {Number(m.unit_cost).toLocaleString()} / {String(m.unit)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => addSavedMaterialToEstimate(String(m.id))}
                    title="Add this material to current estimate"
                  >
                    <Plus className="h-3 w-3" />
                    Use
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    title={`Delete material ${String(m.name)}`}
                    onClick={() => {
                      if (window.confirm(`Delete saved material '${String(m.name)}'?`)) {
                        deleteMaterialMutation.mutate(String(m.id));
                      }
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
            {(materialsQuery.data?.length ?? 0) === 0 && (
              <p className="text-steel-500">No saved materials yet. Add one above or inline in an estimate.</p>
            )}
          </div>
        </Card>
      </div>

      <div className="space-y-4 xl:col-span-7">
        <Card className="p-4 text-xs">
          <h2 className="mb-3 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
            Run Manufacturing Cost Estimate
          </h2>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="h-8 rounded border border-steel-300 bg-white px-2 text-xs"
            >
              <option value="">Select project...</option>
              {(projectsQuery.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_code} — {p.name}
                </option>
              ))}
            </select>
            <select
              value={bomId}
              onChange={(e) => setBomId(e.target.value)}
              className="h-8 rounded border border-steel-300 bg-white px-2 text-xs"
            >
              <option value="">Optional: link BOM for purchased parts...</option>
              {(bomsQuery.data ?? []).map((b) => (
                <option key={String(b.id)} value={String(b.id)}>
                  BOM R{String(b.revision_number)} (Catalogue: {Number(b.total_material_cost).toFixed(2)})
                </option>
              ))}
            </select>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            {[
              ['Base Raw Material (kg)', rawKg, setRawKg],
              ['Fabrication (hrs)', fabHr, setFabHr],
              ['Welding (hrs)', weldHr, setWeldHr],
              ['Machining (hrs)', machHr, setMachHr],
              ['Painting (sqm)', paintSqm, setPaintSqm],
              ['Assembly (hrs)', asmHr, setAsmHr],
              ['Labour (hrs)', labHr, setLabHr],
              ['Engineering (hrs)', engHr, setEngHr],
            ].map(([lbl, val, setter]) => (
              <div key={String(lbl)}>
                <label className="mb-0.5 block text-[10px] text-steel-600">{String(lbl)}</label>
                <Input
                  type="number"
                  value={String(val)}
                  onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                />
              </div>
            ))}
          </div>

          {/* Interactive Estimate Materials Table */}
          <div className="mt-4 rounded border border-steel-200 bg-steel-50 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-steel-900">
                Materials in Estimate ({estimateMaterials.length}) — Added Cost: INR{' '}
                {addedMaterialsTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(materialsQuery.data?.length ?? 0) > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) addSavedMaterialToEstimate(e.target.value);
                    }}
                    className="h-7 rounded border border-steel-300 bg-white px-2 text-xs"
                  >
                    <option value="">+ Pick Saved Material...</option>
                    {(materialsQuery.data ?? []).map((m) => (
                      <option key={String(m.id)} value={String(m.id)}>
                        {String(m.name)} ({String(m.currency)} {Number(m.unit_cost)}/{String(m.unit)})
                      </option>
                    ))}
                  </select>
                )}
                <Button type="button" size="sm" variant="outline" onClick={addBlankMaterialRow}>
                  <Plus className="h-3 w-3" />
                  Add Material
                </Button>
              </div>
            </div>

            {estimateMaterials.length === 0 ? (
              <p className="text-[11px] text-steel-500">
                No extra materials added yet. Click <strong>Add Material</strong> or pick from Saved Materials to
                include custom steel grades, belts, rollers, fasteners, or consumables.
              </p>
            ) : (
              <div className="space-y-1.5">
                {estimateMaterials.map((row) => {
                  const lineTotal = (Number(row.quantity) || 0) * (Number(row.unit_cost) || 0);
                  return (
                    <div
                      key={row.localId}
                      className="grid grid-cols-1 gap-1.5 rounded border border-steel-200 bg-white p-2 md:grid-cols-12 md:items-center"
                    >
                      <div className="md:col-span-3">
                        <Input
                          value={row.name}
                          onChange={(e) => updateMaterialRow(row.localId, { name: e.target.value })}
                          placeholder="Material name"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <Input
                          value={row.grade}
                          onChange={(e) => updateMaterialRow(row.localId, { grade: e.target.value })}
                          placeholder="Grade"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <Input
                          type="number"
                          value={row.quantity}
                          onChange={(e) => updateMaterialRow(row.localId, { quantity: e.target.value })}
                          placeholder="Qty"
                        />
                      </div>
                      <div className="md:col-span-1">
                        <select
                          value={row.unit}
                          onChange={(e) => updateMaterialRow(row.localId, { unit: e.target.value })}
                          className="h-8 w-full rounded border border-steel-300 bg-white px-1 text-xs"
                        >
                          {MATERIAL_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <Input
                          type="number"
                          value={row.unit_cost}
                          onChange={(e) => updateMaterialRow(row.localId, { unit_cost: e.target.value })}
                          placeholder="Unit INR"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-1 md:col-span-2">
                        <span className="font-mono text-[11px] font-medium text-steel-800">
                          {lineTotal.toFixed(0)}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          title="Remove material"
                          onClick={() => removeMaterialRow(row.localId)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {errorMsg && <p className="mt-2 text-red-600">{errorMsg}</p>}
          <div className="mt-3 flex justify-end">
            <Button
              disabled={!projectId || createEstimateMutation.isPending}
              onClick={() => createEstimateMutation.mutate()}
            >
              Calculate & Save Cost Estimate
            </Button>
          </div>
        </Card>

        <Card className="p-4 text-xs">
          <h2 className="mb-2 border-b border-steel-200 pb-1.5 font-semibold text-steel-900">
            Saved Cost Estimates ({estimatesQuery.data?.length ?? 0})
          </h2>
          <div className="space-y-2">
            {(estimatesQuery.data ?? []).map((e) => {
              const mats = (e.materials as Array<Record<string, unknown>>) || [];
              return (
                <div key={String(e.id)} className="rounded border border-steel-200 bg-steel-50 p-2.5">
                  <div className="flex items-center justify-between font-semibold">
                    <span>Estimate {String(e.id).slice(0, 8)}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-accent-700">
                        Total: {String(e.currency)} {Number(e.total_cost).toLocaleString()}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Delete cost estimate"
                        disabled={deleteEstimateMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`Delete cost estimate ${String(e.id).slice(0, 8)}?`)) {
                            deleteEstimateMutation.mutate(String(e.id));
                          }
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-1 grid grid-cols-3 gap-1 text-[11px] text-steel-600 md:grid-cols-6">
                    <span>Raw Mat: {Number(e.raw_material_cost).toFixed(0)}</span>
                    <span>Purchased: {Number(e.purchased_component_cost).toFixed(0)}</span>
                    <span>Fab/Weld: {(Number(e.fabrication_cost) + Number(e.welding_cost)).toFixed(0)}</span>
                    <span>Overhead: {Number(e.overhead_amount).toFixed(0)}</span>
                    <span>Mfg Cost: {(Number(e.subtotal_before_tax) - Number(e.profit_amount)).toFixed(0)}</span>
                    <span className="font-medium text-emerald-700">Profit: +{Number(e.profit_amount).toFixed(0)}</span>
                  </div>
                  {mats.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1 border-t border-steel-200 pt-1.5 text-[10px] text-steel-600">
                      {mats.map((m, idx) => (
                        <span key={idx} className="rounded border border-steel-200 bg-white px-1.5 py-0.5 font-mono">
                          {String(m.name)}
                          {m.grade ? ` (${String(m.grade)})` : ''}: {String(m.quantity)} {String(m.unit)} ×{' '}
                          {Number(m.unit_cost)} = {Number(m.line_total).toFixed(0)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
