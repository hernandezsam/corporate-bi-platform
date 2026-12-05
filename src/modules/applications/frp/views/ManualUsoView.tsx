"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  FileBarChart,
  FolderKanban,
  GanttChart,
  HelpCircle,
  LayoutDashboard,
  Lightbulb,
  Package,
  Printer,
  Search,
  ShoppingCart,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface ManualUsoViewProps {
  organizationName: string;
  onNavigate: (tab: string) => void;
}

interface GuideTopic {
  id: string;
  tab?: string;
  title: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
  accent: string;
  steps: string[];
  tip: string;
}

const QUICK_FLOW = [
  {
    step: 1,
    title: "Configura tu base",
    desc: "Carga una plantilla de materiales según tu rubro y ajusta tu patrón semanal de HH (Lun–Dom).",
  },
  {
    step: 2,
    title: "Crea proyectos",
    desc: "Registra código, cliente, sede/área, fechas y presupuesto de HH en Portafolio.",
  },
  {
    step: 3,
    title: "Planifica el Gantt",
    desc: "Agrega tareas o importa un cronograma MS Project (.xml) y actualiza el % de avance.",
  },
  {
    step: 4,
    title: "Materiales, OC y Stock",
    desc: "Presupuesta insumos, proyecta por semana, emite OC y controla ingresos/despachos.",
  },
  {
    step: 5,
    title: "Registra HH y Exporta",
    desc: "Carga la Grilla HH en % o en horas y descarga reportes Excel (7 hojas) o PDF.",
  },
];

