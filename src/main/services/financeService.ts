import { ADMIN_PERMISSIONS, DatabaseManager, DEFAULT_CASHIER_PERMISSIONS } from '../database/db';
import { APP_CONFIG } from '../../shared/constants';
import { addMonthsToLocalDate, nowUtcIso, toLocalDateString } from '../../shared/dateUtils';
import { roundCurrency } from '../../shared/formatters';
import {
  AuditLog,
  Customer,
  CustomerDebtPayment,
  CustomerPurchasedPart,
  CustomerType,
  DamagedItem,
  Expense,
  InstallmentPayment,
  InstallmentPlan,
  Invoice,
  Shift,
  Supplier,
  SupplierInvoice,
  User,
  UserPermissions,
  UserRole,
} from '../../shared/types';
import { generateNextDocumentNumber } from './posService';

// ======================== USERS & SHIFTS ========================

function parseUserRow(row: Record<string, unknown>): User {
  let permissions: UserPermissions = { ...DEFAULT_CASHIER_PERMISSIONS };
  try {
    permissions = { ...DEFAULT_CASHIER_PERMISSIONS, ...JSON.parse(String(row.permissions || '{}')) };
  } catch {
    // ignore
  }
  return {
    id: Number(row.id),
    name: String(row.name),
    pin: String(row.pin),
    role: row.role as UserRole,
    permissions,
    is_active: Number(row.is_active),
    created_at: String(row.created_at),
  };
}

export function needsInitialSetup(db: DatabaseManager): boolean {
  const row = db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
  return (row?.cnt ?? 0) === 0;
}

export function setupInitialAdmin(
  db: DatabaseManager,
  input: { storeName?: string; adminName: string; password: string }
): User {
  if (!needsInitialSetup(db)) {
    throw new Error('تم إعداد حساب المدير مسبقاً');
  }
  const adminName = (input.adminName || '').trim();
  const password = (input.password || '').trim();
  if (!adminName) {
    throw new Error('الرجاء إدخال اسمك أو اسم المدير');
  }
  if (password.length < 4 || password.length > 32) {
    throw new Error('كلمة السر يجب أن تكون 4 خانات على الأقل');
  }

  return db.transaction(() => {
    const cleanStore = (input.storeName || '').trim();
    if (cleanStore) {
      db.setSetting('storeName', cleanStore, false);
    }

    const res = db.run(
      `INSERT INTO users (name, pin, role, permissions, is_active, created_at)
       VALUES (?, ?, 'admin', ?, 1, ?)`,
      [adminName, password, JSON.stringify(ADMIN_PERMISSIONS), nowUtcIso()]
    );
    db.logAudit(adminName, 'setup_initial_admin', 'user', res.lastInsertRowid, `إعداد أولي للمتجر وحساب المدير: ${adminName}`);
    return parseUserRow(db.queryOne('SELECT * FROM users WHERE id = ?', [res.lastInsertRowid])!);
  });
}

export function loginWithPin(db: DatabaseManager, pin: string): User | null {
  const row = db.queryOne<Record<string, unknown>>(
    'SELECT * FROM users WHERE pin = ? AND is_active = 1 LIMIT 1',
    [pin.trim()]
  );
  return row ? parseUserRow(row) : null;
}

export function loginWithCredentials(
  db: DatabaseManager,
  name: string,
  password: string
): User | null {
  const cleanName = (name || '').trim();
  const cleanPass = (password || '').trim();
  if (!cleanName || !cleanPass) return null;

  const row = db.queryOne<Record<string, unknown>>(
    'SELECT * FROM users WHERE LOWER(TRIM(name)) = LOWER(?) AND pin = ? AND is_active = 1 LIMIT 1',
    [cleanName, cleanPass]
  );
  return row ? parseUserRow(row) : null;
}

export function listLoginUserNames(
  db: DatabaseManager
): Array<{ id: number; name: string; role: UserRole }> {
  return db.queryAll<{ id: number; name: string; role: UserRole }>(
    'SELECT id, name, role FROM users WHERE is_active = 1 ORDER BY id ASC'
  );
}

export function listUsers(db: DatabaseManager): User[] {
  const rows = db.queryAll<Record<string, unknown>>(
    'SELECT * FROM users WHERE is_active = 1 ORDER BY id ASC'
  );
  return rows.map(parseUserRow);
}

