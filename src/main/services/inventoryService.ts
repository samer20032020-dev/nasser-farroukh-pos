import { DatabaseManager } from '../database/db';
import { nowUtcIso } from '../../shared/dateUtils';
import { Part, PartCondition } from '../../shared/types';

export interface SavePartInput {
  id?: number;
  barcode?: string;
  sku?: string;
  oem_number?: string;
  name: string;
  brand?: string;
  category?: string;
  car_make?: string;
  car_model?: string;
  year_range?: string;
  condition?: PartCondition;
  unit?: string;
  shelf_location?: string;
  cost_price: number;
  retail_price: number;
  wholesale_price?: number;
  quantity: number;
  min_stock?: number;
  is_unlimited?: boolean | number;
  notes?: string;
}

function generateAutoBarcode(db: DatabaseManager): string {
  let seq = 100001;
  const row = db.queryOne<{ max_id: number }>('SELECT COALESCE(MAX(id), 0) as max_id FROM parts');
  seq += (row?.max_id ?? 0) + 1;

  while (true) {
    const candidate = `NF${String(seq).padStart(6, '0')}`;
    const exists = db.queryOne<{ found: number }>('SELECT 1 as found FROM parts WHERE barcode = ? LIMIT 1', [
      candidate,
    ]);
    if (!exists) return candidate;
    seq += 1;
  }
}