const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: "dashboard",
    tab: "dashboard",
    title: "1. Dashboard Ejecutivo",
    subtitle: "KPIs globales, gráficos comparativos y alertas operativas",
    icon: LayoutDashboard,
    accent: "#0D1B2A",
    steps: [
      "Usa el selector superior «Todos los proyectos» para analizar la operación completa de tu empresa o filtrar un proyecto específico.",
      "En «Resumen Ejecutivo» revisa tus 6 indicadores clave: Proyectos activos, Avance promedio, Tareas retrasadas, OC abiertas, Alertas de stock bajo y HH ejecutadas vs presupuestadas.",
      "Haz clic en las tarjetas de alertas o en cualquier proyecto del portafolio para ir directo a su vista operativa.",
      "Cambia a la sub-pestaña «Materiales e Insumos» para revisar la tabla consolidada de presupuesto vs consumo y las fichas de materiales por proyecto.",
    ],
    tip: "El filtro de proyecto de la barra superior se mantiene activo al cambiar entre pestañas, facilitando revisar todo un proyecto de punta a punta.",
  },
  {
    id: "proyectos",
    tab: "proyectos",
    title: "2. Portafolio de Proyectos y Ficha 360°",
    subtitle: "Gestión de proyectos activos, cerrados y vista integral 360°",
    icon: FolderKanban,
    accent: "#159F91",
    steps: [
      "Haz clic en «Nuevo proyecto» e ingresa código único, nombre, cliente, sede/área, modalidad (Obra/Terreno, Operación/Planta o Servicio/Proyecto), etapa, fechas y HH presupuestadas.",
      "Alterna entre «Activos», «Cerrados» y «Tabla Maestra» según necesites vista de tarjetas o listado tabular completo.",
      "Presiona «Ficha 360°» en cualquier proyecto para abrir su panel consolidado con 5 pestañas internas: Resumen 360°, Cronograma, Materiales, Requisiciones y HH.",
      "Desde la Ficha 360° puedes presionar «Editar ficha» para actualizar etapa, fechas, notas o presupuesto en cualquier momento.",
    ],
    tip: "El avance físico del proyecto se recalcula automáticamente cada vez que actualizas el porcentaje de avance de sus tareas en el Cronograma Gantt.",
  },
  {
    id: "gantt",
    tab: "gantt",
    title: "3. Cronograma Gantt e Importación MS Project (.xml)",
    subtitle: "Panorama multi-proyecto, tareas detalladas y carga desde MS Project",
    icon: GanttChart,
    accent: "#0D1B2A",
    steps: [
      "Usa «Gantt General» para visualizar todos tus proyectos en paralelo y detectar solapamientos de carga; haz clic en cualquier proyecto para entrar a su «Gantt Detalle».",
      "Cambia la escala temporal entre «Día», «Semana» y «Mes» según el horizonte que necesites revisar.",
      "En «Gantt Detalle», agrega tareas manualmente o importa un archivo exportado desde Microsoft Project (Guardar como → XML) usando «Importar MS Project (.xml)».",
      "Antes de importar un XML, elige si deseas «Reemplazar tareas» actuales o «Fusionar (agregar)» a las existentes.",
      "Actualiza el % de avance directamente en el selector de cada fila; el estado (Pendiente, En Fabricación, Retrasado, Finalizado) y el avance del proyecto se actualizan solos.",
    ],
    tip: "No necesitas tener Java ni MS Project instalado en el servidor: la importación XML funciona directo desde tu navegador en segundos.",
  },
  {
    id: "materiales",
    tab: "materia-prima",
    title: "4. Materiales e Insumos (Multi-Industria)",
    subtitle: "Catálogo flexible por rubro, balance, matriz por proyecto y consolidada",
    icon: Package,
    accent: "#159F91",
    steps: [
      "En «Catálogo» puedes crear cualquier material, insumo, equipo, repuesto o servicio definiendo su código, rubro libre, unidad, stock inicial y stock mínimo.",
      "Si estás iniciando una empresa nueva, usa el selector «Cargar plantilla por rubro...» para poblar en 1 clic ejemplos de Construcción/Obras, Manufactura, Servicios/TI o Compuestos FRP.",
      "Edita el Stock Actual o Stock Mínimo directamente en las celdas del Catálogo (se guarda al salir del campo) o elimina ítems que no utilices.",
      "En «Balance y Presupuesto» asigna las cantidades presupuestadas por proyecto y controla automáticamente el Saldo por Pedir (Presupuestado − Solicitado).",
      "En «Matriz por Proyecto» proyecta el requerimiento por semana; «Matriz Consolidada» suma automáticamente todos los proyectos por semana para planificar compras globales.",
    ],
    tip: "El campo Rubro es abierto: puedes elegir uno sugerido o escribir tus propias categorías corporativas (por ejemplo: Eléctricos, Software, Ferretería).",
  },
  {
    id: "requisiciones",
    tab: "requisiciones",
    title: "5. Requisiciones / Órdenes de Compra (OC)",
    subtitle: "Solicitudes multi-ítem con ingreso automático a inventario",
    icon: ShoppingCart,
    accent: "#D99A55",
    steps: [
      "Haz clic en «Nueva requisición (OC)», selecciona el proyecto, verifica el folio autogenerado, indica proveedor y fecha esperada, y agrega tantas líneas como necesites.",
      "Puedes vincular cada línea a un ítem del catálogo o escribir un ítem libre (servicios o compras puntuales).",
      "Cuando llegue el pedido, presiona «Marcar recibida»: el sistema te preguntará si deseas sumar automáticamente las cantidades al Stock Actual y generar el movimiento de ingreso en Logística.",
      "Usa la sub-pestaña «Consolidado de Ítems» para ver el total solicitado, recibido y pendiente agrupado por material.",
    ],
    tip: "Las órdenes en estado «Anulada» se excluyen automáticamente del Balance de Materiales y del reporte Excel.",
  },
  {
    id: "logistica",
    tab: "logistica",
    title: "6. Logística y Stock",
    subtitle: "Despachos a terreno/cliente, bodega, consumos y cobertura crítica",
    icon: Truck,
    accent: "#0D1B2A",
    steps: [
      "«Panel Logística» agrupa tus proyectos en tarjetas mostrando despachos realizados, despachos en tránsito y último destino; desde ahí puedes programar nuevos despachos y marcarlos como entregados.",
      "Usa «Ingreso / Consumo MP» para registrar entradas a bodega, salidas a producción/proyecto o ajustes de inventario: el stock del catálogo se recalcula al instante.",
      "«Stock e Ingresos» muestra el estado visual de todo tu inventario resaltando en ámbar los ítems iguales o bajo su stock mínimo.",
      "«Consumos por Proyecto» acumula las salidas por proyecto/centro de costo, «Cobertura / Críticos» lista cualquier déficit frente a presupuesto o mínimo, y «Contraste por Rubro» consolida por categoría.",
    ],
    tip: "Registra siempre el número de guía o factura en «Guía / Factura» para mantener trazabilidad completa en las exportaciones Excel.",
  },
  {
    id: "hh",
    tab: "hh",
    title: "7. HH Diarias: Grilla en Porcentaje (%) o Horas (HH) y Patrón Semanal",
    subtitle: "Control ágil de dedicación diaria del equipo por proyecto",
    icon: Clock,
    accent: "#159F91",
    steps: [
      "Las HH se registran exclusivamente a nombre de usuarios autenticados activos de la intranet: al entrar a «Grilla HH» o «Lista diaria» el módulo toma automáticamente tu usuario activo.",
      "Los administradores (ADMIN / ORG_ADMIN) ven sus propias HH por defecto y cuentan con los botones rápidos «Mis HH» / «Todo el equipo» y el selector «Usuarios intranet» para revisar o cargar HH de otros usuarios activos de su empresa.",
      "Configura la jornada en «Patrón y jornada»: define cuántas horas corresponden al 100% de cada día (Lunes a Domingo), usa un preset rápido (44h L–J 9h / V 8h, 40h L–V 8h o 45h) y presiona «Guardar patrón semanal».",
      "En «Grilla HH», selecciona el rango Desde / Hasta, marca si deseas incluir fines de semana y elige el modo de ingreso: «Porcentaje (%)» o «Horas (HH)».",
      "En modo «Porcentaje (%)», escribe la distribución por proyecto en cada día (ej. 50% y 50% = 100%). El sistema convierte cada porcentaje a horas exactas según el patrón de ese día de la semana.",
      "Las cabeceras resaltan en ámbar cualquier día cuya suma difiera del 100% (o del patrón en horas). Al terminar, haz clic en «Guardar grilla» o descarga el rango con «CSV rango».",
    ],
    tip: "Si filtras la grilla por un solo proyecto antes de guardar, tus cambios afectan únicamente a ese proyecto sin borrar jamás las HH cargadas en otros proyectos del mismo trabajador.",
  },
  {
    id: "informes",
    tab: "informes",
    title: "8. Informes y Exportación (Excel 7 hojas y PDF)",
    subtitle: "Reportes listos para gerencia y seguimiento semanal",
    icon: FileBarChart,
    accent: "#0D1B2A",
    steps: [
      "En «Informes y Exportación» revisa vistas consolidadas de Materiales, Cronograma Resumen, Requisiciones y HH (incluyendo desviación frente a HH presupuestadas).",
      "Presiona «Excel» (en la cabecera superior o dentro de Informes) para descargar un libro .xlsx profesional con 7 hojas: Resumen, Proyectos, Cronograma Gantt, Balance Materiales, Requisiciones, Logística y Stock, y HH Diarias.",
      "Presiona «PDF» para abrir la vista limpia de impresión y guardar como documento PDF (el menú lateral y los controles se ocultan automáticamente).",
    ],
    tip: "Si tienes un proyecto seleccionado en el filtro global superior, el archivo Excel se generará filtrado exclusivamente para ese proyecto.",
  },
  {
    id: "multiempresa",
    title: "9. Uso en Múltiples Empresas y Aislamiento de Datos",
    subtitle: "Cómo habilitar este módulo para otras empresas de la intranet",
    icon: Building2,
    accent: "#D99A55",
    steps: [
      "Cada instancia de «Gestión de Proyectos y Operaciones» pertenece exclusivamente a una empresa y todos sus registros (proyectos, Gantt, materiales, OC, stock, HH y patrón semanal) están aislados en PostgreSQL mediante Row Level Security (RLS).",
      "Si eres Administrador (ADMIN) y quieres habilitar este mismo módulo para otra empresa cliente, ve al Dashboard o a Administración → Módulos y haz clic en «Copiar módulo a otra empresa».",
      "La empresa destino recibirá su propia instancia limpia lista para configurar su rubro, plantilla de materiales, equipo y patrón semanal sin ver jamás datos de otra empresa.",
    ],
    tip: "Los administradores globales pueden cambiar la empresa activa en el Dashboard de la intranet para revisar el estado de cada empresa de forma independiente.",
  },
];

