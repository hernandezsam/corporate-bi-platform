export type CrmSectionId =
  | "dashboard"
  | "companies"
  | "contacts"
  | "leads"
  | "opportunities"
  | "calendar"
  | "activities"
  | "tasks"
  | "reports"
  | "settings"
  | "guide";

export type CrmCurrency = "CLP" | "UF" | "USD";
export type CrmPriority = "baja" | "media" | "alta" | "urgente";
export type CrmTaskStatus = "pendiente" | "en_progreso" | "completada" | "cancelada";
export type CrmInterestLevel = "bajo" | "medio" | "alto";
export type CrmEventType =
  | "reunion"
  | "llamada"
  | "visita"
  | "videoconferencia"
  | "presentacion"
  | "seguimiento"
  | "tarea"
  | "otro";
export type CrmEventModality = "presencial" | "online" | "telefonica";
export type CrmEventStatus = "programado" | "confirmado" | "completado" | "cancelado";
export type CrmCatalogType =
  | "industry"
  | "company_status"
  | "lead_status"
  | "loss_reason"
  | "priority";

export interface CrmUserOption {
  id: string;
  full_name: string;
  email: string;
  role: "ADMIN" | "ORG_ADMIN" | "USER";
}

export interface CrmOrganizationSummary {
  id: string;
  name: string;
  slug: string;
  rut: string | null;
  active: boolean;
}

export interface CrmSetting {
  key: string;
  value: string;
  description: string;
  updated_at: string;
}

export interface CrmCatalogItem {
  id: string;
  catalog_type: CrmCatalogType;
  code: string;
  label: string;
  color: string;
  sort_order: number;
  active: boolean;
}

export interface CrmLeadSource {
  id: string;
  name: string;
  description: string;
  sort_order: number;
  active: boolean;
}

export interface CrmActivityType {
  id: string;
  code: string;
  name: string;
  icon: string;
  color: string;
  sort_order: number;
  active: boolean;
}

export interface CrmProduct {
  id: string;
  name: string;
  description: string;
  default_price: number;
  currency: CrmCurrency;
  active: boolean;
  sort_order: number;
}

export interface CrmPipelineStage {
  id: string;
  code: string;
  name: string;
  default_probability: number;
  color: string;
  is_won: boolean;
  is_lost: boolean;
  sort_order: number;
  active: boolean;
}

