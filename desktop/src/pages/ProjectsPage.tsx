import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, FolderKanban, GitBranch, Layers, Plus, Save, Trash2 } from 'lucide-react';
import type { DesignConfigurationSummary, ProjectSummary, TechnicalSpecs } from '@conveyoriq/shared';

import { apiClient, ApiError, downloadApiFile } from '@/services/apiClient';
import { saveOfflineDraft } from '@/services/platformStorage';
import {
  TechnicalSpecsForm,
  createEmptyTechnicalSpecs,
} from '@/components/specifications/TechnicalSpecsForm';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function ProjectsPage() {
  const queryClient = useQueryClient();
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [showNewProject, setShowNewProject] = useState(false);

  const [newCustomerId, setNewCustomerId] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [newSiteLocation, setNewSiteLocation] = useState('');

  const [editingConfig, setEditingConfig] = useState<DesignConfigurationSummary | null>(null);
  const [cfgName, setCfgName] = useState('');
  const [cfgTag, setCfgTag] = useState('');
  const [cfgType, setCfgType] = useState('belt');
  const [cfgQty, setCfgQty] = useState(1);
  const [cfgSpecs, setCfgSpecs] = useState<TechnicalSpecs>(createEmptyTechnicalSpecs());
  const [showConfigForm, setShowConfigForm] = useState(false);

  const [revisionSummary, setRevisionSummary] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiClient.listProjects(),
  });
  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiClient.listCustomers(),
  });
  const conveyorTypesQuery = useQuery({
    queryKey: ['conveyor-types'],
    queryFn: () => apiClient.listConveyorTypes(),
  });

  const selectedProject: ProjectSummary | null =
    (projectsQuery.data ?? []).find((p) => p.id === selectedProjectId) ??
    projectsQuery.data?.[0] ??
    null;

  const revisionsQuery = useQuery({
    queryKey: ['project-revisions', selectedProject?.id],
    queryFn: () => apiClient.listProjectRevisions(selectedProject!.id),
    enabled: Boolean(selectedProject),
  });
  const attachmentsQuery = useQuery({
    queryKey: ['attachments', 'project', selectedProject?.id],
    queryFn: () => apiClient.listAttachments('project', selectedProject!.id),
    enabled: Boolean(selectedProject),
  });

  const createProjectMutation = useMutation({
    mutationFn: () =>
      apiClient.createProject({
        customer_id: newCustomerId,
        name: newProjectName,
        site_location: newSiteLocation || undefined,
        status: 'active',
      }),
    onSuccess: (created) => {
      setErrorMsg(null);
      setShowNewProject(false);
      setNewProjectName('');
      setSelectedProjectId(created.id);
      setFeedback(`Created project ${created.project_code}.`);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create project.'),
  });

  const saveConfigMutation = useMutation({
    mutationFn: async () => {
      if (!selectedProject) throw new Error('No project selected');
      if (editingConfig) {
        return apiClient.updateConfiguration(selectedProject.id, editingConfig.id, {
          name: cfgName,
          tag_number: cfgTag || undefined,
          quantity: cfgQty,
          conveyor_type_code: cfgType,
          specifications: cfgSpecs,
          version: editingConfig.version,
        });
      }
      return apiClient.addConfiguration(selectedProject.id, {
        conveyor_type_code: cfgType,
        name: cfgName,
        tag_number: cfgTag || undefined,
        quantity: cfgQty,
        specifications: cfgSpecs,
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setShowConfigForm(false);
      setEditingConfig(null);
      setFeedback('Conveyor configuration saved to central server.');
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to save configuration.'),
  });

  const createRevisionMutation = useMutation({
    mutationFn: () => apiClient.createProjectRevision(selectedProject!.id, revisionSummary),
    onSuccess: (rev) => {
      setErrorMsg(null);
      setRevisionSummary('');
      setFeedback(`Saved Revision R${rev.revision_number}.`);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['project-revisions', selectedProject?.id] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create revision.'),
  });

  const uploadAttachmentMutation = useMutation({
    mutationFn: (file: File) =>
      apiClient.uploadAttachment('project', selectedProject!.id, 'reference_cad', file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attachments', 'project', selectedProject?.id] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Upload failed.'),
  });

  const deleteProjectMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteProject(id),
    onSuccess: () => {
      setErrorMsg(null);
      setSelectedProjectId(null);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['enquiries'] });
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      queryClient.invalidateQueries({ queryKey: ['prod-orders'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete project failed.'),
  });

  const deleteConfigMutation = useMutation({
    mutationFn: (configId: string) => apiClient.deleteConfiguration(selectedProject!.id, configId),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete configuration failed.'),
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attId: string) => apiClient.deleteAttachment(attId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attachments', 'project', selectedProject?.id] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete attachment failed.'),
  });

  const deleteRevisionMutation = useMutation({
    mutationFn: (revId: string) => apiClient.deleteProjectRevision(selectedProject!.id, revId),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['project-revisions', selectedProject?.id] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete revision failed.'),
  });

  const openNewConfigForm = () => {
    setEditingConfig(null);
    setCfgName('');
    setCfgTag(`CONV-0${(selectedProject?.configurations.length ?? 0) + 1}`);
    setCfgType('belt');
    setCfgQty(1);
    setCfgSpecs(createEmptyTechnicalSpecs());
    setShowConfigForm(true);
  };

  const openEditConfigForm = (cfg: DesignConfigurationSummary) => {
    setEditingConfig(cfg);
    setCfgName(cfg.name);
    setCfgTag(cfg.tag_number ?? '');
    setCfgType(cfg.conveyor_type_code);
    setCfgQty(cfg.quantity);
    setCfgSpecs({
      ...createEmptyTechnicalSpecs(),
      ...(cfg.specifications as Partial<TechnicalSpecs>),
    });
    setShowConfigForm(true);
  };

  const handleSaveOfflineDraft = async () => {
    if (!selectedProject) return;
    const draftId = `project_${selectedProject.project_code}`;
    const draftTitle = `${selectedProject.project_code} — ${selectedProject.name}`;
    const payload = selectedProject as unknown as Record<string, unknown>;
    try {
      await apiClient.saveDraft(draftId, {
        entity_type: 'project',
        title: draftTitle,
        payload,
      });
      await queryClient.invalidateQueries({ queryKey: ['workspace-drafts'] });
      setFeedback(`Saved draft for ${selectedProject.project_code} to PostgreSQL.`);
    } catch {
      await saveOfflineDraft({
        id: draftId,
        entityType: 'project',
        title: draftTitle,
        payload,
      });
      setFeedback(`Server offline — cached local draft for ${selectedProject.project_code}.`);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <Card className="p-4 xl:col-span-4">
        <div className="mb-3 flex items-center justify-between border-b border-steel-200 pb-2">
          <div className="flex items-center gap-2">
            <FolderKanban className="h-4 w-4 text-accent-600" />
            <h1 className="text-sm font-semibold text-steel-900">Engineering Projects</h1>
          </div>
          <Button size="sm" variant="outline" onClick={() => setShowNewProject((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />
            New
          </Button>
        </div>

        {showNewProject && (
          <div className="mb-3 space-y-2 rounded border border-steel-200 bg-steel-50 p-3 text-xs">
            <select
              value={newCustomerId}
              onChange={(e) => setNewCustomerId(e.target.value)}
              className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
            >
              <option value="">Select customer...</option>
              {(customersQuery.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.company_name}
                </option>
              ))}
            </select>
            <Input
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="Project name (e.g. Packaging Line Phase 2)"
            />
            <Input
              value={newSiteLocation}
              onChange={(e) => setNewSiteLocation(e.target.value)}
              placeholder="Site location (optional)"
            />
            <Button
              size="sm"
              className="w-full"
              disabled={!newCustomerId || !newProjectName || createProjectMutation.isPending}
              onClick={() => createProjectMutation.mutate()}
            >
              Create Project
            </Button>
          </div>
        )}

        <div className="space-y-1.5">
          {(projectsQuery.data ?? []).map((proj) => {
            const active = selectedProject?.id === proj.id;
            return (
              <button
                key={proj.id}
                type="button"
                onClick={() => {
                  setSelectedProjectId(proj.id);
                  setShowConfigForm(false);
                }}
                className={`w-full rounded border p-2.5 text-left text-xs transition-colors ${
                  active
                    ? 'border-accent-600 bg-blue-50/70'
                    : 'border-steel-200 bg-white hover:bg-steel-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-steel-800">{proj.project_code}</span>
                  <Badge tone="blue">Rev {proj.revision_number}</Badge>
                </div>
                <div className="mt-1 font-medium text-steel-900">{proj.name}</div>
                <div className="mt-0.5 flex items-center justify-between text-[11px] text-steel-500">
                  <span>{proj.customer_name}</span>
                  <span className="tabular-nums">{proj.configurations.length} conveyors</span>
                </div>
              </button>
            );
          })}
          {!projectsQuery.isLoading && (projectsQuery.data?.length ?? 0) === 0 && (
            <p className="py-6 text-center text-xs text-steel-500">
              No projects yet. Create one or convert an enquiry.
            </p>
          )}
        </div>
      </Card>

      <div className="space-y-4 xl:col-span-8">
        {selectedProject ? (
          <>
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-steel-200 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-accent-700">
                      {selectedProject.project_code}
                    </span>
                    <Badge tone="green">{selectedProject.status}</Badge>
                    <Badge tone="neutral">
                      Rev {selectedProject.revision_number} • v{selectedProject.version}
                    </Badge>
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-steel-900">
                    {selectedProject.name}
                  </h2>
                  <p className="text-xs text-steel-500">
                    Customer: {selectedProject.customer_name}{' '}
                    {selectedProject.site_location ? `• Site: ${selectedProject.site_location}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={handleSaveOfflineDraft}>
                    <Save className="h-3.5 w-3.5" />
                    Save Offline Draft
                  </Button>
                  <Button size="sm" onClick={openNewConfigForm}>
                    <Plus className="h-3.5 w-3.5" />
                    Add Conveyor
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      if (window.confirm(`Delete project ${selectedProject.project_code}?`)) {
                        deleteProjectMutation.mutate(selectedProject.id);
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Button>
                </div>
              </div>

              {feedback && <p className="mt-2 text-xs text-emerald-700">{feedback}</p>}
              {errorMsg && <p className="mt-2 text-xs text-red-600">{errorMsg}</p>}

              <div className="mt-3">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-steel-800">
                  <Layers className="h-3.5 w-3.5 text-accent-600" />
                  Conveyor Configurations in Project ({selectedProject.configurations.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                        <th className="px-2.5 py-2 font-semibold">Tag</th>
                        <th className="px-2.5 py-2 font-semibold">Configuration Name</th>
                        <th className="px-2.5 py-2 font-semibold">Family</th>
                        <th className="px-2.5 py-2 font-semibold">Qty</th>
                        <th className="px-2.5 py-2 font-semibold">L x W x H (mm)</th>
                        <th className="px-2.5 py-2 font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-steel-200">
                      {selectedProject.configurations.map((cfg) => {
                        const dims = (cfg.specifications?.dimensions ?? {}) as {
                          length_mm?: number;
                          width_mm?: number;
                          height_mm?: number;
                        };
                        return (
                          <tr key={cfg.id} className="hover:bg-steel-50">
                            <td className="px-2.5 py-2 font-mono">{cfg.tag_number || '—'}</td>
                            <td className="px-2.5 py-2 font-medium text-steel-900">{cfg.name}</td>
                            <td className="px-2.5 py-2">{cfg.conveyor_type_name}</td>
                            <td className="px-2.5 py-2 tabular-nums">{cfg.quantity}</td>
                            <td className="px-2.5 py-2 font-mono tabular-nums text-steel-700">
                              {dims.length_mm ?? '—'} x {dims.width_mm ?? '—'} x{' '}
                              {dims.height_mm ?? '—'}
                            </td>
                            <td className="flex gap-1.5 px-2.5 py-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openEditConfigForm(cfg)}
                              >
                                Edit Specs
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  if (window.confirm(`Delete configuration '${cfg.name}'?`)) {
                                    deleteConfigMutation.mutate(cfg.id);
                                  }
                                }}
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                      {selectedProject.configurations.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-2.5 py-4 text-center text-steel-500">
                            No conveyor configurations added yet. Click &ldquo;Add Conveyor&rdquo;.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </Card>

            {showConfigForm && (
              <Card className="p-4">
                <div className="mb-3 flex items-center justify-between border-b border-steel-200 pb-2">
                  <h3 className="text-sm font-semibold text-steel-900">
                    {editingConfig
                      ? `Edit Configuration (${editingConfig.name} • v${editingConfig.version})`
                      : 'Add Conveyor Configuration'}
                  </h3>
                  <Button size="sm" variant="ghost" onClick={() => setShowConfigForm(false)}>
                    Cancel
                  </Button>
                </div>

                <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-steel-700">
                      Conveyor Family
                    </label>
                    <select
                      value={cfgType}
                      onChange={(e) => setCfgType(e.target.value)}
                      className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs"
                    >
                      {(conveyorTypesQuery.data ?? []).map((ct) => (
                        <option key={ct.code} value={ct.code}>
                          {ct.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-steel-700">Name *</label>
                    <Input
                      value={cfgName}
                      onChange={(e) => setCfgName(e.target.value)}
                      placeholder="Infeed Belt Conveyor"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-steel-700">Tag No.</label>
                    <Input
                      value={cfgTag}
                      onChange={(e) => setCfgTag(e.target.value)}
                      placeholder="CONV-01"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-steel-700">Qty</label>
                    <Input
                      type="number"
                      min={1}
                      value={cfgQty}
                      onChange={(e) => setCfgQty(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                </div>

                <TechnicalSpecsForm value={cfgSpecs} onChange={setCfgSpecs} />

                <div className="mt-3 flex justify-end">
                  <Button
                    disabled={!cfgName || saveConfigMutation.isPending}
                    onClick={() => saveConfigMutation.mutate()}
                  >
                    {saveConfigMutation.isPending ? 'Saving...' : 'Save Configuration'}
                  </Button>
                </div>
              </Card>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card className="p-4">
                <div className="mb-2 flex items-center justify-between border-b border-steel-200 pb-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-steel-900">
                    <GitBranch className="h-3.5 w-3.5 text-accent-600" />
                    Revision History
                  </h3>
                </div>
                <div className="mb-3 flex gap-2">
                  <Input
                    value={revisionSummary}
                    onChange={(e) => setRevisionSummary(e.target.value)}
                    placeholder="Revision note (e.g. Updated belt width to 800mm)"
                  />
                  <Button
                    size="sm"
                    disabled={revisionSummary.trim().length < 3 || createRevisionMutation.isPending}
                    onClick={() => createRevisionMutation.mutate()}
                  >
                    Save Rev
                  </Button>
                </div>
                <div className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
                  {(revisionsQuery.data ?? []).map((rev) => (
                    <div key={rev.id} className="rounded bg-steel-50 p-2">
                      <div className="flex items-center justify-between font-medium">
                        <span className="font-mono text-accent-700">Rev R{rev.revision_number}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-steel-500">
                            {rev.created_by_username ?? 'system'}
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            title={`Delete revision R${rev.revision_number}`}
                            onClick={() => {
                              if (window.confirm(`Delete revision R${rev.revision_number}?`)) {
                                deleteRevisionMutation.mutate(rev.id);
                              }
                            }}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                      <div className="mt-0.5 text-steel-700">{rev.change_summary}</div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="p-4">
                <div className="mb-2 flex items-center justify-between border-b border-steel-200 pb-2">
                  <h3 className="text-xs font-semibold text-steel-900">
                    Reference CAD & Project Documents
                  </h3>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-steel-300 bg-white px-2 py-1 text-[11px] font-medium hover:bg-steel-50">
                    <FileUp className="h-3 w-3" />
                    Attach
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) uploadAttachmentMutation.mutate(file);
                      }}
                    />
                  </label>
                </div>
                <div className="max-h-44 space-y-1.5 overflow-y-auto text-xs">
                  {(attachmentsQuery.data ?? []).map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between rounded bg-steel-50 px-2.5 py-1.5"
                    >
                      <div>
                        <div className="font-mono text-steel-800">{att.original_filename}</div>
                        <div className="text-[10px] text-steel-500">
                          {(att.size_bytes / 1024).toFixed(1)} KB • sha256:{att.sha256_hash.slice(0, 8)}
                        </div>
                      </div>
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            downloadApiFile(`/attachments/file/${att.id}/download`, att.original_filename)
                          }
                        >
                          <Download className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            if (window.confirm(`Delete attachment ${att.original_filename}?`)) {
                              deleteAttachmentMutation.mutate(att.id);
                            }
                          }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  {(attachmentsQuery.data?.length ?? 0) === 0 && (
                    <p className="text-[11px] text-steel-500">No project files attached.</p>
                  )}
                </div>
              </Card>
            </div>
          </>
        ) : (
          <Card className="p-6 text-xs text-steel-500">
            Select or create a project to manage conveyor configurations, attachments, and revisions.
          </Card>
        )}
      </div>
    </div>
  );
}
