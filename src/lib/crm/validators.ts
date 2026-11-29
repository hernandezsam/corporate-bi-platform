import { z } from "zod";
import { isValidChileanRut } from "@/lib/crm/rut";

const optionalUuid = z
  .string()
  .uuid("Identificador UUID inválido.")
  .nullable()
  .optional()
  .or(z.literal("").transform(() => null));

const optionalEmail = z
  .string()
  .trim()
  .max(160)
  .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
    message: "Ingrese un correo electrónico válido.",
  })
  .optional()
  .default("");

const optionalRut = z
  .string()
  .trim()
  .max(24)
  .nullable()
  .optional()
  .refine((val) => !val || isValidChileanRut(val), {
    message: "El RUT chileno ingresado no es válido (verifique dígito verificador).",
  });

const optionalDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha inválido (YYYY-MM-DD).")
  .nullable()
  .optional()
  .or(z.literal("").transform(() => null));

export const crmCompanySchema = z.object({
  legal_name: z
    .string()
    .trim()
    .min(2, "La razón social es obligatoria.")
    .max(180),
  trade_name: z.string().trim().max(180).optional().default(""),
  rut: optionalRut,
  business_activity: z.string().trim().max(180).optional().default(""),
  industry: z.string().trim().max(100).optional().default(""),
  address: z.string().trim().max(240).optional().default(""),
  commune: z.string().trim().max(100).optional().default(""),
  city: z.string().trim().max(100).optional().default(""),
  region: z.string().trim().max(100).optional().default(""),
  country: z.string().trim().max(80).optional().default("Chile"),
  website: z
    .string()
    .trim()
    .max(240)
    .optional()
    .default("")
    .refine(
      (v) =>
        !v ||
        /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v) ||
        /^[a-z0-9.-]+\.[a-z]{2,}/i.test(v),
      "Sitio web inválido."
    ),
  phone: z.string().trim().max(40).optional().default(""),
  email: optionalEmail,
  commercial_status: z.string().trim().max(60).optional().default("prospecto"),
  source_id: optionalUuid,
  assigned_to: optionalUuid,
  notes: z.string().trim().max(2000).optional().default(""),
  active: z.boolean().optional().default(true),
});

export const crmCompanyUpdateSchema = crmCompanySchema.partial().extend({
  archived_at: z.string().datetime().nullable().optional(),
});

export const crmContactSchema = z.object({
  company_id: optionalUuid,
  first_name: z
    .string()
    .trim()
    .min(2, "El nombre del contacto es obligatorio.")
    .max(120),
  last_name: z.string().trim().max(120).optional().default(""),
  job_title: z.string().trim().max(120).optional().default(""),
  department: z.string().trim().max(120).optional().default(""),
  email: optionalEmail,
  phone: z.string().trim().max(40).optional().default(""),
  mobile_phone: z.string().trim().max(40).optional().default(""),
  birth_date: optionalDateString,
  status: z.enum(["activo", "inactivo"]).optional().default("activo"),
  assigned_to: optionalUuid,
  notes: z.string().trim().max(2000).optional().default(""),
  active: z.boolean().optional().default(true),
});

export const crmContactUpdateSchema = crmContactSchema.partial().extend({
  archived_at: z.string().datetime().nullable().optional(),
});

export const crmLeadSchema = z.object({
  lead_name: z
    .string()
    .trim()
    .min(2, "El nombre del prospecto es obligatorio.")
    .max(180),
  company_name: z.string().trim().max(180).optional().default(""),
  rut: optionalRut,
  contact_name: z.string().trim().max(160).optional().default(""),
  email: optionalEmail,
  phone: z.string().trim().max(40).optional().default(""),
  source_id: optionalUuid,
  service_interest: z.string().trim().max(180).optional().default(""),
  status: z.string().trim().max(60).optional().default("nuevo"),
  interest_level: z.enum(["bajo", "medio", "alto"]).optional().default("medio"),
  priority: z
    .enum(["baja", "media", "alta", "urgente"])
    .optional()
    .default("media"),
  next_action: z.string().trim().max(240).optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
  assigned_to: optionalUuid,
});

export const crmLeadUpdateSchema = crmLeadSchema.partial().extend({
  archived_at: z.string().datetime().nullable().optional(),
});

export const crmLeadConvertSchema = z.object({
  create_opportunity: z.boolean().default(true),
  opportunity_title: z.string().trim().max(180).optional(),
  estimated_value: z.coerce.number().min(0).max(999999999999).default(0),
  currency: z.enum(["CLP", "UF", "USD"]).default("CLP"),
  stage_id: optionalUuid,
  expected_close_date: optionalDateString,
  existing_company_id: optionalUuid,
  existing_contact_id: optionalUuid,
});

export const crmOpportunitySchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "El nombre de la oportunidad es obligatorio.")
    .max(180),
  company_id: optionalUuid,
  contact_id: optionalUuid,
  product_id: optionalUuid,
  service_name: z.string().trim().max(180).optional().default(""),
  description: z.string().trim().max(2000).optional().default(""),
  estimated_value: z.coerce.number().min(0).max(999999999999).default(0),
  currency: z.enum(["CLP", "UF", "USD"]).default("CLP"),
  probability: z.coerce.number().int().min(0).max(100).default(15),
  stage_id: z.string().uuid("Seleccione una etapa válida."),
  opened_at: optionalDateString,
  expected_close_date: optionalDateString,
  source_id: optionalUuid,
  competitor: z.string().trim().max(140).optional().default(""),
  loss_reason: z.string().trim().max(160).optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
  assigned_to: optionalUuid,
});