const FAQ_ITEMS = [
  {
    q: "¿Si ingreso la Grilla HH en Porcentaje (%), cómo se calculan las horas en los gráficos y en el Excel?",
    a: "Cada porcentaje se multiplica automáticamente por el patrón configurado para ese día de la semana (por ejemplo, 50% un lunes de 9h = 4.5 HH; 50% un viernes de 8h = 4.0 HH). En base de datos y reportes siempre se consolidan las horas exactas, y puedes alternar entre % y HH cuando quieras.",
  },
  {
    q: "¿Por qué una celda del sábado o domingo aparece bloqueada en modo Porcentaje (%)?",
    a: "Cuando un día tiene patrón 0h (por defecto sábado y domingo), no existe base para calcular porcentaje. Para cargar horas en fin de semana, cambia el modo a «Horas (HH)», usa la fila «+ Horas extras (HH)», o define horas normales para ese día en «Patrón y jornada».",
  },
  {
    q: "¿Puedo usar este módulo para una empresa de servicios, TI o construcción sin tener materiales FRP?",
    a: "Sí. El catálogo usa rubros libres (Materiales, Insumos, Equipos, Servicios, etc.) y trae plantillas opcionales por industria. Puedes eliminar los ítems que no utilices desde Materiales e Insumos → Catálogo.",
  },
  {
    q: "¿Qué archivo debo subir para importar desde Microsoft Project?",
    a: "En Microsoft Project ve a Archivo → Guardar como y selecciona el formato «XML (*.xml)». Luego súbelo desde Cronograma Gantt → Importar MS Project (.xml). El sistema extrae automáticamente las tareas hoja, fechas, % de avance y HH estimadas.",
  },
];

