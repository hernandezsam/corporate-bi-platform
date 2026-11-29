"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  FileBarChart,
  HelpCircle,
  Lightbulb,
  Printer,
  Search,
  Settings,
  Target,
  UserPlus,
  Users,
} from "lucide-react";
import type { CrmBootstrapData, CrmSectionId } from "@/types/crm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface UserGuideViewProps {
  bootstrap: CrmBootstrapData;
  onNavigateSection: (section: CrmSectionId) => void;
}

interface GuideTopic {
  id: string;
  section?: CrmSectionId;
  title: string;
  subtitle: string;
  icon: typeof BarChart3;
  accent: string;
  steps: string[];
  tip: string;
  adminOnly?: boolean;
}

const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: "dashboard",
    section: "dashboard",
    title: "1. Dashboard Comercial",
    subtitle: "Vista rápida de ventas, pipeline y compromisos",
    icon: BarChart3,
    accent: "#0D1B2A",
    steps: [
      "Usa la barra de filtros superior para acotar por período (7, 30, 90 días o año), responsable, empresa, estado u origen.",
      "Revisa las tarjetas superiores: Valor total del pipeline, Valor ponderado (monto × probabilidad), Ventas ganadas y Tasa de conversión.",
      "Haz clic en las tarjetas de Prospectos, Empresas, Contactos, Tareas o Citas para saltar directo a esa sección.",
      "En la parte inferior revisa tus próximos eventos y tareas vencidas para priorizar tu día.",
    ],
    tip: "Presiona «Limpiar» en cualquier momento para volver a ver el total general sin filtros.",
  },
  {
    id: "leads",
    section: "leads",
    title: "2. Prospectos (Leads)",
    subtitle: "Registra posibles clientes y conviértelos en 1 clic",
    icon: UserPlus,
    accent: "#159F91",
    steps: [
      "Haz clic en «Nuevo prospecto» e ingresa nombre, empresa, contacto, canal de origen y servicio de interés.",
      "Actualiza el estado del prospecto a medida que avanza: Nuevo → Contactado → Calificado.",
      "Cuando exista interés real, haz clic en «Convertir»: el CRM creará automáticamente (sin duplicar por RUT o correo) la Empresa, el Contacto y una Oportunidad en tu embudo.",
    ],
    tip: "Si el RUT o correo ya existe en el CRM, la conversión vincula el registro existente en lugar de crear duplicados.",
  },
  {
    id: "companies",
    section: "companies",
    title: "3. Empresas y Ficha 360°",
    subtitle: "Toda la historia de cada cliente en un solo lugar",
    icon: Building2,
    accent: "#0D1B2A",
    steps: [
      "Crea empresas manualmente con «Nueva empresa» (el sistema valida y formatea automáticamente el RUT chileno) o carga varias a la vez con «Importar CSV/Excel».",
      "Haz clic en el nombre o el ícono de ojo de cualquier empresa para abrir su Ficha 360°.",
      "Dentro de la Ficha 360° tienes 9 pestañas: Resumen ejecutivo, Información general, Contactos, Oportunidades, Actividades, Tareas, Calendario, Documentos adjuntos y Notas/Historial.",
      "En la pestaña Documentos puedes subir propuestas, contratos o PDFs privados de hasta 15 MB.",
    ],
    tip: "También puedes abrir cualquier Ficha 360° al instante escribiendo el nombre o RUT en el buscador superior del CRM.",
  },
  {
    id: "contacts",
    section: "contacts",
    title: "4. Contactos",
    subtitle: "Personas clave dentro de cada empresa cliente",
    icon: Users,
    accent: "#159F91",
    steps: [
      "Registra personas indicando nombre, cargo, área, correo, teléfono y la empresa a la que pertenecen.",
      "Filtra por empresa, responsable o estado (Activo / Inactivo).",
      "Si tienes una planilla de clientes, usa «Importar CSV/Excel» para revisar una vista previa antes de confirmar la carga.",
    ],
    tip: "Haz clic en el nombre de la empresa de un contacto para ir directamente a su Ficha 360°.",
  },
  {
    id: "opportunities",
    section: "opportunities",
    title: "5. Oportunidades y Tablero Kanban",
    subtitle: "Controla cada negociación hasta el cierre",
    icon: Target,
    accent: "#D99A55",
    steps: [
      "Alterna entre vista Kanban (columnas por etapa) y vista Tabla según tu preferencia.",
      "Arrastra y suelta las tarjetas de una columna a otra para avanzar la etapa; la probabilidad y el valor ponderado se actualizan automáticamente.",
      "Si mueves una oportunidad a «Cerrada Ganada», la empresa asociada pasa automáticamente a estado Cliente Activo.",
      "Si la mueves a «Cerrada Perdida», el sistema te pedirá registrar el motivo de pérdida para análisis posterior.",
    ],
    tip: "Puedes cotizar en CLP, UF o USD; el Dashboard y los Reportes convierten automáticamente a CLP referencial.",
  },
  {
    id: "calendar",
    section: "calendar",
    title: "6. Calendario Comercial",
    subtitle: "Reuniones, visitas, llamadas y vencimientos",
    icon: CalendarDays,
    accent: "#159F91",
    steps: [
      "Elige entre «Calendario general» (agenda del equipo visible según permisos) o «Mi calendario» (solo tus eventos y participaciones).",
      "Cambia libremente entre vistas Mes, Semana, Día y Agenda (próximos 30 días).",
      "Para reprogramar un evento rápidamente, arrástralo y suéltalo sobre otro día en la vista Mes o Semana.",
      "Los vencimientos de tareas pendientes aparecen destacados en amarillo dentro del mismo calendario.",
    ],
    tip: "Todas las horas del CRM se muestran en zona horaria oficial de Chile (America/Santiago).",
  },
  {
    id: "activities",
    section: "activities",
    title: "7. Actividades",
    subtitle: "Bitácora cronológica de interacciones comerciales",
    icon: Activity,
    accent: "#0D1B2A",
    steps: [
      "Registra cada llamada, correo relevante, reunión, visita o presentación con «Registrar actividad».",
      "Anota el resultado obtenido y la próxima acción acordada para que nadie pierda el hilo comercial.",
      "Filtra la línea de tiempo por tipo de actividad, responsable, empresa o palabra clave.",
    ],
    tip: "Registrar una actividad toma menos de 20 segundos y alimenta automáticamente la Ficha 360° y los reportes de equipo.",
  },
  {
    id: "tasks",
    section: "tasks",
    title: "8. Tareas y Recordatorios",
    subtitle: "Compromisos con prioridad y alertas de vencimiento",
    icon: CheckSquare,
    accent: "#D99A55",
    steps: [
      "Crea tareas con fecha/hora límite, prioridad (Baja, Media, Alta, Urgente) y vincúlalas a una empresa u oportunidad.",
      "Marca el círculo a la izquierda de una tarea para completarla en 1 clic, o cambia su estado directamente en la tabla.",
      "Usa la casilla «Solo vencidas» para resolver primero los compromisos atrasados.",
    ],
    tip: "La campana de la barra superior y el contador rojo en el menú lateral te avisan cuántas tareas vencidas tienes.",
  },
  {
    id: "reports",
    section: "reports",
    title: "9. Reportes y Exportación",
    subtitle: "13 reportes listos para revisar o descargar",
    icon: FileBarChart,
    accent: "#159F91",
    steps: [
      "Selecciona cualquiera de los 13 reportes en la columna izquierda (Pipeline, Ventas ganadas, Motivos de pérdida, Rendimiento, Actividades, etc.).",
      "Aplica filtros por fecha Desde / Hasta y por Responsable.",
      "Descarga el resultado listo para compartir haciendo clic en «Exportar CSV» o «Exportar Excel (.xlsx)».",
    ],
    tip: "Los archivos Excel generados ya vienen con encabezados formateados y protección de seguridad en celdas.",
  },
  {
    id: "settings",
    section: "settings",
    title: "10. Configuración (Solo Administradores)",
    subtitle: "Personaliza etapas, catálogos y visibilidad del equipo",
    icon: Settings,
    accent: "#0D1B2A",
    adminOnly: true,
    steps: [
      "En «Parámetros generales» define si los usuarios normales ven solo su cartera («own») o la cartera compartida («all»), además de valores referenciales de UF y USD.",
      "Personaliza las etapas del Kanban, orígenes de prospectos, tipos de actividad, productos/servicios Findex y catálogos de industrias o motivos de pérdida.",
      "Para dar acceso al CRM a un nuevo miembro del equipo, asígnale el módulo «Findex CRM» desde Administración → Usuarios de la intranet.",
    ],
    tip: "No es necesario crear cuentas nuevas: el CRM usa los mismos usuarios y contraseñas de la intranet Findex.",
  },
];

