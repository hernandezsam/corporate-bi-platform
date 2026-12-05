export type FrpCategoriaInsumo =
  | "FIBRAS"
  | "RESINAS"
  | "PEROXIDOS"
  | "ACEROS"
  | "MADERAS"
  | "OTROS";

export type FrpTipoProyecto = "Obra" | "Planta" | "Servicio";

export type FrpEtapaProyecto =
  | "borrador"
  | "activado"
  | "planificado"
  | "en_ejecucion"
  | "por_cerrar"
  | "cerrado";

export type FrpEstadoComponente =
  | "Pendiente"
  | "En Fabricación"
  | "Retrasado"
  | "Finalizado";

export type FrpTipoHito = "fabricacion" | "despacho" | "ambos" | "general";

export type FrpEstadoRequisicion =
  | "borrador"
  | "emitida"
  | "parcial"
  | "recibida"
  | "anulada";

export type FrpTipoMovimiento =
  | "ingreso_mp"
  | "consumo_mp"
  | "despacho"
  | "ajuste_stock";

export type FrpEstadoMovimiento = "pendiente" | "en_transito" | "completado";

export interface FrpInsumo {
  id: string;
  organization_id: string;
  codigo: string;
  descripcion: string;
  unidad: string;
  categoria: FrpCategoriaInsumo;
  rubro: string;
  stock_actual: number;
  stock_minimo: number;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface FrpProyecto {
  id: string;
  organization_id: string;
  codigo: string;
  nombre: string;
  cliente: string;
  planta: string;
  tipo: FrpTipoProyecto;
  etapa: FrpEtapaProyecto;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  avance_pct: number;
  hh_presupuestadas: number;
  notas: string;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface FrpComponente {
  id: string;
  organization_id: string;
  proyecto_id: string;
  uid_externo: string | null;
  descripcion: string;
  cantidad: string;
  tipo_hito: FrpTipoHito;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  porcentaje: number;
  estado: FrpEstadoComponente;
  hh_estimadas: number;
  orden: number;
  notas: string;
  created_at: string;
  updated_at: string;
}

export interface FrpProyectoMp {
  id: string;
  organization_id: string;
  proyecto_id: string;
  insumo_id: string;
  cantidad_presupuestada: number;
  unidad: string;
  notas: string;
}

export interface FrpProyeccion {
  id: string;
  organization_id: string;
  proyecto_id: string;
  insumo_id: string;
  semana: string;
  cantidad: number;
  nota: string;
}

export interface FrpRequisicionItem {
  id: string;
  requisicion_id: string;
  insumo_id: string | null;
  descripcion: string;
  cantidad: number;
  cantidad_recibida: number;
  unidad: string;
}

export interface FrpRequisicion {
  id: string;
  organization_id: string;
  proyecto_id: string;
  folio: string;
  estado: FrpEstadoRequisicion;
  semana: string;
  fecha_emision: string;
  fecha_esperada: string | null;
  proveedor: string;
  observaciones: string;
  created_at: string;
  items: FrpRequisicionItem[];
}

export interface FrpMovimiento {
  id: string;
  organization_id: string;
  proyecto_id: string | null;
  insumo_id: string | null;
  tipo: FrpTipoMovimiento;
  estado: FrpEstadoMovimiento;
  fecha: string;
  documento_ref: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  destino: string;
  responsable: string;
  observaciones: string;
  created_at: string;
}

export interface FrpTrabajador {
  id: string;
  organization_id: string;
  nombre: string;
  rut: string;
  cargo: string;
  planta: string;
  activo: boolean;
}

export interface FrpHhDiaria {
  id: string;
  organization_id: string;
  fecha: string;
  proyecto_id: string;
  trabajador_id: string | null;
  trabajador_nombre: string;
  horas_normales: number;
  horas_extras: number;
  actividad: string;
  observaciones: string;
  created_at: string;
}

export interface FrpBalanceRow {
  insumo_id: string;
  codigo: string;
  descripcion: string;
  categoria: FrpCategoriaInsumo;
  rubro: string;
  unidad: string;
  presupuestado: number;
  proyectado: number;
  solicitado: number;
  recibido: number;
  consumido: number;
  stock_actual: number;
  stock_minimo: number;
  saldo_por_pedir: number;
}

export interface FrpIntranetUser {
  id: string;
  full_name: string;
  email: string;
  role: string;
  active: boolean;
}

export interface FrpHhPatron {
  lunes: number;
  martes: number;
  miercoles: number;
  jueves: number;
  viernes: number;
  sabado: number;
  domingo: number;
}

export interface FrpBootstrapData {
  organization: {
    id: string;
    name: string;
  };
  proyectos: FrpProyecto[];
  insumos: FrpInsumo[];
  componentes: FrpComponente[];
  proyectoMp: FrpProyectoMp[];
  proyecciones: FrpProyeccion[];
  requisiciones: FrpRequisicion[];
  movimientos: FrpMovimiento[];
  trabajadores: FrpTrabajador[];
  usuariosIntranet: FrpIntranetUser[];
  hhDiarias: FrpHhDiaria[];
  hhPatron: FrpHhPatron;
}

export const FRP_ETAPA_LABELS: Record<FrpEtapaProyecto, string> = {
  borrador: "Borrador",
  activado: "Activado",
  planificado: "Planificado",
  en_ejecucion: "En Ejecución",
  por_cerrar: "Por Cerrar",
  cerrado: "Cerrado",
};

export const FRP_CATEGORIA_LABELS: Record<FrpCategoriaInsumo, string> = {
  FIBRAS: "Fibras",
  RESINAS: "Resinas",
  PEROXIDOS: "Peróxidos",
  ACEROS: "Aceros",
  MADERAS: "Maderas",
  OTROS: "Otros",
};

export const FRP_ESTADO_REQ_LABELS: Record<FrpEstadoRequisicion, string> = {
  borrador: "Borrador",
  emitida: "Emitida",
  parcial: "Parcial",
  recibida: "Recibida",
  anulada: "Anulada",
};

export const FRP_TIPO_PROYECTO_LABELS: Record<FrpTipoProyecto, string> = {
  Obra: "Obra / Terreno",
  Planta: "Operación / Planta",
  Servicio: "Servicio / Proyecto",
};

export const FRP_RUBRO_SUGERIDOS: string[] = [
  "Materiales",
  "Insumos",
  "Equipos",
  "Repuestos",
  "Herramientas",
  "Consumibles",
  "Servicios",
  "Aceros",
  "Maderas",
  "Fibras",
  "Resinas",
  "Peróxidos",
  "Otros",
];

export const FRP_TIPO_MOV_LABELS: Record<FrpTipoMovimiento, string> = {
  ingreso_mp: "Ingreso Material",
  consumo_mp: "Consumo / Salida",
  despacho: "Despacho / Entrega",
  ajuste_stock: "Ajuste de Stock",
};
