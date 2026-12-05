export type JumpsellerRole =
  | "admin"
  | "inventory_manager"
  | "purchasing"
  | "sales_ops"
  | "management";

export const JUMPSELLER_ROLE_LABELS: Record<JumpsellerRole, string> = {
  admin: "Administrador",
  inventory_manager: "Encargado de inventario",
  purchasing: "Compras",
  sales_ops: "Ventas / Operaciones",
  management: "Gerencia (Solo lectura)",
};

export const JUMPSELLER_ROLE_DESCRIPTIONS: Record<JumpsellerRole, string> = {
  admin:
    "Acceso total: configuración API, gestión de roles, catálogo, ajustes de inventario y auditoría.",
  inventory_manager:
    "Catálogo, sincronización, ingresos, salidas, lotes, vencimientos, conteos físicos y ajustes autorizados.",
  purchasing:
    "Gestión de proveedores, órdenes de compra internas y recepciones de mercadería.",
  sales_ops:
    "Consulta de pedidos sincronizados, preparación de despachos y asignación FEFO de lotes.",
  management:
    "Acceso ejecutivo de solo lectura a dashboard, catálogo, indicadores y reportes.",
};

export type JumpsellerSyncMode = "read_only" | "intranet_authoritative";
export type JumpsellerConnectionStatus = "untested" | "connected" | "error";

