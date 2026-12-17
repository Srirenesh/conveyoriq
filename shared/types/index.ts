export const USER_ROLES = [
  'Administrator',
  'Design Engineer',
  'Sales Executive',
  'Inventory Manager',
  'Production Manager',
  'Management',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export interface RoleSpecializationSpec {
  summary: string;
  focusAreas: string[];
  options: string[];
}

export const ROLE_SPECIALIZATIONS: Record<UserRole, RoleSpecializationSpec> = {
  Administrator: {
    summary: 'System infrastructure, RBAC security, audit governance & server administration.',
    focusAreas: ['User Management', 'Settings', 'Audit Logs', 'All Modules'],
    options: [
      'System & Security Administration',
      'Infrastructure & Backup Ops',
      'RBAC & Audit Governance',
    ],
  },
  'Design Engineer': {
    summary: 'Conveyor engineering calculations, parametric FreeCAD modeling & BOM authoring.',
    focusAreas: ['AI Design Assistant', 'Engineering Calculator', 'CAD Design Studio', 'BOM Management'],
    options: [
      'Belt & Bulk Conveyors',
      'Roller & Unit Handling',
      'Screw & Auger Conveyors',
      'Chain & Heavy Duty Conveyors',
      'Modular & Assembly Lines',
      'Parametric CAD & Structural',
      'Integrated Systems Engineering',
    ],
  },
  'Sales Executive': {
    summary: 'Customer intake, enquiries, cost estimation & commercial quotation management.',
    focusAreas: ['Customers', 'Enquiries', 'Cost Estimation', 'Quotations'],
    options: [
      'Domestic Industrial Sales',
      'Turnkey & Export Quotations',
      'Key Accounts & Pricing',
      'Customer Intake & Enquiries',
    ],
  },
  'Inventory Manager': {
    summary: 'Component catalogue, stock ledger, material reservations & supplier procurement.',
    focusAreas: ['Component Catalogue', 'Inventory', 'Suppliers'],
    options: [
      'Stores & Stock Control',
      'Procurement & Vendor Management',
      'Material Reservation & Kitting',
      'Component Master Curation',
    ],
  },
  'Production Manager': {
    summary: 'Manufacturing release, shop-floor fabrication stages, assembly & dispatch.',
    focusAreas: ['Production Management', 'BOM Management', 'CAD Design Studio'],
    options: [
      'Fabrication & Welding',
      'Machining & Surface Finish',
      'Mechanical Assembly & QC',
      'Dispatch & Site Commissioning',
    ],
  },
  Management: {
    summary: 'Executive oversight, Profit & Loss analysis, quotation & release approvals.',
    focusAreas: ['Approvals', 'Reports (P&L)', 'Quotations', 'User Management'],
    options: [
      'Commercial & P&L Approvals',
      'Operations & Production Oversight',
      'Executive Governance',
    ],
  },
};

export const CONVEYOR_FAMILIES = [
  'belt',
  'roller',
  'screw',
  'chain',
  'modular',
  'assembly-line',
  'custom',
  'integrated-system',
] as const;

export type ConveyorFamily = (typeof CONVEYOR_FAMILIES)[number];

export interface ConveyorTypeSummary {
  id: number;
  code: ConveyorFamily;
  name: string;
  description: string;
  is_active: boolean;
}

export interface UserSummary {
  id: string;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  specialization?: string | null;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: 'bearer';
  expires_in: number;
  user: UserSummary;
}

export interface HealthStatus {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  database: 'connected' | 'error';
  redis: 'connected' | 'unavailable';
  timestamp: string;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  actor_username: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

export interface DesktopConfig {
  serverUrl: string;
  pythonPath: string;
  freecadPath: string;
  ollamaUrl?: string;
  ollamaModel?: string;
  companyName?: string;
  defaultCurrency?: string;
  measurementSystem?: 'metric' | 'imperial';
  confirmBeforeDelete?: boolean;
}

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  username: string;
}

export interface LocalDraft {
  id: string;
  entityType: string;
  title: string;
  payload: Record<string, unknown>;
  updatedAt: string;
}

export interface WorkerPingResult {
  ok: boolean;
  service?: string;
  python_version?: string;
  platform?: string;
  freecad?: {
    available: boolean;
    executable: string | null;
  };
  error?: string;
}

export interface ConveyorDesktopAPI {
  getAppInfo: () => Promise<{ version: string; platform: string; userDataPath: string }>;
  getConfig: () => Promise<DesktopConfig>;
  updateConfig: (partial: Partial<DesktopConfig>) => Promise<DesktopConfig>;
  saveSession: (session: StoredSession) => Promise<void>;
  loadSession: () => Promise<StoredSession | null>;
  clearSession: () => Promise<void>;
  openFileDialog: (options?: {
    title?: string;
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<string[]>;
  pingLocalWorker: () => Promise<WorkerPingResult>;
  exportStepLocal: (scene: Record<string, unknown>, filenameHint?: string) => Promise<{
    ok: boolean;
    file_name?: string;
    base64_data?: string;
    size_bytes?: number;
    sha256?: string;
    engine?: string;
    error?: string;
  }>;
  listDrafts: () => Promise<LocalDraft[]>;
  saveDraft: (draft: Omit<LocalDraft, 'updatedAt'>) => Promise<LocalDraft>;
  deleteDraft: (draftId: string) => Promise<void>;
}

export interface CustomerSummary {
  id: string;
  code: string;
  company_name: string;
  contact_person: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  tax_id: string | null;
  industry: string | null;
  notes: string | null;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface TechnicalSpecs {
  material_details: {
    material_name?: string;
    bulk_density_kg_m3?: number | null;
    unit_weight_kg?: number | null;
    abrasiveness?: string;
    temperature_c?: number | null;
    lump_size_mm?: number | null;
  };
  capacity_requirements: {
    throughput_tph?: number | null;
    units_per_hour?: number | null;
    load_per_meter_kg?: number | null;
  };
  dimensions: {
    length_mm?: number | null;
    width_mm?: number | null;
    height_mm?: number | null;
    incline_deg?: number | null;
    roller_pitch_mm?: number | null;
    screw_diameter_mm?: number | null;
    pitch_mm?: number | null;
    strands?: number | null;
    stations?: number | null;
  };
  speed: {
    speed_m_per_min?: number | null;
    operating_hours_per_day?: number | null;
  };
  environmental_requirements: {
    environment?: string;
    ambient_temp_min_c?: number | null;
    ambient_temp_max_c?: number | null;
    ip_rating?: string;
    hazardous_area?: string;
  };
  operating_conditions: {
    duty_cycle?: string;
    start_stop_frequency?: string;
    reversible?: boolean;
    accumulation_required?: boolean;
  };
  special_requirements: {
    safety_guards?: boolean;
    side_guides?: boolean;
    notes?: string;
  };
}

export interface EnquirySummary {
  id: string;
  enquiry_number: string;
  customer_id: string;
  customer_name?: string;
  title: string;
  conveyor_type_code: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'draft' | 'submitted' | 'under_review' | 'converted' | 'closed';
  specifications: TechnicalSpecs;
  converted_project_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface DesignConfigurationSummary {
  id: string;
  project_id: string;
  conveyor_type_id: number;
  conveyor_type_code: string;
  conveyor_type_name: string;
  name: string;
  tag_number: string | null;
  quantity: number;
  status: 'draft' | 'pending_calc' | 'calculated' | 'approved';
  specifications: TechnicalSpecs;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectSummary {
  id: string;
  project_code: string;
  customer_id: string;
  customer_name?: string;
  enquiry_id: string | null;
  name: string;
  description: string | null;
  site_location: string | null;
  status: string;
  revision_number: number;
  version: number;
  configurations: DesignConfigurationSummary[];
  created_at: string;
  updated_at: string;
}

export interface ProjectRevisionSummary {
  id: string;
  project_id: string;
  revision_number: number;
  change_summary: string;
  created_by_username: string | null;
  snapshot: Record<string, unknown>;
  created_at: string;
}

export interface AttachmentSummary {
  id: string;
  entity_type: 'enquiry' | 'project';
  entity_id: string;
  category: 'reference_cad' | 'specification' | 'supporting_doc';
  original_filename: string;
  content_type: string;
  size_bytes: number;
  sha256_hash: string;
  uploaded_by_username: string | null;
  created_at: string;
}

export interface CadPart3D {
  kind: 'box' | 'cylinder';
  name: string;
  category: string;
  center: [number, number, number];
  size?: [number, number, number];
  rotation_deg?: [number, number, number];
  radius?: number;
  height?: number;
  axis?: 'x' | 'y' | 'z';
  color: string;
}

export interface CadMeasurements {
  conveyor_type_code: string;
  validation_status: 'valid' | 'warning';
  warnings: string[];
  inputs: {
    length_mm: number;
    width_mm: number;
    infeed_height_mm: number;
    incline_deg: number;
    speed_m_per_min: number;
    load_per_meter_kg: number;
    side_guides: boolean;
    safety_guards: boolean;
  };
  geometry: Record<string, number | null>;
  engineering: Record<string, number>;
  formulas: Record<string, string>;
  assumptions: string[];
  references: string[];
}

export interface CadFileSummary {
  id: string;
  configuration_id: string;
  file_format: 'stl' | 'dxf' | 'pdf' | 'step';
  filename: string;
  size_bytes: number;
  sha256_hash: string;
  engine: string;
  verified: boolean;
  revision_number: number;
  created_by_username: string | null;
  created_at: string;
}

export interface CadPreviewResponse {
  configuration: {
    id: string;
    project_id: string;
    project_code: string;
    project_name: string;
    name: string;
    tag_number: string | null;
    conveyor_type_code: string;
    status: string;
    version: number;
    revision_number: number;
  };
  measurements: CadMeasurements;
  scene: {
    meta: Record<string, unknown>;
    conveyor_type_code: string;
    measurements: CadMeasurements;
    parts_3d: CadPart3D[];
    views_2d: Record<string, { label: string; width_mm: number; height_mm: number; dimensions: Array<{ label: string; value_mm: number; axis: string }> }>;
    summary_callouts: string[];
  };
  files: CadFileSummary[];
}

export interface CadStudioStatusResponse {
  ollama: {
    available: boolean;
    base_url: string;
    configured_model: string;
    model_installed: boolean;
    installed_models: string[];
    error?: string;
  };
  freecad: {
    available: boolean;
    executable: string | null;
  };
}

export interface CadCopilotResponse {
  model: string;
  reply: string;
  active_view: '3d' | 'top' | 'front' | 'side' | 'ga' | null;
  requested_export: 'stl' | 'dxf' | 'pdf' | 'step' | null;
  parameter_updates: Record<string, unknown>;
  preview_measurements: CadMeasurements | null;
  missing_parameters: string[];
  clarification_questions: string[];
}

export interface AiInterpretResponse {
  model: string;
  conveyor_type_code: string;
  project_title_suggestion: string;
  extracted_specs: TechnicalSpecs;
  missing_parameters: string[];
  clarification_questions: string[];
  explanation: string;
  engineering_preview: CadMeasurements;
  recommended_components: Array<{
    subsystem: string;
    recommended_spec: string;
    sizing_basis: string;
  }>;
  approval_required: boolean;
}
