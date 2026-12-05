import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseManager } from '../src/main/database/db';
import * as inventoryService from '../src/main/services/inventoryService';
import * as posService from '../src/main/services/posService';
import * as financeService from '../src/main/services/financeService';
import { BackupService } from '../src/main/services/backupService';
import { exportAccountingWorkbook } from '../src/main/services/excelService';
import {
  compareVersions,
  extractAndVerifyTpkg,
  isStagingReadyForVersion,
  promoteStagingToLive,
  TPKG_MAGIC,
} from '../src/main/services/bundleUpdater';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  formatExcelDateTime,
  formatFullDateTime,
  formatTableDateTime,
  getLocalDayBoundsUtc,
  parseUtcDate,
  toLocalDateString,
} from '../src/shared/dateUtils';
import { normalizeDecimalText } from '../src/shared/formatters';
import { formatUserError, isPrintCanceledMessage } from '../src/shared/errorFormat';
import { decryptSyncPayload, encryptSyncPayload } from '../src/shared/syncCrypto';
import { buildManagerSnapshot, buildPortalUrl } from '../src/main/services/managerSyncService';
import { APP_CONFIG } from '../src/shared/constants';
import { LocalPortalService, exportStandaloneManagerHtml } from '../src/main/services/localPortalService';

async function runTests(): Promise<void> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-pos-test-'));
  const dbPath = path.join(tempDir, 'nasserfarroukh_pos_test.db');
  const backupDir = path.join(tempDir, 'backups');
  const wasmPath = path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');

  const db = new DatabaseManager(dbPath, wasmPath);
  await db.init();

  try {
    // 0. First-Time Setup Onboarding Tests (must start empty without hardcoded users)
    assert.equal(financeService.needsInitialSetup(db), true, 'Fresh DB must require initial admin setup');
    const initialAdmin = financeService.setupInitialAdmin(db, {
      storeName: 'ناصر فروخ لقطع غيار السيارات',
      adminName: 'أبو ناصر (المدير)',
      password: 'pass1234',
    });
    assert.equal(initialAdmin.id, 1);
    assert.equal(initialAdmin.role, 'admin');
    assert.equal(financeService.needsInitialSetup(db), false);
    assert.ok(financeService.loginWithPin(db, 'pass1234') !== null);
    assert.ok(financeService.loginWithCredentials(db, 'أبو ناصر (المدير)', 'pass1234') !== null);
    assert.equal(financeService.loginWithCredentials(db, 'اسم خاطئ', 'pass1234'), null);
    console.log('✓ First-time admin onboarding & credentials login tests passed');

    // 1. Date Utils Tests
    const utcSql = '2026-11-28 00:30:00';
    const parsedSql = parseUtcDate(utcSql);
    assert.ok(parsedSql instanceof Date, 'SQLite UTC timestamp should parse to Date');
    assert.ok(formatTableDateTime(utcSql).includes(':'), 'Table date format should include time');
    assert.ok(formatFullDateTime(utcSql).includes('-'), 'Full date format should include date');
    assert.match(formatExcelDateTime(utcSql), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    const localDay = toLocalDateString(new Date(2026, 10, 28, 12, 0, 0));
    assert.equal(localDay, '2026-11-28');
    const bounds = getLocalDayBoundsUtc(localDay);
    assert.ok(bounds.startIso < bounds.endIso, 'Local day bounds should span 24h in UTC ISO');
    console.log('✓ Date utilities tests passed');

    // 2. Inventory (Auto Spare Parts) + Low Stock Beacon Tests
    const brakePads = inventoryService.savePart(
      db,
      {
        name: 'طقم فحمات بريك أمامي كامري',
        oem_number: '04465-33471',
        brand: 'Toyota Genuine',
        category: 'فرامل وهوبات',
        car_make: 'تويوتا',
        car_model: 'كامري',
        year_range: '2018-2024',
        condition: 'genuine',
        shelf_location: 'A-12',
        cost_price: 25,
        retail_price: 40,
        wholesale_price: 34,
        quantity: 4,
        min_stock: 2,
      },
      'أبو ناصر (المدير)'
    );

    const serviceItem = inventoryService.savePart(
      db,
      {
        name: 'أجرة تركيب وفحص',
        category: 'خدمات وتركيب',
        cost_price: 0,
        retail_price: 10,
        quantity: 0,
        is_unlimited: true,
      },
      'أبو ناصر (المدير)'
    );

    assert.equal(inventoryService.getLowStockParts(db).length, 0);
    console.log('✓ Auto parts inventory creation passed');

    // 3. Customers (Vehicle + VIN) + Sequential Invoice Numbering + Anti-COUNT(*) collision check
    const workshop = financeService.saveCustomer(
      db,
      {
        name: 'كراج أبو أحمد',
        phone: '0795555555',
        customer_type: 'workshop',
        car_make: 'تويوتا',
        car_model: 'كامري',
        car_year: '2021',
        plate_number: '12-34567',
        vin_number: '4t1b11hkxju123456',
      },
      'أبو ناصر (المدير)'
    );
    assert.equal(workshop.vin_number, '4T1B11HKXJU123456');
    assert.equal(financeService.listCustomers(db, '4T1B11HKXJU123456').length, 1);

    const inv1 = posService.createInvoice(db, {
      customerId: workshop.id,
      userId: 1,
      userName: 'أبو ناصر (المدير)',
      priceTier: 'wholesale',
      items: [
        { partId: brakePads.id, partName: brakePads.name, quantity: 2, unitPrice: 34 },
        { partId: serviceItem.id, partName: serviceItem.name, quantity: 1, unitPrice: 12, isUnlimited: true },
      ],
      paymentMethod: 'split',
      cashPaid: 50,
      cardPaid: 0,
      cliqPaid: 0,
      creditAmount: 30,
    });

    const historyParts = financeService.getCustomerPurchasedParts(db, workshop.id);
    assert.equal(historyParts.length, 2, 'Customer purchased parts history should include both items');
    assert.ok(historyParts.some((p) => p.part_name === brakePads.name));

    const year = new Date().getFullYear();
    assert.equal(inv1.invoice_number, `INV-${year}-00001`);
    assert.equal(inv1.is_posted, 0, 'POS invoices must start unposted (is_posted = 0)');
    assert.equal(inv1.total_amount, 80);
    assert.equal(inv1.total_cost, 50);
    assert.equal(inv1.net_profit, 30);

    // Check low stock beacon triggered (4 - 2 = 2 <= 2) and unlimited service excluded
    const lowStock = inventoryService.getLowStockParts(db);
    assert.equal(lowStock.length, 1);
    assert.equal(lowStock[0].id, brakePads.id);

    // Create invoice 2, delete invoice 1 manually to simulate deletion gap, verify invoice 3 gets 00003 (not 00002!)
    const inv2 = posService.createInvoice(db, {
      customerId: null,
      userId: 1,
      userName: 'أبو ناصر (المدير)',
      items: [{ partId: brakePads.id, partName: brakePads.name, quantity: 1, unitPrice: 40 }],
      paymentMethod: 'cash',
    });
    assert.equal(inv2.invoice_number, `INV-${year}-00002`);

    db.run('DELETE FROM invoices WHERE id = ?', [inv1.id], true);
    const inv3 = posService.createInvoice(db, {
      customerId: null,
      userId: 1,
      userName: 'أبو ناصر (المدير)',
      items: [{ partId: brakePads.id, partName: brakePads.name, quantity: 1, unitPrice: 40 }],
      paymentMethod: 'cash',
    });
    assert.equal(inv3.invoice_number, `INV-${year}-00003`, 'Must use MAX suffix + 1, not COUNT(*)');

    // Return invoice 3 and confirm stock is restored
    const returnedInv3 = posService.returnInvoice(db, inv3.id, 'أبو ناصر (المدير)', 'خطأ عميل');
    assert.equal(returnedInv3.status, 'returned');
    const updatedPart = inventoryService.findPartByBarcodeOrOem(db, brakePads.barcode)!;
    assert.equal(updatedPart.quantity, 1, 'Returning invoice 3 must restore its 1 unit back to stock');
    console.log('✓ Sequential numbering, split payment, low-stock beacon & returns passed');

    // 4. Cash Settlement & Opening Balance Rollover Tests
    posService.updateOpeningBalance(db, 100, 'manual_edit', 'رصيد الصباح', 'أبو ناصر (المدير)');
    const summaryBefore = posService.getSettlementSummary(db);
    assert.equal(summaryBefore.openingBalance, 100);
    assert.equal(summaryBefore.unpostedCashSales, 40); // inv2 cash=40 (inv3 is returned)
    assert.equal(summaryBefore.expectedDrawerCash, 140);

    const historyRow = posService.postCashSettlement(db, {
      openingBalance: summaryBefore.openingBalance,
      cashReceipts: summaryBefore.autoCashReceipts,
      actualCountedCash: 140,
      userName: 'أبو ناصر (المدير)',
    });
    assert.equal(historyRow.previous_balance, 100);
    assert.equal(historyRow.cash_receipts_added, 40);
    assert.equal(historyRow.new_balance, 140);
    assert.equal(historyRow.variance, 0);

    const summaryAfter = posService.getSettlementSummary(db);
    assert.equal(summaryAfter.openingBalance, 140);
    assert.equal(summaryAfter.autoCashReceipts, 0);
    assert.equal(summaryAfter.unpostedInvoicesCount, 0);
    assert.ok(posService.getOpeningBalanceHistory(db).length >= 2);
    console.log('✓ Cash settlement & opening balance history tests passed');

    // 5. Compressed Backup (.sqlite.gz) + Pruning + Quick Check + Restore Tests
    const backupService = new BackupService(db, backupDir, wasmPath);
    const gzBackup = await backupService.createCompressedAutoBackup();
    assert.ok(fs.existsSync(gzBackup.fullPath));
    assert.ok(gzBackup.filename.endsWith('.sqlite.gz'));

    // Test corruption rejection
    const corruptPath = path.join(tempDir, 'corrupt.sqlite');
    fs.writeFileSync(corruptPath, Buffer.from('not a valid sqlite file'));
    await assert.rejects(() => backupService.restoreBackup(corruptPath));

    // Mutate DB then restore from valid .sqlite.gz
    posService.updateOpeningBalance(db, 999, 'manual_edit', 'اختبار قبل الاسترجاع', 'أبو ناصر (المدير)');
    await backupService.restoreBackup(gzBackup.fullPath);
    assert.equal(db.getAllSettings().openingBalance, 140, 'Restore must roll back DB state cleanly');
    console.log('✓ Compressed backup, quick_check validation & restore tests passed');

    // 6. Excel Export (7 sheets) Test
    const xlsxPath = path.join(tempDir, 'accounting-report.xlsx');
    await exportAccountingWorkbook(db, xlsxPath, bounds.startIso, bounds.endIso);
    assert.ok(fs.existsSync(xlsxPath));
    assert.ok(fs.statSync(xlsxPath).size > 2000);
    console.log('✓ Excel 7-sheet accounting export test passed');

    // 7. Live Bundle Auto-Updater (compareVersions -> packAppBundle -> extractAndVerifyTpkg -> promoteStagingToLive)
    assert.equal(compareVersions('1.0.2', '1.0.1'), 1);
    assert.equal(compareVersions('v1.2.0', '1.2.0'), 0);
    assert.equal(compareVersions('1.0.9', '1.1.0'), -1);

    const fakeRepoDir = path.join(tempDir, 'fake-repo');
    const fakeDist = path.join(fakeRepoDir, 'dist');
    const fakeMainDir = path.join(fakeRepoDir, 'dist-electron', 'main');
    fs.mkdirSync(fakeDist, { recursive: true });
    fs.mkdirSync(fakeMainDir, { recursive: true });
    fs.writeFileSync(path.join(fakeRepoDir, 'package.json'), JSON.stringify({ version: '1.2.3' }));
    fs.writeFileSync(path.join(fakeDist, 'index.html'), '<html><body>v1.2.3</body></html>');
    fs.writeFileSync(path.join(fakeMainDir, 'main.js'), 'console.log("v1.2.3");');

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { packAppBundle } = require(path.resolve(process.cwd(), 'scripts', 'pack-update-bundle.js'));
    const tpkgOut = path.join(tempDir, 'nasserfarroukh-update.tpkg');
    const packed = packAppBundle(fakeRepoDir, tpkgOut);
    assert.equal(packed.version, '1.2.3');
    assert.equal(packed.fileCount, 2);
    assert.ok(fs.existsSync(tpkgOut));

    const userDataMock = path.join(tempDir, 'mock-user-data');
    const stagingDir = path.join(userDataMock, 'live-update-staging');
    const liveDir = path.join(userDataMock, 'live-update');

    // Pre-existing live-update v1.0.0 should be cleanly replaced by promoteStagingToLive
    fs.mkdirSync(path.join(liveDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(liveDir, 'manifest.json'), JSON.stringify({ version: '1.0.0' }));

    const manifest = extractAndVerifyTpkg(tpkgOut, stagingDir, '1.2.3');
    assert.equal(manifest.version, '1.2.3');
    assert.equal(isStagingReadyForVersion(stagingDir, '1.2.3'), true);

    promoteStagingToLive(userDataMock);
    assert.ok(!fs.existsSync(stagingDir), 'Staging dir should be moved to live-update');
    assert.ok(fs.existsSync(path.join(liveDir, 'dist', 'index.html')));
    assert.ok(fs.existsSync(path.join(liveDir, 'dist-electron', 'main', 'main.js')));
    const liveManifest = JSON.parse(fs.readFileSync(path.join(liveDir, 'manifest.json'), 'utf8'));
    assert.equal(liveManifest.version, '1.2.3');

    // Security test: reject SHA-256 mismatch
    const tamperedBytes = Buffer.from('tampered-payload');
    const badMeta = Buffer.from(
      JSON.stringify({
        format: TPKG_MAGIC,
        version: '1.2.3',
        builtAt: new Date().toISOString(),
        files: [{ path: 'dist/index.html', size: tamperedBytes.length, sha256: '0'.repeat(64) }],
      })
    );
    const badLen = Buffer.alloc(4);
    badLen.writeUInt32BE(badMeta.length, 0);
    const badPkg = zlib.gzipSync(Buffer.concat([Buffer.from(TPKG_MAGIC), badLen, badMeta, tamperedBytes]));
    const badPkgPath = path.join(tempDir, 'bad-sha.tpkg');
    fs.writeFileSync(badPkgPath, badPkg);
    assert.throws(() => extractAndVerifyTpkg(badPkgPath, stagingDir, '1.2.3'), /SHA-256/);

    // Security test: reject path traversal ("../evil.js")
    const evilBytes = Buffer.from('evil');
    const evilMeta = Buffer.from(
      JSON.stringify({
        format: TPKG_MAGIC,
        version: '1.2.3',
        builtAt: new Date().toISOString(),
        files: [
          {
            path: '../evil.js',
            size: evilBytes.length,
            sha256: crypto.createHash('sha256').update(evilBytes).digest('hex'),
          },
        ],
      })
    );
    const evilLen = Buffer.alloc(4);
    evilLen.writeUInt32BE(evilMeta.length, 0);
    const evilPkg = zlib.gzipSync(Buffer.concat([Buffer.from(TPKG_MAGIC), evilLen, evilMeta, evilBytes]));
    const evilPkgPath = path.join(tempDir, 'evil-path.tpkg');
    fs.writeFileSync(evilPkgPath, evilPkg);
    assert.throws(() => extractAndVerifyTpkg(evilPkgPath, stagingDir, '1.2.3'), /غير آمن/);

    console.log('✓ Live bundle updater (TPKG1 pack, verify, security & promote) tests passed');

    // 8. Factory Reset test
    db.factoryReset();
    assert.equal(financeService.needsInitialSetup(db), true, 'Factory reset must clear users');
    assert.equal(inventoryService.listParts(db).length, 0, 'Factory reset must clear parts');
    assert.equal(financeService.listCustomers(db).length, 0, 'Factory reset must clear customers');
    console.log('✓ Factory reset test passed');

    // 9. Clean Arabic Error Sanitization test (never leak IPC/technical error codes)
    assert.equal(
      isPrintCanceledMessage("Error invoking remote method 'print:html': Error: Print job canceled"),
      true
    );
    assert.equal(
      formatUserError("Error invoking remote method 'print:html': Error: Print job canceled"),
      'تم إلغاء الطباعة'
    );
    assert.equal(
      formatUserError("Error invoking remote method 'pos:create-invoice': Error: الكمية المطلوبة غير متوفرة"),
      'الكمية المطلوبة غير متوفرة'
    );
    assert.equal(
      formatUserError("Error invoking remote method 'db:save': Error: ENOENT: no such file or directory"),
      'الملف المطلوب غير موجود'
    );
    assert.equal(
      formatUserError('TypeError: Cannot read properties of undefined', 'حدث خطأ في العملية'),
      'حدث خطأ في العملية'
    );
    console.log('✓ Clean Arabic error sanitization test passed');

    // 10. Offline-first Manager Sync Snapshot & Cross-platform AES-256-GCM Encryption test
    // Note: db is freshly reset after step 8, so let's seed an admin, part, and sale to verify snapshot & dirty flag
    const syncAdmin = financeService.setupInitialAdmin(db, {
      storeName: 'متجر المزامنة',
      adminName: 'مدير التجربة',
      password: 'pass1234',
    });
    const syncPart = inventoryService.savePart(
      db,
      {
        name: 'فلتر هواء اختباري',
        oem_number: 'OEM-SYNC-1',
        retail_price: 20,
        wholesale_price: 15,
        cost_price: 10,
        quantity: 8,
        min_stock: 2,
      },
      syncAdmin.name
    );
    posService.createInvoice(db, {
      customerId: null,
      userId: syncAdmin.id,
      userName: syncAdmin.name,
      priceTier: 'retail',
      items: [
        {
          partId: syncPart.id,
          partName: syncPart.name,
          barcode: syncPart.barcode,
          oemNumber: syncPart.oem_number,
          carInfo: '',
          unit: 'قطعة',
          quantity: 2,
          unitPrice: 20,
          discountAmount: 0,
          isUnlimited: false,
        },
      ],
      paymentMethod: 'cash',
      cashPaid: 40,
    });
    assert.equal(db.getSetting('managerSyncDirty'), '1', 'Local sale must mark managerSyncDirty = 1');

    const snapshot = buildManagerSnapshot(db, '1.1.0');
    assert.equal(APP_CONFIG.githubOwner, 'samer20032020-dev');
    assert.ok(
      buildPortalUrl(db, 'abc123', 'pass99', true, '', 'relay').startsWith(
        'https://samer20032020-dev.github.io/nasser-farroukh-pos/#c=abc123'
      )
    );
    assert.ok(
      buildPortalUrl(db, 'abc123', 'pass99', true, '', 'gist').startsWith(
        'https://samer20032020-dev.github.io/nasser-farroukh-pos/#g=abc123'
      )
    );
    assert.equal(snapshot.parts.length, 1);
    assert.equal(snapshot.parts[0].quantity, 6);
    assert.equal(snapshot.invoices.length, 1);
    assert.equal(snapshot.invoices[0].items.length, 1);
    assert.equal(snapshot.daySummary.salesTotal, 40);
    assert.ok(snapshot.auditLogs.length >= 2);

    const secretPass = 'TestSyncKey_99!';
    const envelope = encryptSyncPayload(JSON.stringify(snapshot), secretPass);
    const decryptedNode = JSON.parse(decryptSyncPayload(envelope, secretPass));
    assert.equal(decryptedNode.daySummary.salesTotal, 40);

    // Verify Browser WebCrypto (SubtleCrypto PBKDF2 + AES-GCM) decrypts the exact same envelope
    const keyMaterial = await crypto.webcrypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secretPass),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    const aesKey = await crypto.webcrypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: Buffer.from(envelope.salt, 'base64'),
        iterations: envelope.iter,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainWebBuf = await crypto.webcrypto.subtle.decrypt(
      { name: 'AES-GCM', iv: Buffer.from(envelope.iv, 'base64') },
      aesKey,
      Buffer.from(envelope.ct, 'base64')
    );
    const decryptedBrowser = JSON.parse(new TextDecoder().decode(plainWebBuf));
    assert.equal(decryptedBrowser.parts[0].quantity, 6);
    assert.equal(decryptedBrowser.invoices[0].invoice_number, snapshot.invoices[0].invoice_number);
    console.log('✓ Manager Sync snapshot & AES-256-GCM WebCrypto interoperability test passed');

    // 11. Zero-token Local Portal Server & Standalone WhatsApp HTML Export test
    const htmlExportPath = path.join(tempDir, 'manager-standalone.html');
    exportStandaloneManagerHtml(db, '1.1.3', htmlExportPath);
    assert.equal(fs.existsSync(htmlExportPath), true);
    const exportedHtml = fs.readFileSync(htmlExportPath, 'utf8');
    assert.ok(exportedHtml.includes('window.__NF_EMBEDDED_SNAPSHOT__'));
    assert.ok(exportedHtml.includes('فلتر هواء اختباري'));

    const portalSrv = new LocalPortalService(db, '1.1.3');
    const portalInfo = await portalSrv.start();
    assert.equal(portalInfo.running, true);
    assert.ok(portalInfo.port && portalInfo.port > 0);
    try {
      const apiRes = await fetch(`http://127.0.0.1:${portalInfo.port}/api/snapshot`);
      assert.equal(apiRes.status, 200);
      const apiJson = (await apiRes.json()) as { parts: Array<{ name: string }> };
      assert.equal(apiJson.parts.length, 1);
      assert.equal(apiJson.parts[0].name, 'فلتر هواء اختباري');

      const htmlRes = await fetch(`http://127.0.0.1:${portalInfo.port}/`);
      assert.equal(htmlRes.status, 200);
      const htmlText = await htmlRes.text();
      assert.ok(htmlText.includes('window.__NF_LOCAL_MODE__=true'));
    } finally {
      await portalSrv.stop();
    }
    console.log('✓ Local Wi-Fi Portal & standalone HTML WhatsApp export test passed');

    // 12. Edit & Delete User tests (including FK archival when user has invoices)
    const emp1 = financeService.saveUser(
      db,
      {
        name: 'أحمد كاشير',
        pin: '4455',
        role: 'cashier',
        permissions: syncAdmin.permissions,
      },
      syncAdmin.name
    );
    const updatedEmp1 = financeService.saveUser(
      db,
      {
        id: emp1.id,
        name: 'أحمد المعدل',
        pin: '4466',
        role: 'manager',
        permissions: syncAdmin.permissions,
      },
      syncAdmin.name
    );
    assert.equal(updatedEmp1.name, 'أحمد المعدل');
    assert.equal(updatedEmp1.pin, '4466');
    assert.equal(updatedEmp1.role, 'manager');
    // Deleting current logged-in admin must throw
    assert.throws(
      () => financeService.deleteUser(db, syncAdmin.id, syncAdmin.name, syncAdmin.id),
      /الحساب الذي تستخدمه حالياً/
    );
    // Deleting emp1 (no invoices yet) performs hard delete cleanly
    const delRes1 = financeService.deleteUser(db, emp1.id, syncAdmin.name, syncAdmin.id);
    assert.equal(delRes1.deleted, true);
    assert.equal(delRes1.archived, false);
    assert.equal(financeService.listUsers(db).some((u) => u.id === emp1.id), false);

    // Deleting a user who already issued invoices archives cleanly without FK error & frees PIN
    const emp2 = financeService.saveUser(
      db,
      {
        name: 'خالد المبيعات',
        pin: '7788',
        role: 'cashier',
        permissions: syncAdmin.permissions,
      },
      syncAdmin.name
    );
    posService.createInvoice(db, {
      customerId: null,
      userId: emp2.id,
      userName: emp2.name,
      priceTier: 'retail',
      items: [
        {
          partId: null,
          partName: 'خدمة سريعة',
          barcode: '',
          oemNumber: '',
          carInfo: '',
          unit: 'خدمة',
          quantity: 1,
          unitPrice: 10,
          discountAmount: 0,
          isUnlimited: true,
        },
      ],
      paymentMethod: 'cash',
      cashPaid: 10,
    });
    const delRes2 = financeService.deleteUser(db, emp2.id, syncAdmin.name, syncAdmin.id);
    assert.equal(delRes2.deleted, true);
    assert.equal(delRes2.archived, true);
    assert.equal(financeService.loginWithPin(db, '7788'), null);
    assert.equal(financeService.listUsers(db).some((u) => u.id === emp2.id), false);
    // Freed PIN '7788' can now be reused for a new user
    const emp3 = financeService.saveUser(
      db,
      {
        name: 'موظف جديد',
        pin: '7788',
        role: 'cashier',
        permissions: syncAdmin.permissions,
      },
      syncAdmin.name
    );
    assert.equal(emp3.pin, '7788');
    console.log('✓ Edit & delete user (with invoice history preservation) tests passed');

    // 13. Partial invoice item return test (stock, totals, cash, and full transition)
    const partA = inventoryService.savePart(
      db,
      {
        name: 'بواجي إيريديوم',
        oem_number: 'OEM-RET-A',
        retail_price: 25,
        wholesale_price: 20,
        cost_price: 15,
        quantity: 10,
        min_stock: 2,
      },
      syncAdmin.name
    );
    const partB = inventoryService.savePart(
      db,
      {
        name: 'فلتر زيت أصلي',
        oem_number: 'OEM-RET-B',
        retail_price: 10,
        wholesale_price: 8,
        cost_price: 5,
        quantity: 10,
        min_stock: 2,
      },
      syncAdmin.name
    );
    const multiInv = posService.createInvoice(db, {
      customerId: null,
      userId: syncAdmin.id,
      userName: syncAdmin.name,
      priceTier: 'retail',
      items: [
        {
          partId: partA.id,
          partName: partA.name,
          barcode: partA.barcode,
          oemNumber: partA.oem_number,
          carInfo: '',
          unit: 'قطعة',
          quantity: 2,
          unitPrice: 25,
          discountAmount: 0,
          isUnlimited: false,
        },
        {
          partId: partB.id,
          partName: partB.name,
          barcode: partB.barcode,
          oemNumber: partB.oem_number,
          carInfo: '',
          unit: 'قطعة',
          quantity: 1,
          unitPrice: 10,
          discountAmount: 0,
          isUnlimited: false,
        },
      ],
      paymentMethod: 'cash',
      cashPaid: 60,
    });

    // Return 1 out of 2 of partA
    const afterPartial = posService.returnInvoiceItem(
      db,
      multiInv.id,
      multiInv.items[0].id,
      1,
      syncAdmin.name,
      'غير مطابق'
    );
    assert.equal(afterPartial.status, 'partial_return');
    assert.equal(afterPartial.total_amount, 35);
    assert.equal(afterPartial.cash_paid, 35);
    assert.equal(afterPartial.items[0].returned_quantity, 1);
    const partAAfter = inventoryService.listParts(db).find((p) => p.id === partA.id)!;
    assert.equal(partAAfter.quantity, 9);

    // Return remaining 1 of partA and 1 of partB -> should automatically mark full invoice 'returned'
    posService.returnInvoiceItem(db, multiInv.id, multiInv.items[0].id, 1, syncAdmin.name);
    const afterAll = posService.returnInvoiceItem(db, multiInv.id, multiInv.items[1].id, 1, syncAdmin.name);
    assert.equal(afterAll.status, 'returned');
    assert.equal(afterAll.total_amount, 0);
    assert.equal(inventoryService.listParts(db).find((p) => p.id === partA.id)!.quantity, 10);
    assert.equal(inventoryService.listParts(db).find((p) => p.id === partB.id)!.quantity, 10);
    console.log('✓ Partial invoice item return & accounting tests passed');

    // 14. Decimal & Arabic numeral normalization tests
    assert.equal(normalizeDecimalText('1.25'), '1.25');
    assert.equal(normalizeDecimalText('1.'), '1.');
    assert.equal(normalizeDecimalText('١٫٢٥'), '1.25');
    assert.equal(normalizeDecimalText('١،٢٥'), '1.25');
    assert.equal(normalizeDecimalText('0,50'), '0.50');
    assert.equal(normalizeDecimalText('05'), '5');
    assert.equal(normalizeDecimalText('0.'), '0.');
    assert.equal(normalizeDecimalText('1.2.3'), '1.23');
    assert.equal(normalizeDecimalText('١٢.٥', true), '125');
    console.log('✓ Decimal & Arabic numeral normalization tests passed');
  } finally {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
