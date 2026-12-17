import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, CheckCircle2, Play, Trash2 } from 'lucide-react';
import type { CadMeasurements, TechnicalSpecs } from '@conveyoriq/shared';

import { apiClient, ApiError } from '@/services/apiClient';
import {
  TechnicalSpecsForm,
  createEmptyTechnicalSpecs,
} from '@/components/specifications/TechnicalSpecsForm';
import { Badge, Button, Card } from '@/components/ui/primitives';

export function EngineeringCalculatorPage() {
  const queryClient = useQueryClient();
  const [selectedConfigId, setSelectedConfigId] = useState('');
  const [familyCode, setFamilyCode] = useState('belt');
  const [specs, setSpecs] = useState<TechnicalSpecs>(createEmptyTechnicalSpecs());
  const [result, setResult] = useState<CadMeasurements | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.listProjects() });
  const standardsQuery = useQuery({
    queryKey: ['engineering-standards'],
    queryFn: () => apiClient.engineeringStandards(),
  });
  const historyQuery = useQuery({
    queryKey: ['config-calcs', selectedConfigId],
    queryFn: () => apiClient.listConfigCalculations(selectedConfigId),
    enabled: Boolean(selectedConfigId),
  });

  const allConfigs = (projectsQuery.data ?? []).flatMap((p) =>
    p.configurations.map((c) => ({
      ...c,
      label: `${p.project_code} • ${c.tag_number || c.name} (${c.conveyor_type_code})`,
    })),
  );

  useEffect(() => {
    if (selectedConfigId && projectsQuery.data && !allConfigs.some((c) => c.id === selectedConfigId)) {
      setSelectedConfigId('');
    }
  }, [allConfigs, projectsQuery.data, selectedConfigId]);

  const loadConfigIntoCalculator = (configId: string) => {
    setSelectedConfigId(configId);
    const found = allConfigs.find((c) => c.id === configId);
    if (found) {
      setFamilyCode(found.conveyor_type_code);
      setSpecs({
        ...createEmptyTechnicalSpecs(),
        ...(found.specifications as Partial<TechnicalSpecs>),
      });
    }
  };

  const previewMutation = useMutation({
    mutationFn: () => apiClient.previewCalculation(familyCode, specs),
    onSuccess: (res) => {
      setErrorMsg(null);
      setResult(res);
      setNotice('Deterministic engineering calculation completed.');
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Calculation failed.'),
  });

  const saveConfigCalcMutation = useMutation({
    mutationFn: () => apiClient.calculateConfiguration(selectedConfigId),
    onSuccess: (res) => {
      setErrorMsg(null);
      setResult(res.measurements);
      setNotice(`Saved calculation snapshot ${res.calculation_id.slice(0, 8)} to central database.`);
      queryClient.invalidateQueries({ queryKey: ['config-calcs', selectedConfigId] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to save calculation.'),
  });

  const approveMutation = useMutation({
    mutationFn: () => apiClient.approveConfigEngineering(selectedConfigId),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('Engineering design approved for BOM & Manufacturing Release.');
      queryClient.invalidateQueries({ queryKey: ['config-calcs', selectedConfigId] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Approval failed.'),
  });

  const deleteCalcMutation = useMutation({
    mutationFn: (calcId: string) => apiClient.deleteCalculation(calcId),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['config-calcs', selectedConfigId] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete calculation failed.'),
  });

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-2 p-3.5">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-accent-600" />
          <h1 className="text-sm font-semibold text-steel-900">
            Deterministic Engineering Calculation Engine
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedConfigId}
            onChange={(e) => loadConfigIntoCalculator(e.target.value)}
            className="h-8 min-w-[240px] rounded border border-steel-300 bg-white px-2 text-xs"
          >
            <option value="">Standalone Sandbox Calculation</option>
            {allConfigs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} [{c.status}]
              </option>
            ))}
          </select>
          <select
            value={familyCode}
            onChange={(e) => setFamilyCode(e.target.value)}
            className="h-8 rounded border border-steel-300 bg-white px-2 text-xs"
          >
            {(standardsQuery.data?.conveyor_families ?? []).map((f) => (
              <option key={f.code} value={f.code}>
                {f.name}
              </option>
            ))}
          </select>
          <Button size="sm" onClick={() => previewMutation.mutate()} disabled={previewMutation.isPending}>
            <Play className="h-3.5 w-3.5" />
            Run Calculation
          </Button>
          {selectedConfigId && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => saveConfigCalcMutation.mutate()}
                disabled={saveConfigCalcMutation.isPending}
              >
                Save to Project
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => approveMutation.mutate()}
                disabled={approveMutation.isPending}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Approve Engineering
              </Button>
            </>
          )}
        </div>
      </Card>

      {notice && <p className="rounded border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">{notice}</p>}
      {errorMsg && <p className="rounded border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">{errorMsg}</p>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card className="p-4 xl:col-span-6">
          <TechnicalSpecsForm value={specs} onChange={setSpecs} />
        </Card>

        <div className="space-y-4 xl:col-span-6">
          {result && (
            <Card className="space-y-3 p-4 text-xs">
              <div className="flex items-center justify-between border-b border-steel-200 pb-2">
                <h2 className="font-semibold text-steel-900">Calculated Outputs & Standards</h2>
                <Badge tone={result.validation_status === 'valid' ? 'green' : 'amber'}>
                  {result.validation_status}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 tabular-nums md:grid-cols-3">
                {Object.entries(result.engineering).map(([k, v]) => (
                  <div key={k} className="rounded bg-steel-50 p-2">
                    <div className="text-[10px] uppercase text-steel-500">{k.replace(/_/g, ' ')}</div>
                    <div className="font-mono font-semibold text-steel-900">{v}</div>
                  </div>
                ))}
              </div>
              <div>
                <h3 className="mb-1 font-semibold text-steel-800">Documented Formulas</h3>
                <div className="space-y-1 rounded bg-navy-950 p-2.5 font-mono text-[11px] text-steel-100">
                  {Object.entries(result.formulas).map(([k, f]) => (
                    <div key={k}>
                      <span className="text-blue-300">{k}:</span> {f}
                    </div>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <div>
                  <h3 className="mb-1 font-semibold text-steel-800">Assumptions</h3>
                  <ul className="list-disc space-y-0.5 pl-4 text-steel-600">
                    {result.assumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="mb-1 font-semibold text-steel-800">Engineering References</h3>
                  <ul className="list-disc space-y-0.5 pl-4 text-steel-600">
                    {result.references.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </Card>
          )}

          {selectedConfigId && (
            <Card className="p-4 text-xs">
              <h2 className="mb-2 border-b border-steel-200 pb-1.5 font-semibold text-steel-900">
                Saved Calculation History
              </h2>
              <div className="space-y-1.5">
                {(historyQuery.data ?? []).map((h) => (
                  <div key={String(h.id)} className="flex items-center justify-between rounded bg-steel-50 px-2.5 py-1.5">
                    <span>
                      {String(h.conveyor_type_code)} •{' '}
                      {String(((h.results as Record<string, unknown>)?.engineering as Record<string, unknown>)?.selected_motor_kw ?? '')} kW
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={h.is_approved ? 'green' : 'neutral'}>
                        {h.is_approved ? `Approved by ${String(h.approved_by_username)}` : 'Pending Approval'}
                      </Badge>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={deleteCalcMutation.isPending}
                        title="Delete calculation record"
                        onClick={() => {
                          if (window.confirm('Delete this calculation record?')) {
                            deleteCalcMutation.mutate(String(h.id));
                          }
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                ))}
                {(historyQuery.data?.length ?? 0) === 0 && (
                  <p className="text-steel-500">No calculations saved for this configuration yet.</p>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