const QUICK_FLOW = [
  {
    step: "1",
    label: "Captar",
    detail: "Ingresa el lead en Prospectos.",
    target: "leads" as CrmSectionId,
  },
  {
    step: "2",
    label: "Convertir",
    detail: "Crea Empresa, Contacto y Oportunidad en 1 clic.",
    target: "leads" as CrmSectionId,
  },
  {
    step: "3",
    label: "Negociar",
    detail: "Mueve la tarjeta en el Kanban de Oportunidades.",
    target: "opportunities" as CrmSectionId,
  },
  {
    step: "4",
    label: "Seguimiento",
    detail: "Agenda citas en Calendario y registra Actividades/Tareas.",
    target: "calendar" as CrmSectionId,
  },
  {
    step: "5",
    label: "Analizar",
    detail: "Revisa KPIs en Dashboard y baja Reportes en Excel.",
    target: "reports" as CrmSectionId,
  },
];

const FAQ_ITEMS = [
  {
    q: "¿Por qué no veo los clientes de otro ejecutivo?",
    a: "Por seguridad, el CRM puede estar configurado en modo «Mis registros». En ese modo cada usuario estándar ve solo sus registros creados o asignados. Un Administrador puede cambiarlo a «Equipo completo» en Configuración si se requiere visibilidad compartida.",
  },
  {
    q: "¿Cómo vuelvo al menú principal de la Intranet (Power BI y otros módulos)?",
    a: "Haz clic en el botón «Volver a la Intranet» en la esquina inferior izquierda del menú lateral del CRM.",
  },
  {
    q: "¿Se pueden subir cotizaciones o contratos en PDF?",
    a: "Sí. Abre la Ficha 360° de la empresa, entra a la pestaña «Documentos» y sube el archivo (hasta 15 MB). Queda almacenado de forma privada y solo accesible para usuarios autorizados.",
  },
  {
    q: "¿Qué pasa si intento crear una empresa con un RUT que ya existe?",
    a: "El sistema detecta automáticamente el RUT duplicado (incluso si se escribe con o sin puntos) para evitar registros repetidos en la cartera.",
  },
];

