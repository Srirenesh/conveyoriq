import type {
  AiInterpretResponse,
  AttachmentSummary,
  AuditLogEntry,
  AuthTokenResponse,
  CadCopilotResponse,
  CadFileSummary,
  CadPreviewResponse,
  CadStudioStatusResponse,
  ConveyorTypeSummary,
  CustomerSummary,
  DesignConfigurationSummary,
  EnquirySummary,
  HealthStatus,
  ProjectRevisionSummary,
  ProjectSummary,
  TechnicalSpecs,
  UserSummary,
} from '@conveyoriq/shared';
import {
  clearPlatformSession,
  savePlatformSession,
} from '@/services/platformStorage';
import { useAppStore } from '@/stores/useAppStore';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const DEFAULT_TIMEOUT_MS = 12_000;
const HEALTH_TIMEOUT_MS = 5_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeServerHealth(serverUrl: string, timeoutMs = HEALTH_TIMEOUT_MS): Promise<boolean> {
  const base = serverUrl.replace(/\/+$/, '');
  try {
    const resp = await fetchWithTimeout(`${base}/api/v1/health`, { cache: 'no-store' }, timeoutMs);
    return resp.ok;
  } catch {
    return false;
  }
}

let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const { serverUrl, refreshToken, setAuth, clearAuth } = useAppStore.getState();
    if (!refreshToken) {
      await clearPlatformSession();
      clearAuth();
      return null;
    }
    const base = serverUrl.replace(/\/+$/, '');
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/v1/auth/refresh`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
        },
        DEFAULT_TIMEOUT_MS,
      );
      if (resp.status === 401 || resp.status === 403) {
        await clearPlatformSession();
        clearAuth();
        return null;
      }
      if (!resp.ok) {
        return null;
      }
      const data = (await resp.json()) as AuthTokenResponse;
      setAuth({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        user: data.user,
      });
      await savePlatformSession({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        username: data.user.username,
        user: data.user,
      });
      return data.access_token;
    } catch {
      // Transient network error — keep saved session intact for auto-reconnect
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

async function request<T>(path: string, options: RequestInit = {}, allowRetry = true): Promise<T> {
  const { serverUrl, accessToken, setConnectionState } = useAppStore.getState();
  const base = serverUrl.replace(/\/+$/, '');
  const method = (options.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';
  const timeoutMs = path === '/health' ? HEALTH_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
  const maxAttempts = isIdempotent && path !== '/health' ? 3 : isIdempotent ? 2 : 1;

  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (!headers.has('Content-Type') && options.body && !isFormData) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let response: Response | null = null;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      response = await fetchWithTimeout(`${base}/api/v1${path}`, { ...options, headers }, timeoutMs);
      break;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await sleep(attempt * 500);
        continue;
      }
    }
  }

  if (!response) {
    setConnectionState('offline');
    const isTimeout = lastError instanceof DOMException && lastError.name === 'AbortError';
    const reason = isTimeout
      ? 'Connection timed out'
      : lastError instanceof Error
        ? lastError.message
        : 'Network error';
    throw new ApiError(0, `Cannot reach central server at ${base} (${reason}).`);
  }

  if (
    response.status === 401 &&
    allowRetry &&
    path !== '/auth/login' &&
    path !== '/auth/refresh'
  ) {
    const newToken = await tryRefreshAccessToken();
    if (newToken) {
      return request<T>(path, options, false);
    }
  }

  setConnectionState('online');
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as {
        detail?: string | Array<{ msg?: string; loc?: Array<string | number> }>;
      };
      if (typeof errBody.detail === 'string') {
        detail = errBody.detail;
      } else if (Array.isArray(errBody.detail) && errBody.detail.length > 0) {
        detail = errBody.detail
          .map((item) => {
            const field = Array.isArray(item.loc)
              ? item.loc.filter((part) => part !== 'body').join('.')
              : '';
            const msg = item.msg || 'Invalid value';
            return field ? `${field}: ${msg}` : msg;
          })
          .join(' • ');
      }
    } catch {
      // keep default HTTP status message
    }
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const apiClient = {
  health: () => request<HealthStatus>('/health'),
  login: (username: string, password: string) =>
    request<AuthTokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  refresh: (refreshToken: string) =>
    request<AuthTokenResponse>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    }),
  me: () => request<UserSummary>('/auth/me'),
  listConveyorTypes: () => request<ConveyorTypeSummary[]>('/conveyor-types'),
  listUsers: () => request<UserSummary[]>('/users'),
  createUser: (payload: {
    username: string;
    email: string;
    full_name: string;
    password: string;
    role: string;
    specialization?: string | null;
    is_active: boolean;
  }) =>
    request<UserSummary>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    userId: string,
    payload: {
      email?: string;
      full_name?: string;
      role?: string;
      specialization?: string | null;
      is_active?: boolean;
      password?: string;
    },
  ) =>
    request<UserSummary>(`/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listRoles: () =>
    request<
      Array<{
        id: number;
        name: string;
        description: string;
        permissions: string[];
        specializations?: string[];
      }>
    >('/roles'),
  listAuditLogs: (limit = 50) => request<AuditLogEntry[]>(`/audit-logs?limit=${limit}`),

  // Customers
  listCustomers: (q?: string) =>
    request<CustomerSummary[]>(q ? `/customers?q=${encodeURIComponent(q)}` : '/customers'),
  createCustomer: (payload: {
    company_name: string;
    contact_person: string;
    email?: string;
    phone?: string;
    address?: string;
    tax_id?: string;
    industry?: string;
    notes?: string;
  }) =>
    request<CustomerSummary>('/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCustomer: (
    id: string,
    payload: Partial<Omit<CustomerSummary, 'id' | 'code' | 'created_at' | 'updated_at'>> & {
      version: number;
    },
  ) =>
    request<CustomerSummary>(`/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Enquiries
  listEnquiries: () => request<EnquirySummary[]>('/enquiries'),
  createEnquiry: (payload: {
    customer_id: string;
    title: string;
    conveyor_type_code: string;
    priority: 'low' | 'normal' | 'high' | 'urgent';
    status: 'draft' | 'submitted' | 'under_review' | 'converted' | 'closed';
    specifications: TechnicalSpecs;
  }) =>
    request<EnquirySummary>('/enquiries', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateEnquiry: (
    id: string,
    payload: {
      title?: string;
      conveyor_type_code?: string;
      priority?: string;
      status?: string;
      specifications?: TechnicalSpecs;
      version: number;
    },
  ) =>
    request<EnquirySummary>(`/enquiries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  convertEnquiryToProject: (id: string) =>
    request<ProjectSummary>(`/enquiries/${id}/convert-to-project`, {
      method: 'POST',
    }),

  // Projects & Configurations
  listProjects: () => request<ProjectSummary[]>('/projects'),
  getProject: (id: string) => request<ProjectSummary>(`/projects/${id}`),
  createProject: (payload: {
    customer_id: string;
    name: string;
    description?: string;
    site_location?: string;
    status?: string;
  }) =>
    request<ProjectSummary>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addConfiguration: (
    projectId: string,
    payload: {
      conveyor_type_code: string;
      name: string;
      tag_number?: string;
      quantity: number;
      specifications: TechnicalSpecs;
    },
  ) =>
    request<DesignConfigurationSummary>(`/projects/${projectId}/configurations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateConfiguration: (
    projectId: string,
    configId: string,
    payload: {
      name?: string;
      tag_number?: string;
      quantity?: number;
      conveyor_type_code?: string;
      specifications?: TechnicalSpecs;
      version: number;
    },
  ) =>
    request<DesignConfigurationSummary>(
      `/projects/${projectId}/configurations/${configId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  listProjectRevisions: (projectId: string) =>
    request<ProjectRevisionSummary[]>(`/projects/${projectId}/revisions`),
  createProjectRevision: (projectId: string, change_summary: string) =>
    request<ProjectRevisionSummary>(`/projects/${projectId}/revisions`, {
      method: 'POST',
      body: JSON.stringify({ change_summary }),
    }),

  // Attachments
  listAttachments: (entityType: 'enquiry' | 'project', entityId: string) =>
    request<AttachmentSummary[]>(`/attachments/${entityType}/${entityId}`),
  uploadAttachment: (
    entityType: 'enquiry' | 'project',
    entityId: string,
    category: 'reference_cad' | 'specification' | 'supporting_doc',
    file: File,
  ) => {
    const form = new FormData();
    form.append('category', category);
    form.append('file', file);
    return request<AttachmentSummary>(`/attachments/${entityType}/${entityId}`, {
      method: 'POST',
      body: form,
    });
  },
  getAttachmentDownloadUrl: (attachmentId: string) => {
    const base = useAppStore.getState().serverUrl.replace(/\/+$/, '');
    return `${base}/api/v1/attachments/file/${attachmentId}/download`;
  },

  // CAD Studio & Ollama Qwen3.5 Copilot
  cadStatus: (ollamaUrl?: string, model?: string) => {
    const params = new URLSearchParams();
    if (ollamaUrl) params.set('ollama_url', ollamaUrl);
    if (model) params.set('model', model);
    const qs = params.toString();
    return request<CadStudioStatusResponse>(qs ? `/cad/status?${qs}` : '/cad/status');
  },
  getCadPreview: (configId: string) =>
    request<CadPreviewResponse>(`/cad/configurations/${configId}/preview`),
  calculateConfiguration: (configId: string) =>
    request<{ calculation_id: string; measurements: CadPreviewResponse['measurements'] }>(
      `/cad/configurations/${configId}/calculate`,
      { method: 'POST' },
    ),
  applyCadParameters: (
    configId: string,
    payload: Record<string, unknown> & { version: number },
  ) =>
    request<CadPreviewResponse>(`/cad/configurations/${configId}/apply-parameters`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateCadFiles: (configId: string, formats: Array<'stl' | 'dxf' | 'pdf' | 'step'>) =>
    request<{
      revision_number: number;
      generated: CadFileSummary[];
      errors: Array<{ format: string; error: string }>;
    }>(`/cad/configurations/${configId}/generate`, {
      method: 'POST',
      body: JSON.stringify({ formats }),
    }),
  uploadCadStep: (configId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{
      revision_number: number;
      generated: CadFileSummary[];
      errors: Array<{ format: string; error: string }>;
    }>(`/cad/configurations/${configId}/upload-step`, {
      method: 'POST',
      body: form,
    });
  },
  downloadCadFileUrl: (fileId: string) => {
    const base = useAppStore.getState().serverUrl.replace(/\/+$/, '');
    return `${base}/api/v1/cad/files/${fileId}/download`;
  },
  cadCopilotChat: (payload: {
    configuration_id: string;
    prompt: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    ollama_url?: string;
    model?: string;
  }) =>
    request<CadCopilotResponse>('/cad/copilot/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // AI Design Assistant (Ollama qwen3.5:2b)
  aiStatus: (ollamaUrl?: string, model?: string) => {
    const params = new URLSearchParams();
    if (ollamaUrl) params.set('ollama_url', ollamaUrl);
    if (model) params.set('model', model);
    const qs = params.toString();
    return request<CadStudioStatusResponse['ollama']>(qs ? `/ai/status?${qs}` : '/ai/status');
  },
  interpretRequirements: (payload: {
    prompt: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    ollama_url?: string;
    model?: string;
  }) =>
    request<AiInterpretResponse>('/ai/interpret-requirements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createProjectFromAiDesign: (payload: {
    customer_id: string;
    project_name: string;
    site_location?: string;
    conveyor_type_code: string;
    configuration_name: string;
    tag_number?: string;
    specifications: TechnicalSpecs;
  }) =>
    request<ProjectSummary>('/ai/create-project-from-design', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Engineering Calculator
  engineeringStandards: () =>
    request<{
      conveyor_families: Array<{ code: string; name: string; description: string; default_parameters: Record<string, unknown> }>;
      standards: string[];
    }>('/engineering/standards'),
  previewCalculation: (conveyor_type_code: string, specifications: TechnicalSpecs) =>
    request<CadPreviewResponse['measurements']>('/engineering/calculate', {
      method: 'POST',
      body: JSON.stringify({ conveyor_type_code, specifications }),
    }),
  listConfigCalculations: (configId: string) =>
    request<Array<Record<string, unknown>>>(`/engineering/configurations/${configId}/calculations`),
  approveConfigEngineering: (configId: string) =>
    request<Record<string, unknown>>(`/engineering/configurations/${configId}/approve`, {
      method: 'POST',
    }),

  // Suppliers, Catalogue, Inventory, BOM
  listSuppliers: () => request<Array<Record<string, unknown>>>('/suppliers'),
  createSupplier: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/suppliers', { method: 'POST', body: JSON.stringify(payload) }),

  listMaterials: () => request<Array<Record<string, unknown>>>('/materials'),
  createMaterial: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/materials', { method: 'POST', body: JSON.stringify(payload) }),
  deleteMaterial: (id: string) => request<void>(`/materials/${id}`, { method: 'DELETE' }),

  listComponents: (q?: string) =>
    request<Array<Record<string, unknown>>>(q ? `/components?q=${encodeURIComponent(q)}` : '/components'),
  createComponent: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/components', { method: 'POST', body: JSON.stringify(payload) }),
  updateComponent: (id: string, payload: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/components/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  listInventory: () => request<Array<Record<string, unknown>>>('/inventory'),
  listStockTransactions: () => request<Array<Record<string, unknown>>>('/inventory/transactions'),
  postStockTransaction: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/inventory/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listPurchaseRequisitions: () => request<Array<Record<string, unknown>>>('/purchase-requisitions'),
  createPurchaseRequisition: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/purchase-requisitions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listBoms: () => request<Array<Record<string, unknown>>>('/bom'),
  generateBom: (configId: string) =>
    request<Record<string, unknown>>(`/bom/configurations/${configId}/generate`, { method: 'POST' }),
  approveBom: (bomId: string) =>
    request<Record<string, unknown>>(`/bom/${bomId}/approve`, { method: 'POST' }),

  // Costing, Quotations, Approvals, Production, Reports
  listCostRates: () => request<Array<Record<string, unknown>>>('/costing/rates'),
  updateCostRate: (rateKey: string, rate_value: number) =>
    request<Record<string, unknown>>(`/costing/rates/${rateKey}`, {
      method: 'PATCH',
      body: JSON.stringify({ rate_value }),
    }),
  listCostEstimates: () => request<Array<Record<string, unknown>>>('/costing/estimates'),
  createCostEstimate: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/costing/estimates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listQuotations: () => request<Array<Record<string, unknown>>>('/quotations'),
  createQuotation: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/quotations', { method: 'POST', body: JSON.stringify(payload) }),
  requestQuotationApproval: (id: string) =>
    request<Record<string, unknown>>(`/quotations/${id}/request-approval`, { method: 'POST' }),
  issueQuotation: (id: string) =>
    request<Record<string, unknown>>(`/quotations/${id}/issue`, { method: 'POST' }),
  reviseQuotation: (id: string) =>
    request<Record<string, unknown>>(`/quotations/${id}/revise`, { method: 'POST' }),

  listApprovals: () => request<Array<Record<string, unknown>>>('/approvals'),
  decideApproval: (id: string, decision: 'approved' | 'rejected', decision_notes?: string) =>
    request<Record<string, unknown>>(`/approvals/${id}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision, decision_notes }),
    }),

  listProductionOrders: () => request<Array<Record<string, unknown>>>('/production/orders'),
  releaseProductionOrder: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/production/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProductionOrder: (id: string, payload: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/production/orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getReportsSummary: () => request<Record<string, unknown>>('/reports/summary'),
  getProfitLossReport: (scope: 'all' | 'realized' = 'all') =>
    request<{
      scope: string;
      currency: string;
      summary: {
        total_revenue_pre_tax: number;
        total_tax: number;
        total_billed: number;
        materials_cost: number;
        manufacturing_cost: number;
        logistics_overhead_cost: number;
        direct_cost: number;
        overhead_cost: number;
        total_cost: number;
        gross_profit: number;
        net_profit: number;
        net_margin_pct: number;
        outcome: 'profit' | 'loss' | 'break_even';
        profitable_count: number;
        loss_count: number;
      };
      items: Array<{
        id: string;
        record_type: string;
        project_id: string;
        project_code: string | null;
        project_name: string | null;
        customer_name: string | null;
        reference: string;
        status: string;
        currency: string;
        revenue_pre_tax: number;
        tax_amount: number;
        total_billed: number;
        materials_cost: number;
        manufacturing_cost: number;
        logistics_overhead_cost: number;
        direct_cost: number;
        overhead_cost: number;
        total_cost: number;
        gross_profit: number;
        net_profit: number;
        margin_pct: number;
        outcome: 'profit' | 'loss' | 'break_even';
        has_cost_estimate: boolean;
      }>;
    }>(`/reports/profit-loss?scope=${scope}`),

  // Delete operations (RBAC-protected, dependency-checked, audited)
  deleteUser: (id: string) => request<void>(`/users/${id}`, { method: 'DELETE' }),
  deleteCustomer: (id: string) => request<void>(`/customers/${id}`, { method: 'DELETE' }),
  deleteEnquiry: (id: string) => request<void>(`/enquiries/${id}`, { method: 'DELETE' }),
  deleteProject: (id: string) => request<void>(`/projects/${id}`, { method: 'DELETE' }),
  deleteProjectRevision: (projectId: string, revisionId: string) =>
    request<void>(`/projects/${projectId}/revisions/${revisionId}`, { method: 'DELETE' }),
  deleteConfiguration: (projectId: string, configId: string) =>
    request<void>(`/projects/${projectId}/configurations/${configId}`, { method: 'DELETE' }),
  deleteAttachment: (attachmentId: string) =>
    request<void>(`/attachments/file/${attachmentId}`, { method: 'DELETE' }),
  deleteCalculation: (calcId: string) =>
    request<void>(`/engineering/calculations/${calcId}`, { method: 'DELETE' }),
  deleteCadFile: (fileId: string) =>
    request<void>(`/cad/files/${fileId}`, { method: 'DELETE' }),
  deleteSupplier: (id: string) => request<void>(`/suppliers/${id}`, { method: 'DELETE' }),
  deleteComponent: (id: string) => request<void>(`/components/${id}`, { method: 'DELETE' }),
  deleteInventoryItem: (id: string) => request<void>(`/inventory/${id}`, { method: 'DELETE' }),
  deleteStockTransaction: (txId: string) =>
    request<void>(`/inventory/transactions/${txId}`, { method: 'DELETE' }),
  deletePurchaseRequisition: (id: string) =>
    request<void>(`/purchase-requisitions/${id}`, { method: 'DELETE' }),
  deleteBom: (id: string) => request<void>(`/bom/${id}`, { method: 'DELETE' }),
  deleteCostEstimate: (id: string) =>
    request<void>(`/costing/estimates/${id}`, { method: 'DELETE' }),
  deleteQuotation: (id: string) => request<void>(`/quotations/${id}`, { method: 'DELETE' }),
  deleteApproval: (id: string) => request<void>(`/approvals/${id}`, { method: 'DELETE' }),
  deleteProductionOrder: (id: string) =>
    request<void>(`/production/orders/${id}`, { method: 'DELETE' }),

  // Central database-persisted workspace settings & drafts
  getWorkspaceSettings: () =>
    request<{
      key: string;
      company_name: string;
      default_currency: string;
      measurement_system: 'metric' | 'imperial';
      confirm_before_delete: boolean;
      default_ollama_model: string;
      updated_at: string;
    }>('/settings'),
  updateWorkspaceSettings: (payload: {
    company_name?: string;
    default_currency?: string;
    measurement_system?: 'metric' | 'imperial';
    confirm_before_delete?: boolean;
    default_ollama_model?: string;
  }) =>
    request<{
      key: string;
      company_name: string;
      default_currency: string;
      measurement_system: 'metric' | 'imperial';
      confirm_before_delete: boolean;
      default_ollama_model: string;
      updated_at: string;
    }>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listDrafts: () =>
    request<
      Array<{
        id: string;
        entity_type: string;
        title: string;
        payload: Record<string, unknown>;
        owner_id?: string | null;
        owner_username: string;
        created_at: string;
        updated_at: string;
      }>
    >('/drafts'),
  saveDraft: (
    draftId: string,
    payload: { entity_type: string; title: string; payload: Record<string, unknown> },
  ) =>
    request<{
      id: string;
      entity_type: string;
      title: string;
      payload: Record<string, unknown>;
      owner_id?: string | null;
      owner_username: string;
      created_at: string;
      updated_at: string;
    }>(`/drafts/${encodeURIComponent(draftId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteDraft: (draftId: string) =>
    request<void>(`/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' }),
};

export async function downloadApiFile(apiSubpath: string, filename: string): Promise<void> {
  const { serverUrl, accessToken } = useAppStore.getState();
  const base = serverUrl.replace(/\/+$/, '');
  const resp = await fetch(`${base}/api/v1${apiSubpath}`, {
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
  });
  if (!resp.ok) {
    throw new ApiError(resp.status, `Download failed (HTTP ${resp.status})`);
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
