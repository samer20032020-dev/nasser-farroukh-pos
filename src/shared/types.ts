export type UserRole = 'admin' | 'cashier' | 'manager';

export interface UserPermissions {
  pos: boolean;
  inventory: boolean;
  customers: boolean;
  suppliers: boolean;
  installments: boolean;
  expenses: boolean;
  reports: boolean;
  cash_settlement: boolean;
  settings: boolean;
  delete_records: boolean;
  view_cost_profit: boolean;
}

export interface User {
  id: number;
  name: string;
  pin: string;
  role: UserRole;
  permissions: UserPermissions;
  is_active: number;
  created_at: string;
}

export type PartCondition = 'genuine' | 'oem' | 'aftermarket' | 'used';

export interface Part {
  id: number;
  barcode: string;
  sku: string;
  oem_number: string;
  name: string;
  brand: string;
  category: string;
  car_make: string;
  car_model: string;
  year_range: string;
  condition: PartCondition;
  unit: string;
  shelf_location: string;
  cost_price: number;
  retail_price: number;
  wholesale_price: number;
  quantity: number;
  min_stock: number;
  is_unlimited: number;
  notes: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export type PaymentMethod = 'cash' | 'card' | 'cliq' | 'credit' | 'split';

export interface SplitPaymentBreakdown {
  cash: number;
  card: number;
  cliq: number;
  credit: number;
}

export type InvoiceStatus = 'completed' | 'returned' | 'partial_return';

export interface Invoice {
  id: number;
  invoice_number: string;
  customer_id: number | null;
  customer_name: string;
  user_id: number;
  user_name: string;
  price_tier: 'retail' | 'wholesale';
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  total_cost: number;
  net_profit: number;
  paid_amount: number;
  remaining_amount: number;
  payment_method: PaymentMethod;
  cash_paid: number;
  card_paid: number;
  cliq_paid: number;
  credit_amount: number;
  status: InvoiceStatus;
  is_posted: number;
  posted_at: string | null;
  posted_by: string | null;
  notes: string;
  created_at: string;
}

export interface InvoiceItem {
  id: number;
  invoice_id: number;
  part_id: number | null;
  part_name: string;
  barcode: string;
  oem_number: string;
  car_info: string;
  unit: string;
  quantity: number;
  returned_quantity: number;
  cost_price: number;
  unit_price: number;
  discount_amount: number;
  total_price: number;
  total_cost: number;
  net_profit: number;
  is_unlimited: number;
}

export interface InvoiceWithItems extends Invoice {
  items: InvoiceItem[];
}

export type CustomerType = 'retail' | 'workshop' | 'company';

export interface Customer {
  id: number;
  name: string;
  phone: string;
  customer_type: CustomerType;
  car_info: string;
  car_make: string;
  car_model: string;
  car_year: string;
  plate_number: string;
  vin_number: string;
  address: string;
  credit_limit: number;
  balance: number; // positive = customer owes store
  notes: string;
  created_at: string;
}

export interface CustomerPurchasedPart {
  invoice_id: number;
  invoice_number: string;
  created_at: string;
  part_id: number | null;
  part_name: string;
  barcode: string;
  oem_number: string;
  car_info: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  is_unlimited: number;
}

export interface CustomerDebtPayment {
  id: number;
  receipt_number: string;
  customer_id: number;
  customer_name?: string;
  invoice_id: number | null;
  amount: number;
  payment_method: 'cash' | 'card' | 'cliq';
  notes: string;
  user_id: number;
  user_name: string;
  is_posted: number;
  created_at: string;
}

export interface InstallmentPlan {
  id: number;
  plan_number: string;
  customer_id: number;
  customer_name: string;
  customer_phone: string;
  invoice_id: number | null;
  invoice_number: string;
  guarantor_name: string;
  guarantor_phone: string;
  guarantor_national_id: string;
  total_amount: number;
  down_payment: number;
  financed_amount: number;
  months_count: number;
  monthly_amount: number;
  paid_amount: number;
  remaining_amount: number;
  start_date: string;
  status: 'active' | 'completed' | 'defaulted';
  notes: string;
  created_at: string;
}

export interface InstallmentPayment {
  id: number;
  plan_id: number;
  installment_no: number;
  due_date: string;
  amount_due: number;
  amount_paid: number;
  status: 'pending' | 'partial' | 'paid';
  paid_at: string | null;
  payment_method: 'cash' | 'card' | 'cliq' | null;
  notes: string;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string;
  company: string;
  address: string;
  balance: number; // positive = store owes supplier
  notes: string;
  created_at: string;
}

export interface SupplierInvoice {
  id: number;
  supplier_id: number;
  supplier_name?: string;
  reference_number: string;
  entry_type: 'purchase' | 'payment' | 'return';
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  payment_method: 'cash' | 'card' | 'cliq' | 'credit';
  notes: string;
  user_name: string;
  created_at: string;
}

export interface Expense {
  id: number;
  category: string;
  description: string;
  amount: number;
  payment_method: 'cash' | 'card' | 'cliq';
  deduct_from_drawer: number;
  user_name: string;
  is_posted: number;
  created_at: string;
}

export interface DamagedItem {
  id: number;
  part_id: number | null;
  part_name: string;
  barcode: string;
  oem_number: string;
  quantity: number;
  unit_cost: number;
  total_loss: number;
  action_type: 'write_off' | 'return_to_supplier';
  supplier_id: number | null;
  supplier_name: string;
  reason: string;
  user_name: string;
  created_at: string;
}

export interface OpeningBalanceHistory {
  id: number;
  previous_balance: number;
  cash_receipts_added: number;
  new_balance: number;
  actual_counted_cash: number | null;
  variance: number | null;
  action_type: 'manual_edit' | 'reset_zero' | 'settlement_post';
  reason: string;
  user_name: string;
  created_at: string;
}

export interface Shift {
  id: number;
  user_id: number;
  user_name: string;
  opening_cash: number;
  expected_cash: number;
  actual_cash: number | null;
  variance: number | null;
  status: 'open' | 'closed';
  notes: string;
  opened_at: string;
  closed_at: string | null;
}

export interface AuditLog {
  id: number;
  user_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

export interface StoreSettings {
  storeName: string;
  storePhone: string;
  storeAddress: string;
  taxNumber: string;
  currency: string;
  decimals: number;
  receiptFooter: string;
  printerPaperWidth: '80mm' | '58mm';
  silentPrint: boolean;
  cashDrawerShortcut: string;
  openingBalance: number;
  theme: 'light' | 'dark';
  autoBackupEnabled: boolean;
  githubOwner: string;
  githubRepo: string;
}

export interface BackupEntry {
  filename: string;
  fullPath: string;
  sizeBytes: number;
  createdAt: string;
  isAuto: boolean;
  isCompressed: boolean;
}

export interface UpdateStatusInfo {
  currentVersion: string;
  latestVersion?: string;
  hasUpdate: boolean;
  releaseNotes?: string;
  publishedAt?: string;
  bundleDownloadUrl?: string;
  bundleSize?: number;
  downloadUrl?: string;
  installerSize?: number;
  error?: string;
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'verifying' | 'ready' | 'error';
  percent: number;
  transferredBytes?: number;
  totalBytes?: number;
  message?: string;
}

export interface ManagerSyncStatus {
  enabled: boolean;
  mode: 'relay' | 'gist';
  hasToken: boolean;
  channelId: string;
  gistId: string;
  passphrase: string;
  embedKeyInLink: boolean;
  customPortalUrl: string;
  portalUrl: string;
  qrDataUrl?: string;
  dirty: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  syncing: boolean;
}

export interface LocalPortalStatus {
  running: boolean;
  port: number | null;
  url: string;
  urls: string[];
}

export interface EncryptedSyncEnvelope {
  v: 1;
  alg: 'PBKDF2-SHA256/AES-256-GCM';
  iter: number;
  salt: string;
  iv: string;
  ct: string;
  updatedAt: string;
}

export interface ManagerSyncInvoiceItem {
  part_name: string;
  oem_number: string;
  quantity: number;
  returned_quantity: number;
  unit_price: number;
  total_price: number;
}

export interface ManagerSyncSnapshot {
  version: 1;
  syncedAt: string;
  store: {
    name: string;
    phone: string;
    address: string;
    currency: string;
    decimals: number;
    appVersion: string;
  };
  daySummary: {
    dateLabel: string;
    invoicesCount: number;
    returnsCount: number;
    salesTotal: number;
    costTotal: number;
    netProfit: number;
    cashSales: number;
    cardSales: number;
    cliqSales: number;
    creditSales: number;
    expensesTotal: number;
    drawerExpensesTotal: number;
    debtReceiptsTotal: number;
    openingBalance: number;
    expectedDrawerCash: number;
  };
  monthSummary: {
    invoicesCount: number;
    salesTotal: number;
    netProfit: number;
    expensesTotal: number;
    damagedLossTotal: number;
    totalReceivables: number;
    totalPayables: number;
    inventoryCostValue: number;
    inventoryRetailValue: number;
  };
  activeShift: {
    user_name: string;
    opening_cash: number;
    opened_at: string;
  } | null;
  shifts: Array<{
    id: number;
    user_name: string;
    opening_cash: number;
    expected_cash: number;
    actual_cash: number | null;
    variance: number | null;
    status: 'open' | 'closed';
    notes: string;
    opened_at: string;
    closed_at: string | null;
  }>;
  parts: Array<{
    id: number;
    name: string;
    barcode: string;
    oem_number: string;
    brand: string;
    category: string;
    car_make: string;
    car_model: string;
    year_range: string;
    condition: PartCondition;
    unit: string;
    shelf_location: string;
    cost_price: number;
    retail_price: number;
    wholesale_price: number;
    quantity: number;
    min_stock: number;
    is_unlimited: number;
  }>;
  invoices: Array<{
    id: number;
    invoice_number: string;
    customer_name: string;
    user_name: string;
    payment_method: PaymentMethod;
    status: InvoiceStatus;
    subtotal: number;
    discount_amount: number;
    total_amount: number;
    net_profit: number;
    paid_amount: number;
    remaining_amount: number;
    cash_paid: number;
    card_paid: number;
    cliq_paid: number;
    credit_amount: number;
    created_at: string;
    items: ManagerSyncInvoiceItem[];
  }>;
  auditLogs: AuditLog[];
  customers: Array<{
    id: number;
    name: string;
    phone: string;
    customer_type: CustomerType;
    car_info: string;
    balance: number;
    credit_limit: number;
  }>;
  suppliers: Array<{
    id: number;
    name: string;
    phone: string;
    company: string;
    balance: number;
  }>;
  expenses: Expense[];
  damaged: DamagedItem[];
}