export function listParts(
  db: DatabaseManager,
  filters: {
    search?: string;
    category?: string;
    carMake?: string;
    condition?: string;
    lowStockOnly?: boolean;
    includeInactive?: boolean;
  } = {}
): Part[] {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (!filters.includeInactive) {
    conditions.push('is_active = 1');
  }
  if (filters.category && filters.category !== 'الكل') {
    conditions.push('category = ?');
    params.push(filters.category);
  }
  if (filters.carMake && filters.carMake !== 'الكل') {
    conditions.push('car_make = ?');
    params.push(filters.carMake);
  }
  if (filters.condition && filters.condition !== 'الكل') {
    conditions.push('condition = ?');
    params.push(filters.condition);
  }
  if (filters.lowStockOnly) {
    conditions.push('is_unlimited = 0 AND quantity <= CASE WHEN min_stock > 2 THEN min_stock ELSE 2 END');
  }
  if (filters.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    conditions.push(
      '(barcode LIKE ? OR sku LIKE ? OR oem_number LIKE ? OR name LIKE ? OR brand LIKE ? OR car_make LIKE ? OR car_model LIKE ? OR shelf_location LIKE ?)'
    );
    params.push(q, q, q, q, q, q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return db.queryAll<Part>(`SELECT * FROM parts ${where} ORDER BY is_unlimited DESC, name ASC`, params);
}

export function findPartByBarcodeOrOem(db: DatabaseManager, code: string): Part | null {
  const clean = code.trim();
  if (!clean) return null;
  return (
    db.queryOne<Part>(
      'SELECT * FROM parts WHERE is_active = 1 AND (barcode = ? OR oem_number = ? OR sku = ?) LIMIT 1',
      [clean, clean, clean]
    ) || null
  );
}

export function savePart(db: DatabaseManager, input: SavePartInput, userName: string): Part {
  const name = input.name.trim();
  if (!name) {
    throw new Error('اسم القطعة مطلوب');
  }

  const now = nowUtcIso();
  const isUnlimited = input.is_unlimited ? 1 : 0;
  const barcode = (input.barcode || '').trim() || generateAutoBarcode(db);
  const wholesale =
    input.wholesale_price !== undefined && input.wholesale_price > 0
      ? Number(input.wholesale_price)
      : Number(input.retail_price);

  return db.transaction(() => {
    if (input.id) {
      const existing = db.queryOne<Part>('SELECT * FROM parts WHERE id = ?', [input.id]);
      if (!existing) throw new Error('القطعة غير موجودة');

      const duplicateBarcode = db.queryOne<{ id: number }>(
        'SELECT id FROM parts WHERE barcode = ? AND id != ? LIMIT 1',
        [barcode, input.id]
      );
      if (duplicateBarcode) {
        throw new Error(`الباركود "${barcode}" مستخدم لصنف آخر`);
      }

      db.run(
        `UPDATE parts SET
          barcode = ?, sku = ?, oem_number = ?, name = ?, brand = ?, category = ?,
          car_make = ?, car_model = ?, year_range = ?, condition = ?, unit = ?,
          shelf_location = ?, cost_price = ?, retail_price = ?, wholesale_price = ?,
          quantity = ?, min_stock = ?, is_unlimited = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          barcode,
          input.sku || '',
          input.oem_number || '',
          name,
          input.brand || '',
          input.category || 'قطع محرك',
          input.car_make || 'عام / متعدد',
          input.car_model || '',
          input.year_range || '',
          input.condition || 'aftermarket',
          input.unit || 'قطعة',
          input.shelf_location || '',
          Number(input.cost_price) || 0,
          Number(input.retail_price) || 0,
          wholesale,
          isUnlimited ? 0 : Number(input.quantity) || 0,
          Number(input.min_stock ?? 2),
          isUnlimited,
          input.notes || '',
          now,
          input.id,
        ]
      );

      db.logAudit(userName, 'update_part', 'part', input.id, `تعديل قطعة: ${name} (${barcode})`);
      return db.queryOne<Part>('SELECT * FROM parts WHERE id = ?', [input.id])!;
    } else {
      const duplicateBarcode = db.queryOne<{ id: number }>(
        'SELECT id FROM parts WHERE barcode = ? LIMIT 1',
        [barcode]
      );
      if (duplicateBarcode) {
        throw new Error(`الباركود "${barcode}" مسجل مسبقاً`);
      }

      const res = db.run(
        `INSERT INTO parts (
          barcode, sku, oem_number, name, brand, category, car_make, car_model, year_range,
          condition, unit, shelf_location, cost_price, retail_price, wholesale_price,
          quantity, min_stock, is_unlimited, notes, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          barcode,
          input.sku || '',
          input.oem_number || '',
          name,
          input.brand || '',
          input.category || 'قطع محرك',
          input.car_make || 'عام / متعدد',
          input.car_model || '',
          input.year_range || '',
          input.condition || 'aftermarket',
          input.unit || 'قطعة',
          input.shelf_location || '',
          Number(input.cost_price) || 0,
          Number(input.retail_price) || 0,
          wholesale,
          isUnlimited ? 0 : Number(input.quantity) || 0,
          Number(input.min_stock ?? 2),
          isUnlimited,
          input.notes || '',
          now,
          now,
        ]
      );

      db.logAudit(userName, 'create_part', 'part', res.lastInsertRowid, `إضافة قطعة: ${name} (${barcode})`);
      return db.queryOne<Part>('SELECT * FROM parts WHERE id = ?', [res.lastInsertRowid])!;
    }
  });
}

export function deletePart(db: DatabaseManager, partId: number, userName: string): void {
  db.transaction(() => {
    const part = db.queryOne<Part>('SELECT * FROM parts WHERE id = ?', [partId]);
    if (!part) throw new Error('القطعة غير موجودة');
    db.run('UPDATE parts SET is_active = 0, updated_at = ? WHERE id = ?', [nowUtcIso(), partId]);
    db.logAudit(userName, 'delete_part', 'part', partId, `أرشفة/حذف قطعة: ${part.name}`);
  });
}

export function adjustPartStock(
  db: DatabaseManager,
  partId: number,
  delta: number,
  reason: string,
  userName: string
): Part {
  return db.transaction(() => {
    const part = db.queryOne<Part>('SELECT * FROM parts WHERE id = ?', [partId]);
    if (!part) throw new Error('القطعة غير موجودة');
    if (part.is_unlimited) throw new Error('هذا الصنف خدمة مفتوحة لا يتطلب رصيد كميات');
    const nextQty = Math.max(0, part.quantity + delta);
    db.run('UPDATE parts SET quantity = ?, updated_at = ? WHERE id = ?', [nextQty, nowUtcIso(), partId]);
    db.logAudit(
      userName,
      'adjust_stock',
      'part',
      partId,
      `تعديل رصيد "${part.name}" بمقدار ${delta} (${reason}) -> ${nextQty}`
    );
    return db.queryOne<Part>('SELECT * FROM parts WHERE id = ?', [partId])!;
  });
}

export function getLowStockParts(db: DatabaseManager): Part[] {
  return db.queryAll<Part>(
    `SELECT * FROM parts
     WHERE is_active = 1
       AND is_unlimited = 0
       AND quantity <= CASE WHEN min_stock > 2 THEN min_stock ELSE 2 END
     ORDER BY quantity ASC, name ASC`
  );
}
