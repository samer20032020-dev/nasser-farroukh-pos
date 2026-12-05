(function () {
  'use strict';

  const CONFIG_KEY = 'nf_manager_portal_cfg_v1';
  const SNAPSHOT_KEY = 'nf_manager_portal_snapshot_v1';
  const ETAG_KEY = 'nf_manager_portal_etag_v1';
  const SYNC_FILE = 'nasser-farroukh-pos.enc';
  const RELAY_BASE = 'https://nasser-pos-sync.nasserfarroukh.workers.dev';

  let state = {
    tab: 'today',
    cfg: null,
    snapshot: null,
    invFilter: 'all',
    invSearch: '',
    auditSubTab: 'logs',
    auditSearch: '',
    invDateFilter: 'today',
    invoiceSearch: '',
    finSubTab: 'customers',
    pairError: '',
    loadError: '',
    deferredInstallPrompt: null,
  };

  if (!window.__NF_EMBEDDED_SNAPSHOT__ && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    if (window.__NF_EMBEDDED_SNAPSHOT__) return;
    e.preventDefault();
    state.deferredInstallPrompt = e;
    render();
  });

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function decryptEnvelope(envelope, passphrase) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    const aesKey = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: b64ToBytes(envelope.salt),
        iterations: envelope.iter || 100000,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(envelope.iv) },
      aesKey,
      b64ToBytes(envelope.ct)
    );
    const jsonText = new TextDecoder().decode(plainBuf);
    return JSON.parse(jsonText);
  }

  function loadInitialConfig() {
    if (window.__NF_EMBEDDED_SNAPSHOT__) {
      state.snapshot = window.__NF_EMBEDDED_SNAPSHOT__;
      state.cfg = { embedded: true };
      return;
    }
    if (window.__NF_LOCAL_MODE__) {
      state.cfg = { localMode: true };
      return;
    }
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
    } catch {
      saved = null;
    }
    const applyHashParams = (rawHash) => {
      const clean = (rawHash || '').replace(/^#/, '');
      if (!clean) return false;
      const params = new URLSearchParams(clean);
      const c = (params.get('c') || '').trim();
      const g = (params.get('g') || '').trim();
      const k = (params.get('k') || '').trim();
      if (c) {
        saved = { channelId: c, passphrase: k || (saved && saved.channelId === c ? saved.passphrase : '') };
        localStorage.setItem(CONFIG_KEY, JSON.stringify(saved));
        return true;
      }
      if (g) {
        saved = { gistId: g, passphrase: k || (saved && saved.gistId === g ? saved.passphrase : '') };
        localStorage.setItem(CONFIG_KEY, JSON.stringify(saved));
        return true;
      }
      return false;
    };

    const queryStr = (window.location.search || '').replace(/^\?/, '');
    if (queryStr) applyHashParams(queryStr);
    if (window.location.hash) applyHashParams(window.location.hash);

    // Keep full pairing hash in URL and dynamic manifest start_url so "Add to Home Screen" on iPhone/Android keeps pairing
    if (saved && (saved.channelId || saved.gistId) && saved.passphrase) {
      const idKey = saved.channelId ? 'c=' + encodeURIComponent(saved.channelId) : 'g=' + encodeURIComponent(saved.gistId);
      const targetHash = '#' + idKey + '&k=' + encodeURIComponent(saved.passphrase);
      if (window.location.hash !== targetHash) {
        try {
          history.replaceState(null, '', window.location.pathname + window.location.search + targetHash);
        } catch {}
      }
      updateDynamicManifestStartUrl(window.location.href);
    }

    state.cfg = saved;
    try {
      const cached = localStorage.getItem(SNAPSHOT_KEY);
      if (cached) state.snapshot = JSON.parse(cached);
    } catch {}
  }

  function updateDynamicManifestStartUrl(fullUrl) {
    try {
      const manifestLink = document.querySelector('link[rel="manifest"]');
      if (!manifestLink || !fullUrl) return;
      const baseOrigin = window.location.origin + window.location.pathname.replace(/[^/]*$/, '');
      const dynamicManifest = {
        name: 'متابعة محل ناصر فروخ - نسخة المدير',
        short_name: 'ناصر فروخ',
        description: 'بوابة المدير لمتابعة المخزون، المبيعات، الصندوق، وسجل حركات الموظفين عن بُعد',
        start_url: fullUrl,
        scope: './',
        display: 'standalone',
        dir: 'rtl',
        lang: 'ar',
        background_color: '#0F172A',
        theme_color: '#0F172A',
        icons: [
          { src: baseOrigin + 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: baseOrigin + 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      };
      manifestLink.setAttribute(
        'href',
        'data:application/manifest+json;charset=utf-8,' + encodeURIComponent(JSON.stringify(dynamicManifest))
      );
    } catch {}
  }

  function fmtMoney(n) {
    const store = (state.snapshot && state.snapshot.store) || { currency: 'د.أ', decimals: 3 };
    const val = Number(n || 0).toFixed(store.decimals ?? 3);
    return '<span class="mono">' + esc(val) + '</span> ' + esc(store.currency || 'د.أ');
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = (x) => String(x).padStart(2, '0');
    const h24 = d.getHours();
    const p = h24 >= 12 ? 'م' : 'ص';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(h12) + ':' + pad(d.getMinutes()) + ' ' + p;
  }

  function timeAgoAr(iso) {
    if (!iso) return '';
    const diffMs = Date.now() - new Date(iso).getTime();
    if (diffMs < 60000) return 'الآن';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) return 'منذ ' + mins + ' دقيقة';
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return 'منذ ' + hrs + ' ساعة';
    return 'منذ ' + Math.floor(hrs / 24) + ' يوم';
  }

  async function syncFromCloud(manual) {
    const btn = document.getElementById('refreshBtn');
    const metaEl = document.getElementById('syncMetaEl');
    if (window.__NF_EMBEDDED_SNAPSHOT__) {
      if (btn) btn.classList.add('hidden');
      updateHeaderMeta('نسخة تقارير محفوظة • ' + fmtTime(state.snapshot.syncedAt));
      return;
    }
    if (window.__NF_LOCAL_MODE__) {
      if (btn) btn.disabled = true;
      if (metaEl && manual) metaEl.textContent = 'جاري التحديث المباشر من المحل...';
      try {
        const res = await fetch('./api/snapshot', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        state.snapshot = await res.json();
        render();
        updateHeaderMeta('متصل مباشرة بالمحل • ' + fmtTime(state.snapshot.syncedAt));
      } catch {
        updateHeaderMeta('تعذر الوصول لجهاز المحل — تأكد من الاتصال بنفس الشبكة');
      } finally {
        if (btn) btn.disabled = false;
      }
      return;
    }
    if (!state.cfg || (!state.cfg.channelId && !state.cfg.gistId) || !state.cfg.passphrase) {
      render();
      return;
    }
    if (btn) btn.disabled = true;
    if (metaEl && manual) metaEl.textContent = 'جاري جلب أحدث بيانات المحل...';

    try {
      const savedEtag = localStorage.getItem(ETAG_KEY);
      let envelope = null;
      let newEtag = '';

      if (state.cfg.channelId) {
        const headers = {};
        if (savedEtag && state.snapshot) {
          headers['If-None-Match'] = savedEtag;
        }
        const res = await fetch(RELAY_BASE + '/api/v1/channel/' + encodeURIComponent(state.cfg.channelId), {
          headers,
          cache: 'no-store',
        });
        if (res.status === 304 && state.snapshot) {
          updateHeaderMeta('محدّث • آخر مزامنة ' + timeAgoAr(state.snapshot.syncedAt));
          return;
        }
        if (!res.ok) {
          throw new Error('HTTP ' + res.status);
        }
        newEtag = res.headers.get('etag') || '';
        envelope = await res.json();
      } else {
        const headers = { Accept: 'application/vnd.github+json' };
        if (savedEtag && state.snapshot) {
          headers['If-None-Match'] = savedEtag;
        }

        const res = await fetch('https://api.github.com/gists/' + encodeURIComponent(state.cfg.gistId), {
          headers,
          cache: 'no-store',
        });

        if (res.status === 304 && state.snapshot) {
          updateHeaderMeta('محدّث • آخر مزامنة ' + timeAgoAr(state.snapshot.syncedAt));
          return;
        }
        if (!res.ok) {
          throw new Error('HTTP ' + res.status);
        }

        newEtag = res.headers.get('etag') || '';
        const gist = await res.json();
        const fileObj = gist.files && gist.files[SYNC_FILE];
        if (!fileObj) throw new Error('ملف البيانات غير موجود بعد');

        let rawContent = fileObj.content;
        if (fileObj.truncated && fileObj.raw_url) {
          const rawRes = await fetch(fileObj.raw_url, { cache: 'no-store' });
          rawContent = await rawRes.text();
        }
        envelope = JSON.parse(rawContent);
      }
      const snapshot = await decryptEnvelope(envelope, state.cfg.passphrase);
      state.snapshot = snapshot;
      state.loadError = '';
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
      if (newEtag) localStorage.setItem(ETAG_KEY, newEtag);
      render();
    } catch (err) {
      if (state.snapshot) {
        updateHeaderMeta('عرض آخر نسخة محفوظة (' + timeAgoAr(state.snapshot.syncedAt) + ')');
      } else {
        state.loadError = 'تعذر الاتصال أو قراءة الرابط — تأكد من الإنترنت أو أعد مسح الـ QR';
        updateHeaderMeta(state.loadError);
        render();
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function updateHeaderMeta(customText) {
    const storeEl = document.getElementById('storeNameEl');
    const metaEl = document.getElementById('syncMetaEl');
    if (state.snapshot && state.snapshot.store && storeEl) {
      storeEl.textContent = state.snapshot.store.name;
    }
    if (metaEl) {
      if (customText) {
        metaEl.textContent = customText;
      } else if (state.snapshot) {
        metaEl.textContent = 'آخر مزامنة: ' + timeAgoAr(state.snapshot.syncedAt) + ' (' + fmtTime(state.snapshot.syncedAt) + ')';
      } else {
        metaEl.textContent = 'بوابة المدير عن بُعد';
      }
    }
  }

  function renderSetupScreen() {
    const existingId = (state.cfg && (state.cfg.channelId || state.cfg.gistId)) || '';
    if (existingId && !(state.cfg && state.cfg.passphrase)) {
      return (
        '<div class="card setup-card">' +
        '<h2 style="margin-top:0">إدخال كلمة سر المزامنة</h2>' +
        '<p class="muted" style="line-height:1.7">أدخل كلمة سر تشفير المزامنة المحددة في <strong>إعدادات الكمبيوتر ← تطبيق متابعة المدير</strong> (وليس كلمة سر الكاشير):</p>' +
        (state.pairError ? '<div style="margin:10px 0;padding:10px;border-radius:12px;background:rgba(225,29,72,0.12);color:#e11d48;font-size:12px;font-weight:700">' + esc(state.pairError) + '</div>' : '') +
        '<form id="pairPassForm" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">' +
        '<input id="inpPassOnly" type="password" class="search-box mono" style="margin:0" placeholder="كلمة سر التشفير" required />' +
        '<button type="submit" class="btn-primary">فتح متابعة المحل</button>' +
        '</form></div>'
      );
    }

    return (
      '<div class="card setup-card">' +
      '<h2 style="margin-top:0">تفعيل متابعة المحل على هذا الهاتف</h2>' +
      '<p class="muted" style="line-height:1.8">' +
      'لا يستخدم هذا التطبيق اسم المستخدم أو كلمة سر الكاشير.<br/>' +
      'لتفعيله مرة واحدة: <strong>امسح الـ QR Code</strong> بكاميرا الهاتف من الكمبيوتر (الإعدادات ← تطبيق متابعة المدير)، أو <strong>الصق رابط المتابعة</strong> المرسل لك في واتساب هنا:' +
      '</p>' +
      (state.pairError ? '<div style="margin:10px 0;padding:10px;border-radius:12px;background:rgba(225,29,72,0.12);color:#e11d48;font-size:12px;font-weight:700">' + esc(state.pairError) + '</div>' : '') +
      '<form id="pairForm" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">' +
      '<input id="inpLink" class="search-box mono" style="margin:0;font-size:12px" placeholder="https://samer20032020-dev.github.io/nasser-farroukh-pos/#g=..." required />' +
      '<button type="submit" class="btn-primary">ربط وفتح المتابعة الآن</button>' +
      '</form></div>'
    );
  }

  function isIosSafariNotInstalled() {
    try {
      const ua = navigator.userAgent || '';
      const isIos = /iPhone|iPad|iPod/i.test(ua);
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
      return isIos && !isStandalone;
    } catch {
      return false;
    }
  }

  function renderTodayTab(s) {
    const d = s.daySummary;
    const m = s.monthSummary;
    const payTotal = Math.max(0.001, d.cashSales + d.cardSales + d.cliqSales + d.creditSales);
    const lowStock = s.parts.filter((p) => !p.is_unlimited && Number(p.quantity) <= Number(p.min_stock)).length;

    return (
      (state.deferredInstallPrompt
        ? '<div class="install-banner"><span>ثبّت البوابة كتطبيق على شاشة هاتفك لفتحها بضغطة واحدة</span><button id="installBtn" class="chip active">تثبيت</button></div>'
        : isIosSafariNotInstalled()
          ? '<div class="install-banner" style="flex-direction:column;align-items:stretch"><div><strong>لتثبيت التطبيق على الآيفون:</strong> اضغط زر المشاركة ↑ أسفل Safari ثم اختر <strong>«إضافة إلى الصفحة الرئيسية»</strong>. (وإن احتجت الرابط لاحقاً اضغط نسخ الرابط)</div><button id="copyPairingLinkBtn" class="chip active" style="align-self:flex-start">نسخ رابط المتابعة احتياطاً</button></div>'
          : '') +
      '<div class="kpi-grid">' +
      '<div class="kpi"><div class="kpi-label">مبيعات اليوم (' + esc(d.invoicesCount) + ' فاتورة)</div><div class="kpi-val c-blue">' + fmtMoney(d.salesTotal) + '</div></div>' +
      '<div class="kpi"><div class="kpi-label">صافي أرباح اليوم</div><div class="kpi-val c-green">' + fmtMoney(d.netProfit) + '</div></div>' +
      '<div class="kpi"><div class="kpi-label">الكاش المتوقع في الدرج</div><div class="kpi-val c-amber">' + fmtMoney(d.expectedDrawerCash) + '</div></div>' +
      '<div class="kpi"><div class="kpi-label">مصاريف اليوم</div><div class="kpi-val c-rose">' + fmtMoney(d.expensesTotal) + '</div></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="section-title"><span>الوردية الحالية وتفاصيل الصندوق</span>' +
      (s.activeShift
        ? '<span class="badge badge-ok">مفتوحة: ' + esc(s.activeShift.user_name) + '</span>'
        : '<span class="badge badge-warn">لا توجد وردية مفتوحة الآن</span>') +
      '</div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">نقدي (كاش) اليوم</span><strong>' + fmtMoney(d.cashSales) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">بطاقة بنكية</span><strong>' + fmtMoney(d.cardSales) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">CliQ</span><strong>' + fmtMoney(d.cliqSales) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">مبيعات آجل (ذمم)</span><strong>' + fmtMoney(d.creditSales) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">سندات قبض اليوم</span><strong>' + fmtMoney(d.debtReceiptsTotal) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0"><span class="muted">الرصيد الافتتاحي المعتمد</span><strong>' + fmtMoney(d.openingBalance) + '</strong></div>' +
      '<div class="muted" style="margin-top:6px">نسبة الكاش: ' + Math.round((d.cashSales / payTotal) * 100) + '% • المرتجعات اليوم: ' + esc(d.returnsCount) + '</div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="section-title"><span>ملخص الشهر والمخزون العام</span><span class="badge ' + (lowStock > 0 ? 'badge-bad' : 'badge-ok') + '">' + lowStock + ' نواقص بالمخزون</span></div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">مبيعات آخر 30 يوم (' + esc(m.invoicesCount) + ' فاتورة)</span><strong>' + fmtMoney(m.salesTotal) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">إجمالي ربح 30 يوم</span><strong class="c-green">' + fmtMoney(m.netProfit) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">ذمم العملاء للمحل</span><strong class="c-amber">' + fmtMoney(m.totalReceivables) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span class="muted">مستحقات الموردين</span><strong class="c-rose">' + fmtMoney(m.totalPayables) + '</strong></div>' +
      '<div class="row-between" style="padding:6px 0"><span class="muted">قيمة البضاعة بالتكلفة / المفرق</span><span>' + fmtMoney(m.inventoryCostValue) + ' / ' + fmtMoney(m.inventoryRetailValue) + '</span></div>' +
      '</div>'
    );
  }

  function renderInventoryTab(s) {
    const q = state.invSearch.trim().toLowerCase();
    const list = s.parts.filter((p) => {
      if (state.invFilter === 'low' && (p.is_unlimited || Number(p.quantity) > Number(p.min_stock))) return false;
      if (state.invFilter === 'out' && (p.is_unlimited || Number(p.quantity) > 0)) return false;
      if (!q) return true;
      return [p.name, p.oem_number, p.barcode, p.brand, p.car_make, p.car_model, p.shelf_location]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });

    const cards = list.slice(0, 120).map((p) => {
      const qty = Number(p.quantity);
      const min = Number(p.min_stock);
      const cls = p.is_unlimited ? 'badge-info' : qty <= 0 ? 'badge-bad' : qty <= min ? 'badge-warn' : 'badge-ok';
      const qtyTxt = p.is_unlimited ? 'مفتوح' : qty + ' ' + esc(p.unit || 'حبة');
      return (
        '<div class="list-item">' +
        '<div class="row-between">' +
        '<div><div style="font-weight:800;font-size:13.5px">' + esc(p.name) + '</div>' +
        '<div class="muted">' + esc([p.brand, p.car_make, p.car_model, p.year_range].filter(Boolean).join(' • ')) + '</div>' +
        '<div class="muted mono" style="margin-top:2px">' + esc([p.oem_number ? 'OEM: ' + p.oem_number : '', p.shelf_location ? 'رف: ' + p.shelf_location : ''].filter(Boolean).join(' | ')) + '</div></div>' +
        '<span class="badge ' + cls + '" style="font-size:13px">' + esc(qtyTxt) + '</span>' +
        '</div>' +
        '<div class="row-between" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);font-size:11.5px">' +
        '<span>مفرق: <strong>' + fmtMoney(p.retail_price) + '</strong></span>' +
        '<span>جملة: <strong>' + fmtMoney(p.wholesale_price) + '</strong></span>' +
        '<span class="muted">تكلفة: ' + fmtMoney(p.cost_price) + '</span>' +
        '</div></div>'
      );
    }).join('');

    return (
      '<input id="invSearchInp" class="search-box" placeholder="ابحث باسم القطعة، رقم OEM، الباركود، أو السيارة..." value="' + esc(state.invSearch) + '" />' +
      '<div class="chips">' +
      '<button type="button" class="chip ' + (state.invFilter === 'all' ? 'active' : '') + '" data-invfilter="all">الكل (' + s.parts.length + ')</button>' +
      '<button type="button" class="chip ' + (state.invFilter === 'low' ? 'active' : '') + '" data-invfilter="low">النواقص (' + s.parts.filter((p) => !p.is_unlimited && p.quantity <= p.min_stock).length + ')</button>' +
      '<button type="button" class="chip ' + (state.invFilter === 'out' ? 'active' : '') + '" data-invfilter="out">نفدت (' + s.parts.filter((p) => !p.is_unlimited && p.quantity <= 0).length + ')</button>' +
      '</div>' +
      (cards || '<div class="card muted" style="text-align:center">لا توجد قطع مطابقة للبحث</div>')
    );
  }

  function renderAuditTab(s) {
    const q = state.auditSearch.trim().toLowerCase();
    const logsHtml = (s.auditLogs || [])
      .filter((l) => !q || (l.user_name + ' ' + l.details + ' ' + l.action).toLowerCase().includes(q))
      .slice(0, 150)
      .map((l) => (
        '<div class="list-item">' +
        '<div class="row-between"><strong>' + esc(l.user_name) + '</strong><span class="muted mono">' + esc(fmtTime(l.created_at)) + '</span></div>' +
        '<div style="font-size:12.5px;margin-top:4px">' + esc(l.details) + '</div>' +
        '</div>'
      )).join('');

    const shiftsHtml = (s.shifts || []).map((sh) => {
      const variance = Number(sh.variance || 0);
      const varCls = variance === 0 ? 'badge-ok' : variance > 0 ? 'badge-info' : 'badge-bad';
      return (
        '<div class="list-item">' +
        '<div class="row-between"><strong>' + esc(sh.user_name) + '</strong><span class="badge ' + (sh.status === 'open' ? 'badge-ok' : 'badge-info') + '">' + (sh.status === 'open' ? 'مفتوحة' : 'مغلقة') + '</span></div>' +
        '<div class="muted" style="margin-top:4px">فتح: <span class="mono">' + esc(fmtTime(sh.opened_at)) + '</span>' + (sh.closed_at ? ' • إغلاق: <span class="mono">' + esc(fmtTime(sh.closed_at)) + '</span>' : '') + '</div>' +
        '<div class="row-between" style="margin-top:6px;font-size:12px"><span>افتتاحي: ' + fmtMoney(sh.opening_cash) + '</span><span>متوقع: ' + fmtMoney(sh.expected_cash) + '</span>' +
        (sh.status === 'closed' ? '<span class="badge ' + varCls + '">الفرق: ' + fmtMoney(variance) + '</span>' : '') +
        '</div></div>'
      );
    }).join('');

    return (
      '<div class="chips">' +
      '<button type="button" class="chip ' + (state.auditSubTab === 'logs' ? 'active' : '') + '" data-auditsub="logs">سجل حركات الموظفين (' + (s.auditLogs || []).length + ')</button>' +
      '<button type="button" class="chip ' + (state.auditSubTab === 'shifts' ? 'active' : '') + '" data-auditsub="shifts">سجل الورديات (' + (s.shifts || []).length + ')</button>' +
      '</div>' +
      (state.auditSubTab === 'logs'
        ? '<input id="auditSearchInp" class="search-box" placeholder="ابحث باسم الموظف أو الحركة (إرجاع، تعديل، بيع)..." value="' + esc(state.auditSearch) + '" />' +
          (logsHtml || '<div class="card muted" style="text-align:center">لا توجد حركات مطابقة</div>')
        : shiftsHtml || '<div class="card muted" style="text-align:center">لا توجد ورديات مسجلة</div>')
    );
  }

  function renderInvoicesTab(s) {
    const q = state.invoiceSearch.trim().toLowerCase();
    const todayDate = (s.daySummary && s.daySummary.dateLabel) || '';
    const payLabels = { cash: 'نقدي', card: 'بطاقة', cliq: 'CliQ', credit: 'ذمم', split: 'مقسم' };

    const filtered = (s.invoices || []).filter((inv) => {
      if (state.invDateFilter === 'today') {
        const d = new Date(inv.created_at);
        const pad = (x) => String(x).padStart(2, '0');
        const localDay = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
        if (todayDate && localDay !== todayDate) return false;
      }
      if (!q) return true;
      return (inv.invoice_number + ' ' + inv.customer_name + ' ' + inv.user_name).toLowerCase().includes(q);
    });

    const cards = filtered.slice(0, 120).map((inv) => (
      '<div class="list-item" data-invid="' + inv.id + '" style="cursor:pointer">' +
      '<div class="row-between">' +
      '<div><strong class="mono">' + esc(inv.invoice_number) + '</strong> <span class="badge ' + (inv.status === 'returned' ? 'badge-bad' : 'badge-ok') + '">' + (inv.status === 'returned' ? 'مرتجعة' : esc(payLabels[inv.payment_method] || inv.payment_method)) + '</span>' +
      '<div class="muted" style="margin-top:3px">' + esc(inv.customer_name) + ' • الموظف: ' + esc(inv.user_name) + '</div></div>' +
      '<div style="text-align:left"><div style="font-weight:800">' + fmtMoney(inv.total_amount) + '</div><div class="muted mono">' + esc(fmtTime(inv.created_at)) + '</div></div>' +
      '</div></div>'
    )).join('');

    return (
      '<input id="invListSearch" class="search-box" placeholder="ابحث برقم الفاتورة، العميل، أو الموظف..." value="' + esc(state.invoiceSearch) + '" />' +
      '<div class="chips">' +
      '<button type="button" class="chip ' + (state.invDateFilter === 'today' ? 'active' : '') + '" data-invdate="today">فواتير اليوم</button>' +
      '<button type="button" class="chip ' + (state.invDateFilter === 'all' ? 'active' : '') + '" data-invdate="all">كل المحفوظة (' + (s.invoices || []).length + ')</button>' +
      '</div>' +
      (cards || '<div class="card muted" style="text-align:center">لا توجد فواتير مطابقة</div>')
    );
  }

  function renderFinanceTab(s) {
    let body = '';
    if (state.finSubTab === 'customers') {
      const sorted = (s.customers || []).slice().sort((a, b) => Number(b.balance) - Number(a.balance));
      body = sorted.map((c) => (
        '<div class="list-item"><div class="row-between">' +
        '<div><strong>' + esc(c.name) + '</strong><div class="muted">' + esc([c.phone, c.car_info].filter(Boolean).join(' • ')) + '</div></div>' +
        '<span class="badge ' + (Number(c.balance) > 0 ? 'badge-bad' : 'badge-ok') + '">' + fmtMoney(c.balance) + '</span>' +
        '</div></div>'
      )).join('') || '<div class="card muted">لا يوجد عملاء مسجلون</div>';
    } else if (state.finSubTab === 'suppliers') {
      body = (s.suppliers || []).map((sup) => (
        '<div class="list-item"><div class="row-between">' +
        '<div><strong>' + esc(sup.name) + '</strong><div class="muted">' + esc([sup.company, sup.phone].filter(Boolean).join(' • ')) + '</div></div>' +
        '<span class="badge ' + (Number(sup.balance) > 0 ? 'badge-warn' : 'badge-ok') + '">' + fmtMoney(sup.balance) + '</span>' +
        '</div></div>'
      )).join('') || '<div class="card muted">لا يوجد موردون</div>';
    } else {
      body = (s.expenses || []).map((e) => (
        '<div class="list-item"><div class="row-between">' +
        '<div><strong>' + esc(e.category) + '</strong><div class="muted">' + esc(e.description || '—') + ' • ' + esc(e.user_name) + '</div></div>' +
        '<div style="text-align:left"><strong class="c-rose">' + fmtMoney(e.amount) + '</strong><div class="muted mono">' + esc(fmtTime(e.created_at)) + '</div></div>' +
        '</div></div>'
      )).join('') || '<div class="card muted">لا توجد مصاريف مسجلة</div>';
    }

    return (
      '<div class="chips">' +
      '<button type="button" class="chip ' + (state.finSubTab === 'customers' ? 'active' : '') + '" data-finsub="customers">العملاء والذمم</button>' +
      '<button type="button" class="chip ' + (state.finSubTab === 'suppliers' ? 'active' : '') + '" data-finsub="suppliers">الموردين</button>' +
      '<button type="button" class="chip ' + (state.finSubTab === 'expenses' ? 'active' : '') + '" data-finsub="expenses">المصاريف</button>' +
      '</div>' + body
    );
  }

  function openInvoiceModal(inv) {
    const modal = document.getElementById('modalRoot');
    if (!modal || !inv) return;
    const itemsHtml = (inv.items || []).map((it) => (
      '<div class="row-between" style="padding:7px 0;border-bottom:1px solid var(--border);font-size:12.5px">' +
      '<div><strong>' + esc(it.part_name) + '</strong><div class="muted mono">' + esc(it.oem_number || '') + ' × ' + esc(it.quantity) + '</div></div>' +
      '<strong>' + fmtMoney(it.total_price) + '</strong></div>'
    )).join('');

    modal.innerHTML =
      '<div class="modal-sheet">' +
      '<div class="row-between" style="margin-bottom:10px">' +
      '<div><strong class="mono" style="font-size:15px">' + esc(inv.invoice_number) + '</strong><div class="muted">' + esc(inv.customer_name) + ' • ' + esc(inv.user_name) + ' • ' + esc(fmtTime(inv.created_at)) + '</div></div>' +
      '<button id="closeModalBtn" class="chip">إغلاق</button></div>' +
      itemsHtml +
      '<div style="margin-top:10px;display:flex;flex-direction:column;gap:5px;font-size:13px">' +
      '<div class="row-between"><span class="muted">الإجمالي</span><strong>' + fmtMoney(inv.total_amount) + '</strong></div>' +
      '<div class="row-between"><span class="muted">صافي الربح</span><strong class="c-green">' + fmtMoney(inv.net_profit) + '</strong></div>' +
      (Number(inv.remaining_amount) > 0 ? '<div class="row-between"><span class="muted">المتبقي ذمة</span><strong class="c-rose">' + fmtMoney(inv.remaining_amount) + '</strong></div>' : '') +
      '</div></div>';
    modal.classList.remove('hidden');
    document.getElementById('closeModalBtn').onclick = () => modal.classList.add('hidden');
    modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
  }

  function render() {
    const main = document.getElementById('appMain');
    const nav = document.getElementById('bottomNav');
    if (!main || !nav) return;

    if (!window.__NF_EMBEDDED_SNAPSHOT__ && !window.__NF_LOCAL_MODE__ && (!state.cfg || (!state.cfg.channelId && !state.cfg.gistId) || !state.cfg.passphrase)) {
      nav.classList.add('hidden');
      main.innerHTML = renderSetupScreen();
      const form = document.getElementById('pairForm');
      if (form) {
        form.onsubmit = function (e) {
          e.preventDefault();
          const raw = (document.getElementById('inpLink').value || '').trim();
          let c = '';
          let g = '';
          let k = '';
          try {
            const hashPart = raw.includes('#') ? raw.split('#')[1] : raw.includes('?') ? raw.split('?')[1] : raw;
            const params = new URLSearchParams(hashPart);
            c = (params.get('c') || '').trim();
            g = (params.get('g') || '').trim();
            k = (params.get('k') || '').trim();
          } catch {}
          if ((!c && !g) || !k) {
            state.pairError = 'الرجاء لصق رابط المتابعة الكامل المرسل من الكمبيوتر (أو مسح QR بالكاميرا)، وليس اسم المستخدم وكلمة سر الكاشير.';
            render();
            return;
          }
          state.pairError = '';
          state.cfg = c ? { channelId: c, passphrase: k } : { gistId: g, passphrase: k };
          localStorage.setItem(CONFIG_KEY, JSON.stringify(state.cfg));
          const idKey = c ? 'c=' + encodeURIComponent(c) : 'g=' + encodeURIComponent(g);
          const targetHash = '#' + idKey + '&k=' + encodeURIComponent(k);
          try {
            history.replaceState(null, '', window.location.pathname + window.location.search + targetHash);
          } catch {}
          updateDynamicManifestStartUrl(window.location.href);
          syncFromCloud(true);
        };
      }
      const passForm = document.getElementById('pairPassForm');
      if (passForm) {
        passForm.onsubmit = function (e) {
          e.preventDefault();
          const p = (document.getElementById('inpPassOnly').value || '').trim();
          if (!p) return;
          state.pairError = '';
          state.cfg = { ...state.cfg, passphrase: p };
          localStorage.setItem(CONFIG_KEY, JSON.stringify(state.cfg));
          syncFromCloud(true);
        };
      }
      return;
    }

    if (!state.snapshot) {
      nav.classList.add('hidden');
      if (state.loadError) {
        main.innerHTML =
          '<div class="card setup-card"><h3 style="margin-top:0">تعذر تحميل بيانات المحل</h3>' +
          '<p class="muted">' + esc(state.loadError) + '</p>' +
          '<div style="display:flex;gap:8px;margin-top:12px">' +
          '<button id="retryLoadBtn" class="btn-primary" style="flex:1">إعادة المحاولة</button>' +
          '<button id="resetPairBtn" class="chip" style="padding:12px">تغيير الرابط</button>' +
          '</div></div>';
        document.getElementById('retryLoadBtn').onclick = () => { state.loadError = ''; render(); syncFromCloud(true); };
        document.getElementById('resetPairBtn').onclick = () => {
          localStorage.removeItem(CONFIG_KEY);
          state.cfg = null;
          state.loadError = '';
          render();
        };
        return;
      }
      main.innerHTML = '<div class="card" style="text-align:center;padding:30px">جاري تحميل وفك تشفير بيانات المحل...</div>';
      return;
    }

    updateHeaderMeta();
    nav.classList.remove('hidden');

    if (state.tab === 'today') main.innerHTML = renderTodayTab(state.snapshot);
    else if (state.tab === 'inventory') main.innerHTML = renderInventoryTab(state.snapshot);
    else if (state.tab === 'audit') main.innerHTML = renderAuditTab(state.snapshot);
    else if (state.tab === 'invoices') main.innerHTML = renderInvoicesTab(state.snapshot);
    else if (state.tab === 'finance') main.innerHTML = renderFinanceTab(state.snapshot);

    wireTabEvents();
  }

  function wireTabEvents() {
    const copyPairingLinkBtn = document.getElementById('copyPairingLinkBtn');
    if (copyPairingLinkBtn && state.cfg && (state.cfg.channelId || state.cfg.gistId) && state.cfg.passphrase) {
      copyPairingLinkBtn.onclick = async () => {
        const idKey = state.cfg.channelId
          ? 'c=' + encodeURIComponent(state.cfg.channelId)
          : 'g=' + encodeURIComponent(state.cfg.gistId);
        const link =
          window.location.origin +
          window.location.pathname +
          '#' +
          idKey +
          '&k=' +
          encodeURIComponent(state.cfg.passphrase);
        try {
          await navigator.clipboard.writeText(link);
          copyPairingLinkBtn.textContent = 'تم نسخ الرابط ✓';
        } catch {
          prompt('انسخ الرابط:', link);
        }
      };
    }

    const installBtn = document.getElementById('installBtn');
    if (installBtn && state.deferredInstallPrompt) {
      installBtn.onclick = async () => {
        state.deferredInstallPrompt.prompt();
        await state.deferredInstallPrompt.userChoice;
        state.deferredInstallPrompt = null;
        render();
      };
    }

    const invSearchInp = document.getElementById('invSearchInp');
    if (invSearchInp) {
      invSearchInp.oninput = (e) => {
        state.invSearch = e.target.value;
        render();
        const el = document.getElementById('invSearchInp');
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
      };
    }
    document.querySelectorAll('[data-invfilter]').forEach((b) => {
      b.onclick = () => { state.invFilter = b.dataset.invfilter; render(); };
    });

    const auditSearchInp = document.getElementById('auditSearchInp');
    if (auditSearchInp) {
      auditSearchInp.oninput = (e) => {
        state.auditSearch = e.target.value;
        render();
        const el = document.getElementById('auditSearchInp');
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
      };
    }
    document.querySelectorAll('[data-auditsub]').forEach((b) => {
      b.onclick = () => { state.auditSubTab = b.dataset.auditsub; render(); };
    });

    const invListSearch = document.getElementById('invListSearch');
    if (invListSearch) {
      invListSearch.oninput = (e) => {
        state.invoiceSearch = e.target.value;
        render();
        const el = document.getElementById('invListSearch');
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
      };
    }
    document.querySelectorAll('[data-invdate]').forEach((b) => {
      b.onclick = () => { state.invDateFilter = b.dataset.invdate; render(); };
    });
    document.querySelectorAll('[data-invid]').forEach((el) => {
      el.onclick = () => {
        const id = Number(el.dataset.invid);
        const inv = (state.snapshot.invoices || []).find((x) => x.id === id);
        if (inv) openInvoiceModal(inv);
      };
    });

    document.querySelectorAll('[data-finsub]').forEach((b) => {
      b.onclick = () => { state.finSubTab = b.dataset.finsub; render(); };
    });
  }

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      render();
    };
  });

  document.getElementById('refreshBtn').onclick = () => syncFromCloud(true);

  loadInitialConfig();
  render();
  syncFromCloud(false);
})();
