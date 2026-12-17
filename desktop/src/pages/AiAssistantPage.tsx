import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  FolderPlus,
  HelpCircle,
  Send,
} from 'lucide-react';
import type { AiInterpretResponse } from '@conveyoriq/shared';

import { apiClient, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/stores/useAppStore';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

const SAMPLE_PROMPTS = [
  'Design a 5-metre belt conveyor, 600 mm width, 900 mm working height, carrying 100 kg per metre.',
  'Need a 4-metre powered roller conveyor, 700 mm wide, 850 mm height, carrying 40 kg cartons at 15 m/min.',
  'Design a 3.5-metre screw conveyor with 250 mm diameter for dry grain powder at 15 deg incline.',
];

export function AiAssistantPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { setActiveProjectId, setActiveConfigId } = useAppStore();

  const [ollamaUrl, setOllamaUrl] = useState('');
  const [ollamaModel, setOllamaModel] = useState('qwen3.5:2b');
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS[0]);
  const [history, setHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [result, setResult] = useState<AiInterpretResponse | null>(null);

  const [customerId, setCustomerId] = useState('');
  const [projectName, setProjectName] = useState('');
  const [configName, setConfigName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const statusQuery = useQuery({
    queryKey: ['ai-status', ollamaUrl, ollamaModel],
    queryFn: () => apiClient.aiStatus(ollamaUrl || undefined, ollamaModel || undefined),
    refetchInterval: 30_000,
  });

  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiClient.listCustomers(),
  });

  const interpretMutation = useMutation({
    mutationFn: (text: string) =>
      apiClient.interpretRequirements({
        prompt: text,
        history,
        ollama_url: ollamaUrl || undefined,
        model: ollamaModel || undefined,
      }),
    onSuccess: (res, text) => {
      setErrorMsg(null);
      setResult(res);
      setProjectName(res.project_title_suggestion);
      setConfigName(`${res.conveyor_type_code.toUpperCase()} Main Line`);
      setHistory((prev) => [
        ...prev,
        { role: 'user', content: text },
        { role: 'assistant', content: res.explanation },
      ]);
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'AI interpretation failed.');
    },
  });

  const createProjectMutation = useMutation({
    mutationFn: () =>
      apiClient.createProjectFromAiDesign({
        customer_id: customerId,
        project_name: projectName,
        conveyor_type_code: result!.conveyor_type_code,
        configuration_name: configName || 'Line 1',
        tag_number: 'CONV-01',
        specifications: result!.extracted_specs,
      }),
    onSuccess: (created) => {
      setErrorMsg(null);
      setActiveProjectId(created.id);
      if (created.configurations[0]?.id) {
        setActiveConfigId(created.configurations[0].id);
      }
      setNotice(`Created project ${created.project_code}. Opening CAD Design Studio...`);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate('/cad-studio');
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create project from design.');
    },
  });

  const handleAnalyze = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || interpretMutation.isPending) return;
    interpretMutation.mutate(trimmed);
  };

  const ollamaStatus = statusQuery.data;

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-2 p-3.5">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-accent-600" />
          <div>
            <h1 className="text-sm font-semibold text-steel-900">
              AI Design Assistant ({ollamaModel})
            </h1>
            <p className="text-[11px] text-steel-500">
              Natural-language requirement parser → structured JSON → deterministic engineering engine
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={ollamaStatus?.available && ollamaStatus?.model_installed ? 'green' : 'amber'}>
            Ollama: {ollamaStatus?.configured_model ?? ollamaModel}{' '}
            {ollamaStatus?.available
              ? ollamaStatus.model_installed
                ? 'Ready'
                : 'Model Missing'
              : 'Offline'}
          </Badge>
          <Badge tone="blue">Engineer Approval Required</Badge>
        </div>
      </Card>

      {errorMsg && (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {errorMsg}
        </div>
      )}
      {notice && (
        <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Requirement Input, Clarifications & Explanation */}
        <Card className="space-y-4 p-4 xl:col-span-5">
          <div>
            <div className="mb-1.5 text-xs font-semibold text-steel-800">
              Sample Customer Requirements
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_PROMPTS.map((sample, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPrompt(sample)}
                  className="rounded border border-steel-200 bg-steel-50 px-2 py-1 text-left text-[11px] text-steel-700 hover:bg-steel-100"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleAnalyze} className="space-y-2.5">
            <label className="block text-xs font-semibold text-steel-800">
              Customer / Engineer Requirement Description
            </label>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe conveyor type, length, width, working height, material, load, speed, incline, environment..."
              className="w-full rounded border border-steel-300 bg-white p-2.5 text-xs text-steel-900 focus:border-accent-600 focus:outline-none"
            />
            <Button type="submit" className="w-full" disabled={interpretMutation.isPending}>
              <Send className="h-3.5 w-3.5" />
              {interpretMutation.isPending
                ? `Interpreting with ${ollamaModel}...`
                : 'Interpret & Run Deterministic Engine'}
            </Button>
          </form>

          {result && (
            <div className="space-y-3 border-t border-steel-200 pt-3 text-xs">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-semibold text-steel-900">AI Engineering Explanation</span>
                  <Badge tone="blue">{result.conveyor_type_code}</Badge>
                </div>
                <p className="rounded border border-steel-200 bg-steel-50 p-2.5 text-steel-700">
                  {result.explanation}
                </p>
              </div>

              {result.missing_parameters.length > 0 && (
                <div className="rounded border border-amber-200 bg-amber-50 p-2.5">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-900">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Missing Parameters Identified ({result.missing_parameters.length})
                  </div>
                  <ul className="list-disc space-y-0.5 pl-4 text-amber-900">
                    {result.missing_parameters.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.clarification_questions.length > 0 && (
                <div className="rounded border border-blue-200 bg-blue-50 p-2.5">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-accent-700">
                    <HelpCircle className="h-3.5 w-3.5" />
                    Clarification Questions
                  </div>
                  <ul className="list-disc space-y-0.5 pl-4 text-steel-800">
                    {result.clarification_questions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Right: Structured JSON, Deterministic Engineering Outputs & Project Handoff */}
        <div className="space-y-4 xl:col-span-7">
          {!result ? (
            <Card className="p-6 text-xs text-steel-500">
              Enter a natural-language conveyor requirement on the left and click{' '}
              <strong>Interpret & Run Deterministic Engine</strong>. Qwen 3.5 (2B) will extract
              structured JSON without inventing technical values, then hand off directly to
              ConveyorIQ&apos;s deterministic calculation engine.
            </Card>
          ) : (
            <>
              <Card className="p-4">
                <div className="mb-2 flex items-center justify-between border-b border-steel-200 pb-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-semibold text-steel-900">
                    <Cpu className="h-4 w-4 text-accent-600" />
                    Deterministic Engineering Output (Python Engine)
                  </h2>
                  <Badge tone={result.engineering_preview.validation_status === 'valid' ? 'green' : 'amber'}>
                    {result.engineering_preview.validation_status}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums md:grid-cols-4">
                  <div className="rounded bg-steel-50 p-2">
                    <div className="text-[11px] text-steel-500">Length x Width</div>
                    <div className="font-mono font-semibold">
                      {result.engineering_preview.inputs.length_mm} x{' '}
                      {result.engineering_preview.inputs.width_mm} mm
                    </div>
                  </div>
                  <div className="rounded bg-steel-50 p-2">
                    <div className="text-[11px] text-steel-500">Selected Motor</div>
                    <div className="font-mono font-semibold text-accent-700">
                      {result.engineering_preview.engineering.selected_motor_kw} kW
                    </div>
                  </div>
                  <div className="rounded bg-steel-50 p-2">
                    <div className="text-[11px] text-steel-500">Drive Torque</div>
                    <div className="font-mono font-semibold">
                      {result.engineering_preview.engineering.drive_torque_nm} Nm
                    </div>
                  </div>
                  <div className="rounded bg-steel-50 p-2">
                    <div className="text-[11px] text-steel-500">Support Stands</div>
                    <div className="font-mono font-semibold">
                      {result.engineering_preview.geometry.support_count} @{' '}
                      {result.engineering_preview.geometry.support_spacing_mm} mm
                    </div>
                  </div>
                </div>

                <h3 className="mb-1.5 mt-3 text-xs font-semibold text-steel-900">
                  Suggested Approved Component Configurations
                </h3>
                <div className="space-y-1.5 text-xs">
                  {result.recommended_components.map((comp, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col justify-between rounded border border-steel-200 bg-steel-50 px-2.5 py-1.5 md:flex-row md:items-center"
                    >
                      <div>
                        <span className="font-semibold text-steel-900">{comp.subsystem}:</span>{' '}
                        <span className="text-steel-800">{comp.recommended_spec}</span>
                      </div>
                      <span className="text-[11px] text-steel-500">{comp.sizing_basis}</span>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="p-4">
                <h2 className="mb-2 text-xs font-semibold text-steel-900">
                  Structured Requirements JSON (Extracted)
                </h2>
                <pre className="max-h-48 overflow-auto rounded border border-steel-200 bg-navy-950 p-3 font-mono text-[11px] text-steel-100">
                  {JSON.stringify(
                    {
                      conveyor_type_code: result.conveyor_type_code,
                      specifications: result.extracted_specs,
                    },
                    null,
                    2,
                  )}
                </pre>
              </Card>

              <Card className="p-4">
                <div className="mb-2 flex items-center justify-between border-b border-steel-200 pb-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-semibold text-steel-900">
                    <FolderPlus className="h-4 w-4 text-accent-600" />
                    Pass to Project & Open in CAD Design Studio
                  </h2>
                  <span className="flex items-center gap-1 text-[11px] text-steel-500">
                    <CheckCircle2 className="h-3 w-3 text-amber-600" />
                    Not auto-approved (requires Design Engineer review)
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-steel-700">
                      Customer *
                    </label>
                    <select
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
                    >
                      <option value="">Select customer...</option>
                      {(customersQuery.data ?? []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.company_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-steel-700">
                      Project Name *
                    </label>
                    <Input
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-steel-700">
                      Configuration Name
                    </label>
                    <Input
                      value={configName}
                      onChange={(e) => setConfigName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="mt-3 flex justify-end">
                  <Button
                    disabled={
                      !customerId || !projectName || createProjectMutation.isPending
                    }
                    onClick={() => createProjectMutation.mutate()}
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    {createProjectMutation.isPending
                      ? 'Creating Project...'
                      : 'Create Project & Open CAD Studio'}
                  </Button>
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