export const crmOpportunityUpdateSchema = crmOpportunitySchema.partial().extend({
  archived_at: z.string().datetime().nullable().optional(),
});

export const crmOpportunityStageMoveSchema = z.object({
  stage_id: z.string().uuid("Etapa inválida."),
  probability: z.coerce.number().int().min(0).max(100).optional(),
  loss_reason: z.string().trim().max(160).optional(),
  note: z.string().trim().max(500).optional(),
});

export const crmActivitySchema = z.object({
  activity_type_id: optionalUuid,
  activity_type_code: z.string().trim().max(60).optional().default("nota"),
  subject: z.string().trim().min(2, "El asunto es obligatorio.").max(180),
  description: z.string().trim().max(3000).optional().default(""),
  activity_date: z.string().datetime("Fecha de actividad inválida.").optional(),
  duration_minutes: z.coerce
    .number()
    .int()
    .min(0)
    .max(1440)
    .nullable()
    .optional(),
  outcome: z.string().trim().max(300).optional().default(""),
  next_action: z.string().trim().max(300).optional().default(""),
  company_id: optionalUuid,
  contact_id: optionalUuid,
  opportunity_id: optionalUuid,
  lead_id: optionalUuid,
  assigned_to: optionalUuid,
});

export const crmTaskSchema = z.object({
  title: z.string().trim().min(2, "El título de la tarea es obligatorio.").max(180),
  description: z.string().trim().max(2000).optional().default(""),
  priority: z
    .enum(["baja", "media", "alta", "urgente"])
    .optional()
    .default("media"),
  status: z
    .enum(["pendiente", "en_progreso", "completada", "cancelada"])
    .optional()
    .default("pendiente"),
  start_date: optionalDateString,
  due_date: z.string().datetime().nullable().optional(),
  company_id: optionalUuid,
  contact_id: optionalUuid,
  opportunity_id: optionalUuid,
  lead_id: optionalUuid,
  assigned_to: optionalUuid,
});

export const crmTaskUpdateSchema = crmTaskSchema.partial();

export const crmEventSchema = z
  .object({
    title: z.string().trim().min(2, "El título del evento es obligatorio.").max(180),
    description: z.string().trim().max(2000).optional().default(""),
    event_type: z
      .enum([
        "reunion",
        "llamada",
        "visita",
        "videoconferencia",
        "presentacion",
        "seguimiento",
        "tarea",
        "otro",
      ])
      .default("reunion"),
    start_at: z.string().datetime("Fecha de inicio inválida."),
    end_at: z.string().datetime("Fecha de término inválida."),
    all_day: z.boolean().optional().default(false),
    location: z.string().trim().max(240).optional().default(""),
    modality: z
      .enum(["presencial", "online", "telefonica"])
      .optional()
      .default("online"),
    status: z
      .enum(["programado", "confirmado", "completado", "cancelado"])
      .optional()
      .default("programado"),
    reminder_minutes: z.coerce.number().int().min(0).max(10080).optional().default(30),
    is_private: z.boolean().optional().default(false),
    company_id: optionalUuid,
    contact_id: optionalUuid,
    opportunity_id: optionalUuid,
    assigned_to: optionalUuid,
    attendee_user_ids: z.array(z.string().uuid()).max(50).optional().default([]),
  })
  .refine((d) => new Date(d.end_at).getTime() >= new Date(d.start_at).getTime(), {
    message: "La fecha de término debe ser igual o posterior al inicio.",
    path: ["end_at"],
  });

export const crmEventUpdateSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(2000).optional(),
  event_type: z
    .enum([
      "reunion",
      "llamada",
      "visita",
      "videoconferencia",
      "presentacion",
      "seguimiento",
      "tarea",
      "otro",
    ])
    .optional(),
  start_at: z.string().datetime().optional(),
  end_at: z.string().datetime().optional(),
  all_day: z.boolean().optional(),
  location: z.string().trim().max(240).optional(),
  modality: z.enum(["presencial", "online", "telefonica"]).optional(),
  status: z
    .enum(["programado", "confirmado", "completado", "cancelado"])
    .optional(),
  reminder_minutes: z.coerce.number().int().min(0).max(10080).optional(),
  is_private: z.boolean().optional(),
  company_id: optionalUuid,
  contact_id: optionalUuid,
  opportunity_id: optionalUuid,
  assigned_to: optionalUuid,
  attendee_user_ids: z.array(z.string().uuid()).max(50).optional(),
});

export const crmNoteSchema = z.object({
  content: z.string().trim().min(1, "La nota no puede estar vacía.").max(4000),
  is_pinned: z.boolean().optional().default(false),
  company_id: optionalUuid,
  contact_id: optionalUuid,
  opportunity_id: optionalUuid,
  lead_id: optionalUuid,
});
