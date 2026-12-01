import type {
  FrpBalanceRow,
  FrpBootstrapData,
} from "@/types/frp";

export async function frpFetch<T>(
  moduleId: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("x-frp-module-id", moduleId);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || "Error al comunicarse con el módulo FRP.");
  }
  return data as T;
}

export function computeFrpBalance(
  data: FrpBootstrapData,
  selectedProyectoId: string
): FrpBalanceRow[] {
  const filterByProject = selectedProyectoId !== "ALL";

  const mpList = filterByProject
    ? data.proyectoMp.filter((m) => m.proyecto_id === selectedProyectoId)
    : data.proyectoMp;
  const proyList = filterByProject
    ? data.proyecciones.filter((p) => p.proyecto_id === selectedProyectoId)
    : data.proyecciones;
  const reqList = filterByProject
    ? data.requisiciones.filter(
        (r) =>
          r.proyecto_id === selectedProyectoId && r.estado !== "anulada"
      )
    : data.requisiciones.filter((r) => r.estado !== "anulada");
  const movList = filterByProject
    ? data.movimientos.filter((m) => m.proyecto_id === selectedProyectoId)
    : data.movimientos;

  return data.insumos.map((ins) => {
    const presupuestado = mpList
      .filter((m) => m.insumo_id === ins.id)
      .reduce((sum, m) => sum + m.cantidad_presupuestada, 0);
    const proyectado = proyList
      .filter((p) => p.insumo_id === ins.id)
      .reduce((sum, p) => sum + p.cantidad, 0);

    let solicitado = 0;
    let recibido = 0;
    for (const r of reqList) {
      for (const it of r.items) {
        if (it.insumo_id === ins.id) {
          solicitado += it.cantidad;
          recibido += it.cantidad_recibida;
        }
      }
    }

    const consumido = movList
      .filter((m) => m.insumo_id === ins.id && m.tipo === "consumo_mp")
      .reduce((sum, m) => sum + Math.abs(m.cantidad), 0);

    return {
      insumo_id: ins.id,
      codigo: ins.codigo,
      descripcion: ins.descripcion,
      categoria: ins.categoria,
      rubro: ins.rubro || ins.categoria,
      unidad: ins.unidad,
      presupuestado: Math.round(presupuestado * 100) / 100,
      proyectado: Math.round(proyectado * 100) / 100,
      solicitado: Math.round(solicitado * 100) / 100,
      recibido: Math.round(recibido * 100) / 100,
      consumido: Math.round(consumido * 100) / 100,
      stock_actual: ins.stock_actual,
      stock_minimo: ins.stock_minimo,
      saldo_por_pedir: Math.max(
        0,
        Math.round((presupuestado - solicitado) * 100) / 100
      ),
    };
  });
}

export function formatNum(n: number): string {
  return new Intl.NumberFormat("es-CL", {
    maximumFractionDigits: 1,
  }).format(Number.isFinite(n) ? n : 0);
}