export function saveUser(
  db: DatabaseManager,
  input: {
    id?: number;
    name: string;
    pin: string;
    role: UserRole;
    permissions: UserPermissions;
    is_active?: number;
  },
  actorName: string
): User {
  const cleanName = (input.name || '').trim();
  const cleanPass = (input.pin || '').trim();
  if (!cleanName) throw new Error('اسم المستخدم مطلوب');
  if (cleanPass.length < 4 || cleanPass.length > 32) {
    throw new Error('كلمة السر / رمز الدخول يجب أن يكون بين 4 و 32 خانة');
  }

  return db.transaction(() => {
    if (input.id) {
      const existing = db.queryOne<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', [input.id]);
      if (!existing) throw new Error('المستخدم غير موجود');
      if (existing.role === 'admin' && input.role !== 'admin') {
        const admins = db.queryOne<{ cnt: number }>(
          "SELECT COUNT(*) as cnt FROM users WHERE role = 'admin' AND is_active = 1"
        );
        if ((admins?.cnt ?? 0) <= 1) {
          throw new Error('يجب أن يبقى مدير عام واحد على الأقل في النظام');
        }
      }
      const dupPin = db.queryOne<{ id: number }>(
        'SELECT id FROM users WHERE pin = ? AND is_active = 1 AND id != ?',
        [cleanPass, input.id]
      );
      if (dupPin) throw new Error('كلمة السر / رمز PIN مستخدم لحساب آخر');
      const dupName = db.queryOne<{ id: number }>(
        'SELECT id FROM users WHERE LOWER(TRIM(name)) = LOWER(?) AND is_active = 1 AND id != ?',
        [cleanName, input.id]
      );
      if (dupName) throw new Error('يوجد مستخدم آخر بنفس الاسم');

      db.run(
        'UPDATE users SET name = ?, pin = ?, role = ?, permissions = ?, is_active = ? WHERE id = ?',
        [
          cleanName,
          cleanPass,
          input.role,
          JSON.stringify(input.permissions),
          input.is_active ?? 1,
          input.id,
        ]
      );
      db.logAudit(actorName, 'update_user', 'user', input.id, `تعديل المستخدم: ${cleanName}`);
      return parseUserRow(db.queryOne('SELECT * FROM users WHERE id = ?', [input.id])!);
    } else {
      const dupPin = db.queryOne<{ id: number }>(
        'SELECT id FROM users WHERE pin = ? AND is_active = 1',
        [cleanPass]
      );
      if (dupPin) throw new Error('كلمة السر / رمز PIN مستخدم لحساب آخر');
      const dupName = db.queryOne<{ id: number }>(
        'SELECT id FROM users WHERE LOWER(TRIM(name)) = LOWER(?) AND is_active = 1',
        [cleanName]
      );
      if (dupName) throw new Error('يوجد مستخدم آخر بنفس الاسم');
      const res = db.run(
        'INSERT INTO users (name, pin, role, permissions, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
        [cleanName, cleanPass, input.role, JSON.stringify(input.permissions), nowUtcIso()]
      );
      db.logAudit(actorName, 'create_user', 'user', res.lastInsertRowid, `إضافة مستخدم: ${cleanName}`);
      return parseUserRow(db.queryOne('SELECT * FROM users WHERE id = ?', [res.lastInsertRowid])!);
    }
  });
}

export function deleteUser(
  db: DatabaseManager,
  userId: number,
  actorName: string,
  currentUserId?: number
): { deleted: boolean; archived: boolean } {
  if (currentUserId && userId === currentUserId) {
    throw new Error('لا يمكنك حذف الحساب الذي تستخدمه حالياً');
  }
  const target = db.queryOne<{ id: number; name: string; role: string }>(
    'SELECT id, name, role FROM users WHERE id = ? AND is_active = 1',
    [userId]
  );
  if (!target) {
    throw new Error('المستخدم غير موجود');
  }
  if (target.role === 'admin') {
    const admins = db.queryOne<{ cnt: number }>(
      "SELECT COUNT(*) as cnt FROM users WHERE role = 'admin' AND is_active = 1"
    );
    if ((admins?.cnt ?? 0) <= 1) {
      throw new Error('لا يمكن حذف المدير الوحيد المتبقي في النظام');
    }
  }

  return db.transaction(() => {
    const invRef = db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM invoices WHERE user_id = ?', [userId]);
    const shiftRef = db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM shifts WHERE user_id = ?', [userId]);
    const debtRef = db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM customer_debt_payments WHERE user_id = ?',
      [userId]
    );
    const hasHistory =
      (invRef?.cnt ?? 0) > 0 || (shiftRef?.cnt ?? 0) > 0 || (debtRef?.cnt ?? 0) > 0;

    if (hasHistory) {
      db.run('UPDATE users SET is_active = 0, pin = ? WHERE id = ?', [
        `__deleted_${userId}_${Date.now()}`,
        userId,
      ]);
      db.logAudit(actorName, 'delete_user', 'user', userId, `حذف وإلغاء تفعيل المستخدم: ${target.name}`);
      return { deleted: true, archived: true };
    }

    db.run('DELETE FROM users WHERE id = ?', [userId]);
    db.logAudit(actorName, 'delete_user', 'user', userId, `حذف المستخدم: ${target.name}`);
    return { deleted: true, archived: false };
  });
}

export function getActiveShift(db: DatabaseManager): Shift | null {
  return db.queryOne<Shift>("SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1");
}

export function listShifts(db: DatabaseManager): Shift[] {
  return db.queryAll<Shift>('SELECT * FROM shifts ORDER BY opened_at DESC, id DESC LIMIT 100');
}

export function openShift(db: DatabaseManager, userId: number, userName: string, openingCash: number): Shift {
  return db.transaction(() => {
    const active = getActiveShift(db);
    if (active) throw new Error(`يوجد وردية مفتوحة حالياً باسم ${active.user_name}`);
    const now = nowUtcIso();
    const res = db.run(
      `INSERT INTO shifts (user_id, user_name, opening_cash, expected_cash, status, opened_at)
       VALUES (?, ?, ?, ?, 'open', ?)`,
      [userId, userName, openingCash, openingCash, now]
    );
    db.logAudit(userName, 'open_shift', 'shift', res.lastInsertRowid, `فتح وردية برصيد ${openingCash}`);
    return db.queryOne<Shift>('SELECT * FROM shifts WHERE id = ?', [res.lastInsertRowid])!;
  });
}

