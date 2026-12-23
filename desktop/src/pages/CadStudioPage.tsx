import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  Box,
  Calculator,
  CheckCircle2,
  Download,
  FileCode2,
  Maximize2,
  Minimize2,
  Send,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { CadCopilotResponse, CadFileSummary, WorkerPingResult } from '@conveyoriq/shared';

import { apiClient, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/stores/useAppStore';
import { Viewport3D } from '@/components/cad/Viewport3D';
import { Drawing2DViewer, type DrawingViewMode } from '@/components/cad/Drawing2DViewer';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

type StudioView = '3d' | DrawingViewMode;

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  copilot?: CadCopilotResponse;
}

export function CadStudioPage() {
  const queryClient = useQueryClient();
  const { accessToken, activeConfigId, setActiveConfigId } = useAppStore();

  const [selectedConfigId, setSelectedConfigId] = useState<string>(activeConfigId);
  const [activeView, setActiveView] = useState<StudioView>('3d');
  const [isViewerFullscreen, setIsViewerFullscreen] = useState(false);
  const [ollamaUrl, setOllamaUrl] = useState('');
  const [ollamaModel, setOllamaModel] = useState('qwen3.5:2b');

  // Local editable parametric measurement inputs
  const [lengthMm, setLengthMm] = useState('5000');
  const [widthMm, setWidthMm] = useState('600');
  const [heightMm, setHeightMm] = useState('900');
  const [inclineDeg, setInclineDeg] = useState('0');
  const [speedMMin, setSpeedMMin] = useState('18');
  const [loadKgM, setLoadKgM] = useState('50');
  const [sideGuides, setSideGuides] = useState(false);

  // Copilot chat state
  const [chatInput, setChatInput] = useState('');
  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const loadConfig = () => {
      window.conveyorAPI?.getConfig().then((cfg) => {
        if (cfg.ollamaUrl !== undefined) setOllamaUrl(cfg.ollamaUrl);
        if (cfg.ollamaModel) setOllamaModel(cfg.ollamaModel);
      });
    };
    loadConfig();
    window.addEventListener('conveyoriq:refresh', loadConfig);
    return () => window.removeEventListener('conveyoriq:refresh', loadConfig);
  }, []);

  useEffect(() => {
    if (!isViewerFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsViewerFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isViewerFullscreen]);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiClient.listProjects(),
  });

  const allConfigs = (projectsQuery.data ?? []).flatMap((p) =>
    p.configurations.map((c) => ({
      id: c.id,
      label: `${p.project_code} • ${c.tag_number || c.name} (${c.conveyor_type_code})`,
    })),
  );

  useEffect(() => {
    if (selectedConfigId && projectsQuery.data && !allConfigs.some((c) => c.id === selectedConfigId)) {
      const nextId = allConfigs[0]?.id ?? '';
      setSelectedConfigId(nextId);
      setActiveConfigId(nextId);
      return;
    }
    if (activeConfigId && activeConfigId !== selectedConfigId && allConfigs.some((c) => c.id === activeConfigId)) {
      setSelectedConfigId(activeConfigId);
    } else if (!selectedConfigId && allConfigs.length > 0) {
      setSelectedConfigId(allConfigs[0].id);
      setActiveConfigId(allConfigs[0].id);
    }
  }, [activeConfigId, allConfigs, projectsQuery.data, selectedConfigId, setActiveConfigId]);

  const statusQuery = useQuery({
    queryKey: ['cad-status', ollamaUrl, ollamaModel],
    queryFn: () => apiClient.cadStatus(ollamaUrl || undefined, ollamaModel || undefined),
    refetchInterval: 30_000,
  });

  const localWorkerQuery = useQuery<WorkerPingResult>({
    queryKey: ['local-worker-ping'],
    queryFn: async (): Promise<WorkerPingResult> =>
      window.conveyorAPI
        ? window.conveyorAPI.pingLocalWorker()
        : { ok: false, freecad: { available: false, executable: null } },
    refetchInterval: 60_000,
  });

  const previewQuery = useQuery({
    queryKey: ['cad-preview', selectedConfigId],
    queryFn: () => apiClient.getCadPreview(selectedConfigId),
    enabled: Boolean(selectedConfigId),
  });

  useEffect(() => {
    const inp = previewQuery.data?.measurements.inputs;
    if (inp) {
      setLengthMm(String(inp.length_mm));
      setWidthMm(String(inp.width_mm));
      setHeightMm(String(inp.infeed_height_mm));
      setInclineDeg(String(inp.incline_deg));
      setSpeedMMin(String(inp.speed_m_per_min));
      setLoadKgM(String(inp.load_per_meter_kg));
      setSideGuides(Boolean(inp.side_guides));
    }
  }, [previewQuery.data]);

  const applyParamsMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      apiClient.applyCadParameters(selectedConfigId, {
        ...patch,
        version: previewQuery.data!.configuration.version,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('Parameters updated and measurements recalculated.');
      queryClient.invalidateQueries({ queryKey: ['cad-preview', selectedConfigId] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to apply parameters.'),
  });

  const calcMutation = useMutation({
    mutationFn: () => apiClient.calculateConfiguration(selectedConfigId),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(`Deterministic engineering calculation saved (${res.calculation_id.slice(0, 8)}).`);
      queryClient.invalidateQueries({ queryKey: ['cad-preview', selectedConfigId] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Calculation failed.'),
  });

  const generateMutation = useMutation({
    mutationFn: async (formats: Array<'stl' | 'dxf' | 'pdf' | 'step'>) => {
      const serverFormats = formats.filter((f) => f !== 'step');
      const wantsStep = formats.includes('step');
      const combined = {
        revision_number: 1,
        generated: [] as Array<import('@conveyoriq/shared').CadFileSummary>,
        errors: [] as Array<{ format: string; error: string }>,
      };

      if (serverFormats.length > 0) {
        const res = await apiClient.generateCadFiles(selectedConfigId, serverFormats);
        combined.revision_number = res.revision_number;
        combined.generated.push(...res.generated);
        combined.errors.push(...res.errors);
      }

      if (wantsStep) {
        if (statusQuery.data?.freecad?.available) {
          const res = await apiClient.generateCadFiles(selectedConfigId, ['step']);
          combined.revision_number = res.revision_number;
          combined.generated.push(...res.generated);
          combined.errors.push(...res.errors);
        } else if (localWorkerQuery.data?.freecad?.available && window.conveyorAPI && previewQuery.data) {
          const localRes = await window.conveyorAPI.exportStepLocal(
            previewQuery.data.scene as unknown as Record<string, unknown>,
            `${previewQuery.data.configuration.project_code}.step`,
          );
          if (!localRes.ok || !localRes.base64_data) {
            combined.errors.push({ format: 'step', error: localRes.error || 'Local FreeCAD STEP failed.' });
          } else {
            const binary = atob(localRes.base64_data);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            const stepFile = new File([bytes], localRes.file_name || 'assembly.step', {
              type: 'application/step',
            });
            const uploaded = await apiClient.uploadCadStep(selectedConfigId, stepFile);
            combined.revision_number = uploaded.revision_number;
            combined.generated.push(...uploaded.generated);
            combined.errors.push(...uploaded.errors);
          }
        } else {
          combined.errors.push({ format: 'step', error: 'FreeCADCmd.exe not detected.' });
        }
      }
      return combined;
    },
    onSuccess: (res) => {
      setErrorMsg(res.errors.length > 0 ? res.errors.map((e) => `${e.format.toUpperCase()}: ${e.error}`).join(' | ') : null);
      if (res.generated.length > 0) {
        setNotice(
          `Generated ${res.generated.map((f) => f.file_format.toUpperCase()).join(', ')} (Rev R${res.revision_number}).`,
        );
      }
      queryClient.invalidateQueries({ queryKey: ['cad-preview', selectedConfigId] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'CAD export failed.'),
  });

  const copilotMutation = useMutation({
    mutationFn: (prompt: string) =>
      apiClient.cadCopilotChat({
        configuration_id: selectedConfigId,
        prompt,
        history: chatHistory.map((m) => ({ role: m.role, content: m.content })),
        ollama_url: ollamaUrl || undefined,
        model: ollamaModel || undefined,
      }),
    onSuccess: (res, prompt) => {
      setErrorMsg(null);
      setChatHistory((prev) => [
        ...prev,
        { role: 'user', content: prompt },
        { role: 'assistant', content: res.reply, copilot: res },
      ]);
      if (res.active_view) {
        setActiveView(res.active_view);
      }
      if (res.requested_export && selectedConfigId) {
        generateMutation.mutate([res.requested_export]);
      }
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Ollama Copilot request failed.');
    },
  });

  const handleApplyManualParams = () => {
    if (!previewQuery.data) return;
    applyParamsMutation.mutate({
      length_mm: Number(lengthMm) || 5000,
      width_mm: Number(widthMm) || 600,
      height_mm: Number(heightMm) || 900,
      incline_deg: Number(inclineDeg) || 0,
      speed_m_per_min: Number(speedMMin) || 18,
      load_per_meter_kg: Number(loadKgM) || 50,
      side_guides: sideGuides,
    });
  };

  const handleDownloadFile = async (file: CadFileSummary) => {
    const url = apiClient.downloadCadFileUrl(file.id);
    const resp = await fetch(url, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
    if (!resp.ok) {
      setErrorMsg(`Download failed (HTTP ${resp.status})`);
      return;
    }
    const blob = await resp.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = file.filename;
    link.click();
    URL.revokeObjectURL(objectUrl);
  };

  const deleteCadFileMutation = useMutation({
    mutationFn: (fileId: string) => apiClient.deleteCadFile(fileId),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['cad-preview', selectedConfigId] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete CAD file failed.'),
  });

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !selectedConfigId || copilotMutation.isPending) return;
    setChatInput('');
    copilotMutation.mutate(text);
  };

  const preview = previewQuery.data;
  const ollamaInfo = statusQuery.data?.ollama;
  const freecadAvailable = Boolean(
    statusQuery.data?.freecad?.available || localWorkerQuery.data?.freecad?.available,
  );
  const freecadSource = statusQuery.data?.freecad?.available
    ? 'Server'
    : localWorkerQuery.data?.freecad?.available
      ? 'Local PC'
      : 'Not Installed';

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Studio Toolbar */}
      <Card className="flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-steel-900">
            <Box className="h-4 w-4 text-accent-600" />
            CAD Design Studio
          </div>
          <select
            value={selectedConfigId}
            onChange={(e) => {
              setSelectedConfigId(e.target.value);
              setActiveConfigId(e.target.value);
            }}
            className="h-8 min-w-[260px] rounded border border-steel-300 bg-white px-2 text-xs text-steel-900"
          >
            {allConfigs.length === 0 && <option value="">No project configurations found</option>}
            {allConfigs.map((cfg) => (
              <option key={cfg.id} value={cfg.id}>
                {cfg.label}
              </option>
            ))}
          </select>

          <Badge tone={ollamaInfo?.available && ollamaInfo?.model_installed ? 'green' : 'amber'}>
            Ollama: {ollamaInfo?.configured_model ?? ollamaModel}{' '}
            {ollamaInfo?.available ? (ollamaInfo.model_installed ? 'Ready' : 'Not Pulled') : 'Offline'}
          </Badge>
          <Badge tone={freecadAvailable ? 'green' : 'neutral'}>
            FreeCAD: {freecadAvailable ? `Ready (${freecadSource} STEP)` : 'Not Installed'}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={!selectedConfigId || calcMutation.isPending}
            onClick={() => calcMutation.mutate()}
          >
            <Calculator className="h-3.5 w-3.5" />
            Save Calculation
          </Button>
          <Button
            size="sm"
            disabled={!selectedConfigId || generateMutation.isPending}
            onClick={() => generateMutation.mutate(['stl', 'dxf', 'pdf'])}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            {generateMutation.isPending ? 'Generating...' : 'Generate STL / DXF / PDF'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!selectedConfigId || !freecadAvailable || generateMutation.isPending}
            onClick={() => generateMutation.mutate(['step'])}
            title={freecadAvailable ? 'Export STEP via FreeCAD' : 'Requires FreeCADCmd.exe'}
          >
            Export STEP
          </Button>
        </div>
      </Card>

      {notice && (
        <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {!preview ? (
        <Card className="p-6 text-xs text-steel-600">
          {allConfigs.length === 0
            ? 'Create a Customer and Project with at least one Conveyor Configuration in Projects first, then open it here in CAD Design Studio.'
            : 'Loading CAD model & engineering measurements...'}
        </Card>
      ) : (
        <div className="grid flex-1 grid-cols-1 gap-3 overflow-hidden xl:grid-cols-12">
          {/* Left Panel: Measurements & CAD Files */}
          <Card className="flex flex-col overflow-y-auto p-3 xl:col-span-3">
            <div className="mb-2 flex items-center gap-1.5 border-b border-steel-200 pb-1.5 text-xs font-semibold text-steel-900">
              <SlidersHorizontal className="h-3.5 w-3.5 text-accent-600" />
              Parametric Dimensions & Load
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-0.5 block text-[11px] text-steel-600">Length (mm)</label>
                <Input type="number" value={lengthMm} onChange={(e) => setLengthMm(e.target.value)} />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] text-steel-600">Width (mm)</label>
                <Input type="number" value={widthMm} onChange={(e) => setWidthMm(e.target.value)} />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] text-steel-600">Height (mm)</label>
                <Input type="number" value={heightMm} onChange={(e) => setHeightMm(e.target.value)} />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] text-steel-600">Incline (deg)</label>
                <Input type="number" value={inclineDeg} onChange={(e) => setInclineDeg(e.target.value)} />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] text-steel-600">Speed (m/min)</label>
                <Input type="number" value={speedMMin} onChange={(e) => setSpeedMMin(e.target.value)} />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] text-steel-600">Load (kg/m)</label>
                <Input type="number" value={loadKgM} onChange={(e) => setLoadKgM(e.target.value)} />
              </div>
            </div>

            <label className="mt-2 flex items-center gap-1.5 text-xs text-steel-700">
              <input
                type="checkbox"
                checked={sideGuides}
                onChange={(e) => setSideGuides(e.target.checked)}
              />
              Include Side Guides (+60 mm overall width)
            </label>

            <Button
              size="sm"
              className="mt-2 w-full"
              disabled={applyParamsMutation.isPending}
              onClick={handleApplyManualParams}
            >
              {applyParamsMutation.isPending ? 'Updating...' : 'Apply & Recalculate'}
            </Button>

            <div className="mt-4 border-t border-steel-200 pt-2.5">
              <h3 className="mb-1.5 text-xs font-semibold text-steel-900">
                Deterministic CAD & Engineering Outputs
              </h3>
              <dl className="space-y-1 text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <dt className="text-steel-600">Overall L x W:</dt>
                  <dd className="font-mono font-medium">
                    {preview.measurements.geometry.overall_length_mm} x{' '}
                    {preview.measurements.geometry.overall_width_mm} mm
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel-600">Discharge Height:</dt>
                  <dd className="font-mono font-medium">
                    {preview.measurements.geometry.discharge_height_mm} mm
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel-600">Support Stands:</dt>
                  <dd className="font-mono font-medium">
                    {preview.measurements.geometry.support_count} @{' '}
                    {preview.measurements.geometry.support_spacing_mm} mm
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel-600">Rollers / Elements:</dt>
                  <dd className="font-mono font-medium">
                    {preview.measurements.geometry.roller_count} (Ø
                    {preview.measurements.geometry.roller_diameter_mm} mm)
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel-600">Belt Loop Length:</dt>
                  <dd className="font-mono font-medium">
                    {preview.measurements.geometry.belt_loop_length_mm} mm
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel-600">Effective Tension:</dt>
                  <dd className="font-mono font-medium">
                    {preview.measurements.engineering.effective_tension_n} N
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel-600">Selected Motor:</dt>
                  <dd className="font-mono font-semibold text-accent-700">
                    {preview.measurements.engineering.selected_motor_kw} kW (
                    {preview.measurements.engineering.drive_torque_nm} Nm)
                  </dd>
                </div>
              </dl>

              {preview.measurements.warnings.length > 0 && (
                <div className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
                  {preview.measurements.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-4 border-t border-steel-200 pt-2.5">
              <h3 className="mb-1.5 text-xs font-semibold text-steel-900">
                Verified CAD Files ({preview.files.length})
              </h3>
              <div className="space-y-1.5 text-[11px]">
                {preview.files.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between rounded border border-steel-200 bg-steel-50 px-2 py-1.5"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-mono font-medium text-steel-900">
                        {f.file_format.toUpperCase()} • R{f.revision_number}
                      </div>
                      <div className="truncate text-[10px] text-steel-500">
                        {(f.size_bytes / 1024).toFixed(1)} KB • {f.sha256_hash.slice(0, 8)}
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => handleDownloadFile(f)}>
                        <Download className="h-3 w-3" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (window.confirm(`Delete CAD file ${f.filename}?`)) {
                            deleteCadFileMutation.mutate(f.id);
                          }
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                ))}
                {preview.files.length === 0 && (
                  <p className="text-steel-500">Click &ldquo;Generate STL / DXF / PDF&rdquo; above.</p>
                )}
              </div>
            </div>
          </Card>

          {/* Center Panel: 3D & 2D Dimensioned Drawing Views */}
          <Card
            className={
              isViewerFullscreen
                ? 'fixed inset-0 z-50 flex flex-col overflow-hidden rounded-none border-0 bg-white p-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]'
                : 'flex flex-col overflow-hidden p-3 xl:col-span-5'
            }
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-steel-200 pb-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['3d', '3D Assembly'],
                    ['top', 'Top View'],
                    ['front', 'Front View'],
                    ['side', 'Side View'],
                    ['ga', 'General Arrangement'],
                  ] as Array<[StudioView, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveView(key)}
                    className={`rounded px-2.5 py-1 text-xs font-medium ${
                      activeView === key
                        ? 'bg-accent-600 text-white'
                        : 'bg-steel-100 text-steel-700 hover:bg-steel-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {isViewerFullscreen && (
                  <span className="hidden text-[11px] font-medium text-steel-600 sm:inline">
                    {preview.measurements.geometry.overall_length_mm} ×{' '}
                    {preview.measurements.geometry.overall_width_mm} mm •{' '}
                    {preview.measurements.engineering.selected_motor_kw} kW
                  </span>
                )}
                <span className="font-mono text-[11px] text-steel-500">
                  {preview.configuration.project_code} / v{preview.configuration.version}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setIsViewerFullscreen((v) => !v)}
                  title={isViewerFullscreen ? 'Exit fullscreen view (Esc)' : 'Maximize CAD drawing fullscreen'}
                  aria-label={isViewerFullscreen ? 'Exit fullscreen view' : 'Maximize CAD drawing fullscreen'}
                >
                  {isViewerFullscreen ? (
                    <>
                      <Minimize2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Exit Fullscreen</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Fullscreen</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            <div className="min-h-[380px] flex-1 overflow-hidden">
              {activeView === '3d' ? (
                <Viewport3D
                  parts={preview.scene.parts_3d}
                  lengthMm={preview.measurements.inputs.length_mm}
                  heightMm={preview.measurements.inputs.infeed_height_mm}
                />
              ) : (
                <Drawing2DViewer preview={preview} mode={activeView} />
              )}
            </div>
          </Card>

          {/* Right Panel: Ollama Qwen 3.5 (2B) CAD Copilot */}
          <Card className="flex flex-col overflow-hidden p-3 xl:col-span-4">
            <div className="mb-2 flex items-center justify-between border-b border-steel-200 pb-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-steel-900">
                <Bot className="h-4 w-4 text-accent-600" />
                Qwen 3.5 CAD Copilot ({ollamaModel})
              </div>
              <Badge tone="blue">Grounded Drawing + Measurement Access</Badge>
            </div>

            <div className="mb-2 flex flex-wrap gap-1">
              {[
                'Summarize all measurements and motor power',
                'Switch to front view and list support spacing',
                'Resize to 7000 mm length, 800 mm width, 120 kg/m load',
                'Export PDF general arrangement drawing',
              ].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  onClick={() => setChatInput(quick)}
                  className="rounded border border-steel-200 bg-steel-50 px-2 py-0.5 text-[10px] text-steel-700 hover:bg-steel-100"
                >
                  {quick}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto rounded border border-steel-200 bg-steel-50 p-2.5 text-xs">
              {chatHistory.length === 0 && (
                <div className="text-steel-600">
                  Ask <strong>{ollamaModel}</strong> anything about the active 3D model, Top/Front/Side/GA
                  drawings, tolerances, motor sizing, support spacing, or give natural-language
                  dimension changes.
                </div>
              )}

              {chatHistory.map((turn, idx) => (
                <div
                  key={idx}
                  className={`rounded p-2 ${
                    turn.role === 'user'
                      ? 'ml-6 bg-navy-900 text-white'
                      : 'mr-2 border border-steel-200 bg-white text-steel-900'
                  }`}
                >
                  <div className="whitespace-pre-wrap leading-relaxed">{turn.content}</div>

                  {turn.copilot &&
                    Object.keys(turn.copilot.parameter_updates || {}).length > 0 && (
                      <div className="mt-2 rounded border border-blue-200 bg-blue-50 p-2 text-[11px]">
                        <div className="font-semibold text-accent-700">
                          Proposed CAD Parameter Changes (Deterministic Preview):
                        </div>
                        <pre className="mt-1 font-mono text-[10px] text-steel-800">
                          {JSON.stringify(turn.copilot.parameter_updates, null, 2)}
                        </pre>
                        {turn.copilot.preview_measurements && (
                          <div className="mt-1 text-steel-700">
                            Preview Motor:{' '}
                            <strong>
                              {turn.copilot.preview_measurements.engineering.selected_motor_kw} kW
                            </strong>{' '}
                            • Supports:{' '}
                            <strong>
                              {turn.copilot.preview_measurements.geometry.support_count}
                            </strong>
                          </div>
                        )}
                        <Button
                          size="sm"
                          className="mt-2 w-full"
                          disabled={applyParamsMutation.isPending}
                          onClick={() =>
                            applyParamsMutation.mutate(turn.copilot!.parameter_updates)
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Apply Suggested Parameters to CAD
                        </Button>
                      </div>
                    )}
                </div>
              ))}

              {copilotMutation.isPending && (
                <div className="text-[11px] italic text-steel-500">
                  Querying {ollamaModel} via Ollama...
                </div>
              )}
            </div>

            <form onSubmit={handleSendChat} className="mt-2 flex gap-1.5">
              <Input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask about drawing, measurements, or request changes..."
              />
              <Button
                type="submit"
                disabled={!chatInput.trim() || copilotMutation.isPending}
              >
                <Send className="h-3.5 w-3.5" />
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