export interface JumpsellerStore {
  id: string;
  organization_id: string;
  store_code: string;
  store_name: string;
  store_url: string;
  currency: string;
  sync_mode: JumpsellerSyncMode;
  multi_location_enabled: boolean;
  credentials_source: "env" | "vault" | "store_encrypted";
  last_products_sync_at: string | null;
  last_orders_sync_at: string | null;
  last_connection_check_at: string | null;
  last_connection_status: JumpsellerConnectionStatus;
  last_connection_message: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InventorySettings {
  id: string;
  organization_id: string;
  expiration_alert_days: number[];
  default_min_stock: number;
  allow_negative_stock: boolean;
  fefo_strict: boolean;
  stock_diff_alert_threshold: number;
  notify_email: boolean;
  notify_whatsapp: boolean;
  notification_recipients: string[];
  updated_at: string;
}

export interface InventoryLocation {
  id: string;
  organization_id: string;
  store_id: string;
  jumpseller_location_id: number | null;
  code: string;
  name: string;
  is_default: boolean;
  active: boolean;
}

export interface InventoryBalance {
  id: string;
  organization_id: string;
  variant_id: string;
  location_id: string;
  location_name?: string;
  location_code?: string;
  physical_qty: number;
  reserved_qty: number;
  blocked_qty: number;
  available_qty: number;
  published_qty: number;
  stock_diff: number;
  last_reconciled_at: string | null;
}

export interface JumpsellerVariant {
  id: string;
  organization_id: string;
  store_id: string;
  product_id: string;
  jumpseller_variant_id: number | null;
  is_default: boolean;
  sku: string;
  barcode: string;
  option_summary: string;
  options_json: { id?: number; name: string; value: string }[];
  price: number;
  compare_at_price: number | null;
  cost: number | null;
  published_stock: number;
  stock_unlimited: boolean;
  min_stock: number;
  track_lots: boolean;
  active: boolean;
  synced_at: string;
  balances?: InventoryBalance[];
  totals?: {
    physical_qty: number;
    reserved_qty: number;
    blocked_qty: number;
    available_qty: number;
    published_qty: number;
    stock_diff: number;
  };
}

export interface JumpsellerProduct {
  id: string;
  organization_id: string;
  store_id: string;
  jumpseller_product_id: number;
  name: string;
  description: string;
  permalink: string;
  sku: string;
  category_name: string;
  categories_json: { id?: number; name: string }[];
  brand: string;
  image_url: string | null;
  images_json: { id?: number; url: string; position?: number }[];
  price: number;
  compare_at_price: number | null;
  cost: number | null;
  status: string;
  stock_unlimited: boolean;
  published_stock: number;
  has_variants: boolean;
  synced_at: string;
  updated_at: string;
}

export interface JumpsellerProductWithVariants extends JumpsellerProduct {
  variants: JumpsellerVariant[];
  summary: {
    variants_count: number;
    physical_qty: number;
    reserved_qty: number;
    blocked_qty: number;
    available_qty: number;
    published_qty: number;
    stock_diff: number;
    has_low_stock: boolean;
    has_out_of_stock: boolean;
  };
}

export interface JumpsellerSyncLog {
  id: string;
  organization_id: string;
  store_id: string;
  sync_type: "connection_test" | "products" | "orders" | "reconcile" | "stock_push";
  trigger_source: "manual" | "webhook" | "scheduled";
  status: "running" | "success" | "partial" | "error";
  items_processed: number;
  items_failed: number;
  error_message: string;
  details: Record<string, unknown>;
  triggered_by: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface JumpsellerRoleMember {
  user_id: string;
  full_name: string;
  email: string;
  intranet_role: string;
  jumpseller_role: JumpsellerRole;
  is_inherited_admin: boolean;
}

export interface JumpsellerCredentialsStatus {
  configured: boolean;
  source: "store_encrypted" | "env" | "none";
  login_hint: string | null;
  hooks_token_configured: boolean;
  updated_at: string | null;
}

export interface JumpsellerBootstrapData {
  organization: {
    id: string;
    name: string;
  };
  currentUser: {
    id: string;
    full_name: string;
    email: string;
    role: JumpsellerRole;
    permissions: {
      canManageConfig: boolean;
      canSyncCatalog: boolean;
      canManageInventory: boolean;
      canManagePurchasing: boolean;
      canManageOrders: boolean;
    };
  };
  credentialsConfigured: boolean;
  hooksTokenConfigured: boolean;
  credentialsStatus: JumpsellerCredentialsStatus;
  store: JumpsellerStore;
  settings: InventorySettings;
  locations: InventoryLocation[];
  kpis: {
    products_total: number;
    products_active: number;
    variants_total: number;
    physical_stock_total: number;
    available_stock_total: number;
    reserved_stock_total: number;
    blocked_stock_total: number;
    published_stock_total: number;
    out_of_stock_variants: number;
    low_stock_variants: number;
    stock_diff_variants: number;
    inventory_value_cost: number;
    inventory_value_sale: number;
    expiring_soon_lots: number;
    expired_lots: number;
    open_alerts_count: number;
    movements_30d_count: number;
    expiring_value_at_risk: number;
    pending_orders_count: number;
    pending_purchases_count: number;
    overdue_invoices_count: number;
    unpaid_invoices_balance: number;
  };
  categories: string[];
  recentSyncLogs: JumpsellerSyncLog[];
  roleMembers?: JumpsellerRoleMember[];
}

export interface JumpsellerConnectionTestResult {
  ok: boolean;
  checked_at: string;
  store?: {
    code: string;
    name: string;
    url: string;
    currency: string;
  };
  counts?: {
    products: number | null;
    orders: number | null;
  };
  locations?: {
    supported: boolean;
    count: number;
    items: { id: number; name: string }[];
  };
  error?: string;
}

// ==============================================================================
// FASE 3: INVENTARIO, LOTES FEFO, KARDEX INMUTABLE Y ALERTAS
// ==============================================================================

export type InventoryLotStatus =
  | "available"
  | "expiring_soon"
  | "expired"
  | "depleted"
  | "blocked"
  | "quarantine";

export const LOT_STATUS_LABELS: Record<InventoryLotStatus, string> = {
  available: "Disponible",
  expiring_soon: "Próximo a vencer",
  expired: "Vencido",
  depleted: "Agotado",
  blocked: "Bloqueado",
  quarantine: "En cuarentena",
};

export type InventoryMovementType =
  | "inbound"
  | "outbound"
  | "adjustment_pos"
  | "adjustment_neg"
  | "shrinkage"
  | "damage"
  | "return_in"
  | "transfer_in"
  | "transfer_out"
  | "physical_count"
  | "order_fulfillment"
  | "order_restock"
  | "lot_block"
  | "lot_unblock";

export const MOVEMENT_TYPE_LABELS: Record<InventoryMovementType, string> = {
  inbound: "Ingreso",
  outbound: "Salida / Despacho",
  adjustment_pos: "Ajuste (+)",
  adjustment_neg: "Ajuste (−)",
  shrinkage: "Merma",
  damage: "Producto dañado",
  return_in: "Devolución",
  transfer_in: "Transferencia entrada",
  transfer_out: "Transferencia salida",
  physical_count: "Conteo físico",
  order_fulfillment: "Despacho pedido",
  order_restock: "Restitución pedido",
  lot_block: "Bloqueo / Cuarentena",
  lot_unblock: "Liberación lote",
};

export type InventoryAlertType =
  | "low_stock"
  | "out_of_stock"
  | "lot_expiring"
  | "lot_expired"
  | "stock_diff"
  | "pending_order"
  | "pending_receipt"
  | "sync_error"
  | "irregular_movement"
  | "invoice_due_soon"
  | "invoice_overdue";

export const ALERT_TYPE_LABELS: Record<InventoryAlertType, string> = {
  low_stock: "Stock bajo mínimo",
  out_of_stock: "Producto agotado",
  lot_expiring: "Lote próximo a vencer",
  lot_expired: "Lote vencido",
  stock_diff: "Diferencia Físico vs Jumpseller",
  pending_order: "Pedido pendiente",
  pending_receipt: "Recepción pendiente",
  sync_error: "Error sincronización",
  irregular_movement: "Movimiento irregular",
  invoice_due_soon: "Factura próxima a vencer",
  invoice_overdue: "Factura vencida",
};

export interface InventoryLotItem {
  id: string;
  organization_id: string;
  variant_id: string;
  location_id: string;
  product_id: string;
  product_name: string;
  variant_sku: string;
  variant_option: string;
  location_name: string;
  lot_code: string;
  received_date: string;
  manufactured_date: string | null;
  expiration_date: string | null;
  days_to_expiry: number | null;
  received_qty: number;
  available_qty: number;
  reserved_qty: number;
  blocked_qty: number;
  unit_cost: number | null;
  risk_value: number;
  supplier_name: string;
  purchase_document_ref: string;
  manual_status: "blocked" | "quarantine" | null;
  status: InventoryLotStatus;
  created_by_name: string;
  notes: string;
  created_at: string;
}

export interface InventoryMovementItem {
  id: string;
  organization_id: string;
  variant_id: string;
  location_id: string;
  lot_id: string | null;
  lot_code: string | null;
  product_id: string;
  product_name: string;
  variant_sku: string;
  variant_option: string;
  location_name: string;
  movement_type: InventoryMovementType;
  quantity: number;
  signed_delta: number;
  previous_stock: number;
  new_stock: number;
  unit_cost: number | null;
  reason: string;
  reference_type: string;
  reference_id: string;
  reference_document: string;
  supplier_name: string;
  created_by_name: string;
  notes: string;
  created_at: string;
}

export interface InventoryStockRow {
  variant_id: string;
  product_id: string;
  product_name: string;
  category_name: string;
  variant_sku: string;
  variant_option: string;
  location_id: string;
  location_name: string;
  price: number;
  cost: number | null;
  min_stock: number;
  track_lots: boolean;
  physical_qty: number;
  reserved_qty: number;
  blocked_qty: number;
  available_qty: number;
  published_qty: number;
  stock_diff: number;
  next_expiration_date: string | null;
  active_lots_count: number;
}

export interface FefoSuggestionItem {
  lot_id: string;
  lot_code: string;
  location_name: string;
  expiration_date: string | null;
  days_to_expiry: number | null;
  available_qty: number;
  suggested_take: number;
  status: InventoryLotStatus;
}

export interface InventoryAlertItem {
  id: string;
  organization_id: string;
  alert_type: InventoryAlertType;
  severity: "info" | "warning" | "critical";
  variant_id: string | null;
  location_id: string | null;
  lot_id: string | null;
  title: string;
  message: string;
  status: "open" | "acknowledged" | "resolved";
  created_at: string;
  updated_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
}

// ==============================================================================
// FASE 4: PEDIDOS, RESERVAS, ASIGNACIÓN FEFO Y WEBHOOKS HMAC SHA-256
// ==============================================================================

export type OrderPreparationStatus =
  | "pending"
  | "reserved"
  | "allocated"
  | "dispatched"
  | "canceled";

export const PREPARATION_STATUS_LABELS: Record<OrderPreparationStatus, string> = {
  pending: "Pendiente preparación",
  reserved: "Reserva parcial",
  allocated: "Lotes FEFO asignados",
  dispatched: "Despachado",
  canceled: "Cancelado / Restituido",
};

export interface SalesOrderItemRow {
  id: string;
  sales_order_id: string;
  variant_id: string | null;
  jumpseller_product_id: number | null;
  jumpseller_variant_id: number | null;
  sku: string;
  product_name: string;
  variant_option: string;
  quantity: number;
  unit_price: number;
  reserved_qty: number;
  allocated_qty: number;
  dispatched_qty: number;
}

export interface SalesOrderLotAllocationRow {
  id: string;
  sales_order_id: string;
  sales_order_item_id: string;
  variant_id: string;
  location_id: string;
  location_name: string;
  lot_id: string;
  lot_code: string;
  expiration_date: string | null;
  sku: string;
  product_name: string;
  quantity: number;
  status: "allocated" | "dispatched" | "restocked";
  dispatched_at: string | null;
  restocked_at: string | null;
  created_at: string;
}

export interface SalesOrderSummary {
  id: string;
  organization_id: string;
  store_id: string;
  jumpseller_order_id: number;
  order_number: string;
  order_date: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  payment_status: string;
  status_enum: string;
  preparation_status: OrderPreparationStatus;
  fulfillment_status: string;
  shipping_status: string;
  shipping_method_name: string;
  shipping_price: number;
  subtotal: number;
  total_amount: number;
  currency: string;
  stock_reconciled: boolean;
  restock_processed: boolean;
  items_count: number;
  units_total: number;
  units_allocated: number;
  units_dispatched: number;
  synced_at: string;
}

export interface SalesOrderDetail extends SalesOrderSummary {
  shipping_address: Record<string, unknown>;
  items: SalesOrderItemRow[];
  allocations: SalesOrderLotAllocationRow[];
}

export interface JumpsellerWebhookEventItem {
  id: string;
  delivery_id: string;
  event_name: string;
  resource_id: string;
  hmac_verified: boolean;
  status: "received" | "processed" | "ignored_duplicate" | "failed";
  error_message: string;
  received_at: string;
  processed_at: string | null;
}

export interface ProductRelatedOrderRow {
  sales_order_id: string;
  order_number: string;
  order_date: string;
  customer_name: string;
  status_enum: string;
  preparation_status: OrderPreparationStatus;
  currency: string;
  variant_sku: string;
  variant_option: string;
  quantity: number;
  unit_price: number;
  allocated_qty: number;
  dispatched_qty: number;
  lot_codes: string[];
}

// ==============================================================================
// FASE 5: PROVEEDORES, COMPRAS, RECEPCIONES, DASHBOARD ANALÍTICO Y 14 REPORTES
// ==============================================================================

export interface SupplierItem {
  id: string;
  organization_id: string;
  tax_id: string;
  name: string;
  contact_name: string;
  email: string;
  phone: string;
  address: string;
  payment_terms: string;
  notes: string;
  active: boolean;
  orders_count: number;
  total_purchased: number;
  created_at: string;
}

export type PurchaseOrderStatus =
  | "draft"
  | "sent"
  | "partial"
  | "received"
  | "canceled";

export const PURCHASE_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  draft: "Borrador",
  sent: "Enviada",
  partial: "Recepción parcial",
  received: "Recibida completa",
  canceled: "Anulada",
};

export interface PurchaseOrderItemRow {
  id: string;
  purchase_order_id: string;
  variant_id: string;
  sku: string;
  product_name: string;
  variant_option: string;
  ordered_qty: number;
  received_qty: number;
  pending_qty: number;
  unit_cost: number;
  line_total: number;
  notes: string;
}

export interface PurchaseReceiptItemRow {
  id: string;
  purchase_receipt_id: string;
  purchase_order_item_id: string;
  variant_id: string;
  sku: string;
  product_name: string;
  lot_id: string | null;
  lot_code: string;
  manufactured_date: string | null;
  expiration_date: string | null;
  received_qty: number;
  unit_cost: number;
}

export interface PurchaseReceiptRow {
  id: string;
  purchase_order_id: string;
  supplier_name: string;
  location_name: string;
  receipt_number: string;
  document_type: "factura" | "guia" | "boleta" | "otro";
  document_number: string;
  document_storage_path: string;
  document_file_name: string;
  document_mime_type: string;
  document_file_size: number;
  notes: string;
  received_at: string;
  items: PurchaseReceiptItemRow[];
}

export interface PurchaseOrderSummary {
  id: string;
  organization_id: string;
  supplier_id: string;
  supplier_name: string;
  location_id: string;
  location_name: string;
  po_number: string;
  status: PurchaseOrderStatus;
  order_date: string;
  expected_date: string | null;
  currency: string;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  notes: string;
  items_count: number;
  ordered_units: number;
  received_units: number;
  receipts_count: number;
  created_at: string;
}

export interface PurchaseOrderDetail extends PurchaseOrderSummary {
  items: PurchaseOrderItemRow[];
  receipts: PurchaseReceiptRow[];
}

export interface DashboardAnalyticsData {
  filters: {
    from: string;
    to: string;
    category: string;
    search: string;
    status: string;
  };
  summary: {
    filtered_products: number;
    filtered_variants: number;
    physical_total: number;
    available_total: number;
    reserved_total: number;
    blocked_total: number;
    published_total: number;
    out_of_stock: number;
    low_stock: number;
    expiring_soon_lots: number;
    expired_lots: number;
    inventory_value_cost: number;
    inventory_value_sale: number;
    movements_in_period: number;
    pending_purchases: number;
    pending_orders: number;
  };
  charts: {
    inventoryEvolution: { date: string; stock: number; inbound: number; outbound: number }[];
    inVsOut: { date: string; entradas: number; salidas: number }[];
    topRotation: { name: string; sku: string; unidades: number; stock: number }[];
    lowRotation: { name: string; sku: string; unidades: number; stock: number }[];
    categoryDistribution: { category: string; unidades: number; productos: number }[];
    categoryValuation: { category: string; costo: number; venta: number }[];
    expiringBuckets: { bucket: string; lotes: number; unidades: number; valor: number }[];
    shrinkageEvolution: { date: string; mermas: number; danados: number; valor: number }[];
  };
}

export type JumpsellerReportKey =
  | "inventory_master"
  | "inventory_valuation"
  | "low_and_out_of_stock"
  | "stock_diff_jumpseller"
  | "kardex_movements"
  | "lots_expiring"
  | "lots_expired_blocked"
  | "shrinkage_and_damages"
  | "product_rotation"
  | "sales_by_product"
  | "orders_fulfillment"
  | "purchases_orders"
  | "purchase_receipts_lots"
  | "suppliers_directory"
  | "supplier_invoices_ap";

export interface JumpsellerReportDefinition {
  key: JumpsellerReportKey;
  title: string;
  category: "Inventario" | "Lotes y Mermas" | "Ventas y Pedidos" | "Compras y Proveedores";
  description: string;
}

export const JUMPSELLER_REPORTS_CATALOG: JumpsellerReportDefinition[] = [
  {
    key: "inventory_master",
    title: "1. Maestro de inventario por SKU y ubicación",
    category: "Inventario",
    description:
      "Stock físico, reservado, bloqueado, disponible, publicado en Jumpseller y diferencia actual.",
  },
  {
    key: "inventory_valuation",
    title: "2. Inventario valorizado (costo y venta)",
    category: "Inventario",
    description:
      "Valorización financiera por producto, variante y categoría al costo unitario y precio de venta.",
  },
  {
    key: "low_and_out_of_stock",
    title: "3. Productos sin stock y bajo stock mínimo",
    category: "Inventario",
    description:
      "SKUs críticos agotados o bajo umbral mínimo con déficit sugerido para reposición.",
  },
  {
    key: "stock_diff_jumpseller",
    title: "4. Diferencias Intranet vs Jumpseller",
    category: "Inventario",
    description:
      "Reconciliación detallada de brechas entre stock disponible corporativo y stock publicado online.",
  },
  {
    key: "kardex_movements",
    title: "5. Kardex histórico de movimientos",
    category: "Inventario",
    description:
      "Libro mayor inmutable de entradas, salidas, ajustes, transferencias, mermas y despachos.",
  },
  {
    key: "lots_expiring",
    title: "6. Lotes próximos a vencer (FEFO) y valor en riesgo",
    category: "Lotes y Mermas",
    description:
      "Lotes activos ordenados por fecha de vencimiento más próxima, días restantes y valor económico.",
  },
  {
    key: "lots_expired_blocked",
    title: "7. Lotes vencidos, bloqueados y en cuarentena",
    category: "Lotes y Mermas",
    description:
      "Control de unidades restringidas no aptas para la venta y trazabilidad de proveedor.",
  },
  {
    key: "shrinkage_and_damages",
    title: "8. Mermas, productos dañados y ajustes negativos",
    category: "Lotes y Mermas",
    description:
      "Detalle de pérdidas operacionales, cantidades afectadas, motivos y costo estimado.",
  },
  {
    key: "product_rotation",
    title: "9. Rotación de productos (mayor y menor movimiento)",
    category: "Ventas y Pedidos",
    description:
      "Unidades salidas/despachadas en el período versus existencias actuales e índice de rotación.",
  },
  {
    key: "sales_by_product",
    title: "10. Ventas por producto y variante",
    category: "Ventas y Pedidos",
    description:
      "Resumen comercial de unidades vendidas, pedidos vinculados e ingresos generados por SKU.",
  },
  {
    key: "orders_fulfillment",
    title: "11. Pedidos, preparación FEFO y cumplimiento",
    category: "Ventas y Pedidos",
    description:
      "Listado de pedidos Jumpseller, estado de pago, preparación, despacho y restituciones.",
  },
  {
    key: "purchases_orders",
    title: "12. Órdenes de compra y abastecimiento",
    category: "Compras y Proveedores",
    description:
      "Control de órdenes emitidas, fechas estimadas, avance recibido vs solicitado y montos.",
  },
  {
    key: "purchase_receipts_lots",
    title: "13. Recepciones de mercadería y lotes generados",
    category: "Compras y Proveedores",
    description:
      "Documentos de compra (facturas/guías), bodegas de recepción y lotes creados automáticamente.",
  },
  {
    key: "suppliers_directory",
    title: "14. Directorio y volumen por proveedor",
    category: "Compras y Proveedores",
    description:
      "Maestro de proveedores, condiciones de pago, cantidad de órdenes y monto total comprado.",
  },
  {
    key: "supplier_invoices_ap",
    title: "15. Facturas de proveedores y control de pagos por vencimiento",
    category: "Compras y Proveedores",
    description:
      "Cuentas por pagar por factura, fecha de vencimiento, días restantes/mora, abonos y saldo pendiente.",
  },
];

// ==============================================================================
// FASE 6: FACTURAS DE PROVEEDORES, PAGOS, ESCRITURA CONTROLADA Y DIAGNÓSTICO
// ==============================================================================

export type SupplierInvoicePaymentStatus =
  | "pending"
  | "partial"
  | "paid"
  | "overdue"
  | "canceled";

export const INVOICE_STATUS_LABELS: Record<
  SupplierInvoicePaymentStatus,
  string
> = {
  pending: "Pendiente de pago",
  partial: "Abono parcial",
  paid: "Pagada",
  overdue: "Vencida",
  canceled: "Anulada",
};

export interface SupplierInvoiceItemRow {
  id: string;
  invoice_id: string;
  variant_id: string | null;
  sku: string;
  product_name: string;
  variant_option: string;
  quantity: number;
  unit_cost: number;
  line_total: number;
  lot_id: string | null;
  lot_code: string;
  manufactured_date: string | null;
  expiration_date: string | null;
}

export interface SupplierInvoicePaymentRow {
  id: string;
  invoice_id: string;
  payment_date: string;
  amount: number;
  payment_method: string;
  reference_number: string;
  notes: string;
  created_at: string;
}

export interface SupplierInvoiceSummary {
  id: string;
  organization_id: string;
  supplier_id: string;
  supplier_name: string;
  purchase_order_id: string | null;
  po_number: string | null;
  location_id: string;
  location_name: string;
  invoice_type: "factura" | "factura_exenta" | "boleta" | "nota_debito" | "otro";
  invoice_number: string;
  issue_date: string;
  due_date: string;
  days_to_due: number;
  currency: string;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  balance_due: number;
  payment_status: SupplierInvoicePaymentStatus;
  effective_status: SupplierInvoicePaymentStatus;
  inventory_ingested: boolean;
  document_storage_path: string;
  document_file_name: string;
  notes: string;
  items_count: number;
  lots_count: number;
  payments_count: number;
  created_at: string;
}

export interface SupplierInvoiceDetail extends SupplierInvoiceSummary {
  items: SupplierInvoiceItemRow[];
  payments: SupplierInvoicePaymentRow[];
}

export interface StockPushCandidate {
  variant_id: string;
  product_id: string;
  jumpseller_product_id: number;
  jumpseller_variant_id: number | null;
  is_default: boolean;
  product_name: string;
  variant_option: string;
  sku: string;
  physical_qty: number;
  reserved_qty: number;
  blocked_qty: number;
  available_qty: number;
  published_qty: number;
  target_push_qty: number;
  delta: number;
}

export interface DiagnosticsCheckItem {
  id: string;
  title: string;
  status: "pass" | "warn" | "fail";
  summary: string;
  detail: string;
}
