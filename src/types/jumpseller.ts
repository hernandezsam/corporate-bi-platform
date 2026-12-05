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