export function UserGuideView({
  bootstrap,
  onNavigateSection,
}: UserGuideViewProps) {
  const [search, setSearch] = useState("");
  const isAdmin = bootstrap.currentUser.role === "ADMIN";

  const filteredTopics = useMemo(() => {
    const term = search.trim().toLowerCase();
    return GUIDE_TOPICS.filter((topic) => {
      if (!term) return true;
      return (
        topic.title.toLowerCase().includes(term) ||
        topic.subtitle.toLowerCase().includes(term) ||
        topic.steps.some((s) => s.toLowerCase().includes(term)) ||
        topic.tip.toLowerCase().includes(term)
      );
    });
  }, [search]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Encabezado */}
      <div className="rounded-xl border border-slate-800 bg-[#0D1B2A] bg-gradient-to-r from-[#0D1B2A] via-[#13293F] to-[#0F4C54] p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-[#7FE7DA]">
              <BookOpen className="h-3.5 w-3.5" />
              Guía práctica de uso
            </div>
            <h2 className="text-lg font-bold tracking-tight sm:text-xl">
              Manual de Usuario — Findex CRM
            </h2>
            <p className="text-xs leading-relaxed text-slate-200">
              Aprende en pocos minutos a gestionar prospectos, empresas 360°,
              oportunidades Kanban, calendario, tareas y reportes comerciales
              sin salir de la intranet Findex.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            className="border-white/25 bg-white/10 text-xs text-white hover:bg-white/20 hover:text-white print:hidden"
          >
            <Printer className="mr-1.5 h-3.5 w-3.5" />
            Imprimir / Guardar PDF
          </Button>
        </div>

        {/* Flujo rápido en 5 pasos */}
        <div className="mt-5 grid gap-2.5 sm:grid-cols-5">
          {QUICK_FLOW.map((item) => (
            <button
              key={item.step}
              type="button"
              onClick={() => onNavigateSection(item.target)}
              className="group rounded-lg border border-white/15 bg-white/10 p-2.5 text-left transition-colors hover:bg-white/15"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#159F91] text-[10px] font-bold text-white">
                  {item.step}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition-transform group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1.5 text-xs font-semibold text-white">
                {item.label}
              </p>
              <p className="mt-0.5 text-[10px] leading-snug text-slate-200">
                {item.detail}
              </p>
            </button>
          ))}
        </div>
      </div>

      {/* Buscador del manual */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm print:hidden">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar en el manual (ej: Kanban, RUT, importar, Excel, PDF)..."
            className="h-8 pl-8 text-xs"
          />
        </div>
        <span className="text-[11px] text-slate-500">
          Mostrando <strong>{filteredTopics.length}</strong> de{" "}
          {GUIDE_TOPICS.length} secciones
        </span>
      </div>

      {/* Tarjetas por sección */}
      <div className="grid gap-4 md:grid-cols-2">
        {filteredTopics.map((topic) => {
          const Icon = topic.icon;
          return (
            <div
              key={topic.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white"
                      style={{ backgroundColor: topic.accent }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-bold text-[#0D1B2A]">
                          {topic.title}
                        </h3>
                        {topic.adminOnly && (
                          <Badge
                            variant="outline"
                            className="border-[#D99A55]/40 bg-amber-50 text-[9px] text-amber-800"
                          >
                            ADMIN
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {topic.subtitle}
                      </p>
                    </div>
                  </div>
                  {topic.section && (!topic.adminOnly || isAdmin) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigateSection(topic.section!)}
                      className="h-7 shrink-0 text-[11px] text-[#0F7E73] hover:bg-[#EBF7F5] print:hidden"
                    >
                      Abrir
                      <ArrowRight className="ml-1 h-3 w-3" />
                    </Button>
                  )}
                </div>

                <ul className="mt-3.5 space-y-2 text-xs text-slate-700">
                  {topic.steps.map((step, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#159F91]" />
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#159F91]/20 bg-[#EBF7F5]/60 p-2.5 text-[11px] text-[#0D1B2A]">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D99A55]" />
                <span>
                  <strong>Consejo:</strong> {topic.tip}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Preguntas frecuentes */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-[#159F91]" />
          <h3 className="text-sm font-bold text-[#0D1B2A]">
            Preguntas Frecuentes
          </h3>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {FAQ_ITEMS.map((item, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-slate-100 bg-slate-50/70 p-3"
            >
              <p className="text-xs font-semibold text-[#0D1B2A]">{item.q}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