export function ManualUsoView({
  organizationName,
  onNavigate,
}: ManualUsoViewProps) {
  const [search, setSearch] = useState("");

  const filteredTopics = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return GUIDE_TOPICS;
    return GUIDE_TOPICS.filter(
      (t) =>
        t.title.toLowerCase().includes(term) ||
        t.subtitle.toLowerCase().includes(term) ||
        t.tip.toLowerCase().includes(term) ||
        t.steps.some((s) => s.toLowerCase().includes(term))
    );
  }, [search]);

  const filteredFaqs = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return FAQ_ITEMS;
    return FAQ_ITEMS.filter(
      (f) =>
        f.q.toLowerCase().includes(term) || f.a.toLowerCase().includes(term)
    );
  }, [search]);

  return (
    <div className="space-y-6">
      {/* Banner principal con alto contraste explícito */}
      <div
        className="rounded-2xl p-6 shadow-sm"
        style={{
          background: "linear-gradient(135deg, #0D1B2A 0%, #16324A 100%)",
          color: "#FFFFFF",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold text-[#5EEAD4]">
              <BookOpen className="h-3.5 w-3.5" />
              Guía práctica de uso · {organizationName}
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Manual de Usuario — Gestión de Proyectos y Operaciones
            </h2>
            <p className="text-sm leading-relaxed text-slate-200">
              Aprende paso a paso cómo planificar proyectos, controlar el
              cronograma Gantt, gestionar materiales, requisiciones y stock, y
              registrar las HH diarias de tu equipo en porcentaje (%) o en
              horas.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white print:hidden"
          >
            <Printer className="h-4 w-4" />
            Imprimir / Guardar PDF
          </Button>
        </div>

        {/* Flujo recomendado en 5 pasos */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {QUICK_FLOW.map((item) => (
            <div
              key={item.step}
              className="rounded-xl border border-white/15 bg-white/10 p-3.5"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#159F91] text-xs font-bold text-white">
                  {item.step}
                </span>
                <span className="text-xs font-bold text-white">
                  {item.title}
                </span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-200">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Buscador interno del manual */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-3.5 print:hidden">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Buscar en el manual (ej. porcentaje, Gantt, XML, stock, OC, patrón)..."
            className="pl-9 text-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span className="text-xs text-slate-500">
          Mostrando <strong>{filteredTopics.length}</strong> de{" "}
          {GUIDE_TOPICS.length} secciones
        </span>
      </div>

      {/* Secciones del manual */}
      <div className="grid gap-4 lg:grid-cols-2">
        {filteredTopics.map((topic) => {
          const Icon = topic.icon;
          return (
            <div
              key={topic.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm"
            >
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
                      style={{ backgroundColor: topic.accent }}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-[#0D1B2A]">
                        {topic.title}
                      </h3>
                      <p className="text-xs text-slate-500">{topic.subtitle}</p>
                    </div>
                  </div>
                  {topic.tab && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate(topic.tab!)}
                      className="h-7 shrink-0 text-[11px] print:hidden"
                    >
                      Ir
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  )}
                </div>

                <ul className="space-y-2 text-xs leading-relaxed text-slate-700">
                  {topic.steps.map((step, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#159F91]" />
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#159F91]/25 bg-[#EBF7F5]/65 px-3 py-2 text-[11px] text-[#0D1B2A]">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F7E73]" />
                <span>
                  <strong>Tip:</strong> {topic.tip}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {filteredTopics.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-10 text-center text-sm text-slate-500">
          No se encontraron secciones para &quot;{search}&quot;.
        </div>
      )}

      {/* Preguntas frecuentes */}
      {filteredFaqs.length > 0 && (
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-[#159F91]" />
            <h3 className="text-base font-bold text-[#0D1B2A]">
              Preguntas Frecuentes
            </h3>
            <Badge variant="outline" className="text-[10px]">
              {filteredFaqs.length} respuestas
            </Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {filteredFaqs.map((faq, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-1.5"
              >
                <p className="text-xs font-bold text-[#0D1B2A]">{faq.q}</p>
                <p className="text-xs leading-relaxed text-slate-600">
                  {faq.a}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