export function closeShift(
  db: DatabaseManager,
  shiftId: number,
  actualCash: number,
  notes: string,
  userName: string
): Shift {
  const decimals = db.getAllSettings().decimals;
  return db.transaction(() => {
    const shift = db.queryOne<Shift>('SELECT * FROM shifts WHERE id = ?', [shiftId]);
    if (!shift || shift.status !== 'open') throw new Error('الوردية غير مفتوحة');
    const cashDuringShift = db.queryOne<{ cash_sum: number }>(
      `SELECT COALESCE(SUM(cash_paid), 0) as cash_sum FROM invoices
       WHERE created_at >= ? AND status != 'returned'`,
      [shift.opened_at]
    );
    const debtDuringShift = db.queryOne<{ debt_sum: number }>(
      `SELECT COALESCE(SUM(amount), 0) as debt_sum FROM customer_debt_payments
       WHERE created_at >= ? AND payment_method = 'cash'`,
      [shift.opened_at]
    );
    const expDuringShift = db.queryOne<{ exp_sum: number }>(
      `SELECT COALESCE(SUM(amount), 0) as exp_sum FROM expenses
       WHERE created_at >= ? AND deduct_from_drawer = 1 AND payment_method = 'cash'`,
      [shift.opened_at]
    );

    const expected = roundCurrency(
      shift.opening_cash +
        (cashDuringShift?.cash_sum ?? 0) +
        (debtDuringShift?.debt_sum ?? 0) -
        (expDuringShift?.exp_sum ?? 0),
      decimals
    );
    const actual = roundCurrency(actualCash, decimals);
    const variance = roundCurrency(actual - expected, decimals);

    db.run(
      `UPDATE shifts SET expected_cash = ?, actual_cash = ?, variance = ?, status = 'closed', notes = ?, closed_at = ? WHERE id = ?`,
      [expected, actual, variance, notes, nowUtcIso(), shiftId]
    );
    db.logAudit(userName, 'close_shift', 'shift', shiftId, `إغلاق وردية: متوقع ${expected} / فعلي ${actual}`);
    return db.queryOne<Shift>('SELECT * FROM shifts WHERE id = ?', [shiftId])!;
  });
}

// ======================== CUSTOMERS & DEBTS ========================

export function listCustomers(db: DatabaseManager, search?: string): Customer[] {
  if (search && search.trim()) {
    const q = `%${search.trim()}%`;
    return db.queryAll<Customer>(
      `SELECT * FROM customers
       WHERE name LIKE ? OR phone LIKE ? OR car_info LIKE ?
          OR car_make LIKE ? OR car_model LIKE ? OR car_year LIKE ?
          OR plate_number LIKE ? OR vin_number LIKE ?
       ORDER BY balance DESC, name ASC`,
      [q, q, q, q, q, q, q, q]
    );
  }
  return db.queryAll<Customer>('SELECT * FROM customers ORDER BY balance DESC, name ASC');
}