export interface CrmCompany {
  id: string;
  legal_name: string;
  trade_name: string;
  rut: string | null;
  rut_normalized: string | null;
  business_activity: string;
  industry: string;
  address: string;
  commune: string;
  city: string;
  region: string;
  country: string;
  website: string;
  phone: string;
  email: string;
  commercial_status: string;
  source_id: string | null;
  assigned_to: string | null;
  notes: string;
  active: boolean;
  archived_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CrmContact {
  id: string;
  company_id: string | null;
  first_name: string;
  last_name: string;
  job_title: string;
  department: string;
  email: string;
  phone: string;
  mobile_phone: string;
  birth_date: string | null;
  status: "activo" | "inactivo";
  assigned_to: string | null;
  notes: string;
  active: boolean;
  archived_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  company_name?: string | null;
}

export interface CrmLead {
  id: string;
  lead_name: string;
  company_name: string;
  rut: string | null;
  rut_normalized: string | null;
  contact_name: string;
  email: string;
  phone: string;
  source_id: string | null;
  service_interest: string;
  status: string;
  interest_level: CrmInterestLevel;
  priority: CrmPriority;
  next_action: string;
  notes: string;
  assigned_to: string | null;
  converted_company_id: string | null;
  converted_contact_id: string | null;
  converted_opportunity_id: string | null;
  converted_at: string | null;
  converted_by: string | null;
  archived_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CrmOpportunity {
  id: string;
  title: string;
  company_id: string | null;
  contact_id: string | null;
  product_id: string | null;
  service_name: string;
  description: string;
  estimated_value: number;
  currency: CrmCurrency;
  probability: number;
  weighted_value: number;
  stage_id: string;
  opened_at: string;
  expected_close_date: string | null;
  source_id: string | null;
  origin_lead_id: string | null;
  competitor: string;
  loss_reason: string;
  notes: string;
  won_at: string | null;
  lost_at: string | null;
  closed_by: string | null;
  assigned_to: string | null;
  archived_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  company_name?: string | null;
  contact_name?: string | null;
}

export interface CrmStageHistoryItem {
  id: string;
  opportunity_id: string;
  from_stage_id: string | null;
  to_stage_id: string;
  changed_by: string | null;
  note: string;
  changed_at: string;
}

export interface CrmActivity {
  id: string;
  activity_type_id: string | null;
  activity_type_code: string;
  subject: string;
  description: string;
  activity_date: string;
  duration_minutes: number | null;
  outcome: string;
  next_action: string;
  company_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  lead_id: string | null;
  assigned_to: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  company_name?: string | null;
  contact_name?: string | null;
  opportunity_title?: string | null;
}

export interface CrmTask {
  id: string;
  title: string;
  description: string;
  priority: CrmPriority;
  status: CrmTaskStatus;
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  company_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  lead_id: string | null;
  assigned_to: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  company_name?: string | null;
  contact_name?: string | null;
  opportunity_title?: string | null;
}

export interface CrmEventAttendee {
  id: string;
  event_id: string;
  user_id: string | null;
  external_email: string | null;
  external_name: string | null;
  response_status: "pendiente" | "aceptado" | "rechazado" | "tentativo";
}

export interface CrmEvent {
  id: string;
  title: string;
  description: string;
  event_type: CrmEventType;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string;
  modality: CrmEventModality;
  status: CrmEventStatus;
  reminder_minutes: number;
  is_private: boolean;
  company_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  assigned_to: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  attendees?: CrmEventAttendee[];
  company_name?: string | null;
  contact_name?: string | null;
  opportunity_title?: string | null;
}

export interface CrmNote {
  id: string;
  content: string;
  is_pinned: boolean;
  company_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  lead_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CrmAttachment {
  id: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  description: string;
  company_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface CrmBootstrapData {
  currentUser: CrmUserOption;
  activeOrganization: CrmOrganizationSummary;
  availableOrganizations?: CrmOrganizationSummary[];
  canManageSettings: boolean;
  users: CrmUserOption[];
  stages: CrmPipelineStage[];
  sources: CrmLeadSource[];
  activityTypes: CrmActivityType[];
  products: CrmProduct[];
  catalogs: CrmCatalogItem[];
  settings: Record<string, string>;
  alerts: {
    overdueTasksCount: number;
    upcomingEventsCount: number;
  };
}

export interface CrmDashboardResponse {
  kpis: {
    totalLeads: number;
    newLeadsPeriod: number;
    totalCompanies: number;
    activeClients: number;
    totalContacts: number;
    openOpportunities: number;
    pipelineTotalClp: number;
    pipelineWeightedClp: number;
    wonCount: number;
    wonValueClp: number;
    lostCount: number;
    lostValueClp: number;
    conversionRate: number;
    pendingTasks: number;
    overdueTasks: number;
    upcomingMeetings: number;
  };
  funnel: Array<{ stage: string; count: number; color: string }>;
  monthlyEvolution: Array<{
    month: string;
    created: number;
    won: number;
    lost: number;
    wonValue: number;
  }>;
  pipelineByStage: Array<{
    stage: string;
    count: number;
    value: number;
    weightedValue: number;
    color: string;
  }>;
  performanceByOwner: Array<{
    userId: string;
    name: string;
    opportunities: number;
    pipelineValue: number;
    wonCount: number;
    wonValue: number;
  }>;
  leadsBySource: Array<{ source: string; count: number }>;
  activitiesByType: Array<{ type: string; count: number; color: string }>;
  stageConversions: Array<{
    from: string;
    to: string;
    rate: number;
  }>;
  upcomingCommitments: Array<{
    id: string;
    kind: "event" | "task";
    title: string;
    date: string;
    subtitle: string;
    priority?: string;
    overdue?: boolean;
  }>;
}

export interface CrmCompany360Data {
  company: CrmCompany;
  summary: {
    opportunitiesCount: number;
    openPipelineClp: number;
    wonSalesClp: number;
    wonCount: number;
    lastInteractionAt: string | null;
    nextCommitmentAt: string | null;
    nextCommitmentTitle: string | null;
  };
  contacts: CrmContact[];
  opportunities: CrmOpportunity[];
  activities: CrmActivity[];
  tasks: CrmTask[];
  events: CrmEvent[];
  notes: CrmNote[];
  attachments: CrmAttachment[];
  history: Array<{
    id: string;
    date: string;
    kind: "stage" | "audit";
    title: string;
    detail: string;
    actorId: string | null;
  }>;
}
