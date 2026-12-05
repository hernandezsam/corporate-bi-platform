import type { RegisteredAppMeta } from "@/types/modules";

/**
 * Metadatos seguros de servidor para aplicaciones nativas registradas.
 * Al agregar una nueva aplicación React independiente en src/modules/applications/,
 * regístrela aquí y en src/modules/registry.ts.
 */
export const REGISTERED_APPS_META: RegisteredAppMeta[] = [
  {
    key: "findex-crm",
    label: "Findex CRM",
    description:
      "Sistema integral de gestión comercial y relaciones con clientes: prospectos, empresas 360°, contactos, pipeline Kanban, calendario, actividades, tareas y reportes.",
    moduleType: "APP",
    defaultIcon: "BriefcaseBusiness",
    defaultCategory: "Gestión Comercial",
    version: "1.0.0",
  },
  {
    key: "sg-frp",
    label: "Gestión de Proyectos y Operaciones",
    description:
      "Plataforma integral multi-industria: portafolio y ficha 360°, cronograma Gantt (con importación MS Project XML), materiales/insumos y balance semanal, requisiciones OC, logística/stock, grilla HH (horas o %) y exportación Excel/PDF.",
    moduleType: "APP",
    defaultIcon: "Layers",
    defaultCategory: "Operaciones y Proyectos",
    version: "1.1.0",
  },
  {
    key: "jumpseller-erp",
    label: "JUMPSELLER – Gestión Integral",
    description:
      "Plataforma corporativa conectada con Jumpseller para administrar catálogo por variante/SKU, inventario físico/disponible/reservado/bloqueado, lotes con vencimiento FEFO, compras, pedidos, alertas y reportes.",
    moduleType: "APP",
    defaultIcon: "Store",
    defaultCategory: "Operaciones y E-Commerce",
    version: "0.2.0",
  },
  {
    key: "margin-simulator",
    label: "Simulador de Margen y Punto de Equilibrio",
    description:
      "Aplicación interactiva para simular escenarios de ingresos, costos directos, gastos fijos y punto de equilibrio por proyecto.",
    moduleType: "APP",
    defaultIcon: "TrendingUp",
    defaultCategory: "Finanzas",
    version: "1.0.0",
  },
  {
    key: "uf-iva-tool",
    label: "Calculadora Financiera (UF / IVA / Margen)",
    description:
      "Herramienta rápida de conversión UF ↔ CLP, cálculo neto/bruto con IVA 19 % y comparativo de margen sobre venta versus markup.",
    moduleType: "TOOL",
    defaultIcon: "Activity",
    defaultCategory: "Finanzas",
    version: "1.0.0",
  },
];

export const REGISTERED_APP_KEYS = new Set(
  REGISTERED_APPS_META.map((item) => item.key)
);

export function getRegisteredAppMeta(
  key: string | null | undefined
): RegisteredAppMeta | undefined {
  if (!key) return undefined;
  return REGISTERED_APPS_META.find((item) => item.key === key);
}