export function saveCustomer(
  db: DatabaseManager,
  input: {
    id?: number;
    name: string;
    phone?: string;
    customer_type?: CustomerType;
    car_info?: string;
    car_make?: string;
    car_model?: string;
    car_year?: string;
    plate_number?: string;
    vin_number?: string;
    address?: string;
    credit_limit?: number;
    notes?: string;
  },
  userName: string
): Customer {
  const name = input.name.trim();
  if (!name) throw new Error('اسم العميل أو الورشة مطلوب');

  const carMake = (input.car_make || '').trim();
  const carModel = (input.car_model || '').trim();
  const carYear = (input.car_year || '').trim();
  const plateNumber = (input.plate_number || '').trim().toUpperCase();
  const vinNumber = (input.vin_number || '').trim().toUpperCase();
  const computedCarInfo =
    [carMake, carModel, carYear].filter(Boolean).join(' ').trim() || (input.car_info || '').trim();

  return db.transaction(() => {
    if (input.id) {
      db.run(
        `UPDATE customers
         SET name = ?, phone = ?, customer_type = ?, car_info = ?,
             car_make = ?, car_model = ?, car_year = ?, plate_number = ?, vin_number = ?,
             address = ?, credit_limit = ?, notes = ?
         WHERE id = ?`,
        [
          name,
          input.phone || '',
          input.customer_type || 'retail',
          computedCarInfo,
          carMake,
          carModel,
          carYear,
          plateNumber,
          vinNumber,
          input.address || '',
          Number(input.credit_limit) || 0,
          input.notes || '',
          input.id,
        ]
      );
      db.logAudit(userName, 'update_customer', 'customer', input.id, `تعديل بيانات عميل: ${name}`);
      return db.queryOne<Customer>('SELECT * FROM customers WHERE id = ?', [input.id])!;
    } else {
      const res = db.run(
        `INSERT INTO customers (
          name, phone, customer_type, car_info, car_make, car_model, car_year, plate_number, vin_number,
          address, credit_limit, balance, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [
          name,
          input.phone || '',
          input.customer_type || 'retail',
          computedCarInfo,
          carMake,
          carModel,
          carYear,
          plateNumber,
          vinNumber,
          input.address || '',
          Number(input.credit_limit) || 0,
          input.notes || '',
          nowUtcIso(),
        ]
      );
      db.logAudit(userName, 'create_customer', 'customer', res.lastInsertRowid, `إضافة عميل: ${name}`);
      return db.queryOne<Customer>('SELECT * FROM customers WHERE id = ?', [res.lastInsertRowid])!;
    }
  });
}

export function getCustomerPurchasedParts(
  db: DatabaseManager,
  customerId: number
): CustomerPurchasedPart[] {
  return db.queryAll<CustomerPurchasedPart>(
    `SELECT
      inv.id as invoice_id,
      inv.invoice_number,
      inv.created_at,
      ii.part_id,
      ii.part_name,
      ii.barcode,
      ii.oem_number,
      ii.car_info,
      ii.unit,
      (ii.quantity - ii.returned_quantity) as quantity,
      ii.unit_price,
      ii.total_price,
      ii.is_unlimited
     FROM invoice_items ii
     INNER JOIN invoices inv ON inv.id = ii.invoice_id
     WHERE inv.customer_id = ?
       AND inv.status != 'returned'
       AND (ii.quantity - ii.returned_quantity) > 0
     ORDER BY inv.created_at DESC, ii.id DESC
     LIMIT 100`,
    [customerId]
  );
}

export function getCustomerStatement(
  db: DatabaseManager,
  customerId: number
): {
  customer: Customer;
  invoices: Invoice[];
  payments: CustomerDebtPayment[];
  purchasedParts: CustomerPurchasedPart[];
} {
  const customer = db.queryOne<Customer>('SELECT * FROM customers WHERE id = ?', [customerId]);
  if (!customer) throw new Error('العميل غير موجود');
  const invoices = db.queryAll<Invoice>(
    'SELECT * FROM invoices WHERE customer_id = ? ORDER BY created_at DESC, id DESC',
    [customerId]
  );
  const payments = db.queryAll<CustomerDebtPayment>(
    `SELECT p.*, c.name as customer_name
     FROM customer_debt_payments p
     INNER JOIN customers c ON c.id = p.customer_id
     WHERE p.customer_id = ?
     ORDER BY p.created_at DESC, p.id DESC`,
    [customerId]
  );
  const purchasedParts = getCustomerPurchasedParts(db, customerId);
  return { customer, invoices, payments, purchasedParts };
}

export function recordCustomerDebtPayment(
  db: DatabaseManager,
  input: {
    customerId: number;
    invoiceId?: number | null;
    amount: number;
    paymentMethod: 'cash' | 'card' | 'cliq';
    notes?: string;
    userId: number;
    userName: string;
  }
): CustomerDebtPayment {
  const decimals = db.getAllSettings().decimals;
  const amount = roundCurrency(Number(input.amount), decimals);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('مبلغ السداد يجب أن يكون أكبر من صفر');
  }

  return db.transaction(() => {
    const customer = db.queryOne<Customer>('SELECT * FROM customers WHERE id = ?', [input.customerId]);
    if (!customer) throw new Error('العميل غير موجود');

    const now = nowUtcIso();
    const receiptNumber = generateNextDocumentNumber(
      db,
      'customer_debt_payments',
      'receipt_number',
      APP_CONFIG.receiptPrefix
    );

    const res = db.run(
      `INSERT INTO customer_debt_payments (
        receipt_number, customer_id, invoice_id, amount, payment_method, notes, user_id, user_name, is_posted, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        receiptNumber,
        input.customerId,
        input.invoiceId ?? null,
        amount,
        input.paymentMethod,
        input.notes || 'سند قبض ذمم',
        input.userId,
        input.userName,
        now,
      ]
    );

    db.run('UPDATE customers SET balance = MAX(0, balance - ?) WHERE id = ?', [amount, input.customerId]);

    if (input.invoiceId) {
      db.run(
        `UPDATE invoices
         SET paid_amount = paid_amount + ?, remaining_amount = MAX(0, remaining_amount - ?)
         WHERE id = ?`,
        [amount, amount, input.invoiceId]
      );
    }

    db.logAudit(
      input.userName,
      'debt_payment',
      'customer',
      receiptNumber,
      `سند قبض من ${customer.name} بمبلغ ${amount}`
    );

    return db.queryOne<CustomerDebtPayment>(
      `SELECT p.*, c.name as customer_name
       FROM customer_debt_payments p
       INNER JOIN customers c ON c.id = p.customer_id
       WHERE p.id = ?`,
      [res.lastInsertRowid]
    )!;
  });
}

// ======================== INSTALLMENTS ========================

export function listInstallmentPlans(db: DatabaseManager): InstallmentPlan[] {
  return db.queryAll<InstallmentPlan>('SELECT * FROM installment_plans ORDER BY created_at DESC, id DESC');
}

export function getInstallmentPlanPayments(db: DatabaseManager, planId: number): InstallmentPayment[] {
  return db.queryAll<InstallmentPayment>(
    'SELECT * FROM installment_payments WHERE plan_id = ? ORDER BY installment_no ASC',
    [planId]
  );
}

export function createInstallmentPlan(
  db: DatabaseManager,
  input: {
    customerId: number;
    invoiceId?: number | null;
    invoiceNumber?: string;
    guarantorName: string;
    guarantorPhone: string;
    guarantorNationalId?: string;
    totalAmount: number;
    downPayment: number;
    monthsCount: number;
    startDate?: string;
    notes?: string;
    userName: string;
  }
): { plan: InstallmentPlan; payments: InstallmentPayment[] } {
  const decimals = db.getAllSettings().decimals;
  if (input.monthsCount < 1 || input.monthsCount > 60) {
    throw new Error('عدد الأقساط يجب أن يكون بين 1 و 60 شهراً');
  }

  return db.transaction(() => {
    const customer = db.queryOne<Customer>('SELECT * FROM customers WHERE id = ?', [input.customerId]);
    if (!customer) throw new Error('العميل غير موجود');

    const total = roundCurrency(input.totalAmount, decimals);
    const down = roundCurrency(Math.max(0, input.downPayment), decimals);
    const financed = roundCurrency(Math.max(0, total - down), decimals);
    if (financed <= 0) throw new Error('المبلغ المقسط يجب أن يكون أكبر من صفر');

    const monthly = roundCurrency(financed / input.monthsCount, decimals);
    const planNumber = generateNextDocumentNumber(db, 'installment_plans', 'plan_number', 'PLN');
    const startDate = input.startDate || toLocalDateString(new Date());
    const now = nowUtcIso();

    const res = db.run(
      `INSERT INTO installment_plans (
        plan_number, customer_id, customer_name, customer_phone, invoice_id, invoice_number,
        guarantor_name, guarantor_phone, guarantor_national_id,
        total_amount, down_payment, financed_amount, months_count, monthly_amount,
        paid_amount, remaining_amount, start_date, status, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'active', ?, ?)`,
      [
        planNumber,
        customer.id,
        customer.name,
        customer.phone,
        input.invoiceId ?? null,
        input.invoiceNumber || '',
        input.guarantorName.trim(),
        input.guarantorPhone.trim(),
        input.guarantorNationalId || '',
        total,
        down,
        financed,
        input.monthsCount,
        monthly,
        financed,
        startDate,
        input.notes || '',
        now,
      ]
    );

    const planId = res.lastInsertRowid;
    let allocated = 0;
    for (let i = 1; i <= input.monthsCount; i += 1) {
      const due =
        i === input.monthsCount
          ? roundCurrency(financed - allocated, decimals)
          : monthly;
      allocated = roundCurrency(allocated + due, decimals);
      const dueDate = addMonthsToLocalDate(startDate, i - 1);
      db.run(
        `INSERT INTO installment_payments (plan_id, installment_no, due_date, amount_due, amount_paid, status)
         VALUES (?, ?, ?, ?, 0, 'pending')`,
        [planId, i, dueDate, due]
      );
    }

    db.logAudit(
      input.userName,
      'create_installment',
      'installment',
      planNumber,
      `خطة تقسيط للعميل ${customer.name} بمبلغ ${financed} على ${input.monthsCount} شهراً`
    );

    return {
      plan: db.queryOne<InstallmentPlan>('SELECT * FROM installment_plans WHERE id = ?', [planId])!,
      payments: getInstallmentPlanPayments(db, planId),
    };
  });
}

export function payInstallment(
  db: DatabaseManager,
  paymentId: number,
  amountPaid: number,
  paymentMethod: 'cash' | 'card' | 'cliq',
  userName: string,
  notes = ''
): { plan: InstallmentPlan; payments: InstallmentPayment[] } {
  const decimals = db.getAllSettings().decimals;
  const amount = roundCurrency(amountPaid, decimals);
  if (amount <= 0) throw new Error('قيمة القسط المدفوع غير صالحة');

  return db.transaction(() => {
    const inst = db.queryOne<InstallmentPayment>('SELECT * FROM installment_payments WHERE id = ?', [
      paymentId,
    ]);
    if (!inst) throw new Error('القسط غير موجود');
    const plan = db.queryOne<InstallmentPlan>('SELECT * FROM installment_plans WHERE id = ?', [inst.plan_id]);
    if (!plan) throw new Error('خطة التقسيط غير موجودة');

    const newPaid = roundCurrency(Math.min(inst.amount_due, inst.amount_paid + amount), decimals);
    const status = newPaid >= inst.amount_due ? 'paid' : 'partial';

    db.run(
      `UPDATE installment_payments SET amount_paid = ?, status = ?, paid_at = ?, payment_method = ?, notes = ? WHERE id = ?`,
      [newPaid, status, nowUtcIso(), paymentMethod, notes, paymentId]
    );

    const deltaPaid = roundCurrency(newPaid - inst.amount_paid, decimals);
    const nextPlanPaid = roundCurrency(plan.paid_amount + deltaPaid, decimals);
    const nextPlanRemaining = roundCurrency(Math.max(0, plan.financed_amount - nextPlanPaid), decimals);
    const nextPlanStatus = nextPlanRemaining <= 0 ? 'completed' : 'active';

    db.run(
      `UPDATE installment_plans SET paid_amount = ?, remaining_amount = ?, status = ? WHERE id = ?`,
      [nextPlanPaid, nextPlanRemaining, nextPlanStatus, plan.id]
    );

    db.logAudit(
      userName,
      'pay_installment',
      'installment',
      plan.plan_number,
      `تحصيل قسط رقم ${inst.installment_no} للعميل ${plan.customer_name} بمبلغ ${deltaPaid}`
    );

    return {
      plan: db.queryOne<InstallmentPlan>('SELECT * FROM installment_plans WHERE id = ?', [plan.id])!,
      payments: getInstallmentPlanPayments(db, plan.id),
    };
  });
}

// ======================== SUPPLIERS ========================

export function listSuppliers(db: DatabaseManager): Supplier[] {
  return db.queryAll<Supplier>('SELECT * FROM suppliers ORDER BY balance DESC, name ASC');
}

export function saveSupplier(
  db: DatabaseManager,
  input: { id?: number; name: string; phone?: string; company?: string; address?: string; notes?: string },
  userName: string
): Supplier {
  const name = input.name.trim();
  if (!name) throw new Error('اسم المورد مطلوب');

  return db.transaction(() => {
    if (input.id) {
      db.run(
        'UPDATE suppliers SET name = ?, phone = ?, company = ?, address = ?, notes = ? WHERE id = ?',
        [name, input.phone || '', input.company || '', input.address || '', input.notes || '', input.id]
      );
      db.logAudit(userName, 'update_supplier', 'supplier', input.id, `تعديل مورد: ${name}`);
      return db.queryOne<Supplier>('SELECT * FROM suppliers WHERE id = ?', [input.id])!;
    } else {
      const res = db.run(
        'INSERT INTO suppliers (name, phone, company, address, balance, notes, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
        [name, input.phone || '', input.company || '', input.address || '', input.notes || '', nowUtcIso()]
      );
      db.logAudit(userName, 'create_supplier', 'supplier', res.lastInsertRowid, `إضافة مورد: ${name}`);
      return db.queryOne<Supplier>('SELECT * FROM suppliers WHERE id = ?', [res.lastInsertRowid])!;
    }
  });
}

export function listSupplierInvoices(db: DatabaseManager, supplierId?: number): SupplierInvoice[] {
  if (supplierId) {
    return db.queryAll<SupplierInvoice>(
      `SELECT si.*, s.name as supplier_name FROM supplier_invoices si
       INNER JOIN suppliers s ON s.id = si.supplier_id
       WHERE si.supplier_id = ? ORDER BY si.created_at DESC, si.id DESC`,
      [supplierId]
    );
  }
  return db.queryAll<SupplierInvoice>(
    `SELECT si.*, s.name as supplier_name FROM supplier_invoices si
     INNER JOIN suppliers s ON s.id = si.supplier_id
     ORDER BY si.created_at DESC, si.id DESC LIMIT 200`
  );
}

export function recordSupplierTransaction(
  db: DatabaseManager,
  input: {
    supplierId: number;
    referenceNumber?: string;
    entryType: 'purchase' | 'payment' | 'return';
    totalAmount: number;
    paidAmount: number;
    paymentMethod: 'cash' | 'card' | 'cliq' | 'credit';
    notes?: string;
    userName: string;
  }
): SupplierInvoice {
  const decimals = db.getAllSettings().decimals;
  return db.transaction(() => {
    const supplier = db.queryOne<Supplier>('SELECT * FROM suppliers WHERE id = ?', [input.supplierId]);
    if (!supplier) throw new Error('المورد غير موجود');

    const total = roundCurrency(Math.max(0, input.totalAmount), decimals);
    const paid = roundCurrency(Math.max(0, input.paidAmount), decimals);
    const remaining =
      input.entryType === 'purchase' ? roundCurrency(Math.max(0, total - paid), decimals) : 0;

    const res = db.run(
      `INSERT INTO supplier_invoices (
        supplier_id, reference_number, entry_type, total_amount, paid_amount, remaining_amount, payment_method, notes, user_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.supplierId,
        input.referenceNumber || '',
        input.entryType,
        total,
        paid,
        remaining,
        input.paymentMethod,
        input.notes || '',
        input.userName,
        nowUtcIso(),
      ]
    );

    if (input.entryType === 'purchase') {
      db.run('UPDATE suppliers SET balance = balance + ? WHERE id = ?', [remaining, input.supplierId]);
    } else if (input.entryType === 'payment') {
      db.run('UPDATE suppliers SET balance = MAX(0, balance - ?) WHERE id = ?', [paid, input.supplierId]);
    } else if (input.entryType === 'return') {
      db.run('UPDATE suppliers SET balance = MAX(0, balance - ?) WHERE id = ?', [total, input.supplierId]);
    }

    db.logAudit(
      input.userName,
      `supplier_${input.entryType}`,
      'supplier',
      input.supplierId,
      `حركة مورد (${supplier.name}): إجمالي ${total} / مدفوع ${paid}`
    );

    return db.queryOne<SupplierInvoice>(
      `SELECT si.*, s.name as supplier_name FROM supplier_invoices si
       INNER JOIN suppliers s ON s.id = si.supplier_id WHERE si.id = ?`,
      [res.lastInsertRowid]
    )!;
  });
}

// ======================== EXPENSES & DAMAGED ITEMS ========================

export function listExpenses(db: DatabaseManager, startIso?: string, endIso?: string): Expense[] {
  if (startIso && endIso) {
    return db.queryAll<Expense>(
      'SELECT * FROM expenses WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC, id DESC',
      [startIso, endIso]
    );
  }
  return db.queryAll<Expense>('SELECT * FROM expenses ORDER BY created_at DESC, id DESC LIMIT 300');
}

export function createExpense(
  db: DatabaseManager,
  input: {
    category: string;
    description: string;
    amount: number;
    paymentMethod: 'cash' | 'card' | 'cliq';
    deductFromDrawer: boolean;
    userName: string;
  }
): Expense {
  const decimals = db.getAllSettings().decimals;
  const amount = roundCurrency(input.amount, decimals);
  if (amount <= 0) throw new Error('مبلغ المصروف يجب أن يكون أكبر من صفر');

  return db.transaction(() => {
    const res = db.run(
      `INSERT INTO expenses (category, description, amount, payment_method, deduct_from_drawer, user_name, is_posted, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        input.category,
        input.description.trim(),
        amount,
        input.paymentMethod,
        input.deductFromDrawer ? 1 : 0,
        input.userName,
        nowUtcIso(),
      ]
    );
    db.logAudit(input.userName, 'create_expense', 'expense', res.lastInsertRowid, `${input.category}: ${amount}`);
    return db.queryOne<Expense>('SELECT * FROM expenses WHERE id = ?', [res.lastInsertRowid])!;
  });
}

export function deleteExpense(db: DatabaseManager, id: number, userName: string): void {
  db.transaction(() => {
    const exp = db.queryOne<Expense>('SELECT * FROM expenses WHERE id = ?', [id]);
    if (!exp) throw new Error('المصروف غير موجود');
    db.run('DELETE FROM expenses WHERE id = ?', [id]);
    db.logAudit(userName, 'delete_expense', 'expense', id, `حذف مصروف: ${exp.description}`);
  });
}

export function listDamagedItems(db: DatabaseManager, startIso?: string, endIso?: string): DamagedItem[] {
  if (startIso && endIso) {
    return db.queryAll<DamagedItem>(
      'SELECT * FROM damaged_items WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC, id DESC',
      [startIso, endIso]
    );
  }
  return db.queryAll<DamagedItem>('SELECT * FROM damaged_items ORDER BY created_at DESC, id DESC LIMIT 300');
}

export function recordDamagedItem(
  db: DatabaseManager,
  input: {
    partId: number | null;
    partName?: string;
    quantity: number;
    unitCost?: number;
    actionType: 'write_off' | 'return_to_supplier';
    supplierId?: number | null;
    reason: string;
    userName: string;
  }
): DamagedItem {
  const decimals = db.getAllSettings().decimals;
  const qty = Number(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('الكمية التالفة غير صالحة');

  return db.transaction(() => {
    let partName = (input.partName || '').trim();
    let barcode = '';
    let oemNumber = '';
    let unitCost = roundCurrency(Number(input.unitCost) || 0, decimals);

    if (input.partId) {
      const part = db.queryOne<{
        id: number;
        name: string;
        barcode: string;
        oem_number: string;
        cost_price: number;
        quantity: number;
        is_unlimited: number;
      }>('SELECT * FROM parts WHERE id = ?', [input.partId]);
      if (!part) throw new Error('القطعة غير موجودة');
      if (!part.is_unlimited && part.quantity < qty) {
        throw new Error(`الكمية المتوفرة في المخزون هي (${part.quantity}) فقط`);
      }
      partName = part.name;
      barcode = part.barcode;
      oemNumber = part.oem_number;
      unitCost = roundCurrency(part.cost_price, decimals);

      if (!part.is_unlimited) {
        db.run('UPDATE parts SET quantity = quantity - ?, updated_at = ? WHERE id = ?', [
          qty,
          nowUtcIso(),
          part.id,
        ]);
      }
    }

    if (!partName) throw new Error('اسم القطعة التالفة مطلوب');

    let supplierName = '';
    const totalLoss = roundCurrency(unitCost * qty, decimals);
    if (input.actionType === 'return_to_supplier' && input.supplierId) {
      const sup = db.queryOne<Supplier>('SELECT * FROM suppliers WHERE id = ?', [input.supplierId]);
      if (sup) {
        supplierName = sup.name;
        db.run('UPDATE suppliers SET balance = MAX(0, balance - ?) WHERE id = ?', [totalLoss, sup.id]);
      }
    }

    const res = db.run(
      `INSERT INTO damaged_items (
        part_id, part_name, barcode, oem_number, quantity, unit_cost, total_loss,
        action_type, supplier_id, supplier_name, reason, user_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.partId,
        partName,
        barcode,
        oemNumber,
        qty,
        unitCost,
        totalLoss,
        input.actionType,
        input.supplierId ?? null,
        supplierName,
        input.reason.trim(),
        input.userName,
        nowUtcIso(),
      ]
    );

    db.logAudit(
      input.userName,
      'record_damaged',
      'damaged_item',
      res.lastInsertRowid,
      `${input.actionType === 'write_off' ? 'شطب تالف' : 'إرجاع لمورد'}: ${partName} (${qty})`
    );

    return db.queryOne<DamagedItem>('SELECT * FROM damaged_items WHERE id = ?', [res.lastInsertRowid])!;
  });
}

// ======================== AUDIT LOGS & DASHBOARD ========================

export function listAuditLogs(db: DatabaseManager, limit = 150): AuditLog[] {
  return db.queryAll<AuditLog>('SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT ?', [limit]);
}

export function getDashboardAnalytics(db: DatabaseManager, startIso: string, endIso: string) {
  const decimals = db.getAllSettings().decimals;

  const salesSummary = db.queryOne<{
    invoices_count: number;
    sales_total: number;
    cost_total: number;
    profit_total: number;
    cash_total: number;
    card_total: number;
    cliq_total: number;
    credit_total: number;
  }>(
    `SELECT
      COUNT(*) as invoices_count,
      COALESCE(SUM(total_amount), 0) as sales_total,
      COALESCE(SUM(total_cost), 0) as cost_total,
      COALESCE(SUM(net_profit), 0) as profit_total,
      COALESCE(SUM(cash_paid), 0) as cash_total,
      COALESCE(SUM(card_paid), 0) as card_total,
      COALESCE(SUM(cliq_paid), 0) as cliq_total,
      COALESCE(SUM(credit_amount), 0) as credit_total
     FROM invoices
     WHERE created_at >= ? AND created_at <= ? AND status != 'returned'`,
    [startIso, endIso]
  );

  const expensesRow = db.queryOne<{ exp_total: number }>(
    'SELECT COALESCE(SUM(amount), 0) as exp_total FROM expenses WHERE created_at >= ? AND created_at <= ?',
    [startIso, endIso]
  );

  const damagedRow = db.queryOne<{ loss_total: number }>(
    `SELECT COALESCE(SUM(total_loss), 0) as loss_total FROM damaged_items
     WHERE created_at >= ? AND created_at <= ? AND action_type = 'write_off'`,
    [startIso, endIso]
  );

  const receivablesRow = db.queryOne<{ total_receivables: number }>(
    'SELECT COALESCE(SUM(balance), 0) as total_receivables FROM customers WHERE balance > 0'
  );

  const payablesRow = db.queryOne<{ total_payables: number }>(
    'SELECT COALESCE(SUM(balance), 0) as total_payables FROM suppliers WHERE balance > 0'
  );

  const inventoryValueRow = db.queryOne<{ stock_cost: number; stock_retail: number; items_count: number }>(
    `SELECT
      COUNT(*) as items_count,
      COALESCE(SUM(cost_price * quantity), 0) as stock_cost,
      COALESCE(SUM(retail_price * quantity), 0) as stock_retail
     FROM parts WHERE is_active = 1 AND is_unlimited = 0`
  );

  const invoicesInPeriod = db.queryAll<{ created_at: string; total_amount: number; net_profit: number }>(
    `SELECT created_at, total_amount, net_profit FROM invoices
     WHERE created_at >= ? AND created_at <= ? AND status != 'returned'
     ORDER BY created_at ASC`,
    [startIso, endIso]
  );

  // Aggregate by local calendar day in JS (never substring SQLite UTC!)
  const dailyMap = new Map<string, { date: string; sales: number; profit: number }>();
  for (const row of invoicesInPeriod) {
    const localDay = toLocalDateString(row.created_at);
    const cur = dailyMap.get(localDay) || { date: localDay, sales: 0, profit: 0 };
    cur.sales = roundCurrency(cur.sales + row.total_amount, decimals);
    cur.profit = roundCurrency(cur.profit + row.net_profit, decimals);
    dailyMap.set(localDay, cur);
  }

  const topParts = db.queryAll<{ part_name: string; qty_sold: number; revenue: number; profit: number }>(
    `SELECT
      ii.part_name,
      COALESCE(SUM(ii.quantity - ii.returned_quantity), 0) as qty_sold,
      COALESCE(SUM(ii.total_price), 0) as revenue,
      COALESCE(SUM(ii.net_profit), 0) as profit
     FROM invoice_items ii
     INNER JOIN invoices inv ON inv.id = ii.invoice_id
     WHERE inv.created_at >= ? AND inv.created_at <= ? AND inv.status != 'returned'
     GROUP BY ii.part_name
     ORDER BY revenue DESC
     LIMIT 7`,
    [startIso, endIso]
  );

  return {
    invoicesCount: salesSummary?.invoices_count ?? 0,
    salesTotal: roundCurrency(salesSummary?.sales_total ?? 0, decimals),
    costTotal: roundCurrency(salesSummary?.cost_total ?? 0, decimals),
    grossProfit: roundCurrency(salesSummary?.profit_total ?? 0, decimals),
    expensesTotal: roundCurrency(expensesRow?.exp_total ?? 0, decimals),
    damagedLossTotal: roundCurrency(damagedRow?.loss_total ?? 0, decimals),
    netIncome: roundCurrency(
      (salesSummary?.profit_total ?? 0) -
        (expensesRow?.exp_total ?? 0) -
        (damagedRow?.loss_total ?? 0),
      decimals
    ),
    paymentBreakdown: [
      { name: 'نقدي', value: roundCurrency(salesSummary?.cash_total ?? 0, decimals) },
      { name: 'بطاقة', value: roundCurrency(salesSummary?.card_total ?? 0, decimals) },
      { name: 'CliQ', value: roundCurrency(salesSummary?.cliq_total ?? 0, decimals) },
      { name: 'ذمم/آجل', value: roundCurrency(salesSummary?.credit_total ?? 0, decimals) },
    ],
    totalReceivables: roundCurrency(receivablesRow?.total_receivables ?? 0, decimals),
    totalPayables: roundCurrency(payablesRow?.total_payables ?? 0, decimals),
    inventoryItemsCount: inventoryValueRow?.items_count ?? 0,
    inventoryCostValue: roundCurrency(inventoryValueRow?.stock_cost ?? 0, decimals),
    inventoryRetailValue: roundCurrency(inventoryValueRow?.stock_retail ?? 0, decimals),
    dailySeries: Array.from(dailyMap.values()),
    topParts,
  };
}
