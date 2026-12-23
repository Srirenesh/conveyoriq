import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowRightCircle, ClipboardList, Download, FileUp, Plus, Save, Trash2 } from 'lucide-react';
import type { EnquirySummary, TechnicalSpecs } from '@conveyoriq/shared';

import { apiClient, ApiError, downloadApiFile } from '@/services/apiClient';
import { saveOfflineDraft } from '@/services/platformStorage';
import {
  TechnicalSpecsForm,
  createEmptyTechnicalSpecs,
} from '@/components/specifications/TechnicalSpecsForm';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function EnquiriesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [title, setTitle] = useState('');
  const [conveyorTypeCode, setConveyorTypeCode] = useState('belt');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [specs, setSpecs] = useState<TechnicalSpecs>(createEmptyTechnicalSpecs());
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const enquiriesQuery = useQuery({
    queryKey: ['enquiries'],
    queryFn: () => apiClient.listEnquiries(),
  });
  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiClient.listCustomers(),
  });
  const conveyorTypesQuery = useQuery({
    queryKey: ['conveyor-types'],
    queryFn: () => apiClient.listConveyorTypes(),
  });
  const selected: EnquirySummary | null =
    (enquiriesQuery.data ?? []).find((e) => e.id === selectedId) ?? null;
  const attachmentsQuery = useQuery({
    queryKey: ['attachments', 'enquiry', selected?.id],
    queryFn: () => apiClient.listAttachments('enquiry', selected!.id),
    enabled: Boolean(selected),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.createEnquiry({
        customer_id: customerId,
        title,
        conveyor_type_code: conveyorTypeCode,
        priority,
        status: 'submitted',
        specifications: specs,
      }),
    onSuccess: (created) => {
      setErrorMsg(null);
      setFeedback(`Created enquiry ${created.enquiry_number}.`);
      setSelectedId(created.id);
      queryClient.invalidateQueries({ queryKey: ['enquiries'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create enquiry.');
    },
  });

  const convertMutation = useMutation({
    mutationFn: (enquiryId: string) => apiClient.convertEnquiryToProject(enquiryId),
    onSuccess: (project) => {
      setErrorMsg(null);
      setFeedback(`Converted to project ${project.project_code}.`);
      queryClient.invalidateQueries({ queryKey: ['enquiries'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate('/projects');
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Conversion failed.');
    },
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) =>
      apiClient.uploadAttachment('enquiry', selected!.id, 'reference_cad', file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attachments', 'enquiry', selected?.id] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Upload failed.');
    },
  });

  const deleteEnquiryMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteEnquiry(id),
    onSuccess: (_, id) => {
      setErrorMsg(null);
      if (selectedId === id) setSelectedId(null);
      queryClient.invalidateQueries({ queryKey: ['enquiries'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete failed.'),
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attId: string) => apiClient.deleteAttachment(attId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attachments', 'enquiry', selected?.id] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Attachment delete failed.'),
  });

  const handleSaveOfflineDraft = async () => {
    const draftId = `enquiry_${Date.now()}`;
    const draftPayload = { customerId, title, conveyorTypeCode, priority, specs };
    try {
      await apiClient.saveDraft(draftId, {
        entity_type: 'enquiry',
        title: title || 'Untitled Enquiry Draft',
        payload: draftPayload,
      });
      await queryClient.invalidateQueries({ queryKey: ['workspace-drafts'] });
      setFeedback(`Saved enquiry draft to central database (${draftId}).`);
    } catch {
      await saveOfflineDraft({
        id: draftId,
        entityType: 'enquiry',
        title: title || 'Untitled Enquiry Draft',
        payload: draftPayload,
      });
      setFeedback(`Server offline — cached local draft (${draftId}).`);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <Card className="p-4 xl:col-span-5">
        <div className="mb-3 flex items-center justify-between border-b border-steel-200 pb-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-accent-600" />
            <h1 className="text-sm font-semibold text-steel-900">Customer Enquiries</h1>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setSelectedId(null);
              setTitle('');
              setSpecs(createEmptyTechnicalSpecs());
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            New Enquiry
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                <th className="px-2 py-2 font-semibold">Ref</th>
                <th className="px-2 py-2 font-semibold">Title</th>
                <th className="px-2 py-2 font-semibold">Type</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold text-right">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-200">
              {(enquiriesQuery.data ?? []).map((enq) => (
                <tr
                  key={enq.id}
                  onClick={() => setSelectedId(enq.id)}
                  className={`cursor-pointer hover:bg-steel-50 ${
                    selected?.id === enq.id ? 'bg-blue-50/70' : ''
                  }`}
                >
                  <td className="px-2 py-2 font-mono text-steel-700">{enq.enquiry_number}</td>
                  <td className="px-2 py-2">
                    <div className="font-medium text-steel-900">{enq.title}</div>
                    <div className="text-[11px] text-steel-500">{enq.customer_name}</div>
                  </td>
                  <td className="px-2 py-2 font-mono text-steel-600">{enq.conveyor_type_code}</td>
                  <td className="px-2 py-2">
                    <Badge tone={enq.status === 'converted' ? 'green' : 'blue'}>
                      {enq.status}
                    </Badge>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      title={`Delete enquiry ${enq.enquiry_number}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Delete enquiry ${enq.enquiry_number}?`)) {
                          deleteEnquiryMutation.mutate(enq.id);
                        }
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </td>
                </tr>
              ))}
              {!enquiriesQuery.isLoading && (enquiriesQuery.data?.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={5} className="px-2 py-6 text-center text-steel-500">
                    No enquiries recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4 xl:col-span-7">
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-steel-200 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-steel-900">
                  {selected.enquiry_number} — {selected.title}
                </h2>
                <p className="text-xs text-steel-500">
                  Customer: {selected.customer_name} • Family: {selected.conveyor_type_code} •
                  Priority: {selected.priority}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {selected.status !== 'converted' && (
                  <Button
                    size="sm"
                    onClick={() => convertMutation.mutate(selected.id)}
                    disabled={convertMutation.isPending}
                  >
                    <ArrowRightCircle className="h-3.5 w-3.5" />
                    {convertMutation.isPending ? 'Converting...' : 'Convert to Project'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="danger"
                  disabled={deleteEnquiryMutation.isPending}
                  onClick={() => {
                    if (window.confirm(`Delete enquiry ${selected.enquiry_number}?`)) {
                      deleteEnquiryMutation.mutate(selected.id);
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              </div>
            </div>

            <div className="rounded border border-steel-200 bg-steel-50 p-3 text-xs">
              <div className="mb-1.5 font-semibold text-steel-800">Technical Specification Snapshot</div>
              <pre className="max-h-56 overflow-auto font-mono text-[11px] text-steel-700">
                {JSON.stringify(selected.specifications, null, 2)}
              </pre>
            </div>

            <div className="space-y-2 rounded border border-steel-200 p-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-steel-800">
                  Reference CAD Drawings & Supporting Documents
                </h3>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-steel-300 bg-white px-2.5 py-1 text-xs font-medium text-steel-800 hover:bg-steel-50">
                  <FileUp className="h-3.5 w-3.5" />
                  Upload File
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) uploadMutation.mutate(file);
                    }}
                  />
                </label>
              </div>
              <div className="space-y-1 text-xs">
                {(attachmentsQuery.data ?? []).map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between rounded bg-steel-50 px-2.5 py-1.5"
                  >
                    <span className="font-mono text-steel-800">{att.original_filename}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] tabular-nums text-steel-500">
                        {(att.size_bytes / 1024).toFixed(1)} KB
                      </span>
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
                  <p className="text-[11px] text-steel-500">No attachments uploaded yet.</p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-steel-200 pb-2">
              <h2 className="text-sm font-semibold text-steel-900">Create New Enquiry</h2>
              <Button type="button" variant="outline" size="sm" onClick={handleSaveOfflineDraft}>
                <Save className="h-3.5 w-3.5" />
                Save Offline Draft
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">Customer *</label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-sm text-steel-900"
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
                <label className="mb-1 block text-xs font-medium text-steel-700">Enquiry Title *</label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="5m Belt Conveyor for Carton Line"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">
                  Primary Conveyor Family
                </label>
                <select
                  value={conveyorTypeCode}
                  onChange={(e) => setConveyorTypeCode(e.target.value)}
                  className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-sm text-steel-900"
                >
                  {(conveyorTypesQuery.data ?? []).map((ct) => (
                    <option key={ct.code} value={ct.code}>
                      {ct.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">Priority</label>
                <select
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as 'low' | 'normal' | 'high' | 'urgent')
                  }
                  className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-sm text-steel-900"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>

            <TechnicalSpecsForm value={specs} onChange={setSpecs} />

            {feedback && <p className="text-xs text-emerald-700">{feedback}</p>}
            {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}

            <div className="flex justify-end">
              <Button
                type="button"
                disabled={!customerId || !title || createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending ? 'Submitting...' : 'Submit Enquiry to Central Server'}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
