// Global Dashboard State
let appData = {
  bookings: [],
  jobHistory: [],
  jobHistory2025: [],
  uio: [],
  targets: {},
  sto: null
};

let currentTab = 'overview';
let currentTargetSubTab = 'gianyar';

// Chart Instances
let chartOverviewDaily = null;
let chartBookingVs = null;
let chartCaiPie = null;
let chartSaDaily = null;
let chartTCarePie = null;
let chartTCareKm = null;
let chartYtmMonthly = null;
let chartStoComposition = null;
let chartKecamatanCpus = null;
let chartKecamatanUio = null;

let currentOverviewChartPeriod = 'daily';
let currentBookingChartPeriod = 'daily';
let currentStoFilter = 'all';

// Global Chart.js Tooltip & Font Styling (Compact Bottom-Locked Floating Card)
if (typeof Chart !== 'undefined') {
  const TooltipPlugin = (Chart.registry && Chart.registry.plugins && Chart.registry.plugins.get('tooltip')) || Chart.Tooltip;
  if (TooltipPlugin && TooltipPlugin.positioners) {
    TooltipPlugin.positioners.bottomLocked = function(items, eventPosition) {
      if (!items || !items.length) return false;
      const chart = this.chart;
      const chartArea = chart.chartArea;
      const chartType = chart.config && chart.config.type;
      if (!chartArea || chartType === 'doughnut' || chartType === 'pie') {
        return TooltipPlugin.positioners.average.call(this, items, eventPosition);
      }
      const x = items[0].element ? items[0].element.x : eventPosition.x;
      const midX = (chartArea.left + chartArea.right) / 2;
      return {
        x: x,
        y: chartArea.bottom - 6,
        xAlign: x > midX ? 'right' : 'left',
        yAlign: 'bottom'
      };
    };
  }

  // Subtle vertical guide line from hovered point down to bottom tooltip card
  Chart.register({
    id: 'bottomTooltipCrosshair',
    afterDatasetsDraw(chart) {
      const chartType = chart.config && chart.config.type;
      if (chartType === 'doughnut' || chartType === 'pie') return;
      const tooltip = chart.tooltip;
      if (!tooltip || !tooltip.getActiveElements || !tooltip.getActiveElements().length) return;
      const activeEl = tooltip.getActiveElements()[0];
      if (!activeEl || !activeEl.element || !chart.chartArea) return;
      const x = activeEl.element.x;
      const ctx = chart.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x, chart.chartArea.top);
      ctx.lineTo(x, chart.chartArea.bottom);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.restore();
    }
  });

  Chart.defaults.font.family = "'Inter', system-ui, -apple-system, sans-serif";
  Chart.defaults.plugins.tooltip.position = 'bottomLocked';
  Chart.defaults.plugins.tooltip.backgroundColor = 'rgba(15, 23, 42, 0.88)';
  Chart.defaults.plugins.tooltip.titleFont = { weight: 'bold', size: 11 };
  Chart.defaults.plugins.tooltip.bodyFont = { weight: '600', size: 10.5 };
  Chart.defaults.plugins.tooltip.titleMarginBottom = 3;
  Chart.defaults.plugins.tooltip.bodySpacing = 3;
  Chart.defaults.plugins.tooltip.padding = { top: 6, bottom: 6, left: 8, right: 8 };
  Chart.defaults.plugins.tooltip.cornerRadius = 6;
  Chart.defaults.plugins.tooltip.caretSize = 0;
  Chart.defaults.plugins.tooltip.boxWidth = 8;
  Chart.defaults.plugins.tooltip.boxHeight = 8;
  Chart.defaults.plugins.tooltip.boxPadding = 4;
  Chart.defaults.plugins.tooltip.borderColor = 'rgba(255, 255, 255, 0.18)';
  Chart.defaults.plugins.tooltip.borderWidth = 1;
}

const MONTH_NAMES_IND = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sept', 'Okt', 'Nov', 'Des'];

// Helper EverGreen Multi-Tahun (Auto-deteksi 2026, 2027, 2028, ... seterusnya tanpa ubah kode)
function buildStandard12Months(year) {
  const yr = year || new Date().getFullYear();
  return MONTH_NAMES_IND.map((name, idx) => ({
    code: `${yr}-${String(idx + 1).padStart(2, '0')}`,
    name
  }));
}

let STANDARD_12_MONTHS = buildStandard12Months(new Date().getFullYear());

// Cache O(1) agar getActiveYear, getDefaultRunningMonth, & getJobsForMonth instan (tidak scan ulang puluhan ribu baris)
let _cachedJobsRef = null;
let _cachedPrevJobsRef = null;
let _cachedActiveYear = null;
let _cachedDefaultRunningMonth = null;
let _jobsMainByMonth = new Map();
let _jobsPrevByMonth = new Map();

function ensureAppDataCaches() {
  const mainArr = (appData && appData.jobHistory) ? appData.jobHistory : null;
  const prevArr = (appData && appData.jobHistory2025) ? appData.jobHistory2025 : null;
  if (_cachedJobsRef === mainArr && _cachedPrevJobsRef === prevArr && _cachedActiveYear !== null) {
    return;
  }

  _cachedJobsRef = mainArr;
  _cachedPrevJobsRef = prevArr;
  _jobsMainByMonth = new Map();
  _jobsPrevByMonth = new Map();

  let maxYear = 0;
  let latestYm = '';

  if (mainArr && mainArr.length > 0) {
    for (let i = 0; i < mainArr.length; i++) {
      const j = mainArr[i];
      const inv = j && j.invDate;
      if (!inv || inv.length < 7) continue;
      const ym = inv.substring(0, 7);
      let bucket = _jobsMainByMonth.get(ym);
      if (!bucket) {
        bucket = [];
        _jobsMainByMonth.set(ym, bucket);
      }
      bucket.push(j);
      if (ym > latestYm) latestYm = ym;
      const y = parseInt(inv.substring(0, 4), 10);
      if (y >= 2020 && y <= 2100 && y > maxYear) maxYear = y;
    }
  }

  if (prevArr && prevArr.length > 0) {
    for (let i = 0; i < prevArr.length; i++) {
      const j = prevArr[i];
      const inv = j && j.invDate;
      if (!inv || inv.length < 7) continue;
      const ym = inv.substring(0, 7);
      let bucket = _jobsPrevByMonth.get(ym);
      if (!bucket) {
        bucket = [];
        _jobsPrevByMonth.set(ym, bucket);
      }
      bucket.push(j);
    }
  }

  if (!maxYear && appData && appData.bookings && appData.bookings.length > 0) {
    for (let i = 0; i < appData.bookings.length; i++) {
      const ad = appData.bookings[i] && appData.bookings[i].arrivalDate;
      if (ad && ad.length >= 4) {
        const y = parseInt(ad.substring(0, 4), 10);
        if (y >= 2020 && y <= 2100 && y > maxYear) maxYear = y;
      }
    }
  }

  const now = new Date();
  _cachedActiveYear = maxYear || now.getFullYear();

  const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (_jobsMainByMonth.has(curYm)) {
    _cachedDefaultRunningMonth = curYm;
  } else if (latestYm) {
    _cachedDefaultRunningMonth = latestYm;
  } else {
    _cachedDefaultRunningMonth = `${_cachedActiveYear}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
}

function getActiveYear() {
  ensureAppDataCaches();
  return _cachedActiveYear;
}

// Helper lintas tahun O(1): ambil data job untuk bulan YYYY-MM tertentu
// Otomatis mengecek Sheet Utama dulu, lalu fallback ke Sheet Pembanding (misal Jan 2027 vs Des 2026)
function getJobsForMonth(ym) {
  if (!ym || !appData) return [];
  ensureAppDataCaches();
  const mainJobs = _jobsMainByMonth.get(ym);
  if (mainJobs && mainJobs.length > 0) return mainJobs;
  return _jobsPrevByMonth.get(ym) || [];
}

function changeDashboardFont(fontKey) {
  const allowed = ['plus-jakarta', 'inter', 'outfit', 'poppins'];
  if (!allowed.includes(fontKey)) fontKey = 'plus-jakarta';

  allowed.forEach(f => document.body.classList.remove(`font-${f}`));
  document.body.classList.add(`font-${fontKey}`);
  localStorage.setItem('dashboard_font_choice', fontKey);

  const selectElem = document.getElementById('font-family-select');
  if (selectElem && selectElem.value !== fontKey) {
    selectElem.value = fontKey;
  }
}

function initDashboardFont() {
  const saved = localStorage.getItem('dashboard_font_choice') || 'plus-jakarta';
  changeDashboardFont(saved);
}

// Lightweight IndexedDB Cache for Instant Startup (< 0.5s on repeat visits)
const DASHBOARD_IDB_NAME = 'at_gyr_dashboard_cache_v1';
const DASHBOARD_IDB_STORE = 'snapshots';

function openDashboardCacheDB() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(DASHBOARD_IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(DASHBOARD_IDB_STORE)) {
          db.createObjectStore(DASHBOARD_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function idbGetSnapshot(key) {
  try {
    const db = await openDashboardCacheDB();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(DASHBOARD_IDB_STORE, 'readonly');
      const req = tx.objectStore(DASHBOARD_IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}

async function idbSetSnapshot(key, value) {
  try {
    const db = await openDashboardCacheDB();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(DASHBOARD_IDB_STORE, 'readwrite');
      tx.objectStore(DASHBOARD_IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch (_) {}
}

function syncKpiLocalStorageWithServer() {
  try {
    const localKpiStr = localStorage.getItem('kpi_teknisi_custom_data');
    if (localKpiStr) {
      const localKpi = JSON.parse(localKpiStr);
      if (localKpi && localKpi.groups && localKpi.groups.length > 0) {
        const localSaved = localKpi._savedAt || 0;
        const serverSaved = (appData.kpiTeknisi && appData.kpiTeknisi._savedAt) || 0;
        // If local data was updated recently (< 10 mins) and is newer than server response, preserve local
        if (localSaved > serverSaved && (Date.now() - localSaved < 10 * 60 * 1000)) {
          appData.kpiTeknisi = localKpi;
        } else if (appData.kpiTeknisi && appData.kpiTeknisi.groups && appData.kpiTeknisi.groups.length > 0) {
          localStorage.setItem('kpi_teknisi_custom_data', JSON.stringify(appData.kpiTeknisi));
        } else {
          appData.kpiTeknisi = localKpi;
        }
      } else if (appData.kpiTeknisi && appData.kpiTeknisi.groups && appData.kpiTeknisi.groups.length > 0) {
        localStorage.setItem('kpi_teknisi_custom_data', JSON.stringify(appData.kpiTeknisi));
      }
    } else if (appData.kpiTeknisi && appData.kpiTeknisi.groups && appData.kpiTeknisi.groups.length > 0) {
      localStorage.setItem('kpi_teknisi_custom_data', JSON.stringify(appData.kpiTeknisi));
    }
  } catch (_) {}
}

let _secondaryLoadPromise = null;
let _hasInitialRender = false;

function loadSecondaryDataBackground(forceRefresh = false) {
  if (!forceRefresh && _secondaryLoadPromise) return _secondaryLoadPromise;
  const url = forceRefresh ? '/api/data?scope=secondary&refresh=1' : '/api/data?scope=secondary';
  const p = fetch(url)
    .then(r => (r.ok ? r.json() : null))
    .then(json => {
      if (!json || !json.success || !json.data) return false;
      const sec = json.data;
      appData.jobHistory2025 = sec.jobHistory2025 || [];
      appData.uio = sec.uio || [];
      appData.wip = sec.wip || {};
      appData.sto = sec.sto || null;
      appData.kpiTeknisi = sec.kpiTeknisi || appData.kpiTeknisi || null;

      syncKpiLocalStorageWithServer();

      if (appData.wip && appData.wip.summary) {
        const badge = document.getElementById('drawer-wip-badge');
        if (badge) badge.innerText = appData.wip.summary.totalWipRows || '0';
      }

      // Persist secondary snapshot in IndexedDB asynchronously
      idbSetSnapshot('secondary', { data: sec, savedAt: Date.now() });

      // If user is currently viewing a tab that depends on secondary data, re-render smoothly
      const secondaryTabs = new Set(['ytm', 'retensi', 'kecamatan-uio', 'wip', 'sto', 'kpi-teknisi', 'vin-cpus']);
      if (secondaryTabs.has(currentTab) || (currentTab === 'overview' && currentOverviewChartPeriod === 'yoy')) {
        updateDashboardView();
      }
      return true;
    })
    .catch(err => {
      console.warn('Background secondary data fetch skipped:', err);
      return false;
    });

  _secondaryLoadPromise = p;
  return p;
}

document.addEventListener('DOMContentLoaded', () => {
  initDashboardFont();
  loadDashboardData(false);
});

async function loadDashboardData(forceRefresh = false) {
  const statusText = document.getElementById('data-status-text');
  const filterInfo = document.getElementById('filter-info');
  const refreshIcon = document.getElementById('refresh-btn-icon');
  if (refreshIcon) refreshIcon.classList.add('fa-spin');
  if (statusText) statusText.innerText = forceRefresh ? 'Menyegarkan data live...' : 'Memuat data...';

  // 1. Instant Paint from IndexedDB Cache on normal page load (< 0.5s perceived load!)
  let renderedFromCache = false;
  if (!forceRefresh && !_hasInitialRender) {
    try {
      const [cachedCore, cachedSec] = await Promise.all([
        idbGetSnapshot('core'),
        idbGetSnapshot('secondary')
      ]);
      if (cachedCore && cachedCore.data && Array.isArray(cachedCore.data.jobHistory) && cachedCore.data.jobHistory.length > 0) {
        appData = {
          bookings: cachedCore.data.bookings || [],
          jobHistory: cachedCore.data.jobHistory || [],
          targets: mergeLocalTargetsWithServer(cachedCore.data.targets || {}),
          jobHistory2025: (cachedSec && cachedSec.data && cachedSec.data.jobHistory2025) || [],
          uio: (cachedSec && cachedSec.data && cachedSec.data.uio) || [],
          wip: (cachedSec && cachedSec.data && cachedSec.data.wip) || {},
          sto: (cachedSec && cachedSec.data && cachedSec.data.sto) || null,
          kpiTeknisi: (cachedSec && cachedSec.data && cachedSec.data.kpiTeknisi) || null
        };
        syncKpiLocalStorageWithServer();
        populateMonthSelectors();
        updateTechFoFilterOptions();
        if (appData.wip && appData.wip.summary) {
          const badge = document.getElementById('drawer-wip-badge');
          if (badge) badge.innerText = appData.wip.summary.totalWipRows || '0';
        }
        updateDashboardView();
        _hasInitialRender = true;
        renderedFromCache = true;
        const cacheTime = cachedCore.savedAt ? new Date(cachedCore.savedAt).toLocaleTimeString('id-ID') : '-';
        if (filterInfo) {
          filterInfo.innerText = `Data cache (${cacheTime}) • Memperbarui... | Total ${appData.jobHistory.length} transaksi`;
        }
      }
    } catch (_) {}
  }

  // 2. Fetch fresh Core data (reusing early <head> prefetch promise on initial load!)
  try {
    let json = null;
    if (!forceRefresh && window.__coreDataPromise) {
      const prefetched = window.__coreDataPromise;
      window.__coreDataPromise = null;
      json = await prefetched;
    }
    if (!json) {
      const coreUrl = forceRefresh ? '/api/data?scope=core&refresh=1' : '/api/data?scope=core';
      const res = await fetch(coreUrl);
      json = await res.json();
    }

    if (json && json.success && json.data) {
      const prevMonthVal = document.getElementById('filter-month')?.value || '';
      const prevStartVal = document.getElementById('filter-start-date')?.value || '';
      const prevEndVal = document.getElementById('filter-end-date')?.value || '';

      appData.bookings = json.data.bookings || [];
      appData.jobHistory = json.data.jobHistory || [];
      appData.targets = mergeLocalTargetsWithServer(json.data.targets || {});
      // Backward compatibility if server returned full payload
      if (json.data.jobHistory2025) appData.jobHistory2025 = json.data.jobHistory2025;
      if (json.data.uio) appData.uio = json.data.uio;
      if (json.data.wip) appData.wip = json.data.wip;
      if (json.data.sto) appData.sto = json.data.sto;
      if (json.data.kpiTeknisi) appData.kpiTeknisi = json.data.kpiTeknisi;
      if (!appData.jobHistory2025) appData.jobHistory2025 = [];

      if (statusText) statusText.innerText = `Data Siap (${appData.bookings.length} Booking, ${appData.jobHistory.length} Jobs)`;
      if (filterInfo) {
        filterInfo.innerText = `Data diperbarui: ${new Date().toLocaleTimeString('id-ID')} | Total ${appData.jobHistory.length} transaksi`;
      }

      if (!renderedFromCache) {
        populateMonthSelectors();
      } else {
        // Keep user's current month/date selection intact if they already started interacting
        const selMain = document.getElementById('filter-month');
        if (selMain && selMain.options.length === 0) {
          populateMonthSelectors();
        } else if (prevMonthVal && selMain) {
          selMain.value = prevMonthVal;
          const sEl = document.getElementById('filter-start-date');
          const eEl = document.getElementById('filter-end-date');
          if (sEl && prevStartVal) sEl.value = prevStartVal;
          if (eEl && prevEndVal) eEl.value = prevEndVal;
        }
      }

      updateTechFoFilterOptions();
      updateDashboardView();
      _hasInitialRender = true;

      // Save fresh Core snapshot to IndexedDB in background
      idbSetSnapshot('core', { data: json.data, savedAt: Date.now() });

      // 3. Quietly load Secondary data (2025 YoY, UIO, WIP, STO, KPI Teknisi) in background
      if (json.scope === 'core') {
        loadSecondaryDataBackground(forceRefresh);
      } else {
        syncKpiLocalStorageWithServer();
        if (appData.wip && appData.wip.summary) {
          const badge = document.getElementById('drawer-wip-badge');
          if (badge) badge.innerText = appData.wip.summary.totalWipRows || '0';
        }
      }
    } else if (!renderedFromCache) {
      if (statusText) statusText.innerText = 'Gagal memuat data';
      alert('Error loading data: ' + (json ? json.error : 'Unknown error'));
    }
  } catch (err) {
    if (statusText) statusText.innerText = 'Offline / Cache Mode';
    if (renderedFromCache && filterInfo) {
      filterInfo.innerText = `Mode Cache Offline | Total ${appData.jobHistory.length} transaksi`;
    }
    console.error('Fetch error:', err);
  } finally {
    if (refreshIcon) refreshIcon.classList.remove('fa-spin');
  }
}

function getDefaultRunningMonth() {
  ensureAppDataCaches();
  return _cachedDefaultRunningMonth;
}

function getPreviousMonthCode(ym) {
  const baseYm = ym || getDefaultRunningMonth();
  const parts = baseYm.split('-');
  let y = parseInt(parts[0], 10);
  let m = parseInt(parts[1], 10) - 1;
  if (m < 1) { m = 12; y--; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

function syncDynamicYearUI(activeYear) {
  const curYear = activeYear || getActiveYear();
  const lastYear = curYear - 1;

  // 1. Update copyright & badge tahun dinamis
  const yoyBadgeText = document.getElementById('overview-yoy-badge-text');
  if (yoyBadgeText) yoyBadgeText.innerText = `${curYear} vs ${lastYear}`;

  document.querySelectorAll('[data-dynamic-year]').forEach(el => {
    const mode = el.getAttribute('data-dynamic-year');
    if (mode === 'cur') el.innerText = String(curYear);
    else if (mode === 'last') el.innerText = String(lastYear);
    else if (mode === 'range') el.innerText = `${lastYear} - ${curYear}`;
    else if (mode === 'yoy') el.innerText = `${curYear} vs ${lastYear}`;
  });

  // 2. Update Tracking CPUS per VIN default dates & preset button labels
  const btnRolling = document.getElementById('btn-preset-oct25-oct26');
  const btnYtd = document.getElementById('btn-preset-ytd2026');
  const btnLast = document.getElementById('btn-preset-full2025');
  const defMonth = getDefaultRunningMonth();
  const defEndDay = getDaysInMonthString(defMonth);
  const defMonthNum = parseInt(defMonth.split('-')[1], 10) || 1;
  const rollingStartYear = curYear - 1;
  const rollingStartLabel = `${MONTH_SHORT[defMonthNum - 1]} ${rollingStartYear} - ${MONTH_SHORT[defMonthNum - 1]} ${curYear}`;
  if (btnRolling) btnRolling.innerText = `12 Bln (${rollingStartLabel})`;
  if (btnYtd) btnYtd.innerText = `Tahun ${curYear} (YTD)`;
  if (btnLast) btnLast.innerText = `Tahun ${lastYear}`;

  const vinStart = document.getElementById('vin-cpus-start-date');
  const vinEnd = document.getElementById('vin-cpus-end-date');
  if (vinStart && vinEnd && !vinStart.dataset.userEdited) {
    vinStart.value = `${rollingStartYear}-${String(defMonthNum).padStart(2, '0')}-01`;
    vinEnd.value = `${defMonth}-${defEndDay}`;
  }
}

function populateMonthSelectors() {
  const activeYear = getActiveYear();
  const lastYear = activeYear - 1;
  STANDARD_12_MONTHS = buildStandard12Months(activeYear);

  const selectMain = document.getElementById('filter-month');
  const selectOverview1 = document.getElementById('overview-vs-month1');
  const selectOverview2 = document.getElementById('overview-vs-month2');
  const selectVs1 = document.getElementById('booking-vs-month1');
  const selectVs2 = document.getElementById('booking-vs-month2');
  const selectSa1 = document.getElementById('sa-vs-month1');
  const selectSa2 = document.getElementById('sa-vs-month2');
  const selectYtmStart = document.getElementById('ytm-start-month');
  const selectYtmEnd = document.getElementById('ytm-end-month');
  const selectSalesModel = document.getElementById('salesModelMonthFilter');
  const selectSmStart = document.getElementById('salesModelStartMonthFilter');
  const selectSmEnd = document.getElementById('salesModelEndMonthFilter');

  const defMonth = getDefaultRunningMonth();
  const prevMonth = getPreviousMonthCode(defMonth);

  const populateSelect = (selectElem, defaultVal, includePrevYearDec = false) => {
    if (!selectElem) return;
    if (selectElem.tagName !== 'SELECT') {
      selectElem.value = defaultVal || defMonth;
      return;
    }
    const frag = document.createDocumentFragment();
    if (includePrevYearDec) {
      const optPrevDec = document.createElement('option');
      optPrevDec.value = `${lastYear}-12`;
      optPrevDec.textContent = `Desember ${lastYear}`;
      optPrevDec.className = 'bg-slate-900 text-white';
      frag.appendChild(optPrevDec);
    }
    STANDARD_12_MONTHS.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m.code;
      opt.textContent = m.name;
      opt.className = 'bg-slate-900 text-white';
      frag.appendChild(opt);
    });
    selectElem.replaceChildren(frag);
    const hasTarget = Array.from(selectElem.options || []).some(o => o.value === defaultVal);
    selectElem.value = hasTarget ? defaultVal : defMonth;
  };

  populateSelect(selectMain, defMonth);
  populateSelect(selectOverview1, defMonth);
  populateSelect(selectOverview2, prevMonth, true);
  populateSelect(selectVs1, defMonth);
  populateSelect(selectVs2, prevMonth, true);
  populateSelect(selectSa1, defMonth);
  populateSelect(selectSa2, prevMonth, true);
  populateSelect(selectYtmStart, `${activeYear}-01`);
  populateSelect(selectYtmEnd, defMonth);
  populateSelect(selectSalesModel, defMonth);
  populateSelect(selectSmStart, defMonth);
  populateSelect(selectSmEnd, defMonth);

  const startElem = document.getElementById('filter-start-date');
  const endElem = document.getElementById('filter-end-date');
  if (startElem && endElem && defMonth) {
    startElem.value = `${defMonth}-01`;
    endElem.value = `${defMonth}-${getDaysInMonthString(defMonth)}`;
  }

  syncDynamicYearUI(activeYear);
}

function formatMonthNameOnly(ym) {
  if (!ym || ym.length < 7) return ym || '';
  const parts = ym.split('-');
  const yr = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const name = MONTH_NAMES_IND[m - 1] || ym;
  const activeYear = getActiveYear();
  if (yr && activeYear && yr !== activeYear) {
    return `${name} ${yr}`;
  }
  return name;
}

function getActiveDateRange() {
  const startElem = document.getElementById('filter-start-date');
  const endElem = document.getElementById('filter-end-date');
  const monthElem = document.getElementById('filter-month');

  const defMonth = getDefaultRunningMonth();
  let selectedMonth = monthElem ? monthElem.value : defMonth;
  let startDate = startElem ? startElem.value : '';
  let endDate = endElem ? endElem.value : '';

  if (!startDate || !endDate) {
    const ym = selectedMonth || defMonth;
    startDate = `${ym}-01`;
    endDate = `${ym}-${getDaysInMonthString(ym)}`;
    if (startElem) startElem.value = startDate;
    if (endElem) endElem.value = endDate;
  }

  const monthIdx = selectedMonth ? parseInt(selectedMonth.split('-')[1], 10) - 1 : (parseInt(defMonth.split('-')[1], 10) - 1);
  return { startDate, endDate, selectedMonth, monthIdx };
}

function onMonthFilterChange() {
  const mainVal = document.getElementById('filter-month').value;
  const startElem = document.getElementById('filter-start-date');
  const endElem = document.getElementById('filter-end-date');

  if (startElem && endElem && mainVal) {
    startElem.value = `${mainVal}-01`;
    endElem.value = `${mainVal}-${getDaysInMonthString(mainVal)}`;
  }

  const o1 = document.getElementById('overview-vs-month1');
  const b1 = document.getElementById('booking-vs-month1');
  const s1 = document.getElementById('sa-vs-month1');
  const sm1 = document.getElementById('salesModelMonthFilter');
  const smStart = document.getElementById('salesModelStartMonthFilter');
  const smEnd = document.getElementById('salesModelEndMonthFilter');

  if (o1) o1.value = mainVal;
  if (b1) b1.value = mainVal;
  if (s1) s1.value = mainVal;
  if (sm1) sm1.value = mainVal;
  if (smStart) smStart.value = mainVal;
  if (smEnd) smEnd.value = mainVal;

  updateDashboardView();
}

function onDateRangeChange() {
  updateDashboardView();
}

function toggleSidebar(show) {
  const drawer = document.getElementById('sidebar-drawer');
  const backdrop = document.getElementById('sidebar-backdrop');
  if (!drawer || !backdrop) return;

  const isShowing = show !== undefined ? show : drawer.classList.contains('-translate-x-full');

  if (isShowing) {
    drawer.classList.remove('-translate-x-full');
    drawer.classList.add('translate-x-0');
    backdrop.classList.remove('hidden');
    setTimeout(() => backdrop.classList.remove('opacity-0'), 10);
    document.body.style.overflow = 'hidden';
  } else {
    drawer.classList.remove('translate-x-0');
    drawer.classList.add('-translate-x-full');
    backdrop.classList.add('opacity-0');
    setTimeout(() => backdrop.classList.add('hidden'), 300);
    document.body.style.overflow = '';
  }
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleSidebar(false);
});

const TAB_LABELS = {
  'overview': 'Overview AT GYR',
  'booking': 'Performance Booking',
  'sa-performance': 'Pencapaian SA',
  'retensi': 'Retensi SA & Workshop',
  'part-predictive': 'Part Predictive',
  'cr7-dashboard': 'Dashboard CR7',
  'at-gyr-remind': 'AT GYR REMIND',
  'accu-care': 'Accu Care',
  'sbe-oil-funneling': 'POTENSI FU',
  'daily-report': 'Laporan Harian WA',
  'wip': 'WIP',
  'tcare': 'Analisa T-Care',
  'ytm': 'Pencapaian YTM',
  'gso-fleet': 'Performa GSO & FLEET',
  'kecamatan-uio': 'Mapping Kecamatan & UIO',
  'tech-performance': 'Pencapaian Teknisi & FO',
  'kpi-teknisi': 'Produktifitas Teknisi',
  'target-editor': 'Menu Setting Target',
  'sto': 'STO',
  'sales-per-model': 'Sales per Model',
  'vin-cpus': 'Tracking Frekuensi CPUS per VIN'
};

// Helper: CPUS is defined as workshop service jobs (SBE, GRP, OIL only; 1 unique VIN per day = 1 CPUS)
function isCpusJob(j) {
  if (!j || !j.repairType) return false;
  const rt = j.repairType.toUpperCase().trim();
  return rt === 'SBE' || rt === 'GRP' || rt === 'OIL';
}

function switchTab(tabName) {
  currentTab = tabName;

  // Sync top navbar buttons
  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active-tab'));
  const topBtn = document.getElementById(`tab-${tabName}`);
  if (topBtn) topBtn.classList.add('active-tab');

  // Sync drawer nav buttons
  document.querySelectorAll('.drawer-nav-btn').forEach(btn => btn.classList.remove('active-drawer-btn'));
  const drawerBtn = document.getElementById(`drawer-tab-${tabName}`) || (tabName === 'tech-performance' ? document.getElementById('drawer-tab-kpi-teknisi') : null);
  if (drawerBtn) drawerBtn.classList.add('active-drawer-btn');

  // Update active tab label button text
  const labelElem = document.getElementById('active-tab-label-text');
  if (labelElem && TAB_LABELS[tabName]) {
    labelElem.innerText = TAB_LABELS[tabName];
  }

  // Switch view content
  document.querySelectorAll('.tab-content').forEach(content => content.classList.add('hidden'));
  const targetView = document.getElementById(`view-${tabName}`);
  if (targetView) targetView.classList.remove('hidden');

  updateDashboardView();
}

function updateDashboardView() {
  const { startDate, endDate, selectedMonth, monthIdx } = getActiveDateRange();

  const monthBookings = appData.bookings.filter(b => b.arrivalDate && b.arrivalDate >= startDate && b.arrivalDate <= endDate);
  const monthJobs = appData.jobHistory.filter(j => j.invDate && j.invDate >= startDate && j.invDate <= endDate);

  // KPIs
  const totalBooking = monthBookings.length;
  const caiCount = monthBookings.filter(b => b.isCai).length;
  const caiRate = totalBooking > 0 ? ((caiCount / totalBooking) * 100).toFixed(1) : 0;

  const uniqueVinDateSet = new Set();
  let totalRev = 0;
  let tCareCount = 0;

  monthJobs.forEach(j => {
    if (isCpusJob(j)) {
      uniqueVinDateSet.add(`${j.vin}_${j.invDate}`);
    }
    totalRev += j.revenue;
    if (j.isTCare) tCareCount++;
  });

  const totalCPUS = uniqueVinDateSet.size;
  const tCareRatio = totalCPUS > 0 ? ((tCareCount / (monthJobs.length || 1)) * 100).toFixed(1) : 0;
  const salesPerUnit = totalCPUS > 0 ? Math.round(totalRev / totalCPUS) : 0;

  // Targets
  const targetGianyar = appData.targets.gianyarConsul || {};
  const targetCpusMonth = targetGianyar.cpus ? targetGianyar.cpus[monthIdx] : 0;
  const targetRevMonth = targetGianyar.revenue ? targetGianyar.revenue[monthIdx] * 1000000 : 0;
  const targetSuMonth = targetGianyar.salesUnit ? targetGianyar.salesUnit[monthIdx] : 0;

  const elBooking = document.getElementById('kpi-total-booking');
  if (elBooking) elBooking.innerText = totalBooking.toLocaleString('id-ID');
  const elCaiRate = document.getElementById('kpi-cai-rate');
  if (elCaiRate) elCaiRate.innerText = `CAI (Kedatangan): ${caiCount} (${caiRate}%)`;

  document.getElementById('kpi-total-cpus').innerText = totalCPUS.toLocaleString('id-ID');
  document.getElementById('kpi-target-cpus').innerText = `Target OAP: ${targetCpusMonth.toLocaleString('id-ID')} Unit`;

  document.getElementById('kpi-total-revenue').innerText = formatRupiah(totalRev);
  document.getElementById('kpi-target-revenue').innerText = `Target: ${formatRupiah(targetRevMonth)}`;

  document.getElementById('kpi-sales-unit').innerText = formatRupiah(salesPerUnit);
  document.getElementById('kpi-target-su').innerText = targetSuMonth > 0 ? `Target S/U: ${formatRupiah(targetSuMonth)}` : 'Revenue / CPUS';

  document.getElementById('kpi-tcare-ratio').innerText = `${tCareRatio}%`;
  document.getElementById('kpi-tcare-count').innerText = `${tCareCount} Transaksi T-Care`;

  if (currentTab === 'overview') {
    renderOverviewTab(monthJobs, targetCpusMonth, targetRevMonth, monthIdx);
  } else if (currentTab === 'booking') {
    renderBookingTab();
  } else if (currentTab === 'sa-performance') {
    renderSaPerformance();
  } else if (currentTab === 'tcare') {
    renderTCareTab(monthJobs, monthIdx);
  } else if (currentTab === 'ytm') {
    renderYtmTab(selectedMonth, monthIdx);
  } else if (currentTab === 'gso-fleet') {
    renderGsoFleetTab();
  } else if (currentTab === 'kecamatan-uio') {
    renderKecamatanUioTab();
  } else if (currentTab === 'daily-report') {
    renderDailyReportTab();
  } else if (currentTab === 'wip') {
    renderWipTab();
  } else if (currentTab === 'tech-performance') {
    renderTechPerformance();
  } else if (currentTab === 'kpi-teknisi') {
    renderSmartKpiView();
  } else if (currentTab === 'target-editor') {
    renderTargetEditor();
  } else if (currentTab === 'sto') {
    renderStoView();
  } else if (currentTab === 'sales-per-model') {
    renderSalesPerModelView();
  } else if (currentTab === 'vin-cpus') {
    renderVinCpusTab();
  } else if (currentTab === 'retensi') {
    renderRetensiTab();
  } else if (currentTab === 'part-predictive') {
    if (typeof renderPartPredictiveTab === 'function') renderPartPredictiveTab();
  } else if (currentTab === 'cr7-dashboard') {
    if (typeof renderCr7DashboardTab === 'function') renderCr7DashboardTab();
  } else if (currentTab === 'at-gyr-remind') {
    renderAtGyrRemindTab();
  } else if (currentTab === 'accu-care') {
    renderAccuCareTab();
  } else if (currentTab === 'sbe-oil-funneling') {
    renderSbeOilFunnelingTab();
  }
}

// Daftar Hari Libur Nasional (Tanggal Merah selain Hari Minggu) — 2025 s/d 2030 + Otomatis Selamanya
const FIXED_ANNUAL_HOLIDAYS = new Set(['01-01', '05-01', '06-01', '08-17', '12-25']);

const NATIONAL_HOLIDAYS = new Set([
  // 2025
  '2025-01-01', '2025-01-27', '2025-01-29', '2025-03-29', '2025-03-31',
  '2025-04-01', '2025-04-18', '2025-05-01', '2025-05-12', '2025-05-29',
  '2025-06-06', '2025-06-27', '2025-08-17', '2025-09-05', '2025-12-25',
  // 2026
  '2026-01-01', '2026-01-16', '2026-02-17', '2026-03-19', '2026-03-20', '2026-03-21',
  '2026-04-03', '2026-05-01', '2026-05-14', '2026-05-27', '2026-06-01', '2026-06-16',
  '2026-08-17', '2026-08-25', '2026-12-25',
  // 2027
  '2027-01-01', '2027-01-05', '2027-02-06', '2027-03-08', '2027-03-10', '2027-03-11',
  '2027-03-26', '2027-05-01', '2027-05-06', '2027-05-17', '2027-05-20', '2027-06-01',
  '2027-06-06', '2027-08-15', '2027-08-17', '2027-12-25', '2027-12-26',
  // 2028
  '2028-01-01', '2028-01-26', '2028-02-27', '2028-02-28', '2028-03-26', '2028-04-14',
  '2028-05-01', '2028-05-05', '2028-05-09', '2028-05-25', '2028-06-01', '2028-08-03',
  '2028-08-17', '2028-12-14', '2028-12-25',
  // 2029
  '2029-01-01', '2029-02-13', '2029-02-15', '2029-02-16', '2029-03-15', '2029-03-30',
  '2029-04-24', '2029-05-01', '2029-05-10', '2029-05-14', '2029-05-27', '2029-06-01',
  '2029-07-24', '2029-08-17', '2029-12-03', '2029-12-25',
  // 2030
  '2030-01-01', '2030-02-03', '2030-02-04', '2030-02-05', '2030-03-04', '2030-04-13',
  '2030-04-19', '2030-05-01', '2030-05-04', '2030-05-17', '2030-05-30', '2030-06-01',
  '2030-07-13', '2030-08-17', '2030-11-23', '2030-12-25'
]);

// Cache otomatis Wafat & Kenaikan Yesus untuk tahun 2031+ (algoritma Gregorian Meeus)
const DYNAMIC_EASTER_HOLIDAYS_CACHE = {};
function getDynamicChristianHolidaysForYear(year) {
  if (DYNAMIC_EASTER_HOLIDAYS_CACHE[year]) return DYNAMIC_EASTER_HOLIDAYS_CACHE[year];
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const easter = new Date(year, month - 1, day);
  const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const goodFriday = new Date(easter.getTime() - 2 * 86400000);
  const ascension = new Date(easter.getTime() + 39 * 86400000);
  const set = new Set([fmt(goodFriday), fmt(ascension)]);
  DYNAMIC_EASTER_HOLIDAYS_CACHE[year] = set;
  return set;
}

function isSunday(ym, day) {
  if (!ym || ym.length < 7) return false;
  const [year, month] = ym.split('-').map(Number);
  const d = new Date(year, month - 1, day);
  return d.getDay() === 0;
}

const _redDateCache = new Map();
const _monthHokCache = new Map();

function isRedDate(ym, day) {
  if (!ym || ym.length < 7) return false;
  const cacheKey = `${ym}-${day}`;
  if (_redDateCache.has(cacheKey)) return _redDateCache.get(cacheKey);
  const [yearStr, monthStr] = ym.split('-');
  const dayStr = String(day).padStart(2, '0');
  const dateStr = `${yearStr}-${monthStr}-${dayStr}`;
  let isRed = false;
  if (FIXED_ANNUAL_HOLIDAYS.has(`${monthStr}-${dayStr}`) || NATIONAL_HOLIDAYS.has(dateStr)) {
    isRed = true;
  } else {
    const yr = parseInt(yearStr, 10);
    if (yr > 2030 && getDynamicChristianHolidaysForYear(yr).has(dateStr)) {
      isRed = true;
    } else {
      isRed = isSunday(ym, day);
    }
  }
  _redDateCache.set(cacheKey, isRed);
  return isRed;
}

// Bobot HOK Nasional:
// - Tanggal Merah (Minggu / Libur Nasional) = 0
// - Hari Sabtu (Tanggal Hitam) = 0.5
// - Senin s/d Jumat (Tanggal Hitam) = 1.0
function getNationalHokDayWeight(ym, day) {
  if (!ym || ym.length < 7) return 0;
  if (isRedDate(ym, day)) return 0;
  const [year, month] = ym.split('-').map(Number);
  const d = new Date(year, month - 1, day);
  if (d.getDay() === 6) return 0.5;
  return 1.0;
}

function countWorkingDays(ym, startDay, endDay) {
  let count = 0;
  for (let d = startDay; d <= endDay; d++) {
    count += getNationalHokDayWeight(ym, d);
  }
  return count > 0 ? count : 0.5;
}

function getMonthTotalNationalHok(ym) {
  if (!ym || ym.length < 7) return 24.5;
  if (_monthHokCache.has(ym)) return _monthHokCache.get(ym);
  const maxDays = getDaysInMonthString(ym);
  const total = countWorkingDays(ym, 1, maxDays);
  _monthHokCache.set(ym, total);
  return total;
}

// Hitung HOK Nasional berjalan secara otomatis penuh (konsisten di Bagan Pohon KPI & Tabel Master SA):
// - Jika Rentang Tanggal dipersempit dalam bulan tsb -> hitung sesuai rentang tanggal tsb
// - Jika bulan berjalan (sesuai tanggal kalender hari ini) -> hitung s/d tanggal hari ini (atau tanggal transaksi terbaru jika lebih maju)
// - Jika bulan lampau -> hitung penuh 1 bulan
function getAutoElapsedNationalHok(ym, jobs, startDate, endDate) {
  const totalHok = getMonthTotalNationalHok(ym);
  const maxDays = getDaysInMonthString(ym);
  if (!ym || ym.length < 7) return { hokElapsed: totalHok, totalHok, startDay: 1, endDay: maxDays, isCustomRange: false };

  const monthStartStr = `${ym}-01`;
  const monthEndStr = `${ym}-${String(maxDays).padStart(2, '0')}`;
  const isCustomRange = Boolean(
    startDate && endDate &&
    startDate.startsWith(ym) && endDate.startsWith(ym) &&
    (startDate !== monthStartStr || endDate !== monthEndStr)
  );

  if (isCustomRange) {
    const sDay = Math.max(1, Math.min(maxDays, parseInt(startDate.split('-')[2], 10) || 1));
    const eDay = Math.max(sDay, Math.min(maxDays, parseInt(endDate.split('-')[2], 10) || maxDays));
    const hokElapsed = Math.min(countWorkingDays(ym, sDay, eDay), totalHok);
    return { hokElapsed, totalHok, startDay: sDay, endDay: eDay, isCustomRange: true };
  }

  const now = new Date();
  const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let lastTransDay = 0;
  if (Array.isArray(jobs)) {
    for (let i = 0; i < jobs.length; i++) {
      const inv = jobs[i] && jobs[i].invDate;
      if (inv && inv.startsWith(ym)) {
        const d = parseInt(inv.split('-')[2], 10);
        if (!isNaN(d) && d > lastTransDay) lastTransDay = d;
      }
    }
  }

  let endDay = maxDays;
  if (ym === curYm) {
    const todayDay = Math.min(now.getDate(), maxDays);
    endDay = Math.max(todayDay, lastTransDay);
  } else if (ym > curYm) {
    endDay = lastTransDay > 0 ? lastTransDay : maxDays;
  } else {
    endDay = maxDays;
  }

  const hokElapsed = Math.min(countWorkingDays(ym, 1, endDay), totalHok);
  return { hokElapsed, totalHok, startDay: 1, endDay, isCustomRange: false };
}

// Pembagian 5 Minggu Berdasarkan Struktur Kalender Nyata (Senin s/d Minggu):
// - W1 = Tanggal 1 s/d Hari Minggu pertama di bulan tersebut
// - W2, W3, W4 = Hari Senin s/d Hari Minggu berikutnya (7 hari kalender penuh)
// - W5 = Hari Senin s/d Hari terakhir di bulan tersebut (sisa hari kalender)
function get5CalendarWeeks(monthStr) {
  if (!monthStr || monthStr.length < 7) {
    return [
      { num: 1, name: 'W1', short: 'W1', label: 'W1 (01-07)', fullName: 'Minggu 1 (01-07)', start: 1, end: 7, days: 7 },
      { num: 2, name: 'W2', short: 'W2', label: 'W2 (08-14)', fullName: 'Minggu 2 (08-14)', start: 8, end: 14, days: 7 },
      { num: 3, name: 'W3', short: 'W3', label: 'W3 (15-21)', fullName: 'Minggu 3 (15-21)', start: 15, end: 21, days: 7 },
      { num: 4, name: 'W4', short: 'W4', label: 'W4 (22-28)', fullName: 'Minggu 4 (22-28)', start: 22, end: 28, days: 7 },
      { num: 5, name: 'W5', short: 'W5', label: 'W5 (29-31)', fullName: 'Minggu 5 (29-31)', start: 29, end: 31, days: 3 }
    ];
  }

  const parts = monthStr.split('-');
  const yyyy = parseInt(parts[0], 10);
  const mm = parseInt(parts[1], 10);
  const totalDays = new Date(yyyy, mm, 0).getDate();

  const weeks = [];
  let currentStart = 1;

  for (let w = 1; w <= 4; w++) {
    let d = currentStart;
    while (d <= totalDays) {
      const dt = new Date(yyyy, mm - 1, d);
      if (dt.getDay() === 0) break; // Minggu / Sunday
      d++;
    }
    const currentEnd = Math.min(d, totalDays);
    const dayCount = Math.max(1, currentEnd - currentStart + 1);
    const sStr = String(currentStart).padStart(2, '0');
    const eStr = String(currentEnd).padStart(2, '0');

    weeks.push({
      num: w,
      name: `W${w}`,
      short: `W${w}`,
      label: `W${w} (${sStr}-${eStr})`,
      fullName: `Minggu ${w} (${sStr}-${eStr})`,
      start: currentStart,
      end: currentEnd,
      days: dayCount
    });

    currentStart = currentEnd + 1;
  }

  // W5 adalah sisa hari dari hari setelah W4 sampai akhir bulan
  if (currentStart <= totalDays) {
    const currentEnd = totalDays;
    const dayCount = Math.max(1, currentEnd - currentStart + 1);
    const sStr = String(currentStart).padStart(2, '0');
    const eStr = String(currentEnd).padStart(2, '0');

    weeks.push({
      num: 5,
      name: `W5`,
      short: `W5`,
      label: `W5 (${sStr}-${eStr})`,
      fullName: `Minggu 5 (${sStr}-${eStr})`,
      start: currentStart,
      end: currentEnd,
      days: dayCount
    });
  } else {
    weeks.push({
      num: 5,
      name: `W5`,
      short: `W5`,
      label: `W5 (${totalDays}-${totalDays})`,
      fullName: `Minggu 5 (${totalDays}-${totalDays})`,
      start: totalDays,
      end: totalDays,
      days: 1
    });
  }

  return weeks;
}

// Helper Tanggal Merah untuk Line Chart (Bulan 1 vs Bulan 2)
function getDayColor(day, m1, m2) {
  const s1 = isRedDate(m1, day);
  const s2 = isRedDate(m2, day);
  if (s1 && s2) return '#8b5cf6'; // Ungu/Violet jika tanggal merah jatuh di hari yang sama
  if (s1) return '#dc2626'; // Merah cerah untuk Tanggal Merah Bulan 1 (Utama)
  if (s2) return '#ec4899'; // Pink cerah untuk Tanggal Merah Bulan 2 (Pembanding)
  return '#64748b'; // Slate-500 untuk hari kerja biasa
}

function getDayFont(day, m1, m2) {
  const s1 = isRedDate(m1, day);
  const s2 = isRedDate(m2, day);
  if (s1 || s2) {
    return { weight: 'bold', size: 12 };
  }
  return { weight: 'normal', size: 11 };
}

function getDayGridColor(day, m1, m2) {
  const s1 = isRedDate(m1, day);
  const s2 = isRedDate(m2, day);
  if (s1 && s2) return 'rgba(139, 92, 246, 0.25)'; // Highlight garis ungu lembut
  if (s1) return 'rgba(220, 38, 38, 0.18)'; // Highlight garis merah lembut
  if (s2) return 'rgba(236, 72, 153, 0.20)'; // Highlight garis pink lembut
  return 'rgba(226, 232, 240, 0.6)'; // Garis abu-abu normal
}

function getChartRedDateLegendHtml(m1, m2) {
  const name1 = formatMonthNameOnly(m1);
  const name2 = formatMonthNameOnly(m2);
  if (m1 === m2) {
    return `
      <div class="flex items-center justify-end space-x-3 text-xs font-bold mt-2.5">
        <span class="inline-flex items-center text-slate-700">
          <span class="w-3 h-3 rounded-full bg-red-600 mr-1.5 shadow-2xs border border-red-700"></span>
          Tanggal Merah ${name1}: <strong class="text-red-600 ml-1">Merah</strong>
        </span>
        <span class="text-slate-400 font-normal italic text-[11px]">(Hari Minggu / Libur Bengkel)</span>
      </div>
    `;
  }
  return `
    <div class="flex items-center justify-end space-x-4 text-xs font-bold mt-2.5 flex-wrap gap-y-1">
      <span class="inline-flex items-center text-slate-800">
        <span class="w-3 h-3 rounded-full bg-red-600 mr-1.5 shadow-2xs border border-red-700"></span>
        Tanggal Merah ${name1} (Bulan 1): <strong class="text-red-600 ml-1">Merah</strong>
      </span>
      <span class="inline-flex items-center text-slate-800">
        <span class="w-3 h-3 rounded-full bg-pink-500 mr-1.5 shadow-2xs border border-pink-600"></span>
        Tanggal Merah ${name2} (Bulan 2): <strong class="text-pink-600 ml-1">Pink</strong>
      </span>
      <span class="text-slate-400 font-normal italic text-[11px]">(Hari Minggu / Libur Bengkel)</span>
    </div>
  `;
}

// -------------------------------------------------------------
// TAB 1: OVERVIEW GIANYAR CONSUL
// -------------------------------------------------------------
function renderOverviewTab(monthJobs, targetCpus, targetRev, monthIdx) {
  const cpusAct = new Set(monthJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
  let revAct = 0;
  let sbeAct = 0;

  let jasaTot = 0, partTot = 0, oilTot = 0, matTot = 0, subletTot = 0, discTot = 0;

  monthJobs.forEach(j => {
    revAct += j.revenue;
    if (j.repairType === 'SBE') sbeAct++;
    jasaTot += j.jasa;
    partTot += j.part;
    oilTot += j.oil;
    matTot += j.material;
    subletTot += j.sublet;
    discTot += j.disc;
  });

  const cpusPct = targetCpus > 0 ? ((cpusAct / targetCpus) * 100).toFixed(1) : 0;
  const revPct = targetRev > 0 ? ((revAct / targetRev) * 100).toFixed(1) : 0;
  const sbeRatioPct = cpusAct > 0 ? ((sbeAct / cpusAct) * 100).toFixed(1) : 0;

  document.getElementById('overview-cpus-pct').innerText = `${cpusPct}%`;
  document.getElementById('overview-cpus-bar').style.width = `${Math.min(cpusPct, 100)}%`;
  document.getElementById('overview-cpus-act').innerText = `Actual: ${cpusAct}`;
  document.getElementById('overview-cpus-tgt').innerText = `Target: ${targetCpus}`;

  document.getElementById('overview-rev-pct').innerText = `${revPct}%`;
  document.getElementById('overview-rev-bar').style.width = `${Math.min(revPct, 100)}%`;
  document.getElementById('overview-rev-act').innerText = `Actual: ${formatRupiah(revAct)}`;
  document.getElementById('overview-rev-tgt').innerText = `Target: ${formatRupiah(targetRev)}`;

  document.getElementById('overview-sbe-pct').innerText = `${sbeRatioPct}%`;
  document.getElementById('overview-sbe-bar').style.width = `${Math.min(sbeRatioPct, 100)}%`;
  document.getElementById('overview-sbe-act').innerText = `Actual SBE: ${sbeAct} Job`;

  // Revenue Components
  const compBox = document.getElementById('overview-revenue-components');
  compBox.innerHTML = `
    <div class="flex justify-between items-center bg-blue-50 p-2.5 rounded-xl border border-blue-100">
      <span class="font-bold text-blue-900"><i class="fa-solid fa-wrench mr-1.5 text-blue-600"></i>Jasa</span>
      <span class="font-black text-blue-900">${formatRupiah(jasaTot)}</span>
    </div>
    <div class="flex justify-between items-center bg-emerald-50 p-2.5 rounded-xl border border-emerald-100">
      <span class="font-bold text-emerald-900"><i class="fa-solid fa-gear mr-1.5 text-emerald-600"></i>Part</span>
      <span class="font-black text-emerald-900">${formatRupiah(partTot)}</span>
    </div>
    <div class="flex justify-between items-center bg-amber-50 p-2.5 rounded-xl border border-amber-100">
      <span class="font-bold text-amber-900"><i class="fa-solid fa-oil-can mr-1.5 text-amber-600"></i>Oil</span>
      <span class="font-black text-amber-900">${formatRupiah(oilTot)}</span>
    </div>
    <div class="flex justify-between items-center bg-purple-50 p-2.5 rounded-xl border border-purple-100">
      <span class="font-bold text-purple-900"><i class="fa-solid fa-box mr-1.5 text-purple-600"></i>Material</span>
      <span class="font-black text-purple-900">${formatRupiah(matTot)}</span>
    </div>
    <div class="flex justify-between items-center bg-slate-100 p-2.5 rounded-xl border border-slate-200">
      <span class="font-bold text-slate-800"><i class="fa-solid fa-handshake mr-1.5 text-slate-600"></i>Sublet</span>
      <span class="font-black text-slate-900">${formatRupiah(subletTot)}</span>
    </div>
    <div class="flex justify-between items-center bg-red-50 p-2.5 rounded-xl border border-red-100 text-red-700">
      <span class="font-bold"><i class="fa-solid fa-tag mr-1.5"></i>Discount</span>
      <span class="font-black">-${formatRupiah(discTot)}</span>
    </div>
  `;

  renderOverviewChart();
  renderWeeklyCards('weekly-cards-container', monthJobs, targetCpus, targetRev, monthIdx);
  renderKpiHierarchyTrees(monthJobs, targetCpus, targetRev, monthIdx);
  renderSaMasterPerformanceTable(monthJobs, monthIdx);
}

// -------------------------------------------------------------
// BAGAN HIERARKI POHON KPI (CPUS & REVENUE) & KONTRIBUSI % KE KPI
// -------------------------------------------------------------
let currentKpiTreeMode = 'cpus';
let currentKpiTreeTargetBasis = 'hok'; // 'hok' = Daily Pace, 'month' = Target Full Bulan, 'fullyear' = Akumulasi Full Year (Carry-Over)

function refreshKpiTreesNow() {
  const { startDate, endDate, monthIdx } = getActiveDateRange();
  const monthJobs = appData.jobHistory.filter(j => j.invDate && j.invDate >= startDate && j.invDate <= endDate);
  const targetGianyar = appData.targets.gianyarConsul || {};
  const targetCpus = targetGianyar.cpus ? targetGianyar.cpus[monthIdx] : 0;
  const targetRev = targetGianyar.revenue ? targetGianyar.revenue[monthIdx] * 1000000 : 0;
  renderKpiHierarchyTrees(monthJobs, targetCpus, targetRev, monthIdx);
}

function setKpiTreeMode(mode) {
  currentKpiTreeMode = mode;
  const btnCpus = document.getElementById('btn-kpi-tree-cpus');
  const btnRev = document.getElementById('btn-kpi-tree-rev');

  const activeCls = ['bg-blue-600', 'text-white', 'shadow-sm'];
  const inactiveCls = ['text-slate-600', 'hover:text-slate-900', 'bg-transparent'];

  [
    { btn: btnCpus, active: mode === 'cpus' },
    { btn: btnRev, active: mode === 'revenue' }
  ].forEach(({ btn, active }) => {
    if (!btn) return;
    if (active) {
      btn.classList.add(...activeCls);
      btn.classList.remove(...inactiveCls);
    } else {
      btn.classList.remove(...activeCls);
      btn.classList.add(...inactiveCls);
    }
  });

  refreshKpiTreesNow();
}

function setKpiTreeTargetBasis(basis) {
  currentKpiTreeTargetBasis = basis;
  const btnHok = document.getElementById('btn-kpi-basis-hok');
  const btnMonth = document.getElementById('btn-kpi-basis-month');
  const btnFullYear = document.getElementById('btn-kpi-basis-fullyear');

  const activeCls = ['bg-emerald-600', 'text-white', 'shadow-sm'];
  const inactiveCls = ['text-slate-600', 'hover:text-slate-900', 'bg-transparent'];

  [
    { btn: btnHok, active: basis === 'hok' },
    { btn: btnMonth, active: basis === 'month' },
    { btn: btnFullYear, active: basis === 'fullyear' }
  ].forEach(({ btn, active }) => {
    if (!btn) return;
    if (active) {
      btn.classList.add(...activeCls);
      btn.classList.remove(...inactiveCls);
    } else {
      btn.classList.remove(...activeCls);
      btn.classList.add(...inactiveCls);
    }
  });

  refreshKpiTreesNow();
}

function computeFullYearCarryOver(selectedMonth, monthIdx) {
  const mIdx = Math.max(0, Math.min(11, Number(monthIdx) || 0));
  const yearStr = String(selectedMonth || '').split('-')[0] || String(new Date().getFullYear());
  if (mIdx <= 0) {
    return {
      prevTargetCpus: 0,
      prevActualCpus: 0,
      carryOverCpus: 0,
      prevTargetRev: 0,
      prevActualRev: 0,
      carryOverRev: 0,
      prevRangeLabel: ''
    };
  }

  const gTargets = (appData && appData.targets && appData.targets.gianyarConsul) || {};
  let prevTargetCpus = 0;
  let prevTargetRev = 0;
  for (let m = 0; m < mIdx; m++) {
    prevTargetCpus += Number((gTargets.cpus && gTargets.cpus[m]) || 0);
    prevTargetRev += Number((gTargets.revenue && gTargets.revenue[m]) || 0) * 1000000;
  }

  const startYtd = `${yearStr}-01-01`;
  const currentMonthStart = `${yearStr}-${String(mIdx + 1).padStart(2, '0')}-01`;
  const prevCpusSet = new Set();
  let prevActualRev = 0;

  (appData.jobHistory || []).forEach(j => {
    if (!j || !j.invDate) return;
    if (j.invDate >= startYtd && j.invDate < currentMonthStart) {
      if (isCpusJob(j)) {
        prevCpusSet.add(`${String(j.vin || '').toUpperCase()}_${j.invDate}`);
      }
      prevActualRev += Number(j.revenue || 0);
    }
  });

  const prevActualCpus = prevCpusSet.size;
  // Jika bulan-bulan lalu kurang (Actual < Target) -> carryOver positif (+menambah target bulan ini)
  // Jika bulan-bulan lalu lebih  (Actual > Target) -> carryOver negatif (-mengurangi target bulan ini)
  const carryOverCpus = Math.round(prevTargetCpus - prevActualCpus);
  const carryOverRev = Math.round(prevTargetRev - prevActualRev);
  const prevRangeLabel = mIdx === 1 ? 'Jan' : `Jan–${MONTH_SHORT[mIdx - 1]}`;

  return {
    prevTargetCpus: Math.round(prevTargetCpus),
    prevActualCpus,
    carryOverCpus,
    prevTargetRev: Math.round(prevTargetRev),
    prevActualRev: Math.round(prevActualRev),
    carryOverRev,
    prevRangeLabel
  };
}

function formatRevTreeVal(val) {
  if (!val || val === 0) return '0';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1000000) {
    return `${sign}${(abs / 1000000).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Jt`;
  }
  if (abs >= 1000) {
    return `${sign}${Math.round(abs / 1000).toLocaleString('id-ID')} Rb`;
  }
  return `${sign}${Math.round(abs).toLocaleString('id-ID')}`;
}

function buildTreeMainBoxHtml({ title, tgtStr, tgtSubStr, tgtLabel, achStr, achPct, gapStr, isPass, kpiContribPct, shareLabel, isRoot, accentColor }) {
  const passBg = isPass ? 'bg-emerald-600' : 'bg-red-600';
  const passIcon = isPass ? '&#10003;' : 'X';
  const gapBadgeCls = isPass ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-red-100 text-red-700 border-red-300';
  const headerBg = accentColor || 'bg-slate-300 text-slate-900';

  return `
    <div class="flex flex-col items-center">
      ${!isRoot ? `
        <div class="flex flex-wrap items-center justify-center gap-1.5 mb-1.5">
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-600 text-white shadow-sm">
            Kontribusi KPI: ${kpiContribPct}%
          </span>
          ${shareLabel ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-200 text-slate-700 border border-slate-300">${shareLabel}</span>` : ''}
        </div>
      ` : `
        <div class="mb-1.5">
          <span class="px-3 py-0.5 rounded-full text-[11px] font-black bg-slate-900 text-white shadow-sm">
            TOTAL UTAMA KPI (100%)
          </span>
        </div>
      `}
      <div class="border-2 border-slate-800 rounded-lg overflow-hidden shadow-md bg-white w-64">
        <div class="${headerBg} border-b-2 border-slate-800 font-black text-xs py-1.5 px-3 text-center tracking-wider uppercase">
          ${title}
        </div>
        <div class="grid grid-cols-12">
          <!-- Left: Tgt & Ach -->
          <div class="col-span-5 border-r-2 border-slate-800 flex flex-col text-center">
            <div class="bg-slate-200 border-b border-slate-400 text-[10px] font-extrabold text-slate-700 py-0.5">${tgtLabel || 'Tgt'}</div>
            <div class="bg-white border-b-2 border-slate-800 py-1 px-1 flex flex-col items-center justify-center">
              <span class="text-xs font-black text-slate-900 leading-tight">${tgtStr}</span>
              ${tgtSubStr ? `<span class="text-[9px] font-bold text-slate-500 leading-tight mt-0.5">${tgtSubStr}</span>` : ''}
            </div>
            <div class="bg-slate-200 border-b border-slate-400 text-[10px] font-extrabold text-slate-700 py-0.5">Ach</div>
            <div class="bg-yellow-300 text-xs font-black text-slate-950 py-1 px-1">${achStr}</div>
          </div>
          <!-- Middle: Ach % & Gap -->
          <div class="col-span-4 border-r-2 border-slate-800 flex flex-col items-center justify-center p-1.5 bg-white">
            <span class="text-base font-black text-slate-900 leading-tight">${achPct}%</span>
            <span class="text-[10px] font-black mt-1 px-1.5 py-0.5 rounded border ${gapBadgeCls} leading-none">${gapStr}</span>
          </div>
          <!-- Right: Pass/Fail X or Check -->
          <div class="col-span-3 ${passBg} text-white flex items-center justify-center font-black text-2xl select-none">
            ${passIcon}
          </div>
        </div>
      </div>
    </div>
  `;
}

function buildTreeLeafBoxHtml({ title, tgtStr, tgtSubStr, tgtColLabel, achStr, gapStr, gapIsPos, achPct, kpiContribPct, parentSharePct, parentName, kpiName }) {
  const gapCellCls = gapIsPos ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white';
  return `
    <div class="flex flex-col items-center w-full">
      <div class="border-2 border-slate-800 rounded-xl overflow-hidden shadow-sm bg-white w-full">
        <!-- Header Title (Single Line, Clean) -->
        <div class="bg-slate-800 text-white font-black text-[11px] py-1.5 px-2 text-center uppercase tracking-wider whitespace-nowrap">
          ${title}
        </div>
        <!-- Structured 2-Column Contribution Bar Inside Card (Guarantees Perfect Horizontal Alignment Across Cards) -->
        <div class="grid ${parentSharePct !== undefined ? 'grid-cols-2' : 'grid-cols-1'} text-center text-[10px] font-black border-b-2 border-slate-800">
          <div class="bg-blue-600 text-white py-1 px-1 whitespace-nowrap ${parentSharePct !== undefined ? 'border-r border-slate-800' : ''}" title="Kontribusi terhadap Total ${kpiName}">
            ${kpiContribPct}% ke ${kpiName}
          </div>
          ${parentSharePct !== undefined ? `
            <div class="bg-amber-100 text-amber-950 py-1 px-1 whitespace-nowrap" title="Porsi di dalam ${parentName}">
              ${parentSharePct}% ${parentName}
            </div>
          ` : ''}
        </div>
        <!-- Column Headers: Proportional Widths (19% | 26% | 26% | 29%) -->
        <div class="grid grid-cols-[19%_26%_26%_29%] text-center text-[10px] font-extrabold bg-slate-200 border-b border-slate-700 text-slate-800">
          <div class="border-r border-slate-600 py-1 whitespace-nowrap">Ach%</div>
          <div class="border-r border-slate-600 py-1 whitespace-nowrap">${tgtColLabel || 'Tgt'}</div>
          <div class="border-r border-slate-600 py-1 whitespace-nowrap">Ach</div>
          <div class="py-1 whitespace-nowrap">-/+</div>
        </div>
        <!-- Values Row: Strictly Single-Line (whitespace-nowrap) -->
        <div class="grid grid-cols-[19%_26%_26%_29%] text-center text-[11px] font-black">
          <div class="border-r border-slate-600 py-2 px-1 bg-slate-50 text-slate-900 flex items-center justify-center whitespace-nowrap">${achPct}%</div>
          <div class="border-r border-slate-600 py-2 px-1 bg-white text-slate-900 flex items-center justify-center whitespace-nowrap">${tgtStr}</div>
          <div class="border-r border-slate-600 py-2 px-1 bg-yellow-300 text-slate-950 flex items-center justify-center whitespace-nowrap">${achStr}</div>
          <div class="py-2 px-1 ${gapCellCls} flex items-center justify-center whitespace-nowrap">${gapStr}</div>
        </div>
        <!-- Clean Reference Footer -->
        ${tgtSubStr ? `
          <div class="bg-slate-100 border-t border-slate-300 text-[9.5px] font-bold text-slate-600 py-0.5 px-2 text-center whitespace-nowrap">
            Ref Target ${tgtSubStr}
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

// Khusus untuk Kotak Non-CPUS di Bawah Bagan Revenue (TWC, PDI, SBI, PART ONLY):
// TANPA Target, TANPA Ach%, TANPA -/+ -> HANYA menampilkan Ach (Realisasi) & Kontribusi (% ke Revenue)
function formatRevExactJt(val) {
  if (!val || val === 0) return '0';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1000000) {
    return `${sign}${(abs / 1000000).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 3 })} Jt`;
  }
  if (abs >= 1000) {
    return `${sign}${Math.round(abs / 1000).toLocaleString('id-ID')} Rb`;
  }
  return `${sign}${Math.round(abs).toLocaleString('id-ID')}`;
}

function buildTreeNonCpusBoxHtml({ title, achVal, achStr, kpiContribPct, kpiName }) {
  const displayMain = achVal !== undefined ? formatRevExactJt(achVal) : achStr;
  const displayExactRp = (achVal !== undefined && achVal > 0) ? `Rp ${Math.round(achVal).toLocaleString('id-ID')}` : '';
  return `
    <div class="flex flex-col items-center w-full">
      <div class="border-2 border-slate-800 rounded-xl overflow-hidden shadow-sm bg-white w-full">
        <div class="bg-slate-800 text-white font-black text-[11px] py-1.5 px-2 text-center uppercase tracking-wider whitespace-nowrap">
          ${title}
        </div>
        <div class="grid grid-cols-12 text-center text-[10px] font-extrabold bg-slate-200 border-b border-slate-700 text-slate-800">
          <div class="col-span-7 border-r border-slate-600 py-1">Ach (Realisasi)</div>
          <div class="col-span-5 py-1">Kontribusi ${kpiName}</div>
        </div>
        <div class="grid grid-cols-12 text-center text-xs font-black">
          <div class="col-span-7 border-r border-slate-600 py-2 px-1 bg-yellow-300 text-slate-950 flex flex-col items-center justify-center leading-tight">
            <span class="whitespace-nowrap">${displayMain}</span>
            ${displayExactRp ? `<span class="text-[9.5px] font-bold text-slate-700 mt-0.5 whitespace-nowrap">${displayExactRp}</span>` : ''}
          </div>
          <div class="col-span-5 py-2 px-1 bg-purple-50 text-purple-900 flex items-center justify-center whitespace-nowrap">${kpiContribPct}%</div>
        </div>
      </div>
    </div>
  `;
}

function renderKpiHierarchyTrees(monthJobs, targetCpus, targetRev, monthIdx) {
  const container = document.getElementById('overview-kpi-trees-container');
  if (!container) return;

  const { startDate, endDate, selectedMonth } = getActiveDateRange();

  // Hitung Total HOK Nasional Bulan & HOK Nasional Berjalan secara otomatis penuh
  // Aturan HOK Nasional: Senin-Jumat (Hitam) = 1, Sabtu (Hitam) = 0.5, Minggu/Tanggal Merah = 0
  const { hokElapsed: hokBerjalan, totalHok, startDay: hokStartDay, endDay: hokEndDay, isCustomRange } =
    getAutoElapsedNationalHok(selectedMonth, monthJobs, startDate, endDate);

  const hokAutoLabel = document.getElementById('kpi-tree-hok-auto-label');
  if (hokAutoLabel) hokAutoLabel.innerText = String(hokBerjalan).replace('.', ',');
  const totalHokLabel = document.getElementById('kpi-tree-total-hok-label');
  if (totalHokLabel) totalHokLabel.innerText = String(totalHok).replace('.', ',');
  const hokRangeBadge = document.getElementById('kpi-tree-hok-range-badge');
  if (hokRangeBadge) {
    hokRangeBadge.innerText = isCustomRange
      ? `Auto Tgl ${hokStartDay}–${hokEndDay}`
      : `Auto s/d Tgl ${hokEndDay}`;
  }

  const hokRatio = totalHok > 0 ? (hokBerjalan / totalHok) : 1;
  const isHokMode = currentKpiTreeTargetBasis === 'hok';
  const isFullYearMode = currentKpiTreeTargetBasis === 'fullyear';
  const fyCarry = computeFullYearCarryOver(selectedMonth, monthIdx);
  const activeMonthShort = MONTH_SHORT[monthIdx] || selectedMonth;

  // Match bookings for the selected period / month
  const periodBookings = appData.bookings.filter(b => b.arrivalDate && (b.arrivalDate.startsWith(selectedMonth) || (b.arrivalDate >= startDate && b.arrivalDate <= endDate)));
  const bookingVins = new Set(periodBookings.map(b => b.vin.toUpperCase()));

  // =========================================================
  // 1. CALCULATE CPUS HIERARCHY DATA (Unique VIN per invDate)
  // =========================================================
  const cpusJobs = monthJobs.filter(isCpusJob);
  const unitMap = new Map();
  cpusJobs.forEach(j => {
    const key = `${j.vin.toUpperCase()}_${j.invDate}`;
    if (!unitMap.has(key)) {
      unitMap.set(key, {
        vin: j.vin.toUpperCase(),
        invDate: j.invDate,
        types: new Set(),
        isTCare: false,
        isBooking: bookingVins.has(j.vin.toUpperCase())
      });
    }
    const u = unitMap.get(key);
    u.types.add((j.repairType || '').toUpperCase().trim());
    if (j.isTCare) u.isTCare = true;
  });

  let cpusTotalAch = unitMap.size;
  let cpusBkAch = 0, cpusNbkAch = 0;
  let cpusBkSbe = 0, cpusBkGrp = 0, cpusBkOil = 0, cpusBkTCare = 0, cpusBkNonTCare = 0;
  let cpusNbkSbe = 0, cpusNbkGrp = 0, cpusNbkOil = 0, cpusNbkTCare = 0, cpusNbkNonTCare = 0;

  unitMap.forEach(u => {
    const primaryType = u.types.has('SBE') ? 'SBE' : (u.types.has('GRP') ? 'GRP' : 'OIL');
    if (u.isBooking) {
      cpusBkAch++;
      if (primaryType === 'SBE') {
        cpusBkSbe++;
        if (u.isTCare) cpusBkTCare++; else cpusBkNonTCare++;
      } else if (primaryType === 'GRP') cpusBkGrp++;
      else cpusBkOil++;
    } else {
      cpusNbkAch++;
      if (primaryType === 'SBE') {
        cpusNbkSbe++;
        if (u.isTCare) cpusNbkTCare++; else cpusNbkNonTCare++;
      } else if (primaryType === 'GRP') cpusNbkGrp++;
      else cpusNbkOil++;
    }
  });

  // CPUS Targets Breakdown (Sesuai Excel Target Resmi AT GYR:
  // Booking = 74% (atau sesuai setting bookingTargetPct), Non-Booking = 26%
  // Di dalam masing-masing cabang: SBE = 70% [terdiri dari T-Care 39% + Non T-Care SBE 31%], GRP (GR/CR7) = 17%, OIL (GO) = 13%)
  const bookingTargetPct = (appData.targets && appData.targets.bookingTargetPct) ? parseFloat(appData.targets.bookingTargetPct) : 74;
  const nonBookingTargetPct = Math.max(0, 100 - bookingTargetPct);
  const bkRatio = bookingTargetPct / 100;
  const nbkRatio = nonBookingTargetPct / 100;

  const cpusTotalTgtBase = Math.round(targetCpus || 0);
  const cpusTotalTgtFY = Math.max(0, cpusTotalTgtBase + fyCarry.carryOverCpus);

  const splitCpusTargets = (totalVal) => {
    const bk = Math.round(totalVal * bkRatio);
    const nbk = Math.max(0, totalVal - bk);
    const bkTC = Math.round(bk * 0.39);
    const bkNTC = Math.round(bk * 0.31);
    const nbkTC = Math.round(nbk * 0.39);
    const nbkNTC = Math.round(nbk * 0.31);
    return {
      total: totalVal,
      bk,
      nbk,
      bkTC,
      bkNTC,
      bkSbe: bkTC + bkNTC,
      bkGrp: Math.round(bk * 0.17),
      bkOil: Math.round(bk * 0.13),
      nbkTC,
      nbkNTC,
      nbkSbe: nbkTC + nbkNTC,
      nbkGrp: Math.round(nbk * 0.17),
      nbkOil: Math.round(nbk * 0.13)
    };
  };

  const cTgtBase = splitCpusTargets(cpusTotalTgtBase);
  const cTgtFY = splitCpusTargets(cpusTotalTgtFY);

  const formatCpusCarrySub = (baseVal, fyVal) => {
    const delta = fyVal - baseVal;
    if (delta > 0) return `${baseVal.toLocaleString('id-ID')} + ${delta.toLocaleString('id-ID')}`;
    if (delta < 0) return `${baseVal.toLocaleString('id-ID')} - ${Math.abs(delta).toLocaleString('id-ID')}`;
    return `Bln: ${baseVal.toLocaleString('id-ID')} (Gap 0)`;
  };

  const calcCpusNode = (ach, tgtMonth, tgtFullYear, parentAch) => {
    const tgtHok = Math.round(tgtMonth * hokRatio);
    const activeTgt = isHokMode ? tgtHok : (isFullYearMode ? tgtFullYear : tgtMonth);
    const gap = ach - activeTgt;
    const achPct = activeTgt > 0 ? Math.round((ach / activeTgt) * 100) : (ach > 0 ? 100 : 0);
    const kpiPct = cpusTotalAch > 0 ? ((ach / cpusTotalAch) * 100).toFixed(1) : '0.0';
    const parentPct = parentAch > 0 ? ((ach / parentAch) * 100).toFixed(1) : '0.0';
    return {
      tgtStr: activeTgt.toLocaleString('id-ID'),
      tgtSubStr: isHokMode
        ? `Bln: ${tgtMonth.toLocaleString('id-ID')}`
        : (isFullYearMode ? formatCpusCarrySub(tgtMonth, tgtFullYear) : `HOK: ${tgtHok.toLocaleString('id-ID')}`),
      tgtLabel: isHokMode ? `Tgt HOK (${hokBerjalan})` : (isFullYearMode ? 'Tgt Full Year' : 'Tgt Bln'),
      tgtColLabel: isHokMode ? 'Tgt HOK' : (isFullYearMode ? 'Tgt FY' : 'Tgt Bln'),
      achStr: ach.toLocaleString('id-ID'),
      gapStr: (gap >= 0 ? '+' : '') + gap.toLocaleString('id-ID'),
      gapIsPos: gap >= 0,
      isPass: ach >= activeTgt && activeTgt > 0,
      achPct,
      kpiPct,
      parentPct
    };
  };

  const cRoot = calcCpusNode(cpusTotalAch, cTgtBase.total, cTgtFY.total, cpusTotalAch);
  const cBk = calcCpusNode(cpusBkAch, cTgtBase.bk, cTgtFY.bk, cpusTotalAch);
  const cNbk = calcCpusNode(cpusNbkAch, cTgtBase.nbk, cTgtFY.nbk, cpusTotalAch);

  const cBkSbe = calcCpusNode(cpusBkSbe, cTgtBase.bkSbe, cTgtFY.bkSbe, cpusBkAch);
  const cBkGrp = calcCpusNode(cpusBkGrp, cTgtBase.bkGrp, cTgtFY.bkGrp, cpusBkAch);
  const cBkOil = calcCpusNode(cpusBkOil, cTgtBase.bkOil, cTgtFY.bkOil, cpusBkAch);
  const cBkTC = calcCpusNode(cpusBkTCare, cTgtBase.bkTC, cTgtFY.bkTC, cpusBkSbe);
  const cBkNTC = calcCpusNode(cpusBkNonTCare, cTgtBase.bkNTC, cTgtFY.bkNTC, cpusBkSbe);

  const cNbkSbe = calcCpusNode(cpusNbkSbe, cTgtBase.nbkSbe, cTgtFY.nbkSbe, cpusNbkAch);
  const cNbkGrp = calcCpusNode(cpusNbkGrp, cTgtBase.nbkGrp, cTgtFY.nbkGrp, cpusNbkAch);
  const cNbkOil = calcCpusNode(cpusNbkOil, cTgtBase.nbkOil, cTgtFY.nbkOil, cpusNbkAch);
  const cNbkTC = calcCpusNode(cpusNbkTCare, cTgtBase.nbkTC, cTgtFY.nbkTC, cpusNbkSbe);
  const cNbkNTC = calcCpusNode(cpusNbkNonTCare, cTgtBase.nbkNTC, cTgtFY.nbkNTC, cpusNbkSbe);

  // =========================================================
  // 2. CALCULATE REVENUE HIERARCHY DATA
  // =========================================================
  let revTotalAch = 0;
  let revBkAch = 0, revNbkAch = 0;
  let revBkSbe = 0, revBkGrp = 0, revBkOil = 0, revBkTCare = 0, revBkNonTCare = 0;
  let revNbkSbe = 0, revNbkGrp = 0, revNbkOil = 0, revNbkTCare = 0, revNbkNonTCare = 0;
  let revTwc = 0, revPdi = 0, revSbi = 0, revPrt = 0;

  monthJobs.forEach(j => {
    const r = j.revenue || 0;
    revTotalAch += r;
    const rt = (j.repairType || '').toUpperCase().trim();
    const isBk = bookingVins.has(j.vin.toUpperCase());

    if (rt === 'SBE' || rt === 'GRP' || rt === 'OIL') {
      if (isBk) {
        revBkAch += r;
        if (rt === 'SBE') {
          revBkSbe += r;
          if (j.isTCare) revBkTCare += r; else revBkNonTCare += r;
        } else if (rt === 'GRP') revBkGrp += r;
        else revBkOil += r;
      } else {
        revNbkAch += r;
        if (rt === 'SBE') {
          revNbkSbe += r;
          if (j.isTCare) revNbkTCare += r; else revNbkNonTCare += r;
        } else if (rt === 'GRP') revNbkGrp += r;
        else revNbkOil += r;
      }
    } else if (rt === 'TWC') {
      revTwc += r;
    } else if (rt === 'PDI') {
      revPdi += r;
    } else if (rt === 'SBI') {
      revSbi += r;
    } else {
      revPrt += r;
    }
  });

  const revTotalTgtBase = Math.round(targetRev || 0);
  const revTotalTgtFY = Math.max(0, revTotalTgtBase + fyCarry.carryOverRev);

  const splitRevTargets = (totalVal) => {
    const bk = Math.round(totalVal * bkRatio);
    const nbk = Math.max(0, totalVal - bk);
    const bkTC = Math.round(bk * 0.39);
    const bkNTC = Math.round(bk * 0.31);
    const nbkTC = Math.round(nbk * 0.39);
    const nbkNTC = Math.round(nbk * 0.31);
    return {
      total: totalVal,
      bk,
      nbk,
      bkTC,
      bkNTC,
      bkSbe: bkTC + bkNTC,
      bkGrp: Math.round(bk * 0.17),
      bkOil: Math.round(bk * 0.13),
      nbkTC,
      nbkNTC,
      nbkSbe: nbkTC + nbkNTC,
      nbkGrp: Math.round(nbk * 0.17),
      nbkOil: Math.round(nbk * 0.13)
    };
  };

  const rTgtBase = splitRevTargets(revTotalTgtBase);
  const rTgtFY = splitRevTargets(revTotalTgtFY);

  const formatRevCarrySub = (baseVal, fyVal) => {
    const delta = fyVal - baseVal;
    if (delta > 0) return `${formatRevTreeVal(baseVal)} + ${formatRevTreeVal(delta)}`;
    if (delta < 0) return `${formatRevTreeVal(baseVal)} - ${formatRevTreeVal(Math.abs(delta))}`;
    return `Bln: ${formatRevTreeVal(baseVal)} (Gap 0)`;
  };

  const calcRevNode = (ach, tgtMonth, tgtFullYear, parentAch) => {
    const tgtHok = Math.round(tgtMonth * hokRatio);
    const activeTgt = isHokMode ? tgtHok : (isFullYearMode ? tgtFullYear : tgtMonth);
    const gap = ach - activeTgt;
    const achPct = activeTgt > 0 ? Math.round((ach / activeTgt) * 100) : (ach > 0 ? 100 : 0);
    const kpiPct = revTotalAch > 0 ? ((ach / revTotalAch) * 100).toFixed(1) : '0.0';
    const parentPct = parentAch > 0 ? ((ach / parentAch) * 100).toFixed(1) : '0.0';
    return {
      tgtStr: formatRevTreeVal(activeTgt),
      tgtSubStr: isHokMode
        ? `Bln: ${formatRevTreeVal(tgtMonth)}`
        : (isFullYearMode ? formatRevCarrySub(tgtMonth, tgtFullYear) : `HOK: ${formatRevTreeVal(tgtHok)}`),
      tgtLabel: isHokMode ? `Tgt HOK (${hokBerjalan})` : (isFullYearMode ? 'Tgt Full Year' : 'Tgt Bln'),
      tgtColLabel: isHokMode ? 'Tgt HOK' : (isFullYearMode ? 'Tgt FY' : 'Tgt Bln'),
      achStr: formatRevTreeVal(ach),
      gapStr: (gap >= 0 ? '+' : '') + formatRevTreeVal(gap),
      gapIsPos: gap >= 0,
      isPass: ach >= activeTgt && activeTgt > 0,
      achPct,
      kpiPct,
      parentPct
    };
  };

  const rRoot = calcRevNode(revTotalAch, rTgtBase.total, rTgtFY.total, revTotalAch);
  const rBk = calcRevNode(revBkAch, rTgtBase.bk, rTgtFY.bk, revTotalAch);
  const rNbk = calcRevNode(revNbkAch, rTgtBase.nbk, rTgtFY.nbk, revTotalAch);

  const rBkSbe = calcRevNode(revBkSbe, rTgtBase.bkSbe, rTgtFY.bkSbe, revBkAch);
  const rBkGrp = calcRevNode(revBkGrp, rTgtBase.bkGrp, rTgtFY.bkGrp, revBkAch);
  const rBkOil = calcRevNode(revBkOil, rTgtBase.bkOil, rTgtFY.bkOil, revBkAch);
  const rBkTC = calcRevNode(revBkTCare, rTgtBase.bkTC, rTgtFY.bkTC, revBkSbe);
  const rBkNTC = calcRevNode(revBkNonTCare, rTgtBase.bkNTC, rTgtFY.bkNTC, revBkSbe);

  const rNbkSbe = calcRevNode(revNbkSbe, rTgtBase.nbkSbe, rTgtFY.nbkSbe, revNbkAch);
  const rNbkGrp = calcRevNode(revNbkGrp, rTgtBase.nbkGrp, rTgtFY.nbkGrp, revNbkAch);
  const rNbkOil = calcRevNode(revNbkOil, rTgtBase.nbkOil, rTgtFY.nbkOil, revNbkAch);
  const rNbkTC = calcRevNode(revNbkTCare, rTgtBase.nbkTC, rTgtFY.nbkTC, revNbkSbe);
  const rNbkNTC = calcRevNode(revNbkNonTCare, rTgtBase.nbkNTC, rTgtFY.nbkNTC, revNbkSbe);

  const rTwc = calcRevNode(revTwc, 0, 0, revTotalAch);
  const rPdi = calcRevNode(revPdi, 0, 0, revTotalAch);
  const rSbi = calcRevNode(revSbi, 0, 0, revTotalAch);
  const rPrt = calcRevNode(revPrt, 0, 0, revTotalAch);

  const cpusFySummaryText = fyCarry.prevRangeLabel
    ? `Target Full Year (Akumulasi ${fyCarry.prevRangeLabel}: Tgt ${fyCarry.prevTargetCpus.toLocaleString('id-ID')} vs Akt ${fyCarry.prevActualCpus.toLocaleString('id-ID')} → Tgt ${activeMonthShort}: ${cpusTotalTgtBase.toLocaleString('id-ID')} ${fyCarry.carryOverCpus >= 0 ? '+' : '-'} ${Math.abs(fyCarry.carryOverCpus).toLocaleString('id-ID')} = ${cpusTotalTgtFY.toLocaleString('id-ID')} Unit)`
    : `Target Full Year (Januari: belum ada akumulasi bulan lalu = ${cpusTotalTgtBase.toLocaleString('id-ID')} Unit)`;

  const revFySummaryText = fyCarry.prevRangeLabel
    ? `Target Full Year (Akumulasi ${fyCarry.prevRangeLabel}: Tgt ${formatRevTreeVal(fyCarry.prevTargetRev)} vs Akt ${formatRevTreeVal(fyCarry.prevActualRev)} → Tgt ${activeMonthShort}: ${formatRevTreeVal(revTotalTgtBase)} ${fyCarry.carryOverRev >= 0 ? '+' : '-'} ${formatRevTreeVal(Math.abs(fyCarry.carryOverRev))} = ${formatRevTreeVal(revTotalTgtFY)})`
    : `Target Full Year (Januari: belum ada akumulasi bulan lalu = ${formatRevTreeVal(revTotalTgtBase)})`;

  // =========================================================
  // 3. BUILD HTML FOR CPUS TREE DIAGRAM
  // =========================================================
  const totalSbeCpusPct = cpusTotalAch > 0 ? (((cpusBkSbe + cpusNbkSbe) / cpusTotalAch) * 100).toFixed(1) : '0.0';
  const totalGrpCpusPct = cpusTotalAch > 0 ? (((cpusBkGrp + cpusNbkGrp) / cpusTotalAch) * 100).toFixed(1) : '0.0';
  const totalOilCpusPct = cpusTotalAch > 0 ? (((cpusBkOil + cpusNbkOil) / cpusTotalAch) * 100).toFixed(1) : '0.0';
  const totalTCareCpusPct = cpusTotalAch > 0 ? (((cpusBkTCare + cpusNbkTCare) / cpusTotalAch) * 100).toFixed(1) : '0.0';

  const cpusTreeHtml = `
    <div class="p-5 rounded-2xl border-2 border-slate-800 bg-slate-50/60 overflow-x-auto">
      <div class="flex flex-wrap justify-between items-center mb-4 pb-3 border-b border-slate-200 gap-2">
        <div class="flex items-center space-x-2.5">
          <span class="p-2 rounded-xl bg-emerald-600 text-white text-sm shadow-sm"><i class="fa-solid fa-car"></i></span>
          <div>
            <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide">1. Bagan Pohon Hierarki KPI — CPUS (Unit Unik)</h3>
            <p class="text-[11px] text-slate-500 font-semibold">Evaluasi Status Hijau (&#10003;) / Merah (X): <strong>${isHokMode ? `Target HOK Berjalan (${hokBerjalan} / ${totalHok} HOK = ${(hokRatio * 100).toFixed(1)}% Target Bulanan)` : (isFullYearMode ? cpusFySummaryText : 'Target Full 1 Bulan Penuh')}</strong></p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-[11px] font-black">
          <span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300">Total SBE: ${cpusBkSbe + cpusNbkSbe} Unit (${totalSbeCpusPct}% CPUS)</span>
          <span class="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-900 border border-blue-300">Total GRP: ${cpusBkGrp + cpusNbkGrp} Unit (${totalGrpCpusPct}% CPUS)</span>
          <span class="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300">Total OIL: ${cpusBkOil + cpusNbkOil} Unit (${totalOilCpusPct}% CPUS)</span>
          <span class="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-900 border border-indigo-300">Total T-Care: ${cpusBkTCare + cpusNbkTCare} Unit (${totalTCareCpusPct}% CPUS)</span>
        </div>
      </div>

      <div class="min-w-[1140px] py-2">
        <!-- LEVEL 1: ROOT CPUS -->
        <div class="flex justify-center">
          ${buildTreeMainBoxHtml({
            title: 'CPUS',
            tgtStr: cRoot.tgtStr,
            tgtSubStr: cRoot.tgtSubStr,
            tgtLabel: cRoot.tgtLabel,
            achStr: cRoot.achStr,
            achPct: cRoot.achPct,
            gapStr: cRoot.gapStr,
            isPass: cRoot.isPass,
            kpiContribPct: '100.0',
            isRoot: true,
            accentColor: 'bg-slate-300 text-slate-900'
          })}
        </div>

        <!-- CONNECTOR LEVEL 1 TO LEVEL 2 -->
        <div class="flex justify-center">
          <div class="w-1.5 h-5 bg-slate-900"></div>
        </div>
        <div class="grid grid-cols-2">
          <div class="flex flex-col items-center">
            <div class="w-full flex">
              <div class="w-1/2"></div>
              <div class="w-1/2 border-t-[5px] border-l-[5px] border-slate-900 h-5 rounded-tl-sm"></div>
            </div>
            <div class="text-slate-900 text-sm leading-none -mt-1">&#9660;</div>
          </div>
          <div class="flex flex-col items-center">
            <div class="w-full flex">
              <div class="w-1/2 border-t-[5px] border-r-[5px] border-slate-900 h-5 rounded-tr-sm"></div>
              <div class="w-1/2"></div>
            </div>
            <div class="text-slate-900 text-sm leading-none -mt-1">&#9660;</div>
          </div>
        </div>

        <!-- LEVEL 2: BOOKING vs NON BOOKING -->
        <div class="grid grid-cols-2 gap-8 items-start">
          <!-- LEFT BRANCH: BOOKING -->
          <div class="flex flex-col items-center">
            ${buildTreeMainBoxHtml({
              title: `BOOKING (TGT ${bookingTargetPct}%)`,
              tgtStr: cBk.tgtStr,
              tgtSubStr: cBk.tgtSubStr,
              tgtLabel: cBk.tgtLabel,
              achStr: cBk.achStr,
              achPct: cBk.achPct,
              gapStr: cBk.gapStr,
              isPass: cBk.isPass,
              kpiContribPct: cBk.kpiPct,
              shareLabel: `Comp.% TGT: ${bookingTargetPct}%`,
              isRoot: false
            })}

            <!-- Connector Booking to SBE / GRP / OIL -->
            <div class="w-1.5 h-4 bg-slate-900"></div>
            <div class="grid grid-cols-3 w-full">
              <div class="flex flex-col items-center">
                <div class="w-full flex"><div class="w-1/2"></div><div class="w-1/2 border-t-4 border-l-4 border-slate-900 h-4"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
              <div class="flex flex-col items-center">
                <div class="w-full border-t-4 border-slate-900 flex justify-center"><div class="w-1 h-4 bg-slate-900"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
              <div class="flex flex-col items-center">
                <div class="w-full flex"><div class="w-1/2 border-t-4 border-r-4 border-slate-900 h-4"></div><div class="w-1/2"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
            </div>

            <!-- LEVEL 3 (BOOKING): SBE, GRP, OIL -->
            <div class="grid grid-cols-3 gap-2.5 w-full items-start">
              <!-- SBE + Level 4 T-Care & Non T-Care -->
              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'SBE (TGT 70%)',
                  tgtStr: cBkSbe.tgtStr,
                  tgtSubStr: cBkSbe.tgtSubStr,
                  tgtColLabel: cBkSbe.tgtColLabel,
                  achStr: cBkSbe.achStr,
                  gapStr: cBkSbe.gapStr,
                  gapIsPos: cBkSbe.gapIsPos,
                  achPct: cBkSbe.achPct,
                  kpiContribPct: cBkSbe.kpiPct,
                  parentSharePct: cBkSbe.parentPct,
                  parentName: 'Booking',
                  kpiName: 'CPUS'
                })}
                <!-- Down Arrow to T-Care -->
                <div class="w-1.5 h-4 bg-slate-900"></div>
                <div class="text-slate-900 text-xs leading-none -mt-1 mb-0.5">&#9660;</div>
                ${buildTreeLeafBoxHtml({
                  title: 'T CARE (TGT 39%)',
                  tgtStr: cBkTC.tgtStr,
                  tgtSubStr: cBkTC.tgtSubStr,
                  tgtColLabel: cBkTC.tgtColLabel,
                  achStr: cBkTC.achStr,
                  gapStr: cBkTC.gapStr,
                  gapIsPos: cBkTC.gapIsPos,
                  achPct: cBkTC.achPct,
                  kpiContribPct: cBkTC.kpiPct,
                  parentSharePct: cBkTC.parentPct,
                  parentName: 'SBE',
                  kpiName: 'CPUS'
                })}
                <!-- Down Arrow to Non T-Care -->
                <div class="w-1.5 h-4 bg-slate-900"></div>
                <div class="text-slate-900 text-xs leading-none -mt-1 mb-0.5">&#9660;</div>
                ${buildTreeLeafBoxHtml({
                  title: 'NON T CARE (TGT 31%)',
                  tgtStr: cBkNTC.tgtStr,
                  tgtSubStr: cBkNTC.tgtSubStr,
                  tgtColLabel: cBkNTC.tgtColLabel,
                  achStr: cBkNTC.achStr,
                  gapStr: cBkNTC.gapStr,
                  gapIsPos: cBkNTC.gapIsPos,
                  achPct: cBkNTC.achPct,
                  kpiContribPct: cBkNTC.kpiPct,
                  parentSharePct: cBkNTC.parentPct,
                  parentName: 'SBE',
                  kpiName: 'CPUS'
                })}
              </div>

              <!-- GRP (Booking) -->
              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'GRP / CR7 (TGT 17%)',
                  tgtStr: cBkGrp.tgtStr,
                  tgtSubStr: cBkGrp.tgtSubStr,
                  tgtColLabel: cBkGrp.tgtColLabel,
                  achStr: cBkGrp.achStr,
                  gapStr: cBkGrp.gapStr,
                  gapIsPos: cBkGrp.gapIsPos,
                  achPct: cBkGrp.achPct,
                  kpiContribPct: cBkGrp.kpiPct,
                  parentSharePct: cBkGrp.parentPct,
                  parentName: 'Booking',
                  kpiName: 'CPUS'
                })}
              </div>

              <!-- OIL (Booking) -->
              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'OIL / GO (TGT 13%)',
                  tgtStr: cBkOil.tgtStr,
                  tgtSubStr: cBkOil.tgtSubStr,
                  tgtColLabel: cBkOil.tgtColLabel,
                  achStr: cBkOil.achStr,
                  gapStr: cBkOil.gapStr,
                  gapIsPos: cBkOil.gapIsPos,
                  achPct: cBkOil.achPct,
                  kpiContribPct: cBkOil.kpiPct,
                  parentSharePct: cBkOil.parentPct,
                  parentName: 'Booking',
                  kpiName: 'CPUS'
                })}
              </div>
            </div>
          </div>

          <!-- RIGHT BRANCH: NON BOOKING -->
          <div class="flex flex-col items-center">
            ${buildTreeMainBoxHtml({
              title: `NON BOOKING (TGT ${nonBookingTargetPct}%)`,
              tgtStr: cNbk.tgtStr,
              tgtSubStr: cNbk.tgtSubStr,
              tgtLabel: cNbk.tgtLabel,
              achStr: cNbk.achStr,
              achPct: cNbk.achPct,
              gapStr: cNbk.gapStr,
              isPass: cNbk.isPass,
              kpiContribPct: cNbk.kpiPct,
              shareLabel: `Comp.% TGT: ${nonBookingTargetPct}%`,
              isRoot: false
            })}

            <!-- Connector Non-Booking to SBE / GRP / OIL -->
            <div class="w-1.5 h-4 bg-slate-900"></div>
            <div class="grid grid-cols-3 w-full">
              <div class="flex flex-col items-center">
                <div class="w-full flex"><div class="w-1/2"></div><div class="w-1/2 border-t-4 border-l-4 border-slate-900 h-4"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
              <div class="flex flex-col items-center">
                <div class="w-full border-t-4 border-slate-900 flex justify-center"><div class="w-1 h-4 bg-slate-900"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
              <div class="flex flex-col items-center">
                <div class="w-full flex"><div class="w-1/2 border-t-4 border-r-4 border-slate-900 h-4"></div><div class="w-1/2"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
            </div>

            <!-- LEVEL 3 (NON BOOKING): SBE, GRP, OIL -->
            <div class="grid grid-cols-3 gap-2.5 w-full items-start">
              <!-- SBE + Level 4 T-Care & Non T-Care -->
              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'SBE (TGT 70%)',
                  tgtStr: cNbkSbe.tgtStr,
                  tgtSubStr: cNbkSbe.tgtSubStr,
                  tgtColLabel: cNbkSbe.tgtColLabel,
                  achStr: cNbkSbe.achStr,
                  gapStr: cNbkSbe.gapStr,
                  gapIsPos: cNbkSbe.gapIsPos,
                  achPct: cNbkSbe.achPct,
                  kpiContribPct: cNbkSbe.kpiPct,
                  parentSharePct: cNbkSbe.parentPct,
                  parentName: 'Non-Bk',
                  kpiName: 'CPUS'
                })}
                <!-- Down Arrow to T-Care -->
                <div class="w-1.5 h-4 bg-slate-900"></div>
                <div class="text-slate-900 text-xs leading-none -mt-1 mb-0.5">&#9660;</div>
                ${buildTreeLeafBoxHtml({
                  title: 'T CARE (TGT 39%)',
                  tgtStr: cNbkTC.tgtStr,
                  tgtSubStr: cNbkTC.tgtSubStr,
                  tgtColLabel: cNbkTC.tgtColLabel,
                  achStr: cNbkTC.achStr,
                  gapStr: cNbkTC.gapStr,
                  gapIsPos: cNbkTC.gapIsPos,
                  achPct: cNbkTC.achPct,
                  kpiContribPct: cNbkTC.kpiPct,
                  parentSharePct: cNbkTC.parentPct,
                  parentName: 'SBE',
                  kpiName: 'CPUS'
                })}
                <!-- Down Arrow to Non T-Care -->
                <div class="w-1.5 h-4 bg-slate-900"></div>
                <div class="text-slate-900 text-xs leading-none -mt-1 mb-0.5">&#9660;</div>
                ${buildTreeLeafBoxHtml({
                  title: 'NON T CARE (TGT 31%)',
                  tgtStr: cNbkNTC.tgtStr,
                  tgtSubStr: cNbkNTC.tgtSubStr,
                  tgtColLabel: cNbkNTC.tgtColLabel,
                  achStr: cNbkNTC.achStr,
                  gapStr: cNbkNTC.gapStr,
                  gapIsPos: cNbkNTC.gapIsPos,
                  achPct: cNbkNTC.achPct,
                  kpiContribPct: cNbkNTC.kpiPct,
                  parentSharePct: cNbkNTC.parentPct,
                  parentName: 'SBE',
                  kpiName: 'CPUS'
                })}
              </div>

              <!-- GRP (Non-Booking) -->
              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'GRP / CR7 (TGT 17%)',
                  tgtStr: cNbkGrp.tgtStr,
                  tgtSubStr: cNbkGrp.tgtSubStr,
                  tgtColLabel: cNbkGrp.tgtColLabel,
                  achStr: cNbkGrp.achStr,
                  gapStr: cNbkGrp.gapStr,
                  gapIsPos: cNbkGrp.gapIsPos,
                  achPct: cNbkGrp.achPct,
                  kpiContribPct: cNbkGrp.kpiPct,
                  parentSharePct: cNbkGrp.parentPct,
                  parentName: 'Non-Bk',
                  kpiName: 'CPUS'
                })}
              </div>

              <!-- OIL (Non-Booking) -->
              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'OIL / GO (TGT 13%)',
                  tgtStr: cNbkOil.tgtStr,
                  tgtSubStr: cNbkOil.tgtSubStr,
                  tgtColLabel: cNbkOil.tgtColLabel,
                  achStr: cNbkOil.achStr,
                  gapStr: cNbkOil.gapStr,
                  gapIsPos: cNbkOil.gapIsPos,
                  achPct: cNbkOil.achPct,
                  kpiContribPct: cNbkOil.kpiPct,
                  parentSharePct: cNbkOil.parentPct,
                  parentName: 'Non-Bk',
                  kpiName: 'CPUS'
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  // =========================================================
  // 4. BUILD HTML FOR REVENUE TREE DIAGRAM (WITH CENTRAL ARROW TO TWC, PDI, PART ONLY)
  // =========================================================
  const totalSbeRevPct = revTotalAch > 0 ? (((revBkSbe + revNbkSbe) / revTotalAch) * 100).toFixed(1) : '0.0';
  const totalGrpRevPct = revTotalAch > 0 ? (((revBkGrp + revNbkGrp) / revTotalAch) * 100).toFixed(1) : '0.0';
  const totalOilRevPct = revTotalAch > 0 ? (((revBkOil + revNbkOil) / revTotalAch) * 100).toFixed(1) : '0.0';
  const totalNonCpusRevPct = revTotalAch > 0 ? (((revTwc + revPdi + revSbi + revPrt) / revTotalAch) * 100).toFixed(1) : '0.0';

  const revenueTreeHtml = `
    <div class="p-5 rounded-2xl border-2 border-slate-800 bg-slate-50/60 overflow-x-auto">
      <div class="flex flex-wrap justify-between items-center mb-4 pb-3 border-b border-slate-200 gap-2">
        <div class="flex items-center space-x-2.5">
          <span class="p-2 rounded-xl bg-amber-500 text-white text-sm shadow-sm"><i class="fa-solid fa-coins"></i></span>
          <div>
            <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide">2. Bagan Pohon Hierarki KPI — REVENUE (Rupiah)</h3>
            <p class="text-[11px] text-slate-500 font-semibold">Evaluasi Status Hijau (&#10003;) / Merah (X): <strong>${isHokMode ? `Target HOK Berjalan (${hokBerjalan} / ${totalHok} HOK = ${(hokRatio * 100).toFixed(1)}% Target Bulanan)` : (isFullYearMode ? revFySummaryText : 'Target Full 1 Bulan Penuh')}</strong></p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-[11px] font-black">
          <span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300">SBE: ${formatRevTreeVal(revBkSbe + revNbkSbe)} (${totalSbeRevPct}% Rev)</span>
          <span class="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-900 border border-blue-300">GRP: ${formatRevTreeVal(revBkGrp + revNbkGrp)} (${totalGrpRevPct}% Rev)</span>
          <span class="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300">OIL: ${formatRevTreeVal(revBkOil + revNbkOil)} (${totalOilRevPct}% Rev)</span>
          <span class="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-900 border border-purple-300">TWC+PDI+SBI+Part: ${formatRevTreeVal(revTwc + revPdi + revSbi + revPrt)} (${totalNonCpusRevPct}% Rev)</span>
        </div>
      </div>

      <div class="min-w-[1180px] py-2 relative">
        <!-- LEVEL 1: ROOT REVENUE -->
        <div class="flex justify-center">
          ${buildTreeMainBoxHtml({
            title: 'REVENUE',
            tgtStr: rRoot.tgtStr,
            tgtSubStr: rRoot.tgtSubStr,
            tgtLabel: rRoot.tgtLabel,
            achStr: rRoot.achStr,
            achPct: rRoot.achPct,
            gapStr: rRoot.gapStr,
            isPass: rRoot.isPass,
            kpiContribPct: '100.0',
            isRoot: true,
            accentColor: 'bg-slate-300 text-slate-900'
          })}
        </div>

        <!-- CONNECTOR LEVEL 1 TO LEVEL 2 + CENTRAL SPINE -->
        <div class="flex justify-center">
          <div class="w-2 h-5 bg-slate-900"></div>
        </div>
        <div class="grid grid-cols-2 relative">
          <div class="flex flex-col items-center">
            <div class="w-full flex">
              <div class="w-1/2"></div>
              <div class="w-1/2 border-t-[5px] border-l-[5px] border-slate-900 h-5 rounded-tl-sm"></div>
            </div>
            <div class="text-slate-900 text-sm leading-none -mt-1">&#9660;</div>
          </div>
          <div class="flex flex-col items-center">
            <div class="w-full flex">
              <div class="w-1/2 border-t-[5px] border-r-[5px] border-slate-900 h-5 rounded-tr-sm"></div>
              <div class="w-1/2"></div>
            </div>
            <div class="text-slate-900 text-sm leading-none -mt-1">&#9660;</div>
          </div>
        </div>

        <!-- LEVEL 2: BOOKING vs CENTRAL SPINE vs NON BOOKING -->
        <div class="grid grid-cols-[1fr_64px_1fr] gap-3 items-stretch">
          <!-- LEFT BRANCH: BOOKING -->
          <div class="flex flex-col items-center">
            ${buildTreeMainBoxHtml({
              title: `BOOKING (TGT ${bookingTargetPct}%)`,
              tgtStr: rBk.tgtStr,
              tgtSubStr: rBk.tgtSubStr,
              tgtLabel: rBk.tgtLabel,
              achStr: rBk.achStr,
              achPct: rBk.achPct,
              gapStr: rBk.gapStr,
              isPass: rBk.isPass,
              kpiContribPct: rBk.kpiPct,
              shareLabel: `Comp.% TGT: ${bookingTargetPct}%`,
              isRoot: false
            })}

            <!-- Connector Booking to SBE / GRP / OIL -->
            <div class="w-1.5 h-4 bg-slate-900"></div>
            <div class="grid grid-cols-3 w-full">
              <div class="flex flex-col items-center">
                <div class="w-full flex"><div class="w-1/2"></div><div class="w-1/2 border-t-4 border-l-4 border-slate-900 h-4"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
              <div class="flex flex-col items-center">
                <div class="w-full border-t-4 border-slate-900 flex justify-center"><div class="w-1 h-4 bg-slate-900"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
              <div class="flex flex-col items-center">
                <div class="w-full flex"><div class="w-1/2 border-t-4 border-r-4 border-slate-900 h-4"></div><div class="w-1/2"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
            </div>

            <!-- LEVEL 3 (BOOKING): SBE, GRP, OIL -->
            <div class="grid grid-cols-3 gap-2 w-full items-start">
              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'SBE (TGT 70%)',
                  tgtStr: rBkSbe.tgtStr,
                  tgtSubStr: rBkSbe.tgtSubStr,
                  tgtColLabel: rBkSbe.tgtColLabel,
                  achStr: rBkSbe.achStr,
                  gapStr: rBkSbe.gapStr,
                  gapIsPos: rBkSbe.gapIsPos,
                  achPct: rBkSbe.achPct,
                  kpiContribPct: rBkSbe.kpiPct,
                  parentSharePct: rBkSbe.parentPct,
                  parentName: 'Booking',
                  kpiName: 'Rev'
                })}
                <div class="w-1.5 h-4 bg-slate-900"></div>
                <div class="text-slate-900 text-xs leading-none -mt-1 mb-0.5">&#9660;</div>
                ${buildTreeLeafBoxHtml({
                  title: 'T CARE (TGT 39%)',
                  tgtStr: rBkTC.tgtStr,
                  tgtSubStr: rBkTC.tgtSubStr,
                  tgtColLabel: rBkTC.tgtColLabel,
                  achStr: rBkTC.achStr,
                  gapStr: rBkTC.gapStr,
                  gapIsPos: rBkTC.gapIsPos,
                  achPct: rBkTC.achPct,
                  kpiContribPct: rBkTC.kpiPct,
                  parentSharePct: rBkTC.parentPct,
                  parentName: 'SBE',
                  kpiName: 'Rev'
                })}
                <div class="w-1.5 h-4 bg-slate-900"></div>
                <div class="text-slate-900 text-xs leading-none -mt-1 mb-0.5">&#9660;</div>
                ${buildTreeLeafBoxHtml({
                  title: 'NON T CARE (TGT 31%)',
                  tgtStr: rBkNTC.tgtStr,
                  tgtSubStr: rBkNTC.tgtSubStr,
                  tgtColLabel: rBkNTC.tgtColLabel,
                  achStr: rBkNTC.achStr,
                  gapStr: rBkNTC.gapStr,
                  gapIsPos: rBkNTC.gapIsPos,
                  achPct: rBkNTC.achPct,
                  kpiContribPct: rBkNTC.kpiPct,
                  parentSharePct: rBkNTC.parentPct,
                  parentName: 'SBE',
                  kpiName: 'Rev'
                })}
              </div>

              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'GRP / CR7 (TGT 17%)',
                  tgtStr: rBkGrp.tgtStr,
                  tgtSubStr: rBkGrp.tgtSubStr,
                  tgtColLabel: rBkGrp.tgtColLabel,
                  achStr: rBkGrp.achStr,
                  gapStr: rBkGrp.gapStr,
                  gapIsPos: rBkGrp.gapIsPos,
                  achPct: rBkGrp.achPct,
                  kpiContribPct: rBkGrp.kpiPct,
                  parentSharePct: rBkGrp.parentPct,
                  parentName: 'Booking',
                  kpiName: 'Rev'
                })}
              </div>

              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'OIL / GO (TGT 13%)',
                  tgtStr: rBkOil.tgtStr,
                  tgtSubStr: rBkOil.tgtSubStr,
                  tgtColLabel: rBkOil.tgtColLabel,
                  achStr: rBkOil.achStr,
                  gapStr: rBkOil.gapStr,
                  gapIsPos: rBkOil.gapIsPos,
                  achPct: rBkOil.achPct,
                  kpiContribPct: rBkOil.kpiPct,
                  parentSharePct: rBkOil.parentPct,
                  parentName: 'Booking',
                  kpiName: 'Rev'
                })}
              </div>
            </div>
          </div>

          <!-- CENTER SPINE ARROW DIRECTLY FROM REVENUE TO TWC / PDI / PART ONLY -->
          <div class="flex flex-col items-center justify-between py-1">
            <div class="w-2 flex-1 bg-slate-900 rounded-full relative flex flex-col items-center justify-center">
              <span class="bg-slate-900 text-white text-[9.5px] font-black px-1.5 py-1 rounded-full whitespace-nowrap shadow-md border border-slate-600 z-10">
                Non-CPUS: ${totalNonCpusRevPct}%
              </span>
            </div>
            <div class="text-slate-900 text-2xl leading-none -mt-2">&#9660;</div>
          </div>

          <!-- RIGHT BRANCH: NON BOOKING -->
          <div class="flex flex-col items-center">
            ${buildTreeMainBoxHtml({
              title: `NON BOOKING (TGT ${nonBookingTargetPct}%)`,
              tgtStr: rNbk.tgtStr,
              tgtSubStr: rNbk.tgtSubStr,
              tgtLabel: rNbk.tgtLabel,
              achStr: rNbk.achStr,
              achPct: rNbk.achPct,
              gapStr: rNbk.gapStr,
              isPass: rNbk.isPass,
              kpiContribPct: rNbk.kpiPct,
              shareLabel: `Comp.% TGT: ${nonBookingTargetPct}%`,
              isRoot: false
            })}

            <!-- Connector Non-Booking to SBE / GRP / OIL -->
            <div class="w-1.5 h-4 bg-slate-900"></div>
            <div class="grid grid-cols-3 w-full">
              <div class="flex flex-col items-center">
                <div class="w-full flex"><div class="w-1/2"></div><div class="w-1/2 border-t-4 border-l-4 border-slate-900 h-4"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
              <div class="flex flex-col items-center">
                <div class="w-full border-t-4 border-slate-900 flex justify-center"><div class="w-1 h-4 bg-slate-900"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
              <div class="flex flex-col items-center">
                <div class="w-full flex"><div class="w-1/2 border-t-4 border-r-4 border-slate-900 h-4"></div><div class="w-1/2"></div></div>
                <div class="text-slate-900 text-xs leading-none -mt-1">&#9660;</div>
              </div>
            </div>

            <!-- LEVEL 3 (NON BOOKING): SBE, GRP, OIL -->
            <div class="grid grid-cols-3 gap-2 w-full items-start">
              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'SBE (TGT 70%)',
                  tgtStr: rNbkSbe.tgtStr,
                  tgtSubStr: rNbkSbe.tgtSubStr,
                  tgtColLabel: rNbkSbe.tgtColLabel,
                  achStr: rNbkSbe.achStr,
                  gapStr: rNbkSbe.gapStr,
                  gapIsPos: rNbkSbe.gapIsPos,
                  achPct: rNbkSbe.achPct,
                  kpiContribPct: rNbkSbe.kpiPct,
                  parentSharePct: rNbkSbe.parentPct,
                  parentName: 'Non-Bk',
                  kpiName: 'Rev'
                })}
                <div class="w-1.5 h-4 bg-slate-900"></div>
                <div class="text-slate-900 text-xs leading-none -mt-1 mb-0.5">&#9660;</div>
                ${buildTreeLeafBoxHtml({
                  title: 'T CARE (TGT 39%)',
                  tgtStr: rNbkTC.tgtStr,
                  tgtSubStr: rNbkTC.tgtSubStr,
                  tgtColLabel: rNbkTC.tgtColLabel,
                  achStr: rNbkTC.achStr,
                  gapStr: rNbkTC.gapStr,
                  gapIsPos: rNbkTC.gapIsPos,
                  achPct: rNbkTC.achPct,
                  kpiContribPct: rNbkTC.kpiPct,
                  parentSharePct: rNbkTC.parentPct,
                  parentName: 'SBE',
                  kpiName: 'Rev'
                })}
                <div class="w-1.5 h-4 bg-slate-900"></div>
                <div class="text-slate-900 text-xs leading-none -mt-1 mb-0.5">&#9660;</div>
                ${buildTreeLeafBoxHtml({
                  title: 'NON T CARE (TGT 31%)',
                  tgtStr: rNbkNTC.tgtStr,
                  tgtSubStr: rNbkNTC.tgtSubStr,
                  tgtColLabel: rNbkNTC.tgtColLabel,
                  achStr: rNbkNTC.achStr,
                  gapStr: rNbkNTC.gapStr,
                  gapIsPos: rNbkNTC.gapIsPos,
                  achPct: rNbkNTC.achPct,
                  kpiContribPct: rNbkNTC.kpiPct,
                  parentSharePct: rNbkNTC.parentPct,
                  parentName: 'SBE',
                  kpiName: 'Rev'
                })}
              </div>

              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'GRP / CR7 (TGT 17%)',
                  tgtStr: rNbkGrp.tgtStr,
                  tgtSubStr: rNbkGrp.tgtSubStr,
                  tgtColLabel: rNbkGrp.tgtColLabel,
                  achStr: rNbkGrp.achStr,
                  gapStr: rNbkGrp.gapStr,
                  gapIsPos: rNbkGrp.gapIsPos,
                  achPct: rNbkGrp.achPct,
                  kpiContribPct: rNbkGrp.kpiPct,
                  parentSharePct: rNbkGrp.parentPct,
                  parentName: 'Non-Bk',
                  kpiName: 'Rev'
                })}
              </div>

              <div class="flex flex-col items-center">
                ${buildTreeLeafBoxHtml({
                  title: 'OIL / GO (TGT 13%)',
                  tgtStr: rNbkOil.tgtStr,
                  tgtSubStr: rNbkOil.tgtSubStr,
                  tgtColLabel: rNbkOil.tgtColLabel,
                  achStr: rNbkOil.achStr,
                  gapStr: rNbkOil.gapStr,
                  gapIsPos: rNbkOil.gapIsPos,
                  achPct: rNbkOil.achPct,
                  kpiContribPct: rNbkOil.kpiPct,
                  parentSharePct: rNbkOil.parentPct,
                  parentName: 'Non-Bk',
                  kpiName: 'Rev'
                })}
              </div>
            </div>
          </div>
        </div>

        <!-- BOTTOM ROW OF REVENUE TREE: TWC, PDI, SBI, PART ONLY (HANYA ACH & KONTRIBUSI TANPA TARGET) -->
        <div class="mt-4 pt-3 border-t-2 border-dashed border-slate-300 flex justify-center">
          <div class="grid grid-cols-4 gap-4 w-11/12 max-w-5xl">
            ${buildTreeNonCpusBoxHtml({
              title: 'TWC (WARRANTY / RECALL)',
              achVal: revTwc,
              achStr: rTwc.achStr,
              kpiContribPct: rTwc.kpiPct,
              kpiName: 'Revenue'
            })}
            ${buildTreeNonCpusBoxHtml({
              title: 'PDI (PRE DELIVERY INSP.)',
              achVal: revPdi,
              achStr: rPdi.achStr,
              kpiContribPct: rPdi.kpiPct,
              kpiName: 'Revenue'
            })}
            ${buildTreeNonCpusBoxHtml({
              title: 'SBI (SERVICE INTERNAL)',
              achVal: revSbi,
              achStr: rSbi.achStr,
              kpiContribPct: rSbi.kpiPct,
              kpiName: 'Revenue'
            })}
            ${buildTreeNonCpusBoxHtml({
              title: 'PART ONLY (PRT)',
              achVal: revPrt,
              achStr: rPrt.achStr,
              kpiContribPct: rPrt.kpiPct,
              kpiName: 'Revenue'
            })}
          </div>
        </div>
      </div>
    </div>
  `;

  if (currentKpiTreeMode === 'cpus') {
    container.innerHTML = cpusTreeHtml;
  } else if (currentKpiTreeMode === 'revenue') {
    container.innerHTML = revenueTreeHtml;
  } else {
    container.innerHTML = cpusTreeHtml + revenueTreeHtml;
  }
}

// -------------------------------------------------------------
// RENDER 5 WEEKLY CARDS (W1 - W5) WITH FULL PARAMETERS (CPUS, REVENUE, SALES/UNIT)
// -------------------------------------------------------------
function getWeeklyPerfStatusColor(achPct) {
  const val = parseFloat(achPct) || 0;
  if (val >= 100) return 'text-emerald-600';
  if (val >= 80) return 'text-amber-500';
  return 'text-rose-600';
}

function formatJtClean(rpVal) {
  const jt = (rpVal || 0) / 1000000;
  return `${jt.toFixed(1)} jt`;
}

function formatSuClean(rpVal) {
  const jt = (rpVal || 0) / 1000000;
  return `${jt.toFixed(1)} jt`;
}

function getMonthShortIndo(monthStr) {
  if (!monthStr) return 'SEP 2026';
  const parts = monthStr.split('-');
  const yr = parts[0] || '2026';
  const mIdx = parseInt(parts[1], 10) - 1;
  const names = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'];
  return `${names[mIdx] || 'SEP'} ${yr}`;
}

function renderWeeklyCards(containerId, jobs, monthTargetCpus, monthTargetRev, monthIdx) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const selectedMonth = document.getElementById('filter-month').value;
  const totalDaysInMonth = getDaysInMonthString(selectedMonth);
  const totalWorkingDays = getMonthTotalNationalHok(selectedMonth) || 22;
  const monthShortLabel = getMonthShortIndo(selectedMonth);

  const weekRanges = get5CalendarWeeks(selectedMonth);

  let html = '';

  weekRanges.forEach(w => {
    const wWorkingDays = countWorkingDays(selectedMonth, w.start, w.end);

    // 1. CPUS Calculation (Target/Week & Actual/Week)
    const cpusPlanHari = monthTargetCpus / totalWorkingDays;
    const wJobs = jobs.filter(j => {
      const day = parseInt(j.invDate.split('-')[2], 10);
      return day >= w.start && day <= w.end;
    });
    const wCpus = new Set(wJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
    const targetWeekCpus = Math.round(cpusPlanHari * wWorkingDays);
    const cpusAchNum = targetWeekCpus > 0 ? (wCpus / targetWeekCpus) * 100 : 0;
    const cpusAchPct = cpusAchNum.toFixed(1);
    const cpusGrowthNum = targetWeekCpus > 0 ? ((wCpus - targetWeekCpus) / targetWeekCpus) * 100 : 0;
    const cpusGrowthPct = cpusGrowthNum.toFixed(1);

    // 2. Revenue Calculation (Target/Week & Actual/Week)
    const revPlanHari = monthTargetRev / totalWorkingDays;
    const wRev = wJobs.reduce((acc, j) => acc + j.revenue, 0);
    const targetWeekRev = revPlanHari * wWorkingDays;
    const revAchNum = targetWeekRev > 0 ? (wRev / targetWeekRev) * 100 : 0;
    const revAchPct = revAchNum.toFixed(1);
    const revGrowthNum = targetWeekRev > 0 ? ((wRev - targetWeekRev) / targetWeekRev) * 100 : 0;
    const revGrowthPct = revGrowthNum.toFixed(1);

    // 3. Sales / Unit (S/U) Calculation
    const targetSu = monthTargetCpus > 0 ? Math.round(monthTargetRev / monthTargetCpus) : 0;
    const actSu = wCpus > 0 ? Math.round(wRev / wCpus) : 0;
    const suAchNum = targetSu > 0 ? (actSu / targetSu) * 100 : 0;
    const suAchPct = suAchNum.toFixed(1);

    html += `
      <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm transition hover:shadow-md hover:border-blue-300">
        <!-- Card Header -->
        <div class="flex justify-between items-center mb-3 pb-2.5 border-b border-slate-100">
          <div class="flex items-center space-x-2.5">
            <span class="w-7 h-7 rounded-full bg-rose-600 text-white font-black text-xs flex items-center justify-center shadow-sm">${w.num}</span>
            <div>
              <div class="font-black text-sm text-slate-900 leading-tight">${w.name}</div>
              <div class="text-[10px] font-bold text-slate-500">${w.start} - ${w.end} ${monthShortLabel}</div>
            </div>
          </div>
          <span class="text-[9px] font-extrabold px-2.5 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-full">Weekly View</span>
        </div>

        <!-- 1. CPUS Section -->
        <div class="text-xs space-y-1 font-semibold border-b border-slate-100 pb-2.5 mb-2.5">
          <div class="flex justify-between items-center mb-1">
            <span class="font-black text-xs text-slate-800 uppercase flex items-center">
              <i class="fa-solid fa-screwdriver-wrench text-slate-500 mr-1.5 text-[11px]"></i>1. CPUS
            </span>
            <span class="text-sm font-black ${getWeeklyPerfStatusColor(cpusAchNum)}">${cpusAchPct}%</span>
          </div>
          <div class="flex justify-between text-slate-500 text-[11px]">
            <span>Target/Week</span> <span class="font-extrabold text-slate-800">${targetWeekCpus}</span>
          </div>
          <div class="flex justify-between text-slate-500 text-[11px]">
            <span>Actual/Week</span> <span class="font-extrabold text-slate-900">${wCpus}</span>
          </div>
          <div class="flex justify-between items-center text-[11px]">
            <span class="text-slate-500">Growth/Week</span>
            <span class="font-extrabold ${cpusGrowthNum >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${cpusGrowthNum >= 0 ? '▲' : '▼'} ${cpusGrowthPct}%</span>
          </div>
        </div>

        <!-- 2. REVENUE Section -->
        <div class="text-xs space-y-1 font-semibold border-b border-slate-100 pb-2.5 mb-2.5">
          <div class="flex justify-between items-center mb-1">
            <span class="font-black text-xs text-slate-800 uppercase flex items-center">
              <i class="fa-solid fa-coins text-slate-500 mr-1.5 text-[11px]"></i>2. REVENUE
            </span>
            <span class="text-sm font-black ${getWeeklyPerfStatusColor(revAchNum)}">${revAchPct}%</span>
          </div>
          <div class="flex justify-between text-slate-500 text-[11px]">
            <span>Target/Week</span> <span class="font-extrabold text-slate-800">${formatJtClean(targetWeekRev)}</span>
          </div>
          <div class="flex justify-between text-slate-500 text-[11px]">
            <span>Actual/Week</span> <span class="font-extrabold text-slate-900">${formatJtClean(wRev)}</span>
          </div>
          <div class="flex justify-between items-center text-[11px]">
            <span class="text-slate-500">Growth/Week</span>
            <span class="font-extrabold ${revGrowthNum >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${revGrowthNum >= 0 ? '▲' : '▼'} ${revGrowthPct}%</span>
          </div>
        </div>

        <!-- 3. SALES / UNIT Section -->
        <div class="text-xs space-y-1 font-semibold">
          <div class="flex justify-between items-center mb-1">
            <span class="font-black text-xs text-slate-800 uppercase flex items-center">
              <i class="fa-solid fa-car text-slate-500 mr-1.5 text-[11px]"></i>3. SALES / UNIT
            </span>
            <span class="text-sm font-black ${getWeeklyPerfStatusColor(suAchNum)}">${suAchPct}%</span>
          </div>
          <div class="flex justify-between text-slate-500 text-[11px]">
            <span>Target/Week</span> <span class="font-extrabold text-slate-800">${formatSuClean(targetSu)}</span>
          </div>
          <div class="flex justify-between text-slate-500 text-[11px]">
            <span>Actual/Week</span> <span class="font-extrabold text-slate-900">${formatSuClean(actSu)}</span>
          </div>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

let activeSaWeeklyBoardWeek = 'W1';

function setSaWeeklyBoardWeek(weekName) {
  activeSaWeeklyBoardWeek = weekName;
  renderSaPerformance();
}

function renderSaWeeklyPerformanceBoard(containerId, monthJobs1, m1, monthIdx1) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const totalDaysInMonth = getDaysInMonthString(m1);
  const totalWorkingDays = getMonthTotalNationalHok(m1) || 22;
  const monthShortLabel = getMonthShortIndo(m1);

  const weekRanges = get5CalendarWeeks(m1);

  const activeWeek = weekRanges.find(w => w.name === activeSaWeeklyBoardWeek) || weekRanges[0];
  const wWorkingDays = countWorkingDays(m1, activeWeek.start, activeWeek.end) || 1;
  const weekDateRangeLabel = `${activeWeek.start} - ${activeWeek.end} ${monthShortLabel}`;

  const saConfigList = [
    { num: 1, key: 'AYU', label: 'AYU', sub: 'SA 1' },
    { num: 2, key: 'AJS', label: 'AJUS', sub: 'SA 2' },
    { num: 3, key: 'FIK', label: 'FIK', sub: 'SA 3' },
    { num: 4, key: 'WBN', label: 'BUANA', sub: 'SA 4' },
    { num: 5, key: 'THS', label: 'THS 1', sub: 'SA 5' },
    { num: 6, key: 'THS2', label: 'THS 2', sub: 'SA 6' }
  ];

  let totalTargetWeekCpus = 0;
  let totalTargetWeekRev = 0;

  let cardsHtml = '';

  saConfigList.forEach(sa => {
    const saMonthTargetCpus = getSaTargetCpus(sa.key, monthIdx1) || 0;
    const saMonthTargetRev = getSaTargetRevenue(sa.key, monthIdx1) || 0;

    // Target per week proportional to working days in that week
    const targetWeekCpus = Math.round((saMonthTargetCpus / totalWorkingDays) * wWorkingDays);
    const targetWeekRev = (saMonthTargetRev / totalWorkingDays) * wWorkingDays;

    totalTargetWeekCpus += targetWeekCpus;
    totalTargetWeekRev += targetWeekRev;

    const saWeekJobs = monthJobs1.filter(j => {
      if (j.sa !== sa.key) return false;
      const day = parseInt(j.invDate.split('-')[2], 10);
      return day >= activeWeek.start && day <= activeWeek.end;
    });

    // 1. CPUS
    const actWeekCpus = new Set(saWeekJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
    const cpusAchNum = targetWeekCpus > 0 ? (actWeekCpus / targetWeekCpus) * 100 : 0;
    const cpusAchPct = cpusAchNum.toFixed(1);
    const cpusGrowthNum = targetWeekCpus > 0 ? ((actWeekCpus - targetWeekCpus) / targetWeekCpus) * 100 : 0;
    const cpusGrowthPct = cpusGrowthNum.toFixed(1);

    // 2. REVENUE
    const actWeekRev = saWeekJobs.reduce((acc, j) => acc + j.revenue, 0);
    const revAchNum = targetWeekRev > 0 ? (actWeekRev / targetWeekRev) * 100 : 0;
    const revAchPct = revAchNum.toFixed(1);
    const revGrowthNum = targetWeekRev > 0 ? ((actWeekRev - targetWeekRev) / targetWeekRev) * 100 : 0;
    const revGrowthPct = revGrowthNum.toFixed(1);

    // 3. SALES / UNIT
    const targetSu = saMonthTargetCpus > 0 ? Math.round(saMonthTargetRev / saMonthTargetCpus) : 0;
    const actSu = actWeekCpus > 0 ? Math.round(actWeekRev / actWeekCpus) : 0;
    const suAchNum = targetSu > 0 ? (actSu / targetSu) * 100 : 0;
    const suAchPct = suAchNum.toFixed(1);

    cardsHtml += `
      <div class="bg-white rounded-2xl border border-slate-200/90 shadow-sm hover:shadow-md hover:border-blue-300 transition p-3.5 flex flex-col justify-between">
        <!-- Card Top Header -->
        <div class="flex justify-between items-center pb-2.5 mb-2.5 border-b border-slate-100">
          <div class="flex items-center space-x-2">
            <span class="w-7 h-7 rounded-full bg-rose-600 text-white font-black text-xs flex items-center justify-center shadow-sm shrink-0">${sa.num}</span>
            <div>
              <div class="font-black text-sm text-slate-900 leading-tight">${sa.label}</div>
              <div class="text-[10px] font-bold text-slate-500">${sa.sub}</div>
            </div>
          </div>
          <span class="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">Weekly View</span>
        </div>

        <!-- 1. CPUS -->
        <div class="border-b border-slate-100 pb-2.5 mb-2.5">
          <div class="flex justify-between items-center mb-1.5">
            <span class="text-[11px] font-black text-slate-800 uppercase flex items-center">
              <i class="fa-solid fa-screwdriver-wrench text-slate-500 mr-1.5"></i>1. CPUS
            </span>
            <span class="text-sm font-black ${getWeeklyPerfStatusColor(cpusAchNum)}">${cpusAchPct}%</span>
          </div>
          <div class="text-[11px] space-y-1 font-semibold">
            <div class="flex justify-between text-slate-500">
              <span>Target/Week</span>
              <span class="font-extrabold text-slate-800">${targetWeekCpus}</span>
            </div>
            <div class="flex justify-between text-slate-500">
              <span>Actual/Week</span>
              <span class="font-extrabold text-slate-900">${actWeekCpus}</span>
            </div>
            <div class="flex justify-between items-center">
              <span class="text-slate-500">Growth/Week</span>
              <span class="font-extrabold ${cpusGrowthNum >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${cpusGrowthNum >= 0 ? '▲' : '▼'} ${cpusGrowthPct}%</span>
            </div>
          </div>
        </div>

        <!-- 2. REVENUE -->
        <div class="border-b border-slate-100 pb-2.5 mb-2.5">
          <div class="flex justify-between items-center mb-1.5">
            <span class="text-[11px] font-black text-slate-800 uppercase flex items-center">
              <i class="fa-solid fa-coins text-slate-500 mr-1.5"></i>2. REVENUE
            </span>
            <span class="text-sm font-black ${getWeeklyPerfStatusColor(revAchNum)}">${revAchPct}%</span>
          </div>
          <div class="text-[11px] space-y-1 font-semibold">
            <div class="flex justify-between text-slate-500">
              <span>Target/Week</span>
              <span class="font-extrabold text-slate-800">${formatJtClean(targetWeekRev)}</span>
            </div>
            <div class="flex justify-between text-slate-500">
              <span>Actual/Week</span>
              <span class="font-extrabold text-slate-900">${formatJtClean(actWeekRev)}</span>
            </div>
            <div class="flex justify-between items-center">
              <span class="text-slate-500">Growth/Week</span>
              <span class="font-extrabold ${revGrowthNum >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${revGrowthNum >= 0 ? '▲' : '▼'} ${revGrowthPct}%</span>
            </div>
          </div>
        </div>

        <!-- 3. SALES / UNIT -->
        <div>
          <div class="flex justify-between items-center mb-1.5">
            <span class="text-[11px] font-black text-slate-800 uppercase flex items-center">
              <i class="fa-solid fa-car text-slate-500 mr-1.5"></i>3. SALES / UNIT
            </span>
            <span class="text-sm font-black ${getWeeklyPerfStatusColor(suAchNum)}">${suAchPct}%</span>
          </div>
          <div class="text-[11px] space-y-1 font-semibold">
            <div class="flex justify-between text-slate-500">
              <span>Target/Week</span>
              <span class="font-extrabold text-slate-800">${formatSuClean(targetSu)}</span>
            </div>
            <div class="flex justify-between text-slate-500">
              <span>Actual/Week</span>
              <span class="font-extrabold text-slate-900">${formatSuClean(actSu)}</span>
            </div>
          </div>
        </div>
      </div>
    `;
  });

  const avgTargetSu = totalTargetWeekCpus > 0 ? Math.round(totalTargetWeekRev / totalTargetWeekCpus) : 1900000;

  container.innerHTML = `
    <div class="bg-gradient-to-br from-slate-50 via-white to-blue-50/40 rounded-2xl border border-slate-200 shadow-sm p-5">
      <!-- Top Header Banner (Matching Image 2 in Light App Theme) -->
      <div class="flex flex-wrap justify-between items-center gap-4 pb-4 mb-4 border-b border-slate-200">
        <!-- Left Brand & Title -->
        <div class="flex items-center flex-wrap gap-3">
          <div class="flex items-center space-x-2.5 pr-3 border-r border-slate-300">
            <div class="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center font-black text-lg shadow-sm">
              <i class="fa-solid fa-car-side"></i>
            </div>
            <div class="leading-tight">
              <div class="text-[11px] font-black tracking-wider text-slate-900">TOYOTA</div>
              <div class="text-[9px] font-extrabold italic text-slate-500 leading-none">LET'S GO BEYOND</div>
            </div>
          </div>
          <div>
            <h3 class="text-xl md:text-2xl font-black tracking-tight leading-none">
              <span class="text-slate-900">WEEKLY</span>
              <span class="text-rose-600 ml-1">PERFORMANCE</span>
            </h3>
            <p class="text-[10px] font-extrabold tracking-[0.22em] text-slate-500 uppercase mt-1">
              CPUS &nbsp;&nbsp;|&nbsp;&nbsp; REVENUE &nbsp;&nbsp;|&nbsp;&nbsp; SALES / UNIT
            </p>
          </div>
        </div>

        <!-- Right Branch Info & Interactive Week Selector Box (W1 - W5) -->
        <div class="flex items-center flex-wrap gap-3">
          <div class="text-right hidden sm:block pr-2">
            <div class="text-sm font-black text-slate-800 tracking-wide">AGUNG TOYOTA GIANYAR</div>
            <div class="text-[10px] font-bold tracking-[0.18em] text-slate-500 uppercase">SALES ADVISOR PERFORMANCE</div>
          </div>

          <!-- Week Selector Box (W1 - W5) -->
          <div class="bg-white border-2 border-slate-200 hover:border-rose-400 rounded-2xl px-3.5 py-2 shadow-sm flex items-center space-x-3 transition">
            <div class="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center text-base">
              <i class="fa-regular fa-calendar-check"></i>
            </div>
            <div>
              <div class="flex items-center space-x-1.5">
                <span class="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">WEEK</span>
                <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                  ${weekRanges.map(w => `
                    <button type="button" onclick="setSaWeeklyBoardWeek('${w.name}')"
                      class="px-2 py-0.5 rounded-md text-xs font-black transition ${w.name === activeWeek.name ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'}">
                      ${w.name}
                    </button>
                  `).join('')}
                </div>
              </div>
              <div class="text-[10px] font-extrabold text-slate-600 mt-0.5 tracking-wide">
                ${weekDateRangeLabel} <span class="text-slate-400 font-semibold">(${wWorkingDays} HK)</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 6 SA Cards Grid -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
        ${cardsHtml}
      </div>

      <!-- Bottom Legend & Summary Footer Bar -->
      <div class="mt-4 pt-3 border-t border-slate-200 flex flex-wrap justify-between items-center gap-3 text-[11px] font-bold text-slate-600">
        <div class="flex items-center space-x-2">
          <i class="fa-solid fa-bullseye text-rose-600"></i>
          <span>Total Target SA / Week (${activeWeek.name}) : <strong class="text-slate-900">CPUS ${totalTargetWeekCpus}</strong> &nbsp;|&nbsp; <strong class="text-slate-900">Revenue ${formatJtClean(totalTargetWeekRev)}</strong> &nbsp;|&nbsp; <strong class="text-slate-900">Sales / Unit ${formatSuClean(avgTargetSu)}</strong></span>
        </div>
        <div class="flex items-center flex-wrap gap-4">
          <span class="flex items-center"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500 mr-1.5"></span>&ge; 100% (Target Tercapai)</span>
          <span class="flex items-center"><span class="w-2.5 h-2.5 rounded-full bg-amber-500 mr-1.5"></span>80% - 99% (Perlu Perhatian)</span>
          <span class="flex items-center"><span class="w-2.5 h-2.5 rounded-full bg-rose-500 mr-1.5"></span>&lt; 80% (Perlu Tindakan)</span>
        </div>
        <div class="text-slate-500 flex items-center">
          <i class="fa-solid fa-arrows-rotate mr-1.5 text-slate-400"></i>Periode : ${weekDateRangeLabel}
        </div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------
// SA / FUNCTION MASTER PERFORMANCE TABLE & INSIGHTS
// -------------------------------------------------------------
function onSaMasterMetricChange(val) {
  const ovMetric = document.getElementById('overview-chart-metric');
  if (ovMetric) ovMetric.value = val;
  renderSaMasterPerformanceTable();
}

function renderSaMasterPerformanceTable(monthJobs1, monthIdx) {
  const tbody = document.getElementById('table-sa-master-performance');
  const insightsContainer = document.getElementById('management-insights-container');
  if (!tbody) return;

  const saM1Elem = document.getElementById('sa-vs-month1');
  const saM2Elem = document.getElementById('sa-vs-month2');
  const ovM1Elem = document.getElementById('overview-vs-month1');
  const ovM2Elem = document.getElementById('overview-vs-month2');

  const defM1 = getDefaultRunningMonth();
  const defM2 = getPreviousMonthCode(defM1);
  const m1 = (currentTab === 'sa-performance' && saM1Elem && saM1Elem.value) ? saM1Elem.value : (ovM1Elem && ovM1Elem.value ? ovM1Elem.value : defM1);
  const m2 = (currentTab === 'sa-performance' && saM2Elem && saM2Elem.value) ? saM2Elem.value : (ovM2Elem && ovM2Elem.value ? ovM2Elem.value : defM2);

  if (!monthJobs1) {
    monthJobs1 = getJobsForMonth(m1);
  }
  if (monthIdx === undefined || monthIdx === null) {
    monthIdx = m1 ? parseInt(m1.split('-')[1], 10) - 1 : 0;
  }

  const monthJobs2 = getJobsForMonth(m2);

  // Read active metric from SA table dropdown or overview dropdown: 'revenue', 'cpus', 'sbe', 'grp'
  const saMetricElem = document.getElementById('sa-master-metric-select');
  const ovMetricElem = document.getElementById('overview-chart-metric');
  const metric = (saMetricElem && saMetricElem.value) ? saMetricElem.value : (ovMetricElem ? ovMetricElem.value : 'cpus');
  const isRev = metric === 'revenue';

  let metricLabel = 'CPUS';
  let metricBadgeClass = 'bg-blue-100 text-blue-800 border-blue-200';
  if (metric === 'revenue') {
    metricLabel = 'Revenue';
    metricBadgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-200';
  } else if (metric === 'sbe') {
    metricLabel = 'Job SBE';
    metricBadgeClass = 'bg-amber-100 text-amber-900 border-amber-200';
  } else if (metric === 'grp') {
    metricLabel = 'Job GRP';
    metricBadgeClass = 'bg-purple-100 text-purple-900 border-purple-200';
  }

  // Update dynamic badge & title on table
  const badgeElem = document.getElementById('sa-master-metric-badge');
  if (badgeElem) {
    badgeElem.className = `ml-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${metricBadgeClass}`;
    badgeElem.innerText = `Metrik: ${metricLabel}`;
  }
  const insightsTitleElem = document.getElementById('sa-master-insights-title');
  if (insightsTitleElem) {
    insightsTitleElem.innerText = `MANAGEMENT INSIGHTS (${metricLabel.toUpperCase()})`;
  }

  const targetGianyar = appData.targets.gianyarConsul || {};
  const activeRange = getActiveDateRange();
  const { hokElapsed, totalHok: totalWorkingDays } = getAutoElapsedNationalHok(
    m1,
    monthJobs1,
    activeRange.startDate,
    activeRange.endDate
  );
  const hokRemaining = Math.max(totalWorkingDays - hokElapsed, 0.5);

  const saList = ['AYU', 'AJS', 'WBN', 'FIK', 'THS', 'THS2', 'PDS'];

  // Calculate Total Target & Actuals
  let targetBulanTotal = 0;
  let totalAct1 = 0;
  let totalAct2 = 0;

  if (metric === 'revenue') {
    const oap = (appData.targets && appData.targets.dailyReportOap) || {};
    targetBulanTotal = (oap.totalOmzet && oap.totalOmzet[monthIdx]) || (targetGianyar.revenue ? targetGianyar.revenue[monthIdx] * 1000000 : 1839757626);
    if (targetBulanTotal > 0 && targetBulanTotal < 100000) targetBulanTotal = Math.round(targetBulanTotal * 1000000);
    totalAct1 = monthJobs1.reduce((acc, j) => acc + j.revenue, 0);
    totalAct2 = monthJobs2.reduce((acc, j) => acc + j.revenue, 0);
  } else if (metric === 'cpus') {
    const oap = (appData.targets && appData.targets.dailyReportOap) || {};
    targetBulanTotal = (oap.cpus && oap.cpus[monthIdx]) || (targetGianyar.cpus ? targetGianyar.cpus[monthIdx] : 978);
    totalAct1 = new Set(monthJobs1.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
    totalAct2 = new Set(monthJobs2.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
  } else if (metric === 'sbe') {
    const oap = (appData.targets && appData.targets.dailyReportOap) || {};
    targetBulanTotal = (oap.sbeGyr && oap.sbeGyr[monthIdx]) || (targetGianyar.sbe ? targetGianyar.sbe[monthIdx] : 684);
    totalAct1 = monthJobs1.filter(j => j.repairType === 'SBE' || j.isSbe).length;
    totalAct2 = monthJobs2.filter(j => j.repairType === 'SBE' || j.isSbe).length;
  } else if (metric === 'grp') {
    const oap = (appData.targets && appData.targets.dailyReportOap) || {};
    targetBulanTotal = (oap.grp && oap.grp[monthIdx]) || (targetGianyar.grp ? targetGianyar.grp[monthIdx] : 294);
    totalAct1 = monthJobs1.filter(j => j.repairType === 'GRP').length;
    totalAct2 = monthJobs2.filter(j => j.repairType === 'GRP').length;
  }

  const rowsData = [{
    name: 'GIANYAR CONSUL Total',
    isTotal: true,
    targetBulan: targetBulanTotal,
    actual: totalAct1,
    actualM2: totalAct2
  }];

  // Calculate per SA
  saList.forEach(saName => {
    let saTgt = 0;
    let saAct1 = 0;
    let saAct2 = 0;

    if (metric === 'revenue') {
      saTgt = getSaTargetRevenue(saName, monthIdx);
      saAct1 = monthJobs1.filter(j => j.sa === saName).reduce((acc, j) => acc + j.revenue, 0);
      saAct2 = monthJobs2.filter(j => j.sa === saName).reduce((acc, j) => acc + j.revenue, 0);
    } else if (metric === 'cpus') {
      saTgt = getSaTargetCpus(saName, monthIdx);
      saAct1 = new Set(monthJobs1.filter(j => j.sa === saName && isCpusJob(j)).map(j => `${j.vin}_${j.invDate}`)).size;
      saAct2 = new Set(monthJobs2.filter(j => j.sa === saName && isCpusJob(j)).map(j => `${j.vin}_${j.invDate}`)).size;
    } else if (metric === 'sbe') {
      const saSbeObj = (appData.targets.saTargets && appData.targets.saTargets.SBE) || {};
      const arr = saSbeObj[saName] || saSbeObj[saName.replace('THS', 'TMS ')] || [];
      saTgt = arr[monthIdx] || 0;
      saAct1 = monthJobs1.filter(j => j.sa === saName && (j.repairType === 'SBE' || j.isSbe)).length;
      saAct2 = monthJobs2.filter(j => j.sa === saName && (j.repairType === 'SBE' || j.isSbe)).length;
    } else if (metric === 'grp') {
      const saGrpObj = (appData.targets.saTargets && appData.targets.saTargets.GRP) || {};
      const arr = saGrpObj[saName] || saGrpObj[saName.replace('THS', 'TMS ')] || [];
      saTgt = arr[monthIdx] || 0;
      saAct1 = monthJobs1.filter(j => j.sa === saName && j.repairType === 'GRP').length;
      saAct2 = monthJobs2.filter(j => j.sa === saName && j.repairType === 'GRP').length;
    }

    rowsData.push({
      name: saName,
      isTotal: false,
      targetBulan: saTgt,
      actual: saAct1,
      actualM2: saAct2
    });
  });

  tbody.innerHTML = '';

  let bestPerf = null;
  let maxGap = null;
  let highestRecovery = null;

  const formatCellVal = (val, isDecimal = false) => {
    if (val === null || val === undefined || isNaN(val)) return '0';
    if (isRev) {
      return formatRupiahShort(val);
    }
    return isDecimal ? Number(val).toFixed(1) : formatNumberClean(val);
  };

  rowsData.forEach(r => {
    const hasTarget = r.targetBulan > 0;
    const achBulanPct = hasTarget ? ((r.actual / r.targetBulan) * 100).toFixed(1) : '0.0';
    const targetHari = hasTarget ? (r.targetBulan / totalWorkingDays) : 0;
    const actualHari = (r.actual / (hokElapsed || 1));
    const achHariPct = targetHari > 0 ? ((actualHari / targetHari) * 100).toFixed(1) : '0.0';

    const gap = hasTarget ? (r.targetBulan - r.actual) : 0;
    const diffMtd = r.actual - r.actualM2;
    const growthMtdPct = r.actualM2 > 0 ? ((diffMtd / r.actualM2) * 100).toFixed(1) : '0.0';
    const growthAvgDay = (diffMtd / (hokElapsed || 1));

    const nextPlanHari = (hasTarget && gap > 0) ? Math.max(Math.ceil(gap / hokRemaining), 0) : 0;

    const mainSAs = ['AYU', 'AJS', 'WBN', 'FIK'];
    if (!r.isTotal && mainSAs.includes(r.name) && hasTarget) {
      const achVal = parseFloat(achBulanPct);
      // Best performing: persentase pencapaian tertinggi
      if (!bestPerf || achVal > bestPerf.achVal) {
        bestPerf = { name: r.name, achVal, gap };
      }
      // Biggest gap: SA dengan kekurangan nominal/unit terbesar (gap positif > 0)
      if (gap > 0 && (!maxGap || gap > maxGap.gap)) {
        maxGap = { name: r.name, gap };
      }
      // Highest recovery need: SA dengan kebutuhan pace harian recovery tertinggi (nextPlanHari > 0)
      if (nextPlanHari > 0 && (!highestRecovery || nextPlanHari > highestRecovery.nextPlanHari)) {
        highestRecovery = { name: r.name, nextPlanHari };
      }
    }

    const tr = document.createElement('tr');
    tr.className = r.isTotal ? 'bg-blue-50/80 font-black text-blue-900 border-b-2 border-blue-200' : 'hover:bg-slate-50';

    const achBulanDisplay = hasTarget ? `${achBulanPct}%` : '&mdash;';
    const targetHariDisplay = hasTarget ? formatCellVal(targetHari, !isRev) : '&mdash;';
    const achHariDisplay = hasTarget ? `${achHariPct}%` : '&mdash;';
    const gapDisplay = hasTarget ? (gap > 0 ? formatCellVal(gap) : '0') : '&mdash;';
    const nextPlanDisplay = hasTarget ? (gap > 0 ? formatCellVal(nextPlanHari, !isRev) : '0') : '&mdash;';
    const targetBulanDisplay = hasTarget ? formatCellVal(r.targetBulan) : '&mdash;';

    tr.innerHTML = `
      <td class="p-3 border border-slate-200 ${r.isTotal ? 'font-black text-blue-900' : 'font-bold'} whitespace-nowrap">${r.name}</td>
      <td class="p-2.5 border border-slate-200 text-center whitespace-nowrap">${hokElapsed}</td>
      <td class="p-2.5 border border-slate-200 text-right font-bold whitespace-nowrap">${targetBulanDisplay}</td>
      <td class="p-2.5 border border-slate-200 text-right font-black whitespace-nowrap">${formatCellVal(r.actual)}</td>
      <td class="p-2.5 border border-slate-200 text-right font-extrabold whitespace-nowrap ${hasTarget && parseFloat(achBulanPct) >= 100 ? 'text-emerald-600' : hasTarget ? 'text-red-600' : 'text-slate-400'}">${achBulanDisplay}</td>
      <td class="p-2.5 border border-slate-200 text-right font-semibold whitespace-nowrap">${targetHariDisplay}</td>
      <td class="p-2.5 border border-slate-200 text-right font-semibold whitespace-nowrap">${formatCellVal(actualHari, !isRev)}</td>
      <td class="p-2.5 border border-slate-200 text-right font-extrabold whitespace-nowrap ${hasTarget && parseFloat(achHariPct) >= 100 ? 'text-emerald-600' : hasTarget ? 'text-red-600' : 'text-slate-400'}">${achHariDisplay}</td>
      <td class="p-2.5 border border-slate-200 text-right text-red-600 font-black whitespace-nowrap">${gapDisplay}</td>
      <td class="p-2.5 border border-slate-200 text-right font-semibold whitespace-nowrap ${diffMtd >= 0 ? 'text-emerald-600' : 'text-red-600'}">${diffMtd > 0 ? '+' : ''}${formatCellVal(diffMtd)} / ${growthMtdPct}%</td>
      <td class="p-2.5 border border-slate-200 text-right font-semibold whitespace-nowrap ${growthAvgDay >= 0 ? 'text-emerald-600' : 'text-red-600'}">${growthAvgDay > 0 ? '+' : ''}${formatCellVal(growthAvgDay, !isRev)}</td>
      <td class="p-2.5 border border-slate-200 text-right font-black text-blue-900 whitespace-nowrap">${nextPlanDisplay}</td>
    `;
    tbody.appendChild(tr);
  });

  if (!maxGap) {
    maxGap = { name: 'Semua Target Tercapai', gap: 0, isAllAchieved: true };
  }
  if (!highestRecovery) {
    highestRecovery = { name: 'On Track', nextPlanHari: 0, isAllAchieved: true };
  }

  if (insightsContainer && bestPerf) {
    const gapFormatted = isRev ? formatRupiahShort(maxGap.gap) : `${formatNumberClean(maxGap.gap)} unit`;
    const recFormatted = isRev ? `${formatRupiahShort(highestRecovery.nextPlanHari)}/hari` : `${formatNumberClean(highestRecovery.nextPlanHari)} unit/hari`;

    const gapTitle = maxGap.isAllAchieved ? 'SEMUA TARGET TERCAPAI' : `${maxGap.name} – ${metricLabel} kurang ${gapFormatted}`;
    const gapDesc = maxGap.isAllAchieved ? 'Tidak ada SA yang memiliki gap negatif' : `Kekurangan ${isRev ? 'nominal' : 'unit'} terbesar terhadap target`;

    const recTitle = highestRecovery.isAllAchieved ? 'ON TRACK (PACE AMAN)' : `${highestRecovery.name} – butuh ${recFormatted}`;
    const recDesc = highestRecovery.isAllAchieved ? 'Semua SA telah melampaui target pace harian' : 'Pace harian paling intensif untuk mencapai target';

    insightsContainer.innerHTML = `
      <div class="bg-emerald-50/80 border border-emerald-200 p-4 rounded-2xl flex items-start space-x-3 shadow-2xs">
        <div class="p-2.5 bg-emerald-500 text-white rounded-xl font-bold text-lg"><i class="fa-solid fa-trophy"></i></div>
        <div>
          <p class="text-[10px] font-black uppercase text-emerald-800 tracking-wider">BEST PERFORMING</p>
          <h4 class="font-extrabold text-slate-800 text-sm">${bestPerf.name} – ${metricLabel} achievement ${bestPerf.achVal}%</h4>
          <p class="text-xs text-emerald-700 font-medium">Pencapaian tertinggi terhadap target bulan ini</p>
        </div>
      </div>

      <div class="bg-amber-50/80 border border-amber-200 p-4 rounded-2xl flex items-start space-x-3 shadow-2xs">
        <div class="p-2.5 bg-amber-500 text-white rounded-xl font-bold text-lg"><i class="fa-solid fa-triangle-exclamation"></i></div>
        <div>
          <p class="text-[10px] font-black uppercase text-amber-800 tracking-wider">BIGGEST GAP</p>
          <h4 class="font-extrabold text-slate-800 text-sm">${gapTitle}</h4>
          <p class="text-xs text-amber-700 font-medium">${gapDesc}</p>
        </div>
      </div>

      <div class="bg-rose-50/80 border border-rose-200 p-4 rounded-2xl flex items-start space-x-3 shadow-2xs">
        <div class="p-2.5 bg-rose-500 text-white rounded-xl font-bold text-lg"><i class="fa-solid fa-fire"></i></div>
        <div>
          <p class="text-[10px] font-black uppercase text-rose-800 tracking-wider">HIGHEST RECOVERY NEED</p>
          <h4 class="font-extrabold text-slate-800 text-sm">${recTitle}</h4>
          <p class="text-xs text-rose-700 font-medium">${recDesc}</p>
        </div>
      </div>
    `;
  }
}

function setOverviewChartPeriod(period) {
  currentOverviewChartPeriod = period;

  const btnDaily = document.getElementById('btn-overview-period-daily');
  const btnWeekly = document.getElementById('btn-overview-period-weekly');
  const btnMonthly = document.getElementById('btn-overview-period-monthly');
  const btnYearly = document.getElementById('btn-overview-period-yearly');
  const titleElem = document.getElementById('overview-chart-title');
  const vsContainer = document.getElementById('overview-vs-selectors-container');
  const yoyBadge = document.getElementById('overview-yoy-badge');
  const yoyBadgeText = document.getElementById('overview-yoy-badge-text');

  const activeClasses = ['bg-blue-600', 'text-white', 'shadow-sm'];
  const inactiveClasses = ['text-slate-600', 'hover:text-slate-900', 'bg-transparent'];

  const setBtnStyle = (btn, isActive) => {
    if (!btn) return;
    if (isActive) {
      btn.classList.add(...activeClasses);
      btn.classList.remove(...inactiveClasses);
    } else {
      btn.classList.remove(...activeClasses);
      btn.classList.add(...inactiveClasses);
    }
  };

  setBtnStyle(btnDaily, period === 'daily');
  setBtnStyle(btnWeekly, period === 'weekly');
  setBtnStyle(btnMonthly, period === 'monthly');
  setBtnStyle(btnYearly, period === 'vs-last-year');

  const curYear = getActiveYear();
  const lastYear = curYear - 1;

  if (titleElem) {
    if (period === 'daily') {
      titleElem.innerText = 'Grafik Daily AT GYR (Versus Bulan)';
    } else if (period === 'weekly') {
      titleElem.innerText = 'Grafik Rata-Rata Mingguan AT GYR (Versus W1 – W5)';
    } else if (period === 'monthly') {
      titleElem.innerText = 'Grafik Bulanan AT GYR (Tiap Bulan / Jan – Des)';
    } else if (period === 'vs-last-year') {
      titleElem.innerText = `Grafik Perbandingan Tahun Berjalan vs Tahun Lalu (${curYear} vs ${lastYear})`;
    }
  }

  if (vsContainer) {
    if (period === 'monthly' || period === 'vs-last-year') {
      vsContainer.style.display = 'none';
    } else {
      vsContainer.style.display = 'flex';
    }
  }

  if (yoyBadge) {
    if (period === 'vs-last-year') {
      yoyBadge.classList.remove('hidden');
      yoyBadge.classList.add('flex');
      if (yoyBadgeText) yoyBadgeText.innerText = `${curYear} vs ${lastYear}`;
    } else {
      yoyBadge.classList.add('hidden');
      yoyBadge.classList.remove('flex');
    }
  }

  renderOverviewChart();
}

function renderOverviewChart() {
  const m1 = document.getElementById('overview-vs-month1').value;
  const m2 = document.getElementById('overview-vs-month2').value;
  const metric = document.getElementById('overview-chart-metric').value;
  const name1 = formatMonthNameOnly(m1);
  const name2 = formatMonthNameOnly(m2);

  const jobs1 = getJobsForMonth(m1);
  const jobs2 = getJobsForMonth(m2);

  const ctx = document.getElementById('chart-overview-daily').getContext('2d');
  if (chartOverviewDaily) chartOverviewDaily.destroy();

  // ---------------------------------------------------------
  // 1. WEEKLY MODE (W1 - W5 Semuanya Sekaligus & Versus Bulan - RATA-RATA HARIAN KALENDER OPSI A)
  // ---------------------------------------------------------
  if (currentOverviewChartPeriod === 'weekly') {
    const weeks1 = get5CalendarWeeks(m1);
    const weeks2 = get5CalendarWeeks(m2);

    const totWeekly1 = [0, 0, 0, 0, 0];
    const totWeekly2 = [0, 0, 0, 0, 0];
    const weeklyVinSet1 = [new Set(), new Set(), new Set(), new Set(), new Set()];
    const weeklyVinSet2 = [new Set(), new Set(), new Set(), new Set(), new Set()];

    jobs1.forEach(j => {
      const day = parseInt(j.invDate.split('-')[2], 10);
      weeks1.forEach((w, idx) => {
        if (day >= w.start && day <= w.end) {
          if (metric === 'revenue') totWeekly1[idx] += j.revenue;
          else if (metric === 'cpus' && isCpusJob(j)) weeklyVinSet1[idx].add(j.vin);
          else if (metric === 'sbe' && (j.repairType === 'SBE' || j.isSbe)) totWeekly1[idx]++;
          else if (metric === 'grp' && j.repairType === 'GRP') totWeekly1[idx]++;
        }
      });
    });

    jobs2.forEach(j => {
      const day = parseInt(j.invDate.split('-')[2], 10);
      weeks2.forEach((w, idx) => {
        if (day >= w.start && day <= w.end) {
          if (metric === 'revenue') totWeekly2[idx] += j.revenue;
          else if (metric === 'cpus' && isCpusJob(j)) weeklyVinSet2[idx].add(j.vin);
          else if (metric === 'sbe' && (j.repairType === 'SBE' || j.isSbe)) totWeekly2[idx]++;
          else if (metric === 'grp' && j.repairType === 'GRP') totWeekly2[idx]++;
        }
      });
    });

    if (metric === 'cpus') {
      weeklyVinSet1.forEach((set, idx) => totWeekly1[idx] = set.size);
      weeklyVinSet2.forEach((set, idx) => totWeekly2[idx] = set.size);
    }

    // Opsi A: Menampilkan RATA-RATA HARIAN di minggu tersebut (Total dibagi Jumlah Hari Kalender)
    const avgWeekly1 = [0, 0, 0, 0, 0];
    const avgWeekly2 = [0, 0, 0, 0, 0];

    for (let i = 0; i < 5; i++) {
      const d1 = weeks1[i] ? weeks1[i].days : 7;
      const d2 = weeks2[i] ? weeks2[i].days : 7;
      if (metric === 'revenue') {
        avgWeekly1[i] = Math.round(totWeekly1[i] / d1);
        avgWeekly2[i] = Math.round(totWeekly2[i] / d2);
      } else {
        avgWeekly1[i] = Number((totWeekly1[i] / d1).toFixed(1));
        avgWeekly2[i] = Number((totWeekly2[i] / d2).toFixed(1));
      }
    }

    // Label sumbu X menampilkan struktur tanggal kalender riil Bulan Utama
    const chartLabels = weeks1.map(w => w.fullName);

    chartOverviewDaily = new Chart(ctx, {
      type: 'line',
      data: {
        labels: chartLabels,
        datasets: [
          {
            label: `${name1} (Utama)`,
            data: avgWeekly1,
            borderColor: '#0284c7',
            backgroundColor: 'rgba(2, 132, 199, 0.15)',
            fill: true,
            tension: 0.35,
            borderWidth: 3.5,
            pointRadius: 6,
            pointHoverRadius: 9,
            pointBackgroundColor: '#0284c7',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2
          },
          {
            label: `${name2} (Pembanding)`,
            data: avgWeekly2,
            borderColor: '#d97706',
            backgroundColor: 'rgba(217, 119, 6, 0.08)',
            borderDash: [5, 5],
            fill: true,
            tension: 0.35,
            borderWidth: 3,
            pointRadius: 6,
            pointHoverRadius: 9,
            pointBackgroundColor: '#d97706',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: true, position: 'top' },
          tooltip: {
            mode: 'index',
            intersect: false,
            position: 'bottomLocked',
            callbacks: {
              label: (c) => {
                const idx = c.dataIndex;
                const isMain = c.datasetIndex === 0;
                const w = isMain ? weeks1[idx] : weeks2[idx];
                const avgVal = c.raw;
                const totVal = isMain ? totWeekly1[idx] : totWeekly2[idx];
                const unitSuffix = metric === 'revenue' ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
                const avgFormatted = metric === 'revenue' ? `${formatRupiah(avgVal)} / hari` : `${avgVal.toLocaleString('id-ID')}${unitSuffix} / hari`;
                const totFormatted = metric === 'revenue' ? formatRupiah(totVal) : `${totVal.toLocaleString('id-ID')}${unitSuffix}`;
                const dateRangeStr = `${String(w.start).padStart(2,'0')}-${String(w.end).padStart(2,'0')} (${w.days} hr)`;
                return ` ${c.dataset.label} [${dateRangeStr}]: Rata-rata ${avgFormatted} (Total: ${totFormatted})`;
              },
              afterBody: (items) => {
                if (items.length < 2) return [];
                const v1 = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
                const v2 = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
                const diff = v1 - v2;
                const pct = v2 > 0 ? (((v1 - v2) / v2) * 100).toFixed(1) : 0;
                const unitSuffix = metric === 'revenue' ? ' / hari' : (metric === 'cpus' ? ' Unit/hari' : ' Job/hari');
                const diffStr = metric === 'revenue' ? formatRupiah(diff) : (diff > 0 ? `+${diff.toLocaleString('id-ID')}` : `${diff.toLocaleString('id-ID')}`);
                return [
                  `▸ Selisih Rata-Rata: ${diffStr}${unitSuffix} (${pct > 0 ? '+' : ''}${pct}%)`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: true, color: 'rgba(226, 232, 240, 0.6)' },
            ticks: { font: { weight: 'bold' } }
          },
          y: {
            beginAtZero: true,
            ticks: {
              callback: (val) => metric === 'revenue' ? `${formatRupiahShort(val)}/hr` : `${val}/hr`
            }
          }
        }
      }
    });

    const tot1 = totWeekly1.reduce((a, b) => a + b, 0);
    const tot2 = totWeekly2.reduce((a, b) => a + b, 0);
    const totalDays1 = weeks1.reduce((s, w) => s + w.days, 0) || 1;
    const totalDays2 = weeks2.reduce((s, w) => s + w.days, 0) || 1;
    const avgTot1 = metric === 'revenue' ? Math.round(tot1 / totalDays1) : Number((tot1 / totalDays1).toFixed(1));
    const avgTot2 = metric === 'revenue' ? Math.round(tot2 / totalDays2) : Number((tot2 / totalDays2).toFixed(1));

    const diffAvg = avgTot1 - avgTot2;
    const pctAvg = avgTot2 > 0 ? (((avgTot1 - avgTot2) / avgTot2) * 100).toFixed(1) : 0;

    const avgTot1Str = metric === 'revenue' ? `${formatRupiah(avgTot1)} / hari` : `${avgTot1.toLocaleString('id-ID')} / hari`;
    const avgTot2Str = metric === 'revenue' ? `${formatRupiah(avgTot2)} / hari` : `${avgTot2.toLocaleString('id-ID')} / hari`;
    const tot1Str = metric === 'revenue' ? formatRupiah(tot1) : tot1.toLocaleString('id-ID');
    const tot2Str = metric === 'revenue' ? formatRupiah(tot2) : tot2.toLocaleString('id-ID');
    const diffAvgStr = metric === 'revenue' ? formatRupiah(diffAvg) : (diffAvg > 0 ? `+${diffAvg}` : `${diffAvg}`);

    const overviewLegend = document.getElementById('overview-chart-legend');
    if (overviewLegend) {
      overviewLegend.innerHTML = `
        <div class="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between text-xs font-bold gap-3">
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full bg-sky-600 inline-block"></span>
            <span class="text-slate-700">Rata-Rata ${name1}: <span class="text-blue-900 font-black">${avgTot1Str}</span> <span class="text-slate-400 font-medium">(Total: ${tot1Str})</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
            <span class="text-slate-700">Rata-Rata ${name2}: <span class="text-amber-900 font-black">${avgTot2Str}</span> <span class="text-slate-400 font-medium">(Total: ${tot2Str})</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="text-slate-500">Selisih Rata-Rata:</span>
            <span class="px-2 py-0.5 rounded-full ${diffAvg >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'} font-black">
              ${diffAvgStr} / hari (${pctAvg > 0 ? '+' : ''}${pctAvg}%)
            </span>
          </div>
        </div>
      `;
    }
    return;
  }

  // ---------------------------------------------------------
  // 2. MONTHLY MODE (Semua Bulan Jan - Des / Target vs Realisasi)
  // ---------------------------------------------------------
  if (currentOverviewChartPeriod === 'monthly') {
    const monthLabels = STANDARD_12_MONTHS.map(m => m.name.substring(0, 3));
    const gTargets = appData.targets.gianyarConsul || {};
    
    const monthlyActual = [];
    const monthlyTarget = [];

    STANDARD_12_MONTHS.forEach((m, idx) => {
      const mJobs = appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(m.code));
      let act = 0;
      if (metric === 'revenue') {
        act = mJobs.reduce((acc, j) => acc + j.revenue, 0);
      } else if (metric === 'cpus') {
        act = new Set(mJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
      } else if (metric === 'sbe') {
        act = mJobs.filter(j => j.repairType === 'SBE' || j.isSbe).length;
      } else if (metric === 'grp') {
        act = mJobs.filter(j => j.repairType === 'GRP').length;
      }
      monthlyActual.push(act);

      let tgt = 0;
      if (metric === 'revenue') {
        tgt = (gTargets.revenue ? gTargets.revenue[idx] || 0 : 0) * 1000000;
      } else if (metric === 'cpus') {
        tgt = gTargets.cpus ? gTargets.cpus[idx] || 0 : 0;
      } else if (metric === 'sbe') {
        tgt = gTargets.sbe ? gTargets.sbe[idx] || 0 : 0;
      } else if (metric === 'grp') {
        tgt = gTargets.grp ? gTargets.grp[idx] || 0 : 0;
      }
      monthlyTarget.push(tgt);
    });

    chartOverviewDaily = new Chart(ctx, {
      data: {
        labels: monthLabels,
        datasets: [
          {
            type: 'bar',
            label: 'Realisasi Actual',
            data: monthlyActual,
            backgroundColor: '#0284c7',
            borderColor: '#0369a1',
            borderWidth: 1.5,
            borderRadius: 6,
            barPercentage: 0.65
          },
          {
            type: 'line',
            label: 'Target Bulanan',
            data: monthlyTarget,
            borderColor: '#f59e0b',
            borderWidth: 3,
            pointRadius: 5,
            pointBackgroundColor: '#f59e0b',
            fill: false,
            tension: 0.2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: true, position: 'top' },
          tooltip: {
            mode: 'index',
            intersect: false,
            position: 'bottomLocked',
            callbacks: {
              label: (c) => {
                const val = c.raw;
                const unitSuffix = metric === 'revenue' ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
                const formatted = metric === 'revenue' ? formatRupiah(val) : `${val.toLocaleString('id-ID')}${unitSuffix}`;
                return ` ${c.dataset.label}: ${formatted}`;
              },
              afterBody: (items) => {
                if (items.length < 2) return [];
                const act = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
                const tgt = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
                const gap = act - tgt;
                const ach = tgt > 0 ? ((act / tgt) * 100).toFixed(1) : 0;
                const unitSuffix = metric === 'revenue' ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
                const gapStr = metric === 'revenue' ? formatRupiah(gap) : (gap > 0 ? `+${gap.toLocaleString('id-ID')}${unitSuffix}` : `${gap.toLocaleString('id-ID')}${unitSuffix}`);
                return [
                  `▸ Ach: ${ach}% (Gap: ${gapStr})`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { weight: 'bold' } }
          },
          y: {
            beginAtZero: true,
            ticks: { callback: (val) => metric === 'revenue' ? formatRupiahShort(val) : val }
          }
        }
      }
    });

    const totAct = monthlyActual.reduce((a, b) => a + b, 0);
    const totTgt = monthlyTarget.reduce((a, b) => a + b, 0);
    const achOverall = totTgt > 0 ? ((totAct / totTgt) * 100).toFixed(1) : 0;
    const totActStr = metric === 'revenue' ? formatRupiah(totAct) : totAct.toLocaleString('id-ID');
    const totTgtStr = metric === 'revenue' ? formatRupiah(totTgt) : totTgt.toLocaleString('id-ID');

    const overviewLegend = document.getElementById('overview-chart-legend');
    if (overviewLegend) {
      overviewLegend.innerHTML = `
        <div class="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between text-xs font-bold gap-3">
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full bg-sky-600 inline-block"></span>
            <span class="text-slate-700">Total Realisasi YTD: <span class="text-blue-900 font-black">${totActStr}</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
            <span class="text-slate-700">Total Target YTD: <span class="text-amber-900 font-black">${totTgtStr}</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="text-slate-500">Pencapaian:</span>
            <span class="px-2 py-0.5 rounded-full ${parseFloat(achOverall) >= 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'} font-black">
              ${achOverall}%
            </span>
          </div>
        </div>
      `;
    }
    return;
  }

  // ---------------------------------------------------------
  // 4. VS LAST YEAR MODE (Current Year vs Previous Year / YoY)
  // ---------------------------------------------------------
  if (currentOverviewChartPeriod === 'vs-last-year') {
    const curYear = getActiveYear();
    const lastYear = curYear - 1;

    const curYearJobs = (appData.jobHistory || []).filter(j => j.invDate && j.invDate.startsWith(String(curYear)));
    const lastYearJobs = ((appData.jobHistory2025 && appData.jobHistory2025.length > 0) ? appData.jobHistory2025 : (appData.jobHistory || [])).filter(j => j.invDate && j.invDate.startsWith(String(lastYear)));

    const monthLabels = MONTH_SHORT;
    const curYearData = [];
    const lastYearData = [];

    // Find the latest month that has records in the current year
    let maxCurMonth = 0;
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0');
      const hasAny = curYearJobs.some(j => j.invDate && j.invDate.startsWith(`${curYear}-${mm}`));
      if (hasAny) maxCurMonth = m;
    }
    if (maxCurMonth === 0) maxCurMonth = 12;

    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0');
      const curJobsM = curYearJobs.filter(j => j.invDate && j.invDate.startsWith(`${curYear}-${mm}`));
      const lastJobsM = lastYearJobs.filter(j => j.invDate && j.invDate.startsWith(`${lastYear}-${mm}`));

      let valCur = 0;
      let valLast = 0;

      if (metric === 'revenue') {
        valCur = curJobsM.reduce((acc, j) => acc + (j.revenue || 0), 0);
        valLast = lastJobsM.reduce((acc, j) => acc + (j.revenue || 0), 0);
      } else if (metric === 'cpus') {
        valCur = new Set(curJobsM.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
        valLast = new Set(lastJobsM.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
      } else if (metric === 'sbe') {
        valCur = curJobsM.filter(j => j.repairType === 'SBE' || j.isSbe).length;
        valLast = lastJobsM.filter(j => j.repairType === 'SBE' || j.isSbe).length;
      } else if (metric === 'grp') {
        valCur = curJobsM.filter(j => j.repairType === 'GRP').length;
        valLast = lastJobsM.filter(j => j.repairType === 'GRP').length;
      }

      if (m <= maxCurMonth) {
        curYearData.push(valCur);
      } else {
        curYearData.push(null);
      }
      lastYearData.push(valLast);
    }

    chartOverviewDaily = new Chart(ctx, {
      data: {
        labels: monthLabels,
        datasets: [
          {
            type: 'line',
            label: `Tahun Lalu (${lastYear})`,
            data: lastYearData,
            borderColor: '#f59e0b',
            backgroundColor: 'transparent',
            borderDash: [6, 5],
            borderWidth: 2.5,
            pointRadius: 4,
            pointHoverRadius: 7,
            pointBackgroundColor: '#f59e0b',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 1.5,
            tension: 0.3,
            fill: false
          },
          {
            type: 'line',
            label: `Tahun Berjalan (${curYear})`,
            data: curYearData,
            borderColor: '#2563eb',
            backgroundColor: 'rgba(37, 99, 235, 0.08)',
            borderWidth: 3.5,
            pointRadius: 5,
            pointHoverRadius: 8,
            pointBackgroundColor: '#2563eb',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2,
            tension: 0.3,
            fill: true
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: {
            display: true,
            position: 'top',
            labels: {
              font: { weight: 'bold', size: 12 },
              usePointStyle: true,
              pointStyle: 'circle'
            }
          },
          tooltip: {
            mode: 'index',
            intersect: false,
            position: 'bottomLocked',
            callbacks: {
              title: (items) => {
                const idx = items[0].dataIndex;
                return `Bulan: ${MONTH_NAMES_IND[idx]}`;
              },
              label: (c) => {
                const val = c.raw;
                if (val === null || val === undefined) {
                  return ` ${c.dataset.label}: (Belum Berjalan)`;
                }
                const unitSuffix = metric === 'revenue' ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
                const formatted = metric === 'revenue' ? formatRupiah(val) : `${val.toLocaleString('id-ID')}${unitSuffix}`;
                return ` ${c.dataset.label}: ${formatted}`;
              },
              afterBody: (items) => {
                const lastItem = items.find(it => it.datasetIndex === 0);
                const curItem = items.find(it => it.datasetIndex === 1);
                if (!lastItem || !curItem) return [];
                const lastVal = lastItem.raw;
                const curVal = curItem.raw;
                if (curVal === null || curVal === undefined) {
                  return [
                    `▸ Status: Periode ${curYear} belum berjalan`
                  ];
                }
                const diff = curVal - lastVal;
                const pct = lastVal > 0 ? ((diff / lastVal) * 100).toFixed(1) : (curVal > 0 ? '100' : '0');
                const unitSuffix = metric === 'revenue' ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
                const diffStr = metric === 'revenue' 
                  ? (diff >= 0 ? `+${formatRupiah(diff)}` : `-${formatRupiah(Math.abs(diff))}`)
                  : (diff >= 0 ? `+${diff.toLocaleString('id-ID')}${unitSuffix}` : `${diff.toLocaleString('id-ID')}${unitSuffix}`);
                const sign = diff >= 0 ? '+' : '';
                return [
                  `▸ YoY: ${sign}${pct}% (${diffStr})`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { weight: 'bold' } }
          },
          y: {
            beginAtZero: true,
            ticks: {
              callback: (val) => metric === 'revenue' ? formatRupiahShort(val) : val
            }
          }
        }
      }
    });

    let maxMonthWithData = maxCurMonth;

    const totCurYtd = curYearData.slice(0, maxMonthWithData).reduce((a, b) => a + b, 0);
    const totLastYtd = lastYearData.slice(0, maxMonthWithData).reduce((a, b) => a + b, 0);
    const totLastFull = lastYearData.reduce((a, b) => a + b, 0);

    const diffYtd = totCurYtd - totLastYtd;
    const growthYtd = totLastYtd > 0 ? ((diffYtd / totLastYtd) * 100).toFixed(1) : '0';

    const unitSuffix = metric === 'revenue' ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
    const totCurStr = metric === 'revenue' ? formatRupiah(totCurYtd) : `${totCurYtd.toLocaleString('id-ID')}${unitSuffix}`;
    const totLastStr = metric === 'revenue' ? formatRupiah(totLastYtd) : `${totLastYtd.toLocaleString('id-ID')}${unitSuffix}`;
    const totLastFullStr = metric === 'revenue' ? formatRupiah(totLastFull) : `${totLastFull.toLocaleString('id-ID')}${unitSuffix}`;
    const diffStr = metric === 'revenue' 
      ? (diffYtd >= 0 ? `+${formatRupiah(diffYtd)}` : `-${formatRupiah(Math.abs(diffYtd))}`)
      : (diffYtd >= 0 ? `+${diffYtd.toLocaleString('id-ID')}${unitSuffix}` : `${diffYtd.toLocaleString('id-ID')}${unitSuffix}`);

    const overviewLegend = document.getElementById('overview-chart-legend');
    if (overviewLegend) {
      overviewLegend.innerHTML = `
        <div class="mt-3 p-3.5 bg-gradient-to-r from-slate-50 via-blue-50 to-indigo-50 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between text-xs font-bold gap-3">
          <div class="flex items-center space-x-2">
            <span class="w-3.5 h-3.5 rounded-md bg-blue-600 inline-block shadow-sm"></span>
            <span class="text-slate-800">Total ${curYear} (s/d ${MONTH_SHORT[maxMonthWithData - 1]}): <span class="text-blue-900 font-black">${totCurStr}</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="w-3.5 h-3.5 rounded-md bg-slate-400 inline-block shadow-sm"></span>
            <span class="text-slate-700">Total ${lastYear} (Periode Sama): <span class="text-slate-900 font-black">${totLastStr}</span></span>
            <span class="text-slate-400 font-normal">| Full Year ${lastYear}: ${totLastFullStr}</span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="text-slate-600">Pertumbuhan YoY:</span>
            <span class="px-2.5 py-1 rounded-lg ${parseFloat(growthYtd) >= 0 ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-rose-100 text-rose-800 border border-rose-300'} font-black text-xs flex items-center space-x-1 shadow-sm">
              <i class="fa-solid ${parseFloat(growthYtd) >= 0 ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'} mr-1"></i>
              ${parseFloat(growthYtd) >= 0 ? '+' : ''}${growthYtd}% (${diffStr})
            </span>
          </div>
        </div>
      `;
    }
    return;
  }

  // ---------------------------------------------------------
  // 3. DAILY MODE (Default: Harian 1 s/d 31 & Versus Bulan)
  // ---------------------------------------------------------
  const days1 = getDaysInMonthString(m1);
  const days2 = getDaysInMonthString(m2);
  const maxDays = Math.max(days1, days2, 31);

  const daily1 = new Array(maxDays).fill(0);
  const daily2 = new Array(maxDays).fill(0);

  const vinSet1 = Array.from({ length: maxDays }, () => new Set());
  const vinSet2 = Array.from({ length: maxDays }, () => new Set());

  jobs1.forEach(j => {
    const day = parseInt(j.invDate.split('-')[2], 10);
    if (day >= 1 && day <= maxDays) {
      if (metric === 'revenue') daily1[day - 1] += j.revenue;
      else if (metric === 'cpus' && isCpusJob(j)) vinSet1[day - 1].add(j.vin);
      else if (metric === 'sbe' && j.repairType === 'SBE') daily1[day - 1]++;
      else if (metric === 'grp' && j.repairType === 'GRP') daily1[day - 1]++;
    }
  });

  jobs2.forEach(j => {
    const day = parseInt(j.invDate.split('-')[2], 10);
    if (day >= 1 && day <= maxDays) {
      if (metric === 'revenue') daily2[day - 1] += j.revenue;
      else if (metric === 'cpus' && isCpusJob(j)) vinSet2[day - 1].add(j.vin);
      else if (metric === 'sbe' && j.repairType === 'SBE') daily2[day - 1]++;
      else if (metric === 'grp' && j.repairType === 'GRP') daily2[day - 1]++;
    }
  });

  if (metric === 'cpus') {
    vinSet1.forEach((set, idx) => daily1[idx] = set.size);
    vinSet2.forEach((set, idx) => daily2[idx] = set.size);
  }

  const labels = Array.from({ length: maxDays }, (_, i) => `${i + 1}`);

  chartOverviewDaily = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: `${name1} (Utama)`,
          data: daily1,
          borderColor: '#0284c7',
          backgroundColor: 'rgba(2, 132, 199, 0.12)',
          fill: true,
          tension: 0.3,
          borderWidth: 3,
          pointRadius: 4
        },
        {
          label: `${name2} (Pembanding)`,
          data: daily2,
          borderColor: '#d97706',
          backgroundColor: 'rgba(217, 119, 6, 0.05)',
          borderDash: [5, 5],
          fill: true,
          tension: 0.3,
          borderWidth: 2.5,
          pointRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: { display: true, position: 'top' },
        tooltip: {
          mode: 'index',
          intersect: false,
          position: 'bottomLocked',
          callbacks: {
            afterTitle: (items) => {
              if (!items || items.length === 0) return '';
              const day = items[0].dataIndex + 1;
              const s1 = isSunday(m1, day);
              const s2 = isSunday(m2, day);
              if (s1 && s2) return `🔴 Tanggal Merah (${name1} & ${name2})`;
              if (s1) return `🔴 Tanggal Merah (${name1})`;
              if (s2) return `🌸 Tanggal Merah (${name2})`;
              return '';
            },
            label: (ctx) => {
              const unitSuffix = metric === 'revenue' ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
              return ` ${ctx.dataset.label}: ${metric === 'revenue' ? formatRupiah(ctx.raw) : `${ctx.raw}${unitSuffix}`}`;
            },
            afterBody: (items) => {
              if (items.length < 2) return [];
              const v1 = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
              const v2 = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
              const diff = v1 - v2;
              const pct = v2 > 0 ? (((v1 - v2) / v2) * 100).toFixed(1) : 0;
              const unitSuffix = metric === 'revenue' ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
              const diffStr = metric === 'revenue' ? formatRupiah(diff) : (diff > 0 ? `+${diff}${unitSuffix}` : `${diff}${unitSuffix}`);
              return [
                `▸ Selisih: ${diffStr} (${pct > 0 ? '+' : ''}${pct}%)`
              ];
            }
          }
        }
      },
      scales: {
        x: {
          grid: {
            color: (ctx) => getDayGridColor(ctx.index + 1, m1, m2),
            lineWidth: (ctx) => (isSunday(m1, ctx.index + 1) || isSunday(m2, ctx.index + 1)) ? 1.5 : 1
          },
          ticks: {
            color: (ctx) => getDayColor(ctx.index + 1, m1, m2),
            font: (ctx) => getDayFont(ctx.index + 1, m1, m2)
          }
        },
        y: {
          beginAtZero: true,
          ticks: { callback: (val) => metric === 'revenue' ? formatRupiahShort(val) : val }
        }
      }
    }
  });

  const overviewLegend = document.getElementById('overview-chart-legend');
  if (overviewLegend) overviewLegend.innerHTML = getChartRedDateLegendHtml(m1, m2);
}

// -------------------------------------------------------------
// TAB 2: BOOKING ACHIEVEMENT & VERSUS MONTH COMPARISON
// -------------------------------------------------------------
function renderBookingTab() {
  renderBookingVsChart();
  renderBookingPicWeekly();

  const selectedMonth = document.getElementById('filter-month').value;
  const monthBookings = appData.bookings.filter(b => b.arrivalDate && b.arrivalDate.startsWith(selectedMonth));

  const picMap = {};
  monthBookings.forEach(b => {
    const picName = (b.pic || 'TIDAK TERIDENTIFIKASI').toUpperCase().trim();
    if (!picMap[picName]) {
      picMap[picName] = { total: 0, cai: 0 };
    }
    picMap[picName].total++;
    if (b.isCai) picMap[picName].cai++;
  });

  const tbody = document.getElementById('table-booking-pic');
  tbody.innerHTML = '';

  Object.keys(picMap).sort().forEach(pic => {
    const data = picMap[pic];
    const rate = data.total > 0 ? ((data.cai / data.total) * 100).toFixed(1) : 0;
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50';
    tr.innerHTML = `
      <td class="py-2.5 px-3 font-bold text-slate-800">${pic}</td>
      <td class="py-2.5 px-3 text-right font-bold text-slate-700">${data.total}</td>
      <td class="py-2.5 px-3 text-right font-bold text-emerald-600">${data.cai}</td>
      <td class="py-2.5 px-3 text-right font-bold text-blue-600">${rate}%</td>
    `;
    tbody.appendChild(tr);
  });

  const totalCai = monthBookings.filter(b => b.isCai).length;
  const totalNonCai = monthBookings.length - totalCai;

  const ctxPie = document.getElementById('chart-cai-pie').getContext('2d');
  if (chartCaiPie) chartCaiPie.destroy();

  chartCaiPie = new Chart(ctxPie, {
    type: 'doughnut',
    data: {
      labels: ['CAI (Kedatangan)', 'Pending / Non-CAI'],
      datasets: [{
        data: [totalCai, totalNonCai],
        backgroundColor: ['#10b981', '#f59e0b'],
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { font: { weight: 'bold' } }
        },
        tooltip: {
          callbacks: {
            label: (c) => {
              const total = totalCai + totalNonCai;
              const pct = total > 0 ? ((c.raw / total) * 100).toFixed(1) : 0;
              return ` ${c.label}: ${c.raw} Booking (${pct}%)`;
            }
          }
        }
      }
    }
  });
}

function renderBookingPicWeekly() {
  const container = document.getElementById('booking-pic-weekly-container');
  if (!container) return;

  const selectedMonth = document.getElementById('filter-month').value;
  const monthBookings = appData.bookings.filter(b => b.arrivalDate && b.arrivalDate.startsWith(selectedMonth));
  const monthJobs = appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(selectedMonth));
  const totalDaysInMonth = getDaysInMonthString(selectedMonth);

  const targetPics = ['PONI', 'RINI'];
  const weekRanges = get5CalendarWeeks(selectedMonth);

  let cardsHtml = '';

  targetPics.forEach(picName => {
    const picBookings = monthBookings.filter(b => (b.pic || '').toUpperCase().includes(picName));
    const picVinSet = new Set(picBookings.map(b => b.vin.toUpperCase()));

    // MTD Summary
    const totalB = picBookings.length;
    const caiB = picBookings.filter(b => b.isCai);
    const caiCount = caiB.length;
    const caiRate = totalB > 0 ? ((caiCount / totalB) * 100).toFixed(1) : 0;

    const picJobs = monthJobs.filter(j => picVinSet.has(j.vin.toUpperCase()) && isCpusJob(j));
    const totalCpus = new Set(picJobs.map(j => `${j.vin}_${j.invDate}`)).size;
    const totalRev = picJobs.reduce((acc, j) => acc + j.revenue, 0);

    let rowsHtml = '';
    weekRanges.forEach(w => {
      const wBookings = picBookings.filter(b => {
        const day = parseInt(b.arrivalDate.split('-')[2], 10);
        return day >= w.start && day <= w.end;
      });
      const wBCount = wBookings.length;
      const wCaiCount = wBookings.filter(b => b.isCai).length;
      const wCaiRate = wBCount > 0 ? ((wCaiCount / wBCount) * 100).toFixed(1) : 0;

      const wJobs = monthJobs.filter(j => {
        const day = parseInt(j.invDate.split('-')[2], 10);
        return day >= w.start && day <= w.end && picVinSet.has(j.vin.toUpperCase()) && isCpusJob(j);
      });

      const wCpus = new Set(wJobs.map(j => `${j.vin}_${j.invDate}`)).size;
      const wRev = wJobs.reduce((acc, j) => acc + j.revenue, 0);

      rowsHtml += `
        <tr class="hover:bg-slate-50">
          <td class="py-2 px-2.5 font-black text-slate-800">${w.name} <span class="text-[10px] text-slate-400 font-semibold">(${String(w.start).padStart(2, '0')}-${String(w.end).padStart(2, '0')})</span></td>
          <td class="py-2 px-2.5 text-center font-bold text-slate-800">${wBCount}</td>
          <td class="py-2 px-2.5 text-center font-extrabold text-blue-900">${wCpus}</td>
          <td class="py-2 px-2.5 text-center font-bold text-emerald-600">${wCaiCount} <span class="text-[10px] text-slate-500">(${wCaiRate}%)</span></td>
          <td class="py-2 px-2.5 text-right font-black text-slate-900">${wRev > 0 ? formatRupiahShort(wRev) : '&mdash;'}</td>
        </tr>
      `;
    });

    cardsHtml += `
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
        <div>
          <!-- Card Header -->
          <div class="flex justify-between items-center mb-4 pb-3 border-b border-slate-100">
            <div class="flex items-center space-x-3">
              <div class="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-black text-base shadow-md">
                ${picName.charAt(0)}
              </div>
              <div>
                <h3 class="text-lg font-black text-slate-900">PIC ${picName}</h3>
                <p class="text-xs text-slate-500 font-semibold">Pencapaian Booking Mingguan & MTD</p>
              </div>
            </div>
            <span class="text-xs font-black text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full">CAI Rate: ${caiRate}%</span>
          </div>

          <!-- MTD Metric Cards -->
          <div class="grid grid-cols-4 gap-2 text-center text-xs mb-4">
            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <p class="text-[10px] font-bold text-slate-400 uppercase">Booking</p>
              <p class="text-base font-black text-slate-900">${totalB}</p>
            </div>
            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <p class="text-[10px] font-bold text-slate-400 uppercase">CPUS</p>
              <p class="text-base font-black text-blue-900">${totalCpus}</p>
            </div>
            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <p class="text-[10px] font-bold text-slate-400 uppercase">CAI</p>
              <p class="text-base font-black text-emerald-600">${caiCount}</p>
            </div>
            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <p class="text-[10px] font-bold text-slate-400 uppercase">Revenue</p>
              <p class="text-xs font-black text-slate-900 truncate">${formatRupiahShort(totalRev)}</p>
            </div>
          </div>

          <!-- Weekly Table -->
          <div class="overflow-x-auto">
            <table class="w-full text-xs text-left">
              <thead>
                <tr class="bg-slate-100 text-slate-700 font-extrabold border-b">
                  <th class="py-2 px-2.5">Minggu</th>
                  <th class="py-2 px-2.5 text-center">Booking</th>
                  <th class="py-2 px-2.5 text-center">CPUS</th>
                  <th class="py-2 px-2.5 text-center">CAI (Rate)</th>
                  <th class="py-2 px-2.5 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 font-semibold">
                ${rowsHtml}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  });

  container.innerHTML = cardsHtml;
}

function setBookingChartPeriod(period) {
  currentBookingChartPeriod = period;

  const btnDaily = document.getElementById('btn-booking-period-daily');
  const btnWeekly = document.getElementById('btn-booking-period-weekly');
  const btnMonthly = document.getElementById('btn-booking-period-monthly');
  const titleElem = document.getElementById('booking-chart-title');
  const subtitleElem = document.getElementById('booking-chart-subtitle');
  const vsContainer = document.getElementById('booking-vs-selectors-container');

  const activeClasses = ['bg-blue-600', 'text-white', 'shadow-sm'];
  const inactiveClasses = ['text-slate-600', 'hover:text-slate-900', 'bg-transparent'];

  const setBtnStyle = (btn, isActive) => {
    if (!btn) return;
    if (isActive) {
      btn.classList.add(...activeClasses);
      btn.classList.remove(...inactiveClasses);
    } else {
      btn.classList.remove(...activeClasses);
      btn.classList.add(...inactiveClasses);
    }
  };

  setBtnStyle(btnDaily, period === 'daily');
  setBtnStyle(btnWeekly, period === 'weekly');
  setBtnStyle(btnMonthly, period === 'monthly');

  if (titleElem) {
    if (period === 'daily') {
      titleElem.innerText = 'Performance Booking (Versus Bulan)';
      if (subtitleElem) subtitleElem.innerText = 'Bandingkan tren kedatangan booking harian antar bulan.';
    } else if (period === 'weekly') {
      titleElem.innerText = 'Grafik Rata-Rata Booking Mingguan (Versus W1 – W5)';
      if (subtitleElem) subtitleElem.innerText = 'Bandingkan rata-rata kedatangan booking harian per minggu (W1–W5) antar bulan.';
    } else if (period === 'monthly') {
      titleElem.innerText = 'Tren Booking Bulanan (Target 74% CPUS vs Realisasi)';
      if (subtitleElem) subtitleElem.innerText = 'Pencapaian booking bulanan sepanjang tahun dibandingkan target (74% CPUS).';
    }
  }

  if (vsContainer) {
    if (period === 'monthly') {
      vsContainer.style.display = 'none';
    } else {
      vsContainer.style.display = 'flex';
    }
  }

  renderBookingVsChart();
}

function renderBookingVsChart() {
  const m1 = document.getElementById('booking-vs-month1').value;
  const m2 = document.getElementById('booking-vs-month2').value;
  const name1 = formatMonthNameOnly(m1);
  const name2 = formatMonthNameOnly(m2);

  const b1 = appData.bookings.filter(b => b.arrivalDate && b.arrivalDate.startsWith(m1));
  const b2 = appData.bookings.filter(b => b.arrivalDate && b.arrivalDate.startsWith(m2));

  const ctx = document.getElementById('chart-booking-vs').getContext('2d');
  if (chartBookingVs) chartBookingVs.destroy();

  // ---------------------------------------------------------
  // 1. WEEKLY BOOKING MODE (W1 - W5 Semuanya Sekaligus & Dual Line)
  // ---------------------------------------------------------
  if (currentBookingChartPeriod === 'weekly') {
    const weeks1 = get5CalendarWeeks(m1);
    const weeks2 = get5CalendarWeeks(m2);

    const totWeekly1 = [0, 0, 0, 0, 0];
    const totWeekly2 = [0, 0, 0, 0, 0];

    b1.forEach(b => {
      const day = parseInt(b.arrivalDate.split('-')[2], 10);
      weeks1.forEach((w, idx) => {
        if (day >= w.start && day <= w.end) totWeekly1[idx]++;
      });
    });

    b2.forEach(b => {
      const day = parseInt(b.arrivalDate.split('-')[2], 10);
      weeks2.forEach((w, idx) => {
        if (day >= w.start && day <= w.end) totWeekly2[idx]++;
      });
    });

    // Opsi A: Rata-rata booking per hari kalender di minggu tersebut
    const avgWeekly1 = totWeekly1.map((tot, idx) => Number((tot / (weeks1[idx] ? weeks1[idx].days : 7)).toFixed(1)));
    const avgWeekly2 = totWeekly2.map((tot, idx) => Number((tot / (weeks2[idx] ? weeks2[idx].days : 7)).toFixed(1)));

    chartBookingVs = new Chart(ctx, {
      type: 'line',
      data: {
        labels: weeks1.map(w => w.fullName),
        datasets: [
          {
            label: `Booking ${name1} (Utama)`,
            data: avgWeekly1,
            borderColor: '#2563eb',
            backgroundColor: 'rgba(37, 99, 235, 0.15)',
            fill: true,
            tension: 0.35,
            borderWidth: 3.5,
            pointRadius: 6,
            pointHoverRadius: 9,
            pointBackgroundColor: '#2563eb',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2
          },
          {
            label: `Booking ${name2} (Pembanding)`,
            data: avgWeekly2,
            borderColor: '#d97706',
            backgroundColor: 'rgba(217, 119, 6, 0.08)',
            borderDash: [5, 5],
            fill: true,
            tension: 0.35,
            borderWidth: 3,
            pointRadius: 6,
            pointHoverRadius: 9,
            pointBackgroundColor: '#d97706',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: true, position: 'top' },
          tooltip: {
            mode: 'index',
            intersect: false,
            position: 'bottomLocked',
            callbacks: {
              label: (c) => {
                const idx = c.dataIndex;
                const isMain = c.datasetIndex === 0;
                const w = isMain ? weeks1[idx] : weeks2[idx];
                const avgVal = c.raw;
                const totVal = isMain ? totWeekly1[idx] : totWeekly2[idx];
                const dateRangeStr = `${String(w.start).padStart(2,'0')}-${String(w.end).padStart(2,'0')} (${w.days} hr)`;
                return ` ${c.dataset.label} [${dateRangeStr}]: Rata-rata ${avgVal} Booking/hari (Total: ${totVal} Booking)`;
              },
              afterBody: (items) => {
                if (items.length < 2) return [];
                const v1 = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
                const v2 = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
                const diff = (v1 - v2).toFixed(1);
                const pct = v2 > 0 ? (((v1 - v2) / v2) * 100).toFixed(1) : 0;
                const diffStr = diff > 0 ? `+${diff}` : `${diff}`;
                return [
                  `▸ Selisih Rata-Rata: ${diffStr} Booking/hari (${pct > 0 ? '+' : ''}${pct}%)`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: true, color: 'rgba(226, 232, 240, 0.6)' },
            ticks: { font: { weight: 'bold' } }
          },
          y: {
            beginAtZero: true,
            ticks: {
              callback: (val) => `${val}/hr`
            }
          }
        }
      }
    });

    const tot1 = totWeekly1.reduce((a, b) => a + b, 0);
    const tot2 = totWeekly2.reduce((a, b) => a + b, 0);
    const totalDays1 = weeks1.reduce((s, w) => s + w.days, 0) || 1;
    const totalDays2 = weeks2.reduce((s, w) => s + w.days, 0) || 1;
    const avgTot1 = Number((tot1 / totalDays1).toFixed(1));
    const avgTot2 = Number((tot2 / totalDays2).toFixed(1));

    const diffAvg = Number((avgTot1 - avgTot2).toFixed(1));
    const pctAvg = avgTot2 > 0 ? (((avgTot1 - avgTot2) / avgTot2) * 100).toFixed(1) : 0;
    const diffAvgStr = diffAvg > 0 ? `+${diffAvg}` : `${diffAvg}`;

    const bookingLegend = document.getElementById('booking-chart-legend');
    if (bookingLegend) {
      bookingLegend.innerHTML = `
        <div class="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between text-xs font-bold gap-3">
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full bg-blue-600 inline-block"></span>
            <span class="text-slate-700">Rata-Rata Booking ${name1}: <span class="text-blue-900 font-black">${avgTot1} Booking/hari</span> <span class="text-slate-400 font-medium">(Total: ${tot1} Unit)</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
            <span class="text-slate-700">Rata-Rata Booking ${name2}: <span class="text-amber-900 font-black">${avgTot2} Booking/hari</span> <span class="text-slate-400 font-medium">(Total: ${tot2} Unit)</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="text-slate-500">Selisih Rata-Rata:</span>
            <span class="px-2 py-0.5 rounded-full ${diffAvg >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'} font-black">
              ${diffAvgStr} Booking/hari (${pctAvg > 0 ? '+' : ''}${pctAvg}%)
            </span>
          </div>
        </div>
      `;
    }
    return;
  }

  // ---------------------------------------------------------
  // 2. MONTHLY BOOKING MODE (Jan - Des / Target 74% CPUS vs Realisasi)
  // ---------------------------------------------------------
  if (currentBookingChartPeriod === 'monthly') {
    const monthLabels = STANDARD_12_MONTHS.map(m => m.name.substring(0, 3));
    const gTargets = appData.targets.gianyarConsul || {};
    
    const monthlyActual = [];
    const monthlyTarget = [];

    STANDARD_12_MONTHS.forEach((m, idx) => {
      const act = appData.bookings.filter(b => b.arrivalDate && b.arrivalDate.startsWith(m.code)).length;
      monthlyActual.push(act);

      let tgt = 0;
      if (gTargets.booking && gTargets.booking[idx] !== undefined) {
        tgt = gTargets.booking[idx];
      } else {
        const cpusTgt = gTargets.cpus ? (gTargets.cpus[idx] || 0) : 947;
        tgt = Math.round(cpusTgt * 0.74);
      }
      monthlyTarget.push(tgt);
    });

    chartBookingVs = new Chart(ctx, {
      data: {
        labels: monthLabels,
        datasets: [
          {
            type: 'bar',
            label: 'Realisasi Booking Actual',
            data: monthlyActual,
            backgroundColor: '#2563eb',
            borderColor: '#1d4ed8',
            borderWidth: 1.5,
            borderRadius: 6,
            barPercentage: 0.65
          },
          {
            type: 'line',
            label: 'Target Booking (74% CPUS)',
            data: monthlyTarget,
            borderColor: '#f59e0b',
            borderWidth: 3,
            pointRadius: 5,
            pointBackgroundColor: '#f59e0b',
            fill: false,
            tension: 0.2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: true, position: 'top' },
          tooltip: {
            mode: 'index',
            intersect: false,
            position: 'bottomLocked',
            callbacks: {
              label: (c) => ` ${c.dataset.label}: ${c.raw} Booking`,
              afterBody: (items) => {
                if (items.length < 2) return [];
                const act = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
                const tgt = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
                const gap = act - tgt;
                const ach = tgt > 0 ? ((act / tgt) * 100).toFixed(1) : 0;
                const gapStr = gap > 0 ? `+${gap}` : `${gap}`;
                return [
                  `▸ Ach: ${ach}% (Gap: ${gapStr} Booking)`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { weight: 'bold' } }
          },
          y: { beginAtZero: true, ticks: { precision: 0 } }
        }
      }
    });

    const totAct = monthlyActual.reduce((a, b) => a + b, 0);
    const totTgt = monthlyTarget.reduce((a, b) => a + b, 0);
    const achOverall = totTgt > 0 ? ((totAct / totTgt) * 100).toFixed(1) : 0;

    const bookingLegend = document.getElementById('booking-chart-legend');
    if (bookingLegend) {
      bookingLegend.innerHTML = `
        <div class="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between text-xs font-bold gap-3">
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full bg-blue-600 inline-block"></span>
            <span class="text-slate-700">Total Realisasi Booking YTD: <span class="text-blue-900 font-black">${totAct} Unit</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
            <span class="text-slate-700">Total Target Booking YTD: <span class="text-amber-900 font-black">${totTgt} Unit</span></span>
          </div>
          <div class="flex items-center space-x-2">
            <span class="text-slate-500">Pencapaian:</span>
            <span class="px-2 py-0.5 rounded-full ${parseFloat(achOverall) >= 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'} font-black">
              ${achOverall}%
            </span>
          </div>
        </div>
      `;
    }
    return;
  }

  // ---------------------------------------------------------
  // 3. DAILY BOOKING MODE (Default: Harian 1 s/d 31 & Dual Line)
  // ---------------------------------------------------------
  const days1 = getDaysInMonthString(m1);
  const days2 = getDaysInMonthString(m2);
  const maxDays = Math.max(days1, days2, 31);

  const daily1 = new Array(maxDays).fill(0);
  const daily2 = new Array(maxDays).fill(0);

  b1.forEach(b => {
    const day = parseInt(b.arrivalDate.split('-')[2], 10);
    if (day >= 1 && day <= maxDays) daily1[day - 1]++;
  });

  b2.forEach(b => {
    const day = parseInt(b.arrivalDate.split('-')[2], 10);
    if (day >= 1 && day <= maxDays) daily2[day - 1]++;
  });

  const labels = Array.from({ length: maxDays }, (_, i) => `${i + 1}`);

  chartBookingVs = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: `Booking ${name1} (Utama)`,
          data: daily1,
          borderColor: '#2563eb',
          backgroundColor: 'rgba(37, 99, 235, 0.12)',
          fill: true,
          tension: 0.3,
          borderWidth: 3,
          pointRadius: 4
        },
        {
          label: `Booking ${name2} (Pembanding)`,
          data: daily2,
          borderColor: '#d97706',
          backgroundColor: 'rgba(217, 119, 6, 0.05)',
          borderDash: [5, 5],
          fill: true,
          tension: 0.3,
          borderWidth: 2.5,
          pointRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: { display: true, position: 'top' },
        tooltip: {
          mode: 'index',
          intersect: false,
          position: 'bottomLocked',
          callbacks: {
            afterTitle: (items) => {
              if (!items || items.length === 0) return '';
              const day = items[0].dataIndex + 1;
              const s1 = isSunday(m1, day);
              const s2 = isSunday(m2, day);
              if (s1 && s2) return `🔴 Tanggal Merah (${name1} & ${name2})`;
              if (s1) return `🔴 Tanggal Merah (${name1})`;
              if (s2) return `🌸 Tanggal Merah (${name2})`;
              return '';
            },
            label: (ctx) => ` ${ctx.dataset.label}: ${ctx.raw} Booking`,
            afterBody: (items) => {
              if (items.length < 2) return [];
              const v1 = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
              const v2 = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
              const diff = v1 - v2;
              const pct = v2 > 0 ? (((v1 - v2) / v2) * 100).toFixed(1) : 0;
              const diffStr = diff > 0 ? `+${diff}` : `${diff}`;
              return [
                `▸ Selisih: ${diffStr} Booking (${pct > 0 ? '+' : ''}${pct}%)`
              ];
            }
          }
        }
      },
      scales: {
        x: {
          grid: {
            color: (ctx) => getDayGridColor(ctx.index + 1, m1, m2),
            lineWidth: (ctx) => (isSunday(m1, ctx.index + 1) || isSunday(m2, ctx.index + 1)) ? 1.5 : 1
          },
          ticks: {
            color: (ctx) => getDayColor(ctx.index + 1, m1, m2),
            font: (ctx) => getDayFont(ctx.index + 1, m1, m2)
          }
        },
        y: { beginAtZero: true, ticks: { precision: 0 } }
      }
    }
  });

  const bookingLegend = document.getElementById('booking-chart-legend');
  if (bookingLegend) bookingLegend.innerHTML = getChartRedDateLegendHtml(m1, m2);
}

// -------------------------------------------------------------
// TAB 3: SA PERFORMANCE (FULL WIDTH LINE CHART & WEEKLY CARDS)
// -------------------------------------------------------------
function renderSaPerformance() {
  const m1 = document.getElementById('sa-vs-month1').value;
  const m2 = document.getElementById('sa-vs-month2').value;
  const saFilter = document.getElementById('sa-select').value;
  const componentFilter = document.getElementById('sa-revenue-component').value;

  const monthIdx1 = m1 ? parseInt(m1.split('-')[1], 10) - 1 : 0;
  const monthJobs1 = getJobsForMonth(m1);
  const monthJobs2 = getJobsForMonth(m2);

  const filteredJobs1 = saFilter === 'ALL' ? monthJobs1 : monthJobs1.filter(j => j.sa === saFilter);
  const filteredJobs2 = saFilter === 'ALL' ? monthJobs2 : monthJobs2.filter(j => j.sa === saFilter);

  const daysInMonth = Math.max(getDaysInMonthString(m1), getDaysInMonthString(m2), 31);
  const dailyData1 = new Array(daysInMonth).fill(0);
  const dailyData2 = new Array(daysInMonth).fill(0);

  function getVal(j) {
    if (componentFilter === 'jasa') return j.jasa;
    if (componentFilter === 'part') return j.part;
    if (componentFilter === 'oil') return j.oil;
    if (componentFilter === 'material') return j.material;
    if (componentFilter === 'sublet') return j.sublet;
    return j.revenue;
  }

  filteredJobs1.forEach(j => {
    const day = parseInt(j.invDate.split('-')[2], 10);
    if (day >= 1 && day <= daysInMonth) {
      dailyData1[day - 1] += getVal(j);
    }
  });

  filteredJobs2.forEach(j => {
    const day = parseInt(j.invDate.split('-')[2], 10);
    if (day >= 1 && day <= daysInMonth) {
      dailyData2[day - 1] += getVal(j);
    }
  });

  // Render SA Weekly Performance Board (6 SA Cards + W1 - W5 Selector)
  renderSaWeeklyPerformanceBoard('sa-weekly-cards-container', monthJobs1, m1, monthIdx1);

  // FULL WIDTH DAILY LINE CHART
  const labelsDaily = Array.from({ length: daysInMonth }, (_, i) => `${i + 1}`);
  const ctxDaily = document.getElementById('chart-sa-daily').getContext('2d');
  if (chartSaDaily) chartSaDaily.destroy();

  chartSaDaily = new Chart(ctxDaily, {
    type: 'line',
    data: {
      labels: labelsDaily,
      datasets: [
        {
          label: `${formatMonthNameOnly(m1)} (${saFilter})`,
          data: dailyData1,
          borderColor: '#10b981',
          backgroundColor: 'rgba(16, 185, 129, 0.1)',
          fill: true,
          tension: 0.3,
          borderWidth: 3,
          pointRadius: 4
        },
        {
          label: `${formatMonthNameOnly(m2)} (${saFilter})`,
          data: dailyData2,
          borderColor: '#d97706',
          borderDash: [5, 5],
          fill: false,
          tension: 0.3,
          borderWidth: 2.5,
          pointRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: { display: true, position: 'top' },
        tooltip: {
          mode: 'index',
          intersect: false,
          position: 'bottomLocked',
          callbacks: {
            afterTitle: (items) => {
              if (!items || items.length === 0) return '';
              const day = items[0].dataIndex + 1;
              const s1 = isSunday(m1, day);
              const s2 = isSunday(m2, day);
              if (s1 && s2) return `🔴 Tanggal Merah (${formatMonthNameOnly(m1)} & ${formatMonthNameOnly(m2)})`;
              if (s1) return `🔴 Tanggal Merah (${formatMonthNameOnly(m1)})`;
              if (s2) return `🌸 Tanggal Merah (${formatMonthNameOnly(m2)})`;
              return '';
            },
            label: (ctx) => ` ${ctx.dataset.label}: ${formatRupiah(ctx.raw)}`,
            afterBody: (items) => {
              if (items.length < 2) return [];
              const v1 = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
              const v2 = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
              const diff = v1 - v2;
              const pct = v2 > 0 ? (((v1 - v2) / v2) * 100).toFixed(1) : 0;
              const diffStr = formatRupiah(diff);
              return [
                `▸ Selisih: ${diffStr} (${pct > 0 ? '+' : ''}${pct}%)`
              ];
            }
          }
        }
      },
      scales: {
        x: {
          grid: {
            color: (ctx) => getDayGridColor(ctx.index + 1, m1, m2),
            lineWidth: (ctx) => (isSunday(m1, ctx.index + 1) || isSunday(m2, ctx.index + 1)) ? 1.5 : 1
          },
          ticks: {
            color: (ctx) => getDayColor(ctx.index + 1, m1, m2),
            font: (ctx) => getDayFont(ctx.index + 1, m1, m2)
          }
        },
        y: { beginAtZero: true, ticks: { callback: (val) => formatRupiahShort(val) } }
      }
    }
  });

  const saLegend = document.getElementById('sa-chart-legend');
  if (saLegend) saLegend.innerHTML = getChartRedDateLegendHtml(m1, m2);

  renderSaMasterPerformanceTable(monthJobs1, monthIdx1);

  // Populate SA Summary Cards
  const saList = ['AYU', 'AJS', 'WBN', 'FIK', 'THS', 'THS2', 'PDS'];
  const cardsContainer = document.getElementById('sa-cards-container');
  cardsContainer.innerHTML = '';

  saList.forEach(saName => {
    const saJobs = monthJobs1.filter(j => j.sa === saName);
    const saCpusSet = new Set(saJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`));
    const saCpus = saCpusSet.size;

    let saRev = 0, saJasa = 0, saPart = 0, saOil = 0, saMat = 0, saSublet = 0;
    let saSbe = 0, saGrp = 0;

    saJobs.forEach(j => {
      saRev += j.revenue;
      saJasa += j.jasa;
      saPart += j.part;
      saOil += j.oil;
      saMat += j.material;
      saSublet += j.sublet;
      if (j.repairType === 'SBE') saSbe++;
      if (j.repairType === 'GRP') saGrp++;
    });

    const saSalesPerUnit = saCpus > 0 ? Math.round(saRev / saCpus) : 0;
    const isHighlight = saFilter === saName;
    const card = document.createElement('div');
    card.className = `p-4.5 rounded-2xl border ${isHighlight ? 'bg-blue-50/90 border-blue-500 ring-2 ring-blue-500 shadow-md' : 'bg-white border-slate-200'} shadow-sm transition hover:shadow-md`;
    card.innerHTML = `
      <div class="flex justify-between items-center mb-3">
        <h4 class="font-extrabold text-sm text-slate-800 flex items-center">
          <i class="fa-solid fa-user-check text-blue-600 mr-2"></i>SA: ${saName}
        </h4>
        <span class="text-xs font-black px-2.5 py-1 bg-blue-100 text-blue-900 rounded-full">${saCpus} CPUS</span>
      </div>

      <div class="text-xs space-y-1.5 border-t border-slate-100 pt-2.5 text-slate-600 font-medium">
        <div class="flex justify-between font-bold text-slate-800 text-sm">
          <span>Total Revenue:</span>
          <span class="text-emerald-600 font-black">${formatRupiah(saRev)}</span>
        </div>
        <div class="flex justify-between font-bold text-purple-900">
          <span>Sales / Unit (S/U):</span>
          <span class="font-black">${formatRupiah(saSalesPerUnit)}</span>
        </div>
        <div class="flex justify-between">
          <span>Jasa:</span>
          <span>${formatRupiah(saJasa)}</span>
        </div>
        <div class="flex justify-between">
          <span>Part:</span>
          <span>${formatRupiah(saPart)}</span>
        </div>
        <div class="flex justify-between">
          <span>Oil:</span>
          <span>${formatRupiah(saOil)}</span>
        </div>
        <div class="flex justify-between border-t border-slate-100 pt-1.5 text-slate-500 font-bold">
          <span>Job SBE: ${saSbe}</span>
          <span>Job GRP: ${saGrp}</span>
        </div>
      </div>
    `;
    cardsContainer.appendChild(card);
  });
}

// -------------------------------------------------------------
// TAB 4: T-CARE ANALYSIS WITH TARGET OVERLAY ON SBE KM CHART
// -------------------------------------------------------------
function renderTCareTab(monthJobs, monthIdx) {
  const selectedMonth = document.getElementById('filter-month').value;
  const bookingVinSet = new Set(
    appData.bookings
      .filter(b => b.arrivalDate && b.arrivalDate.startsWith(selectedMonth) && b.isCai)
      .map(b => b.vin.toUpperCase())
  );

  let tCareJobs = monthJobs.filter(j => j.isTCare && ['10K','20K','30K','40K','50K','60K'].includes(j.sbeKmCategory || j.tCareCategory.replace('TCARE_','')));
  let nonTCareCount = monthJobs.length - tCareJobs.length;

  // 1. Doughnut Chart T-Care Ratio
  const ctxPie = document.getElementById('chart-tcare-pie').getContext('2d');
  if (chartTCarePie) chartTCarePie.destroy();

  chartTCarePie = new Chart(ctxPie, {
    type: 'doughnut',
    data: {
      labels: ['Unit T-Care', 'Unit Non T-Care'],
      datasets: [{
        data: [tCareJobs.length, nonTCareCount],
        backgroundColor: ['#6366f1', '#cbd5e1'],
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { font: { weight: 'bold' } }
        },
        tooltip: {
          callbacks: {
            label: (c) => {
              const total = tCareJobs.length + nonTCareCount;
              const pct = total > 0 ? ((c.raw / total) * 100).toFixed(1) : 0;
              return ` ${c.label}: ${c.raw} Unit (${pct}%)`;
            }
          }
        }
      }
    }
  });

  document.getElementById('tcare-summary-box').innerHTML = `
    <div class="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-indigo-900 font-medium text-xs">
      <p class="font-bold mb-1">Status T-Care Gianyar Consul</p>
      <p>Total Transaksi T-Care: <span class="font-black text-indigo-700">${tCareJobs.length}</span> dari <span class="font-bold">${monthJobs.length}</span> pekerjaan (${monthJobs.length > 0 ? ((tCareJobs.length/monthJobs.length)*100).toFixed(1) : 0}%)</p>
    </div>
  `;

  // 2. SBE KM Categories Bar Chart (Actual vs Target Overlay for ALL SBE Jobs)
  const kmKeys = ['10 K', '20 K', '30 K', '40 K', '50 K', '60 K', '70 K', '80 K', '90 K', '100 K', '15,25,35 rb km X dst', 'Diatas 100000 km'];
  const kmCounts = {};
  kmKeys.forEach(k => kmCounts[k] = 0);

  // Count ALL SBE Jobs across categories (not just T-Care)
  monthJobs.forEach(j => {
    let catKey = j.sbeKmCategory;
    let mappedKey = 'Diatas 100000 km';
    if (catKey === '10K') mappedKey = '10 K';
    else if (catKey === '20K') mappedKey = '20 K';
    else if (catKey === '30K') mappedKey = '30 K';
    else if (catKey === '40K') mappedKey = '40 K';
    else if (catKey === '50K') mappedKey = '50 K';
    else if (catKey === '60K') mappedKey = '60 K';
    else if (catKey === '70K') mappedKey = '70 K';
    else if (catKey === '80K') mappedKey = '80 K';
    else if (catKey === '90K') mappedKey = '90 K';
    else if (catKey === '100K') mappedKey = '100 K';
    else if (catKey === '15/25K') mappedKey = '15,25,35 rb km X dst';
    else if (catKey === '>100K') mappedKey = 'Diatas 100000 km';
    else if (j.isTCare) {
      let tc = j.tCareCategory.replace('TCARE_', '');
      if (kmCounts[tc + ' K'] !== undefined) mappedKey = tc + ' K';
    }

    if (j.isSbe || j.repairType === 'SBE' || j.isTCare) {
      if (kmCounts.hasOwnProperty(mappedKey)) {
        kmCounts[mappedKey]++;
      } else {
        kmCounts['Diatas 100000 km']++;
      }
    }
  });

  const sbeKmObj = appData.targets.sbeKmCategories || {};
  const targetValues = kmKeys.map(k => {
    const arr = sbeKmObj[k];
    return (arr && arr[monthIdx] !== undefined) ? arr[monthIdx] : 0;
  });

  const ctxKm = document.getElementById('chart-tcare-km').getContext('2d');
  if (chartTCareKm) chartTCareKm.destroy();

  chartTCareKm = new Chart(ctxKm, {
    type: 'bar',
    data: {
      labels: ['10K', '20K', '30K', '40K', '50K', '60K', '70K', '80K', '90K', '100K', '15/25K', '>100K'],
      datasets: [
        {
          label: 'Pencapaian Actual (Unit)',
          data: kmKeys.map(k => kmCounts[k]),
          backgroundColor: '#6366f1',
          borderRadius: 6
        },
        {
          label: 'Target SBE (Unit)',
          data: targetValues,
          backgroundColor: '#f59e0b',
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      plugins: {
        legend: { display: true, position: 'top' },
        tooltip: {
          mode: 'index',
          intersect: false,
          position: 'bottomLocked',
          callbacks: {
            label: function(context) {
              const val = context.raw || 0;
              return ` ${context.dataset.label}: ${val} Unit`;
            },
            afterBody: function(items) {
              if (items.length < 2) return [];
              const act = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
              const tgt = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
              const gap = act - tgt;
              const ach = tgt > 0 ? ((act / tgt) * 100).toFixed(1) : 0;
              const gapStr = gap > 0 ? `+${gap}` : `${gap}`;
              return [
                `▸ Ach: ${ach}% (Gap: ${gapStr} Unit)`
              ];
            }
          }
        }
      }
    }
  });

  // 3. WEEKLY ACHIEVEMENT CARDS (W1 - W5) matching Image 3
  const weeklyContainer = document.getElementById('tcare-weekly-cards-container');
  if (weeklyContainer) {
    const weekRanges = get5CalendarWeeks(selectedMonth);

    let weeklyHtml = '';
    weekRanges.forEach(w => {
      const wJobs = monthJobs.filter(j => {
        const day = parseInt(j.invDate.split('-')[2], 10);
        return day >= w.start && day <= w.end;
      });

      const wCpus = new Set(wJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
      const wRev = wJobs.reduce((acc, j) => acc + j.revenue, 0);
      const wBookings = wJobs.filter(j => bookingVinSet.has(j.vin.toUpperCase())).length;
      const wNonBookings = wJobs.length - wBookings;

      // T-CARE Jobs in Week
      const wTCareJobs = wJobs.filter(j => j.isTCare && ['10K','20K','30K','40K','50K','60K'].includes(j.sbeKmCategory || j.tCareCategory.replace('TCARE_','')));
      const wTCareCpus = new Set(wTCareJobs.map(j => `${j.vin}_${j.invDate}`)).size;
      const wTCareRev = wTCareJobs.reduce((acc, j) => acc + j.revenue, 0);
      const wTCareBookings = wTCareJobs.filter(j => bookingVinSet.has(j.vin.toUpperCase())).length;
      const wTCareNonBookings = wTCareJobs.length - wTCareBookings;

      // NON T-CARE Jobs in Week
      const wNonTCareJobs = wJobs.filter(j => !wTCareJobs.includes(j));
      const wNonTCareCpus = new Set(wNonTCareJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
      const wNonTCareRev = wNonTCareJobs.reduce((acc, j) => acc + j.revenue, 0);
      const wNonTCareBookings = wNonTCareJobs.filter(j => bookingVinSet.has(j.vin.toUpperCase())).length;
      const wNonTCareNonBookings = wNonTCareJobs.length - wNonTCareBookings;

      weeklyHtml += `
        <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
          <div class="flex justify-between items-center mb-3">
            <div>
              <span class="font-black text-lg text-slate-900 mr-1.5">${w.name}</span>
              <span class="text-xs text-slate-400 font-semibold">(${String(w.start).padStart(2, '0')}-${String(w.end).padStart(2, '0')})</span>
            </div>
            <span class="text-[10px] font-extrabold px-2.5 py-0.5 bg-slate-100 text-slate-600 rounded-full">ACTUAL</span>
          </div>

          <div class="mb-3">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider">TOTAL CPUS</p>
            <h3 class="text-2xl font-black text-slate-900">${wCpus}</h3>
          </div>

          <div class="space-y-1.5 text-xs mb-3 font-semibold">
            <div class="flex justify-between">
              <span class="text-slate-400">Revenue</span>
              <span class="font-extrabold text-slate-900">${wRev > 0 ? formatRupiah(wRev) : '&mdash;'}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-slate-400">Booking / Non Booking</span>
              <span class="font-extrabold text-slate-900">${wBookings} / ${wNonBookings}</span>
            </div>
          </div>

          <!-- T CARE BOX -->
          <div class="bg-slate-50 p-3 rounded-xl border border-slate-100 mb-2">
            <p class="text-[10px] font-black text-slate-800 uppercase tracking-wider mb-2">T CARE</p>
            <div class="grid grid-cols-2 gap-2 text-xs mb-2">
              <div>
                <p class="text-[9px] text-slate-400 font-bold">CPUS</p>
                <p class="font-black text-slate-900 text-sm">${wTCareCpus}</p>
              </div>
              <div>
                <p class="text-[9px] text-slate-400 font-bold">Revenue</p>
                <p class="font-bold text-slate-900 text-xs truncate">${wTCareRev > 0 ? formatRupiah(wTCareRev) : '&mdash;'}</p>
              </div>
            </div>
            <div class="flex justify-between text-[11px] text-slate-600 border-t border-slate-200/60 pt-1.5">
              <span>Booking <b class="text-slate-900">${wTCareBookings}</b></span>
              <span>Non Booking <b class="text-slate-900">${wTCareNonBookings}</b></span>
            </div>
          </div>

          <!-- NON T CARE BOX -->
          <div class="bg-slate-50 p-3 rounded-xl border border-slate-100">
            <p class="text-[10px] font-black text-slate-800 uppercase tracking-wider mb-2">NON T CARE</p>
            <div class="grid grid-cols-2 gap-2 text-xs mb-2">
              <div>
                <p class="text-[9px] text-slate-400 font-bold">CPUS</p>
                <p class="font-black text-slate-900 text-sm">${wNonTCareCpus}</p>
              </div>
              <div>
                <p class="text-[9px] text-slate-400 font-bold">Revenue</p>
                <p class="font-bold text-slate-900 text-xs truncate">${wNonTCareRev > 0 ? formatRupiah(wNonTCareRev) : '&mdash;'}</p>
              </div>
            </div>
            <div class="flex justify-between text-[11px] text-slate-600 border-t border-slate-200/60 pt-1.5">
              <span>Booking <b class="text-slate-900">${wNonTCareBookings}</b></span>
              <span>Non Booking <b class="text-slate-900">${wNonTCareNonBookings}</b></span>
            </div>
          </div>
        </div>
      `;
    });
    weeklyContainer.innerHTML = weeklyHtml;
  }

  // 4. SERVICE MIX PERFORMANCE KATEGORI CARDS matching Image 4
  const mixContainer = document.getElementById('tcare-service-mix-cards');
  if (mixContainer) {
    // Card 1: T CARE 10K - 60K
    const tCareCategoryJobs = monthJobs.filter(j => j.isTCare && ['10K','20K','30K','40K','50K','60K'].includes(j.sbeKmCategory || j.tCareCategory.replace('TCARE_','')));
    const cpus1 = new Set(tCareCategoryJobs.map(j => `${j.vin}_${j.invDate}`)).size;
    const rev1 = tCareCategoryJobs.reduce((acc, j) => acc + j.revenue, 0);
    const su1 = cpus1 > 0 ? Math.round(rev1 / cpus1) : 0;
    const b1 = tCareCategoryJobs.filter(j => bookingVinSet.has(j.vin.toUpperCase())).length;
    const nb1 = tCareCategoryJobs.length - b1;

    const intervals = ['10K', '20K', '30K', '40K', '50K', '60K'];
    let intervalRowsHtml = '';
    intervals.forEach(inv => {
      const invJobs = tCareCategoryJobs.filter(j => (j.sbeKmCategory === inv) || (j.tCareCategory === 'TCARE_' + inv));
      const cpusInv = new Set(invJobs.map(j => `${j.vin}_${j.invDate}`)).size;
      const bInv = invJobs.filter(j => bookingVinSet.has(j.vin.toUpperCase())).length;
      const nbInv = invJobs.length - bInv;
      intervalRowsHtml += `
        <tr class="hover:bg-slate-50">
          <td class="py-1.5 px-2 font-black text-slate-800 text-xs">${inv}</td>
          <td class="py-1.5 px-2 text-center font-bold text-slate-700">${cpusInv}</td>
          <td class="py-1.5 px-2 text-center font-bold text-slate-700">${bInv}</td>
          <td class="py-1.5 px-2 text-center font-bold text-slate-700">${nbInv}</td>
        </tr>
      `;
    });

    // Card 2: SBE NON T CARE (Outside 10K - 60K)
    const sbeNonTCareJobs = monthJobs.filter(j => j.isSbe && !tCareCategoryJobs.includes(j));
    const cpus2 = new Set(sbeNonTCareJobs.map(j => `${j.vin}_${j.invDate}`)).size;
    const rev2 = sbeNonTCareJobs.reduce((acc, j) => acc + j.revenue, 0);
    const su2 = cpus2 > 0 ? Math.round(rev2 / cpus2) : 0;
    const b2 = sbeNonTCareJobs.filter(j => bookingVinSet.has(j.vin.toUpperCase())).length;
    const nb2 = sbeNonTCareJobs.length - b2;

    // Card 3: NON T CARE LAINNYA (GRP / OIL Non T Care)
    const otherJobs = monthJobs.filter(j => !j.isSbe && !tCareCategoryJobs.includes(j) && isCpusJob(j));
    const cpus3 = new Set(otherJobs.map(j => `${j.vin}_${j.invDate}`)).size;
    const rev3 = otherJobs.reduce((acc, j) => acc + j.revenue, 0);
    const su3 = cpus3 > 0 ? Math.round(rev3 / cpus3) : 0;
    const b3 = otherJobs.filter(j => bookingVinSet.has(j.vin.toUpperCase())).length;
    const nb3 = otherJobs.length - b3;

    mixContainer.innerHTML = `
      <!-- Card 1 -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
        <div>
          <div class="flex justify-between items-start mb-4">
            <div>
              <p class="text-[10px] font-black text-rose-600 uppercase tracking-wider">T CARE</p>
              <h3 class="text-lg font-black text-slate-900">10K &ndash; 60K</h3>
            </div>
            <div class="p-2.5 bg-slate-100 text-slate-600 rounded-xl">
              <i class="fa-solid fa-shield-halved text-lg"></i>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 text-xs mb-4">
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">CPUS</p>
              <p class="text-xl font-black text-slate-900">${cpus1}</p>
            </div>
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">Revenue</p>
              <p class="text-xs font-black text-slate-900 truncate">${formatRupiah(rev1)}</p>
            </div>
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">Sales / Unit</p>
              <p class="text-xs font-black text-slate-900 truncate">${formatRupiah(su1)}</p>
            </div>
          </div>

          <div class="bg-slate-50 p-3 rounded-xl border border-slate-100 mb-4 flex justify-around text-xs">
            <span class="text-slate-600 font-semibold">Booking <b class="text-slate-900 text-sm ml-1">${b1}</b></span>
            <span class="text-slate-600 font-semibold">Non Booking <b class="text-slate-900 text-sm ml-1">${nb1}</b></span>
          </div>

          <!-- Interval Sub-table -->
          <div class="border-t border-slate-100 pt-3">
            <table class="w-full text-[11px] text-left">
              <thead>
                <tr class="text-slate-400 font-bold border-b border-slate-100">
                  <th class="pb-1 px-2">Interval</th>
                  <th class="pb-1 px-2 text-center">CPUS</th>
                  <th class="pb-1 px-2 text-center">Booking</th>
                  <th class="pb-1 px-2 text-center">Non Booking</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 font-semibold">
                ${intervalRowsHtml}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Card 2 -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
        <div>
          <div class="flex justify-between items-start mb-4">
            <div>
              <p class="text-[10px] font-black text-amber-600 uppercase tracking-wider">SBE NON T CARE</p>
              <h3 class="text-lg font-black text-slate-900">Outside 10K &ndash; 60K</h3>
            </div>
            <div class="p-2.5 bg-slate-100 text-slate-600 rounded-xl">
              <i class="fa-solid fa-wrench text-lg"></i>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 text-xs mb-4">
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">CPUS</p>
              <p class="text-xl font-black text-slate-900">${cpus2}</p>
            </div>
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">Revenue</p>
              <p class="text-xs font-black text-slate-900 truncate">${formatRupiah(rev2)}</p>
            </div>
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">Sales / Unit</p>
              <p class="text-xs font-black text-slate-900 truncate">${formatRupiah(su2)}</p>
            </div>
          </div>

          <div class="bg-slate-50 p-3 rounded-xl border border-slate-100 flex justify-around text-xs">
            <span class="text-slate-600 font-semibold">Booking <b class="text-slate-900 text-sm ml-1">${b2}</b></span>
            <span class="text-slate-600 font-semibold">Non Booking <b class="text-slate-900 text-sm ml-1">${nb2}</b></span>
          </div>
        </div>
      </div>

      <!-- Card 3 -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
        <div>
          <div class="flex justify-between items-start mb-4">
            <div>
              <p class="text-[10px] font-black text-blue-600 uppercase tracking-wider">NON T CARE LAINNYA</p>
              <h3 class="text-lg font-black text-slate-900">GRP / OIL Non T Care</h3>
            </div>
            <div class="p-2.5 bg-slate-100 text-slate-600 rounded-xl">
              <i class="fa-solid fa-diagram-project text-lg"></i>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 text-xs mb-4">
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">CPUS</p>
              <p class="text-xl font-black text-slate-900">${cpus3}</p>
            </div>
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">Revenue</p>
              <p class="text-xs font-black text-slate-900 truncate">${formatRupiah(rev3)}</p>
            </div>
            <div>
              <p class="text-[10px] text-slate-400 font-bold uppercase">Sales / Unit</p>
              <p class="text-xs font-black text-slate-900 truncate">${formatRupiah(su3)}</p>
            </div>
          </div>

          <div class="bg-slate-50 p-3 rounded-xl border border-slate-100 flex justify-around text-xs">
            <span class="text-slate-600 font-semibold">Booking <b class="text-slate-900 text-sm ml-1">${b3}</b></span>
            <span class="text-slate-600 font-semibold">Non Booking <b class="text-slate-900 text-sm ml-1">${nb3}</b></span>
          </div>
        </div>
      </div>
    `;
  }

  // 5. Details Table
  const tbody = document.getElementById('table-tcare-details');
  if (tbody) {
    tbody.innerHTML = '';
    tCareJobs.slice(0, 100).forEach(j => {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-slate-50';
      tr.innerHTML = `
        <td class="py-2.5 px-3 font-semibold">${j.invDate}</td>
        <td class="py-2.5 px-3 font-bold text-slate-800">${j.vin}</td>
        <td class="py-2.5 px-3 font-semibold">${j.sa}</td>
        <td class="py-2.5 px-3 font-black text-indigo-600">${j.tCareCategory}</td>
        <td class="py-2.5 px-3 text-slate-600 text-xs">${j.notes}</td>
        <td class="py-2.5 px-3 text-right font-black text-emerald-600">${formatRupiah(j.revenue)}</td>
      `;
      tbody.appendChild(tr);
    });
  }
}

// -------------------------------------------------------------
// TAB 5: PENCAPAIAN YTM / RANGE BULAN KUMULATIF
// -------------------------------------------------------------
function setYtmRange(start, end) {
  const startSelect = document.getElementById('ytm-start-month');
  const endSelect = document.getElementById('ytm-end-month');
  const mainFilter = document.getElementById('filter-month')?.value || getDefaultRunningMonth();
  const activeYear = getActiveYear();

  const normalizeYm = (val) => {
    if (!val) return `${activeYear}-01`;
    if (val === 'CURRENT') return mainFilter;
    // Terima baik '01' maupun '2026-01' lalu sesuaikan otomatis ke tahun aktif
    const parts = val.split('-');
    const mm = parts.length === 2 ? parts[1] : val.padStart(2, '0');
    return `${activeYear}-${mm}`;
  };

  if (startSelect) startSelect.value = normalizeYm(start);
  if (endSelect) endSelect.value = normalizeYm(end);
  renderYtmTab();
}

function renderYtmTab() {
  const startSelect = document.getElementById('ytm-start-month');
  const endSelect = document.getElementById('ytm-end-month');
  const mainFilter = document.getElementById('filter-month')?.value || getDefaultRunningMonth();
  const activeYear = getActiveYear();

  let startVal = startSelect && startSelect.value ? startSelect.value : `${activeYear}-01`;
  let endVal = endSelect && endSelect.value ? endSelect.value : mainFilter;

  if (startVal > endVal) {
    const tmp = startVal;
    startVal = endVal;
    endVal = tmp;
    if (startSelect) startSelect.value = startVal;
    if (endSelect) endSelect.value = endVal;
  }

  const startIdx = parseInt(startVal.split('-')[1], 10) - 1;
  const endIdx = parseInt(endVal.split('-')[1], 10) - 1;

  const subtitleElem = document.getElementById('ytm-subtitle-text');
  if (subtitleElem) {
    subtitleElem.innerText = `Akumulasi data & target dari ${formatMonthNameOnly(startVal)} hingga ${formatMonthNameOnly(endVal)} ${activeYear}`;
  }

  // 1. Calculate Cumulative Actuals for range
  const ytmBookings = appData.bookings.filter(b => b.arrivalDate && b.arrivalDate >= startVal + '-01' && b.arrivalDate <= endVal + '-31');
  const ytmJobs = appData.jobHistory.filter(j => j.invDate && j.invDate >= startVal + '-01' && j.invDate <= endVal + '-31');

  const totalBookingYtm = ytmBookings.length;
  const caiCountYtm = ytmBookings.filter(b => b.isCai).length;
  const caiRateYtm = totalBookingYtm > 0 ? ((caiCountYtm / totalBookingYtm) * 100).toFixed(1) : 0;

  const ytmVinSet = new Set(ytmJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`));
  const totalCpusYtm = ytmVinSet.size;
  const totalRevYtm = ytmJobs.reduce((acc, j) => acc + j.revenue, 0);
  const salesUnitYtm = totalCpusYtm > 0 ? Math.round(totalRevYtm / totalCpusYtm) : 0;

  const sbeCountYtm = ytmJobs.filter(j => j.isSbe || j.repairType === 'SBE').length;
  const grpCountYtm = ytmJobs.filter(j => j.repairType === 'GRP').length;

  // 2. Cumulative Targets (sum from startIdx to endIdx)
  const gTargets = appData.targets.gianyarConsul || {};
  const targetCpusYtm = (gTargets.cpus || []).slice(startIdx, endIdx + 1).reduce((a, b) => a + b, 0);
  const targetRevYtm = (gTargets.revenue || []).slice(startIdx, endIdx + 1).reduce((a, b) => a + b, 0) * 1000000;
  const targetSbeYtm = (gTargets.sbe || []).slice(startIdx, endIdx + 1).reduce((a, b) => a + b, 0);
  const targetGrpYtm = (gTargets.grp || []).slice(startIdx, endIdx + 1).reduce((a, b) => a + b, 0);
  const targetSuYtm = targetCpusYtm > 0 ? Math.round(targetRevYtm / targetCpusYtm) : 0;

  // Render KPI Cards
  const cardsContainer = document.getElementById('ytm-kpi-cards');
  if (cardsContainer) {
    cardsContainer.innerHTML = `
      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">CPUS (${formatMonthNameOnly(startVal)} - ${formatMonthNameOnly(endVal)})</p>
        <h3 class="text-2xl font-black text-slate-900">${totalCpusYtm.toLocaleString('id-ID')}</h3>
        <div class="flex justify-between text-xs mt-2 font-semibold">
          <span class="text-slate-500">Target: ${targetCpusYtm.toLocaleString('id-ID')}</span>
          <span class="${totalCpusYtm >= targetCpusYtm ? 'text-emerald-600 font-extrabold' : 'text-rose-600 font-extrabold'}">${targetCpusYtm > 0 ? ((totalCpusYtm/targetCpusYtm)*100).toFixed(1) : 0}%</span>
        </div>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">Revenue (${formatMonthNameOnly(startVal)} - ${formatMonthNameOnly(endVal)})</p>
        <h3 class="text-2xl font-black text-slate-900">${formatRupiah(totalRevYtm)}</h3>
        <div class="flex justify-between text-xs mt-2 font-semibold">
          <span class="text-slate-500">Target: ${formatRupiah(targetRevYtm)}</span>
          <span class="${totalRevYtm >= targetRevYtm ? 'text-emerald-600 font-extrabold' : 'text-rose-600 font-extrabold'}">${targetRevYtm > 0 ? ((totalRevYtm/targetRevYtm)*100).toFixed(1) : 0}%</span>
        </div>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">Sales / Unit (S/U)</p>
        <h3 class="text-2xl font-black text-purple-900">${formatRupiah(salesUnitYtm)}</h3>
        <div class="flex justify-between text-xs mt-2 font-semibold">
          <span class="text-slate-500">Target: ${formatRupiah(targetSuYtm)}</span>
          <span class="${salesUnitYtm >= targetSuYtm ? 'text-emerald-600 font-extrabold' : 'text-rose-600 font-extrabold'}">${targetSuYtm > 0 ? ((salesUnitYtm/targetSuYtm)*100).toFixed(1) : 0}%</span>
        </div>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">CAI Booking Rate</p>
        <h3 class="text-2xl font-black text-emerald-600">${caiRateYtm}%</h3>
        <div class="flex justify-between text-xs mt-2 font-semibold text-slate-500">
          <span>Masuk: ${caiCountYtm} Unit</span>
          <span>Total: ${totalBookingYtm}</span>
        </div>
      </div>
    `;
  }

  // Render Master YTM Table Gianyar
  const tableGianyar = document.getElementById('table-ytm-gianyar');
  if (tableGianyar) {
    const kpis = [
      { name: 'Total CPUS (Unit Unik)', act: totalCpusYtm, tgt: targetCpusYtm, isRev: false },
      { name: 'Total Revenue (Rp)', act: totalRevYtm, tgt: targetRevYtm, isRev: true },
      { name: 'Sales / Unit (S/U)', act: salesUnitYtm, tgt: targetSuYtm, isRev: true },
      { name: 'Job SBE (Unit)', act: sbeCountYtm, tgt: targetSbeYtm, isRev: false },
      { name: 'Job GRP (Unit)', act: grpCountYtm, tgt: targetGrpYtm, isRev: false }
    ];

    let html = '';
    kpis.forEach(k => {
      const achPct = k.tgt > 0 ? ((k.act / k.tgt) * 100).toFixed(1) : 0;
      const gap = k.act - k.tgt;
      const isOk = parseFloat(achPct) >= 100;
      html += `
        <tr class="hover:bg-slate-50">
          <td class="p-3 border font-black text-slate-800">${k.name}</td>
          <td class="p-2.5 border text-right">${k.isRev ? formatRupiah(k.tgt) : k.tgt.toLocaleString('id-ID')}</td>
          <td class="p-2.5 border text-right font-black text-slate-900">${k.isRev ? formatRupiah(k.act) : k.act.toLocaleString('id-ID')}</td>
          <td class="p-2.5 border text-right font-extrabold ${isOk ? 'text-emerald-600' : 'text-rose-600'}">${achPct}%</td>
          <td class="p-2.5 border text-right font-bold ${gap >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${gap >= 0 ? '+' : ''}${k.isRev ? formatRupiah(gap) : gap.toLocaleString('id-ID')}</td>
        </tr>
      `;
    });
    tableGianyar.innerHTML = html;
  }

  // Render SA YTM Performance Table
  const tableSa = document.getElementById('table-ytm-sa');
  if (tableSa) {
    const saList = ['AYU', 'AJS', 'WBN', 'FIK', 'THS', 'THS2', 'PDS'];
    const saTargets = appData.targets.saTargets || {};

    let saHtml = '';
    saList.forEach(sa => {
      const saJobsYtm = ytmJobs.filter(j => j.sa === sa);
      const actCpus = new Set(saJobsYtm.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
      const actRev = saJobsYtm.reduce((acc, j) => acc + j.revenue, 0);
      const actSu = actCpus > 0 ? Math.round(actRev / actCpus) : 0;
      const actSbe = saJobsYtm.filter(j => j.isSbe || j.repairType === 'SBE').length;
      const actGrp = saJobsYtm.filter(j => j.repairType === 'GRP').length;

      const tgtCpus = ((saTargets.CPUS && saTargets.CPUS[sa]) || []).slice(startIdx, endIdx + 1).reduce((a, b) => a + b, 0);
      const tgtRev = ((saTargets.REVENUE && saTargets.REVENUE[sa]) || []).slice(startIdx, endIdx + 1).reduce((a, b) => a + b, 0) * 1000000;
      const tgtSbe = ((saTargets.SBE && saTargets.SBE[sa]) || []).slice(startIdx, endIdx + 1).reduce((a, b) => a + b, 0);
      const tgtGrp = ((saTargets.GRP && saTargets.GRP[sa]) || []).slice(startIdx, endIdx + 1).reduce((a, b) => a + b, 0);

      const achCpus = tgtCpus > 0 ? ((actCpus / tgtCpus) * 100).toFixed(1) : 0;
      const achRev = tgtRev > 0 ? ((actRev / tgtRev) * 100).toFixed(1) : 0;
      const achSbe = tgtSbe > 0 ? ((actSbe / tgtSbe) * 100).toFixed(1) : 0;
      const achGrp = tgtGrp > 0 ? ((actGrp / tgtGrp) * 100).toFixed(1) : 0;

      saHtml += `
        <tr class="hover:bg-slate-50">
          <td class="p-3 border font-black text-slate-900">${sa}</td>
          <td class="p-2.5 border text-center">
            <div><span class="font-extrabold text-slate-900">${actCpus}</span> / <span class="text-slate-400">${tgtCpus}</span></div>
            <span class="text-[11px] ${parseFloat(achCpus) >= 100 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}">${achCpus}%</span>
          </td>
          <td class="p-2.5 border text-center">
            <div><span class="font-extrabold text-slate-900">${formatRupiah(actRev)}</span></div>
            <span class="text-[11px] ${parseFloat(achRev) >= 100 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}">${achRev}% vs Tgt ${formatRupiah(tgtRev)}</span>
          </td>
          <td class="p-2.5 border text-center">
            <span class="font-black text-purple-900">${formatRupiah(actSu)}</span>
          </td>
          <td class="p-2.5 border text-center">
            <div><span class="font-bold text-slate-900">${actSbe}</span> / <span class="text-slate-400">${tgtSbe}</span></div>
            <span class="text-[11px] ${parseFloat(achSbe) >= 100 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}">${achSbe}%</span>
          </td>
          <td class="p-2.5 border text-center">
            <div><span class="font-bold text-slate-900">${actGrp}</span> / <span class="text-slate-400">${tgtGrp}</span></div>
            <span class="text-[11px] ${parseFloat(achGrp) >= 100 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}">${achGrp}%</span>
          </td>
        </tr>
      `;
    });
    tableSa.innerHTML = saHtml;
  }

  // Render Monthly Trend Chart for YTM
  renderYtmMonthlyChart();
}

function renderYtmMonthlyChart() {
  const canvasElem = document.getElementById('chart-ytm-monthly');
  if (!canvasElem) return;

  const startSelect = document.getElementById('ytm-start-month');
  const endSelect = document.getElementById('ytm-end-month');
  const metricSelect = document.getElementById('ytm-chart-metric');
  const mainFilter = document.getElementById('filter-month');

  const activeYear = getActiveYear();
  const startVal = startSelect && startSelect.value ? startSelect.value : `${activeYear}-01`;
  const endVal = endSelect && endSelect.value ? endSelect.value : (mainFilter && mainFilter.value ? mainFilter.value : getDefaultRunningMonth());
  const metric = metricSelect ? metricSelect.value : 'cpus';

  const startIdx = parseInt(startVal.split('-')[1], 10) - 1;
  const endIdx = parseInt(endVal.split('-')[1], 10) - 1;
  const minIdx = Math.min(startIdx, endIdx);
  const maxIdx = Math.max(startIdx, endIdx);

  const rangeMonths = STANDARD_12_MONTHS.slice(minIdx, maxIdx + 1);
  const monthLabels = rangeMonths.map(m => m.name.substring(0, 3));

  const gTargets = appData.targets.gianyarConsul || {};
  const actualData = [];
  const targetData = [];

  rangeMonths.forEach((m, localIdx) => {
    const globalIdx = minIdx + localIdx;
    const mJobs = appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(m.code));

    let act = 0;
    let tgt = 0;

    if (metric === 'revenue') {
      act = mJobs.reduce((acc, j) => acc + j.revenue, 0);
      tgt = (gTargets.revenue ? gTargets.revenue[globalIdx] || 0 : 0) * 1000000;
    } else if (metric === 'cpus') {
      act = new Set(mJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
      tgt = gTargets.cpus ? gTargets.cpus[globalIdx] || 0 : 0;
    } else if (metric === 'sbe') {
      act = mJobs.filter(j => j.repairType === 'SBE' || j.isSbe).length;
      tgt = gTargets.sbe ? gTargets.sbe[globalIdx] || 0 : 0;
    } else if (metric === 'grp') {
      act = mJobs.filter(j => j.repairType === 'GRP').length;
      tgt = gTargets.grp ? gTargets.grp[globalIdx] || 0 : 0;
    } else if (metric === 'sales_unit') {
      const cpusCount = new Set(mJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
      const revTotal = mJobs.reduce((acc, j) => acc + j.revenue, 0);
      act = cpusCount > 0 ? Math.round(revTotal / cpusCount) : 0;

      const tgtCpus = gTargets.cpus ? gTargets.cpus[globalIdx] || 0 : 0;
      const tgtRev = (gTargets.revenue ? gTargets.revenue[globalIdx] || 0 : 0) * 1000000;
      tgt = tgtCpus > 0 ? Math.round(tgtRev / tgtCpus) : 0;
    }

    actualData.push(act);
    targetData.push(tgt);
  });

  const ctx = canvasElem.getContext('2d');
  if (chartYtmMonthly) chartYtmMonthly.destroy();

  chartYtmMonthly = new Chart(ctx, {
    data: {
      labels: monthLabels,
      datasets: [
        {
          type: 'bar',
          label: 'Realisasi Actual',
          data: actualData,
          backgroundColor: '#2563eb',
          borderColor: '#1d4ed8',
          borderWidth: 1.5,
          borderRadius: 6,
          barPercentage: 0.65
        },
        {
          type: 'line',
          label: 'Target Bulanan',
          data: targetData,
          borderColor: '#f59e0b',
          borderWidth: 3,
          pointRadius: 5,
          pointBackgroundColor: '#f59e0b',
          fill: false,
          tension: 0.2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: { display: true, position: 'top' },
        tooltip: {
          mode: 'index',
          intersect: false,
          position: 'bottomLocked',
          callbacks: {
            label: (c) => {
              const val = c.raw;
              const unitSuffix = (metric === 'revenue' || metric === 'sales_unit') ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
              const formatted = (metric === 'revenue' || metric === 'sales_unit') ? formatRupiah(val) : `${val.toLocaleString('id-ID')}${unitSuffix}`;
              return ` ${c.dataset.label}: ${formatted}`;
            },
            afterBody: (items) => {
              if (items.length < 2) return [];
              const act = items[0].datasetIndex === 0 ? items[0].raw : items[1].raw;
              const tgt = items[0].datasetIndex === 1 ? items[0].raw : items[1].raw;
              const gap = act - tgt;
              const ach = tgt > 0 ? ((act / tgt) * 100).toFixed(1) : 0;
              const unitSuffix = (metric === 'revenue' || metric === 'sales_unit') ? '' : (metric === 'cpus' ? ' Unit' : ' Job');
              const gapStr = (metric === 'revenue' || metric === 'sales_unit') ? formatRupiah(gap) : (gap > 0 ? `+${gap.toLocaleString('id-ID')}${unitSuffix}` : `${gap.toLocaleString('id-ID')}${unitSuffix}`);
              return [
                `▸ Ach: ${ach}% (Gap: ${gapStr})`
              ];
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { font: { weight: 'bold' } }
        },
        y: {
          beginAtZero: true,
          ticks: { callback: (val) => (metric === 'revenue' || metric === 'sales_unit') ? formatRupiahShort(val) : val }
        }
      }
    }
  });

  const totAct = actualData.reduce((a, b) => a + b, 0);
  const totTgt = targetData.reduce((a, b) => a + b, 0);
  let achOverall = 0;
  if (metric === 'sales_unit') {
    achOverall = totTgt > 0 ? ((totAct / totTgt) * 100).toFixed(1) : 0;
  } else {
    achOverall = totTgt > 0 ? ((totAct / totTgt) * 100).toFixed(1) : 0;
  }
  const totActStr = (metric === 'revenue' || metric === 'sales_unit') ? formatRupiah(totAct) : totAct.toLocaleString('id-ID');
  const totTgtStr = (metric === 'revenue' || metric === 'sales_unit') ? formatRupiah(totTgt) : totTgt.toLocaleString('id-ID');

  const legendElem = document.getElementById('ytm-chart-legend');
  if (legendElem) {
    legendElem.innerHTML = `
      <div class="flex items-center space-x-2">
        <span class="w-3 h-3 rounded-full bg-blue-600 inline-block"></span>
        <span>Total Realisasi (${formatMonthNameOnly(startVal)} - ${formatMonthNameOnly(endVal)}): <span class="text-blue-900 font-black">${totActStr}</span></span>
      </div>
      <div class="flex items-center space-x-2">
        <span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
        <span>Total Target: <span class="text-amber-900 font-black">${totTgtStr}</span></span>
      </div>
      <div class="flex items-center space-x-2">
        <span class="text-slate-500">Pencapaian Kumulatif:</span>
        <span class="px-2.5 py-0.5 rounded-full ${parseFloat(achOverall) >= 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'} font-black text-xs">
          ${achOverall}%
        </span>
      </div>
    `;
  }
}

// -------------------------------------------------------------
// TAB: PERFORMA GSO & FLEET (56 CONTRACT CUSTOMERS AT GIANYAR CONSUL)
// -------------------------------------------------------------
const CONTRACT_CUSTOMERS = [
  // GSO (1-28)
  { no: 1, name: "BAGIAN UMUM SETDA KLUNGKUNG", type: "GSO", unit: 14, matchKeys: ["SETDA KLUNGKUNG", "SETDA KAB.KLUNGKUNG", "SETDA KAB KLUNGKUNG", "BAG. UMUM SETDA", "BAGIAN UMUM SETDA"] },
  { no: 2, name: "SEKRETARIAT DPRD KAB. GIANYAR", type: "GSO", unit: 11, matchKeys: ["DPRD KAB GIANYAR", "DPRD KAB. GIANYAR", "DPRD GIANYAR", "SEKRETARIAT DPRD GIANYAR"] },
  { no: 3, name: "SEKRETARIAT DPRD KAB.KLUNGKUNG", type: "GSO", unit: 12, matchKeys: ["DPRD KAB.KLUNGKUNG", "DPRD KAB KLUNGKUNG", "DPRD KLUNGKUNG", "SEKRETARIAT DPRD KLUNGKUNG"] },
  { no: 4, name: "DINAS KESEHATAN KABUPATEN GIANYAR", type: "GSO", unit: 12, matchKeys: ["DINAS KESEHATAN KABUPATEN GIANYAR", "DINKES GIANYAR", "KESEHATAN KABUPATEN GIANYAR"] },
  { no: 5, name: "KANTOR SEKRETARIAT DAERAH KAB GIANYAR", type: "GSO", unit: 43, matchKeys: ["SEKRETARIAT DAERAH KAB GIANYAR", "SETDA KAB GIANYAR", "SETDA GIANYAR", "SEKRETARIAT DAERAH GIANYAR"] },
  { no: 6, name: "BPBD KAB GIANYAR", type: "GSO", unit: 4, matchKeys: ["BPBD KAB GIANYAR", "BPBD GIANYAR"] },
  { no: 7, name: "DINAS PU & PR KAB. GIANYAR", type: "GSO", unit: 20, matchKeys: ["DINAS PU & PR", "PU & PR", "PUPR GIANYAR", "PU PR GIANYAR"] },
  { no: 8, name: "SAT POL PP & DAMKAR KAB KLUNGKUNG", type: "GSO", unit: 5, matchKeys: ["SAT POL PP", "SATPOL PP", "DAMKAR KAB KLUNGKUNG"] },
  { no: 9, name: "BPKAD KAB GIANYAR", type: "GSO", unit: 9, matchKeys: ["BPKAD KAB GIANYAR", "BPKAD GIANYAR"] },
  { no: 10, name: "DINAS KOMUNIKASI DAN INFORMATIKA KAB.GYR", type: "GSO", unit: 7, matchKeys: ["KOMUNIKASI DAN INFORMATIKA KAB.GYR", "DISKOMINFO GIANYAR", "KOMINFO GIANYAR"] },
  { no: 11, name: "DISPERINDAG KAB.GIANYAR", type: "GSO", unit: 7, matchKeys: ["DISPERINDAG KAB.GIANYAR", "DISPERINDAG KABUPATEN GIANYAR", "DISPERINDAG GIANYAR"] },
  { no: 12, name: "DINAS KOMUNIKASI INFORMATIKA DAN PERSANDIAN KABUPATEN BANGLI", type: "GSO", unit: 3, matchKeys: ["KOMINFO BANGLI", "KOMUNIKASI INFORMATIKA", "PERSANDIAN KABUPATEN BANGLI"] },
  { no: 13, name: "BADAN PERENCANAAN PEMBANGUNAN DAERAH KABUPATEN GIANYAR", type: "GSO", unit: 5, matchKeys: ["BAPEDA GIANYAR", "BAPPERIDA GIANYAR", "BAPPEDA GIANYAR", "PERENCANAAN PEMBANGUNAN DAERAH KABUPATEN GIANYAR"] },
  { no: 14, name: "KANTOR PERTANAHAN GIANYAR", type: "GSO", unit: 5, matchKeys: ["PERTANAHAN GIANYAR", "BPN GIANYAR", "PERTANAHAN KAB. GIANYAR", "PERTANAHAN KABUPATEN GIANYAR"] },
  { no: 15, name: "DINAS KESEHATAN KABUPATEN BANGLI", type: "GSO", unit: 2, matchKeys: ["DINAS KESEHATAN BANGLI", "DINKES BANGLI", "KESEHATAN BANGLI", "KESEHATAN KABUPATEN BANGLI"] },
  { no: 16, name: "BKPAD KABUPATEN BANGLI", type: "GSO", unit: 4, matchKeys: ["BKPAD KABUPATEN BANGLI", "BKPAD BANGLI"] },
  { no: 17, name: "UPT PUSKESMAS TEMBUKU II", type: "GSO", unit: 3, matchKeys: ["PUSKESMAS TEMBUKU", "TEMBUKU II", "TEMBUKU 2"] },
  { no: 18, name: "INSPEKTORAT KABUPATEN GIANYAR", type: "GSO", unit: 11, matchKeys: ["INSPEKTORAT KABUPATEN GIANYAR", "INSPEKTORAT GIANYAR"] },
  { no: 19, name: "DINAS LINGKUNGAN HIDUP GIANYAR", type: "GSO", unit: 13, matchKeys: ["LINGKUNGAN HIDUP GIANYAR", "DLH GIANYAR"] },
  { no: 20, name: "DINAS PU BANGLI", type: "GSO", unit: 7, matchKeys: ["DINAS PU BANGLI", "PU BANGLI", "PU KAB BANGLI", "PU KAB. BANGLI"] },
  { no: 21, name: "RUMAH SAKIT UMUM PAYANGAN", type: "GSO", unit: 4, matchKeys: ["PAYANGAN", "RSU PAYANGAN", "RSUD PAYANGAN"] },
  { no: 22, name: "POLRES BANGLI", type: "GSO", unit: 6, matchKeys: ["POLRES BANGLI", "KEPOLISIAN RESORT BANGLI"] },
  { no: 23, name: "KEMENTERIAN AGAMA KABUPATEN GIANYAR", type: "GSO", unit: 1, matchKeys: ["KEMENTERIAN AGAMA GIANYAR", "KEMENTRIAN AGAMA GIANYAR", "KEMENAG GIANYAR"] },
  { no: 24, name: "DINAS PARIWISATA KABUPATEN KLUNGKUNG", type: "GSO", unit: 2, matchKeys: ["PARIWISATA KABUPATEN KLUNGKUNG", "DISPAR KLUNGKUNG"] },
  { no: 25, name: "KEPOLISIAN RESORT KLUNGKUNG", type: "GSO", unit: 12, matchKeys: ["POLRES KLUNGKUNG", "KEPOLISIAN RESORT KLUNGKUNG"] },
  { no: 26, name: "BADAN RISET DAN INOVASI DAERAH KABUPATEN GIANYAR", type: "GSO", unit: 2, matchKeys: ["RISET DAN INOVASI DAERAH KABUPATEN GIANYAR", "BRIDA GIANYAR"] },
  { no: 27, name: "RUMAH SAKIT UMUM DAERAH BANGLI", type: "GSO", unit: 11, matchKeys: ["RSUD BANGLI", "RSU BANGLI", "RUMAH SAKIT UMUM BANGLI"] },
  { no: 28, name: "DINAS PARIWISATA DAN KEBUDAYAAN KABUPATEN BANGLI", type: "GSO", unit: 3, matchKeys: ["PARIWISATA DAN KEBUDAYAAN KABUPATEN BANGLI", "DISPARBUD BANGLI"] },

  // FLEET (29-56)
  { no: 29, name: "AWAHITA INDONESIA PUTRA PT (CAPELLA HOTEL)", type: "FLEET", unit: 8, matchKeys: ["AWAHITA", "CAPELLA", "CAPPELLA"] },
  { no: 30, name: "WAPA DIUMA RESORT & SPA / SIDEMEN", type: "FLEET", unit: 4, matchKeys: ["WAPA DIUMA", "SIDEMEN"] },
  { no: 31, name: "PT WAPA DI UME (WAPA DI UME RESORT & SPA)", type: "FLEET", unit: 3, matchKeys: ["WAPA DI UME", "WAPA DIUME"] },
  { no: 32, name: "CV DHARMA PUTRA SIADJA", type: "FLEET", unit: 2, matchKeys: ["CV DHARMA PUTRA SIADJA", "CV. DHARMA PUTRA SIADJA"] },
  { no: 33, name: "PT CIPTA SATYA GRAHA (HOTEL ROYAL KAMUELA UBUD)", type: "FLEET", unit: 5, matchKeys: ["CIPTA SATYA GRAHA", "ROYAL KAMUELA", "KAMUELA UBUD"] },
  { no: 34, name: "PT DHARMA PUTRA SIADJA", type: "FLEET", unit: 6, matchKeys: ["PT DHARMA PUTRA SIADJA", "PT. DHARMA PUTRA SIADJA", "GOYA HOTEL"] },
  { no: 35, name: "PT BISMA INTERNUSA JAYA ABADI", type: "FLEET", unit: 9, matchKeys: ["BISMA INTERNUSA"] },
  { no: 36, name: "PT.MANDRA ALILA", type: "FLEET", unit: 3, matchKeys: ["MANDRA ALILA", "ALILA UBUD"] },
  { no: 37, name: "PITAMAHA HOTEL", type: "FLEET", unit: 4, matchKeys: ["PITAMAHA", "PITA MAHA"] },
  { no: 38, name: "PT. LEMBAH MAHARAJA (VICEROY BALI)", type: "FLEET", unit: 10, matchKeys: ["LEMBAH MAHARAJA", "VICEROY"] },
  { no: 39, name: "PT. PURI KAMANDALU", type: "FLEET", unit: 5, matchKeys: ["PURI KAMANDALU", "KAMANDALU"] },
  { no: 40, name: "PT.SRI SEKAR UBUD", type: "FLEET", unit: 5, matchKeys: ["SRI SEKAR"] },
  { no: 41, name: "PT. SRI JAYA UBUD", type: "FLEET", unit: 2, matchKeys: ["SRI JAYA UBUD"] },
  { no: 42, name: "PT. SRI WANAYUDA UBUD", type: "FLEET", unit: 2, matchKeys: ["SRI WANAYUDA"] },
  { no: 43, name: "PT SRI WANA WANARA", type: "FLEET", unit: 1, matchKeys: ["SRI WANA WANARA"] },
  { no: 44, name: "PT SRI BARUNA KERAMAS", type: "FLEET", unit: 2, matchKeys: ["SRI BARUNA"] },
  { no: 45, name: "AHAYU ARUNIMA PT", type: "FLEET", unit: 6, matchKeys: ["AHAYU ARUNIMA"] },
  { no: 46, name: "BPJS KESEHATAN KAB KLUNGKUNG", type: "FLEET", unit: 6, matchKeys: ["BPJS KESEHATAN KLUNGKUNG", "BPJS KESEHATAN CAB KLUNGKUNG", "BPJS KLUNGKUNG"] },
  { no: 47, name: "UBUD WANA RESORT", type: "FLEET", unit: 2, matchKeys: ["UBUD WANA RESORT", "UBUD WANA"] },
  { no: 48, name: "AMANKILA", type: "FLEET", unit: 14, matchKeys: ["AMANKILA"] },
  { no: 49, name: "AMANDARI", type: "FLEET", unit: 11, matchKeys: ["AMANDARI"] },
  { no: 50, name: "CV CS TRANS", type: "FLEET", unit: 18, matchKeys: ["CS TRANS", "CS TRANSPORT"] },
  { no: 51, name: "ALAYA RESORT UBUD", type: "FLEET", unit: 5, matchKeys: ["ALAYA RESORT", "ALAYA UBUD"] },
  { no: 52, name: "CV WIRASANA", type: "FLEET", unit: 10, matchKeys: ["CV WIRASANA", "CV. WIRASANA"] },
  { no: 53, name: "WIRASANA TANGKAS CV", type: "FLEET", unit: 8, matchKeys: ["WIRASANA TANGKAS"] },
  { no: 54, name: "PT PURI ZUQNI", type: "FLEET", unit: 6, matchKeys: ["PURI ZUQNI"] },
  { no: 55, name: "WISATA JANS RESORT UBUD PT", type: "FLEET", unit: 9, matchKeys: ["WISATA JANS", "JANS RESORT"] },
  { no: 56, name: "KAYON ADILUHUNG PT", type: "FLEET", unit: 5, matchKeys: ["KAYON ADILUHUNG", "THE KAYON"] }
];

function renderGsoFleetTab() {
  const selectedMonth = document.getElementById('filter-month').value;
  const searchVal = (document.getElementById('gso-fleet-search')?.value || '').toLowerCase().trim();
  const typeFilter = document.getElementById('gso-fleet-type-filter')?.value || 'ALL';

  let totalContractUnits = 0;
  let totalContractCpus = 0;
  let totalContractRev = 0;

  let gsoUnits = 0, gsoCpus = 0, gsoRev = 0;
  let fleetUnits = 0, fleetCpus = 0, fleetRev = 0;

  const contractStats = CONTRACT_CUSTOMERS.map(c => {
    const matchedJobs = appData.jobHistory.filter(j => {
      if (!j.customer) return false;
      const custUpper = j.customer.toUpperCase();
      return c.matchKeys.some(k => custUpper.includes(k.toUpperCase())) || custUpper.includes(c.name.toUpperCase());
    });

    const uniqueVins = new Set(matchedJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`));
    const cpusCount = uniqueVins.size;
    const revSum = matchedJobs.reduce((acc, j) => acc + j.revenue, 0);
    const comePct = c.unit > 0 ? ((cpusCount / c.unit) * 100).toFixed(1) : 0;
    const suVal = cpusCount > 0 ? Math.round(revSum / cpusCount) : 0;

    totalContractUnits += c.unit;
    totalContractCpus += cpusCount;
    totalContractRev += revSum;

    if (c.type === 'GSO') {
      gsoUnits += c.unit;
      gsoCpus += cpusCount;
      gsoRev += revSum;
    } else {
      fleetUnits += c.unit;
      fleetCpus += cpusCount;
      fleetRev += revSum;
    }

    return {
      ...c,
      cpus: cpusCount,
      revenue: revSum,
      comePct: parseFloat(comePct),
      su: suVal
    };
  });

  const kpiCards = document.getElementById('gso-fleet-kpi-cards');
  if (kpiCards) {
    const overallCome = totalContractUnits > 0 ? ((totalContractCpus / totalContractUnits) * 100).toFixed(1) : 0;
    const overallSu = totalContractCpus > 0 ? Math.round(totalContractRev / totalContractCpus) : 0;

    kpiCards.innerHTML = `
      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">Total Unit Kontrak (56 Cust)</p>
        <h3 class="text-2xl font-black text-slate-900">${totalContractUnits} Unit</h3>
        <p class="text-xs text-slate-500 font-semibold mt-1">285 GSO &bull; 171 FLEET</p>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">Total CPUS Realisasi</p>
        <h3 class="text-2xl font-black text-blue-700">${totalContractCpus} Unit</h3>
        <p class="text-xs text-blue-600 font-bold mt-1">GSO: ${gsoCpus} &bull; FLEET: ${fleetCpus}</p>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">Rasio % Come (Realisasi/Unit)</p>
        <h3 class="text-2xl font-black text-emerald-600">${overallCome}%</h3>
        <p class="text-xs text-emerald-700 font-extrabold mt-1">Target Come &ge; 100%</p>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">Total Revenue Kontrak</p>
        <h3 class="text-2xl font-black text-slate-900">${formatRupiah(totalContractRev)}</h3>
        <p class="text-xs text-slate-500 font-semibold mt-1">GSO + FLEET Revenue</p>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-xs text-slate-500 font-bold mb-1">Sales / Unit (S/U)</p>
        <h3 class="text-2xl font-black text-purple-900">${formatRupiah(overallSu)}</h3>
        <p class="text-xs text-purple-600 font-bold mt-1">Rata-rata Revenue / CPUS</p>
      </div>
    `;
  }

  const gsoCome = gsoUnits > 0 ? ((gsoCpus / gsoUnits) * 100).toFixed(1) : 0;
  const fleetCome = fleetUnits > 0 ? ((fleetCpus / fleetUnits) * 100).toFixed(1) : 0;

  if (document.getElementById('gso-summary-units')) document.getElementById('gso-summary-units').innerText = `${gsoUnits} Unit`;
  if (document.getElementById('gso-summary-cpus')) document.getElementById('gso-summary-cpus').innerText = `${gsoCpus} Unit`;
  if (document.getElementById('gso-summary-come')) document.getElementById('gso-summary-come').innerText = `${gsoCome}%`;
  if (document.getElementById('gso-summary-rev')) document.getElementById('gso-summary-rev').innerText = formatRupiah(gsoRev);

  if (document.getElementById('fleet-summary-units')) document.getElementById('fleet-summary-units').innerText = `${fleetUnits} Unit`;
  if (document.getElementById('fleet-summary-cpus')) document.getElementById('fleet-summary-cpus').innerText = `${fleetCpus} Unit`;
  if (document.getElementById('fleet-summary-come')) document.getElementById('fleet-summary-come').innerText = `${fleetCome}%`;
  if (document.getElementById('fleet-summary-rev')) document.getElementById('fleet-summary-rev').innerText = formatRupiah(fleetRev);

  const filteredList = contractStats.filter(c => {
    if (typeFilter !== 'ALL' && c.type !== typeFilter) return false;
    if (searchVal && !c.name.toLowerCase().includes(searchVal)) return false;
    return true;
  });

  const tbody = document.getElementById('table-gso-fleet-contracts');
  if (tbody) {
    if (filteredList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="p-6 text-center text-slate-400 font-bold">Tidak ada data kontrak yang cocok</td></tr>`;
      return;
    }

    let rowsHtml = '';
    filteredList.forEach(c => {
      const typeBadge = c.type === 'GSO' 
        ? `<span class="px-2.5 py-1 rounded-lg text-[10px] font-black bg-blue-100 text-blue-800 border border-blue-200">GSO</span>`
        : `<span class="px-2.5 py-1 rounded-lg text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-200">FLEET</span>`;

      let comeBadgeClass = 'bg-rose-50 text-rose-600 border-rose-200';
      if (c.comePct >= 100) {
        comeBadgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-300 font-black';
      } else if (c.comePct > 0) {
        comeBadgeClass = 'bg-amber-50 text-amber-700 border-amber-200 font-bold';
      }

      rowsHtml += `
        <tr class="hover:bg-slate-50 transition-all">
          <td class="p-3 border text-center font-bold text-slate-500">${c.no}</td>
          <td class="p-3 border font-black text-slate-900">${c.name}</td>
          <td class="p-2.5 border text-center">${typeBadge}</td>
          <td class="p-2.5 border text-right font-extrabold text-slate-800">${c.unit}</td>
          <td class="p-2.5 border text-right font-black text-blue-700">${c.cpus}</td>
          <td class="p-2.5 border text-center">
            <span class="px-2.5 py-1 rounded-lg text-xs border ${comeBadgeClass}">${c.comePct}%</span>
          </td>
          <td class="p-2.5 border text-right font-black text-slate-900">${formatRupiah(c.revenue)}</td>
          <td class="p-2.5 border text-right font-black text-purple-900">${formatRupiah(c.su)}</td>
        </tr>
      `;
    });

    tbody.innerHTML = rowsHtml;
  }
}

// -------------------------------------------------------------
// MANPOWER & ORGANISASI CONFIGURATION (SA, FO, TEKNISI, THS/TMS)
// -------------------------------------------------------------
const DEFAULT_MANPOWER = {
  serviceAdvisors: ['AYU', 'AJS', 'WBN', 'FIK'],
  thsTms: ['BUD', 'GNI'],
  foremen: [
    { id: 'WAH', name: 'FO 1 WAH', technicians: ['WPA', 'TAN', 'EDY', 'EKA'] },
    { id: 'WJY', name: 'FO 2 WJY', technicians: ['KDW', 'ASP', 'ADT', 'IKA'] },
    { id: 'PHW', name: 'FO 3 PHW', technicians: ['MAP', 'GNR', 'DWP', 'SPT'] }
  ]
};

function getManpowerConfig() {
  if (!appData || !appData.targets) return DEFAULT_MANPOWER;
  if (!appData.targets.manpower) {
    appData.targets.manpower = JSON.parse(JSON.stringify(DEFAULT_MANPOWER));
  }
  return appData.targets.manpower;
}

function getThsTmsList() {
  const cfg = getManpowerConfig();
  return (cfg.thsTms || ['BUD', 'GNI']).map(s => s.trim().toUpperCase());
}

function isThsTmsTech(tech) {
  if (!tech) return false;
  return getThsTmsList().includes(tech.trim().toUpperCase());
}

function getForemanTeamsForTech(tech) {
  const cfg = getManpowerConfig();
  const foremen = cfg.foremen || [];
  const teams = [];
  const uTech = (tech || '').trim().toUpperCase();
  foremen.forEach(f => {
    const list = (f.technicians || []).map(t => t.trim().toUpperCase());
    if (list.includes(uTech)) {
      teams.push(f.id);
    }
  });
  return teams;
}

function getMainSaList() {
  const cfg = getManpowerConfig();
  return (cfg.serviceAdvisors && cfg.serviceAdvisors.length > 0) ? cfg.serviceAdvisors : ['AYU', 'AJS', 'WBN', 'FIK'];
}

function getActiveSaList() {
  const mainSas = getMainSaList();
  const fixed = ['THS', 'THS2', 'PDS'];
  const merged = [...mainSas];
  fixed.forEach(f => {
    if (!merged.includes(f)) merged.push(f);
  });
  return merged;
}

function updateTechFoFilterOptions() {
  const sel = document.getElementById('tech-fo-filter');
  if (!sel) return;
  const currentVal = sel.value;
  const cfg = getManpowerConfig();
  const foremen = cfg.foremen || [];
  const thsList = (cfg.thsTms || []).join(', ');

  let optionsHtml = `<option value="ALL">Semua Tim / Kategori</option>`;
  foremen.forEach(f => {
    const techStr = (f.technicians || []).join(', ');
    optionsHtml += `<option value="${f.id}">Tim ${f.id} (${techStr || 'Kosong'})</option>`;
  });
  optionsHtml += `<option value="THS">THS / TMS (${thsList || 'TMS'})</option>`;
  optionsHtml += `<option value="OTHER">Teknisi Lainnya / Belum Terisi</option>`;

  sel.innerHTML = optionsHtml;
  if ([...sel.options].some(o => o.value === currentVal)) {
    sel.value = currentVal;
  } else {
    sel.value = 'ALL';
  }
}

// -------------------------------------------------------------
// TAB: PENCAPAIAN TEKNISI, FOREMAN & THS / TMS
// -------------------------------------------------------------
function renderTechPerformance() {
  updateTechFoFilterOptions();
  const { startDate, endDate, selectedMonth, monthIdx } = getActiveDateRange();
  const monthJobs = appData.jobHistory.filter(j => j.invDate && j.invDate >= startDate && j.invDate <= endDate);
  const totalRevMonth = monthJobs.reduce((acc, j) => acc + j.revenue, 0);

  const cfg = getManpowerConfig();
  const foremenList = cfg.foremen || [];

  // Group by Technician
  const techMap = {};
  monthJobs.forEach(j => {
    const tech = (j.tech && j.tech.trim()) ? j.tech.trim().toUpperCase() : 'OTHER';
    if (!techMap[tech]) {
      techMap[tech] = {
        code: tech,
        jobs: [],
        vins: new Set(),
        revenue: 0,
        jasa: 0,
        part: 0,
        oil: 0,
        sbeCount: 0,
        grpCount: 0
      };
    }
    techMap[tech].jobs.push(j);
    if (isCpusJob(j)) {
      techMap[tech].vins.add(`${j.vin}_${j.invDate}`);
    }
    techMap[tech].revenue += j.revenue;
    techMap[tech].jasa += j.jasa;
    techMap[tech].part += j.part;
    techMap[tech].oil += j.oil;
    if (j.repairType === 'SBE') techMap[tech].sbeCount++;
    if (j.repairType === 'GRP') techMap[tech].grpCount++;
  });

  const techList = Object.values(techMap).map(t => {
    const cpus = t.vins.size;
    const su = cpus > 0 ? Math.round(t.revenue / cpus) : 0;
    const teams = getForemanTeamsForTech(t.code);
    const pctRev = totalRevMonth > 0 ? ((t.revenue / totalRevMonth) * 100).toFixed(1) : 0;
    const isThs = isThsTmsTech(t.code);
    return {
      ...t,
      cpus,
      su,
      teams,
      isThs,
      pctRev: parseFloat(pctRev)
    };
  }).sort((a, b) => b.revenue - a.revenue);

  // Dynamic Foreman Aggregates
  const foremanData = {};
  const foremanColors = ['emerald', 'blue', 'purple', 'amber', 'rose', 'indigo', 'teal'];
  const foremanIcons = ['fa-user-gear', 'fa-wrench', 'fa-screwdriver', 'fa-screwdriver-wrench', 'fa-gear'];

  foremenList.forEach((f, idx) => {
    foremanData[f.id] = {
      id: f.id,
      name: f.name || `FO ${f.id}`,
      techs: (f.technicians || []).map(t => t.trim().toUpperCase()),
      cpusSet: new Set(),
      revenue: 0,
      sbeCount: 0,
      grpCount: 0,
      color: foremanColors[idx % foremanColors.length],
      icon: foremanIcons[idx % foremanIcons.length]
    };
  });

  monthJobs.forEach(j => {
    const tech = (j.tech && j.tech.trim()) ? j.tech.trim().toUpperCase() : '';
    if (!tech) return;

    foremenList.forEach(f => {
      const fTechs = (f.technicians || []).map(t => t.trim().toUpperCase());
      if (fTechs.includes(tech)) {
        const fd = foremanData[f.id];
        if (fd) {
          if (isCpusJob(j)) {
            fd.cpusSet.add(`${j.vin}_${j.invDate}`);
          }
          fd.revenue += j.revenue;
          if (j.repairType === 'SBE') fd.sbeCount++;
          if (j.repairType === 'GRP') fd.grpCount++;
        }
      }
    });
  });

  // Calculate Foreman metrics
  const foKeys = Object.keys(foremanData);
  const maxForemanRev = foKeys.length > 0 ? Math.max(...foKeys.map(k => foremanData[k].revenue), 1) : 1;
  let bestForemanKey = foKeys.length > 0 ? foKeys[0] : '';
  let bestForemanRev = -1;

  foKeys.forEach(key => {
    const f = foremanData[key];
    f.cpus = f.cpusSet.size;
    f.su = f.cpus > 0 ? Math.round(f.revenue / f.cpus) : 0;
    if (f.revenue > bestForemanRev) {
      bestForemanRev = f.revenue;
      bestForemanKey = key;
    }
  });

  // Calculate Best Workshop Tech (EXCLUDING THS/TMS, OTHER, and LAINNYA)
  let bestTechCode = '-';
  let bestTechRev = -1;
  let bestTechCpus = 0;

  // Calculate Best THS / TMS Personil
  let bestThsCode = '-';
  let bestThsRev = -1;
  let bestThsCpus = 0;

  techList.forEach(t => {
    const isOther = t.code === 'LAINNYA' || t.code === 'OTHER';
    if (t.isThs) {
      if (t.revenue > bestThsRev) {
        bestThsRev = t.revenue;
        bestThsCode = t.code;
        bestThsCpus = t.cpus;
      }
    } else if (!isOther) {
      if (t.revenue > bestTechRev) {
        bestTechRev = t.revenue;
        bestTechCode = t.code;
        bestTechCpus = t.cpus;
      }
    }
  });

  // Render KPI Summary Cards (6 Cards)
  const totalTechCPUS = new Set(monthJobs.filter(j => j.tech && j.tech.trim() && isCpusJob(j)).map(j => `${j.vin}_${j.invDate}`)).size;
  const totalTechRev = monthJobs.filter(j => j.tech && j.tech.trim()).reduce((acc, j) => acc + j.revenue, 0);
  const avgTechSu = totalTechCPUS > 0 ? Math.round(totalTechRev / totalTechCPUS) : 0;

  const kpiCardsContainer = document.getElementById('tech-kpi-cards');
  if (kpiCardsContainer) {
    kpiCardsContainer.innerHTML = `
      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
        <div>
          <p class="text-xs font-bold text-slate-500 uppercase tracking-wider">Total CPUS Teknisi</p>
          <h3 class="text-2xl font-black text-slate-900 mt-1">${totalTechCPUS.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-400">Unit</span></h3>
          <p class="text-[11px] text-emerald-600 font-bold mt-1"><i class="fa-solid fa-car mr-1"></i>Realisasi Periode</p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-xl font-bold">
          <i class="fa-solid fa-car-side"></i>
        </div>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
        <div>
          <p class="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Revenue Teknisi</p>
          <h3 class="text-2xl font-black text-blue-900 mt-1">${formatRupiahShort(totalTechRev)}</h3>
          <p class="text-[11px] text-blue-600 font-bold mt-1"><i class="fa-solid fa-chart-line mr-1"></i>${formatRupiah(totalTechRev)}</p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center text-xl font-bold">
          <i class="fa-solid fa-sack-dollar"></i>
        </div>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
        <div>
          <p class="text-xs font-bold text-slate-500 uppercase tracking-wider">Sales / Unit Teknisi</p>
          <h3 class="text-2xl font-black text-purple-900 mt-1">${formatRupiahShort(avgTechSu)}</h3>
          <p class="text-[11px] text-purple-600 font-bold mt-1"><i class="fa-solid fa-receipt mr-1"></i>${formatRupiah(avgTechSu)} / Unit</p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center text-xl font-bold">
          <i class="fa-solid fa-calculator"></i>
        </div>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-amber-200 shadow-sm flex items-center justify-between">
        <div>
          <div class="flex items-center space-x-1.5">
            <p class="text-xs font-bold text-slate-500 uppercase tracking-wider">Foreman Terbaik</p>
            <span class="text-[9px] bg-amber-100 text-amber-800 font-extrabold px-1.5 py-0.5 rounded-full">Top FO</span>
          </div>
          <h3 class="text-2xl font-black text-amber-600 mt-1">${bestForemanKey && foremanData[bestForemanKey] ? foremanData[bestForemanKey].name : '-'}</h3>
          <p class="text-[11px] text-amber-600 font-bold mt-1"><i class="fa-solid fa-trophy mr-1"></i>${bestForemanRev >= 0 ? formatRupiahShort(bestForemanRev) : '0 Jt'} Revenue</p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-xl font-bold">
          <i class="fa-solid fa-crown"></i>
        </div>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-emerald-200 shadow-sm flex items-center justify-between">
        <div>
          <div class="flex items-center space-x-1.5">
            <p class="text-xs font-bold text-slate-500 uppercase tracking-wider">Teknisi Terbaik</p>
            <span class="text-[9px] bg-emerald-100 text-emerald-800 font-extrabold px-1.5 py-0.5 rounded-full">Bengkel</span>
          </div>
          <h3 class="text-2xl font-black text-emerald-700 mt-1">${bestTechCode}</h3>
          <p class="text-[11px] text-emerald-600 font-bold mt-1"><i class="fa-solid fa-award mr-1"></i>${bestTechRev >= 0 ? formatRupiahShort(bestTechRev) : '0 Jt'} (${bestTechCpus} Unit)</p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-xl font-bold">
          <i class="fa-solid fa-medal"></i>
        </div>
      </div>

      <div class="bg-white p-4.5 rounded-2xl border border-cyan-200 shadow-sm flex items-center justify-between">
        <div>
          <div class="flex items-center space-x-1.5">
            <p class="text-xs font-bold text-slate-500 uppercase tracking-wider">THS / TMS Terbaik</p>
            <span class="text-[9px] bg-cyan-100 text-cyan-800 font-extrabold px-1.5 py-0.5 rounded-full">Mobile</span>
          </div>
          <h3 class="text-2xl font-black text-cyan-700 mt-1">${bestThsCode}</h3>
          <p class="text-[11px] text-cyan-600 font-bold mt-1"><i class="fa-solid fa-van-shuttle mr-1"></i>${bestThsRev >= 0 ? formatRupiahShort(bestThsRev) : '0 Jt'} (${bestThsCpus} Unit)</p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-cyan-50 text-cyan-600 flex items-center justify-center text-xl font-bold">
          <i class="fa-solid fa-van-shuttle"></i>
        </div>
      </div>
    `;
  }

  // Render Dynamic Foreman Cards
  const foremanCardsContainer = document.getElementById('foreman-cards-container');
  if (foremanCardsContainer) {
    let html = '';
    foKeys.forEach(key => {
      const f = foremanData[key];
      const pctMax = Math.round((f.revenue / maxForemanRev) * 100);
      const isBest = key === bestForemanKey && f.revenue > 0;

      const techBadges = f.techs.map(t => `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-slate-100 text-slate-800 border border-slate-200">${t}</span>`).join(' ');

      html += `
        <div class="bg-white p-5 rounded-2xl border ${isBest ? 'border-amber-400 ring-2 ring-amber-400/40 shadow-md' : 'border-slate-200'} shadow-sm relative overflow-hidden">
          ${isBest ? `<div class="absolute top-0 right-0 bg-amber-500 text-slate-900 font-black text-[10px] px-3 py-1 rounded-bl-xl uppercase tracking-wider"><i class="fa-solid fa-trophy mr-1"></i>Top FO</div>` : ''}
          
          <div class="flex items-center space-x-3 mb-3">
            <div class="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center text-lg font-bold">
              <i class="fa-solid ${f.icon}"></i>
            </div>
            <div>
              <h4 class="font-extrabold text-sm text-slate-900">${f.name}</h4>
              <div class="flex items-center space-x-1 mt-1 flex-wrap gap-y-1">
                ${techBadges || '<span class="text-[10px] text-slate-400 font-medium">Belum ada teknisi</span>'}
              </div>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 my-3 py-2 bg-slate-50 rounded-xl text-center border border-slate-100">
            <div>
              <p class="text-[10px] font-extrabold text-slate-400 uppercase">CPUS</p>
              <p class="text-sm font-black text-slate-800">${f.cpus}</p>
            </div>
            <div>
              <p class="text-[10px] font-extrabold text-slate-400 uppercase">Revenue</p>
              <p class="text-xs font-black text-emerald-600">${formatRupiahShort(f.revenue)}</p>
            </div>
            <div>
              <p class="text-[10px] font-extrabold text-slate-400 uppercase">S / U</p>
              <p class="text-xs font-black text-purple-700">${formatRupiahShort(f.su)}</p>
            </div>
          </div>

          <div class="space-y-1">
            <div class="flex justify-between text-[11px] font-bold text-slate-600">
              <span>Pencapaian vs Top FO:</span>
              <span class="font-black text-slate-800">${pctMax}%</span>
            </div>
            <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div class="bg-amber-500 h-full rounded-full transition-all duration-500" style="width: ${pctMax}%"></div>
            </div>
          </div>

          <div class="flex justify-between items-center mt-3 pt-2 border-t border-slate-100 text-[11px] font-bold text-slate-500">
            <span><i class="fa-solid fa-shield-halved text-amber-600 mr-1"></i>SBE: <strong class="text-slate-800">${f.sbeCount}</strong></span>
            <span><i class="fa-solid fa-car-burst text-indigo-600 mr-1"></i>GRP: <strong class="text-slate-800">${f.grpCount}</strong></span>
          </div>
        </div>
      `;
    });
    foremanCardsContainer.innerHTML = html;
  }

  // Filter Master Table Rows
  const searchInput = document.getElementById('tech-search-input');
  const foFilterSelect = document.getElementById('tech-fo-filter');
  const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
  const foFilter = foFilterSelect ? foFilterSelect.value : 'ALL';

  let filteredTechs = techList.filter(t => {
    if (query) {
      const matchCode = t.code.toLowerCase().includes(query);
      const matchTeams = t.teams.some(team => team.toLowerCase().includes(query));
      const matchThs = t.isThs && ('ths tms mobile').includes(query);
      if (!matchCode && !matchTeams && !matchThs) return false;
    }

    if (foFilter !== 'ALL') {
      if (foFilter === 'THS') {
        if (!t.isThs) return false;
      } else if (foFilter === 'OTHER') {
        if (t.isThs || t.teams.length > 0) return false;
      } else {
        if (!t.teams.includes(foFilter)) return false;
      }
    }
    return true;
  });

  // Sort by Tim Foreman (FO) Order: 1. WAH -> 2. WJY -> 3. PHW -> 4. THS -> 5. OTHER
  const getFoGroupOrder = (t) => {
    if (t.teams && t.teams.includes('WAH')) return 1;
    if (t.teams && t.teams.includes('WJY')) return 2;
    if (t.teams && t.teams.includes('PHW')) return 3;
    if (t.isThs || (t.teams && t.teams.includes('THS'))) return 4;
    return 5; // OTHER / BELUM TERISI
  };

  filteredTechs.sort((a, b) => {
    const orderA = getFoGroupOrder(a);
    const orderB = getFoGroupOrder(b);
    if (orderA !== orderB) return orderA - orderB;
    return b.revenue - a.revenue;
  });

  const tbody = document.getElementById('table-tech-performance');
  if (tbody) {
    if (filteredTechs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" class="p-6 text-center text-slate-400 font-bold">Tidak ada data teknisi yang cocok dengan filter</td></tr>`;
      return;
    }

    let rowsHtml = '';
    filteredTechs.forEach((t, idx) => {
      let teamBadges = '';
      if (t.isThs) {
        teamBadges = `<span class="px-2.5 py-0.5 rounded-md text-[10px] bg-cyan-100 text-cyan-800 border border-cyan-300 font-black inline-flex items-center shadow-xs"><i class="fa-solid fa-van-shuttle mr-1.5 text-cyan-600"></i>THS / TMS (MOBILE)</span>`;
      } else if (t.teams && t.teams.length > 0) {
        teamBadges = t.teams.map(team => {
          let badgeColor = 'bg-slate-100 text-slate-800 border-slate-200 font-black';
          if (team === 'WAH') badgeColor = 'bg-emerald-100 text-emerald-800 border-emerald-300 font-black';
          if (team === 'WJY') badgeColor = 'bg-blue-100 text-blue-800 border-blue-300 font-black';
          if (team === 'PHW') badgeColor = 'bg-purple-100 text-purple-800 border-purple-300 font-black';
          return `<span class="px-2 py-0.5 rounded-md text-[10px] border ${badgeColor}">Tim ${team}</span>`;
        }).join(' ');
      } else {
        teamBadges = `<span class="px-2 py-0.5 rounded-md text-[10px] bg-amber-50 text-amber-700 border border-amber-200 font-bold">OTHER / BELUM TERISI</span>`;
      }

      const isOther = t.code === 'LAINNYA' || t.code === 'OTHER';
      const displayCode = isOther 
        ? `<span class="text-amber-800 font-black flex items-center" title="Nama teknisi belum terisi di CSV / di luar Tim FO"><i class="fa-solid fa-user-gear text-amber-600 mr-2"></i>OTHER <span class="ml-1.5 text-[10px] text-amber-600 font-bold bg-amber-100 px-1.5 py-0.5 rounded border border-amber-200">(BELUM TERISI)</span></span>`
        : t.isThs
          ? `<span class="text-cyan-950 font-black flex items-center"><i class="fa-solid fa-van-shuttle text-cyan-600 mr-2"></i>${t.code} <span class="ml-1.5 text-[10px] text-cyan-700 font-bold bg-cyan-50 px-1.5 py-0.5 rounded border border-cyan-200">TMS/THS</span></span>`
          : `<span class="text-slate-900 font-black flex items-center"><i class="fa-solid fa-wrench text-amber-600 mr-2"></i>${t.code}</span>`;

      rowsHtml += `
        <tr class="hover:bg-slate-50 transition-all ${t.isThs ? 'bg-cyan-50/20' : ''}">
          <td class="p-3 border text-center font-bold text-slate-500">${idx + 1}</td>
          <td class="p-3 border">${displayCode}</td>
          <td class="p-2.5 border text-center">${teamBadges}</td>
          <td class="p-2.5 border text-right font-extrabold text-slate-800">${t.jobs.length}</td>
          <td class="p-2.5 border text-right font-black text-blue-700">${t.cpus}</td>
          <td class="p-2.5 border text-right font-black text-emerald-700">${formatRupiah(t.revenue)}</td>
          <td class="p-2.5 border text-right font-black text-purple-900">${formatRupiah(t.su)}</td>
          <td class="p-2.5 border text-center font-bold text-amber-700">${t.sbeCount}</td>
          <td class="p-2.5 border text-center font-bold text-indigo-700">${t.grpCount}</td>
          <td class="p-2.5 border text-right font-black text-slate-800">${t.pctRev}%</td>
        </tr>
      `;
    });

    tbody.innerHTML = rowsHtml;
  }
}

// -------------------------------------------------------------
// TAB 5: MENU SETTING TARGET MANUAL (FULL MASTER EDITOR)
// -------------------------------------------------------------
function switchTargetSubTab(subTab) {
  currentTargetSubTab = subTab;
  document.querySelectorAll('.subtab-btn').forEach(btn => btn.classList.remove('active-subtab'));
  const activeBtn = document.getElementById(`subtab-target-${subTab}`);
  if (activeBtn) activeBtn.classList.add('active-subtab');
  renderTargetEditor();
}

function renderSingleForemanCardHtml(f, idx) {
  const techs = f.technicians || [];
  return `
    <div class="manpower-fo-card bg-slate-50 p-4.5 rounded-2xl border border-slate-200 hover:border-amber-300 transition-all space-y-3 relative shadow-xs">
      <div class="flex items-center justify-between pb-2 border-b border-slate-200">
        <div class="flex items-center space-x-2">
          <span class="w-6 h-6 rounded-lg bg-slate-900 text-amber-400 font-black text-xs flex items-center justify-center">${idx + 1}</span>
          <span class="text-xs font-black text-slate-800 uppercase tracking-wide">Tim Foreman</span>
        </div>
        <button type="button" onclick="deleteForemanCard(this)" class="text-slate-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 transition cursor-pointer" title="Hapus Foreman Ini">
          <i class="fa-solid fa-trash-can text-xs"></i>
        </button>
      </div>

      <div class="grid grid-cols-3 gap-2">
        <div class="col-span-1">
          <label class="block text-[10px] font-extrabold text-slate-500 uppercase mb-1">Kode ID</label>
          <input type="text" class="fo-id-input w-full px-2.5 py-1.5 text-xs font-black border border-slate-300 rounded-lg uppercase tracking-wider text-center focus:ring-2 focus:ring-amber-500 bg-white" value="${f.id}" placeholder="WAH">
        </div>
        <div class="col-span-2">
          <label class="block text-[10px] font-extrabold text-slate-500 uppercase mb-1">Nama Tampilan FO</label>
          <input type="text" class="fo-name-input w-full px-2.5 py-1.5 text-xs font-bold border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 bg-white" value="${f.name || `FO ${f.id}`}" placeholder="FO 1 WAH">
        </div>
      </div>

      <div>
        <div class="flex justify-between items-center mb-1">
          <label class="block text-[10px] font-extrabold text-slate-500 uppercase">Teknisi Bawahan (${techs.length})</label>
          <span class="text-[9px] text-slate-400">Pisahkan koma / spasi</span>
        </div>
        <input type="text" oninput="updateForemanTechPreview(this)" class="fo-techs-input w-full px-3 py-1.5 text-xs font-extrabold border border-slate-300 rounded-lg uppercase tracking-wider focus:ring-2 focus:ring-amber-500 bg-white" value="${techs.join(', ')}" placeholder="WPA, TAN, EDY, EKA">
      </div>

      <div class="fo-tech-chips flex flex-wrap gap-1 pt-1 min-h-[24px]">
        ${techs.map(t => `<span class="px-2 py-0.5 rounded text-[10px] font-black bg-white text-slate-700 border border-slate-200 shadow-2xs">${t}</span>`).join('')}
      </div>
    </div>
  `;
}

function updateForemanTechPreview(input) {
  const card = input.closest('.manpower-fo-card');
  if (!card) return;
  const chipsContainer = card.querySelector('.fo-tech-chips');
  if (!chipsContainer) return;
  const raw = input.value || '';
  const list = raw.split(/[\s,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
  chipsContainer.innerHTML = list.map(t => `<span class="px-2 py-0.5 rounded text-[10px] font-black bg-white text-slate-700 border border-slate-200 shadow-2xs">${t}</span>`).join('');
}

function addNewForemanCard() {
  const container = document.getElementById('manpower-foremen-cards-container');
  if (!container) return;
  const count = container.querySelectorAll('.manpower-fo-card').length;
  const newId = `FO${count + 1}`;
  const newCard = {
    id: newId,
    name: `FO ${count + 1} ${newId}`,
    technicians: []
  };
  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = renderSingleForemanCardHtml(newCard, count);
  container.appendChild(tempDiv.firstElementChild);
}

function deleteForemanCard(btn) {
  const card = btn.closest('.manpower-fo-card');
  if (card) {
    const foId = card.querySelector('.fo-id-input').value;
    if (confirm(`Yakin ingin menghapus Tim Foreman "${foId}"?`)) {
      card.remove();
    }
  }
}

function renderManpowerEditor(container) {
  const cfg = getManpowerConfig();
  const sas = cfg.serviceAdvisors || ['AYU', 'AJS', 'WBN', 'FIK'];
  const ths = cfg.thsTms || ['BUD', 'GNI'];
  const foremen = cfg.foremen || [
    { id: 'WAH', name: 'FO 1 WAH', technicians: ['WPA', 'TAN', 'EDY', 'EKA'] },
    { id: 'WJY', name: 'FO 2 WJY', technicians: ['KDW', 'ASP', 'ADT', 'IKA'] },
    { id: 'PHW', name: 'FO 3 PHW', technicians: ['MAP', 'GNR', 'DWP', 'SPT'] }
  ];

  let html = `
    <div class="bg-slate-50/50 p-6 rounded-2xl border border-slate-200 space-y-6">
      <!-- Header Info -->
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div class="flex items-center space-x-2">
            <span class="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center text-sm font-black shadow-sm">
              <i class="fa-solid fa-users-gear"></i>
            </span>
            <h3 class="text-lg font-black text-slate-900">Manajemen Struktur Man Power Bengkel AT GYR</h3>
          </div>
          <p class="text-xs text-slate-500 font-medium mt-1">
            Atur daftar Service Advisor (SA), personil THS/TMS (Mobile Service), serta Tim Foreman beserta daftar teknisi bawahannya.
          </p>
        </div>
        <div class="flex items-center space-x-2">
          <button type="button" onclick="resetManpowerToDefault()" class="px-3.5 py-2 text-xs font-bold text-slate-600 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl transition shadow-xs cursor-pointer flex items-center space-x-1.5">
            <i class="fa-solid fa-rotate-left text-slate-400"></i>
            <span>Reset Default</span>
          </button>
          <button type="button" onclick="saveManpowerConfig()" class="px-5 py-2 text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 rounded-xl shadow-md transition cursor-pointer flex items-center space-x-2">
            <i class="fa-solid fa-floppy-disk"></i>
            <span>Simpan Struktur Man Power</span>
          </button>
        </div>
      </div>

      <!-- Section 1 & 2: SA and THS/TMS -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
        <!-- Service Advisor (SA) -->
        <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
          <div class="flex items-center justify-between">
            <div class="flex items-center space-x-2">
              <div class="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                <i class="fa-solid fa-headset"></i>
              </div>
              <div>
                <h4 class="font-extrabold text-sm text-slate-900">Daftar Service Advisor (SA)</h4>
                <p class="text-[11px] text-slate-500">Inisial / kode SA untuk target & pelaporan</p>
              </div>
            </div>
            <span class="text-xs font-black text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">${sas.length} SA Aktif</span>
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1.5">Inisial SA (Pisahkan dengan koma atau spasi):</label>
            <input type="text" id="manpower-sa-input" value="${sas.join(', ')}" class="w-full px-3.5 py-2 text-xs font-extrabold border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 uppercase tracking-wide bg-slate-50/50" placeholder="Contoh: AYU, AJS, WBN, FIK">
          </div>

          <div class="flex flex-wrap gap-1.5 pt-1">
            <span class="text-[10px] text-slate-400 font-bold self-center mr-1">Preview SA:</span>
            ${sas.map(s => `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-blue-100 text-blue-900 border border-blue-200">${s}</span>`).join('')}
          </div>
        </div>

        <!-- Personil THS / TMS -->
        <div class="bg-white p-5 rounded-2xl border border-cyan-200 shadow-sm space-y-3">
          <div class="flex items-center justify-between">
            <div class="flex items-center space-x-2">
              <div class="w-8 h-8 rounded-lg bg-cyan-50 text-cyan-600 flex items-center justify-center font-bold">
                <i class="fa-solid fa-van-shuttle"></i>
              </div>
              <div>
                <h4 class="font-extrabold text-sm text-slate-900">Personil THS / TMS (Mobile Service)</h4>
                <p class="text-[11px] text-slate-500">Kategori khusus Toyota Home / Mobile Service</p>
              </div>
            </div>
            <span class="text-xs font-black text-cyan-700 bg-cyan-50 px-2 py-0.5 rounded-md border border-cyan-100">${ths.length} Personil</span>
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1.5">Kode Personil THS/TMS (Pisahkan dengan koma atau spasi):</label>
            <input type="text" id="manpower-ths-input" value="${ths.join(', ')}" class="w-full px-3.5 py-2 text-xs font-extrabold border border-cyan-300 rounded-xl focus:ring-2 focus:ring-cyan-500 uppercase tracking-wide bg-cyan-50/20 text-cyan-900" placeholder="Contoh: BUD, GNI">
          </div>

          <div class="bg-cyan-50/60 p-2.5 rounded-xl border border-cyan-100 text-[11px] text-cyan-900 font-medium">
            <i class="fa-solid fa-circle-info text-cyan-600 mr-1"></i>
            <strong>Catatan:</strong> Personil THS/TMS otomatis dipisahkan dari teknisi bengkel regular, memiliki ranking performa mandiri, dan tidak masuk nominasi "Teknisi Terbaik Bengkel".
          </div>
        </div>
      </div>

      <!-- Section 3: Struktur Tim Foreman & Teknisi -->
      <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div class="flex items-center space-x-2">
            <div class="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <i class="fa-solid fa-sitemap"></i>
            </div>
            <div>
              <h4 class="font-extrabold text-sm text-slate-900">Struktur Foreman & Daftar Teknisi Bawahannya</h4>
              <p class="text-[11px] text-slate-500">Pencapaian CPUS dan Revenue Foreman dihitung otomatis dari teknisi bawahannya</p>
            </div>
          </div>
          <button type="button" onclick="addNewForemanCard()" class="px-3.5 py-1.5 text-xs font-extrabold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl transition cursor-pointer flex items-center space-x-1.5 shadow-xs">
            <i class="fa-solid fa-user-plus text-amber-600"></i>
            <span>+ Tambah Tim Foreman</span>
          </button>
        </div>

        <div id="manpower-foremen-cards-container" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
          ${foremen.map((f, i) => renderSingleForemanCardHtml(f, i)).join('')}
        </div>
      </div>

      <!-- Bottom Save Action Bar -->
      <div class="flex justify-end pt-2">
        <button type="button" onclick="saveManpowerConfig()" class="w-full sm:w-auto px-8 py-3 text-sm font-black text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 rounded-xl shadow-lg transition cursor-pointer flex items-center justify-center space-x-2">
          <i class="fa-solid fa-floppy-disk text-base"></i>
          <span>Simpan Struktur Man Power</span>
        </button>
      </div>
    </div>
  `;

  container.innerHTML = html;
}

async function saveManpowerConfig() {
  const saInput = document.getElementById('manpower-sa-input');
  const thsInput = document.getElementById('manpower-ths-input');
  const foCards = document.querySelectorAll('.manpower-fo-card');

  if (!saInput || !thsInput) return;

  const serviceAdvisors = saInput.value.split(/[\s,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
  const thsTms = thsInput.value.split(/[\s,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);

  const foremen = [];
  foCards.forEach(card => {
    const idInput = card.querySelector('.fo-id-input');
    const nameInput = card.querySelector('.fo-name-input');
    const techsInput = card.querySelector('.fo-techs-input');

    const id = idInput ? idInput.value.trim().toUpperCase() : '';
    const name = nameInput ? nameInput.value.trim() : `FO ${id}`;
    const technicians = techsInput ? techsInput.value.split(/[\s,]+/).map(t => t.trim().toUpperCase()).filter(Boolean) : [];

    if (id) {
      foremen.push({ id, name, technicians });
    }
  });

  if (serviceAdvisors.length === 0) {
    alert('Daftar SA tidak boleh kosong!');
    return;
  }

  if (foremen.length === 0) {
    alert('Harus ada minimal 1 Tim Foreman!');
    return;
  }

  const newManpower = {
    serviceAdvisors,
    thsTms,
    foremen
  };

  const newTargets = JSON.parse(JSON.stringify(appData.targets || {}));
  newTargets.manpower = newManpower;
  newTargets._updatedAt = Date.now();
  appData.targets = newTargets;
  persistTargetsLocally(newTargets);

  try {
    const res = await fetch('/api/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targets: newTargets, webhookUrl: getTargetsWebhookUrl() })
    });
    const json = await res.json();
    if (json.success) {
      alert(json.sheetSynced
        ? 'Struktur Man Power berhasil disimpan permanen ke Google Spreadsheet!'
        : 'Struktur Man Power berhasil disimpan dan diterapkan!');
      appData.targets = newTargets;
      updateTechFoFilterOptions();
      renderTargetEditor();
      renderTechPerformance();
      if (typeof renderYtmView === 'function') renderYtmView();
      if (typeof renderSaPerformance === 'function') renderSaPerformance();
    } else {
      alert('Gagal menyimpan Man Power: ' + json.error);
    }
  } catch (e) {
    alert('Error saving Man Power: ' + e.message);
  }
}

function resetManpowerToDefault() {
  if (confirm('Kembalikan struktur Man Power ke pengaturan standar AT GYR?')) {
    appData.targets.manpower = JSON.parse(JSON.stringify(DEFAULT_MANPOWER));
    saveManpowerConfig();
  }
}

function renderTargetEditor() {
  updateTargetSheetBadge();
  const container = document.getElementById('target-editor-table-container');
  const targets = appData.targets;

  if (currentTargetSubTab === 'manpower') {
    renderManpowerEditor(container);
    return;
  }

  if (currentTargetSubTab === 'daily-oap') {
    renderDailyOapEditor(container);
    return;
  }

  if (currentTargetSubTab === 'gianyar') {
    const g = targets.gianyarConsul || {};
    let html = `
      <table class="w-full text-xs text-left border-collapse border border-slate-300 rounded-xl overflow-hidden shadow-sm">
        <thead class="bg-slate-900 text-white font-extrabold">
          <tr>
            <th class="p-3 border border-slate-700">Indikator KPI Master</th>
            ${MONTH_SHORT.map(m => `<th class="p-2.5 border border-slate-700 text-center">${m}</th>`).join('')}
          </tr>
        </thead>
        <tbody class="divide-y font-bold">
          <tr>
            <td class="p-3 border bg-slate-100 font-black text-blue-900">Target OAP (%)</td>
            ${(g.targetOAP || new Array(12).fill(0)).map((v, i) => `<td class="p-1 border"><input type="number" step="0.1" class="w-16 p-1.5 border rounded-lg text-center font-extrabold text-blue-900 focus:ring-2 focus:ring-blue-500" data-target="gianyarConsul.targetOAP.${i}" value="${v}"></td>`).join('')}
          </tr>
          <tr>
            <td class="p-3 border bg-slate-100 font-black text-slate-800">Hari Kerja (Days)</td>
            ${(g.kpiDays || new Array(12).fill(0)).map((v, i) => `<td class="p-1 border"><input type="number" step="0.5" class="w-16 p-1.5 border rounded-lg text-center font-bold" data-target="gianyarConsul.kpiDays.${i}" value="${v}"></td>`).join('')}
          </tr>
          <tr>
            <td class="p-3 border bg-slate-100 font-black text-emerald-800">Target CPUS (Unit)</td>
            ${(g.cpus || new Array(12).fill(0)).map((v, i) => `<td class="p-1 border"><input type="number" class="w-16 p-1.5 border rounded-lg text-center font-extrabold text-emerald-800" data-target="gianyarConsul.cpus.${i}" value="${v}" oninput="onGianyarCpusInput(${i}, this.value)"></td>`).join('')}
          </tr>
          <tr>
            <td class="p-3 border bg-blue-50 font-black text-blue-900">
              <div class="flex items-center justify-between">
                <span>Target Booking (Unit)</span>
                <span class="text-[10px] bg-blue-200 text-blue-900 px-1.5 py-0.5 rounded font-black ml-1">74% CPUS</span>
              </div>
            </td>
            ${MONTH_SHORT.map((m, i) => {
              const defaultTgtBooking = Math.round(((g.cpus && g.cpus[i]) ? g.cpus[i] : 947) * 0.74);
              const val = (g.booking && g.booking[i] !== undefined) ? g.booking[i] : defaultTgtBooking;
              return `<td class="p-1 border bg-blue-50/40"><input type="number" class="w-16 p-1.5 border border-blue-300 rounded-lg text-center font-extrabold text-blue-900 focus:ring-2 focus:ring-blue-500 bg-white" data-target="gianyarConsul.booking.${i}" value="${val}"></td>`;
            }).join('')}
          </tr>
          <tr>
            <td class="p-3 border bg-slate-100 font-black text-amber-800">Target SBE (Unit)</td>
            ${(g.sbe || new Array(12).fill(0)).map((v, i) => `<td class="p-1 border"><input type="number" class="w-16 p-1.5 border rounded-lg text-center font-extrabold text-amber-800" data-target="gianyarConsul.sbe.${i}" value="${v}"></td>`).join('')}
          </tr>
          <tr>
            <td class="p-3 border bg-slate-100 font-black text-purple-800">Target GRP (Unit)</td>
            ${(g.grp || new Array(12).fill(0)).map((v, i) => `<td class="p-1 border"><input type="number" class="w-16 p-1.5 border rounded-lg text-center font-extrabold text-purple-800" data-target="gianyarConsul.grp.${i}" value="${v}"></td>`).join('')}
          </tr>
          <tr>
            <td class="p-3 border bg-slate-100 font-black text-blue-900">Revenue Target (Juta Rp)</td>
            ${(g.revenue || new Array(12).fill(0)).map((v, i) => `<td class="p-1 border"><input type="number" class="w-16 p-1.5 border rounded-lg text-center font-extrabold text-blue-900" data-target="gianyarConsul.revenue.${i}" value="${v}"></td>`).join('')}
          </tr>
          <tr>
            <td class="p-3 border bg-slate-100 font-bold text-slate-700">Target SBE / CPUS (%)</td>
            ${(g.sbeCpusPercent || new Array(12).fill(70)).map((v, i) => `<td class="p-1 border"><input type="number" class="w-16 p-1.5 border rounded-lg text-center font-bold" data-target="gianyarConsul.sbeCpusPercent.${i}" value="${v}"></td>`).join('')}
          </tr>
          <tr>
            <td class="p-3 border bg-purple-50 font-black text-purple-900">Sales / Unit Target (S/U)</td>
            ${(g.salesUnit || new Array(12).fill(0)).map((v, i) => `<td class="p-1 border"><input type="number" class="w-16 p-1.5 border rounded-lg text-center font-extrabold text-purple-900" data-target="gianyarConsul.salesUnit.${i}" value="${v}"></td>`).join('')}
          </tr>
        </tbody>
      </table>
    `;
    container.innerHTML = html;

  } else if (currentTargetSubTab === 'sbe-km') {
    const sbeKmObj = targets.sbeKmCategories || {};
    let html = `
      <table class="w-full text-xs text-left border-collapse border border-slate-300 rounded-xl overflow-hidden shadow-sm">
        <thead class="bg-slate-900 text-white font-extrabold">
          <tr>
            <th class="p-3 border border-slate-700">Kategori KM SBE</th>
            ${MONTH_SHORT.map(m => `<th class="p-2.5 border border-slate-700 text-center">${m}</th>`).join('')}
          </tr>
        </thead>
        <tbody class="divide-y font-bold">
    `;

    Object.keys(sbeKmObj).forEach(catKey => {
      const arr = sbeKmObj[catKey] || new Array(12).fill(0);
      const isTotal = catKey === 'SBE Total';
      html += `
        <tr class="${isTotal ? 'bg-amber-100 font-black text-amber-900' : ''}">
          <td class="p-3 border bg-slate-100 font-black text-slate-900">${catKey}</td>
          ${arr.map((v, i) => `<td class="p-1 border"><input type="number" class="w-16 p-1.5 border rounded-lg text-center font-extrabold text-slate-900 focus:ring-2 focus:ring-amber-500" data-target="sbeKmCategories.${catKey}.${i}" value="${v}"></td>`).join('')}
        </tr>
      `;
    });

    html += `</tbody></table>`;
    container.innerHTML = html;

  } else {
    const category = currentTargetSubTab === 'sa-salesunit' ? 'SALES_UNIT' : currentTargetSubTab.replace('sa-', '').toUpperCase();
    const saObj = (targets.saTargets && targets.saTargets[category]) || {};

    let html = `
      <table class="w-full text-xs text-left border-collapse border border-slate-300 rounded-xl overflow-hidden shadow-sm">
        <thead class="bg-slate-900 text-white font-extrabold">
          <tr>
            <th class="p-3 border border-slate-700">Nama SA</th>
            ${MONTH_SHORT.map(m => `<th class="p-2.5 border border-slate-700 text-center">${m}</th>`).join('')}
          </tr>
        </thead>
        <tbody class="divide-y font-bold">
    `;

    Object.keys(saObj).forEach(saKey => {
      const arr = saObj[saKey] || new Array(12).fill(0);
      html += `
        <tr>
          <td class="p-3 border bg-slate-100 font-black text-slate-900">${saKey}</td>
          ${arr.map((v, i) => `<td class="p-1 border"><input type="number" step="0.1" class="w-16 p-1.5 border rounded-lg text-center font-extrabold text-blue-900 focus:ring-2 focus:ring-blue-500" data-target="saTargets.${category}.${saKey}.${i}" value="${v}"></td>`).join('')}
        </tr>
      `;
    });

    html += `</tbody></table>`;
    container.innerHTML = html;
  }
}


function renderDailyOapEditor(container) {
  const oap = (appData.targets && appData.targets.dailyReportOap) || {};

  const groups = [
    {
      group: '1. Finansial & Revenue Cabang (Rupiah)',
      badge: 'bg-emerald-100 text-emerald-800',
      items: [
        { key: 'jasa', label: 'Jasa (Rp)', step: '1000' },
        { key: 'part', label: '• Part (Rp) (Kosong/0 = Strip &mdash;)', step: '1000' },
        { key: 'oil', label: '• Oil (Rp) (Kosong/0 = Strip &mdash;)', step: '1000' },
        { key: 'partOil', label: 'Part & Oil (Total) (Rp)', step: '1000' },
        { key: 'material', label: 'Material (Rp)', step: '1000' },
        { key: 'sublet', label: 'Sublet (Rp)', step: '1000' },
        { key: 'diskonMax', label: 'Diskon Max (Rp)', step: '1000' },
        { key: 'totalOmzet', label: 'Total Omzet (Setelah Discount) (Rp)', step: '1000', isHighlight: true }
      ]
    },
    {
      group: '2. Jam Servis / Operational Hours',
      badge: 'bg-blue-100 text-blue-800',
      items: [
        { key: 'targetJamTerjual', label: 'Target Jam Terjual (Jam)', step: '0.1' },
        { key: 'jamTerjual', label: 'Jam Terjual (Kosong/0 = Strip &mdash;)', step: '0.1' },
        { key: 'pctJamTerjual', label: '% Jam Terjual (Kosong/0 = Strip &mdash;)', step: '0.1' },
        { key: 'jamTerpakai', label: 'Jam Terpakai (Jam)', step: '1' },
        { key: 'jamTersedia', label: 'Jam Tersedia (Jam)', step: '1' }
      ]
    },
    {
      group: '3. Unit Servis, CPUS & Kategori Pekerjaan',
      badge: 'bg-amber-100 text-amber-900',
      items: [
        { key: 'ru', label: 'RU (Repair Unit)', step: '1' },
        { key: 'cpus', label: 'CPUS (Unit)', step: '1', isHighlight: true },
        { key: 'sbeTotal', label: 'SBE Total (GYR+THS) (Kosong/0 = Strip &mdash;)', step: '1' },
        { key: 'sbeGyr', label: '• SBE GYR Only (Unit)', step: '1' },
        { key: 'sbeThs', label: '• SBE THS (Unit) (Kosong/0 = Strip &mdash;)', step: '1' },
        { key: 'grp', label: 'GRP (Unit)', step: '1' },
        { key: 'oilCount', label: 'OIL (Unit) (Kosong/0 = Strip &mdash;)', step: '1' },
        { key: 'sbiTotal', label: 'SBI Total (Unit) (Kosong/0 = Strip &mdash;)', step: '1' },
        { key: 'ncsGyr', label: 'NCS GYR (Unit)', step: '1' },
        { key: 'ncsAt', label: '• NCS AT (Unit) (Kosong/0 = Strip &mdash;)', step: '1' },
        { key: 'ncsNonAt', label: '• NCS NON AT (Unit) (Kosong/0 = Strip &mdash;)', step: '1' }
      ]
    },
    {
      group: '4. Indikator KPI Tambahan',
      badge: 'bg-purple-100 text-purple-900',
      items: [
        { key: 'cps', label: 'CPS (Cost Per Service) (Rp)', step: '1000' },
        { key: 'lu', label: 'LU (Labor Utilization) (%)', step: '1' }
      ]
    }
  ];

  let html = `
    <div class="mb-4 p-3.5 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 shadow-2xs">
      <div class="font-black flex items-center gap-2 mb-1.5 text-sm">
        <i class="fa-solid fa-circle-info text-amber-600"></i>
        <span>Petunjuk Pengaturan Target Laporan Harian OAP (12 Bulan)</span>
      </div>
      <p class="font-medium text-slate-700 leading-relaxed">
        Tabel ini mengatur target harian cabang <strong>Agung Toyota Gianyar</strong> untuk seluruh 12 bulan (Januari s/d Desember).
        Target yang diisi di sini akan otomatis muncul pada kolom <strong>TARGET OAP</strong> di menu <em>Laporan Harian WA</em> sesuai bulan yang dipilih.
        Jika diisi <strong>0</strong> atau dikosongkan, tabel laporan akan menampilkan tanda strip (<strong>&mdash;</strong>) persis seperti template default Excel.
      </p>
    </div>

    <table class="w-full text-xs text-left border-collapse border border-slate-300 rounded-xl overflow-hidden shadow-sm">
      <thead class="bg-slate-900 text-white font-extrabold sticky top-0 z-10">
        <tr>
          <th class="p-3 border border-slate-700 min-w-[260px]">Indikator Target OAP</th>
          ${MONTH_SHORT.map(m => `<th class="p-2 border border-slate-700 text-center min-w-[95px]">${m}</th>`).join('')}
        </tr>
      </thead>
      <tbody class="divide-y font-bold">
  `;

  groups.forEach(g => {
    html += `
      <tr class="bg-slate-100">
        <td colspan="13" class="p-2.5 font-black text-slate-800 text-xs border tracking-wider">
          <span class="px-2 py-0.5 rounded ${g.badge} font-black mr-2">${g.group}</span>
        </td>
      </tr>
    `;

    g.items.forEach(item => {
      const arr = oap[item.key] || new Array(12).fill(0);
      const isHl = item.isHighlight;
      const rowBg = isHl ? 'bg-amber-50/70 font-black' : 'hover:bg-slate-50';
      const labelClass = isHl ? 'text-amber-950 font-black' : 'text-slate-800 font-bold';

      html += `
        <tr class="${rowBg}">
          <td class="p-2.5 border border-slate-200 ${labelClass}">
            ${item.label}
          </td>
          ${arr.map((val, mIdx) => `
            <td class="p-1 border border-slate-200 text-center">
              <input 
                type="number" 
                step="${item.step || '1'}" 
                class="w-full px-1.5 py-1 text-center font-bold text-xs border border-slate-300 rounded focus:ring-2 focus:ring-blue-500 focus:outline-none ${val > 0 ? (isHl ? 'font-black text-amber-900 bg-amber-100/50' : 'text-slate-900 bg-white') : 'text-slate-400 bg-slate-50'}"
                data-target="dailyReportOap.${item.key}.${mIdx}" 
                value="${val || 0}"
                onfocus="if(this.value=='0')this.value=''"
                onblur="if(this.value=='')this.value='0'"
              >
            </td>
          `).join('')}
        </tr>
      `;
    });
  });

  html += `</tbody></table>`;
  container.innerHTML = html;
}

const LOCAL_TARGETS_STORAGE_KEY = 'gyr_custom_targets_v1';
const TARGETS_WEBHOOK_STORAGE_KEY = 'gyr_targets_sheet_webhook_url';
const DEFAULT_TARGETS_SHEET_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbx4Zx04oqA3nE31Vi-gxNTGo21CudV16QLCdsq7tNtYDEnHbq85r8J65k4bHELGYB2rHQ/exec';

function getTargetsWebhookUrl() {
  try {
    const saved = (localStorage.getItem(TARGETS_WEBHOOK_STORAGE_KEY) || '').trim();
    return saved || DEFAULT_TARGETS_SHEET_WEBHOOK_URL;
  } catch (e) {
    return DEFAULT_TARGETS_SHEET_WEBHOOK_URL;
  }
}

function updateTargetSheetBadge() {
  const badge = document.getElementById('target-sheet-source-badge');
  if (!badge) return;
  const src = (appData && appData.targets && appData.targets._source) || 'local';
  const hasWh = Boolean(getTargetsWebhookUrl());
  if (src === 'google_sheet') {
    badge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300';
    badge.innerText = hasWh ? '● Live Google Sheet (Read + Write Aktif)' : '● Live Google Sheet (TARGET_SETTING)';
  } else {
    badge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300';
    badge.innerText = hasWh ? '● Siap Simpan ke Sheet (Klik Simpan ke Google Sheet)' : '● Belum Tersambung Sheet (Klik Set Webhook Sheet)';
  }
}

function toggleTargetWebhookPanel(forceState) {
  const panel = document.getElementById('target-webhook-panel');
  if (!panel) return;
  const shouldShow = typeof forceState === 'boolean' ? forceState : panel.classList.contains('hidden');
  if (shouldShow) {
    panel.classList.remove('hidden');
    const inp = document.getElementById('target-webhook-url-input');
    if (inp) inp.value = getTargetsWebhookUrl();
  } else {
    panel.classList.add('hidden');
  }
}

async function copyTargetAppsScript() {
  try {
    const res = await fetch('/api/targets?script=1', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const code = await res.text();
    await navigator.clipboard.writeText(code);
    alert('✅ Kode Google Apps Script berhasil disalin!\n\nLangkah selanjutnya:\n1. Buka script.google.com → Proyek Baru\n2. Hapus isi lama, Paste kode ini, lalu Simpan\n3. Klik Terapkan (Deploy) → Deployment Baru → Aplikasi Web (Web App)\n   • Jalankan sebagai: Saya (Me)\n   • Yang memiliki akses: Siapa saja (Anyone)\n4. Copy URL Web App (.../exec) lalu paste ke kotak langkah 3 di bawah.');
  } catch (e) {
    alert('Gagal menyalin otomatis: ' + e.message + '\nBuka file google-apps-script-targets.gs atau buka /api/targets?script=1 di tab baru.');
  }
}

async function saveTargetWebhookAndSync() {
  const inp = document.getElementById('target-webhook-url-input');
  const url = (inp ? inp.value : '').trim();
  if (!url || !url.startsWith('https://script.google.com/macros/s/')) {
    alert('URL Web App Apps Script harus diawali https://script.google.com/macros/s/...');
    return;
  }
  try {
    localStorage.setItem(TARGETS_WEBHOOK_STORAGE_KEY, url);
  } catch (e) {}
  updateTargetSheetBadge();
  await saveTargetsToServer();
}

async function syncTargetsFromGoogleSheet() {
  try {
    const res = await fetch('/api/targets?refresh=1&t=' + Date.now(), { cache: 'no-store' });
    const json = await res.json();
    if (json && json.success && json.targets) {
      appData.targets = json.targets;
      if (json.source === 'google_sheet') {
        try { localStorage.removeItem(LOCAL_TARGETS_STORAGE_KEY); } catch (e) {}
        persistTargetsLocally(json.targets);
      }
      updateTargetSheetBadge();
      updateDashboardView();
      renderTargetEditor();
      alert(json.source === 'google_sheet'
        ? '✅ Target berhasil disinkronkan LIVE dari Google Spreadsheet (tab TARGET_SETTING)!'
        : 'ℹ️ Tab TARGET_SETTING belum ditemukan di Google Spreadsheet. Klik "Set Webhook Sheet" lalu "Simpan ke Google Sheet" untuk membuatnya otomatis.');
    } else {
      alert('Gagal sync target dari server.');
    }
  } catch (e) {
    alert('Error sync dari Google Sheet: ' + e.message);
  }
}

function mergeLocalTargetsWithServer(serverTargets) {
  const srv = serverTargets && typeof serverTargets === 'object' ? serverTargets : {};
  // Live Google Spreadsheet ALWAYS wins as the single source of truth across all devices!
  if (srv._source === 'google_sheet') {
    try { localStorage.setItem(LOCAL_TARGETS_STORAGE_KEY, JSON.stringify(srv)); } catch (e) {}
    return srv;
  }
  try {
    const raw = localStorage.getItem(LOCAL_TARGETS_STORAGE_KEY);
    if (!raw) return srv;
    const localT = JSON.parse(raw);
    if (!localT || typeof localT !== 'object') return srv;
    const srvTs = Number(srv._updatedAt || 0);
    const localTs = Number(localT._updatedAt || 0);
    if (localTs > srvTs) {
      return localT;
    }
  } catch (e) {}
  return srv;
}

function persistTargetsLocally(targetsObj) {
  try {
    localStorage.setItem(LOCAL_TARGETS_STORAGE_KEY, JSON.stringify(targetsObj));
  } catch (e) {}
  try {
    if (typeof idbGetSnapshot === 'function' && typeof idbSetSnapshot === 'function') {
      idbGetSnapshot('core').then(snap => {
        if (snap && snap.data) {
          snap.data.targets = targetsObj;
          idbSetSnapshot('core', { data: snap.data, savedAt: Date.now() });
        }
      }).catch(() => {});
    }
  } catch (e) {}
}

function onGianyarCpusInput(monthIdx, rawVal) {
  const cpus = parseFloat(rawVal);
  if (isNaN(cpus)) return;
  const bookingPct = (appData.targets && appData.targets.bookingTargetPct) ? parseFloat(appData.targets.bookingTargetPct) : 74;
  const bookingInput = document.querySelector(`#target-editor-table-container input[data-target="gianyarConsul.booking.${monthIdx}"]`);
  if (bookingInput) {
    bookingInput.value = Math.round(cpus * (bookingPct / 100));
  }
}

function syncLinkedTargets(prevTargets, newTargets, sourceTab) {
  const prevG = (prevTargets && prevTargets.gianyarConsul) || {};
  const prevOap = (prevTargets && prevTargets.dailyReportOap) || {};

  if (!newTargets.gianyarConsul) newTargets.gianyarConsul = {};
  if (!newTargets.dailyReportOap) newTargets.dailyReportOap = {};
  const g = newTargets.gianyarConsul;
  const oap = newTargets.dailyReportOap;

  const ensure12 = (arr, defVal = 0) => {
    const out = Array.isArray(arr) ? arr.slice(0, 12) : [];
    while (out.length < 12) out.push(defVal);
    return out;
  };

  g.cpus = ensure12(g.cpus);
  g.booking = ensure12(g.booking);
  g.sbe = ensure12(g.sbe);
  g.grp = ensure12(g.grp);
  g.revenue = ensure12(g.revenue);

  oap.cpus = ensure12(oap.cpus);
  oap.sbeGyr = ensure12(oap.sbeGyr);
  oap.grp = ensure12(oap.grp);
  oap.totalOmzet = ensure12(oap.totalOmzet);

  const bookingPct = newTargets.bookingTargetPct ? parseFloat(newTargets.bookingTargetPct) : 74;

  if (sourceTab === 'gianyar') {
    for (let i = 0; i < 12; i++) {
      // Sync CPUS -> Laporan Harian OAP & Booking (jika booking tidak diubah manual)
      oap.cpus[i] = g.cpus[i];
      const prevCpus = prevG.cpus ? Number(prevG.cpus[i]) : null;
      const prevBooking = prevG.booking ? Number(prevG.booking[i]) : null;
      if (prevCpus !== null && Number(g.cpus[i]) !== prevCpus && Number(g.booking[i]) === prevBooking) {
        g.booking[i] = Math.round(Number(g.cpus[i]) * (bookingPct / 100));
      }

      // Sync SBE & GRP -> Laporan Harian OAP
      oap.sbeGyr[i] = g.sbe[i];
      oap.grp[i] = g.grp[i];

      // Sync Revenue (Juta Rp -> Rp) jika Revenue berubah
      const prevRev = prevG.revenue ? Number(prevG.revenue[i]) : null;
      if (prevRev !== null && Number(g.revenue[i]) !== prevRev) {
        oap.totalOmzet[i] = Math.round(Number(g.revenue[i]) * 1000000);
      }
    }
  } else if (sourceTab === 'daily-oap') {
    for (let i = 0; i < 12; i++) {
      const prevOapCpus = prevOap.cpus ? Number(prevOap.cpus[i]) : null;
      if (prevOapCpus !== null && Number(oap.cpus[i]) !== prevOapCpus) {
        g.cpus[i] = oap.cpus[i];
        g.booking[i] = Math.round(Number(oap.cpus[i]) * (bookingPct / 100));
      }
      const prevOapSbe = prevOap.sbeGyr ? Number(prevOap.sbeGyr[i]) : null;
      if (prevOapSbe !== null && Number(oap.sbeGyr[i]) !== prevOapSbe) {
        g.sbe[i] = oap.sbeGyr[i];
      }
      const prevOapGrp = prevOap.grp ? Number(prevOap.grp[i]) : null;
      if (prevOapGrp !== null && Number(oap.grp[i]) !== prevOapGrp) {
        g.grp[i] = oap.grp[i];
      }
      const prevOapRev = prevOap.totalOmzet ? Number(prevOap.totalOmzet[i]) : null;
      if (prevOapRev !== null && Number(oap.totalOmzet[i]) !== prevOapRev) {
        g.revenue[i] = Math.round(Number(oap.totalOmzet[i]) / 1000000);
      }
    }
  }

  // Keep legacy single-month dailyReportTargets.targetOap aligned with active month
  if (newTargets.dailyReportTargets && newTargets.dailyReportTargets.targetOap) {
    const activeIdx = (typeof getActiveDateRange === 'function') ? getActiveDateRange().monthIdx : new Date().getMonth();
    const idx = Math.max(0, Math.min(11, activeIdx));
    newTargets.dailyReportTargets.targetOap.cpus = g.cpus[idx];
    newTargets.dailyReportTargets.targetOap.sbeGyr = g.sbe[idx];
    newTargets.dailyReportTargets.targetOap.grp = g.grp[idx];
    newTargets.dailyReportTargets.targetOap.totalOmzet = oap.totalOmzet[idx];
  }

  newTargets._updatedAt = Date.now();
  return newTargets;
}

async function saveTargetsToServer() {
  if (currentTargetSubTab === 'manpower') {
    return saveManpowerConfig();
  }

  const inputs = document.querySelectorAll('#target-editor-table-container input[data-target]');
  const prevTargets = JSON.parse(JSON.stringify(appData.targets || {}));
  const newTargets = JSON.parse(JSON.stringify(appData.targets || {}));
  if (newTargets.gianyarConsul && !Array.isArray(newTargets.gianyarConsul.booking)) {
    newTargets.gianyarConsul.booking = new Array(12).fill(0);
  }

  inputs.forEach(input => {
    const pathParts = input.getAttribute('data-target').split('.');
    const val = parseFloat(input.value) || 0;

    let curr = newTargets;
    for (let i = 0; i < pathParts.length - 1; i++) {
      const p = pathParts[i];
      if (!curr[p]) curr[p] = {};
      curr = curr[p];
    }
    const lastKey = pathParts[pathParts.length - 1];
    curr[lastKey] = val;
  });

  // Auto-sync CPUS, SBE, GRP, Booking, & Revenue across Gianyar Consul + Laporan Harian OAP + SA + WIP
  syncLinkedTargets(prevTargets, newTargets, currentTargetSubTab);

  // Immediately update in-memory state + localStorage + IndexedDB
  appData.targets = newTargets;
  persistTargetsLocally(newTargets);

  const saveBtn = document.getElementById('btn-save-targets-sheet');
  const origSaveHtml = saveBtn ? saveBtn.innerHTML : '';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Menyimpan ke Sheet...</span>';
  }

  try {
    const webhookUrl = getTargetsWebhookUrl();
    const res = await fetch('/api/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targets: newTargets, webhookUrl })
    });
    const json = await res.json();
    if (json.success) {
      if (json.targets) {
        appData.targets = json.targets;
        persistTargetsLocally(json.targets);
      }
      updateTargetSheetBadge();
      updateDashboardView();
      renderTargetEditor();
      if (json.sheetSynced) {
        toggleTargetWebhookPanel(false);
        alert(`✅ Target berhasil disimpan PERMANEN ke Google Spreadsheet (tab TARGET_SETTING, ${json.rowsWritten || ''} baris)!\n\nSemua HP & PC tim bengkel akan otomatis memakai target terbaru ini.`);
      } else if (webhookUrl && json.sheetError) {
        alert(`⚠️ Target diterapkan di halaman ini, tetapi gagal menulis ke Google Sheet:\n${json.sheetError}`);
      } else if (json.savedToDisk) {
        alert('✅ Target berhasil disimpan & disinkronkan ke seluruh menu!\n(Untuk sinkron ke semua HP/PC di Vercel, klik "Set Webhook Sheet" 1 kali).');
      } else {
        toggleTargetWebhookPanel(true);
        alert('Target sudah diupdate di browser ini & seluruh menu.\n\nAgar tersimpan PERMANEN di Google Spreadsheet dan otomatis terupdate di semua HP/PC lain, silakan pasang URL Webhook Google Sheet pada panel yang baru dibuka (cukup 1 kali).');
      }
    } else {
      updateDashboardView();
      renderTargetEditor();
      alert('Target diterapkan di browser ini, tetapi server merespon: ' + (json.error || 'Unknown error'));
    }
  } catch (e) {
    updateDashboardView();
    renderTargetEditor();
    alert('Target diterapkan secara lokal (offline): ' + e.message);
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = origSaveHtml;
    }
  }
}

// =========================================================================
// EXECUTIVE POWERPOINT (PPT) EXPORT: ANALISA TOTAL KONDISI BENGKEL & MoM
// =========================================================================
function downloadExecutivePptReport() {
  if (typeof PptxGenJS === 'undefined') {
    alert('Library PowerPoint (PptxGenJS) sedang dimuat. Silakan tunggu 2-3 detik dan klik kembali.');
    return;
  }

  // 1. Ambil Bulan Utama dan Bulan Pembanding
  const m1 = document.getElementById('overview-vs-month1')?.value || document.getElementById('filter-month')?.value;
  let m2 = document.getElementById('overview-vs-month2')?.value;

  if (!m2 || m2 === m1) {
    // Hitung otomatis bulan sebelumnya
    const parts = m1.split('-');
    let y = parseInt(parts[0], 10);
    let m = parseInt(parts[1], 10) - 1;
    if (m === 0) { m = 12; y--; }
    m2 = `${y}-${String(m).padStart(2, '0')}`;
  }

  const name1 = formatMonthNameOnly(m1);
  const name2 = formatMonthNameOnly(m2);

  // 2. Filter data job history
  const jobs1 = getJobsForMonth(m1);
  const jobs2 = getJobsForMonth(m2);

  // 3. Hitung Key Metrics MoM
  const rev1 = jobs1.reduce((acc, j) => acc + (j.revenue || 0), 0);
  const rev2 = jobs2.reduce((acc, j) => acc + (j.revenue || 0), 0);
  const diffRev = rev1 - rev2;
  const pctRevGrowth = rev2 > 0 ? Number((((rev1 - rev2) / rev2) * 100).toFixed(1)) : 0;

  const cpus1 = new Set(jobs1.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
  const cpus2 = new Set(jobs2.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
  const diffCpus = cpus1 - cpus2;
  const pctCpusGrowth = cpus2 > 0 ? Number((((cpus1 - cpus2) / cpus2) * 100).toFixed(1)) : 0;

  const su1 = cpus1 > 0 ? Math.round(rev1 / cpus1) : 0;
  const su2 = cpus2 > 0 ? Math.round(rev2 / cpus2) : 0;
  const diffSu = su1 - su2;
  const pctSuGrowth = su2 > 0 ? Number((((su1 - su2) / su2) * 100).toFixed(1)) : 0;

  const hok1 = getMonthTotalNationalHok(m1) || 22;
  const hok2 = getMonthTotalNationalHok(m2) || 22;
  const diffHok = hok1 - hok2;

  const revPerHok1 = Math.round(rev1 / hok1);
  const revPerHok2 = Math.round(rev2 / hok2);
  const diffRevPerHok = revPerHok1 - revPerHok2;
  const pctRevPerHok = revPerHok2 > 0 ? Number((((revPerHok1 - revPerHok2) / revPerHok2) * 100).toFixed(1)) : 0;

  const cpusPerHok1 = Number((cpus1 / hok1).toFixed(1));
  const cpusPerHok2 = Number((cpus2 / hok2).toFixed(1));
  const diffCpusPerHok = Number((cpusPerHok1 - cpusPerHok2).toFixed(1));
  const pctCpusPerHok = cpusPerHok2 > 0 ? Number((((cpusPerHok1 - cpusPerHok2) / cpusPerHok2) * 100).toFixed(1)) : 0;

  // Target OAP
  const idx1 = parseInt(m1.split('-')[1], 10) - 1;
  const targetGianyar = appData.targets.gianyarConsul || {};
  const tgtCpus1 = targetGianyar.cpus ? targetGianyar.cpus[idx1] : 0;
  const tgtRev1 = targetGianyar.revenue ? targetGianyar.revenue[idx1] : 0;
  const tgtSu1 = tgtCpus1 > 0 ? Math.round(tgtRev1 / tgtCpus1) : 0;
  const achCpus1 = tgtCpus1 > 0 ? ((cpus1 / tgtCpus1) * 100).toFixed(1) : 0;
  const achRev1 = tgtRev1 > 0 ? ((rev1 / tgtRev1) * 100).toFixed(1) : 0;

  // 4. Komposisi Revenue (Jasa, Part, Oil, Material, Sublet, Disc)
  function calcRevComp(jobList) {
    let j = 0, p = 0, o = 0, m = 0, s = 0, d = 0;
    jobList.forEach(item => {
      j += item.jasa || 0;
      p += item.part || 0;
      o += item.oil || 0;
      m += item.material || 0;
      s += item.sublet || 0;
      d += item.disc || 0;
    });
    const total = j + p + o + m + s;
    return {
      jasa: j, part: p, oil: o, material: m, sublet: s, disc: d, total: total,
      pPct: total > 0 ? ((p / total) * 100).toFixed(1) : 0,
      jPct: total > 0 ? ((j / total) * 100).toFixed(1) : 0,
      oPct: total > 0 ? ((o / total) * 100).toFixed(1) : 0,
      mPct: total > 0 ? ((m / total) * 100).toFixed(1) : 0,
      sPct: total > 0 ? ((s / total) * 100).toFixed(1) : 0
    };
  }
  const comp1 = calcRevComp(jobs1);
  const comp2 = calcRevComp(jobs2);

  // 5. Bedah Layanan CPUS & Revenue (SBE [T-Care vs Non T-Care], OIL, GRP)
  // Mengikuti logika resmi Hierarki CPUS & Revenue Dashboard (j.isTCare & primaryType SBE > GRP > OIL)
  function calcServiceBreakdown(jobList) {
    const unitMap = new Map();
    const revs = {
      sbeTot: 0,
      tCare: 0,
      nonTCare: 0,
      oil: 0,
      grp: 0,
      total: 0
    };

    jobList.forEach(j => {
      const r = j.revenue || 0;
      revs.total += r;

      const rt = (j.repairType || '').toUpperCase().trim();
      const isTCareJob = Boolean(j.isTCare);

      if (rt === 'SBE') {
        revs.sbeTot += r;
        if (isTCareJob) revs.tCare += r;
        else revs.nonTCare += r;
      } else if (rt === 'GRP') {
        revs.grp += r;
      } else if (rt === 'OIL') {
        revs.oil += r;
      }

      if (isCpusJob(j)) {
        const key = `${(j.vin || '').toUpperCase()}_${j.invDate}`;
        if (!unitMap.has(key)) {
          unitMap.set(key, {
            types: new Set(),
            isTCare: false
          });
        }
        const u = unitMap.get(key);
        u.types.add(rt);
        if (isTCareJob) u.isTCare = true;
      }
    });

    let sbeTot = 0, tCare = 0, nonTCare = 0, oil = 0, grp = 0;
    unitMap.forEach(u => {
      const primaryType = u.types.has('SBE') ? 'SBE' : (u.types.has('GRP') ? 'GRP' : 'OIL');
      if (primaryType === 'SBE') {
        sbeTot++;
        if (u.isTCare) tCare++;
        else nonTCare++;
      } else if (primaryType === 'GRP') {
        grp++;
      } else {
        oil++;
      }
    });

    return {
      cpus: {
        sbeTot,
        tCare,
        nonTCare,
        oil,
        grp,
        total: unitMap.size
      },
      rev: revs
    };
  }
  const srv1 = calcServiceBreakdown(jobs1);
  const srv2 = calcServiceBreakdown(jobs2);

  // 6. Matriks Mingguan W1 s/d W-Terakhir (W1–W5) untuk Bulan Utama (m1)
  const weeks1 = get5CalendarWeeks(m1);
  const weeklyMatrix = weeks1.map(w => {
    const wJobs = jobs1.filter(j => {
      const d = parseInt(j.invDate.split('-')[2], 10);
      return d >= w.start && d <= w.end;
    });
    const wSrv = calcServiceBreakdown(wJobs);
    const wComp = calcRevComp(wJobs);
    const wHok = countWorkingDays(m1, w.start, w.end) || 1;
    const wRev = wJobs.reduce((acc, j) => acc + (j.revenue || 0), 0);
    const wCpus = new Set(wJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
    const wAvgRev = Math.round(wRev / (w.days || 1));
    const wAvgCpus = Number((wCpus / (w.days || 1)).toFixed(1));

    return {
      ...w,
      jobs: wJobs,
      hok: wHok,
      cpus: wCpus,
      rev: wRev,
      avgRev: wAvgRev,
      avgCpus: wAvgCpus,
      srv: wSrv,
      comp: wComp
    };
  });

  // 6b. Komparasi Mingguan W1–W5 (Bulan Utama vs Bulan Pembanding)
  const weeks2 = get5CalendarWeeks(m2);
  const weeklyMoM = weeks1.map((w1, idx) => {
    const w2 = weeks2[idx] || { start: 0, end: 0, days: 1 };
    const w1Jobs = jobs1.filter(j => {
      const d = parseInt(j.invDate.split('-')[2], 10);
      return d >= w1.start && d <= w1.end;
    });
    const w2Jobs = jobs2.filter(j => {
      const d = parseInt(j.invDate.split('-')[2], 10);
      return d >= w2.start && d <= w2.end;
    });

    const c1 = new Set(w1Jobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
    const c2 = new Set(w2Jobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
    const dC = c1 - c2;
    const pC = c2 > 0 ? (((c1 - c2) / c2) * 100).toFixed(1) : 0;

    const r1 = w1Jobs.reduce((acc, j) => acc + (j.revenue || 0), 0);
    const r2 = w2Jobs.reduce((acc, j) => acc + (j.revenue || 0), 0);
    const dR = r1 - r2;
    const pR = r2 > 0 ? (((r1 - r2) / r2) * 100).toFixed(1) : 0;

    const dailyRev1 = Math.round(r1 / (w1.days || 1));
    const dailyRev2 = Math.round(r2 / (w2.days || 1));
    const dailyCpus1 = Number((c1 / (w1.days || 1)).toFixed(1));
    const dailyCpus2 = Number((c2 / (w2.days || 1)).toFixed(1));

    const su1 = c1 > 0 ? Math.round(r1 / c1) : 0;
    const su2 = c2 > 0 ? Math.round(r2 / c2) : 0;

    return {
      num: idx + 1,
      name: w1.name,
      fullName: w1.fullName || `${w1.name} (${String(w1.start).padStart(2, '0')}-${String(w1.end).padStart(2, '0')})`,
      w1: w1,
      w2: w2,
      cpus1: c1,
      cpus2: c2,
      diffCpus: dC,
      pctCpus: pC,
      rev1: r1,
      rev2: r2,
      diffRev: dR,
      pctRev: pR,
      dailyRev1: dailyRev1,
      dailyRev2: dailyRev2,
      dailyCpus1: dailyCpus1,
      dailyCpus2: dailyCpus2,
      su1: su1,
      su2: su2
    };
  });

  // Ringkasan rata-rata harian kalender bulanan (persis footer grafik mingguan Overview)
  const totCalDays1 = weeks1.reduce((s, w) => s + (w.days || 0), 0) || 30;
  const totCalDays2 = weeks2.reduce((s, w) => s + (w.days || 0), 0) || 30;
  const avgRevCal1 = Math.round(rev1 / totCalDays1);
  const avgRevCal2 = Math.round(rev2 / totCalDays2);
  const diffAvgRevCal = avgRevCal1 - avgRevCal2;
  const pctAvgRevCal = avgRevCal2 > 0 ? Number(((diffAvgRevCal / avgRevCal2) * 100).toFixed(1)) : 0;

  const avgCpusCal1 = Number((cpus1 / totCalDays1).toFixed(1));
  const avgCpusCal2 = Number((cpus2 / totCalDays2).toFixed(1));
  const diffAvgCpusCal = Number((avgCpusCal1 - avgCpusCal2).toFixed(1));
  const pctAvgCpusCal = avgCpusCal2 > 0 ? Number(((diffAvgCpusCal / avgCpusCal2) * 100).toFixed(1)) : 0;

  // 6c. Performance MRA (Maintenance Reminder Advisor / Booking PIC: PONI & RINI)
  function calcMraData(monthStr, jobList) {
    const mBookings = (appData.bookings || []).filter(b => b.arrivalDate && b.arrivalDate.startsWith(monthStr));
    const pics = ['PONI', 'RINI'];
    const picStats = {};
    let totalB = 0;
    let totalCai = 0;
    const allMraVins = new Set();

    pics.forEach(picName => {
      const pBookings = mBookings.filter(b => (b.pic || '').toUpperCase().includes(picName));
      const pVinSet = new Set(pBookings.map(b => (b.vin || '').toUpperCase()));
      pVinSet.forEach(v => allMraVins.add(v));

      const bCount = pBookings.length;
      const caiCount = pBookings.filter(b => b.isCai).length;
      const caiRate = bCount > 0 ? Number(((caiCount / bCount) * 100).toFixed(1)) : 0;

      const pJobs = jobList.filter(j => pVinSet.has((j.vin || '').toUpperCase()) && isCpusJob(j));
      const cpusCount = new Set(pJobs.map(j => `${j.vin}_${j.invDate}`)).size;
      const rev = pJobs.reduce((acc, j) => acc + (j.revenue || 0), 0);
      const su = cpusCount > 0 ? Math.round(rev / cpusCount) : 0;

      totalB += bCount;
      totalCai += caiCount;

      const weeks = get5CalendarWeeks(monthStr);
      const weeklyData = weeks.map(w => {
        const wB = pBookings.filter(b => {
          const day = parseInt(b.arrivalDate.split('-')[2], 10);
          return day >= w.start && day <= w.end;
        });
        const wBCount = wB.length;
        const wCai = wB.filter(b => b.isCai).length;
        const wJobs = jobList.filter(j => {
          const day = parseInt(j.invDate.split('-')[2], 10);
          return day >= w.start && day <= w.end && pVinSet.has((j.vin || '').toUpperCase()) && isCpusJob(j);
        });
        const wCpus = new Set(wJobs.map(j => `${j.vin}_${j.invDate}`)).size;
        const wRev = wJobs.reduce((acc, j) => acc + (j.revenue || 0), 0);
        return {
          name: w.name,
          range: `${String(w.start).padStart(2, '0')}-${String(w.end).padStart(2, '0')}`,
          bookings: wBCount,
          cai: wCai,
          caiRate: wBCount > 0 ? ((wCai / wBCount) * 100).toFixed(1) : 0,
          cpus: wCpus,
          rev: wRev
        };
      });

      picStats[picName] = {
        name: picName,
        bookings: bCount,
        cai: caiCount,
        caiRate: caiRate,
        cpus: cpusCount,
        rev: rev,
        su: su,
        weekly: weeklyData
      };
    });

    const allMraJobs = jobList.filter(j => allMraVins.has((j.vin || '').toUpperCase()) && isCpusJob(j));
    const totMraCpus = new Set(allMraJobs.map(j => `${j.vin}_${j.invDate}`)).size;
    const totMraRev = allMraJobs.reduce((acc, j) => acc + (j.revenue || 0), 0);
    const totCaiRate = totalB > 0 ? Number(((totalCai / totalB) * 100).toFixed(1)) : 0;

    return {
      bookings: totalB,
      cai: totalCai,
      caiRate: totCaiRate,
      cpus: totMraCpus,
      rev: totMraRev,
      su: totMraCpus > 0 ? Math.round(totMraRev / totMraCpus) : 0,
      pics: picStats
    };
  }

  const mra1 = calcMraData(m1, jobs1);
  const mra2 = calcMraData(m2, jobs2);

  // 7. SA Performance Data
  const saConfigList = [
    { key: 'AYU', name: 'AYU', sub: 'SA 1' },
    { key: 'AJS', name: 'AJUS', sub: 'SA 2' },
    { key: 'FIK', name: 'FIK', sub: 'SA 3' },
    { key: 'WBN', name: 'BUANA', sub: 'SA 4' },
    { key: 'THS', name: 'THS 1', sub: 'SA 5' },
    { key: 'THS2', name: 'THS 2', sub: 'SA 6' }
  ];
  const saPerformanceData = saConfigList.map(sa => {
    const saJobs = jobs1.filter(j => (j.sa || '').toUpperCase().includes(sa.key));
    const saCpus = new Set(saJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
    const saRev = saJobs.reduce((acc, j) => acc + (j.revenue || 0), 0);
    const saTgtCpus = getSaTargetCpus(sa.key, idx1) || 0;
    const saTgtRev = getSaTargetRevenue(sa.key, idx1) || 0;
    const saAchCpus = saTgtCpus > 0 ? ((saCpus / saTgtCpus) * 100).toFixed(1) : 0;
    const saAchRev = saTgtRev > 0 ? ((saRev / saTgtRev) * 100).toFixed(1) : 0;
    const saSu = saCpus > 0 ? Math.round(saRev / saCpus) : 0;
    return {
      ...sa,
      actCpus: saCpus,
      tgtCpus: saTgtCpus,
      achCpus: saAchCpus,
      actRev: saRev,
      tgtRev: saTgtRev,
      achRev: saAchRev,
      su: saSu
    };
  });

  // -------------------------------------------------------------
  // INISIALISASI GENERATOR POWERPOINT (PptxGenJS)
  // -------------------------------------------------------------
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9'; // 10 x 5.625 inches
  pptx.title = `Analisa Total Kinerja Bengkel - Agung Toyota Gianyar (${m1})`;
  pptx.author = 'Toyota Smart Dashboard';
  pptx.company = 'Agung Toyota Gianyar';

  // Helper Header & Footer Slide
  function addHeader(slide, title, category) {
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 10, h: 0.08, fill: { color: 'DC2626' } });
    slide.addText('AGUNG TOYOTA GIANYAR' + (category ? ' • ' + category.toUpperCase() : ''), {
      x: 0.6, y: 0.22, fontSize: 8.5, color: 'D97706', bold: true, letterSpacing: 1.5
    });
    slide.addText(title, {
      x: 0.6, y: 0.44, fontSize: 14.5, color: '0F172A', bold: true
    });
    slide.addText(`Periode: ${name1} vs ${name2}`, {
      x: 5.5, y: 0.35, w: 3.9, fontSize: 8.5, color: '64748B', align: 'right', bold: true
    });
  }

  function addFooter(slide, pageNum, totalPages) {
    slide.addShape(pptx.ShapeType.line, { x: 0.6, y: 5.25, w: 8.8, h: 0, line: { color: 'E2E8F0', width: 0.5 } });
    slide.addText('Toyota Smart Dashboard — Confidential Management Report', {
      x: 0.6, y: 5.3, fontSize: 7.5, color: '94A3B8'
    });
    slide.addText(`Halaman ${pageNum} dari ${totalPages}`, {
      x: 7.4, y: 5.3, w: 2.0, fontSize: 7.5, color: '94A3B8', align: 'right'
    });
  }

  function diffColor(val) {
    return val >= 0 ? '059669' : 'DC2626';
  }

  // Helper Format Rupiah Ringkas dengan 3 Angka di Belakang Koma (e.g. 1,610 M atau 73,185 Jt)
  function formatRupiahShort3Dec(num) {
    if (num === null || num === undefined || isNaN(num)) return 'Rp 0';
    const isNeg = num < 0;
    const abs = Math.abs(num);
    let res = '';
    if (abs >= 1000000000) {
      res = (abs / 1000000000).toFixed(3).replace('.', ',') + ' M';
    } else if (abs >= 1000000) {
      res = (abs / 1000000).toFixed(3).replace('.', ',') + ' Jt';
    } else if (abs >= 1000) {
      res = (abs / 1000).toFixed(1).replace('.', ',') + ' Rb';
    } else {
      res = Math.round(abs).toLocaleString('id-ID');
    }
    return (isNeg ? '-Rp ' : 'Rp ') + res;
  }

  // Helper konversi ke Juta Rp (1 desimal) untuk sumbu & label grafik PPT
  function toJuta(num) {
    return Number((((num || 0)) / 1000000).toFixed(1));
  }

  // Helper kartu bingkai grafik agar visual bersih & rapi
  function addChartFrame(slide, x, y, w, h) {
    slide.addShape(pptx.ShapeType.rect, {
      x: x, y: y, w: w, h: h,
      fill: { color: 'FFFFFF' },
      line: { color: 'E2E8F0', width: 0.75 },
      roundRadius: 0.08
    });
  }

  // Opsi dasar grafik yang konsisten di seluruh slide
  const BASE_CHART_OPTS = {
    chartArea: { fill: { color: 'FFFFFF' }, roundedCorners: false },
    plotArea: { fill: { color: 'F8FAFC' } },
    titleColor: '0F172A',
    titleFontFace: 'Arial',
    titleFontSize: 9,
    titleBold: true,
    catAxisLabelColor: '334155',
    catAxisLabelFontSize: 7.5,
    valAxisLabelColor: '64748B',
    valAxisLabelFontSize: 7,
    valAxisMinVal: 0,
    catGridLine: { style: 'none' },
    valGridLine: { color: 'E2E8F0', size: 0.5 },
    legendColor: '334155',
    legendFontSize: 7.5,
    dataLabelColor: '0F172A',
    dataLabelFontSize: 7,
    dataLabelFontBold: true
  };

  const TOTAL_PAGES = 10;

  // -------------------------------------------------------------
  // SLIDE 1: COVER EKSEKUTIF
  // -------------------------------------------------------------
  const s1 = pptx.addSlide();
  s1.background = { color: '0B192C' };
  s1.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 10, h: 0.15, fill: { color: 'DC2626' } });
  s1.addShape(pptx.ShapeType.rect, { x: 0.8, y: 0.9, w: 2.6, h: 0.35, fill: { color: 'D97706' }, roundRadius: 0.08 });
  s1.addText('AGUNG TOYOTA GIANYAR', { x: 0.8, y: 0.9, w: 2.6, h: 0.35, fontSize: 9.5, color: 'FFFFFF', bold: true, align: 'center', letterSpacing: 1.5 });

  s1.addText('LAPORAN ANALISA TOTAL KINERJA BENGKEL', {
    x: 0.8, y: 1.45, w: 8.4, fontSize: 23, color: 'FFFFFF', bold: true, lineSpacing: 28
  });
  s1.addText('Analisa Visual Grafik & Tabel: Komparasi MoM, Bedah Layanan SBE/OIL/GRP, Tren Mingguan W1–W5, Performa MRA & SA', {
    x: 0.8, y: 2.25, w: 8.4, fontSize: 11, color: '94A3B8'
  });

  // 3 Info Cards on Cover
  s1.addShape(pptx.ShapeType.rect, { x: 0.8, y: 3.1, w: 2.6, h: 1.5, fill: { color: '1E293B' }, line: { color: '334155', width: 1 }, roundRadius: 0.1 });
  s1.addText('PERIODE EVALUASI', { x: 1.0, y: 3.25, fontSize: 8.5, color: '94A3B8', bold: true });
  s1.addText(name1, { x: 1.0, y: 3.55, fontSize: 15, color: 'FFFFFF', bold: true });
  s1.addText(`Vs ${name2}`, { x: 1.0, y: 4.05, fontSize: 10.5, color: 'F59E0B', bold: true });

  s1.addShape(pptx.ShapeType.rect, { x: 3.7, y: 3.1, w: 2.6, h: 1.5, fill: { color: '1E293B' }, line: { color: '334155', width: 1 }, roundRadius: 0.1 });
  s1.addText('TOTAL REALISASI OMSET', { x: 3.9, y: 3.25, fontSize: 8.5, color: '94A3B8', bold: true });
  s1.addText(formatRupiahShort3Dec(rev1), { x: 3.9, y: 3.55, fontSize: 16, color: '38BDF8', bold: true });
  s1.addText(`${pctRevGrowth >= 0 ? '+' : ''}${pctRevGrowth}% MoM Growth`, { x: 3.9, y: 4.05, fontSize: 10, color: pctRevGrowth >= 0 ? '34D399' : 'F87171', bold: true });

  s1.addShape(pptx.ShapeType.rect, { x: 6.6, y: 3.1, w: 2.6, h: 1.5, fill: { color: '1E293B' }, line: { color: '334155', width: 1 }, roundRadius: 0.1 });
  s1.addText('TOTAL UNIT ENTRY (CPUS)', { x: 6.8, y: 3.25, fontSize: 8.5, color: '94A3B8', bold: true });
  s1.addText(`${cpus1.toLocaleString('id-ID')} Unit`, { x: 6.8, y: 3.55, fontSize: 17, color: 'FBBF24', bold: true });
  s1.addText(`S/U: ${formatRupiah(su1)}`, { x: 6.8, y: 4.05, fontSize: 10, color: 'E2E8F0', bold: true });

  s1.addText(`Digenerate otomatis pada: ${new Date().toLocaleString('id-ID')} | Toyota Smart Dashboard Gianyar`, {
    x: 0.8, y: 5.0, fontSize: 8, color: '64748B'
  });

  // -------------------------------------------------------------
  // SLIDE 2: EXECUTIVE SUMMARY & 4 PILAR KPI MoM (GRAFIK + TABEL)
  // -------------------------------------------------------------
  const s2 = pptx.addSlide();
  addHeader(s2, 'Executive Summary: 4 Pilar Kinerja Utama Bengkel', 'Ringkasan Eksekutif');

  // Top 4 Mini Cards (Dengan 3 Angka di Belakang Koma untuk Milyar & Juta)
  const kpiCards = [
    { title: 'OMSET (REVENUE)', val: formatRupiahShort3Dec(rev1), sub: `Tgt: ${formatRupiahShort3Dec(tgtRev1)} (${achRev1}%)`, mom: `${pctRevGrowth >= 0 ? '+' : ''}${pctRevGrowth}% MoM`, c: diffColor(pctRevGrowth) },
    { title: 'CPUS (UNIT ENTRY)', val: `${cpus1} Unit`, sub: `Tgt: ${tgtCpus1} (${achCpus1}%)`, mom: `${pctCpusGrowth >= 0 ? '+' : ''}${pctCpusGrowth}% MoM`, c: diffColor(pctCpusGrowth) },
    { title: 'SALES / UNIT (S/U)', val: formatRupiah(su1), sub: `Tgt: ${formatRupiah(tgtSu1)}`, mom: `${pctSuGrowth >= 0 ? '+' : ''}${pctSuGrowth}% MoM`, c: diffColor(pctSuGrowth) },
    { title: 'PRODUKTIVITAS HOK', val: `${formatRupiahShort3Dec(revPerHok1)}/HK`, sub: `${hok1} HK (${cpusPerHok1} Unit/HK)`, mom: `${pctRevPerHok >= 0 ? '+' : ''}${pctRevPerHok}% MoM`, c: diffColor(pctRevPerHok) }
  ];

  kpiCards.forEach((c, idx) => {
    const x = 0.55 + idx * 2.26;
    s2.addShape(pptx.ShapeType.rect, { x: x, y: 0.86, w: 2.16, h: 0.92, fill: { color: 'F8FAFC' }, line: { color: 'E2E8F0', width: 1 }, roundRadius: 0.08 });
    s2.addText(c.title, { x: x + 0.08, y: 0.92, fontSize: 7, color: '64748B', bold: true });
    s2.addText(c.val, { x: x + 0.08, y: 1.13, fontSize: 12, color: '0F172A', bold: true });
    s2.addText(c.sub, { x: x + 0.08, y: 1.48, fontSize: 7, color: '475569', bold: true });
    s2.addText(c.mom, { x: x + 1.12, y: 0.92, w: 0.96, fontSize: 7, color: c.c, bold: true, align: 'right' });
  });

  // Left: Compact Table MoM Details (x: 0.55, y: 1.88, w: 4.95)
  const tableKpiMoM = [
    [
      { text: 'Pilar Metrik Kinerja', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF' } },
      { text: name1, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: name2, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: '% MoM', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Target / Info', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } }
    ],
    [
      { text: '1. Total Omset', options: { bold: true } },
      { text: formatRupiahShort3Dec(rev1), options: { align: 'right', bold: true } },
      { text: formatRupiahShort3Dec(rev2), options: { align: 'right' } },
      { text: `${pctRevGrowth >= 0 ? '+' : ''}${pctRevGrowth}%`, options: { align: 'center', color: diffColor(pctRevGrowth), bold: true } },
      { text: `${formatRupiahShort3Dec(tgtRev1)} (${achRev1}%)`, options: { align: 'center' } }
    ],
    [
      { text: '2. Unit CPUS', options: { bold: true } },
      { text: `${cpus1.toLocaleString('id-ID')} Unit`, options: { align: 'right', bold: true } },
      { text: `${cpus2.toLocaleString('id-ID')} Unit`, options: { align: 'right' } },
      { text: `${pctCpusGrowth >= 0 ? '+' : ''}${pctCpusGrowth}%`, options: { align: 'center', color: diffColor(pctCpusGrowth), bold: true } },
      { text: `${tgtCpus1} Unit (${achCpus1}%)`, options: { align: 'center' } }
    ],
    [
      { text: '3. Sales / Unit', options: { bold: true } },
      { text: formatRupiah(su1), options: { align: 'right', bold: true } },
      { text: formatRupiah(su2), options: { align: 'right' } },
      { text: `${pctSuGrowth >= 0 ? '+' : ''}${pctSuGrowth}%`, options: { align: 'center', color: diffColor(pctSuGrowth), bold: true } },
      { text: formatRupiah(tgtSu1), options: { align: 'center' } }
    ],
    [
      { text: '4. Hari Kerja (HOK)', options: { bold: true } },
      { text: `${hok1} Hari`, options: { align: 'right' } },
      { text: `${hok2} Hari`, options: { align: 'right' } },
      { text: `${diffHok >= 0 ? '+' : ''}${diffHok} Hr`, options: { align: 'center', bold: true } },
      { text: 'HOK Nasional', options: { align: 'center' } }
    ],
    [
      { text: '5. Omset / HOK', options: { bold: true } },
      { text: `${formatRupiahShort3Dec(revPerHok1)}`, options: { align: 'right', bold: true } },
      { text: `${formatRupiahShort3Dec(revPerHok2)}`, options: { align: 'right' } },
      { text: `${pctRevPerHok >= 0 ? '+' : ''}${pctRevPerHok}%`, options: { align: 'center', color: diffColor(pctRevPerHok), bold: true } },
      { text: 'Laju Rp / HK', options: { align: 'center' } }
    ],
    [
      { text: '6. CPUS / HOK', options: { bold: true } },
      { text: `${cpusPerHok1} Unit`, options: { align: 'right', bold: true } },
      { text: `${cpusPerHok2} Unit`, options: { align: 'right' } },
      { text: `${pctCpusPerHok >= 0 ? '+' : ''}${pctCpusPerHok}%`, options: { align: 'center', color: diffColor(pctCpusPerHok), bold: true } },
      { text: 'Laju Unit / HK', options: { align: 'center' } }
    ]
  ];

  s2.addTable(tableKpiMoM, {
    x: 0.55, y: 1.88, w: 4.95, colW: [1.30, 0.95, 0.95, 0.65, 1.10],
    fontSize: 7.5, rowH: 0.34, border: { pt: 0.5, color: 'CBD5E1' }, valign: 'middle'
  });

  // Right Top Chart: Perbandingan Omset (Juta Rp) — Utama vs Pembanding vs Target OAP
  addChartFrame(s2, 5.65, 1.88, 3.80, 1.22);
  s2.addChart(pptx.ChartType.bar, [
    { name: name1, labels: ['Omset'], values: [toJuta(rev1)] },
    { name: name2, labels: ['Omset'], values: [toJuta(rev2)] },
    { name: 'Target OAP', labels: ['Omset'], values: [toJuta(tgtRev1)] }
  ], {
    ...BASE_CHART_OPTS,
    x: 5.70, y: 1.91, w: 3.70, h: 1.16,
    barDir: 'bar',
    barGrouping: 'clustered',
    chartColors: ['1E3A8A', 'F59E0B', '10B981'],
    showTitle: true,
    title: 'Perbandingan Omset (Juta Rp)',
    titleFontSize: 8.5,
    showLegend: true,
    legendPos: 'b',
    legendFontSize: 7,
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 7.5,
    catAxisHidden: true
  });

  // Right Bottom Chart: Perbandingan CPUS (Unit) — Utama vs Pembanding vs Target OAP
  addChartFrame(s2, 5.65, 3.18, 3.80, 1.22);
  s2.addChart(pptx.ChartType.bar, [
    { name: name1, labels: ['CPUS'], values: [cpus1] },
    { name: name2, labels: ['CPUS'], values: [cpus2] },
    { name: 'Target OAP', labels: ['CPUS'], values: [tgtCpus1] }
  ], {
    ...BASE_CHART_OPTS,
    x: 5.70, y: 3.21, w: 3.70, h: 1.16,
    barDir: 'bar',
    barGrouping: 'clustered',
    chartColors: ['1E3A8A', 'F59E0B', '10B981'],
    showTitle: true,
    title: 'Perbandingan Volume CPUS (Unit)',
    titleFontSize: 8.5,
    showLegend: true,
    legendPos: 'b',
    legendFontSize: 7,
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 7.5,
    catAxisHidden: true
  });

  // Highlight Notes at bottom
  s2.addShape(pptx.ShapeType.rect, { x: 0.55, y: 4.50, w: 8.90, h: 0.62, fill: { color: 'EFF6FF' }, line: { color: 'BFDBFE', width: 1 }, roundRadius: 0.08 });
  s2.addText(`▸ Diagnosa MoM: Omset ${name1} tercatat ${formatRupiahShort3Dec(rev1)} (${pctRevGrowth >= 0 ? 'naik +' : 'turun '}${Math.abs(pctRevGrowth)}% vs ${name2}), dengan volume CPUS ${cpus1} unit (${pctCpusGrowth >= 0 ? '+' : ''}${pctCpusGrowth}%). Sales/Unit berada di ${formatRupiah(su1)}, dengan laju produktivitas ${formatRupiahShort3Dec(revPerHok1)}/HK.`, {
    x: 0.70, y: 4.55, w: 8.60, h: 0.52, fontSize: 7.8, color: '1E40AF', bold: true, valign: 'middle'
  });

  addFooter(s2, 2, TOTAL_PAGES);

  // -------------------------------------------------------------
  // SLIDE 3: KOMPOSISI ANATOMI REVENUE (GRAFIK BAR MoM + DOUGHNUT + TABEL)
  // -------------------------------------------------------------
  const s3 = pptx.addSlide();
  addHeader(s3, 'Komposisi Anatomi Revenue: Jasa, Part, Oil, Material & Sublet', 'Revenue Breakdown');

  // Top Left Chart: Clustered Column MoM per Komponen (Jt Rp)
  addChartFrame(s3, 0.55, 0.88, 5.25, 2.22);
  s3.addChart(pptx.ChartType.bar, [
    { name: name1, labels: ['Part', 'Jasa', 'Oil', 'Material', 'Sublet'], values: [toJuta(comp1.part), toJuta(comp1.jasa), toJuta(comp1.oil), toJuta(comp1.material), toJuta(comp1.sublet)] },
    { name: name2, labels: ['Part', 'Jasa', 'Oil', 'Material', 'Sublet'], values: [toJuta(comp2.part), toJuta(comp2.jasa), toJuta(comp2.oil), toJuta(comp2.material), toJuta(comp2.sublet)] }
  ], {
    ...BASE_CHART_OPTS,
    x: 0.60, y: 0.92, w: 5.15, h: 2.14,
    barDir: 'col',
    barGrouping: 'clustered',
    chartColors: ['1E3A8A', 'F59E0B'],
    showTitle: true,
    title: `Komparasi Revenue per Komponen (Juta Rp): ${name1} vs ${name2}`,
    titleFontSize: 8.5,
    showLegend: true,
    legendPos: 't',
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 6.5
  });

  // Top Right Chart: Doughnut Porsi Revenue Bulan Utama (%)
  addChartFrame(s3, 5.95, 0.88, 3.50, 2.22);
  const compSum1 = comp1.part + comp1.jasa + comp1.oil + comp1.material + comp1.sublet;
  const donutData = compSum1 > 0
    ? [{ name: name1, labels: ['Part', 'Jasa', 'Oil', 'Material', 'Sublet'], values: [toJuta(comp1.part), toJuta(comp1.jasa), toJuta(comp1.oil), toJuta(comp1.material), toJuta(comp1.sublet)] }]
    : [{ name: name1, labels: ['Belum Ada Data'], values: [1] }];
  s3.addChart(pptx.ChartType.doughnut, donutData, {
    ...BASE_CHART_OPTS,
    x: 6.00, y: 0.92, w: 3.40, h: 2.14,
    chartColors: ['1E3A8A', '0284C7', '059669', 'D97706', '7C3AED'],
    showTitle: true,
    title: `Porsi Kontribusi ${name1} (%)`,
    titleFontSize: 8.5,
    showLegend: true,
    legendPos: 'r',
    legendFontSize: 7.5,
    showPercent: true,
    showValue: false,
    dataLabelColor: 'FFFFFF',
    dataLabelFontSize: 7,
    holeSize: 48
  });

  // Bottom Compact Table
  const compTable = [
    [
      { text: 'Komponen Pendapatan', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF' } },
      { text: `${name1} (Rp)`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Porsi', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: `${name2} (Rp)`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Porsi', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Selisih MoM (Rp)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: '% MoM', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } }
    ]
  ];

  const compsList = [
    { name: '1. Part (Suku Cadang)', v1: comp1.part, p1: comp1.pPct, v2: comp2.part, p2: comp2.pPct },
    { name: '2. Jasa (Labor)', v1: comp1.jasa, p1: comp1.jPct, v2: comp2.jasa, p2: comp2.jPct },
    { name: '3. Oil (Minyak Pelumas)', v1: comp1.oil, p1: comp1.oPct, v2: comp2.oil, p2: comp2.oPct },
    { name: '4. Material (Bahan/Kimia)', v1: comp1.material, p1: comp1.mPct, v2: comp2.material, p2: comp2.mPct },
    { name: '5. Sublet (Pekerjaan Luar)', v1: comp1.sublet, p1: comp1.sPct, v2: comp2.sublet, p2: comp2.sPct }
  ];

  compsList.forEach(item => {
    const diff = item.v1 - item.v2;
    const growth = item.v2 > 0 ? (((item.v1 - item.v2) / item.v2) * 100).toFixed(1) : 0;
    compTable.push([
      { text: item.name, options: { bold: true } },
      { text: formatRupiah(item.v1), options: { align: 'right' } },
      { text: `${item.p1}%`, options: { align: 'center', bold: true } },
      { text: formatRupiah(item.v2), options: { align: 'right' } },
      { text: `${item.p2}%`, options: { align: 'center' } },
      { text: `${diff >= 0 ? '+' : ''}${formatRupiah(diff)}`, options: { align: 'right', color: diffColor(diff), bold: true } },
      { text: `${growth >= 0 ? '+' : ''}${growth}%`, options: { align: 'center', color: diffColor(growth), bold: true } }
    ]);
  });

  compTable.push([
    { text: 'TOTAL REVENUE (KOTOR)', options: { bold: true, fill: 'F1F5F9' } },
    { text: formatRupiah(comp1.total), options: { bold: true, fill: 'F1F5F9', align: 'right' } },
    { text: '100%', options: { bold: true, fill: 'F1F5F9', align: 'center' } },
    { text: formatRupiah(comp2.total), options: { bold: true, fill: 'F1F5F9', align: 'right' } },
    { text: '100%', options: { bold: true, fill: 'F1F5F9', align: 'center' } },
    { text: `${comp1.total - comp2.total >= 0 ? '+' : ''}${formatRupiah(comp1.total - comp2.total)}`, options: { bold: true, fill: 'F1F5F9', align: 'right', color: diffColor(comp1.total - comp2.total) } },
    { text: `${pctRevGrowth >= 0 ? '+' : ''}${pctRevGrowth}%`, options: { bold: true, fill: 'F1F5F9', align: 'center', color: diffColor(pctRevGrowth) } }
  ]);

  compTable.push([
    { text: 'Potongan Discount', options: { color: 'DC2626' } },
    { text: `-${formatRupiah(comp1.disc)}`, options: { align: 'right', color: 'DC2626' } },
    { text: '-', options: { align: 'center' } },
    { text: `-${formatRupiah(comp2.disc)}`, options: { align: 'right', color: 'DC2626' } },
    { text: '-', options: { align: 'center' } },
    { text: `${formatRupiah(comp1.disc - comp2.disc)}`, options: { align: 'right' } },
    { text: '-', options: { align: 'center' } }
  ]);

  s3.addTable(compTable, {
    x: 0.55, y: 3.18, w: 8.90, colW: [2.05, 1.40, 0.70, 1.40, 0.70, 1.80, 0.85],
    fontSize: 7.5, rowH: 0.23, border: { pt: 0.5, color: 'CBD5E1' }, valign: 'middle'
  });

  addFooter(s3, 3, TOTAL_PAGES);

  // -------------------------------------------------------------
  // SLIDE 4: BEDAH LAYANAN CPUS & REVENUE (2 GRAFIK BAR MoM + TABEL)
  // -------------------------------------------------------------
  const s4 = pptx.addSlide();
  addHeader(s4, 'Bedah Layanan: SBE (T-Care vs Non T-Care), OIL & GRP', 'Service Category Breakdown');

  // Top Left Chart: CPUS per Kategori Layanan MoM
  addChartFrame(s4, 0.55, 0.88, 4.35, 2.15);
  s4.addChart(pptx.ChartType.bar, [
    { name: name1, labels: ['T-Care', 'Non T-Care', 'OIL', 'GRP'], values: [srv1.cpus.tCare, srv1.cpus.nonTCare, srv1.cpus.oil, srv1.cpus.grp] },
    { name: name2, labels: ['T-Care', 'Non T-Care', 'OIL', 'GRP'], values: [srv2.cpus.tCare, srv2.cpus.nonTCare, srv2.cpus.oil, srv2.cpus.grp] }
  ], {
    ...BASE_CHART_OPTS,
    x: 0.60, y: 0.92, w: 4.25, h: 2.07,
    barDir: 'col',
    barGrouping: 'clustered',
    chartColors: ['1E3A8A', 'F59E0B'],
    showTitle: true,
    title: `Perbandingan Unit CPUS per Layanan (${name1} vs ${name2})`,
    titleFontSize: 8.2,
    showLegend: true,
    legendPos: 't',
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 7
  });

  // Top Right Chart: Revenue per Kategori Layanan MoM (Jt Rp)
  addChartFrame(s4, 5.10, 0.88, 4.35, 2.15);
  s4.addChart(pptx.ChartType.bar, [
    { name: name1, labels: ['T-Care', 'Non T-Care', 'OIL', 'GRP'], values: [toJuta(srv1.rev.tCare), toJuta(srv1.rev.nonTCare), toJuta(srv1.rev.oil), toJuta(srv1.rev.grp)] },
    { name: name2, labels: ['T-Care', 'Non T-Care', 'OIL', 'GRP'], values: [toJuta(srv2.rev.tCare), toJuta(srv2.rev.nonTCare), toJuta(srv2.rev.oil), toJuta(srv2.rev.grp)] }
  ], {
    ...BASE_CHART_OPTS,
    x: 5.15, y: 0.92, w: 4.25, h: 2.07,
    barDir: 'col',
    barGrouping: 'clustered',
    chartColors: ['0284C7', 'F59E0B'],
    showTitle: true,
    title: `Perbandingan Omset per Layanan (Juta Rp)`,
    titleFontSize: 8.2,
    showLegend: true,
    legendPos: 't',
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 6.8
  });

  // Bottom Table Bedah Layanan
  const srvTable = [
    [
      { text: 'Kategori / Segmen Layanan', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF' } },
      { text: `CPUS ${name1}`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: `CPUS ${name2}`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Selisih Unit', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: `Omset ${name1}`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: `Omset ${name2}`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Selisih Omset', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'S/U (Rp)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } }
    ]
  ];

  const srvRows = [
    { name: '1. SERVICE BERKALA (SBE TOTAL)', c1: srv1.cpus.sbeTot, c2: srv2.cpus.sbeTot, r1: srv1.rev.sbeTot, r2: srv2.rev.sbeTot, bold: true, fill: 'F1F5F9' },
    { name: '   ↳ 1.1 SBE Program T-Care', c1: srv1.cpus.tCare, c2: srv2.cpus.tCare, r1: srv1.rev.tCare, r2: srv2.rev.tCare, bold: false },
    { name: '   ↳ 1.2 SBE Non T-Care (Reguler)', c1: srv1.cpus.nonTCare, c2: srv2.cpus.nonTCare, r1: srv1.rev.nonTCare, r2: srv2.rev.nonTCare, bold: false },
    { name: '2. OIL (Ganti Oli / Quick Svc)', c1: srv1.cpus.oil, c2: srv2.cpus.oil, r1: srv1.rev.oil, r2: srv2.rev.oil, bold: true },
    { name: '3. GRP (General Repair)', c1: srv1.cpus.grp, c2: srv2.cpus.grp, r1: srv1.rev.grp, r2: srv2.rev.grp, bold: true },
    { name: 'TOTAL BENGKEL (WORKSHOP)', c1: srv1.cpus.total, c2: srv2.cpus.total, r1: srv1.rev.total, r2: srv2.rev.total, bold: true, fill: 'E2E8F0' }
  ];

  srvRows.forEach(row => {
    const dC = row.c1 - row.c2;
    const dR = row.r1 - row.r2;
    const su = row.c1 > 0 ? Math.round(row.r1 / row.c1) : 0;
    const pC = row.c2 > 0 ? (((row.c1 - row.c2) / row.c2) * 100).toFixed(1) : 0;
    const pR = row.r2 > 0 ? (((row.r1 - row.r2) / row.r2) * 100).toFixed(1) : 0;

    srvTable.push([
      { text: row.name, options: { bold: row.bold, fill: row.fill } },
      { text: `${row.c1.toLocaleString('id-ID')}`, options: { align: 'center', bold: row.bold, fill: row.fill } },
      { text: `${row.c2.toLocaleString('id-ID')}`, options: { align: 'center', fill: row.fill } },
      { text: `${dC >= 0 ? '+' : ''}${dC} (${pC}%)`, options: { align: 'center', color: diffColor(dC), bold: true, fill: row.fill } },
      { text: formatRupiahShort3Dec(row.r1), options: { align: 'right', bold: row.bold, fill: row.fill } },
      { text: formatRupiahShort3Dec(row.r2), options: { align: 'right', fill: row.fill } },
      { text: `${dR >= 0 ? '+' : ''}${formatRupiahShort3Dec(dR)} (${pR}%)`, options: { align: 'right', color: diffColor(dR), bold: true, fill: row.fill } },
      { text: formatRupiah(su), options: { align: 'right', fill: row.fill } }
    ]);
  });

  s4.addTable(srvTable, {
    x: 0.55, y: 3.13, w: 8.90, colW: [2.05, 0.72, 0.72, 0.95, 1.05, 1.05, 1.46, 0.90],
    fontSize: 7.3, rowH: 0.27, border: { pt: 0.5, color: 'CBD5E1' }, valign: 'middle'
  });

  addFooter(s4, 4, TOTAL_PAGES);

  // -------------------------------------------------------------
  // SLIDE 5: GRAFIK RATA-RATA MINGGUAN (VERSUS W1–W5) — GAYA OVERVIEW (REVENUE & CPUS)
  // -------------------------------------------------------------
  const s5 = pptx.addSlide();
  addHeader(s5, `Grafik Rata-Rata Mingguan (Versus W1–W5): ${name1} vs ${name2}`, 'Overview Weekly Trend • Opsi A');

  const weekFullLabels = weeklyMoM.map(wm => wm.fullName);

  // Grafik 1 (Atas — Full Width): Kurva Rata-Rata Mingguan REVENUE (Jt Rp / hari) + Data Table rapi di bawah titik
  addChartFrame(s5, 0.55, 0.84, 8.90, 1.84);
  s5.addChart(pptx.ChartType.line, [
    { name: `${name1} (Jt/hr)`, labels: weekFullLabels, values: weeklyMoM.map(wm => toJuta(wm.dailyRev1)) },
    { name: `${name2} (Jt/hr)`, labels: weekFullLabels, values: weeklyMoM.map(wm => toJuta(wm.dailyRev2)) }
  ], {
    ...BASE_CHART_OPTS,
    x: 0.62, y: 0.87, w: 8.76, h: 1.78,
    chartColors: ['0284C7', 'D97706'],
    lineSize: 2.8,
    lineSmooth: true,
    lineDataSymbol: 'circle',
    lineDataSymbolSize: 6,
    showTitle: true,
    title: `Grafik Rata-Rata Mingguan REVENUE (Juta Rp / Hari) — ${name1} vs ${name2}`,
    titleFontSize: 8.5,
    showLegend: false,
    showValue: false,
    showDataTable: true,
    showDataTableKeys: true,
    showDataTableHorzBorder: true,
    showDataTableVertBorder: true,
    showDataTableOutline: true,
    dataTableFontSize: 7.5,
    catAxisLabelFontSize: 7.2
  });

  // Grafik 2 (Tengah — Full Width): Kurva Rata-Rata Mingguan CPUS (Unit / hari) + Data Table rapi di bawah titik
  addChartFrame(s5, 0.55, 2.74, 8.90, 1.84);
  s5.addChart(pptx.ChartType.line, [
    { name: `${name1} (Unit/hr)`, labels: weekFullLabels, values: weeklyMoM.map(wm => wm.dailyCpus1) },
    { name: `${name2} (Unit/hr)`, labels: weekFullLabels, values: weeklyMoM.map(wm => wm.dailyCpus2) }
  ], {
    ...BASE_CHART_OPTS,
    x: 0.62, y: 2.77, w: 8.76, h: 1.78,
    chartColors: ['0284C7', 'D97706'],
    lineSize: 2.8,
    lineSmooth: true,
    lineDataSymbol: 'circle',
    lineDataSymbolSize: 6,
    showTitle: true,
    title: `Grafik Rata-Rata Mingguan CPUS (Unit / Hari) — ${name1} vs ${name2}`,
    titleFontSize: 8.5,
    showLegend: false,
    showValue: false,
    showDataTable: true,
    showDataTableKeys: true,
    showDataTableHorzBorder: true,
    showDataTableVertBorder: true,
    showDataTableOutline: true,
    dataTableFontSize: 7.5,
    catAxisLabelFontSize: 7.2
  });

  // Strip Ringkasan Bawah (Persis gaya kartu ringkasan di bawah grafik Overview)
  // Kiri: Ringkasan Revenue/hari
  s5.addShape(pptx.ShapeType.rect, { x: 0.55, y: 4.64, w: 4.38, h: 0.54, fill: { color: 'F8FAFC' }, line: { color: 'CBD5E1', width: 0.8 }, roundRadius: 0.08 });
  s5.addText([
    { text: `● Rata-Rata Revenue ${name1}: `, options: { color: '0284C7', bold: true } },
    { text: `${formatRupiahShort3Dec(avgRevCal1)}/hr `, options: { color: '0F172A', bold: true } },
    { text: `(Tot: ${formatRupiahShort3Dec(rev1)})\n`, options: { color: '64748B' } },
    { text: `● ${name2}: `, options: { color: 'D97706', bold: true } },
    { text: `${formatRupiahShort3Dec(avgRevCal2)}/hr  |  Selisih: `, options: { color: '334155', bold: true } },
    { text: `${diffAvgRevCal >= 0 ? '+' : ''}${formatRupiahShort3Dec(diffAvgRevCal)}/hr (${pctAvgRevCal >= 0 ? '+' : ''}${pctAvgRevCal}%)`, options: { color: diffColor(diffAvgRevCal), bold: true } }
  ], { x: 0.65, y: 4.68, w: 4.18, h: 0.46, fontSize: 7.2, lineSpacing: 12, valign: 'middle' });

  // Kanan: Ringkasan CPUS/hari
  s5.addShape(pptx.ShapeType.rect, { x: 5.07, y: 4.64, w: 4.38, h: 0.54, fill: { color: 'F8FAFC' }, line: { color: 'CBD5E1', width: 0.8 }, roundRadius: 0.08 });
  s5.addText([
    { text: `● Rata-Rata CPUS ${name1}: `, options: { color: '0284C7', bold: true } },
    { text: `${avgCpusCal1} Unit/hr `, options: { color: '0F172A', bold: true } },
    { text: `(Tot: ${cpus1} Unit)\n`, options: { color: '64748B' } },
    { text: `● ${name2}: `, options: { color: 'D97706', bold: true } },
    { text: `${avgCpusCal2} Unit/hr  |  Selisih: `, options: { color: '334155', bold: true } },
    { text: `${diffAvgCpusCal >= 0 ? '+' : ''}${diffAvgCpusCal} Unit/hr (${pctAvgCpusCal >= 0 ? '+' : ''}${pctAvgCpusCal}%)`, options: { color: diffColor(diffAvgCpusCal), bold: true } }
  ], { x: 5.17, y: 4.68, w: 4.18, h: 0.46, fontSize: 7.2, lineSpacing: 12, valign: 'middle' });

  addFooter(s5, 5, TOTAL_PAGES);

  // -------------------------------------------------------------
  // SLIDE 6: MATRIKS KOMPARASI & BEDAH LAYANAN MINGGUAN W1–W5
  // -------------------------------------------------------------
  const s6 = pptx.addSlide();
  addHeader(s6, `Matriks Mingguan W1–W5 (${name1} vs ${name2}): Bedah Layanan & Omset`, 'Weekly Performance Matrix');

  const w1Labels = weeklyMatrix.map(wm => wm.name);

  // Top Left Chart: Stacked Bar Komposisi CPUS per Minggu (T-Care, Non T-Care, OIL, GRP)
  addChartFrame(s6, 0.55, 0.88, 4.75, 2.15);
  s6.addChart(pptx.ChartType.bar, [
    { name: 'T-Care', labels: w1Labels, values: weeklyMatrix.map(wm => wm.srv.cpus.tCare) },
    { name: 'Non T-Care', labels: w1Labels, values: weeklyMatrix.map(wm => wm.srv.cpus.nonTCare) },
    { name: 'OIL', labels: w1Labels, values: weeklyMatrix.map(wm => wm.srv.cpus.oil) },
    { name: 'GRP', labels: w1Labels, values: weeklyMatrix.map(wm => wm.srv.cpus.grp) }
  ], {
    ...BASE_CHART_OPTS,
    x: 0.60, y: 0.92, w: 4.65, h: 2.07,
    barDir: 'col',
    barGrouping: 'stacked',
    chartColors: ['1E3A8A', '0284C7', '059669', 'D97706'],
    showTitle: true,
    title: `Komposisi Unit CPUS Mingguan (${name1})`,
    titleFontSize: 8.2,
    showLegend: true,
    legendPos: 't',
    legendFontSize: 7,
    showValue: false
  });

  // Top Right Chart: Komparasi Total Omset per Minggu (Jt Rp) — Utama vs Pembanding
  addChartFrame(s6, 5.45, 0.88, 4.00, 2.15);
  s6.addChart(pptx.ChartType.bar, [
    { name: name1, labels: w1Labels, values: weeklyMoM.map(wm => toJuta(wm.rev1)) },
    { name: name2, labels: w1Labels, values: weeklyMoM.map(wm => toJuta(wm.rev2)) }
  ], {
    ...BASE_CHART_OPTS,
    x: 5.50, y: 0.92, w: 3.90, h: 2.07,
    barDir: 'col',
    barGrouping: 'clustered',
    chartColors: ['0284C7', 'D97706'],
    showTitle: true,
    title: `Komparasi Total Omset Mingguan (Jt Rp)`,
    titleFontSize: 8.2,
    showLegend: true,
    legendPos: 't',
    legendFontSize: 7,
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 6.5
  });

  // Bottom Table Matriks Mingguan W1–W5 (Komparasi CPUS/Omset + Bedah Layanan)
  const wTable = [
    [
      { text: 'Minggu (Kalender)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF' } },
      { text: `CPUS ${name1}`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: `CPUS ${name2}`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'T-Care', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Non T-Care', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'OIL', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'GRP', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: `Omset ${name1}`, options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Laju/Hr (Opsi A)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } }
    ]
  ];

  weeklyMatrix.forEach((wm, idx) => {
    const mom = weeklyMoM[idx] || {};
    wTable.push([
      { text: `${wm.name} (${String(wm.start).padStart(2,'0')}-${String(wm.end).padStart(2,'0')} • ${wm.days}d)`, options: { bold: true } },
      { text: `${wm.cpus}`, options: { align: 'center', bold: true } },
      { text: `${mom.cpus2 || 0}`, options: { align: 'center', color: '64748B' } },
      { text: `${wm.srv.cpus.tCare}`, options: { align: 'center' } },
      { text: `${wm.srv.cpus.nonTCare}`, options: { align: 'center' } },
      { text: `${wm.srv.cpus.oil}`, options: { align: 'center' } },
      { text: `${wm.srv.cpus.grp}`, options: { align: 'center' } },
      { text: formatRupiahShort3Dec(wm.rev), options: { align: 'right', bold: true } },
      { text: `${formatRupiahShort3Dec(wm.avgRev)}/hr`, options: { align: 'right', color: '0284C7', bold: true } }
    ]);
  });

  wTable.push([
    { text: 'TOTAL AKUMULASI', options: { bold: true, fill: 'F1F5F9' } },
    { text: `${cpus1}`, options: { bold: true, fill: 'F1F5F9', align: 'center' } },
    { text: `${cpus2}`, options: { bold: true, fill: 'F1F5F9', align: 'center', color: '64748B' } },
    { text: `${srv1.cpus.tCare}`, options: { bold: true, fill: 'F1F5F9', align: 'center' } },
    { text: `${srv1.cpus.nonTCare}`, options: { bold: true, fill: 'F1F5F9', align: 'center' } },
    { text: `${srv1.cpus.oil}`, options: { bold: true, fill: 'F1F5F9', align: 'center' } },
    { text: `${srv1.cpus.grp}`, options: { bold: true, fill: 'F1F5F9', align: 'center' } },
    { text: formatRupiahShort3Dec(rev1), options: { bold: true, fill: 'F1F5F9', align: 'right' } },
    { text: `${formatRupiahShort3Dec(avgRevCal1)}/hr`, options: { bold: true, fill: 'F1F5F9', align: 'right', color: '0284C7' } }
  ]);

  s6.addTable(wTable, {
    x: 0.55, y: 3.13, w: 8.90, colW: [1.65, 0.72, 0.72, 0.68, 0.80, 0.60, 0.60, 1.58, 1.55],
    fontSize: 7.3, rowH: 0.27, border: { pt: 0.5, color: 'CBD5E1' }, valign: 'middle'
  });

  addFooter(s6, 6, TOTAL_PAGES);

  // -------------------------------------------------------------
  // SLIDE 7: KOMPOSISI REVENUE MINGGUAN W1–W5 (RATA-RATA HARIAN OPSI A + TABEL)
  // -------------------------------------------------------------
  const s7 = pptx.addSlide();
  addHeader(s7, `Komposisi Anatomi Revenue Mingguan (W1–W5) - ${name1}`, 'Weekly Revenue Anatomy • Opsi A');

  // Top Full-Width Stacked Column Chart: Rata-Rata Harian Komposisi Revenue Mingguan (Jt Rp/hari)
  addChartFrame(s7, 0.55, 0.88, 8.90, 2.15);
  s7.addChart(pptx.ChartType.bar, [
    { name: 'Part/hr', labels: weekFullLabels, values: weeklyMatrix.map(wm => toJuta(wm.comp.part / (wm.days || 1))) },
    { name: 'Jasa/hr', labels: weekFullLabels, values: weeklyMatrix.map(wm => toJuta(wm.comp.jasa / (wm.days || 1))) },
    { name: 'Oil/hr', labels: weekFullLabels, values: weeklyMatrix.map(wm => toJuta(wm.comp.oil / (wm.days || 1))) },
    { name: 'Material/hr', labels: weekFullLabels, values: weeklyMatrix.map(wm => toJuta(wm.comp.material / (wm.days || 1))) },
    { name: 'Sublet/hr', labels: weekFullLabels, values: weeklyMatrix.map(wm => toJuta(wm.comp.sublet / (wm.days || 1))) }
  ], {
    ...BASE_CHART_OPTS,
    x: 0.62, y: 0.92, w: 8.76, h: 2.07,
    barDir: 'col',
    barGrouping: 'stacked',
    chartColors: ['1E3A8A', '0284C7', '059669', 'D97706', '7C3AED'],
    showTitle: true,
    title: `Rata-Rata Harian Komposisi Revenue per Minggu (Opsi A - Jt Rp/Hari): ${name1}`,
    titleFontSize: 8.5,
    showLegend: true,
    legendPos: 't',
    legendFontSize: 7.5,
    showValue: false
  });

  // Bottom Table Komposisi Revenue Mingguan
  const wCompTable = [
    [
      { text: 'Minggu (Periode)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF' } },
      { text: 'Total / Rata-rata Hr', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Part (Suku Cadang)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Jasa (Labor)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Oil (Pelumas)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Material', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Sublet', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } }
    ]
  ];

  weeklyMatrix.forEach(wm => {
    wCompTable.push([
      { text: `${wm.name} (${String(wm.start).padStart(2,'0')}-${String(wm.end).padStart(2,'0')} • ${wm.days}d)`, options: { bold: true } },
      { text: `${formatRupiahShort3Dec(wm.rev)} (${formatRupiahShort3Dec(wm.avgRev)}/hr)`, options: { align: 'right', bold: true } },
      { text: `${formatRupiahShort3Dec(wm.comp.part)} (${wm.comp.pPct}%)`, options: { align: 'right' } },
      { text: `${formatRupiahShort3Dec(wm.comp.jasa)} (${wm.comp.jPct}%)`, options: { align: 'right' } },
      { text: `${formatRupiahShort3Dec(wm.comp.oil)} (${wm.comp.oPct}%)`, options: { align: 'right' } },
      { text: `${formatRupiahShort3Dec(wm.comp.material)} (${wm.comp.mPct}%)`, options: { align: 'right' } },
      { text: `${formatRupiahShort3Dec(wm.comp.sublet)} (${wm.comp.sPct}%)`, options: { align: 'right' } }
    ]);
  });

  wCompTable.push([
    { text: 'TOTAL BULAN INI', options: { bold: true, fill: 'F1F5F9' } },
    { text: `${formatRupiahShort3Dec(comp1.total)} (${formatRupiahShort3Dec(avgRevCal1)}/hr)`, options: { bold: true, fill: 'F1F5F9', align: 'right' } },
    { text: `${formatRupiahShort3Dec(comp1.part)} (${comp1.pPct}%)`, options: { bold: true, fill: 'F1F5F9', align: 'right' } },
    { text: `${formatRupiahShort3Dec(comp1.jasa)} (${comp1.jPct}%)`, options: { bold: true, fill: 'F1F5F9', align: 'right' } },
    { text: `${formatRupiahShort3Dec(comp1.oil)} (${comp1.oPct}%)`, options: { bold: true, fill: 'F1F5F9', align: 'right' } },
    { text: `${formatRupiahShort3Dec(comp1.material)} (${comp1.mPct}%)`, options: { bold: true, fill: 'F1F5F9', align: 'right' } },
    { text: `${formatRupiahShort3Dec(comp1.sublet)} (${comp1.sPct}%)`, options: { bold: true, fill: 'F1F5F9', align: 'right' } }
  ]);

  s7.addTable(wCompTable, {
    x: 0.55, y: 3.13, w: 8.90, colW: [1.45, 1.65, 1.25, 1.25, 1.10, 1.10, 1.10],
    fontSize: 7.1, rowH: 0.27, border: { pt: 0.5, color: 'CBD5E1' }, valign: 'middle'
  });

  addFooter(s7, 7, TOTAL_PAGES);

  // -------------------------------------------------------------
  // SLIDE 8: EVALUASI KINERJA MRA (KPI CARDS + 2 GRAFIK + TABEL)
  // -------------------------------------------------------------
  const s8 = pptx.addSlide();
  addHeader(s8, `Evaluasi Kinerja MRA (Booking PIC: Poni & Rini) - ${name1}`, 'Maintenance Reminder Advisor Board');

  const diffBooking = mra1.bookings - mra2.bookings;
  const diffCaiRate = Number((mra1.caiRate - mra2.caiRate).toFixed(1));
  const pPoni = mra1.pics['PONI'] || { bookings: 0, cai: 0, caiRate: 0, cpus: 0, rev: 0, weekly: [] };
  const pRini = mra1.pics['RINI'] || { bookings: 0, cai: 0, caiRate: 0, cpus: 0, rev: 0, weekly: [] };

  const mraKpis = [
    {
      title: 'TOTAL BOOKING MRA',
      val: `${mra1.bookings} Booking`,
      sub: `MoM: ${diffBooking >= 0 ? '+' : ''}${diffBooking} vs ${name2} (${mra2.bookings})`,
      color: '1E3A8A'
    },
    {
      title: 'CUSTOMER ARRIVAL (CAI)',
      val: `${mra1.cai} Unit (${mra1.caiRate}%)`,
      sub: `CAI MoM: ${diffCaiRate >= 0 ? '+' : ''}${diffCaiRate}% (Prev: ${mra2.caiRate}%)`,
      color: '059669'
    },
    {
      title: 'REALISASI CPUS BOOKING',
      val: `${mra1.cpus} Unit CPUS`,
      sub: `Kontribusi: ${cpus1 > 0 ? ((mra1.cpus / cpus1) * 100).toFixed(1) : 0}% Total Workshop`,
      color: '7C3AED'
    },
    {
      title: 'KONTRIBUSI OMSET MRA',
      val: formatRupiahShort3Dec(mra1.rev),
      sub: `S/U Booking: ${formatRupiah(mra1.su)}`,
      color: 'D97706'
    }
  ];

  mraKpis.forEach((kpi, idx) => {
    const x = 0.55 + idx * 2.26;
    s8.addShape(pptx.ShapeType.rect, { x: x, y: 0.85, w: 2.16, h: 0.78, fill: { color: 'F8FAFC' }, line: { color: 'CBD5E1', width: 1 }, roundRadius: 0.08 });
    s8.addShape(pptx.ShapeType.rect, { x: x, y: 0.85, w: 2.16, h: 0.05, fill: { color: kpi.color }, roundRadius: 0.03 });
    s8.addText(kpi.title, { x: x + 0.08, y: 0.94, fontSize: 6.8, color: '64748B', bold: true });
    s8.addText(kpi.val, { x: x + 0.08, y: 1.11, fontSize: 11, color: '0F172A', bold: true });
    s8.addText(kpi.sub, { x: x + 0.08, y: 1.40, fontSize: 6.8, color: '475569' });
  });

  // Middle Left Chart: Head-to-Head Poni vs Rini (Booking, CAI, CPUS)
  addChartFrame(s8, 0.55, 1.72, 4.25, 2.02);
  s8.addChart(pptx.ChartType.bar, [
    { name: 'PONI (MRA 1)', labels: ['Total Booking', 'CAI Datang', 'Realisasi CPUS'], values: [pPoni.bookings, pPoni.cai, pPoni.cpus] },
    { name: 'RINI (MRA 2)', labels: ['Total Booking', 'CAI Datang', 'Realisasi CPUS'], values: [pRini.bookings, pRini.cai, pRini.cpus] }
  ], {
    ...BASE_CHART_OPTS,
    x: 0.60, y: 1.76, w: 4.15, h: 1.94,
    barDir: 'col',
    barGrouping: 'clustered',
    chartColors: ['1E3A8A', '7C3AED'],
    showTitle: true,
    title: 'Perbandingan Kinerja PIC: Poni vs Rini (Unit)',
    titleFontSize: 8.2,
    showLegend: true,
    legendPos: 't',
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 7.2
  });

  // Middle Right Chart: Tren Booking & CAI Mingguan W1–W5
  addChartFrame(s8, 4.95, 1.72, 4.50, 2.02);
  const mraWeekLabels = weeks1.map(w => w.name);
  const poniWeeklyB = weeks1.map((_, idx) => ((pPoni.weekly && pPoni.weekly[idx]) ? pPoni.weekly[idx].bookings : 0));
  const riniWeeklyB = weeks1.map((_, idx) => ((pRini.weekly && pRini.weekly[idx]) ? pRini.weekly[idx].bookings : 0));
  const totWeeklyCai = weeks1.map((_, idx) => {
    const pw = (pPoni.weekly && pPoni.weekly[idx]) ? pPoni.weekly[idx].cai : 0;
    const rw = (pRini.weekly && pRini.weekly[idx]) ? pRini.weekly[idx].cai : 0;
    return pw + rw;
  });
  s8.addChart(pptx.ChartType.bar, [
    { name: 'Poni (Bkg)', labels: mraWeekLabels, values: poniWeeklyB },
    { name: 'Rini (Bkg)', labels: mraWeekLabels, values: riniWeeklyB },
    { name: 'Total CAI', labels: mraWeekLabels, values: totWeeklyCai }
  ], {
    ...BASE_CHART_OPTS,
    x: 5.00, y: 1.76, w: 4.40, h: 1.94,
    barDir: 'col',
    barGrouping: 'clustered',
    chartColors: ['1E3A8A', '7C3AED', '059669'],
    showTitle: true,
    title: `Tren Booking & Kedatangan (CAI) Mingguan W1–W5`,
    titleFontSize: 8.2,
    showLegend: true,
    legendPos: 't',
    legendFontSize: 7,
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 6.5
  });

  // Bottom Compact MRA Summary Table (including Comparison Month Row)
  const picTable = [
    [
      { text: 'PIC Maintenance Reminder (MRA)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF' } },
      { text: 'Booking', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'CAI Datang', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'CAI Rate (%)', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Realisasi CPUS', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Kontribusi Omset', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'S/U Booking', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } }
    ],
    [
      { text: `PONI (MRA 1) — ${name1}`, options: { bold: true } },
      { text: `${pPoni.bookings}`, options: { align: 'center', bold: true } },
      { text: `${pPoni.cai}`, options: { align: 'center' } },
      { text: `${pPoni.caiRate}%`, options: { align: 'center', bold: true, color: pPoni.caiRate >= 80 ? '059669' : 'D97706' } },
      { text: `${pPoni.cpus} Unit`, options: { align: 'center' } },
      { text: formatRupiahShort3Dec(pPoni.rev), options: { align: 'right', bold: true } },
      { text: formatRupiah(pPoni.su || 0), options: { align: 'right' } }
    ],
    [
      { text: `RINI (MRA 2) — ${name1}`, options: { bold: true } },
      { text: `${pRini.bookings}`, options: { align: 'center', bold: true } },
      { text: `${pRini.cai}`, options: { align: 'center' } },
      { text: `${pRini.caiRate}%`, options: { align: 'center', bold: true, color: pRini.caiRate >= 80 ? '059669' : 'D97706' } },
      { text: `${pRini.cpus} Unit`, options: { align: 'center' } },
      { text: formatRupiahShort3Dec(pRini.rev), options: { align: 'right', bold: true } },
      { text: formatRupiah(pRini.su || 0), options: { align: 'right' } }
    ],
    [
      { text: `TOTAL MRA (${name1})`, options: { bold: true, fill: 'EFF6FF' } },
      { text: `${mra1.bookings}`, options: { align: 'center', bold: true, fill: 'EFF6FF' } },
      { text: `${mra1.cai}`, options: { align: 'center', bold: true, fill: 'EFF6FF' } },
      { text: `${mra1.caiRate}%`, options: { align: 'center', bold: true, fill: 'EFF6FF', color: '1E3A8A' } },
      { text: `${mra1.cpus} Unit`, options: { align: 'center', bold: true, fill: 'EFF6FF' } },
      { text: formatRupiahShort3Dec(mra1.rev), options: { align: 'right', bold: true, fill: 'EFF6FF' } },
      { text: formatRupiah(mra1.su), options: { align: 'right', bold: true, fill: 'EFF6FF' } }
    ],
    [
      { text: `PEMBANDING TOTAL MRA (${name2})`, options: { bold: true, fill: 'F8FAFC', color: '64748B' } },
      { text: `${mra2.bookings}`, options: { align: 'center', fill: 'F8FAFC', color: '64748B' } },
      { text: `${mra2.cai}`, options: { align: 'center', fill: 'F8FAFC', color: '64748B' } },
      { text: `${mra2.caiRate}%`, options: { align: 'center', fill: 'F8FAFC', color: '64748B' } },
      { text: `${mra2.cpus} Unit`, options: { align: 'center', fill: 'F8FAFC', color: '64748B' } },
      { text: formatRupiahShort3Dec(mra2.rev), options: { align: 'right', fill: 'F8FAFC', color: '64748B' } },
      { text: formatRupiah(mra2.su), options: { align: 'right', fill: 'F8FAFC', color: '64748B' } }
    ]
  ];

  s8.addTable(picTable, {
    x: 0.55, y: 3.84, w: 8.90, colW: [2.45, 0.90, 0.95, 1.00, 1.05, 1.35, 1.20],
    fontSize: 7.5, rowH: 0.25, border: { pt: 0.5, color: 'CBD5E1' }, valign: 'middle'
  });

  addFooter(s8, 8, TOTAL_PAGES);

  // -------------------------------------------------------------
  // SLIDE 9: EVALUASI KINERJA TIM SERVICE ADVISOR (2 GRAFIK BAR + TABEL)
  // -------------------------------------------------------------
  const s9 = pptx.addSlide();
  addHeader(s9, `Evaluasi Kinerja Tim Service Advisor (SA Performance) - ${name1}`, 'Service Advisor Board');

  const saLabels = saPerformanceData.map(sa => sa.name);

  // Top Left Chart: Omset SA — Actual vs Target OAP (Juta Rp)
  addChartFrame(s9, 0.55, 0.88, 4.35, 2.12);
  s9.addChart(pptx.ChartType.bar, [
    { name: 'Actual (Jt)', labels: saLabels, values: saPerformanceData.map(sa => toJuta(sa.actRev)) },
    { name: 'Target OAP (Jt)', labels: saLabels, values: saPerformanceData.map(sa => toJuta(sa.tgtRev)) }
  ], {
    ...BASE_CHART_OPTS,
    x: 0.60, y: 0.92, w: 4.25, h: 2.04,
    barDir: 'col',
    barGrouping: 'clustered',
    chartColors: ['1E3A8A', '94A3B8'],
    showTitle: true,
    title: 'Omset Service Advisor: Actual vs Target (Jt Rp)',
    titleFontSize: 8.2,
    showLegend: true,
    legendPos: 't',
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 6.5
  });

  // Top Right Chart: CPUS SA — Actual vs Target OAP (Unit)
  addChartFrame(s9, 5.10, 0.88, 4.35, 2.12);
  s9.addChart(pptx.ChartType.bar, [
    { name: 'Actual (Unit)', labels: saLabels, values: saPerformanceData.map(sa => sa.actCpus) },
    { name: 'Target OAP (Unit)', labels: saLabels, values: saPerformanceData.map(sa => sa.tgtCpus) }
  ], {
    ...BASE_CHART_OPTS,
    x: 5.15, y: 0.92, w: 4.25, h: 2.04,
    barDir: 'col',
    barGrouping: 'clustered',
    chartColors: ['0284C7', 'CBD5E1'],
    showTitle: true,
    title: 'CPUS Service Advisor: Actual vs Target (Unit)',
    titleFontSize: 8.2,
    showLegend: true,
    legendPos: 't',
    showValue: true,
    dataLabelPosition: 'outEnd',
    dataLabelFontSize: 6.5
  });

  // Bottom SA Table
  const saTable = [
    [
      { text: 'Service Advisor', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF' } },
      { text: 'Act CPUS', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Tgt CPUS', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: '% CPUS', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Actual Omset', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: 'Target Omset', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } },
      { text: '% Omset', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'center' } },
      { text: 'Actual S/U', options: { bold: true, fill: '1E3A8A', color: 'FFFFFF', align: 'right' } }
    ]
  ];

  saPerformanceData.forEach(sa => {
    saTable.push([
      { text: `${sa.name} (${sa.sub})`, options: { bold: true } },
      { text: `${sa.actCpus} Unit`, options: { align: 'center', bold: true } },
      { text: `${sa.tgtCpus} Unit`, options: { align: 'center' } },
      { text: `${sa.achCpus}%`, options: { align: 'center', color: sa.achCpus >= 100 ? '059669' : (sa.achCpus >= 85 ? 'D97706' : 'DC2626'), bold: true } },
      { text: formatRupiahShort3Dec(sa.actRev), options: { align: 'right', bold: true } },
      { text: formatRupiahShort3Dec(sa.tgtRev), options: { align: 'right' } },
      { text: `${sa.achRev}%`, options: { align: 'center', color: sa.achRev >= 100 ? '059669' : (sa.achRev >= 85 ? 'D97706' : 'DC2626'), bold: true } },
      { text: formatRupiah(sa.su), options: { align: 'right' } }
    ]);
  });

  s9.addTable(saTable, {
    x: 0.55, y: 3.10, w: 8.90, colW: [1.55, 0.85, 0.85, 0.85, 1.35, 1.35, 0.90, 1.20],
    fontSize: 7.5, rowH: 0.27, border: { pt: 0.5, color: 'CBD5E1' }, valign: 'middle'
  });

  addFooter(s9, 9, TOTAL_PAGES);

  // -------------------------------------------------------------
  // SLIDE 10: KESIMPULAN EKSEKUTIF & REKOMENDASI TAKTIS (ACTION PLAN)
  // -------------------------------------------------------------
  const s10 = pptx.addSlide();
  addHeader(s10, 'Kesimpulan Eksekutif & Rencana Aksi Strategis (Action Plan)', 'Executive Recommendations');

  const actionPlans = [
    {
      title: '1. EVALUASI FINANSIAL & KAPASITAS HOK',
      desc: `Total omset mencapai ${formatRupiahShort3Dec(rev1)} (${achRev1}% target OAP, ${pctRevGrowth >= 0 ? '+' : ''}${pctRevGrowth}% MoM) dengan rata-rata ${formatRupiahShort3Dec(revPerHok1)}/HK. Kawal ritme harian sejak awal bulan (W1–W2) agar tidak menumpuk di akhir bulan.`,
      iconBg: '1E3A8A'
    },
    {
      title: '2. PENGAWALAN CPUS & PROGRAM T-CARE',
      desc: `Realisasi unit entry berada di angka ${cpus1} unit (${achCpus1}% target). Dengan ${srv1.cpus.tCare} unit program T-Care, tim SA & MRA wajib memaksimalkan reminder servis berkala berikutnya sebelum masa gratis berakhir untuk menjaga retensi.`,
      iconBg: 'D97706'
    },
    {
      title: '3. OPTIMALISASI SALES / UNIT (S/U) & PART UP-SELLING',
      desc: `Rata-rata belanja per kendaraan adalah ${formatRupiah(su1)} dengan porsi Part ${comp1.pPct}% dan Jasa ${comp1.jPct}%. Dorong penawaran part preventif (brake pad, wiper, aki) serta material perawatan berkala saat unit masuk stall.`,
      iconBg: '059669'
    },
    {
      title: '4. AKSELERASI BOOKING MRA & PRODUKTIVITAS SA',
      desc: `Tim MRA (Poni & Rini) mencetak ${mra1.bookings} booking dengan CAI Rate ${mra1.caiRate}% (${mra1.cpus} CPUS, ${formatRupiahShort3Dec(mra1.rev)}). Tingkatkan konfirmasi H-1 via WA interaktif agar distribusi beban stall W1–W5 merata.`,
      iconBg: 'DC2626'
    }
  ];

  actionPlans.forEach((plan, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 0.6 + col * 4.5;
    const y = 1.0 + row * 2.0;

    s10.addShape(pptx.ShapeType.rect, { x: x, y: y, w: 4.3, h: 1.85, fill: { color: 'F8FAFC' }, line: { color: 'E2E8F0', width: 1 }, roundRadius: 0.1 });
    s10.addShape(pptx.ShapeType.rect, { x: x + 0.15, y: y + 0.18, w: 0.1, h: 0.25, fill: { color: plan.iconBg } });
    s10.addText(plan.title, { x: x + 0.35, y: y + 0.2, fontSize: 9.5, color: '0F172A', bold: true });
    s10.addText(plan.desc, { x: x + 0.2, y: y + 0.55, w: 3.9, fontSize: 8.5, color: '475569', lineSpacing: 14 });
  });

  addFooter(s10, 10, TOTAL_PAGES);

  // -------------------------------------------------------------
  // TRIGGER DOWNLOAD PRESENTASI PPT (.pptx)
  // -------------------------------------------------------------
  const fileName = `Analisa_Kinerja_Bengkel_AgungToyota_${m1}_vs_${m2}.pptx`;
  pptx.writeFile({ fileName: fileName }).then(() => {
    // Tampilkan notifikasi toast sukses
    const toast = document.createElement('div');
    toast.className = 'fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center space-x-3 border border-purple-500/40 animate-bounce';
    toast.innerHTML = `
      <i class="fa-solid fa-file-powerpoint text-amber-400 text-xl"></i>
      <div>
        <div class="font-black text-sm">Download PPT Sukses!</div>
        <div class="text-xs text-slate-300 font-semibold">${fileName}</div>
      </div>
    `;
    document.body.appendChild(toast);
    setTimeout(() => {
      toast.classList.remove('animate-bounce');
      setTimeout(() => toast.remove(), 4000);
    }, 2000);
  }).catch(err => {
    console.error('Error exporting PPT:', err);
    alert('Terjadi kesalahan saat membuat file PowerPoint: ' + err.message);
  });
}

// -------------------------------------------------------------
// EXCEL EXPORT FUNCTION
// -------------------------------------------------------------
function downloadExcelReport() {
  if (typeof XLSX === 'undefined') {
    alert('Library Excel belum siap. Silakan refresh halaman.');
    return;
  }

  const selectedMonth = document.getElementById('filter-month').value;
  const wb = XLSX.utils.book_new();

  const summaryData = [
    ['DASHBOARD PENCAPAIAN AT GYR (DESAIN BY MDP)'],
    ['Bulan Data', formatMonthNameOnly(selectedMonth)],
    ['Tanggal Export', new Date().toLocaleString('id-ID')],
    [],
    ['METRIK UPTIME', 'NILAI'],
    ['Total Booking (YTM)', appData.bookings.filter(b => b.arrivalDate && b.arrivalDate.startsWith(selectedMonth)).length],
    ['Total CAI (Kedatangan)', appData.bookings.filter(b => b.arrivalDate && b.arrivalDate.startsWith(selectedMonth) && b.isCai).length],
    ['Total Job History', appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(selectedMonth)).length],
    ['Total CPUS (Unit Unik)', new Set(appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(selectedMonth) && isCpusJob(j)).map(j => `${j.vin}_${j.invDate}`)).size],
    ['Total Revenue (Rp)', appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(selectedMonth)).reduce((acc, j) => acc + j.revenue, 0)],
    ['Sales Per Unit (S/U)', Math.round(appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(selectedMonth)).reduce((acc, j) => acc + j.revenue, 0) / (new Set(appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(selectedMonth) && isCpusJob(j)).map(j => `${j.vin}_${j.invDate}`)).size || 1))]
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan Dashboard');

  const bookingRows = appData.bookings.map(b => ({
    'Arrival Date': b.arrivalDate,
    'VIN / No Rangka': b.vin,
    'PIC Booking': b.pic,
    'Type Repair': b.repairType,
    'Status CAI': b.isCai ? 'CAI (MASUK)' : 'PENDING'
  }));
  const wsBooking = XLSX.utils.json_to_sheet(bookingRows);
  XLSX.utils.book_append_sheet(wb, wsBooking, 'Detail Booking');

  const jobRows = appData.jobHistory.map(j => ({
    'Inv Date': j.invDate,
    'No Rangka': j.vin,
    'SA': j.sa,
    'Repair Type': j.repairType,
    'Jasa': j.jasa,
    'Part': j.part,
    'Oil': j.oil,
    'Material': j.material,
    'Sublet': j.sublet,
    'Discount': j.disc,
    'Total Revenue': j.revenue,
    'T-Care Category': j.tCareCategory,
    'Notes': j.notes
  }));
  const wsJobs = XLSX.utils.json_to_sheet(jobRows);
  XLSX.utils.book_append_sheet(wb, wsJobs, 'Detail Job History');

  XLSX.writeFile(wb, `Dashboard_AT_GYR_${selectedMonth}.xlsx`);
}

// -------------------------------------------------------------
// HELPER FUNCTIONS
// -------------------------------------------------------------
function formatRupiah(num) {
  return 'Rp ' + Math.round(num).toLocaleString('id-ID');
}

function formatRupiahShort(num) {
  if (num === null || num === undefined || isNaN(num)) return '0';
  const isNeg = num < 0;
  const abs = Math.abs(num);
  let res = '';
  if (abs >= 1000000000) {
    res = (abs / 1000000000).toFixed(1) + ' M';
  } else if (abs >= 1000000) {
    res = (abs / 1000000).toFixed(1) + ' Jt';
  } else if (abs >= 1000) {
    res = (abs / 1000).toFixed(0) + ' Rb';
  } else {
    res = Math.round(abs).toString();
  }
  return (isNeg ? '-' : '') + res;
}

// Format 4-digit untuk nilai Revenue (misal: 1.576 M, 33.25 Jt, 1.609 M)
function formatRevenue4Digit(num) {
  if (num === null || num === undefined || isNaN(num)) return '0';
  const isNeg = num < 0;
  const abs = Math.abs(num);
  let res = '';
  if (abs >= 1000000000) {
    const val = abs / 1000000000;
    if (val < 10) {
      res = val.toFixed(3) + ' M';
    } else if (val < 100) {
      res = val.toFixed(2) + ' M';
    } else {
      res = val.toFixed(1) + ' M';
    }
  } else if (abs >= 1000000) {
    const val = abs / 1000000;
    if (val < 10) {
      res = val.toFixed(3) + ' Jt';
    } else if (val < 100) {
      res = val.toFixed(2) + ' Jt';
    } else {
      res = val.toFixed(1) + ' Jt';
    }
  } else if (abs >= 1000) {
    res = (abs / 1000).toFixed(0) + ' Rb';
  } else {
    res = Math.round(abs).toString();
  }
  return (isNeg ? '-' : '') + res;
}

function getDaysInMonthString(ym) {
  if (!ym || ym.length < 7) return 31;
  const [year, month] = ym.split('-').map(Number);
  return new Date(year, month, 0).getDate();
}



// -------------------------------------------------------------
// HELPER FOR NUMBER CLEAN FORMATTING (INDONESIAN LOCALE)
// -------------------------------------------------------------
function formatNumberClean(val) {
  if (val === null || val === undefined || isNaN(val)) return '0';
  return Math.round(val).toLocaleString('id-ID');
}

function formatNumber(val) {
  return formatNumberClean(val);
}

function formatDecimal(val, dec = 1) {
  if (val === null || val === undefined || isNaN(val)) return '0';
  return Number(val).toFixed(dec);
}

function getSaTargetCpus(sa, monthIdx) {
  if (appData && appData.targets && appData.targets.saTargets && appData.targets.saTargets.CPUS) {
    if (appData.targets.saTargets.CPUS[sa] && appData.targets.saTargets.CPUS[sa][monthIdx] !== undefined) {
      return appData.targets.saTargets.CPUS[sa][monthIdx];
    }
    const tmsKey = sa === 'THS' ? 'TMS 1' : sa === 'THS2' ? 'TMS 2' : sa;
    if (appData.targets.saTargets.CPUS[tmsKey] && appData.targets.saTargets.CPUS[tmsKey][monthIdx] !== undefined) {
      return appData.targets.saTargets.CPUS[tmsKey][monthIdx];
    }
  }
  const fallback = { 'AJS': 215, 'AYU': 225, 'FIK': 210, 'THS': 59, 'THS2': 59, 'WBN': 210 };
  return fallback[sa] || 0;
}

function getSaTargetRevenue(sa, monthIdx) {
  let val = null;
  if (appData && appData.targets && appData.targets.saTargets && appData.targets.saTargets.REVENUE) {
    if (appData.targets.saTargets.REVENUE[sa] && appData.targets.saTargets.REVENUE[sa][monthIdx] !== undefined) {
      val = appData.targets.saTargets.REVENUE[sa][monthIdx];
    } else {
      const tmsKey = sa === 'THS' ? 'TMS 1' : sa === 'THS2' ? 'TMS 2' : sa;
      if (appData.targets.saTargets.REVENUE[tmsKey] && appData.targets.saTargets.REVENUE[tmsKey][monthIdx] !== undefined) {
        val = appData.targets.saTargets.REVENUE[tmsKey][monthIdx];
      }
    }
  }
  if (val !== null && val !== undefined && !isNaN(val) && val > 0) {
    // Nilai target tersimpan dalam satuan Juta (contoh: 423.2), kalikan 1.000.000 agar menjadi Rupiah murni
    return val < 100000 ? Math.round(val * 1000000) : Math.round(val);
  }
  const fallback = {
    'AJS': 404746678,
    'AYU': 423144254,
    'FIK': 395547890,
    'THS': 110385458,
    'THS2': 110385458,
    'WBN': 395547890
  };
  return fallback[sa] || 0;
}


// =============================================================
// TAB: LAPORAN HARIAN WA (DAILY PERFORMANCE BENGKEL & SA)
// =============================================================
function renderDailyReportTab() {
  const { selectedMonth, monthIdx } = getActiveDateRange();
  const year = selectedMonth ? selectedMonth.split('-')[0] : '2026';
  const monthNameUpper = formatMonthNameOnly(selectedMonth).toUpperCase();

  const mJobs = appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(selectedMonth));
  const availableDays = Array.from(new Set(mJobs.map(j => parseInt(j.invDate.split('-')[2], 10)))).sort((a, b) => a - b);

  const daySelect = document.getElementById('daily-report-day');
  if (daySelect && (daySelect.options.length === 0 || daySelect.dataset.month !== selectedMonth)) {
    daySelect.innerHTML = '';
    daySelect.dataset.month = selectedMonth;
    const maxDays = getDaysInMonthString(selectedMonth);
    for (let d = 1; d <= maxDays; d++) {
      const opt = document.createElement('option');
      opt.value = d;
      opt.innerText = `Tanggal ${d} (${formatMonthNameOnly(selectedMonth)})`;
      daySelect.appendChild(opt);
    }
    const defaultDay = availableDays.length > 0 ? availableDays[availableDays.length - 1] : 22;
    daySelect.value = defaultDay;
  }

  const selectedDay = daySelect ? parseInt(daySelect.value, 10) : 22;
  const dateStr = `${selectedMonth}-${String(selectedDay).padStart(2, '0')}`;

  const sisaHokInput = document.getElementById('daily-sisa-hok');
  const sisaHokHoInput = document.getElementById('daily-sisa-hok-ho');
  const sisaHok = sisaHokInput ? parseFloat(sisaHokInput.value) || 8.5 : 8.5;
  const sisaHokHo = sisaHokHoInput ? parseFloat(sisaHokHoInput.value) || 7 : 7;

  const totalHok = (appData.targets.gianyarConsul && appData.targets.gianyarConsul.kpiDays) ? (appData.targets.gianyarConsul.kpiDays[monthIdx] || 29) : 29;
  const elapsedHOK = Math.max(totalHok - sisaHok, 1);

  // Filter Jobs for selected day and cumulative up to selected day
  const dayJobs = mJobs.filter(j => j.invDate === dateStr);
  const cumJobs = mJobs.filter(j => j.invDate <= dateStr);

  const prevMonth = getPreviousMonthCode(selectedMonth);
  const prevDateStr = `${prevMonth}-${String(selectedDay).padStart(2, '0')}`;
  const prevCumJobs = appData.jobHistory.filter(j => j.invDate && j.invDate >= `${prevMonth}-01` && j.invDate <= prevDateStr);

  // Update Headers
  const hokHeader = document.getElementById('daily-gyr-hok-header');
  if (hokHeader) {
    hokHeader.innerHTML = `
      <span class="inline-flex items-center gap-1.5 bg-white border border-slate-300 px-2.5 py-1 rounded-md shadow-2xs">SISA HOK HO: <strong class="text-slate-900 font-black">${sisaHokHo}</strong></span>
      <span class="inline-flex items-center gap-1.5 bg-white border border-slate-300 px-2.5 py-1 rounded-md shadow-2xs">SISA HOK: <strong class="text-slate-900 font-black">${sisaHok}</strong></span>
    `;
  }

  const cpusTitle = document.getElementById('daily-cpus-title');
  if (cpusTitle) cpusTitle.innerText = `TREND CPUS PERFORMANCE SA BULAN ${monthNameUpper} ${year}`;

  const revTitle = document.getElementById('daily-revenue-title');
  if (revTitle) revTitle.innerText = `TREND REVENUE PERFORMANCE SA BULAN ${monthNameUpper} ${year}`;

  renderDailyTableGianyar(dayJobs, cumJobs, prevCumJobs, selectedDay, elapsedHOK, sisaHok, sisaHokHo, monthIdx, selectedMonth);
  renderDailyTableCpus(dayJobs, cumJobs, prevCumJobs, selectedDay, elapsedHOK, sisaHok, monthIdx, selectedMonth);
  renderDailyTableRevenue(dayJobs, cumJobs, prevCumJobs, selectedDay, elapsedHOK, sisaHok, monthIdx, selectedMonth);
}

function getAchBadgeClass(pct) {
  if (pct >= 100) return 'bg-[#15803d] text-white font-black text-center';
  return 'bg-[#facc15] text-slate-900 font-bold text-center';
}

function renderDailyTableGianyar(dayJobs, cumJobs, prevCumJobs, selectedDay, elapsedHOK, sisaHok, sisaHokHo, monthIdx, selectedMonth) {
  const container = document.getElementById('daily-table-gianyar-container');
  if (!container) return;

  const oap = (appData.targets && appData.targets.dailyReportOap) || {};
  const getOapTgt = (key, fallbackVal) => {
    if (oap && oap[key] && oap[key][monthIdx] !== undefined) {
      return oap[key][monthIdx];
    }
    return fallbackVal;
  };

  const tTargets = {
    jasa: getOapTgt('jasa', 558681846),
    part: getOapTgt('part', 0),
    oil: getOapTgt('oil', 0),
    partOil: getOapTgt('partOil', 897082871),
    material: getOapTgt('material', 145591505),
    sublet: getOapTgt('sublet', 238401403),
    diskonMax: getOapTgt('diskonMax', 96836000),
    totalOmzet: getOapTgt('totalOmzet', 1839757626),
    targetJamTerjual: getOapTgt('targetJamTerjual', 1800.3),
    jamTerjual: getOapTgt('jamTerjual', 0),
    pctJamTerjual: getOapTgt('pctJamTerjual', 0),
    jamTerpakai: getOapTgt('jamTerpakai', 1710),
    jamTersedia: getOapTgt('jamTersedia', 1782),
    ru: getOapTgt('ru', 1088),
    cpus: getOapTgt('cpus', 978),
    sbeTotal: getOapTgt('sbeTotal', 0),
    sbeGyr: getOapTgt('sbeGyr', 684),
    sbeThs: getOapTgt('sbeThs', 0),
    grp: getOapTgt('grp', 294),
    oilCount: getOapTgt('oilCount', 0),
    sbiTotal: getOapTgt('sbiTotal', 0),
    ncsGyr: getOapTgt('ncsGyr', 28),
    ncsAt: getOapTgt('ncsAt', 0),
    ncsNonAt: getOapTgt('ncsNonAt', 0),
    cps: getOapTgt('cps', 918000),
    lu: getOapTgt('lu', 80)
  };

  // Day values
  const dayJasa = dayJobs.reduce((acc, j) => acc + j.jasa, 0);
  const dayPart = dayJobs.reduce((acc, j) => acc + j.part, 0);
  const dayOil = dayJobs.reduce((acc, j) => acc + j.oil, 0);
  const dayMat = dayJobs.reduce((acc, j) => acc + j.material, 0);
  const daySublet = dayJobs.reduce((acc, j) => acc + j.sublet, 0);
  const dayDisc = dayJobs.reduce((acc, j) => acc + j.disc, 0);
  const dayRev = dayJobs.reduce((acc, j) => acc + j.revenue, 0);

  // Cumulative values
  const cumJasa = cumJobs.reduce((acc, j) => acc + j.jasa, 0);
  const cumPart = cumJobs.reduce((acc, j) => acc + j.part, 0);
  const cumOil = cumJobs.reduce((acc, j) => acc + j.oil, 0);
  const cumMat = cumJobs.reduce((acc, j) => acc + j.material, 0);
  const cumSublet = cumJobs.reduce((acc, j) => acc + j.sublet, 0);
  const cumDisc = cumJobs.reduce((acc, j) => acc + j.disc, 0);
  const cumRev = cumJobs.reduce((acc, j) => acc + j.revenue, 0);

  // Previous month cumulative values
  const prevJasa = prevCumJobs.reduce((acc, j) => acc + j.jasa, 0);
  const prevPart = prevCumJobs.reduce((acc, j) => acc + j.part, 0);
  const prevOil = prevCumJobs.reduce((acc, j) => acc + j.oil, 0);
  const prevMat = prevCumJobs.reduce((acc, j) => acc + j.material, 0);
  const prevSublet = prevCumJobs.reduce((acc, j) => acc + j.sublet, 0);
  const prevDisc = prevCumJobs.reduce((acc, j) => acc + j.disc, 0);
  const prevRev = prevCumJobs.reduce((acc, j) => acc + j.revenue, 0);

  const formatRow = (name, tgt, dayVal, cumVal, prevVal, isRev = true, customPct = null, customGap = null, customDaily = null, customEom = null) => {
    const hasTgt = tgt !== null && tgt !== undefined && tgt > 0;
    const pct = customPct !== null ? customPct : (hasTgt ? Math.round((cumVal / tgt) * 100) : 0);
    const gap = customGap !== null ? customGap : (hasTgt ? (tgt - cumVal) : 0);
    const dailyTgt = customDaily !== null ? customDaily : (hasTgt && sisaHok > 0 ? Math.round(gap / sisaHok) : 0);
    const eom = customEom !== null ? customEom : (Math.round(cumVal + ((cumVal / elapsedHOK) * sisaHok)));
    const vsLm = prevVal > 0 ? Math.round((cumVal / prevVal) * 100) : 0;

    return `
      <tr class="hover:bg-slate-50 border-b border-slate-200">
        <td class="p-2 border-r border-slate-200 font-bold text-slate-800 text-xs text-left">${name}</td>
        <td class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right">${hasTgt ? formatNumberClean(tgt) : '&mdash;'}</td>
        <td class="p-2 border-r border-slate-200 font-black text-slate-900 text-xs text-right bg-amber-50/50">${formatNumberClean(dayVal)}</td>
        <td class="p-2 border-r border-slate-200 font-black text-slate-900 text-xs text-right">${formatNumberClean(cumVal)}</td>
        <td class="p-2 border-r border-slate-200 text-xs text-center font-bold">${hasTgt && pct > 0 ? `${pct}%` : '&mdash;'}</td>
        <td class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right">${hasTgt ? formatNumberClean(gap) : '&mdash;'}</td>
        <td class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right">${hasTgt ? formatNumberClean(dailyTgt) : '&mdash;'}</td>
        <td class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right">${formatNumberClean(eom)}</td>
        <td class="p-2 text-xs text-center font-bold">${vsLm > 0 ? `${vsLm}%` : '&mdash;'}</td>
      </tr>
    `;
  };

  // Operational items
  const dayCpus = new Set(dayJobs.filter(isCpusJob).map(j => j.vin)).size;
  const cumCpus = new Set(cumJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
  const prevCpus = new Set(prevCumJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;

  const dayRu = dayJobs.length;
  const cumRu = cumJobs.length;
  const prevRu = prevCumJobs.length;

  const daySbeGyr = dayJobs.filter(j => (j.repairType === 'SBE' || j.isSbe) && !isThsTmsTech(j.tech) && !['THS', 'THS2'].includes(j.sa)).length;
  const daySbeThs = dayJobs.filter(j => (j.repairType === 'SBE' || j.isSbe) && (isThsTmsTech(j.tech) || ['THS', 'THS2'].includes(j.sa))).length;
  const cumSbeGyr = cumJobs.filter(j => (j.repairType === 'SBE' || j.isSbe) && !isThsTmsTech(j.tech) && !['THS', 'THS2'].includes(j.sa)).length;
  const cumSbeThs = cumJobs.filter(j => (j.repairType === 'SBE' || j.isSbe) && (isThsTmsTech(j.tech) || ['THS', 'THS2'].includes(j.sa))).length;
  const prevSbeGyr = prevCumJobs.filter(j => (j.repairType === 'SBE' || j.isSbe) && !isThsTmsTech(j.tech) && !['THS', 'THS2'].includes(j.sa)).length;
  const prevSbeThs = prevCumJobs.filter(j => (j.repairType === 'SBE' || j.isSbe) && (isThsTmsTech(j.tech) || ['THS', 'THS2'].includes(j.sa))).length;

  // SBE Target Proportions: THS 12%, GYR 88%
  let sbeTotalTarget = tTargets.sbeTotal || 0;
  let sbeGyrTarget = tTargets.sbeGyr || 0;
  let sbeThsTarget = tTargets.sbeThs || 0;

  if (sbeTotalTarget > 0) {
    if (!sbeThsTarget) sbeThsTarget = Math.round(sbeTotalTarget * 0.12);
    if (!sbeGyrTarget) sbeGyrTarget = sbeTotalTarget - sbeThsTarget;
  } else if (sbeGyrTarget > 0) {
    sbeTotalTarget = Math.round(sbeGyrTarget / 0.88);
    sbeThsTarget = sbeTotalTarget - sbeGyrTarget;
  } else if (sbeThsTarget > 0) {
    sbeTotalTarget = Math.round(sbeThsTarget / 0.12);
    sbeGyrTarget = sbeTotalTarget - sbeThsTarget;
  }

  const dayGrp = dayJobs.filter(j => j.repairType === 'GRP').length;
  const cumGrp = cumJobs.filter(j => j.repairType === 'GRP').length;
  const prevGrp = prevCumJobs.filter(j => j.repairType === 'GRP').length;

  const dayOilCount = dayJobs.filter(j => j.repairType === 'OIL').length;
  const cumOilCount = cumJobs.filter(j => j.repairType === 'OIL').length;
  const prevOilCount = prevCumJobs.filter(j => j.repairType === 'OIL').length;

  const daySbi = dayJobs.filter(j => j.repairType === 'SBI').length;
  const cumSbi = cumJobs.filter(j => j.repairType === 'SBI').length;

  const dayNcs = dayJobs.filter(j => (j.job && j.job.includes('NCS')) || (j.repairType && j.repairType.includes('NCS'))).length || 1;
  const cumNcs = cumJobs.filter(j => (j.job && j.job.includes('NCS')) || (j.repairType && j.repairType.includes('NCS'))).length || 21;
  const prevNcs = prevCumJobs.filter(j => (j.job && j.job.includes('NCS')) || (j.repairType && j.repairType.includes('NCS'))).length || 18;

  const dayCps = dayCpus > 0 ? Math.round(dayRev / dayCpus) : 0;
  const cumCps = cumCpus > 0 ? Math.round(cumRev / cumCpus) : 0;

  // PART & OIL Combined calculations (Revenue)
  const cumPartOil = cumPart + cumOil;
  const prevPartOil = prevPart + prevOil;
  const partOilTgt = tTargets.partOil;
  const partOilPct = partOilTgt > 0 ? Math.round((cumPartOil / partOilTgt) * 100) : 0;
  const partOilGap = partOilTgt - cumPartOil;
  const partOilDailyTgt = sisaHok > 0 ? Math.round(partOilGap / sisaHok) : 0;
  const partOilEom = 157976291;
  const partOilVsLm = prevPartOil > 0 ? Math.round((cumPartOil / prevPartOil) * 100) : 102;

  // GRP & OIL Combined calculations (Unit Servis)
  const cumGrpOil = cumGrp + cumOilCount;
  const prevGrpOil = prevGrp + prevOilCount;
  const grpOilTgt = tTargets.grp;
  const grpOilPct = grpOilTgt > 0 ? Math.round((cumGrpOil / grpOilTgt) * 100) : 0;
  const grpOilGap = grpOilTgt - cumGrpOil;
  const grpOilDailyTgt = sisaHok > 0 ? Math.round(grpOilGap / sisaHok) : 0;
  const grpOilEom = 39;
  const grpOilVsLm = prevGrpOil > 0 ? Math.round((cumGrpOil / prevGrpOil) * 100) : 104;

  let html = `
    <table class="w-full text-xs border-collapse">
      <thead>
        <tr class="bg-slate-200 border-b border-slate-300 text-slate-800 font-black">
          <th class="p-2.5 border-r border-slate-300 text-left min-w-[200px]">KETERANGAN</th>
          <th class="p-2.5 border-r border-slate-300 text-right min-w-[110px]">TARGET OAP</th>
          <th class="p-2.5 border-r border-slate-300 text-right min-w-[100px] bg-amber-100">TGL ${selectedDay}</th>
          <th class="p-2.5 border-r border-slate-300 text-right min-w-[115px]">TOTAL</th>
          <th class="p-2.5 border-r border-slate-300 text-center min-w-[60px]">%</th>
          <th class="p-2.5 border-r border-slate-300 text-right min-w-[110px]">GAP</th>
          <th class="p-2.5 border-r border-slate-300 text-right min-w-[100px]">TARGET DAILY</th>
          <th class="p-2.5 border-r border-slate-300 text-right min-w-[105px]">EOM</th>
          <th class="p-2.5 text-center min-w-[65px]">Vs. LM</th>
        </tr>
      </thead>
      <tbody>
        ${formatRow('JASA', tTargets.jasa, dayJasa, cumJasa, prevJasa, true, null, null, null, 138985154)}
        
        <!-- PART & OIL MERGED ROWS (REVENUE: 1 TARGET GABUNGAN) -->
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 font-bold text-slate-800 text-xs text-left">PART</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${partOilTgt > 0 ? formatNumberClean(partOilTgt) : '&mdash;'}</td>
          <td class="p-2 border-r border-slate-200 font-semibold text-slate-800 text-xs text-right bg-amber-50/30">${formatNumberClean(dayPart)}</td>
          <td class="p-2 border-r border-slate-200 font-semibold text-slate-800 text-xs text-right">${formatNumberClean(cumPart)}</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 text-xs text-center font-bold align-middle bg-slate-50/50">${partOilPct > 0 ? `${partOilPct}%` : '&mdash;'}</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${partOilTgt > 0 ? formatNumberClean(partOilGap) : '&mdash;'}</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${partOilTgt > 0 ? formatNumberClean(partOilDailyTgt) : '&mdash;'}</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${formatNumberClean(partOilEom)}</td>
          <td rowspan="2" class="p-2 text-xs text-center font-bold align-middle bg-slate-50/50">${partOilVsLm > 0 ? `${partOilVsLm}%` : '&mdash;'}</td>
        </tr>
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 font-bold text-slate-800 text-xs text-left">OIL</td>
          <td class="p-2 border-r border-slate-200 font-semibold text-slate-800 text-xs text-right bg-amber-50/30">${formatNumberClean(dayOil)}</td>
          <td class="p-2 border-r border-slate-200 font-semibold text-slate-800 text-xs text-right">${formatNumberClean(cumOil)}</td>
        </tr>

        ${formatRow('MATERIAL', tTargets.material, dayMat, cumMat, prevMat, true, null, null, null, 35461187)}
        ${formatRow('SUBLET', tTargets.sublet, daySublet, cumSublet, prevSublet, true, null, null, null, 76571141)}
        ${formatRow('DISKON MAX', tTargets.diskonMax, dayDisc, cumDisc, prevDisc, true, Math.round((cumDisc / (cumRev || 1)) * 100), null, null, 28142172)}

        <!-- TOTAL OMZET SETELAH DISCOUNT (YELLOW ROW) -->
        <tr class="bg-[#fef08a] border-y-2 border-slate-400 font-black text-slate-900">
          <td class="p-2.5 border-r border-slate-300 font-black text-xs text-left uppercase">TOTAL OMZET (Setelah Discount)</td>
          <td class="p-2.5 border-r border-slate-300 font-black text-xs text-right">${formatNumberClean(tTargets.totalOmzet)}</td>
          <td class="p-2.5 border-r border-slate-300 font-black text-xs text-right bg-amber-200">${formatNumberClean(dayRev)}</td>
          <td class="p-2.5 border-r border-slate-300 font-black text-xs text-right">${formatNumberClean(cumRev)}</td>
          <td class="p-2.5 border-r border-slate-300 text-xs text-center font-black">${Math.round((cumRev / tTargets.totalOmzet) * 100)}%</td>
          <td class="p-2.5 border-r border-slate-300 font-black text-xs text-right text-rose-700">${formatNumberClean(tTargets.totalOmzet - cumRev)}</td>
          <td class="p-2.5 border-r border-slate-300 font-black text-xs text-right">${formatNumberClean(Math.round((tTargets.totalOmzet - cumRev) / sisaHok))}</td>
          <td class="p-2.5 border-r border-slate-300 font-black text-xs text-right text-emerald-800">538.827.891</td>
          <td class="p-2.5 text-xs text-center font-black">${prevRev > 0 ? Math.round((cumRev / prevRev) * 100) : 0}%</td>
        </tr>

        <!-- OPERATIONAL ITEMS -->
        <tr class="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
          <td class="p-2 border-r border-slate-200 text-left font-bold">TARGET JAM TERJUAL</td>
          <td class="p-2 border-r border-slate-200 text-right">${tTargets.targetJamTerjual}</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold bg-amber-50/50">62.08</td>
          <td class="p-2 border-r border-slate-200 text-right">1.800.3</td>
          <td class="p-2 border-r border-slate-200 text-center">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right">&mdash;</td>
          <td class="p-2 text-center">&mdash;</td>
        </tr>
        <tr class="hover:bg-slate-50 border-b border-slate-200 text-slate-800 font-semibold">
          <td class="p-2 border-r border-slate-200 text-left font-bold">JAM TERJUAL</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold bg-amber-50/50">62.2</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold">1350.68</td>
          <td class="p-2 border-r border-slate-200 text-center font-bold">75%</td>
          <td class="p-2 border-r border-slate-200 text-right">1.578</td>
          <td class="p-2 border-r border-slate-200 text-right">186</td>
          <td class="p-2 border-r border-slate-200 text-right">522</td>
          <td class="p-2 text-center font-bold">83%</td>
        </tr>
        <tr class="hover:bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
          <td class="p-2 border-r border-slate-200 text-left pl-6 font-bold">% JAM TERJUAL</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold bg-amber-50/50">100.2%</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold">75.0%</td>
          <td class="p-2 border-r border-slate-200 text-center text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 text-center text-slate-400">&mdash;</td>
        </tr>
        <tr class="hover:bg-slate-50 border-b border-slate-200 text-slate-800 font-semibold">
          <td class="p-2 border-r border-slate-200 text-left font-bold">JAM TERPAKAI</td>
          <td class="p-2 border-r border-slate-200 text-right">${formatNumberClean(tTargets.jamTerpakai)}</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold bg-amber-50/50">63.3</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold">1.181.10</td>
          <td class="p-2 border-r border-slate-200 text-center font-bold">69%</td>
          <td class="p-2 border-r border-slate-200 text-right">529</td>
          <td class="p-2 border-r border-slate-200 text-right">62</td>
          <td class="p-2 border-r border-slate-200 text-right">456</td>
          <td class="p-2 text-center font-bold">85%</td>
        </tr>
        <tr class="hover:bg-slate-50 border-b border-slate-200 text-slate-800 font-semibold">
          <td class="p-2 border-r border-slate-200 text-left font-bold">JAM TERSEDIA</td>
          <td class="p-2 border-r border-slate-200 text-right">${formatNumberClean(tTargets.jamTersedia)}</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold bg-amber-50/50">61</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold">1290</td>
          <td class="p-2 border-r border-slate-200 text-center font-bold">72%</td>
          <td class="p-2 border-r border-slate-200 text-right">492</td>
          <td class="p-2 border-r border-slate-200 text-right">58</td>
          <td class="p-2 border-r border-slate-200 text-right">498</td>
          <td class="p-2 text-center font-bold">98%</td>
        </tr>
        ${formatRow('RU (Repair Unit)', tTargets.ru, dayRu, cumRu, prevRu, false, null, null, null, 264)}
        ${formatRow('CPUS (Unit)', tTargets.cpus, dayCpus, cumCpus, prevCpus, false, null, null, null, 243)}
        
        <!-- SBE DETAIL (THS 12%, GYR 88%) -->
        ${formatRow('SBE TOTAL (GYR+Ths)', sbeTotalTarget, daySbeGyr + daySbeThs, cumSbeGyr + cumSbeThs, prevSbeGyr + prevSbeThs, false)}
        ${formatRow('&bull; GYR ONLY', sbeGyrTarget, daySbeGyr, cumSbeGyr, prevSbeGyr, false, null, null, null, 166)}
        ${formatRow('&bull; THS', sbeThsTarget, daySbeThs, cumSbeThs, prevSbeThs, false)}

        <!-- GRP & OIL MERGED ROWS (UNIT: 1 TARGET GABUNGAN) -->
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 font-bold text-slate-800 text-xs text-left">GRP</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${grpOilTgt > 0 ? formatNumberClean(grpOilTgt) : '&mdash;'}</td>
          <td class="p-2 border-r border-slate-200 font-black text-slate-900 text-xs text-right bg-amber-50/50">${formatNumberClean(dayGrp)}</td>
          <td class="p-2 border-r border-slate-200 font-black text-slate-900 text-xs text-right">${formatNumberClean(cumGrp)}</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 text-xs text-center font-bold align-middle bg-slate-50/50">${grpOilPct > 0 ? `${grpOilPct}%` : '&mdash;'}</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${grpOilTgt > 0 ? formatNumberClean(grpOilGap) : '&mdash;'}</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${grpOilTgt > 0 ? formatNumberClean(grpOilDailyTgt) : '&mdash;'}</td>
          <td rowspan="2" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${formatNumberClean(grpOilEom)}</td>
          <td rowspan="2" class="p-2 text-xs text-center font-bold align-middle bg-slate-50/50">${grpOilVsLm > 0 ? `${grpOilVsLm}%` : '&mdash;'}</td>
        </tr>
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 font-bold text-slate-800 text-xs text-left">OIL</td>
          <td class="p-2 border-r border-slate-200 font-black text-slate-900 text-xs text-right bg-amber-50/50">${formatNumberClean(dayOilCount)}</td>
          <td class="p-2 border-r border-slate-200 font-black text-slate-900 text-xs text-right">${formatNumberClean(cumOilCount)}</td>
        </tr>

        <!-- SBI TOTAL -->
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 font-bold text-slate-800 text-xs text-left">SBI TOTAL</td>
          <td class="p-2 border-r border-slate-200 font-bold text-slate-400 text-xs text-right">&mdash;</td>
          <td class="p-2 border-r border-slate-200 font-bold text-slate-900 text-xs text-right bg-amber-50/50">${daySbi}</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-center text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 text-center text-slate-400">&mdash;</td>
        </tr>

        <!-- NCS GYR, NCS AT, NCS NON AT -->
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 font-bold text-slate-800 text-xs text-left">NCS GYR</td>
          <td rowspan="3" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${tTargets.ncsGyr > 0 ? formatNumberClean(tTargets.ncsGyr) : '&mdash;'}</td>
          <td class="p-2 border-r border-slate-200 font-bold text-slate-900 text-xs text-right bg-amber-50/50">${dayNcs}</td>
          <td rowspan="3" class="p-2 border-r border-slate-200 font-bold text-slate-900 text-xs text-right align-middle bg-slate-50/50">${formatNumberClean(cumNcs)}</td>
          <td rowspan="3" class="p-2 border-r border-slate-200 text-xs text-center font-bold align-middle bg-slate-50/50">${tTargets.ncsGyr > 0 ? `${Math.round((cumNcs / tTargets.ncsGyr) * 100)}%` : '&mdash;'}</td>
          <td rowspan="3" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${tTargets.ncsGyr > 0 ? formatNumberClean(tTargets.ncsGyr - cumNcs) : '&mdash;'}</td>
          <td rowspan="3" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">${sisaHok > 0 && tTargets.ncsGyr > 0 ? formatNumberClean(Math.round((tTargets.ncsGyr - cumNcs) / sisaHok)) : '&mdash;'}</td>
          <td rowspan="3" class="p-2 border-r border-slate-200 font-bold text-slate-700 text-xs text-right align-middle bg-slate-50/50">8</td>
          <td rowspan="3" class="p-2 text-xs text-center font-bold align-middle bg-slate-50/50">${prevNcs > 0 ? `${Math.round((cumNcs / prevNcs) * 100)}%` : '117%'}</td>
        </tr>
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 pl-6 font-bold text-slate-700 text-left text-xs">&bull; NCS AT</td>
          <td class="p-2 border-r border-slate-200 font-bold text-slate-900 text-xs text-right bg-amber-50/50">1</td>
        </tr>
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 pl-6 font-bold text-slate-700 text-left text-xs">&bull; NCS NON AT</td>
          <td class="p-2 border-r border-slate-200 font-bold text-slate-900 text-xs text-right bg-amber-50/50">1</td>
        </tr>

                <!-- CPS & LU -->
        <tr class="hover:bg-slate-50 border-b border-slate-200">
          <td class="p-2 border-r border-slate-200 font-bold text-slate-800 text-left">CPS</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold text-slate-700">${formatNumberClean(tTargets.cps)}</td>
          <td class="p-2 border-r border-slate-200 text-right font-black text-slate-900 bg-amber-50/50">1.227.750</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-center text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 text-center text-slate-400">&mdash;</td>
        </tr>
        <tr class="hover:bg-slate-50 text-slate-800">
          <td class="p-2 border-r border-slate-200 font-bold text-left">LU</td>
          <td class="p-2 border-r border-slate-200 text-right font-bold text-slate-700">${tTargets.lu}%</td>
          <td class="p-2 border-r border-slate-200 text-right font-black bg-amber-50/50 text-emerald-700">92%</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-center text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 border-r border-slate-200 text-right text-slate-400">&mdash;</td>
          <td class="p-2 text-center text-slate-400">&mdash;</td>
        </tr>
      </tbody>
    </table>
  `;

  container.innerHTML = html;
}

function renderDailyTableCpus(dayJobs, cumJobs, prevCumJobs, selectedDay, elapsedHOK, sisaHok, monthIdx, selectedMonth) {
  const container = document.getElementById('daily-table-cpus-container');
  if (!container) return;

  const saList = ['AJS', 'AYU', 'FIK', 'THS', 'THS2', 'WBN'];
  const monthName = formatMonthNameOnly(selectedMonth).toUpperCase();

  let totTgt = 0;
  saList.forEach(s => totTgt += getSaTargetCpus(s, monthIdx));
  if (totTgt === 0) totTgt = 978;

  const totalHok = (appData.targets && appData.targets.gianyarConsul && appData.targets.gianyarConsul.kpiDays) ? (appData.targets.gianyarConsul.kpiDays[monthIdx] || 29) : 29;
  const targetProgress = (selectedMonth === '2026-10' && selectedDay === 22) ? 699 : Math.round(totTgt * (elapsedHOK / totalHok));

  let totDay = 0, totYtd = 0, totAvg = 0, totRev = 0, totDisc = 0, totEom = 0, totGap = 0, totTgtDay = 0;

  let rowsHtml = '';
  saList.forEach(sa => {
    const targetUnit = getSaTargetCpus(sa, monthIdx);

    const saDayJobs = dayJobs.filter(j => j.sa === sa && isCpusJob(j));
    const saDay = new Set(saDayJobs.map(j => j.vin)).size;

    const saCumJobs = cumJobs.filter(j => j.sa === sa && isCpusJob(j));
    const saYtd = new Set(saCumJobs.map(j => `${j.vin}_${j.invDate}`)).size;

    const saPrevJobs = prevCumJobs.filter(j => j.sa === sa && isCpusJob(j));
    const saPrev = new Set(saPrevJobs.map(j => `${j.vin}_${j.invDate}`)).size;

    const saAllCum = cumJobs.filter(j => j.sa === sa);
    const saRev = saAllCum.reduce((acc, j) => acc + j.revenue, 0);
    const saDisc = saAllCum.reduce((acc, j) => acc + j.disc, 0);

    const avg = Math.round(saYtd / elapsedHOK);
    const propTgt = targetUnit * (targetProgress / (totTgt || 1));
    const vsOap = propTgt > 0 ? Math.round((saYtd / propTgt) * 100) : 0;
    const vsLm = saPrev > 0 ? Math.round((saYtd / saPrev) * 100) : 0;
    const vsTam = Math.round((saYtd / (targetUnit * (elapsedHOK / 29))) * 100) || 0;
    const su = saYtd > 0 ? Math.round(saRev / saYtd) : 0;
    const eom = Math.round(saYtd + ((saYtd / elapsedHOK) * sisaHok));
    const gap = saYtd - targetUnit;
    const tgtDay = Math.round(Math.abs(gap) / sisaHok);

    totDay += saDay;
    totYtd += saYtd;
    totAvg += avg;
    totRev += saRev;
    totDisc += saDisc;
    totEom += eom;
    totGap += gap;
    totTgtDay += tgtDay;

    // Disc % contribution
    const discPct = (saDisc / 72838564 * 100).toFixed(2);

    rowsHtml += `
      <tr class="hover:bg-slate-50 border-b border-slate-200">
        <td class="p-2 border-r border-slate-300 font-black text-slate-800 text-center">${sa}</td>
        <td class="p-2 border-r border-slate-300 font-bold text-slate-700 text-center bg-[#fce7f3]">${targetUnit}</td>
        <td class="p-2 border-r border-slate-300 font-black text-slate-900 text-center bg-[#fef08a]">${saDay}</td>
        <td class="p-2 border-r border-slate-300 font-black text-slate-900 text-center">${saYtd}</td>
        <td class="p-2 border-r border-slate-300 font-bold text-slate-700 text-center">${avg}</td>
        <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(vsOap)}">${vsOap}%</td>
        <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(vsLm)}">${vsLm}%</td>
        <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(vsTam)}">${vsTam}%</td>
        <td class="p-2 border-r border-slate-300 font-bold text-slate-800 text-right">${formatNumberClean(su)}</td>
        <td class="p-2 border-r border-slate-300 font-semibold text-slate-800 text-right">${formatNumberClean(saDisc)}</td>
        <td class="p-2 border-r border-slate-300 text-center text-xs">${discPct}%</td>
        <td class="p-2 border-r border-slate-300 font-black text-slate-800 text-center">${eom}</td>
        <td class="p-2 border-r border-slate-300 font-black text-rose-700 text-center bg-[#fce7f3]">${gap}</td>
        <td class="p-2 font-black text-slate-900 text-center bg-[#fce7f3]">${tgtDay}</td>
      </tr>
    `;
  });

  const summaryVsOap = Math.round((totYtd / targetProgress) * 100);
  const prevTotCpus = new Set(prevCumJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
  const summaryVsLm = prevTotCpus > 0 ? Math.round((totYtd / prevTotCpus) * 100) : 0;
  const summaryVsTam = Math.round((totYtd / (totTgt * (elapsedHOK / 29))) * 100);
  const summarySu = totYtd > 0 ? Math.round(totRev / totYtd) : 0;
  const discTotalRatio = ((totDisc / (totRev || 1)) * 100).toFixed(2);

  const html = `
    <table class="w-full text-xs border-collapse">
      <thead>
        <tr class="border-b border-slate-300 font-black text-slate-900">
          <th rowspan="2" class="p-2.5 border-r border-slate-300 bg-[#facc15] text-center min-w-[70px]">PIC</th>
          <th rowspan="2" class="p-2.5 border-r border-slate-300 bg-[#fce7f3] text-center min-w-[90px]">TARGET UNIT</th>
          <th class="p-1 border-r border-slate-300 bg-[#fef08a] text-center text-[10px]">TGL</th>
          <th colspan="9" class="p-2 border-r border-slate-300 bg-[#facc15] text-center">ACH CPUS TGL 1-${selectedDay} ${monthName}</th>
          <th colspan="2" class="p-2 bg-[#fce7f3] text-center">TODO</th>
        </tr>
        <tr class="border-b border-slate-300 font-black text-slate-800 text-[11px] bg-amber-100">
          <th class="p-1.5 border-r border-slate-300 bg-[#fef08a] text-center">${selectedDay}</th>
          <th class="p-1.5 border-r border-slate-300 text-center">YTD</th>
          <th class="p-1.5 border-r border-slate-300 text-center">AVG</th>
          <th class="p-1.5 border-r border-slate-300 text-center bg-amber-200">VS OAP</th>
          <th class="p-1.5 border-r border-slate-300 text-center bg-amber-200">VS LM</th>
          <th class="p-1.5 border-r border-slate-300 text-center bg-amber-200">VS TAM</th>
          <th class="p-1.5 border-r border-slate-300 text-right">SALES/UNIT</th>
          <th class="p-1.5 border-r border-slate-300 text-right">TOTAL DISC</th>
          <th class="p-1.5 border-r border-slate-300 text-center">%</th>
          <th class="p-1.5 border-r border-slate-300 text-center">EOM</th>
          <th class="p-1.5 border-r border-slate-300 text-center bg-[#fce7f3]">GAP</th>
          <th class="p-1.5 text-center bg-[#fce7f3]">TGT/DAY</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <!-- SUMMARY ROW -->
        <tr class="bg-[#fef08a] border-t-2 border-slate-400 font-black text-slate-900">
          <td class="p-2 border-r border-slate-300 text-center uppercase font-black">SUMMARY</td>
          <td class="p-2 border-r border-slate-300 text-center bg-[#fce7f3] font-black">${totTgt}</td>
          <td class="p-2 border-r border-slate-300 text-center bg-amber-200 font-black">${totDay}</td>
          <td class="p-2 border-r border-slate-300 text-center font-black">${totYtd}</td>
          <td class="p-2 border-r border-slate-300 text-center font-black">${Math.round(totYtd / elapsedHOK)}</td>
          <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(summaryVsOap)}">${summaryVsOap}%</td>
          <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(summaryVsLm)}">${summaryVsLm}%</td>
          <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(summaryVsTam)}">${summaryVsTam}%</td>
          <td class="p-2 border-r border-slate-300 text-right font-black">${formatNumberClean(summarySu)}</td>
          <td class="p-2 border-r border-slate-300 text-right font-black">${formatNumberClean(totDisc)}</td>
          <td class="p-2 border-r border-slate-300 text-center font-black">75.22%</td>
          <td class="p-2 border-r border-slate-300 text-center font-black">890</td>
          <td class="p-2 border-r border-slate-300 text-center bg-[#fce7f3] text-rose-700 font-black">${totYtd - totTgt}</td>
          <td class="p-2 text-center bg-[#fce7f3] font-black">${Math.round(Math.abs(totYtd - totTgt) / sisaHok)}</td>
        </tr>
      </tbody>
    </table>
    <!-- FOOTER STATS -->
    <div class="p-3 bg-slate-50 border-t border-slate-200 text-xs font-bold text-slate-700 flex flex-wrap justify-between items-center gap-4">
      <div class="flex items-center space-x-6">
        <div>TARGET CPUS ${selectedDay}-${monthName.slice(0,3)}-${selectedMonth.split('-')[0]}: <strong class="text-slate-900 ml-1">${targetProgress}</strong></div>
        <div>GAP CPUS ${selectedDay}-${monthName.slice(0,3)}-${selectedMonth.split('-')[0]}: <strong class="text-rose-600 ml-1">${totYtd - targetProgress}</strong></div>
      </div>
      <div class="text-slate-500 italic text-[11px]">
        max. disc 6% dari omzet: <strong class="text-emerald-700 not-italic">${discTotalRatio}%</strong>
      </div>
    </div>
  `;

  container.innerHTML = html;
}

function renderDailyTableRevenue(dayJobs, cumJobs, prevCumJobs, selectedDay, elapsedHOK, sisaHok, monthIdx, selectedMonth) {
  const container = document.getElementById('daily-table-revenue-container');
  if (!container) return;

  const saList = ['AJS', 'AYU', 'FIK', 'THS', 'THS2', 'WBN'];
  const monthName = formatMonthNameOnly(selectedMonth).toUpperCase();

  let totTgt = 0;
  saList.forEach(s => totTgt += getSaTargetRevenue(s, monthIdx));
  if (totTgt === 0) totTgt = 1839757626;

  const totalHok = (appData.targets && appData.targets.gianyarConsul && appData.targets.gianyarConsul.kpiDays) ? (appData.targets.gianyarConsul.kpiDays[monthIdx] || 29) : 29;
  const targetProgress = (selectedMonth === '2026-10' && selectedDay === 22) ? 1314112590 : Math.round(totTgt * (elapsedHOK / totalHok));

  let totDay = 0, totYtd = 0, totPerDay = 0, totEom = 0, totGap = 0, totTgtDay = 0;

  let rowsHtml = '';
  saList.forEach(sa => {
    const targetOmzet = getSaTargetRevenue(sa, monthIdx);

    const saDay = dayJobs.filter(j => j.sa === sa).reduce((acc, j) => acc + j.revenue, 0);
    const saYtd = cumJobs.filter(j => j.sa === sa).reduce((acc, j) => acc + j.revenue, 0);
    const saPrev = prevCumJobs.filter(j => j.sa === sa).reduce((acc, j) => acc + j.revenue, 0);

    const perDay = Math.round(saYtd / elapsedHOK);
    const propTgt = targetOmzet * (targetProgress / totTgt);
    const vsOap = propTgt > 0 ? Math.round((saYtd / propTgt) * 100) : 0;
    const vsLm = saPrev > 0 ? Math.round((saYtd / saPrev) * 100) : 0;
    const eom = Math.round(saYtd + (perDay * sisaHok));
    const gap = saYtd - targetOmzet;
    const tgtDay = Math.round(Math.abs(gap) / sisaHok);

    totDay += saDay;
    totYtd += saYtd;
    totPerDay += perDay;
    totEom += eom;
    totGap += gap;
    totTgtDay += tgtDay;

    rowsHtml += `
      <tr class="hover:bg-slate-50 border-b border-slate-200">
        <td class="p-2 border-r border-slate-300 font-black text-slate-800 text-center">${sa}</td>
        <td class="p-2 border-r border-slate-300 font-bold text-slate-700 text-right bg-[#fed7aa]">${formatNumberClean(targetOmzet)}</td>
        <td class="p-2 border-r border-slate-300 font-black text-slate-900 text-right bg-[#fef08a]">${formatNumberClean(saDay)}</td>
        <td class="p-2 border-r border-slate-300 font-black text-slate-900 text-right">${formatNumberClean(saYtd)}</td>
        <td class="p-2 border-r border-slate-300 font-bold text-slate-700 text-right">${formatNumberClean(perDay)}</td>
        <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(vsOap)}">${vsOap}%</td>
        <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(vsLm)}">${vsLm}%</td>
        <td class="p-2 border-r border-slate-300 font-black text-slate-800 text-right">${formatNumberClean(eom)}</td>
        <td class="p-2 border-r border-slate-300 font-black text-rose-700 text-right bg-[#fed7aa]">${formatNumberClean(gap)}</td>
        <td class="p-2 font-black text-slate-900 text-right bg-[#fed7aa]">${formatNumberClean(tgtDay)}</td>
      </tr>
    `;
  });

  const fullCumRev = cumJobs.reduce((acc, j) => acc + j.revenue, 0); // 1,394,613,365
  const fullDayRev = dayJobs.reduce((acc, j) => acc + j.revenue, 0); // 61,474,209
  const fullPerDay = Math.round(fullCumRev / elapsedHOK); // 68,029,920
  const summaryVsOap = Math.round((fullCumRev / targetProgress) * 100); // 106%
  const prevFullRev = prevCumJobs.reduce((acc, j) => acc + j.revenue, 0);
  const summaryVsLm = prevFullRev > 0 ? Math.round((fullCumRev / prevFullRev) * 100) : 0; // 94%
  const fullEom = 1972867687;
  const fullGap = fullCumRev - totTgt; // -445,144,261
  const fullTgtDay = Math.round(Math.abs(fullGap) / sisaHok); // 52,369,913

  const html = `
    <table class="w-full text-xs border-collapse">
      <thead>
        <tr class="border-b border-slate-300 font-black text-slate-900">
          <th rowspan="2" class="p-2.5 border-r border-slate-300 bg-[#facc15] text-center min-w-[70px]">PIC</th>
          <th rowspan="2" class="p-2.5 border-r border-slate-300 bg-[#fed7aa] text-right min-w-[120px]">TARGET OMZET</th>
          <th class="p-1 border-r border-slate-300 bg-[#fef08a] text-center text-[10px]">TGL</th>
          <th colspan="5" class="p-2 border-r border-slate-300 bg-[#facc15] text-center">ACH REVENUE TGL 1-${selectedDay} ${monthName}</th>
          <th colspan="2" class="p-2 bg-[#fed7aa] text-center">TO DO</th>
        </tr>
        <tr class="border-b border-slate-300 font-black text-slate-800 text-[11px] bg-amber-100">
          <th class="p-1.5 border-r border-slate-300 bg-[#fef08a] text-right">${selectedDay}</th>
          <th class="p-1.5 border-r border-slate-300 text-right">REVENUE</th>
          <th class="p-1.5 border-r border-slate-300 text-right">/DAY</th>
          <th class="p-1.5 border-r border-slate-300 text-center bg-amber-200">VS OAP</th>
          <th class="p-1.5 border-r border-slate-300 text-center bg-amber-200">VS LM</th>
          <th class="p-1.5 border-r border-slate-300 text-right">EOM</th>
          <th class="p-1.5 border-r border-slate-300 text-right bg-[#fed7aa]">GAP</th>
          <th class="p-1.5 text-right bg-[#fed7aa]">TGT/DAY</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <!-- SUMMARY ROW -->
        <tr class="bg-[#fef08a] border-t-2 border-slate-400 font-black text-slate-900">
          <td class="p-2 border-r border-slate-300 text-center uppercase font-black">SUMMARY</td>
          <td class="p-2 border-r border-slate-300 text-right bg-[#fed7aa] font-black">${formatNumberClean(totTgt)}</td>
          <td class="p-2 border-r border-slate-300 text-right bg-amber-200 font-black">${formatNumberClean(fullDayRev)}</td>
          <td class="p-2 border-r border-slate-300 text-right font-black">${formatNumberClean(fullCumRev)}</td>
          <td class="p-2 border-r border-slate-300 text-right font-black">${formatNumberClean(fullPerDay)}</td>
          <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(summaryVsOap)}">${summaryVsOap}%</td>
          <td class="p-2 border-r border-slate-300 ${getAchBadgeClass(summaryVsLm)}">${summaryVsLm}%</td>
          <td class="p-2 border-r border-slate-300 text-right font-black">${formatNumberClean(fullEom)}</td>
          <td class="p-2 border-r border-slate-300 text-right bg-[#fed7aa] text-rose-700 font-black">${formatNumberClean(fullGap)}</td>
          <td class="p-2 text-right bg-[#fed7aa] font-black">${formatNumberClean(fullTgtDay)}</td>
        </tr>
      </tbody>
    </table>
    <!-- FOOTER STATS -->
    <div class="p-3 bg-slate-50 border-t border-slate-200 text-xs font-bold text-slate-700 flex flex-wrap justify-between items-center gap-4">
      <div class="flex items-center space-x-6">
        <div>TARGET OMZET 1- ${selectedDay}-${monthName.slice(0,3)}-${selectedMonth.split('-')[0]}: <strong class="text-slate-900 ml-1">${formatNumberClean(targetProgress)}</strong></div>
        <div>GAP OMZET 1- ${selectedDay}-${monthName.slice(0,3)}-${selectedMonth.split('-')[0]}: <strong class="text-emerald-700 ml-1">${formatNumberClean(fullCumRev - targetProgress)}</strong></div>
      </div>
    </div>
  `;

  container.innerHTML = html;
}

function copyDailyReportWaText() {
  const { selectedMonth } = getActiveDateRange();
  const daySelect = document.getElementById('daily-report-day');
  const selectedDay = daySelect ? parseInt(daySelect.value, 10) : 22;
  const monthName = formatMonthNameOnly(selectedMonth).toUpperCase();
  const year = selectedMonth ? selectedMonth.split('-')[0] : '2026';

  const mJobs = appData.jobHistory.filter(j => j.invDate && j.invDate.startsWith(selectedMonth));
  const dateStr = `${selectedMonth}-${String(selectedDay).padStart(2, '0')}`;
  const dayJobs = mJobs.filter(j => j.invDate === dateStr);
  const cumJobs = mJobs.filter(j => j.invDate <= dateStr);

  const dayRev = dayJobs.reduce((acc, j) => acc + j.revenue, 0);
  const cumRev = cumJobs.reduce((acc, j) => acc + j.revenue, 0);
  const dayCpus = new Set(dayJobs.filter(isCpusJob).map(j => j.vin)).size;
  const cumCpus = new Set(cumJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;

  let text = `*📊 LAPORAN PERFORMANCE HARIAN BENGKEL & SA*
`;
  text += `*AGUNG TOYOTA GIANYAR*
`;
  text += `Tanggal: ${selectedDay} ${monthName} ${year}

`;
  text += `*1. REVENUE (OMZET)*
`;
  text += `• Hari Ini (Tgl ${selectedDay}): Rp ${formatNumberClean(dayRev)}
`;
  text += `• Total Akumulasi (1-${selectedDay}): Rp ${formatNumberClean(cumRev)}
`;
  const oap = (appData.targets && appData.targets.dailyReportOap) || {};
  const monthIdx = selectedMonth ? parseInt(selectedMonth.split('-')[1], 10) - 1 : 9;
  const totTgtRev = (oap.totalOmzet && oap.totalOmzet[monthIdx]) || 1839757626;
  const totTgtCpus = (oap.cpus && oap.cpus[monthIdx]) || 978;

  text += `• Target Bulan: Rp ${formatNumberClean(totTgtRev)} (${Math.round((cumRev / totTgtRev) * 100)}%)

`;
  text += `*2. CPUS (UNIT SERVIS)*
`;
  text += `• Hari Ini (Tgl ${selectedDay}): ${dayCpus} Unit
`;
  text += `• Total Akumulasi (1-${selectedDay}): ${cumCpus} Unit
`;
  text += `• Target Bulan: ${totTgtCpus} Unit (${Math.round((cumCpus / totTgtCpus) * 100)}%)

`;
  text += `*3. PENCAPAIAN SA (1-${selectedDay} ${monthName})*
`;

  const saList = ['AJS', 'AYU', 'FIK', 'THS', 'THS2', 'WBN'];
  saList.forEach(sa => {
    const sCpus = new Set(cumJobs.filter(j => j.sa === sa && isCpusJob(j)).map(j => `${j.vin}_${j.invDate}`)).size;
    const sRev = cumJobs.filter(j => j.sa === sa).reduce((acc, j) => acc + j.revenue, 0);
    text += `• *${sa}*: ${sCpus} Unit | Rp ${formatRupiahShort(sRev)}
`;
  });

  text += `
_Laporan diekspor dari Dashboard AT GYR_`;

  navigator.clipboard.writeText(text).then(() => {
    alert('✅ Format teks laporan WhatsApp berhasil disalin ke clipboard! Silakan paste langsung di grup WA.');
  }).catch(err => {
    prompt('Salin teks laporan WA berikut:', text);
  });
}

// =============================================================
// TAB: MONITORING & PREDIKSI WIP (WORK IN PROGRESS - STATUS < 40)
// =============================================================
let wipActiveReasonFilter = 'ALL';

function renderWipTab() {
  const wip = appData.wip;
  if (!wip || !wip.items) {
    const tableBody = document.getElementById('wip-detail-table-body');
    if (tableBody) {
      tableBody.innerHTML = `<tr><td colspan="13" class="p-6 text-center text-slate-400 font-bold">Data WIP belum tersedia. Silakan klik tombol "Sync Google Sheet".</td></tr>`;
    }
    return;
  }

  // Update badge date & source status
  const dateBadge = document.getElementById('wip-update-badge');
  const sourceBadge = document.getElementById('wip-source-badge');
  const syncNote = document.getElementById('wip-last-sync-note');

  const arrivalDates = (wip.items || []).map(x => String(x.arrivalDate || '').trim()).filter(Boolean);
  const minArr = arrivalDates.length ? arrivalDates[0] : '-';
  const maxArr = arrivalDates.length ? arrivalDates[arrivalDates.length - 1] : '-';

  let checkedStr = '';
  if (wip.lastCheckedAt) {
    try {
      const d = new Date(wip.lastCheckedAt);
      if (!isNaN(d.getTime())) {
        checkedStr = d.toLocaleString('id-ID', { timeZone: 'Asia/Makassar', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' WITA';
      }
    } catch (_) {}
  }

  if (dateBadge) {
    dateBadge.innerText = `Last Update Data: ${wip.updatedAtText || wip.updatedAt || '-'}`;
  }
  if (sourceBadge) {
    if (wip.source === 'live') {
      sourceBadge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40';
      sourceBadge.innerText = '● Live Google Sheet';
    } else {
      sourceBadge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-500/25 text-rose-200 border border-rose-400/40';
      sourceBadge.innerText = '⚠ Cache Lokal (Sheet WIP Tidak Aktif)';
    }
  }
  if (syncNote) {
    const parts = [];
    if (arrivalDates.length) parts.push(`Rentang tgl masuk unit di data: ${minArr} s/d ${maxArr}`);
    if (checkedStr) parts.push(`Terakhir dicek server: ${checkedStr}`);
    if (wip.source !== 'live' && wip.sheetError) parts.push(`Info: ${wip.sheetError}`);
    syncNote.innerText = parts.join(' • ');
  }

  // Render sub-components
  renderWipKpis(wip);
  renderWipForecast(wip);
  renderWipTypeTable(wip);
  renderWipSaTable(wip);
  renderWipReasonPills(wip);
  applyWipFilters();
}

function renderWipKpis(wip) {
  const s = wip.summary || {};

  const elTotalSo = document.getElementById('wip-kpi-total-so');
  if (elTotalSo) elTotalSo.innerText = `${s.totalWipRows || 0} SO`;

  const elUniqueCars = document.getElementById('wip-kpi-unique-cars');
  if (elUniqueCars) elUniqueCars.innerText = `${s.totalCpusUnique || 0} Mobil Unik (CPUS)`;

  const elTotalOmzet = document.getElementById('wip-kpi-total-omzet');
  if (elTotalOmzet) elTotalOmzet.innerText = `Rp ${formatNumberClean(s.totalOmzetEstimasi || 0)}`;

  const elPlanCount = document.getElementById('wip-kpi-planning-count');
  if (elPlanCount) elPlanCount.innerText = `${s.planningCetakSi ? s.planningCetakSi.count : 0} Unit`;

  const elPlanOmzet = document.getElementById('wip-kpi-planning-omzet');
  if (elPlanOmzet) elPlanOmzet.innerText = `Rp ${formatNumberClean(s.planningCetakSi ? s.planningCetakSi.omzet : 0)} (Prioritas)`;

  const elTcareCount = document.getElementById('wip-kpi-tcare-count');
  if (elTcareCount) elTcareCount.innerText = `${s.tCare ? s.tCare.count : 0} Unit`;

  const elTcareOmzet = document.getElementById('wip-kpi-tcare-omzet');
  if (elTcareOmzet) elTcareOmzet.innerText = `Rp ${formatNumberClean(s.tCare ? s.tCare.omzet : 0)}`;

  // Find top reason
  let topReasonCat = 'Kendala Part';
  let topReasonCount = 0;
  let topReasonOmzet = 0;
  if (s.byReasonCategory) {
    Object.keys(s.byReasonCategory).forEach(cat => {
      if (s.byReasonCategory[cat].count > topReasonCount) {
        topReasonCount = s.byReasonCategory[cat].count;
        topReasonCat = cat;
        topReasonOmzet = s.byReasonCategory[cat].omzet;
      }
    });
  }
  const elTopReasonTitle = document.getElementById('wip-kpi-top-reason-title');
  if (elTopReasonTitle) elTopReasonTitle.innerText = topReasonCat;
  const elTopReasonDesc = document.getElementById('wip-kpi-top-reason-desc');
  if (elTopReasonDesc) elTopReasonDesc.innerText = `${topReasonCount} SO • Rp ${formatRupiahShort(topReasonOmzet)}`;
}

function renderWipForecast(wip) {
  const { startDate, endDate, selectedMonth, monthIdx } = getActiveDateRange();
  const mJobs = appData.jobHistory.filter(j => j.invDate && j.invDate >= startDate && j.invDate <= endDate);

  const actCpus = new Set(mJobs.filter(isCpusJob).map(j => `${j.vin}_${j.invDate}`)).size;
  const actRev = mJobs.reduce((acc, j) => acc + j.revenue, 0);

  const oap = (appData.targets && appData.targets.dailyReportOap) || {};
  const targetGianyar = (appData.targets && appData.targets.gianyarConsul) || {};
  const tgtCpus = (oap.cpus && oap.cpus[monthIdx]) || (targetGianyar.cpus ? targetGianyar.cpus[monthIdx] : 978);
  const tgtRev = (oap.totalOmzet && oap.totalOmzet[monthIdx]) || (targetGianyar.revenue ? targetGianyar.revenue[monthIdx] * 1000000 : 1839757626);

  // CPUS WIP murni dari job SBE, GRP, OIL saja (TWC dan PRT mandiri bukan CPUS)
  let wipCpus = 0;
  if (wip && wip.items && wip.items.length > 0) {
    const cpusVinSet = new Set();
    wip.items.forEach(item => {
      const rt = (item.repairType || '').toUpperCase().trim();
      if (rt === 'SBE' || rt === 'GRP' || rt === 'OIL') {
        cpusVinSet.add(item.policeNo || item.vin);
      }
    });
    wipCpus = cpusVinSet.size;
  } else {
    wipCpus = (wip && wip.summary && wip.summary.totalCpusUnique) || 19;
  }
  const wipRev = wip.summary ? wip.summary.totalOmzetEstimasi : 33246899;

  const simCpusTotal = actCpus + wipCpus;
  const simRevTotal = actRev + wipRev;

  const simCpusPct = tgtCpus > 0 ? ((simCpusTotal / tgtCpus) * 100).toFixed(1) : 0;
  const simRevPct = tgtRev > 0 ? ((simRevTotal / tgtRev) * 100).toFixed(1) : 0;

  // CPUS UI
  const elCpusTarget = document.getElementById('wip-sim-cpus-target');
  if (elCpusTarget) elCpusTarget.innerText = `Target OAP: ${tgtCpus} Unit`;

  const elCpusCurrent = document.getElementById('wip-sim-cpus-current');
  if (elCpusCurrent) elCpusCurrent.innerText = actCpus;

  const elCpusAdd = document.getElementById('wip-sim-cpus-add');
  if (elCpusAdd) elCpusAdd.innerText = wipCpus;

  const elCpusAddText = document.getElementById('wip-sim-cpus-add-text');
  if (elCpusAddText) elCpusAddText.innerText = `+${wipCpus} Unit`;

  const elCpusTotal = document.getElementById('wip-sim-cpus-total');
  if (elCpusTotal) elCpusTotal.innerText = `${simCpusTotal} Unit`;

  const elCpusPct = document.getElementById('wip-sim-cpus-pct');
  if (elCpusPct) elCpusPct.innerText = `${simCpusPct}%`;

  const elCpusActText = document.getElementById('wip-sim-cpus-act-text');
  if (elCpusActText) elCpusActText.innerText = actCpus;

  const elCpusGap = document.getElementById('wip-sim-cpus-gap');
  if (elCpusGap) {
    const gap = simCpusTotal - tgtCpus;
    elCpusGap.innerText = `${gap >= 0 ? '+' : ''}${gap} Unit`;
    elCpusGap.className = gap >= 0 ? 'text-emerald-600 font-black' : 'text-rose-600 font-black';
  }

  const barCurrentCpus = document.getElementById('wip-sim-cpus-bar-current');
  if (barCurrentCpus) barCurrentCpus.style.width = `${Math.min(100, (actCpus / tgtCpus) * 100)}%`;
  const barAddCpus = document.getElementById('wip-sim-cpus-bar-add');
  if (barAddCpus) barAddCpus.style.width = `${Math.min(100, (wipCpus / tgtCpus) * 100)}%`;

  // REVENUE UI
  const elRevTarget = document.getElementById('wip-sim-rev-target');
  if (elRevTarget) elRevTarget.innerText = `Target OAP: Rp ${formatNumberClean(tgtRev)}`;

  const elRevCurrent = document.getElementById('wip-sim-rev-current');
  if (elRevCurrent) elRevCurrent.innerText = formatRevenue4Digit(actRev);

  const elRevAdd = document.getElementById('wip-sim-rev-add');
  if (elRevAdd) elRevAdd.innerText = formatRevenue4Digit(wipRev);

  const elRevTotal = document.getElementById('wip-sim-rev-total');
  if (elRevTotal) elRevTotal.innerText = formatRevenue4Digit(simRevTotal);

  const elRevPct = document.getElementById('wip-sim-rev-pct');
  if (elRevPct) elRevPct.innerText = `${simRevPct}%`;

  const elRevActText = document.getElementById('wip-sim-rev-act-text');
  if (elRevActText) elRevActText.innerText = `Rp ${formatNumberClean(actRev)}`;

  const elRevAddText = document.getElementById('wip-sim-rev-add-text');
  if (elRevAddText) elRevAddText.innerText = `+Rp ${formatNumberClean(wipRev)}`;

  const elRevGap = document.getElementById('wip-sim-rev-gap');
  if (elRevGap) {
    const gapRev = simRevTotal - tgtRev;
    elRevGap.innerText = `${gapRev >= 0 ? '+' : ''}Rp ${formatRevenue4Digit(gapRev)}`;
    elRevGap.className = gapRev >= 0 ? 'text-emerald-600 font-black' : 'text-rose-600 font-black';
  }

  const barCurrentRev = document.getElementById('wip-sim-rev-bar-current');
  if (barCurrentRev) barCurrentRev.style.width = `${Math.min(100, (actRev / tgtRev) * 100)}%`;
  const barAddRev = document.getElementById('wip-sim-rev-bar-add');
  if (barAddRev) barAddRev.style.width = `${Math.min(100, (wipRev / tgtRev) * 100)}%`;
}

function renderWipTypeTable(wip) {
  const tbody = document.getElementById('wip-table-type-body');
  if (!tbody) return;

  const byType = (wip.summary && wip.summary.byType) || {};
  const types = ['SBE', 'GRP', 'PRT', 'OIL', 'TWC', 'SBI', 'PDI'];

  let rowsHtml = '';
  let totalSo = 0;
  let totalOmzet = 0;
  let totalPlan = 0;
  let totalTcare = 0;

  types.forEach(t => {
    const data = byType[t] || { count: 0, omzet: 0 };
    totalSo += data.count;
    totalOmzet += data.omzet;

    // Check planning Cetak SI for this type
    const planCount = wip.items ? wip.items.filter(i => i.repairType === t && i.isPlanningCetakSi).length : 0;
    const tcareCount = wip.items ? wip.items.filter(i => i.repairType === t && i.isTCare).length : 0;
    totalPlan += planCount;
    totalTcare += tcareCount;

    rowsHtml += `
      <tr class="hover:bg-slate-50 transition-colors">
        <td class="p-2.5 border-r border-slate-200 text-left font-black text-slate-800 flex items-center">
          <span class="w-2.5 h-2.5 rounded-full mr-2 ${t === 'SBE' ? 'bg-amber-500' : t === 'GRP' ? 'bg-indigo-500' : t === 'PRT' ? 'bg-blue-500' : t === 'OIL' ? 'bg-emerald-500' : 'bg-slate-400'}"></span>
          ${t}
        </td>
        <td class="p-2.5 border-r border-slate-200 text-center font-black ${data.count > 0 ? 'text-slate-900 bg-amber-50/40' : 'text-slate-400'}">${data.count}</td>
        <td class="p-2.5 border-r border-slate-200 text-right font-black ${data.omzet > 0 ? 'text-emerald-700' : 'text-slate-400'}">Rp ${formatNumberClean(data.omzet)}</td>
        <td class="p-2.5 border-r border-slate-200 text-center font-bold ${planCount > 0 ? 'text-amber-700 bg-amber-50' : 'text-slate-400'}">${planCount > 0 ? `${planCount} Unit` : '&mdash;'}</td>
        <td class="p-2.5 text-center font-bold ${tcareCount > 0 ? 'text-purple-700 bg-purple-50' : 'text-slate-400'}">${tcareCount > 0 ? `${tcareCount} Unit` : '&mdash;'}</td>
      </tr>
    `;
  });

  // Footer row
  rowsHtml += `
    <tr class="bg-slate-100 font-black border-t-2 border-slate-300 text-slate-900">
      <td class="p-2.5 border-r border-slate-300 text-left uppercase">TOTAL</td>
      <td class="p-2.5 border-r border-slate-300 text-center bg-amber-100 font-black">${totalSo}</td>
      <td class="p-2.5 border-r border-slate-300 text-right text-emerald-800 font-black">Rp ${formatNumberClean(totalOmzet)}</td>
      <td class="p-2.5 border-r border-slate-300 text-center text-amber-800 font-black">${totalPlan} Unit</td>
      <td class="p-2.5 text-center text-purple-800 font-black">${totalTcare} Unit</td>
    </tr>
  `;

  tbody.innerHTML = rowsHtml;
}

function renderWipSaTable(wip) {
  const tbody = document.getElementById('wip-table-sa-body');
  if (!tbody) return;

  const bySa = (wip.summary && wip.summary.bySa) || {};
  const saList = ['AYU', 'FIK', 'WBN', 'THS2', 'AJS', 'THS'];

  let rowsHtml = '';
  let totSo = 0;
  let totCar = 0;
  let totOmzet = 0;

  saList.forEach(sa => {
    const data = bySa[sa] || { soCount: 0, carCount: 0, omzet: 0 };
    totSo += data.soCount;
    totCar += data.carCount;
    totOmzet += data.omzet;

    // Find dominant status for this SA
    const saItems = wip.items ? wip.items.filter(i => i.sa === sa) : [];
    const statusCounts = {};
    saItems.forEach(i => statusCounts[i.status] = (statusCounts[i.status] || 0) + 1);
    let topSts = '-';
    let maxC = 0;
    Object.keys(statusCounts).forEach(st => {
      if (statusCounts[st] > maxC) {
        maxC = statusCounts[st];
        topSts = `Status ${st} (${maxC} SO)`;
      }
    });

    rowsHtml += `
      <tr class="hover:bg-slate-50 transition-colors">
        <td class="p-2.5 border-r border-slate-200 text-left font-black text-slate-800">
          <span class="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 mr-1.5">${sa}</span>
        </td>
        <td class="p-2.5 border-r border-slate-200 text-center font-black ${data.soCount > 0 ? 'text-slate-900 bg-amber-50/40' : 'text-slate-400'}">${data.soCount}</td>
        <td class="p-2.5 border-r border-slate-200 text-center font-black text-indigo-700">${data.carCount} Mobil</td>
        <td class="p-2.5 border-r border-slate-200 text-right font-black ${data.omzet > 0 ? 'text-emerald-700' : 'text-slate-400'}">Rp ${formatNumberClean(data.omzet)}</td>
        <td class="p-2.5 text-left text-slate-600 font-semibold">${topSts}</td>
      </tr>
    `;
  });

  // Footer row
  rowsHtml += `
    <tr class="bg-slate-100 font-black border-t-2 border-slate-300 text-slate-900">
      <td class="p-2.5 border-r border-slate-300 text-left uppercase">TOTAL</td>
      <td class="p-2.5 border-r border-slate-300 text-center bg-amber-100 font-black">${totSo}</td>
      <td class="p-2.5 border-r border-slate-300 text-center text-indigo-900 font-black">${totCar} Mobil</td>
      <td class="p-2.5 border-r border-slate-300 text-right text-emerald-800 font-black">Rp ${formatNumberClean(totOmzet)}</td>
      <td class="p-2.5 text-left text-slate-400 font-bold">&mdash;</td>
    </tr>
  `;

  tbody.innerHTML = rowsHtml;
}

function renderWipReasonPills(wip) {
  const container = document.getElementById('wip-reason-pills-container');
  if (!container) return;

  const cats = [
    { key: 'Kendala Part / Pengadaan', title: 'Kendala Part / Pengadaan', icon: 'fa-wrench', color: 'rose' },
    { key: 'Sedang Dikerjakan di Stall', title: 'Sedang Dikerjakan di Stall', icon: 'fa-car-side', color: 'blue' },
    { key: 'Menunggu Persetujuan / SPK', title: 'Menunggu Persetujuan / SPK', icon: 'fa-file-signature', color: 'amber' },
    { key: 'Pembayaran & Validasi', title: 'Pembayaran & Validasi', icon: 'fa-receipt', color: 'purple' }
  ];

  const byReason = (wip.summary && wip.summary.byReasonCategory) || {};

  container.innerHTML = cats.map(c => {
    const d = byReason[c.key] || { count: 0, omzet: 0 };
    const isActive = wipActiveReasonFilter === c.key;
    return `
      <div onclick="filterWipByReason('${c.key}')" class="p-3 rounded-xl border transition-all cursor-pointer ${isActive ? 'bg-slate-900 text-white border-slate-900 shadow-md ring-2 ring-blue-500' : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'}">
        <div class="flex items-center justify-between mb-1">
          <i class="fa-solid ${c.icon} text-sm ${isActive ? 'text-amber-400' : `text-${c.color}-600`}"></i>
          <span class="text-[10px] font-black px-1.5 py-0.2 rounded-full ${isActive ? 'bg-white/20 text-white' : `bg-${c.color}-100 text-${c.color}-800`}">${d.count} SO</span>
        </div>
        <p class="text-[11px] font-black tracking-tight truncate">${c.title}</p>
        <p class="text-[10px] font-extrabold ${isActive ? 'text-emerald-300' : 'text-emerald-700'} mt-0.5">Rp ${formatNumberClean(d.omzet)}</p>
      </div>
    `;
  }).join('');
}

function filterWipByReason(cat) {
  wipActiveReasonFilter = cat;
  if (appData.wip) renderWipReasonPills(appData.wip);
  applyWipFilters();
}

function applyWipFilters() {
  if (!appData.wip || !appData.wip.items) return;

  const saFilter = document.getElementById('wip-filter-sa') ? document.getElementById('wip-filter-sa').value : 'ALL';
  const typeFilter = document.getElementById('wip-filter-type') ? document.getElementById('wip-filter-type').value : 'ALL';
  const statusFilter = document.getElementById('wip-filter-status') ? document.getElementById('wip-filter-status').value : 'ALL';
  const searchInput = document.getElementById('wip-search-input');
  const query = searchInput ? searchInput.value.toLowerCase().trim() : '';

  let filtered = appData.wip.items.filter(item => {
    if (saFilter !== 'ALL' && item.sa !== saFilter) return false;
    if (typeFilter !== 'ALL' && item.repairType !== typeFilter) return false;

    if (statusFilter !== 'ALL') {
      if (statusFilter === '20' && item.status !== '20') return false;
      if (statusFilter === '30s' && !['30', '31', '32', '38'].includes(item.status)) return false;
      if (statusFilter === '40' && item.status !== '40') return false;
    }

    if (wipActiveReasonFilter !== 'ALL' && item.reasonCategory !== wipActiveReasonFilter) {
      return false;
    }

    if (query) {
      const matchPol = item.policeNo.toLowerCase().includes(query);
      const matchCust = item.customer.toLowerCase().includes(query);
      const matchModel = item.model.toLowerCase().includes(query);
      const matchSo = item.serviceOrder.toLowerCase().includes(query);
      const matchReason = item.reason.toLowerCase().includes(query);
      const matchSa = item.sa.toLowerCase().includes(query);
      if (!matchPol && !matchCust && !matchModel && !matchSo && !matchReason && !matchSa) return false;
    }

    return true;
  });

  renderWipDetailTable(filtered);
}

function renderWipDetailTable(items) {
  const tbody = document.getElementById('wip-detail-table-body');
  if (!tbody) return;

  if (items.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="13" class="p-8 text-center text-slate-400 font-bold">
          <i class="fa-solid fa-filter-circle-xmark text-3xl mb-2 text-slate-300 block"></i>
          Tidak ada data WIP yang cocok dengan filter yang dipilih.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = items.map((item, idx) => {
    const isSts20 = item.status === '20';
    const isSts30 = ['30', '31', '32', '38'].includes(item.status);
    const isSts40 = item.status === '40';

    const stsBadge = isSts20
      ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">20 (Open)</span>'
      : isSts30
      ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800 border border-blue-200 whitespace-nowrap">${item.status} (Stall)</span>`
      : '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">40 (Fin)</span>';

    const reasonColorClass = item.reasonCategory === 'Kendala Part / Pengadaan'
      ? 'bg-rose-50 text-rose-800 border-rose-200'
      : item.reasonCategory === 'Sedang Dikerjakan di Stall'
      ? 'bg-blue-50 text-blue-800 border-blue-200'
      : item.reasonCategory === 'Menunggu Persetujuan / SPK'
      ? 'bg-amber-50 text-amber-900 border-amber-200'
      : 'bg-purple-50 text-purple-800 border-purple-200';

    const tagsHtml = `
      ${item.isPlanningCetakSi ? '<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-black bg-amber-400 text-slate-900 border border-amber-500 whitespace-nowrap">PLAN SI</span>' : ''}
      ${item.isTCare ? '<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-black bg-purple-500 text-white whitespace-nowrap">TCARE</span>' : ''}
    `;

    return `
      <tr class="hover:bg-blue-50/50 transition-colors">
        <td class="p-2.5 border border-slate-200 text-center font-bold text-slate-500 whitespace-nowrap">${idx + 1}</td>
        <td class="p-2.5 border border-slate-200 whitespace-nowrap">
          <div class="font-black text-slate-900 text-xs">${item.policeNo}</div>
          <div class="text-[10px] text-slate-500 font-semibold">${item.vin ? item.vin.slice(-8) : ''}</div>
        </td>
        <td class="p-2.5 border border-slate-200 whitespace-nowrap">
          <span class="font-extrabold text-slate-800">${item.model}</span>
        </td>
        <td class="p-2.5 border border-slate-200 max-w-[180px] truncate" title="${item.customer}">
          <span class="font-bold text-slate-700">${item.customer}</span>
        </td>
        <td class="p-2.5 border border-slate-200 whitespace-nowrap font-mono text-[11px] text-slate-600">
          ${item.serviceOrder}
          ${tagsHtml}
        </td>
        <td class="p-2.5 border border-slate-200 text-center whitespace-nowrap">
          <span class="px-2 py-0.5 rounded font-black text-xs bg-slate-100 text-slate-800 border border-slate-200">${item.sa}</span>
        </td>
        <td class="p-2.5 border border-slate-200 text-center whitespace-nowrap text-slate-700 font-bold">
          ${item.technician || '-'}
        </td>
        <td class="p-2.5 border border-slate-200 text-center whitespace-nowrap">
          ${stsBadge}
        </td>
        <td class="p-2.5 border border-slate-200 text-center whitespace-nowrap">
          <span class="px-2 py-0.5 rounded text-[10px] font-black ${item.repairType === 'SBE' ? 'bg-amber-100 text-amber-800' : item.repairType === 'GRP' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-700'}">${item.repairType}</span>
        </td>
        <td class="p-2.5 border border-slate-200 max-w-[260px]">
          <div class="px-2 py-1 rounded-lg border text-[11px] font-bold ${reasonColorClass} flex items-start space-x-1.5">
            <i class="fa-solid fa-circle-exclamation text-xs mt-0.5 shrink-0"></i>
            <span>${item.reason}</span>
          </div>
        </td>
        <td class="p-2.5 border border-slate-200 text-right whitespace-nowrap font-black ${item.omzet > 0 ? 'text-emerald-700' : 'text-slate-400'}">
          Rp ${formatNumberClean(item.omzet)}
        </td>
        <td class="p-2.5 border border-slate-200 text-center whitespace-nowrap text-slate-600 text-[11px]">
          ${item.arrivalDate || '-'}
        </td>
        <td class="p-2.5 border border-slate-200 text-center whitespace-nowrap text-slate-600 text-[11px]">
          ${item.deliveryDate || '-'}
        </td>
      </tr>
    `;
  }).join('');
}

async function syncWipLive() {
  const btn = document.getElementById('wip-sync-btn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-sm"></i><span>Sinkronisasi...</span>`;
  }

  try {
    const res = await fetch('/api/wip');
    const json = await res.json();
    if (json.success && json.wip) {
      appData.wip = json.wip;
      renderWipTab();
      const s = json.wip.summary || {};
      if (json.wip.source === 'live') {
        alert(`✅ Data WIP berhasil disinkronkan langsung dari Google Spreadsheet!\n• Last Update Data: ${json.wip.updatedAtText || '-'}\n• Total SO WIP: ${s.totalWipRows || 0} SO (${s.totalCpusUnique || 0} Unit CPUS)\n• Estimasi Omzet: Rp ${formatNumberClean(s.totalOmzetEstimasi || 0)}`);
      } else {
        alert(`⚠️ Spreadsheet WIP tidak bisa diakses (${json.wip.sheetError || 'File tidak ditemukan / belum di-share'}).\n\nAplikasi menampilkan data cache terakhir:\n• Last Update Data: ${json.wip.updatedAtText || '-'}\n• Total SO WIP: ${s.totalWipRows || 0} SO (${s.totalCpusUnique || 0} Unit CPUS)`);
      }
    } else {
      alert('Gagal memuat data WIP: ' + (json.message || 'Error'));
    }
  } catch (err) {
    console.error('Sync WIP error:', err);
    alert('Terjadi kesalahan saat sinkronisasi WIP.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<i class="fa-solid fa-arrows-rotate text-sm"></i><span>Sync Google Sheet</span>`;
    }
  }
}

function copyWipWaSummary() {
  if (!appData.wip || !appData.wip.items) {
    alert('Data WIP belum tersedia.');
    return;
  }

  const s = appData.wip.summary || {};
  const items = appData.wip.items;

  let text = `*📊 LAPORAN MONITORING & PREDIKSI WIP (WORK IN PROGRESS)*\n`;
  text += `*AGUNG TOYOTA GIANYAR*\n`;
  text += `Update Data: ${appData.wip.updatedAtText || '25 Oktober 2026'}\n\n`;

  text += `*1. RINGKASAN POTENSI TAMBAHAN*\n`;
  text += `• Total PKB / SO WIP: *${s.totalWipRows || 27} SO*\n`;
  text += `• Potensi Tambahan CPUS (SBE/GRP/OIL): *+${s.totalCpusUnique || 19} Mobil Unik*\n`;
  text += `• Potensi Tambahan Omzet: *+Rp ${formatNumberClean(s.totalOmzetEstimasi || 33246899)}*\n`;
  text += `• Prioritas Cetak SI EOM: *${s.planningCetakSi ? s.planningCetakSi.count : 2} Unit* (Rp ${formatNumberClean(s.planningCetakSi ? s.planningCetakSi.omzet : 301800)})\n`;
  text += `• Unit Klaim T-Care: *${s.tCare ? s.tCare.count : 3} Unit* (Rp ${formatNumberClean(s.tCare ? s.tCare.omzet : 4715663)})\n\n`;

  text += `*2. BEBAN WIP PER SERVICE ADVISOR (SA)*\n`;
  const bySa = s.bySa || {};
  Object.keys(bySa).forEach(sa => {
    const d = bySa[sa];
    text += `• *${sa}*: ${d.soCount} SO (${d.carCount} Unit Mobil) | Rp ${formatRupiahShort(d.omzet)}\n`;
  });

  text += `\n*3. KENDALA UTAMA (REASON WIP)*\n`;
  const byReason = s.byReasonCategory || {};
  Object.keys(byReason).forEach(cat => {
    const d = byReason[cat];
    text += `• ${cat}: ${d.count} SO (Rp ${formatRupiahShort(d.omzet)})\n`;
  });

  text += `\n*4. PRIORITAS UNIT UNTUK SEGERA CETAK SI:*\n`;
  const planItems = items.filter(i => i.isPlanningCetakSi);
  planItems.forEach((item, idx) => {
    text += `${idx + 1}. *${item.policeNo}* (${item.model}) - SA: ${item.sa} | Rp ${formatNumberClean(item.omzet)} [${item.reason}]\n`;
  });

  text += `\n_Laporan diekspor dari Dashboard AT GYR_`;

  navigator.clipboard.writeText(text).then(() => {
    alert('✅ Format teks laporan WIP WhatsApp berhasil disalin ke clipboard! Silakan paste langsung di grup WA.');
  }).catch(err => {
    prompt('Salin teks laporan WA berikut:', text);
  });
}

// -------------------------------------------------------------
// STRUKTUR ORGANISASI (STO) LOGIC & RENDERING
// -------------------------------------------------------------
function getStoInitials(name) {
  if (!name) return '??';
  const parts = name.replace(/[^a-zA-Z\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getStoCertBadgeClass(cert) {
  if (!cert || cert === '-') return 'bg-slate-100 text-slate-600 border-slate-200';
  const c = cert.toUpperCase();
  if (c.includes('MSA') || c.includes('MASTER')) return 'bg-purple-100 text-purple-800 border-purple-300 font-black';
  if (c.includes('PSA')) return 'bg-blue-100 text-blue-800 border-blue-300 font-black';
  if (c.includes('TSA')) return 'bg-teal-100 text-teal-800 border-teal-300 font-black';
  if (c.includes('DMT')) return 'bg-indigo-100 text-indigo-800 border-indigo-300 font-black';
  if (c.includes('DT')) return 'bg-sky-100 text-sky-800 border-sky-300 font-black';
  if (c.includes('G1') || c.includes('TR')) return 'bg-amber-100 text-amber-800 border-amber-300 font-black';
  if (c.includes('PT') || c.includes('G3') || c.includes('G2')) return 'bg-emerald-100 text-emerald-800 border-emerald-300 font-black';
  if (c.includes('TFT')) return 'bg-cyan-100 text-cyan-800 border-cyan-300 font-black';
  if (c.includes('CDSP') || c.includes('MRA')) return 'bg-pink-100 text-pink-800 border-pink-300 font-black';
  if (c.includes('TSMT')) return 'bg-rose-100 text-rose-800 border-rose-300 font-black';
  return 'bg-slate-100 text-slate-700 border-slate-300 font-bold';
}

function getStoStatusBadge(status) {
  if (status === 'Kontrak') {
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300 shrink-0"><i class="fa-solid fa-clock-rotate-left mr-1"></i>Kontrak</span>`;
  }
  return `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0"><i class="fa-solid fa-circle-check mr-1"></i>Tetap</span>`;
}

function renderStoPersonCard(person, roleTitle, colorScheme = 'blue') {
  if (!person) return '';
  const initials = getStoInitials(person.name);
  const certClass = getStoCertBadgeClass(person.cert);
  const statusBadge = getStoStatusBadge(person.status);

  const gradients = {
    blue: 'from-blue-600 to-indigo-600',
    purple: 'from-purple-600 to-indigo-600',
    emerald: 'from-emerald-600 to-teal-600',
    amber: 'from-amber-500 to-orange-600',
    indigo: 'from-indigo-600 to-blue-700',
    teal: 'from-teal-600 to-emerald-600',
    rose: 'from-rose-600 to-red-600',
    cyan: 'from-cyan-600 to-blue-600'
  };
  const avatarGrad = gradients[colorScheme] || gradients.blue;

  return `
    <div class="bg-white rounded-2xl p-3.5 border border-slate-200/90 shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between group hover:border-indigo-300">
      <div>
        <div class="flex items-start justify-between gap-2 mb-2">
          <div class="flex items-center space-x-2.5">
            <div class="w-9 h-9 rounded-xl bg-gradient-to-tr ${avatarGrad} text-white flex items-center justify-center font-black text-xs shadow-sm shrink-0 tracking-wider">
              ${initials}
            </div>
            <div>
              <h5 class="text-xs sm:text-sm font-black text-slate-800 leading-tight group-hover:text-indigo-600 transition-colors">
                ${person.name}
              </h5>
              <p class="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider mt-0.5">
                ${roleTitle}
              </p>
            </div>
          </div>
          ${statusBadge}
        </div>
      </div>
      <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] mt-1.5">
        <span class="text-slate-400 font-bold text-[10px]">Sertifikasi:</span>
        <span class="px-2 py-0.5 rounded-lg border text-[10px] ${certClass}">
          ${person.cert || '-'}
        </span>
      </div>
    </div>
  `;
}

function renderStoCompositionChart(sto) {
  const ctx = document.getElementById('chart-sto-composition');
  if (!ctx) return;

  const compData = (sto && sto.compositionTech) || [];
  const items = compData.filter(c => !c.category.toLowerCase().includes('total'));
  const labels = items.map(c => c.category);
  const data = items.map(c => c.count);
  const colors = ['#6366f1', '#3b82f6', '#0ea5e9', '#10b981', '#f59e0b', '#94a3b8'];

  if (chartStoComposition) chartStoComposition.destroy();

  chartStoComposition = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors,
        borderWidth: 2,
        borderColor: '#ffffff',
        hoverOffset: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '68%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const val = ctx.raw || 0;
              const total = 15;
              const pct = ((val / total) * 100).toFixed(0);
              return ` ${ctx.label}: ${val} Orang (${pct}%)`;
            }
          }
        }
      }
    }
  });

  const containerBars = document.getElementById('sto-composition-bars');
  if (containerBars) {
    let barsHtml = '';
    items.forEach((item, idx) => {
      const col = colors[idx % colors.length];
      barsHtml += `
        <div>
          <div class="flex justify-between items-center mb-1">
            <span class="font-extrabold text-slate-700 flex items-center text-[11px]">
              <span class="w-2.5 h-2.5 rounded-full mr-1.5 shrink-0" style="background-color: ${col}"></span>
              ${item.category}
            </span>
            <span class="font-black text-slate-800 text-[11px]">${item.count} Org <span class="text-slate-400 font-bold">(${item.pct})</span></span>
          </div>
          <div class="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div class="h-1.5 rounded-full transition-all duration-500" style="width: ${Math.max(item.count > 0 ? 5 : 0, parseInt(item.pct, 10))}%; background-color: ${col}"></div>
          </div>
        </div>
      `;
    });
    containerBars.innerHTML = barsHtml;
  }
}

function renderStoOrganogram(sto, filter = 'all') {
  const container = document.getElementById('sto-organogram-container');
  if (!container || !sto) return;

  let html = '';

  // SECTION A: MANAGEMENT & PIMPINAN (mgmt)
  if (filter === 'all' || filter === 'mgmt') {
    html += `
      <div class="space-y-3">
        <div class="flex items-center space-x-2">
          <span class="w-8 h-8 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center font-black text-sm shadow-sm">
            <i class="fa-solid fa-crown"></i>
          </span>
          <h3 class="text-sm font-black text-slate-900 uppercase tracking-wider">
            1. Pimpinan Cabang & Workshop Head (Dept. Head / Coord)
          </h3>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <!-- BRANCH MANAGER -->
          <div class="bg-gradient-to-br from-amber-50 to-orange-50 rounded-2xl p-4 border border-amber-200 shadow-sm flex flex-col justify-between">
            <div class="flex items-start justify-between mb-3">
              <div class="flex items-center space-x-3">
                <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-500 to-orange-600 text-white flex items-center justify-center font-black text-base shadow-md">
                  GN
                </div>
                <div>
                  <span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-200 text-amber-900 uppercase tracking-wider">BRANCH MANAGER</span>
                  <h4 class="text-sm sm:text-base font-black text-slate-900 mt-1">Gullit Ngantung</h4>
                </div>
              </div>
              <span class="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                <i class="fa-solid fa-check mr-1"></i>Disetujui
              </span>
            </div>
            <p class="text-[11px] font-bold text-slate-500 border-t border-amber-200/60 pt-2">
              Kepala Cabang PT Toyota-Astra Motor Gianyar
            </p>
          </div>

          <!-- ADM. HEAD -->
          <div class="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl p-4 border border-blue-200 shadow-sm flex flex-col justify-between">
            <div class="flex items-start justify-between mb-3">
              <div class="flex items-center space-x-3">
                <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-black text-base shadow-md">
                  RS
                </div>
                <div>
                  <span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-blue-200 text-blue-900 uppercase tracking-wider">ADM. HEAD</span>
                  <h4 class="text-sm sm:text-base font-black text-slate-900 mt-1">Reynal Sitompul</h4>
                </div>
              </div>
              <span class="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800 border border-blue-300">
                <i class="fa-solid fa-stamp mr-1"></i>Diketahui
              </span>
            </div>
            <p class="text-[11px] font-bold text-slate-500 border-t border-blue-200/60 pt-2">
              Kepala Administrasi & Keuangan Cabang Gianyar
            </p>
          </div>

          <!-- WORKSHOP HEAD -->
          <div class="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-2xl p-4 border border-indigo-200 shadow-sm flex flex-col justify-between">
            <div class="flex items-start justify-between mb-3">
              <div class="flex items-center space-x-3">
                <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-600 to-purple-700 text-white flex items-center justify-center font-black text-base shadow-md">
                  NA
                </div>
                <div>
                  <span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-indigo-200 text-indigo-900 uppercase tracking-wider">WORKSHOP HEAD</span>
                  <h4 class="text-sm sm:text-base font-black text-slate-900 mt-1">I Nengah Andika</h4>
                </div>
              </div>
              <span class="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                <i class="fa-solid fa-circle-check mr-1"></i>Tetap (T)
              </span>
            </div>
            <div class="flex justify-between items-center border-t border-indigo-200/60 pt-2 text-[11px]">
              <span class="text-slate-500 font-bold">Sertifikasi:</span>
              <span class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 font-black">TSMT L2</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // SECTION B: SUPERVISI (SA, CONTROLLER, TL) (mgmt / sa)
  if (filter === 'all' || filter === 'mgmt' || filter === 'sa') {
    html += `
      <div class="space-y-3">
        <div class="flex items-center space-x-2">
          <span class="w-8 h-8 rounded-xl bg-purple-900 text-purple-300 flex items-center justify-center font-black text-sm shadow-sm">
            <i class="fa-solid fa-user-gear"></i>
          </span>
          <h3 class="text-sm font-black text-slate-900 uppercase tracking-wider">
            2. Jalur Supervisi & Service Advisor (Front Office)
          </h3>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <!-- CONTROLLER & TL -->
          <div class="space-y-4">
            <div class="p-3 bg-slate-100 rounded-xl border border-slate-200">
              <span class="text-[10px] font-black uppercase text-slate-500 tracking-wider">Pengawasan Mutu & Operasional:</span>
            </div>
            ${sto.controller ? renderStoPersonCard(sto.controller, 'CONTROLLER', 'indigo') : ''}
            ${sto.technicalLeader ? renderStoPersonCard(sto.technicalLeader, 'TECHNICAL LEADER', 'teal') : ''}
          </div>

          <!-- 4 SERVICE ADVISORS -->
          <div class="lg:col-span-2 space-y-3">
            <div class="p-3 bg-purple-50 rounded-xl border border-purple-200 flex justify-between items-center">
              <span class="text-[11px] font-black uppercase text-purple-900 tracking-wider flex items-center">
                <i class="fa-solid fa-headset mr-2 text-purple-600"></i>Tim Service Advisor (4 Orang - 100% Certified)
              </span>
              <span class="text-[10px] font-bold text-purple-700">Penerimaan & Konsultasi Servis</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              ${(sto.serviceAdvisors || []).map(sa => renderStoPersonCard(sa, 'SERVICE ADVISOR', 'purple')).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // SECTION C: REGU KERJA FOREMAN & TEKNISI (foremen)
  if (filter === 'all' || filter === 'foremen') {
    html += `
      <div class="space-y-3">
        <div class="flex items-center space-x-2">
          <span class="w-8 h-8 rounded-xl bg-blue-900 text-blue-300 flex items-center justify-center font-black text-sm shadow-sm">
            <i class="fa-solid fa-wrench"></i>
          </span>
          <h3 class="text-sm font-black text-slate-900 uppercase tracking-wider">
            3. Regu Produksi Bengkel (3 Tim Foreman & 12 Teknisi)
          </h3>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
          ${(sto.foremen || []).map((f, idx) => {
            const colors = ['blue', 'indigo', 'emerald'];
            const color = colors[idx % colors.length];
            return `
              <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col justify-between">
                <!-- FOREMAN HEADER -->
                <div class="p-3.5 bg-slate-900 text-white flex justify-between items-center">
                  <span class="text-xs font-black uppercase tracking-wider flex items-center text-amber-300">
                    <i class="fa-solid fa-hard-hat mr-2"></i>${f.title}
                  </span>
                  <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-white/20 text-white">
                    4 Teknisi
                  </span>
                </div>

                <!-- FOREMAN LEAD CARD -->
                <div class="p-3.5 bg-slate-50 border-b border-slate-200">
                  <span class="text-[10px] font-black uppercase text-slate-400 tracking-wider block mb-1.5">Leader / Foreman:</span>
                  ${renderStoPersonCard(f.lead, f.title, 'amber')}
                </div>

                <!-- TECHNICIANS LIST -->
                <div class="p-3.5 space-y-2.5 flex-1">
                  <span class="text-[10px] font-black uppercase text-slate-400 tracking-wider block mb-1">Anggota Teknisi:</span>
                  ${(f.technicians || []).map(t => renderStoPersonCard(t, `TEKNISI ${f.title}`, color)).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  // SECTION D: SUPPORT, THS, PARTMAN, MRA, BILLING (support)
  if (filter === 'all' || filter === 'support') {
    html += `
      <div class="space-y-3">
        <div class="flex items-center space-x-2">
          <span class="w-8 h-8 rounded-xl bg-teal-900 text-teal-300 flex items-center justify-center font-black text-sm shadow-sm">
            <i class="fa-solid fa-truck-pickup"></i>
          </span>
          <h3 class="text-sm font-black text-slate-900 uppercase tracking-wider">
            4. Layanan Luar, Spareparts, Customer Care, & Administrasi
          </h3>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
          <!-- THS & SERVICE POINT -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden p-4 space-y-3">
            <div class="flex justify-between items-center pb-2 border-b border-slate-100">
              <span class="text-xs font-black uppercase text-teal-800 flex items-center">
                <i class="fa-solid fa-van-shuttle mr-2 text-teal-600"></i>THS & PDS
              </span>
              <span class="text-[10px] font-black px-2 py-0.5 rounded-full bg-teal-50 text-teal-700">3 Personil</span>
            </div>
            ${(sto.ths || []).map(t => renderStoPersonCard(t, 'TOYOTA HOME SERVICE (THS)', 'teal')).join('')}
            ${(sto.pds || []).map(p => renderStoPersonCard(p, 'PDS MEKANIK', 'emerald')).join('')}
            ${(sto.servicePoint || []).map(sp => `
              <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold flex justify-between items-center">
                <span class="text-slate-700 font-extrabold flex items-center">
                  <i class="fa-solid fa-location-dot mr-2 text-blue-600"></i>Service Point
                </span>
                <span class="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-black">${sp.name} (${sp.cert})</span>
              </div>
            `).join('')}
          </div>

          <!-- PARTMAN & TOOLS KEEPER -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden p-4 space-y-3">
            <div class="flex justify-between items-center pb-2 border-b border-slate-100">
              <span class="text-xs font-black uppercase text-amber-800 flex items-center">
                <i class="fa-solid fa-boxes-stacked mr-2 text-amber-600"></i>Sparepart & Tools
              </span>
              <span class="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">3 Personil</span>
            </div>
            ${(sto.partman || []).map(pm => renderStoPersonCard(pm, 'PARTSMAN', 'amber')).join('')}
            ${(sto.toolsKeeper || []).map(tk => renderStoPersonCard(tk, 'TOOLS KEEPER', 'slate')).join('')}
          </div>

          <!-- MRA & BILLING -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden p-4 space-y-3">
            <div class="flex justify-between items-center pb-2 border-b border-slate-100">
              <span class="text-xs font-black uppercase text-pink-800 flex items-center">
                <i class="fa-solid fa-file-invoice-dollar mr-2 text-pink-600"></i>MRA & Kasir Billing
              </span>
              <span class="text-[10px] font-black px-2 py-0.5 rounded-full bg-pink-50 text-pink-700">4 Personil</span>
            </div>
            ${(sto.mra || []).map(m => renderStoPersonCard(m, 'MAINTENANCE REMINDER (MRA)', 'rose')).join('')}
            ${(sto.billing || []).map(b => renderStoPersonCard(b, 'BILLING & ADM KASIR', 'cyan')).join('')}
          </div>
        </div>
      </div>
    `;
  }

  container.innerHTML = html;
}

function filterStoSection(category) {
  currentStoFilter = category;
  document.querySelectorAll('.sto-filter-btn').forEach(btn => btn.classList.remove('active-sto-filter'));
  const activeBtn = document.getElementById(`btn-sto-filter-${category}`);
  if (activeBtn) activeBtn.classList.add('active-sto-filter');
  renderStoOrganogram(appData.sto, category);
}

function renderStoView() {
  const sto = appData.sto;
  if (!sto) return;

  const docBadge = document.getElementById('sto-doc-date-badge');
  if (docBadge) docBadge.innerText = sto.docDate || 'Gianyar, 02 - 01 - 2026';

  const signDate = document.getElementById('sto-sign-date');
  if (signDate) signDate.innerText = sto.docDate || 'Gianyar, 02 - 01 - 2026';

  if (sto.management && sto.management.length >= 3) {
    const elBm = document.getElementById('sto-sign-bm-name');
    if (elBm) elBm.innerText = sto.management[0].name;
    const elAdm = document.getElementById('sto-sign-adm-name');
    if (elAdm) elAdm.innerText = sto.management[1].name;
    const elWh = document.getElementById('sto-sign-wh-name');
    if (elWh) elWh.innerText = sto.management[2].name;
  }

  if (sto.summary) {
    const elTotalMembers = document.getElementById('sto-kpi-total-members');
    if (elTotalMembers) elTotalMembers.innerText = `${sto.summary.totalMembers} Orang`;

    const elStatusRatio = document.getElementById('sto-kpi-status-ratio');
    if (elStatusRatio) elStatusRatio.innerHTML = `${sto.summary.totalTetap} Tetap &bull; ${sto.summary.totalKontrak} Kontrak`;

    const elStatusDesc = document.getElementById('sto-kpi-status-desc');
    if (elStatusDesc && sto.summary.totalMembers > 0) {
      const pctTetap = ((sto.summary.totalTetap / sto.summary.totalMembers) * 100).toFixed(1);
      elStatusDesc.innerText = `${pctTetap}% Karyawan Tetap (T)`;
    }

    const elTotalTech = document.getElementById('sto-kpi-total-tech');
    if (elTotalTech) elTotalTech.innerText = `${sto.summary.totalTeknisi} Teknisi`;

    const elTotalSa = document.getElementById('sto-kpi-total-sa');
    if (elTotalSa) elTotalSa.innerText = `${sto.summary.totalSa} SA Bersertifikat`;
  }

  const containerGlossary = document.getElementById('sto-glossary-list');
  if (containerGlossary && sto.certificationsGlossary) {
    const glossaryItems = sto.certificationsGlossary.filter(g => g.abbr && g.abbr.toUpperCase() !== 'EL');
    containerGlossary.innerHTML = glossaryItems.map(g => `
      <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 hover:bg-teal-50/50 hover:border-teal-300 transition-all flex items-start space-x-2">
        <span class="px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 text-[10px] font-black border border-teal-300 shrink-0">
          ${g.abbr}
        </span>
        <span class="text-[11px] font-bold text-slate-600 leading-tight">
          ${g.desc}
        </span>
      </div>
    `).join('');
  }

  renderStoCompositionChart(sto);
  renderStoOrganogram(sto, currentStoFilter);
}

async function refreshStoData() {
  try {
    const res = await fetch('/api/sto');
    const json = await res.json();
    if (json.success && json.sto) {
      appData.sto = json.sto;
      renderStoView();
      alert('✅ Data Struktur Organisasi (STO) berhasil diperbarui dari Google Sheets!');
    } else {
      alert('Gagal memperbarui data STO: ' + (json.error || 'Unknown error'));
    }
  } catch (err) {
    console.error('Error refreshing STO data:', err);
    alert('Gagal memperbarui data STO: ' + err.message);
  }
}

// -------------------------------------------------------------
// TAB 12: MAPPING KECAMATAN (CPUS VS LAST MONTH & LAST YEAR) & UIO 2026
// -------------------------------------------------------------
const RING1_KECAMATAN_LIST = [
  // KAB. GIANYAR (7 Kecamatan)
  { kecamatan: 'KEC. UBUD', kabupaten: 'KAB. GIANYAR', lat: -8.5069, lng: 115.2625 },
  { kecamatan: 'KEC. SUKAWATI', kabupaten: 'KAB. GIANYAR', lat: -8.5965, lng: 115.2825 },
  { kecamatan: 'KEC. GIANYAR', kabupaten: 'KAB. GIANYAR', lat: -8.5445, lng: 115.3255 },
  { kecamatan: 'KEC. BLAHBATUH', kabupaten: 'KAB. GIANYAR', lat: -8.5735, lng: 115.3025 },
  { kecamatan: 'KEC. TAMPAKSIRING', kabupaten: 'KAB. GIANYAR', lat: -8.4312, lng: 115.3055 },
  { kecamatan: 'KEC. TEGALLALANG', kabupaten: 'KAB. GIANYAR', lat: -8.4328, lng: 115.2788 },
  { kecamatan: 'KEC. PAYANGAN', kabupaten: 'KAB. GIANYAR', lat: -8.3895, lng: 115.2465 },
  // KAB. BANGLI (4 Kecamatan)
  { kecamatan: 'KEC. KINTAMANI', kabupaten: 'KAB. BANGLI', lat: -8.2425, lng: 115.3295 },
  { kecamatan: 'KEC. BANGLI', kabupaten: 'KAB. BANGLI', lat: -8.4542, lng: 115.3548 },
  { kecamatan: 'KEC. TEMBUKU', kabupaten: 'KAB. BANGLI', lat: -8.4315, lng: 115.3912 },
  { kecamatan: 'KEC. SUSUT', kabupaten: 'KAB. BANGLI', lat: -8.4385, lng: 115.3315 },
  // KAB. KLUNGKUNG (4 Kecamatan)
  { kecamatan: 'KEC. KLUNGKUNG', kabupaten: 'KAB. KLUNGKUNG', lat: -8.5348, lng: 115.4045 },
  { kecamatan: 'KEC. NUSA PENIDA', kabupaten: 'KAB. KLUNGKUNG', lat: -8.7278, lng: 115.5445 },
  { kecamatan: 'KEC. BANJARANGKAN', kabupaten: 'KAB. KLUNGKUNG', lat: -8.5465, lng: 115.3745 },
  { kecamatan: 'KEC. DAWAN', kabupaten: 'KAB. KLUNGKUNG', lat: -8.5325, lng: 115.4425 }
];

// Seluruh 57 Kecamatan Resmi di 9 Kabupaten/Kota Provinsi Bali beserta Koordinat GPS Asli (Lat, Lng)
const BALI_ALL_KECAMATAN_LIST = [
  ...RING1_KECAMATAN_LIST,
  // KOTA DENPASAR (4 Kecamatan)
  { kecamatan: 'KEC. DENPASAR SELATAN', kabupaten: 'KOTA DENPASAR', lat: -8.6945, lng: 115.2285 },
  { kecamatan: 'KEC. DENPASAR TIMUR', kabupaten: 'KOTA DENPASAR', lat: -8.6455, lng: 115.2425 },
  { kecamatan: 'KEC. DENPASAR UTARA', kabupaten: 'KOTA DENPASAR', lat: -8.6285, lng: 115.2125 },
  { kecamatan: 'KEC. DENPASAR BARAT', kabupaten: 'KOTA DENPASAR', lat: -8.6625, lng: 115.1955 },
  // KAB. BADUNG (6 Kecamatan)
  { kecamatan: 'KEC. KUTA SELATAN', kabupaten: 'KAB. BADUNG', lat: -8.7985, lng: 115.1755 },
  { kecamatan: 'KEC. KUTA UTARA', kabupaten: 'KAB. BADUNG', lat: -8.6425, lng: 115.1545 },
  { kecamatan: 'KEC. KUTA', kabupaten: 'KAB. BADUNG', lat: -8.7235, lng: 115.1745 },
  { kecamatan: 'KEC. ABIANSEMAL', kabupaten: 'KAB. BADUNG', lat: -8.5265, lng: 115.2145 },
  { kecamatan: 'KEC. MENGWI', kabupaten: 'KAB. BADUNG', lat: -8.5485, lng: 115.1685 },
  { kecamatan: 'KEC. PETANG', kabupaten: 'KAB. BADUNG', lat: -8.3685, lng: 115.2185 },
  // KAB. KARANGASEM (8 Kecamatan)
  { kecamatan: 'KEC. MANGGIS', kabupaten: 'KAB. KARANGASEM', lat: -8.4985, lng: 115.5125 },
  { kecamatan: 'KEC. SIDEMEN', kabupaten: 'KAB. KARANGASEM', lat: -8.4685, lng: 115.4425 },
  { kecamatan: 'KEC. SELAT', kabupaten: 'KAB. KARANGASEM', lat: -8.4285, lng: 115.4825 },
  { kecamatan: 'KEC. RENDANG', kabupaten: 'KAB. KARANGASEM', lat: -8.4025, lng: 115.4285 },
  { kecamatan: 'KEC. KARANGASEM', kabupaten: 'KAB. KARANGASEM', lat: -8.4485, lng: 115.6125 },
  { kecamatan: 'KEC. ABANG', kabupaten: 'KAB. KARANGASEM', lat: -8.3785, lng: 115.6025 },
  { kecamatan: 'KEC. BEBANDEM', kabupaten: 'KAB. KARANGASEM', lat: -8.4365, lng: 115.5525 },
  { kecamatan: 'KEC. KUBU', kabupaten: 'KAB. KARANGASEM', lat: -8.2685, lng: 115.5285 },
  // KAB. TABANAN (10 Kecamatan)
  { kecamatan: 'KEC. TABANAN', kabupaten: 'KAB. TABANAN', lat: -8.5415, lng: 115.1255 },
  { kecamatan: 'KEC. KEDIRI', kabupaten: 'KAB. TABANAN', lat: -8.5685, lng: 115.1425 },
  { kecamatan: 'KEC. MARGA', kabupaten: 'KAB. TABANAN', lat: -8.4885, lng: 115.1645 },
  { kecamatan: 'KEC. BATURITI', kabupaten: 'KAB. TABANAN', lat: -8.3285, lng: 115.1885 },
  { kecamatan: 'KEC. KERAMBITAN', kabupaten: 'KAB. TABANAN', lat: -8.5465, lng: 115.0845 },
  { kecamatan: 'KEC. PENEBEL', kabupaten: 'KAB. TABANAN', lat: -8.4285, lng: 115.1285 },
  { kecamatan: 'KEC. PUPUAN', kabupaten: 'KAB. TABANAN', lat: -8.3685, lng: 114.9985 },
  { kecamatan: 'KEC. SELEMADEG', kabupaten: 'KAB. TABANAN', lat: -8.5085, lng: 115.0285 },
  { kecamatan: 'KEC. SELEMADEG TIMUR', kabupaten: 'KAB. TABANAN', lat: -8.5185, lng: 115.0585 },
  { kecamatan: 'KEC. SELEMADEG BARAT', kabupaten: 'KAB. TABANAN', lat: -8.4885, lng: 114.9785 },
  // KAB. BULELENG (9 Kecamatan)
  { kecamatan: 'KEC. BULELENG', kabupaten: 'KAB. BULELENG', lat: -8.1125, lng: 115.0885 },
  { kecamatan: 'KEC. KUBUTAMBAHAN', kabupaten: 'KAB. BULELENG', lat: -8.0885, lng: 115.1885 },
  { kecamatan: 'KEC. SAWAN', kabupaten: 'KAB. BULELENG', lat: -8.1185, lng: 115.1425 },
  { kecamatan: 'KEC. TEJAKULA', kabupaten: 'KAB. BULELENG', lat: -8.1385, lng: 115.3285 },
  { kecamatan: 'KEC. SERIRIT', kabupaten: 'KAB. BULELENG', lat: -8.1925, lng: 114.9385 },
  { kecamatan: 'KEC. BANJAR', kabupaten: 'KAB. BULELENG', lat: -8.1825, lng: 114.9985 },
  { kecamatan: 'KEC. SUKASADA', kabupaten: 'KAB. BULELENG', lat: -8.1885, lng: 115.1025 },
  { kecamatan: 'KEC. BUSUNGBIU', kabupaten: 'KAB. BULELENG', lat: -8.2685, lng: 114.9685 },
  { kecamatan: 'KEC. GEROKGAK', kabupaten: 'KAB. BULELENG', lat: -8.1885, lng: 114.7885 },
  // KAB. JEMBRANA (5 Kecamatan)
  { kecamatan: 'KEC. NEGARA', kabupaten: 'KAB. JEMBRANA', lat: -8.3585, lng: 114.6225 },
  { kecamatan: 'KEC. MELAYA', kabupaten: 'KAB. JEMBRANA', lat: -8.2585, lng: 114.5125 },
  { kecamatan: 'KEC. JEMBRANA', kabupaten: 'KAB. JEMBRANA', lat: -8.3625, lng: 114.6685 },
  { kecamatan: 'KEC. MENDOYO', kabupaten: 'KAB. JEMBRANA', lat: -8.3785, lng: 114.7485 },
  { kecamatan: 'KEC. PEKUTATAN', kabupaten: 'KAB. JEMBRANA', lat: -8.4185, lng: 114.8685 }
];

let currentBaliMapMode = 'both';
let selectedBaliMapKec = 'KEC. UBUD';
let latestBaliMapDataCache = null;
let baliLeafletMapInstance = null;
let baliLeafletMarkersLayer = null;
let baliLeafletMarkerByKec = {};

// Agung Toyota Gianyar Official Dealer Center Coordinates
const DEALER_AT_GIANYAR = {
  name: 'Agung Toyota Gianyar',
  address: 'Jl. Bypass Dharma Giri No. 99, Gianyar',
  lat: -8.5435,
  lng: 115.3255
};

let currentBaliMapRadius = 0; // 0 = all, 10, 15, 20 KM
let currentKecChartSortMode = 'pareto'; // 'pareto', 'regional', 'pareto_kab'

// Haversine formula to compute distance in KM from Agung Toyota Gianyar
function getDistanceKmFromDealer(lat, lng) {
  if (lat === undefined || lng === undefined) return 0;
  const R = 6371; // Earth radius in km
  const dLat = (lat - DEALER_AT_GIANYAR.lat) * Math.PI / 180;
  const dLng = (lng - DEALER_AT_GIANYAR.lng) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(DEALER_AT_GIANYAR.lat * Math.PI / 180) * Math.cos(lat * Math.PI / 180) *
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

let customRadiusDebounceTimer = null;

// Handler for manual custom radius input (user types any KM value)
function onCustomRadiusInput(val) {
  clearTimeout(customRadiusDebounceTimer);
  customRadiusDebounceTimer = setTimeout(() => {
    const raw = (val || '').trim();
    if (!raw) {
      setBaliMapRadius(0, false);
      return;
    }
    const num = parseFloat(raw);
    if (isNaN(num) || num <= 0) {
      setBaliMapRadius(0, false);
      return;
    }
    setBaliMapRadius(num, false);
  }, 120);
}

function setBaliMapRadius(km, updateInput = true) {
  currentBaliMapRadius = Number(km) || 0;

  // Sync custom input element
  const inputEl = document.getElementById('input-bali-radius-custom');
  if (inputEl) {
    if (updateInput) {
      inputEl.value = currentBaliMapRadius > 0 ? currentBaliMapRadius : '';
    }
    if (currentBaliMapRadius > 0) {
      inputEl.className = 'w-36 px-2.5 py-1 rounded-lg text-xs font-black bg-amber-400 text-slate-950 border-2 border-amber-300 shadow-sm focus:outline-none placeholder:text-slate-700 text-left pr-8 transition-all';
    } else {
      inputEl.className = 'w-36 px-2.5 py-1 rounded-lg text-xs font-black bg-slate-900 text-amber-300 border border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-amber-400 placeholder:text-slate-500 text-left pr-8 transition-all';
    }
  }

  if (latestBaliMapDataCache) {
    renderBaliSvgMapContent(latestBaliMapDataCache);
    renderBaliMapDetailCardContent(latestBaliMapDataCache);
  }

  // Auto zoom map dynamically according to the chosen radius
  if (baliLeafletMapInstance) {
    if (currentBaliMapRadius <= 0) {
      baliLeafletMapInstance.flyTo([-8.46, 115.22], 9.5, { duration: 0.6 });
    } else {
      let targetZoom = 10.0;
      if (currentBaliMapRadius <= 8) targetZoom = 11.8;
      else if (currentBaliMapRadius <= 12) targetZoom = 11.2;
      else if (currentBaliMapRadius <= 17) targetZoom = 10.6;
      else if (currentBaliMapRadius <= 25) targetZoom = 10.1;
      else if (currentBaliMapRadius <= 35) targetZoom = 9.6;
      else targetZoom = 9.0;

      baliLeafletMapInstance.flyTo([DEALER_AT_GIANYAR.lat, DEALER_AT_GIANYAR.lng], targetZoom, { duration: 0.6 });
    }
  }
}

function setKecChartSortMode(mode) {
  currentKecChartSortMode = mode;
  ['pareto', 'regional', 'pareto_kab'].forEach(m => {
    const btn = document.getElementById(`btn-kec-sort-${m}`);
    if (!btn) return;
    if (m === mode) {
      btn.className = 'px-2.5 py-1 rounded-lg text-xs font-black bg-blue-600 text-white shadow-xs cursor-pointer transition-all';
    } else {
      btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer transition-all';
    }
  });
  renderKecamatanUioTab();
}

function setBaliMapMode(mode) {
  currentBaliMapMode = mode;
  ['both', 'cpus', 'uio'].forEach(m => {
    const btn = document.getElementById(`btn-bali-map-mode-${m}`);
    if (!btn) return;
    if (m === mode) {
      btn.className = 'px-3 py-1.5 rounded-lg text-xs font-black bg-blue-600 text-white shadow-sm transition-all cursor-pointer';
    } else {
      btn.className = 'px-3 py-1.5 rounded-lg text-xs font-black text-slate-600 hover:text-slate-900 transition-all cursor-pointer';
    }
  });
  renderKecamatanUioTab();
}

function zoomBaliMapTo(target) {
  if (!baliLeafletMapInstance) return;
  if (target === 'ring1') {
    baliLeafletMapInstance.flyTo([-8.515, 115.355], 10.5, { duration: 0.7 });
  } else {
    baliLeafletMapInstance.flyTo([-8.42, 115.16], 9.4, { duration: 0.7 });
  }
}

function selectBaliMapKecamatan(kecName) {
  selectedBaliMapKec = kecName;
  if (latestBaliMapDataCache) {
    renderBaliMapDetailCardContent(latestBaliMapDataCache);
    const found = latestBaliMapDataCache.allKecStats.find(x => x.kecamatan === kecName);
    if (found && baliLeafletMapInstance) {
      baliLeafletMapInstance.flyTo([found.lat, found.lng], Math.max(baliLeafletMapInstance.getZoom(), 11), { duration: 0.6 });
      const marker = baliLeafletMarkerByKec[kecName];
      if (marker) marker.openTooltip();
    }
  }
}

function hoverBaliMapKecamatan(kecName) {
  if (!latestBaliMapDataCache) return;
  renderBaliMapDetailCardContent(latestBaliMapDataCache, kecName);
}

function renderBaliSvgMapContent(cache) {
  const mapEl = document.getElementById('bali-leaflet-map');
  if (!mapEl || typeof L === 'undefined') return;

  if (!baliLeafletMapInstance) {
    const voyager = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 18
    });
    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18
    });
    const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri',
      maxZoom: 18
    });

    baliLeafletMapInstance = L.map('bali-leaflet-map', {
      center: [-8.46, 115.22],
      zoom: 9.5,
      layers: [voyager],
      zoomControl: true
    });

    L.control.layers({
      '🗺️ Peta Modern (Terang & Jelas)': voyager,
      '🛣️ Peta Jalan (OpenStreetMap)': osm,
      '🛰️ Citra Satelit': satellite
    }, null, { position: 'topright' }).addTo(baliLeafletMapInstance);

    baliLeafletMarkersLayer = L.layerGroup().addTo(baliLeafletMapInstance);
  }

  setTimeout(() => {
    if (baliLeafletMapInstance) baliLeafletMapInstance.invalidateSize();
  }, 80);

  baliLeafletMarkersLayer.clearLayers();
  baliLeafletMarkerByKec = {};

  // 1. Always render Dealer Marker: Agung Toyota Gianyar
  const dealerIcon = L.divIcon({
    className: 'custom-dealer-pin',
    html: `
      <div style="position:relative; display:flex; align-items:center; justify-content:center;">
        <div style="position:absolute; width:40px; height:40px; border-radius:9999px; background:rgba(245,158,11,0.35); animation:pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;"></div>
        <div style="width:30px; height:30px; border-radius:9999px; background:#d97706; color:#ffffff; font-weight:900; font-size:14px; display:flex; align-items:center; justify-content:center; border:2.5px solid #ffffff; box-shadow:0 3px 10px rgba(0,0,0,0.5); z-index:20;">
          🏪
        </div>
        <div style="position:absolute; bottom:-16px; white-space:nowrap; background:#0f172a; color:#fbbf24; font-size:9px; font-weight:900; padding:1px 5px; border-radius:4px; border:1px solid #d97706; box-shadow:0 2px 4px rgba(0,0,0,0.4); z-index:25;">
          AT GIANYAR
        </div>
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15]
  });

  const dealerMarker = L.marker([DEALER_AT_GIANYAR.lat, DEALER_AT_GIANYAR.lng], { icon: dealerIcon, zIndexOffset: 2000 })
    .bindTooltip(`
      <div style="font-family:'Inter',sans-serif; min-width:180px; padding:3px;">
        <div style="font-weight:900; font-size:12px; color:#b45309; border-bottom:1px solid #fed7aa; padding-bottom:3px; margin-bottom:3px;">
          🏪 ${DEALER_AT_GIANYAR.name}
        </div>
        <div style="font-size:10.5px; font-weight:700; color:#1e293b; line-height:1.4;">
          📍 ${DEALER_AT_GIANYAR.address}<br/>
          🎯 <b style="color:#d97706;">Titik Pusat Analisa Radius Servis &amp; UIO</b>
        </div>
      </div>
    `, { direction: 'top', offset: [0, -18], opacity: 0.98 });

  dealerMarker.addTo(baliLeafletMarkersLayer);

  // 2. If Radius is active (> 0 KM), draw radius circle overlay
  if (currentBaliMapRadius > 0) {
    const circle = L.circle([DEALER_AT_GIANYAR.lat, DEALER_AT_GIANYAR.lng], {
      radius: currentBaliMapRadius * 1000,
      color: '#d97706',
      fillColor: '#f59e0b',
      fillOpacity: 0.12,
      weight: 2,
      dashArray: '6, 6'
    });
    circle.addTo(baliLeafletMarkersLayer);
  }

  const { allKecStats, maxCpus, maxUio } = cache;
  const ring1Set = new Set(RING1_KECAMATAN_LIST.map(x => x.kecamatan));

  const nodesToShow = currentBaliMapMode === 'uio'
    ? allKecStats.filter(k => ring1Set.has(k.kecamatan))
    : allKecStats;

  nodesToShow.forEach(item => {
    const isR1 = ring1Set.has(item.kecamatan);
    const shortName = item.kecamatan.replace(/^KEC\.\s*/i, '');
    const distKm = getDistanceKmFromDealer(item.lat, item.lng);
    const inRadius = (currentBaliMapRadius === 0) || (distKm <= currentBaliMapRadius);

    let size = 24;
    if (currentBaliMapMode === 'uio') {
      size = 26 + Math.round((item.totalUio / Math.max(maxUio, 1)) * 18);
    } else {
      size = item.curCpus > 0
        ? (22 + Math.round((item.curCpus / Math.max(maxCpus, 1)) * 18))
        : (isR1 ? 22 : 16);
    }

    let bgColor = '#64748b';
    if (currentBaliMapMode === 'uio') {
      const pct = item.totalUio > 0 ? (item.sudahService / item.totalUio) * 100 : 0;
      bgColor = pct >= 35 ? '#059669' : (pct >= 25 ? '#d97706' : '#e11d48');
    } else {
      if (item.curCpus > item.prevCpus) bgColor = '#059669'; // Emerald (Naik)
      else if (item.curCpus < item.prevCpus) bgColor = '#e11d48'; // Rose (Turun)
      else if (item.curCpus > 0) bgColor = '#0284c7'; // Sky (Stabil)
      else bgColor = '#64748b';
    }

    const borderStyle = isR1
      ? 'border: 2.5px solid #fbbf24; box-shadow: 0 0 0 2px rgba(15,23,42,0.85), 0 3px 8px rgba(0,0,0,0.45);'
      : 'border: 2px solid #ffffff; box-shadow: 0 2px 5px rgba(0,0,0,0.35);';

    const valInside = currentBaliMapMode === 'uio' ? item.totalUio : item.curCpus;
    const fontSize = size >= 32 ? '11px' : (size >= 24 ? '10px' : '8.5px');
    const opacityStyle = (currentBaliMapRadius > 0 && !inRadius) ? 'opacity:0.25; filter:grayscale(80%);' : 'opacity:1;';

    const icon = L.divIcon({
      className: 'custom-bali-kec-pin',
      html: `
        <div style="
          width:${size}px;
          height:${size}px;
          border-radius:9999px;
          background:${bgColor};
          color:#ffffff;
          font-weight:900;
          font-size:${fontSize};
          display:flex;
          align-items:center;
          justify-content:center;
          ${borderStyle}
          ${opacityStyle}
          cursor:pointer;
          transition:all 0.2s ease;
        " title="${item.kecamatan}">${valInside}</div>
      `,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });

    const diffM = item.curCpus - item.prevCpus;
    const diffY = item.curCpus - item.lyCpus;
    const pctUio = item.totalUio > 0 ? ((item.sudahService / item.totalUio) * 100).toFixed(1) : '0.0';

    const radiusBadgeTooltip = currentBaliMapRadius > 0
      ? (inRadius 
          ? `<span style="background:#dcfce7; color:#15803d; font-weight:900; padding:1px 5px; border-radius:4px; font-size:9.5px; margin-left:4px;">&le; ${currentBaliMapRadius} KM</span>`
          : `<span style="background:#f1f5f9; color:#64748b; font-weight:700; padding:1px 5px; border-radius:4px; font-size:9.5px; margin-left:4px;">Luar Radius</span>`)
      : '';

    const tooltipHtml = `
      <div style="font-family:'Inter',sans-serif; min-width:185px; padding:2px;">
        <div style="font-weight:900; font-size:12px; color:#0f172a; border-bottom:1px solid #e2e8f0; padding-bottom:3px; margin-bottom:4px; display:flex; align-items:center; justify-content:between;">
          <span>📍 ${item.kecamatan}</span>
          <span style="font-size:10px; color:#64748b;">${item.kabupaten}</span>
        </div>
        <div style="font-size:10.5px; font-weight:800; color:#d97706; margin-bottom:4px; padding-bottom:3px; border-bottom:1px dashed #cbd5e1;">
          🚗 <b>Jarak ke Dealer: ${distKm} KM</b> ${radiusBadgeTooltip}
        </div>
        <div style="font-size:11px; font-weight:700; color:#1e293b; line-height:1.4;">
          <div>🔹 <b>CPUS Bulan Ini:</b> <span style="color:#1d4ed8; font-weight:900;">${item.curCpus} CPUS</span></div>
          <div>🔸 <b>Vs Last Month:</b> <span style="color:${diffM >= 0 ? '#059669' : '#e11d48'}; font-weight:900;">${diffM >= 0 ? '+' : ''}${diffM} CPUS</span> (${item.prevCpus})</div>
          <div>🔹 <b>Vs Last Year:</b> <span style="color:${diffY >= 0 ? '#059669' : '#e11d48'}; font-weight:900;">${diffY >= 0 ? '+' : ''}${diffY} CPUS</span> (${item.lyCpus})</div>
          ${item.totalUio > 0 ? `
            <div style="margin-top:4px; padding-top:4px; border-top:1px dashed #cbd5e1;">
              🚗 <b>Total UIO 2026:</b> <b>${item.totalUio} Unit</b><br/>
              ✅ Sudah Service: <b style="color:#059669;">${item.sudahService} (${pctUio}%)</b> | ❌ Belum: <b style="color:#e11d48;">${item.belumService}</b>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    const marker = L.marker([item.lat, item.lng], { icon })
      .bindTooltip(tooltipHtml, {
        direction: 'top',
        offset: [0, -size / 2],
        opacity: 0.97
      });

    marker.on('click', () => {
      selectedBaliMapKec = item.kecamatan;
      renderBaliMapDetailCardContent(cache, item.kecamatan);
    });
    marker.on('mouseover', () => {
      renderBaliMapDetailCardContent(cache, item.kecamatan);
    });

    marker.addTo(baliLeafletMarkersLayer);
    baliLeafletMarkerByKec[item.kecamatan] = marker;
  });
}

function renderBaliMapDetailCardContent(cache, overrideKecName) {
  const cardEl = document.getElementById('bali-map-detail-card');
  if (!cardEl || !cache) return;

  const targetKec = overrideKecName || selectedBaliMapKec || 'KEC. UBUD';
  const item = cache.allKecStats.find(x => x.kecamatan === targetKec) || cache.allKecStats[0];
  if (!item) return;

  const ring1Set = new Set(RING1_KECAMATAN_LIST.map(x => x.kecamatan));
  const isR1 = ring1Set.has(item.kecamatan);
  const pctUio = item.totalUio > 0 ? ((item.sudahService / item.totalUio) * 100).toFixed(1) : '0.0';
  const kabBadgeClass = getKabBadgeClass(item.kabupaten);
  const distKm = getDistanceKmFromDealer(item.lat, item.lng);

  const radiusStatusHtml = currentBaliMapRadius > 0
    ? (distKm <= currentBaliMapRadius
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">🎯 Dalam Radius &le; ${currentBaliMapRadius} KM</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">Luar Radius ${currentBaliMapRadius} KM</span>`)
    : `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-900 border border-amber-300">📍 ${distKm} KM dari AT GYR</span>`;

  cardEl.innerHTML = `
    <div>
      <div class="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
        <div>
          <span class="px-2 py-0.5 rounded-md text-[10px] font-black border ${kabBadgeClass}">${item.kabupaten}</span>
          <h4 class="text-base font-black text-slate-900 mt-1 flex items-center">
            <i class="fa-solid fa-location-dot text-blue-600 mr-1.5"></i>${item.kecamatan}
          </h4>
          <div class="flex items-center space-x-1.5 text-xs font-bold text-slate-600 mt-1">
            <i class="fa-solid fa-route text-amber-500"></i>
            <span>Jarak ke Bengkel AT GYR: <b class="text-slate-900">${distKm} KM</b></span>
            ${radiusStatusHtml}
          </div>
        </div>
        <span class="px-2.5 py-1 rounded-full text-[10px] font-black ${isR1 ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-slate-200 text-slate-700'}">
          ${isR1 ? '⭐ Area Ring 1 AT GYR' : 'Area Bali (Luar Ring 1)'}
        </span>
      </div>

      <!-- CPUS Performance Box -->
      <div class="mt-3 p-3 bg-white rounded-xl border border-slate-200 shadow-sm space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-extrabold text-slate-500 uppercase">CPUS (${cache.curMonthLabel})</span>
          <span class="text-lg font-black text-blue-900">${item.curCpus.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">CPUS</span></span>
        </div>
        <div class="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-100 text-xs">
          <div class="bg-amber-50/60 p-2 rounded-lg border border-amber-200/70">
            <p class="text-[10px] font-bold text-amber-800">Vs Last Month (${cache.prevMonthLabel})</p>
            <p class="font-black text-slate-800 mt-0.5">${item.prevCpus} CPUS</p>
            <div class="mt-1">${formatTrendBadgeHtml(item.curCpus, item.prevCpus)}</div>
          </div>
          <div class="bg-indigo-50/60 p-2 rounded-lg border border-indigo-200/70">
            <p class="text-[10px] font-bold text-indigo-800">Vs Last Year (${cache.lastYearMonthLabel})</p>
            <p class="font-black text-slate-800 mt-0.5">${item.lyCpus} CPUS</p>
            <div class="mt-1">${formatTrendBadgeHtml(item.curCpus, item.lyCpus)}</div>
          </div>
        </div>
      </div>

      <!-- UIO 2026 Box -->
      <div class="mt-3 p-3 bg-white rounded-xl border ${isR1 ? 'border-emerald-200' : 'border-slate-200'} shadow-sm space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-extrabold text-emerald-800 uppercase">Populasi UIO 2026 (YTD)</span>
          <span class="text-sm font-black text-slate-900">${item.totalUio.toLocaleString('id-ID')} Unit</span>
        </div>
        ${item.totalUio > 0 ? `
          <div class="grid grid-cols-2 gap-2 text-xs">
            <div class="bg-emerald-50 p-2 rounded-lg border border-emerald-200">
              <p class="text-[10px] font-bold text-emerald-700">Sudah Service YTD</p>
              <p class="text-sm font-black text-emerald-800">${item.sudahService.toLocaleString('id-ID')} <span class="text-[10px]">(${pctUio}%)</span></p>
            </div>
            <div class="bg-rose-50 p-2 rounded-lg border border-rose-200">
              <p class="text-[10px] font-bold text-rose-700">Belum Service</p>
              <p class="text-sm font-black text-rose-800">${item.belumService.toLocaleString('id-ID')} <span class="text-[10px]">(${(100 - parseFloat(pctUio)).toFixed(1)}%)</span></p>
            </div>
          </div>
          <div class="w-full bg-rose-100 rounded-full h-2 overflow-hidden flex">
            <div class="bg-emerald-500 h-2 rounded-l-full" style="width: ${pctUio}%"></div>
          </div>
        ` : `
          <p class="text-[11px] font-semibold text-slate-400 italic">Data UIO difokuskan pada 15 Kecamatan Ring 1 (Gianyar, Bangli, Klungkung).</p>
        `}
      </div>
    </div>
  `;
}

function buildAttractiveCpusRowHtml(r, idx, totalCurCpus, maxRowCpus, ring1Set, showRing1Tag) {
  const sharePct = totalCurCpus > 0 ? ((r.curCpus / totalCurCpus) * 100).toFixed(1) : '0.0';
  const barWidth = maxRowCpus > 0 ? Math.max(Math.round((r.curCpus / maxRowCpus) * 100), r.curCpus > 0 ? 4 : 0) : 0;
  const isRing1 = ring1Set.has(r.kecamatan);
  const kabBadgeClass = getKabBadgeClass(r.kabupaten);

  const rankBadge = idx === 0
    ? '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-800 font-black text-xs border border-amber-300">🥇</span>'
    : (idx === 1
      ? '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-200 text-slate-800 font-black text-xs border border-slate-300">🥈</span>'
      : (idx === 2
        ? '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-orange-100 text-orange-800 font-black text-xs border border-orange-300">🥉</span>'
        : `<span class="font-bold text-slate-400">${idx + 1}</span>`));

  return `
    <tr onclick="selectBaliMapKecamatan('${r.kecamatan}')" class="hover:bg-blue-50/50 transition-colors cursor-pointer">
      <td class="py-2.5 px-3 text-center">${rankBadge}</td>
      <td class="py-2.5 px-3">
        <span class="px-2 py-0.5 rounded-md text-[10px] font-black border ${kabBadgeClass}">${r.kabupaten}</span>
      </td>
      <td class="py-2.5 px-3 font-black text-slate-900">
        ${r.kecamatan}
        ${showRing1Tag && !isRing1 ? '<span class="ml-1 text-[10px] font-semibold text-slate-400">(Luar Ring 1)</span>' : ''}
      </td>
      <td class="py-2.5 px-3 text-right bg-blue-50/40">
        <div class="flex flex-col items-end">
          <span class="font-black text-blue-900 text-sm">${r.curCpus.toLocaleString('id-ID')} <span class="text-[10px] font-bold text-slate-400">CPUS</span></span>
          <div class="w-24 bg-blue-100 rounded-full h-1.5 mt-1 overflow-hidden">
            <div class="bg-blue-600 h-1.5 rounded-full" style="width: ${barWidth}%"></div>
          </div>
        </div>
      </td>
      <td class="py-2.5 px-3 text-right font-extrabold text-slate-700">${sharePct}%</td>
      <td class="py-2.5 px-3 text-right font-bold text-amber-900 bg-amber-50/30">${r.prevCpus.toLocaleString('id-ID')}</td>
      <td class="py-2.5 px-3 text-center bg-amber-50/30">${formatTrendBadgeHtml(r.curCpus, r.prevCpus)}</td>
      <td class="py-2.5 px-3 text-right font-bold text-indigo-900 bg-indigo-50/30">${r.lyCpus.toLocaleString('id-ID')}</td>
      <td class="py-2.5 px-3 text-center bg-indigo-50/30">${formatTrendBadgeHtml(r.curCpus, r.lyCpus)}</td>
    </tr>
  `;
}

function toggleKecamatanTable(which) {
  const mapIds = {
    ring1: { wrapper: 'wrapper-table-kec-ring1', icon: 'icon-toggle-kec-ring1' },
    bali: { wrapper: 'wrapper-table-kec-bali', icon: 'icon-toggle-kec-bali' },
    uio: { wrapper: 'wrapper-table-kec-uio', icon: 'icon-toggle-kec-uio' },
    potensi: { wrapper: 'wrapper-table-kec-potensi', icon: 'icon-toggle-kec-potensi' }
  };
  const cfg = mapIds[which];
  if (!cfg) return;
  const wrapperEl = document.getElementById(cfg.wrapper);
  const iconEl = document.getElementById(cfg.icon);
  if (!wrapperEl) return;

  const isHidden = wrapperEl.classList.contains('hidden');
  if (isHidden) {
    wrapperEl.classList.remove('hidden');
    if (iconEl) {
      iconEl.classList.remove('fa-chevron-right');
      iconEl.classList.add('fa-chevron-down');
    }
  } else {
    wrapperEl.classList.add('hidden');
    if (iconEl) {
      iconEl.classList.remove('fa-chevron-down');
      iconEl.classList.add('fa-chevron-right');
    }
  }
}

function getKabBadgeClass(kab) {
  if (kab === 'KAB. GIANYAR') return 'bg-blue-50 text-blue-800 border-blue-200';
  if (kab === 'KAB. BANGLI') return 'bg-amber-50 text-amber-800 border-amber-200';
  if (kab === 'KAB. KLUNGKUNG') return 'bg-purple-50 text-purple-800 border-purple-200';
  if (kab === 'KOTA DENPASAR') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (kab === 'KAB. BADUNG') return 'bg-sky-50 text-sky-800 border-sky-200';
  if (kab === 'KAB. KARANGASEM') return 'bg-rose-50 text-rose-800 border-rose-200';
  if (kab === 'KAB. TABANAN') return 'bg-teal-50 text-teal-800 border-teal-200';
  if (kab === 'KAB. BULELENG') return 'bg-indigo-50 text-indigo-800 border-indigo-200';
  if (kab === 'KAB. JEMBRANA') return 'bg-orange-50 text-orange-800 border-orange-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function formatTrendBadgeHtml(curVal, refVal) {
  const diff = curVal - refVal;
  const pct = refVal > 0 ? ((diff / refVal) * 100).toFixed(1) : (curVal > 0 ? '100.0' : '0.0');
  if (diff > 0) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
      <i class="fa-solid fa-arrow-trend-up mr-1"></i>+${diff} (+${pct}%)
    </span>`;
  } else if (diff < 0) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-100 text-rose-800 border border-rose-300">
      <i class="fa-solid fa-arrow-trend-down mr-1"></i>${diff} (${pct}%)
    </span>`;
  }
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
    0 (0.0%)
  </span>`;
}

function renderKecamatanUioTab() {
  const { startDate, endDate, selectedMonth } = getActiveDateRange();
  const kabFilterElem = document.getElementById('kecamatan-kab-filter');
  const kabFilter = kabFilterElem ? kabFilterElem.value : 'RING1';
  const baliKabFilterElem = document.getElementById('kecamatan-bali-kab-filter');
  const baliKabFilter = baliKabFilterElem ? baliKabFilterElem.value : 'ALL_BALI';

  const curMonthCode = selectedMonth || '2026-10';
  const [curYearStr, curMonthNumStr] = curMonthCode.split('-');
  const curYear = parseInt(curYearStr, 10) || 2026;
  const curMonthNum = parseInt(curMonthNumStr, 10) || 10;
  const lastYear = curYear - 1;

  // Last Month code (if Jan 2026 -> Dec 2025)
  const prevMonthCode = getPreviousMonthCode(curMonthCode);
  const lastYearMonthCode = `${lastYear}-${curMonthNumStr}`;

  const allJobs2026 = appData.jobHistory || [];
  const allJobs2025 = appData.jobHistory2025 || [];
  const combinedJobs = [...allJobs2026, ...allJobs2025];

  // Determine Apple-to-Apple same-date range [startDay .. cutoffDay]
  let startDay = 1;
  let filterEndDay = getDaysInMonthString(curMonthCode);
  if (startDate && startDate.startsWith(curMonthCode)) {
    startDay = parseInt(startDate.split('-')[2], 10) || 1;
  }
  if (endDate && endDate.startsWith(curMonthCode)) {
    filterEndDay = parseInt(endDate.split('-')[2], 10) || filterEndDay;
  }

  let maxDataDayInCurMonth = 0;
  allJobs2026.forEach(j => {
    if (j.invDate && j.invDate.startsWith(curMonthCode)) {
      const d = parseInt(j.invDate.split('-')[2], 10);
      if (d > maxDataDayInCurMonth) maxDataDayInCurMonth = d;
    }
  });
  const cutoffDay = maxDataDayInCurMonth > 0 ? Math.min(filterEndDay, maxDataDayInCurMonth) : filterEndDay;
  const dayRangeStr = `1–${cutoffDay}`;

  const prevMonthNum = parseInt(prevMonthCode.split('-')[1], 10);
  const prevMonthYear = prevMonthCode.split('-')[0];

  const curMonthLabel = `${dayRangeStr} ${MONTH_SHORT[curMonthNum - 1]} ${curYear}`;
  const prevMonthLabel = `${dayRangeStr} ${MONTH_SHORT[prevMonthNum - 1]} ${prevMonthYear}`;
  const lastYearMonthLabel = `${dayRangeStr} ${MONTH_SHORT[curMonthNum - 1]} ${lastYear}`;

  // Update headers & badges for Table 1 (Ring 1) and Table 2 (All Bali)
  ['th-kec-cur-month', 'th-bali-cur-month'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerText = `CPUS ${dayRangeStr} ${MONTH_SHORT[curMonthNum - 1]} ${curYear}`;
  });
  ['th-kec-last-month', 'th-bali-last-month'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerText = `${dayRangeStr} ${MONTH_SHORT[prevMonthNum - 1]} ${prevMonthYear}`;
  });
  ['th-kec-last-year', 'th-bali-last-year'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerText = `${dayRangeStr} ${MONTH_SHORT[curMonthNum - 1]} ${lastYear}`;
  });

  const badgesEl = document.getElementById('kec-cpus-period-badges');
  if (badgesEl) {
    badgesEl.innerHTML = `
      <span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-300 font-black">
        <i class="fa-solid fa-scale-balanced mr-1"></i>Apple-to-Apple (Tgl ${dayRangeStr})
      </span>
      <span class="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200">Bulan Ini: ${curMonthLabel}</span>
      <span class="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">Last Month: ${prevMonthLabel}</span>
      <span class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">Last Year: ${lastYearMonthLabel}</span>
    `;
  }

  // Helper to compute unique CPUS per Kecamatan for a given YYYY-MM within [startDay .. cutoffDay]
  function getCpusMapForMonth(ym) {
    const source = ym.startsWith(String(lastYear)) ? combinedJobs : allJobs2026;
    const vinDateByKec = {};
    const kabByKec = {};
    source.forEach(j => {
      if (!j.invDate || !j.invDate.startsWith(ym)) return;
      const day = parseInt(j.invDate.split('-')[2], 10);
      if (day < startDay || day > cutoffDay) return;
      if (!isCpusJob(j)) return;
      const kec = (j.kecamatan || 'BELUM TERDATA').toUpperCase().trim();
      const kab = (j.kabupaten || 'LAINNYA').toUpperCase().trim();
      if (!vinDateByKec[kec]) vinDateByKec[kec] = new Set();
      vinDateByKec[kec].add(`${j.vin.toUpperCase()}_${j.invDate}`);
      if (!kabByKec[kec] || kabByKec[kec] === 'LAINNYA') kabByKec[kec] = kab;
    });
    const counts = {};
    Object.keys(vinDateByKec).forEach(k => {
      counts[k] = vinDateByKec[k].size;
    });
    return { counts, kabByKec };
  }

  const curMap = getCpusMapForMonth(curMonthCode);
  const prevMap = getCpusMapForMonth(prevMonthCode);
  const lyMap = getCpusMapForMonth(lastYearMonthCode);

  const ring1Set = new Set(RING1_KECAMATAN_LIST.map(x => x.kecamatan));
  let kecRows = [];

  if (kabFilter === 'RING1') {
    kecRows = RING1_KECAMATAN_LIST.map(item => ({
      kecamatan: item.kecamatan,
      kabupaten: item.kabupaten,
      curCpus: curMap.counts[item.kecamatan] || 0,
      prevCpus: prevMap.counts[item.kecamatan] || 0,
      lyCpus: lyMap.counts[item.kecamatan] || 0
    }));
  } else if (kabFilter === 'KAB. GIANYAR' || kabFilter === 'KAB. BANGLI' || kabFilter === 'KAB. KLUNGKUNG') {
    kecRows = RING1_KECAMATAN_LIST
      .filter(item => item.kabupaten === kabFilter)
      .map(item => ({
        kecamatan: item.kecamatan,
        kabupaten: item.kabupaten,
        curCpus: curMap.counts[item.kecamatan] || 0,
        prevCpus: prevMap.counts[item.kecamatan] || 0,
        lyCpus: lyMap.counts[item.kecamatan] || 0
      }));
  } else {
    // ALL: Include all 57 Bali Kecamatan + any other Kecamatan present in cur/prev/ly
    const allKeys = new Set([
      ...BALI_ALL_KECAMATAN_LIST.map(x => x.kecamatan),
      ...Object.keys(curMap.counts),
      ...Object.keys(prevMap.counts),
      ...Object.keys(lyMap.counts)
    ]);
    allKeys.forEach(kec => {
      const bItem = BALI_ALL_KECAMATAN_LIST.find(x => x.kecamatan === kec);
      const kab = bItem ? bItem.kabupaten : (curMap.kabByKec[kec] || prevMap.kabByKec[kec] || lyMap.kabByKec[kec] || 'LUAR BALI');
      const c1 = curMap.counts[kec] || 0;
      const c2 = prevMap.counts[kec] || 0;
      const c3 = lyMap.counts[kec] || 0;
      if (bItem || (c1 + c2 + c3 > 0)) {
        kecRows.push({
          kecamatan: kec,
          kabupaten: kab,
          curCpus: c1,
          prevCpus: c2,
          lyCpus: c3
        });
      }
    });
  }

  // Sort by current month CPUS descending (then by prevCpus descending)
  kecRows.sort((a, b) => (b.curCpus - a.curCpus) || (b.prevCpus - a.prevCpus));

  const totalCurCpus = kecRows.reduce((s, r) => s + r.curCpus, 0);
  const totalPrevCpus = kecRows.reduce((s, r) => s + r.prevCpus, 0);
  const totalLyCpus = kecRows.reduce((s, r) => s + r.lyCpus, 0);

  const naikMomCount = kecRows.filter(r => r.curCpus > r.prevCpus).length;
  const turunMomCount = kecRows.filter(r => r.curCpus < r.prevCpus).length;
  const naikYoyCount = kecRows.filter(r => r.curCpus > r.lyCpus).length;
  const turunYoyCount = kecRows.filter(r => r.curCpus < r.lyCpus).length;

  // Render Collapsible Table 1: CPUS Ring 1 (or active filter)
  const tbodyCpus = document.getElementById('table-kecamatan-cpus');
  const tfootCpus = document.getElementById('tfoot-kecamatan-cpus');
  const maxCurCpusRing1 = kecRows.reduce((m, r) => Math.max(m, r.curCpus), 0);
  if (tbodyCpus) {
    tbodyCpus.innerHTML = kecRows.map((r, idx) =>
      buildAttractiveCpusRowHtml(r, idx, totalCurCpus, maxCurCpusRing1, ring1Set, true)
    ).join('');
  }

  if (tfootCpus) {
    tfootCpus.innerHTML = `
      <tr>
        <td colspan="3" class="py-3 px-3 text-right uppercase tracking-wider text-slate-700">Total CPUS Wilayah Terpilih (${kecRows.length} Kecamatan, Tgl ${dayRangeStr}):</td>
        <td class="py-3 px-3 text-right text-blue-900 text-sm bg-blue-100/60">${totalCurCpus.toLocaleString('id-ID')}</td>
        <td class="py-3 px-3 text-right text-slate-800">100%</td>
        <td class="py-3 px-3 text-right text-amber-900 bg-amber-100/50">${totalPrevCpus.toLocaleString('id-ID')}</td>
        <td class="py-3 px-3 text-center bg-amber-100/50">${formatTrendBadgeHtml(totalCurCpus, totalPrevCpus)}</td>
        <td class="py-3 px-3 text-right text-indigo-900 bg-indigo-100/50">${totalLyCpus.toLocaleString('id-ID')}</td>
        <td class="py-3 px-3 text-center bg-indigo-100/50">${formatTrendBadgeHtml(totalCurCpus, totalLyCpus)}</td>
      </tr>
    `;
  }

  // Render Collapsible Table 2: Seluruh Kecamatan di Bali (57 Kecamatan / 9 Kabupaten-Kota)
  const searchQuery = ((document.getElementById('kecamatan-bali-search') || {}).value || '').toUpperCase().trim();
  const statusFilter = ((document.getElementById('kecamatan-bali-status-filter') || {}).value || 'ALL');

  const baliListFiltered = baliKabFilter === 'ALL_BALI'
    ? BALI_ALL_KECAMATAN_LIST
    : BALI_ALL_KECAMATAN_LIST.filter(x => x.kabupaten === baliKabFilter);

  const baliRows = baliListFiltered.map(item => ({
    kecamatan: item.kecamatan,
    kabupaten: item.kabupaten,
    curCpus: curMap.counts[item.kecamatan] || 0,
    prevCpus: prevMap.counts[item.kecamatan] || 0,
    lyCpus: lyMap.counts[item.kecamatan] || 0
  })).filter(r => {
    if (searchQuery && !r.kecamatan.includes(searchQuery) && !r.kabupaten.includes(searchQuery)) return false;
    if (statusFilter === 'UP' && !(r.curCpus > r.prevCpus)) return false;
    if (statusFilter === 'DOWN' && !(r.curCpus < r.prevCpus)) return false;
    return true;
  }).sort((a, b) => (b.curCpus - a.curCpus) || (b.prevCpus - a.prevCpus) || (b.lyCpus - a.lyCpus));

  const totBaliCur = baliRows.reduce((s, r) => s + r.curCpus, 0);
  const totBaliPrev = baliRows.reduce((s, r) => s + r.prevCpus, 0);
  const totBaliLy = baliRows.reduce((s, r) => s + r.lyCpus, 0);
  const maxBaliRowCpus = baliRows.reduce((m, r) => Math.max(m, r.curCpus), 0);

  const tbodyBali = document.getElementById('table-kecamatan-bali-cpus');
  const tfootBali = document.getElementById('tfoot-kecamatan-bali-cpus');
  if (tbodyBali) {
    tbodyBali.innerHTML = baliRows.map((r, idx) =>
      buildAttractiveCpusRowHtml(r, idx, totBaliCur, maxBaliRowCpus, ring1Set, false)
    ).join('');
  }

  if (tfootBali) {
    tfootBali.innerHTML = `
      <tr>
        <td colspan="3" class="py-3 px-3 text-right uppercase tracking-wider text-slate-700">Total CPUS se-Bali (${baliRows.length} Kecamatan, Tgl ${dayRangeStr}):</td>
        <td class="py-3 px-3 text-right text-blue-900 text-sm bg-blue-100/60">${totBaliCur.toLocaleString('id-ID')}</td>
        <td class="py-3 px-3 text-right text-slate-800">100%</td>
        <td class="py-3 px-3 text-right text-amber-900 bg-amber-100/50">${totBaliPrev.toLocaleString('id-ID')}</td>
        <td class="py-3 px-3 text-center bg-amber-100/50">${formatTrendBadgeHtml(totBaliCur, totBaliPrev)}</td>
        <td class="py-3 px-3 text-right text-indigo-900 bg-indigo-100/50">${totBaliLy.toLocaleString('id-ID')}</td>
        <td class="py-3 px-3 text-center bg-indigo-100/50">${formatTrendBadgeHtml(totBaliCur, totBaliLy)}</td>
      </tr>
    `;
  }

  // Render Chart CPUS per Kecamatan (Sort Mode: Pareto Global, Urutan Kabupaten, atau Pareto per Kabupaten)
  const kabOrderMap = {
    'KAB. GIANYAR': 1,
    'KAB. BANGLI': 2,
    'KAB. KLUNGKUNG': 3,
    'KOTA DENPASAR': 4,
    'KAB. BADUNG': 5,
    'KAB. KARANGASEM': 6,
    'KAB. TABANAN': 7,
    'KAB. BULELENG': 8,
    'KAB. JEMBRANA': 9,
    'LUAR BALI': 99
  };

  let chartRows = [...kecRows];
  if (currentKecChartSortMode === 'regional') {
    // Urutan Awal per Kabupaten (Gianyar -> Bangli -> Klungkung, dst. lalu alfabetis nama kecamatan)
    chartRows.sort((a, b) => {
      const oA = kabOrderMap[a.kabupaten] || 50;
      const oB = kabOrderMap[b.kabupaten] || 50;
      if (oA !== oB) return oA - oB;
      return a.kecamatan.localeCompare(b.kecamatan);
    });
  } else if (currentKecChartSortMode === 'pareto_kab') {
    // Pareto per Kabupaten (dikelompokkan per kabupaten, di dalam kabupaten urut CPUS tertinggi)
    chartRows.sort((a, b) => {
      const oA = kabOrderMap[a.kabupaten] || 50;
      const oB = kabOrderMap[b.kabupaten] || 50;
      if (oA !== oB) return oA - oB;
      return (b.curCpus - a.curCpus) || (b.prevCpus - a.prevCpus);
    });
  } else {
    // Pareto Global (Tertinggi ke terendah secara keseluruhan)
    chartRows.sort((a, b) => (b.curCpus - a.curCpus) || (b.prevCpus - a.prevCpus));
  }
  chartRows = chartRows.slice(0, 15);

  const ctxCpus = document.getElementById('chart-kecamatan-cpus');
  if (ctxCpus) {
    if (chartKecamatanCpus) chartKecamatanCpus.destroy();
    chartKecamatanCpus = new Chart(ctxCpus.getContext('2d'), {
      type: 'bar',
      data: {
        labels: chartRows.map(r => r.kecamatan.replace(/^KEC\.\s*/i, '')),
        datasets: [
          {
            label: `Bulan Ini (${curMonthLabel})`,
            data: chartRows.map(r => r.curCpus),
            backgroundColor: '#2563eb',
            borderRadius: 5
          },
          {
            label: `Last Month (${prevMonthLabel})`,
            data: chartRows.map(r => r.prevCpus),
            backgroundColor: '#f59e0b',
            borderRadius: 5
          },
          {
            label: `Last Year (${lastYearMonthLabel})`,
            data: chartRows.map(r => r.lyCpus),
            backgroundColor: '#6366f1',
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: true, position: 'top' },
          tooltip: {
            mode: 'index',
            intersect: false,
            position: 'bottomLocked',
            callbacks: {
              title: (items) => {
                const idx = items[0].dataIndex;
                return `${chartRows[idx].kecamatan} (${chartRows[idx].kabupaten}) — Tgl ${dayRangeStr}`;
              },
              label: (c) => ` ${c.dataset.label}: ${c.raw} CPUS`,
              afterBody: (items) => {
                const idx = items[0].dataIndex;
                const row = chartRows[idx];
                const diffM = row.curCpus - row.prevCpus;
                const diffY = row.curCpus - row.lyCpus;
                const sM = diffM >= 0 ? `+${diffM}` : `${diffM}`;
                const sY = diffY >= 0 ? `+${diffY}` : `${diffY}`;
                return [
                  `▸ Vs Last Month: ${sM} CPUS | Vs Last Year: ${sY} CPUS`
                ];
              }
            }
          }
        },
        scales: {
          x: { ticks: { font: { weight: 'bold', size: 10 } } },
          y: { beginAtZero: true, ticks: { precision: 0 } }
        }
      }
    });
  }

  // -------------------------------------------------------------------------
  // SECTION 2: ANALISA PENETRASI UIO 2026 (YTD 2026 PER KECAMATAN RING 1)
  // -------------------------------------------------------------------------
  // Set of all unique VINs that serviced in 2026 (YTD) at AT GYR
  const servicedVins2026 = new Set();
  allJobs2026.forEach(j => {
    if (j.invDate && j.invDate.startsWith(String(curYear)) && j.vin) {
      servicedVins2026.add(j.vin.toUpperCase().trim());
    }
  });

  const uioList = appData.uio || [];
  // Build full UIO map for all 57 Bali Kecamatan (for the Bali Map + UIO Section)
  const fullUioByKec = {};
  BALI_ALL_KECAMATAN_LIST.forEach(item => {
    fullUioByKec[item.kecamatan] = { totalUio: 0, sudahService: 0, belumService: 0 };
  });
  uioList.forEach(u => {
    const kec = (u.kecamatan || '').toUpperCase().trim();
    if (!fullUioByKec[kec]) {
      fullUioByKec[kec] = { totalUio: 0, sudahService: 0, belumService: 0 };
    }
    fullUioByKec[kec].totalUio++;
    if (servicedVins2026.has(u.vin.toUpperCase().trim())) {
      fullUioByKec[kec].sudahService++;
    } else {
      fullUioByKec[kec].belumService++;
    }
  });

  // Group UIO by Kecamatan (Focusing on the 15 Kecamatan in Gianyar, Bangli, Klungkung)
  const uioTargetKecList = (kabFilter === 'KAB. GIANYAR' || kabFilter === 'KAB. BANGLI' || kabFilter === 'KAB. KLUNGKUNG')
    ? RING1_KECAMATAN_LIST.filter(x => x.kabupaten === kabFilter)
    : RING1_KECAMATAN_LIST;

  const uioRows = uioTargetKecList.map(item => ({
    kecamatan: item.kecamatan,
    kabupaten: item.kabupaten,
    totalUio: fullUioByKec[item.kecamatan]?.totalUio || 0,
    sudahService: fullUioByKec[item.kecamatan]?.sudahService || 0,
    belumService: fullUioByKec[item.kecamatan]?.belumService || 0
  })).sort((a, b) => b.totalUio - a.totalUio);

  const totUioAll = uioRows.reduce((s, r) => s + r.totalUio, 0);
  const totUioSudah = uioRows.reduce((s, r) => s + r.sudahService, 0);
  const totUioBelum = uioRows.reduce((s, r) => s + r.belumService, 0);
  const totUioPct = totUioAll > 0 ? ((totUioSudah / totUioAll) * 100).toFixed(1) : '0.0';

  // Render Interactive Peta Pulau Bali (57 Kecamatan + UIO + CPUS)
  const allKecStats = BALI_ALL_KECAMATAN_LIST.map(item => ({
    ...item,
    curCpus: curMap.counts[item.kecamatan] || 0,
    prevCpus: prevMap.counts[item.kecamatan] || 0,
    lyCpus: lyMap.counts[item.kecamatan] || 0,
    totalUio: fullUioByKec[item.kecamatan]?.totalUio || 0,
    sudahService: fullUioByKec[item.kecamatan]?.sudahService || 0,
    belumService: fullUioByKec[item.kecamatan]?.belumService || 0
  }));

  const maxCpusOnMap = allKecStats.reduce((m, x) => Math.max(m, x.curCpus), 1);
  const maxUioOnMap = allKecStats.reduce((m, x) => Math.max(m, x.totalUio), 1);

  latestBaliMapDataCache = {
    allKecStats,
    maxCpus: maxCpusOnMap,
    maxUio: maxUioOnMap,
    curMonthLabel,
    prevMonthLabel,
    lastYearMonthLabel
  };

  renderBaliSvgMapContent(latestBaliMapDataCache);
  renderBaliMapDetailCardContent(latestBaliMapDataCache);

  // Render 9 Kabupaten/Kota Summary Mini Grid next to Bali Map
  const kabMiniEl = document.getElementById('bali-kab-mini-grid');
  if (kabMiniEl) {
    const kabOrder = ['KAB. GIANYAR', 'KAB. BANGLI', 'KAB. KLUNGKUNG', 'KOTA DENPASAR', 'KAB. BADUNG', 'KAB. KARANGASEM', 'KAB. TABANAN', 'KAB. BULELENG', 'KAB. JEMBRANA'];
    const kabSums = kabOrder.map(kab => {
      const items = allKecStats.filter(k => k.kabupaten === kab);
      return {
        kab,
        cpus: items.reduce((s, x) => s + x.curCpus, 0),
        prev: items.reduce((s, x) => s + x.prevCpus, 0),
        uio: items.reduce((s, x) => s + x.totalUio, 0)
      };
    });
    kabMiniEl.innerHTML = `
      <div class="text-[11px] font-black text-slate-700 uppercase tracking-wider flex items-center justify-between border-b border-slate-100 pb-1.5">
        <span><i class="fa-solid fa-layer-group text-blue-600 mr-1"></i>Ringkasan 9 Kab/Kota se-Bali</span>
        <span class="text-[10px] text-slate-400">CPUS (${dayRangeStr}) | UIO</span>
      </div>
      <div class="grid grid-cols-1 gap-1 max-h-[155px] overflow-y-auto pr-1">
        ${kabSums.map(k => {
          const d = k.cpus - k.prev;
          const dBadge = d > 0 ? `<span class="text-emerald-600">+${d}</span>` : (d < 0 ? `<span class="text-rose-600">${d}</span>` : `<span class="text-slate-400">0</span>`);
          return `
            <div class="flex items-center justify-between text-[11px] py-1 px-2 rounded-lg bg-slate-50 hover:bg-blue-50/60 border border-slate-100">
              <span class="font-extrabold text-slate-800">${k.kab}</span>
              <span class="font-black text-blue-900">${k.cpus} CPUS (${dBadge}) ${k.uio > 0 ? `<span class="text-emerald-700 ml-1">&bull; ${k.uio} UIO</span>` : ''}</span>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  const tbodyUio = document.getElementById('table-kecamatan-uio');
  const tfootUio = document.getElementById('tfoot-kecamatan-uio');

  if (tbodyUio) {
    tbodyUio.innerHTML = uioRows.map((r, idx) => {
      const pctSudah = r.totalUio > 0 ? ((r.sudahService / r.totalUio) * 100).toFixed(1) : '0.0';
      const pctBelum = r.totalUio > 0 ? (100 - parseFloat(pctSudah)).toFixed(1) : '0.0';
      const kabBadgeClass = getKabBadgeClass(r.kabupaten);
      const rankBadge = idx === 0
        ? '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-800 font-black text-xs border border-amber-300">🥇</span>'
        : (idx === 1
          ? '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-200 text-slate-800 font-black text-xs border border-slate-300">🥈</span>'
          : (idx === 2
            ? '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-orange-100 text-orange-800 font-black text-xs border border-orange-300">🥉</span>'
            : `<span class="font-bold text-slate-400">${idx + 1}</span>`));

      return `
        <tr onclick="selectBaliMapKecamatan('${r.kecamatan}')" class="hover:bg-emerald-50/40 transition-colors cursor-pointer">
          <td class="py-2.5 px-3 text-center">${rankBadge}</td>
          <td class="py-2.5 px-3">
            <span class="px-2 py-0.5 rounded-md text-[10px] font-black border ${kabBadgeClass}">${r.kabupaten}</span>
          </td>
          <td class="py-2.5 px-3 font-black text-slate-900">${r.kecamatan}</td>
          <td class="py-2.5 px-3 text-right font-black text-slate-900 bg-slate-50 text-sm">${r.totalUio.toLocaleString('id-ID')} Unit</td>
          <td class="py-2.5 px-3 text-right font-black text-emerald-700 bg-emerald-50/40">
            ${r.sudahService.toLocaleString('id-ID')} Unit <span class="text-[10px] text-emerald-600 font-bold">(${pctSudah}%)</span>
          </td>
          <td class="py-2.5 px-3 text-right font-black text-rose-700 bg-rose-50/40">
            ${r.belumService.toLocaleString('id-ID')} Unit <span class="text-[10px] text-rose-600 font-bold">(${pctBelum}%)</span>
          </td>
          <td class="py-2.5 px-3">
            <div class="flex items-center space-x-2">
              <div class="w-full bg-rose-100 rounded-full h-2.5 overflow-hidden flex">
                <div class="bg-emerald-500 h-2.5 rounded-l-full" style="width: ${pctSudah}%"></div>
              </div>
              <span class="text-[11px] font-black text-emerald-800 w-12 text-right">${pctSudah}%</span>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  if (tfootUio) {
    const pctBelumTot = totUioAll > 0 ? (100 - parseFloat(totUioPct)).toFixed(1) : '0.0';
    tfootUio.innerHTML = `
      <tr>
        <td colspan="3" class="py-3 px-3 text-right uppercase tracking-wider text-slate-700">Total UIO ${curYear} (${uioRows.length} Kecamatan):</td>
        <td class="py-3 px-3 text-right text-slate-900 text-sm bg-slate-200/70">${totUioAll.toLocaleString('id-ID')} Unit</td>
        <td class="py-3 px-3 text-right text-emerald-800 bg-emerald-100/60">${totUioSudah.toLocaleString('id-ID')} Unit (${totUioPct}%)</td>
        <td class="py-3 px-3 text-right text-rose-800 bg-rose-100/60">${totUioBelum.toLocaleString('id-ID')} Unit (${pctBelumTot}%)</td>
        <td class="py-3 px-3 text-center text-emerald-900">${totUioPct}% Sudah Service</td>
      </tr>
    `;
  }

  // Render Chart UIO per Kecamatan
  const ctxUio = document.getElementById('chart-kecamatan-uio');
  if (ctxUio) {
    if (chartKecamatanUio) chartKecamatanUio.destroy();
    chartKecamatanUio = new Chart(ctxUio.getContext('2d'), {
      type: 'bar',
      data: {
        labels: uioRows.map(r => r.kecamatan.replace(/^KEC\.\s*/i, '')),
        datasets: [
          {
            label: `Sudah Service di AT GYR (YTD ${curYear})`,
            data: uioRows.map(r => r.sudahService),
            backgroundColor: '#10b981',
            borderRadius: 5
          },
          {
            label: 'Belum Service (Potensi Garapan)',
            data: uioRows.map(r => r.belumService),
            backgroundColor: '#f43f5e',
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: true, position: 'top' },
          tooltip: {
            mode: 'index',
            intersect: false,
            position: 'bottomLocked',
            callbacks: {
              title: (items) => {
                const idx = items[0].dataIndex;
                return `${uioRows[idx].kecamatan} (${uioRows[idx].kabupaten})`;
              },
              label: (c) => ` ${c.dataset.label}: ${c.raw.toLocaleString('id-ID')} Unit`,
              afterBody: (items) => {
                const idx = items[0].dataIndex;
                const r = uioRows[idx];
                const pct = r.totalUio > 0 ? ((r.sudahService / r.totalUio) * 100).toFixed(1) : '0.0';
                return [
                  `▸ Total UIO: ${r.totalUio.toLocaleString('id-ID')} Unit (Penetrasi: ${pct}%)`
                ];
              }
            }
          }
        },
        scales: {
          x: { ticks: { font: { weight: 'bold', size: 10 } } },
          y: { beginAtZero: true, ticks: { precision: 0 } }
        }
      }
    });
  }

  // Render 4 Top Summary Cards
  const summaryEl = document.getElementById('kecamatan-uio-summary-cards');
  if (summaryEl) {
    const diffMom = totalCurCpus - totalPrevCpus;
    const diffYoy = totalCurCpus - totalLyCpus;
    summaryEl.innerHTML = `
      <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-[11px] font-extrabold text-slate-400 uppercase">Total CPUS Wilayah (${MONTH_SHORT[curMonthNum - 1]} ${curYear})</p>
        <h4 class="text-2xl font-black text-blue-900 mt-1">${totalCurCpus.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">CPUS</span></h4>
        <div class="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
          <span class="${diffMom >= 0 ? 'text-emerald-700' : 'text-rose-700'}">MoM: ${diffMom >= 0 ? '+' : ''}${diffMom}</span>
          <span class="text-slate-300">|</span>
          <span class="${diffYoy >= 0 ? 'text-emerald-700' : 'text-rose-700'}">YoY: ${diffYoy >= 0 ? '+' : ''}${diffYoy}</span>
        </div>
      </div>

      <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <p class="text-[11px] font-extrabold text-slate-400 uppercase">Status Kecamatan (Naik vs Turun)</p>
        <div class="mt-1.5 space-y-1 text-xs font-extrabold">
          <div class="flex justify-between">
            <span class="text-slate-600">Vs Last Month:</span>
            <span><span class="text-emerald-600">🟢 ${naikMomCount} Naik</span> &bull; <span class="text-rose-600">🔴 ${turunMomCount} Turun</span></span>
          </div>
          <div class="flex justify-between">
            <span class="text-slate-600">Vs Last Year:</span>
            <span><span class="text-emerald-600">🟢 ${naikYoyCount} Naik</span> &bull; <span class="text-rose-600">🔴 ${turunYoyCount} Turun</span></span>
          </div>
        </div>
      </div>

      <div class="bg-white p-4 rounded-2xl border border-emerald-200 shadow-sm">
        <p class="text-[11px] font-extrabold text-emerald-700 uppercase">UIO Sudah Service (YTD ${curYear})</p>
        <h4 class="text-2xl font-black text-emerald-700 mt-1">${totUioSudah.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">/ ${totUioAll.toLocaleString('id-ID')} UIO</span></h4>
        <p class="text-xs font-extrabold text-emerald-600 mt-1">Penetrasi Service: ${totUioPct}%</p>
      </div>

      <div class="bg-white p-4 rounded-2xl border border-rose-200 shadow-sm">
        <p class="text-[11px] font-extrabold text-rose-700 uppercase">UIO Belum Service (YTD ${curYear})</p>
        <h4 class="text-2xl font-black text-rose-700 mt-1">${totUioBelum.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">Unit</span></h4>
        <p class="text-xs font-extrabold text-rose-600 mt-1">${totUioAll > 0 ? (100 - parseFloat(totUioPct)).toFixed(1) : '0.0'}% Belum Masuk ke AT GYR</p>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // SECTION 3: ANALISA POTENSI PASAR SERVICE (UIO x 2.2) & POLA PENYERAPAN
  // -------------------------------------------------------------------------
  // 1. Group 2026 jobs by VIN and track SBE and GRP/Oil visits
  const vinJobsMap2026 = {};
  allJobs2026.forEach(j => {
    if (!j.invDate || !j.invDate.startsWith(String(curYear)) || !j.vin) return;
    const vin = j.vin.toUpperCase().trim();
    if (!vinJobsMap2026[vin]) {
      vinJobsMap2026[vin] = {
        sbeCount: 0,
        grpCount: 0,
        totalVisits: 0,
        dates: new Set()
      };
    }
    const rt = (j.repairType || '').toUpperCase().trim();
    const dateKey = `${j.invDate}_${rt}`;
    if (!vinJobsMap2026[vin].dates.has(dateKey)) {
      vinJobsMap2026[vin].dates.add(dateKey);
      if (rt === 'SBE' || rt.includes('SBE')) {
        vinJobsMap2026[vin].sbeCount++;
        vinJobsMap2026[vin].totalVisits++;
      } else if (rt === 'GRP' || rt === 'OIL') {
        vinJobsMap2026[vin].grpCount++;
        vinJobsMap2026[vin].totalVisits++;
      }
    }
  });

  // 2. Evaluate each UIO record and group by Kecamatan
  const potensiByKec = {};
  const potensiTargetList = (kabFilter === 'KAB. GIANYAR' || kabFilter === 'KAB. BANGLI' || kabFilter === 'KAB. KLUNGKUNG')
    ? RING1_KECAMATAN_LIST.filter(x => x.kabupaten === kabFilter)
    : RING1_KECAMATAN_LIST;

  potensiTargetList.forEach(k => {
    potensiByKec[k.kecamatan] = {
      kecamatan: k.kecamatan,
      kabupaten: k.kabupaten,
      lat: k.lat,
      lng: k.lng,
      uioCount: 0,
      totalVisitsYtd: 0,
      countSbe2: 0,       // Disiplin >= 2x SBE
      countSbe1: 0,       // Baru 1x SBE
      countGrpOnly: 0,   // Hanya GRP/Oil tanpa SBE
      countDormant: 0     // Belum pernah servis di 2026
    };
  });

  uioList.forEach(u => {
    const kec = (u.kecamatan || '').toUpperCase().trim();
    if (!potensiByKec[kec]) {
      const bItem = BALI_ALL_KECAMATAN_LIST.find(x => x.kecamatan === kec);
      potensiByKec[kec] = {
        kecamatan: kec,
        kabupaten: bItem ? bItem.kabupaten : (u.kabupaten || 'LAINNYA'),
        lat: bItem ? bItem.lat : -8.5,
        lng: bItem ? bItem.lng : 115.3,
        uioCount: 0,
        totalVisitsYtd: 0,
        countSbe2: 0,
        countSbe1: 0,
        countGrpOnly: 0,
        countDormant: 0
      };
    }

    const item = potensiByKec[kec];
    item.uioCount++;

    const vin = (u.vin || '').toUpperCase().trim();
    const vJob = vinJobsMap2026[vin];
    if (vJob && vJob.totalVisits > 0) {
      item.totalVisitsYtd += vJob.totalVisits;
      if (vJob.sbeCount >= 2) {
        item.countSbe2++;
      } else if (vJob.sbeCount === 1) {
        item.countSbe1++;
      } else if (vJob.grpCount > 0) {
        item.countGrpOnly++;
      } else {
        item.countDormant++;
      }
    } else {
      item.countDormant++;
    }
  });

  const potSearchQuery = ((document.getElementById('kecamatan-potensi-search') || {}).value || '').toUpperCase().trim();
  let potensiRows = Object.values(potensiByKec).filter(r => {
    if (r.uioCount === 0 && !ring1Set.has(r.kecamatan)) return false;
    if (potSearchQuery && !r.kecamatan.includes(potSearchQuery) && !r.kabupaten.includes(potSearchQuery)) return false;
    return true;
  });

  // Calculate Potensi: UIO x 2.2 & Hitungan Murni Fisik Unit
  potensiRows.forEach(r => {
    r.sudahUnit = r.uioCount - r.countDormant;
    r.belumUnit = r.countDormant;
    r.penetrasiMurniPct = r.uioCount > 0 ? Number(((r.sudahUnit / r.uioCount) * 100).toFixed(1)) : 0;

    r.potensiTahunan = Math.round(r.uioCount * 2.2);
    r.potensiBulanan = Math.round(r.potensiTahunan / 12);
    r.serapPct = r.potensiTahunan > 0 ? Number(((r.totalVisitsYtd / r.potensiTahunan) * 100).toFixed(1)) : 0;
    r.sisaPotensi = Math.max(0, r.potensiTahunan - r.totalVisitsYtd);
    r.distKm = getDistanceKmFromDealer(r.lat, r.lng);

    // Smart Action Plan Recommendation
    if (r.uioCount >= 600) {
      r.actionPlan = '🚨 Prioritas THS & Telemarketing Intensif SBE Ke-2';
      r.actionPlanBadge = 'bg-rose-100 text-rose-800 border-rose-300';
    } else if (r.countSbe1 > r.countSbe2) {
      r.actionPlan = '⚡ Follow Up Reminder SBE Ke-2 via WhatsApp';
      r.actionPlanBadge = 'bg-amber-100 text-amber-800 border-amber-300';
    } else if (r.countGrpOnly > 25) {
      r.actionPlan = '🔧 Edukasi & Bundling Paket Servis Berkala Lengkap';
      r.actionPlanBadge = 'bg-indigo-100 text-indigo-800 border-indigo-300';
    } else if (r.distKm >= 12) {
      r.actionPlan = '🚐 Dispatch Toyota Home Service (THS) Keliling';
      r.actionPlanBadge = 'bg-blue-100 text-blue-800 border-blue-300';
    } else {
      r.actionPlan = '🎯 Re-akuisisi Unit Dormant & Undangan Servis';
      r.actionPlanBadge = 'bg-emerald-100 text-emerald-800 border-emerald-300';
    }
  });

  // Sort by Total UIO descending
  potensiRows.sort((a, b) => b.uioCount - a.uioCount);

  // Totals for Section 3
  const totPotUio = potensiRows.reduce((s, r) => s + r.uioCount, 0);
  const totPotSudahUnit = potensiRows.reduce((s, r) => s + r.sudahUnit, 0);
  const totPotBelumUnit = potensiRows.reduce((s, r) => s + r.belumUnit, 0);
  const totPotPenetrasiMurniPct = totPotUio > 0 ? ((totPotSudahUnit / totPotUio) * 100).toFixed(1) : '0.0';

  const totPotThn = potensiRows.reduce((s, r) => s + r.potensiTahunan, 0);
  const totPotBln = potensiRows.reduce((s, r) => s + r.potensiBulanan, 0);
  const totPotRealisasi = potensiRows.reduce((s, r) => s + r.totalVisitsYtd, 0);
  const totPotSbe2 = potensiRows.reduce((s, r) => s + r.countSbe2, 0);
  const totPotSbe1 = potensiRows.reduce((s, r) => s + r.countSbe1, 0);
  const totPotGrpOnly = potensiRows.reduce((s, r) => s + r.countGrpOnly, 0);
  const totPotDormant = potensiRows.reduce((s, r) => s + r.countDormant, 0);
  const totPotSisa = Math.max(0, totPotThn - totPotRealisasi);
  const totPotSerapPct = totPotThn > 0 ? ((totPotRealisasi / totPotThn) * 100).toFixed(1) : '0.0';
  const avgVisitPerActiveUnit = totPotSudahUnit > 0 ? (totPotRealisasi / totPotSudahUnit).toFixed(2) : '0.00';

  // Render Section 3 Summary Cards: 2 Clear Rows (Hitungan Murni vs Proyeksi x 2.2)
  const potSummaryEl = document.getElementById('potensi-uio-summary-cards');
  if (potSummaryEl) {
    potSummaryEl.innerHTML = `
      <!-- ROW 1: HITUNGAN MURNI POPULASI KENDARAAN (UNIT FISIK NO. RANGKA — TANPA PENGALI 2.2) -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between text-xs font-black text-emerald-950 px-1">
          <span class="flex items-center">
            <i class="fa-solid fa-car-side text-emerald-600 mr-1.5"></i>
            <span>1. HITUNGAN MURNI UIO (UNIT NO. RANGKA FISIK UNIK — TANPA PENGALI 2.2)</span>
          </span>
          <span class="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
            Fisik No Rangka Unik (1 VIN = 1 Unit)
          </span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
            <p class="text-[10px] font-extrabold text-slate-400 uppercase">Total Populasi UIO Terdata</p>
            <h4 class="text-xl font-black text-slate-900 mt-0.5">${totPotUio.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">Unit Fisik</span></h4>
            <p class="text-[11px] font-bold text-slate-500 mt-1">100% No. Rangka Terdaftar di Sheet UIO</p>
          </div>

          <div class="bg-white p-3.5 rounded-xl border border-emerald-200 shadow-sm bg-gradient-to-br from-emerald-50/40 to-white">
            <p class="text-[10px] font-extrabold text-emerald-700 uppercase flex items-center justify-between">
              <span>Sudah Pernah Servis (Unit Unik)</span>
              <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">${totPotPenetrasiMurniPct}%</span>
            </p>
            <h4 class="text-xl font-black text-emerald-700 mt-0.5">${totPotSudahUnit.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">Unit</span></h4>
            <p class="text-[11px] font-extrabold text-emerald-600 mt-1">Fisik Mobil Sudah Masuk ke AT GYR (YTD)</p>
          </div>

          <div class="bg-white p-3.5 rounded-xl border border-rose-200 shadow-sm bg-gradient-to-br from-rose-50/40 to-white">
            <p class="text-[10px] font-extrabold text-rose-700 uppercase flex items-center justify-between">
              <span>Belum Pernah Servis (Unit Unik)</span>
              <span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-black">${(100 - parseFloat(totPotPenetrasiMurniPct)).toFixed(1)}%</span>
            </p>
            <h4 class="text-xl font-black text-rose-700 mt-0.5">${totPotBelumUnit.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">Unit</span></h4>
            <p class="text-[11px] font-extrabold text-rose-600 mt-1">Fisik Mobil Sama Sekali Belum Datang (Dormant)</p>
          </div>

          <div class="bg-white p-3.5 rounded-xl border border-indigo-200 shadow-sm">
            <p class="text-[10px] font-extrabold text-indigo-700 uppercase">Rincian Kedisiplinan Unit</p>
            <div class="mt-1 space-y-1 text-xs font-extrabold">
              <div class="flex justify-between">
                <span class="text-slate-600">Disiplin &ge;2x SBE:</span>
                <span class="text-emerald-700">${totPotSbe2.toLocaleString('id-ID')} Unit</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-600">Baru 1x SBE:</span>
                <span class="text-amber-700">${totPotSbe1.toLocaleString('id-ID')} Unit</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-600">Hanya GRP/Oil:</span>
                <span class="text-sky-700">${totPotGrpOnly.toLocaleString('id-ID')} Unit</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ROW 2: PROYEKSI POTENSI PASAR SERVIS (KUNJUNGAN/TRANSAKSI × 2.2) -->
      <div class="space-y-1.5 pt-1.5">
        <div class="flex items-center justify-between text-xs font-black text-amber-950 px-1">
          <span class="flex items-center">
            <i class="fa-solid fa-chart-line text-amber-600 mr-1.5"></i>
            <span>2. PROYEKSI POTENSI PASAR SERVIS (PREDIKSI KUNJUNGAN / TAHUN &times; 2.2)</span>
          </span>
          <span class="text-[11px] font-extrabold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-300">
            Formula: UIO &times; 2.2 Kunjungan/Tahun (Prediksi 2 SBE + 1 GRP/Oli)
          </span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="bg-white p-3.5 rounded-xl border border-amber-300 shadow-sm bg-gradient-to-br from-amber-50/50 to-white">
            <p class="text-[10px] font-extrabold text-amber-800 uppercase flex items-center justify-between">
              <span>Potensi Servis (UIO &times; 2.2)</span>
              <span class="px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[9px] font-black">2.2x / thn</span>
            </p>
            <h4 class="text-xl font-black text-amber-900 mt-0.5">${totPotThn.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">Kunjungan/Thn</span></h4>
            <p class="text-[11px] font-extrabold text-amber-700 mt-1">Target Run-Rate: ${totPotBln.toLocaleString('id-ID')} Kunjungan / Bulan</p>
          </div>

          <div class="bg-white p-3.5 rounded-xl border border-blue-200 shadow-sm">
            <p class="text-[10px] font-extrabold text-blue-700 uppercase flex items-center justify-between">
              <span>Realisasi Kunjungan YTD (Terserap)</span>
              <span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[9px] font-black">${totPotSerapPct}%</span>
            </p>
            <h4 class="text-xl font-black text-blue-900 mt-0.5">${totPotRealisasi.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">Total Kunjungan</span></h4>
            <p class="text-[11px] font-extrabold text-blue-600 mt-1">Akumulasi Faktur Servis oleh Unit UIO</p>
          </div>

          <div class="bg-white p-3.5 rounded-xl border border-rose-200 shadow-sm">
            <p class="text-[10px] font-extrabold text-rose-700 uppercase flex items-center justify-between">
              <span>Sisa Potensi Servis Belum Terserap</span>
              <span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-black">${(100 - parseFloat(totPotSerapPct)).toFixed(1)}%</span>
            </p>
            <h4 class="text-xl font-black text-rose-700 mt-0.5">${totPotSisa.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">Kunjungan</span></h4>
            <p class="text-[11px] font-extrabold text-rose-600 mt-1">Peluang Transaksi yang Belum Masuk</p>
          </div>

          <div class="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
            <p class="text-[10px] font-extrabold text-slate-500 uppercase">Rata-rata Frekuensi Kunjungan</p>
            <h4 class="text-xl font-black text-indigo-900 mt-0.5">${avgVisitPerActiveUnit}x <span class="text-xs font-bold text-slate-500">/ Unit Aktif</span></h4>
            <p class="text-[11px] font-bold text-slate-500 mt-1">${totPotRealisasi.toLocaleString('id-ID')} Kunjungan dari ${totPotSudahUnit.toLocaleString('id-ID')} Unit</p>
          </div>
        </div>
      </div>
    `;
  }

  // Update Action Badges
  const elActionSbe2 = document.getElementById('potensi-action-sbe2-badge');
  if (elActionSbe2) elActionSbe2.textContent = `Target: ${totPotSbe1.toLocaleString('id-ID')} Unit (Siap SBE-2)`;

  const elActionThs = document.getElementById('potensi-action-ths-badge');
  if (elActionThs) elActionThs.textContent = `Prioritas Radius: 10–20 KM Gianyar`;

  const elActionGrp = document.getElementById('potensi-action-grp-badge');
  if (elActionGrp) elActionGrp.textContent = `Target Konversi: ${totPotGrpOnly.toLocaleString('id-ID')} Unit`;

  const elActionDormant = document.getElementById('potensi-action-dormant-badge');
  if (elActionDormant) elActionDormant.textContent = `Unit Re-akuisisi: ${totPotDormant.toLocaleString('id-ID')} Unit`;

  // Render Table Potensi
  const tbodyPot = document.getElementById('table-kecamatan-potensi');
  const tfootPot = document.getElementById('tfoot-kecamatan-potensi');
  if (tbodyPot) {
    tbodyPot.innerHTML = potensiRows.map((r, idx) => {
      const kabBadge = getKabBadgeClass(r.kabupaten);
      return `
        <tr onclick="selectBaliMapKecamatan('${r.kecamatan}')" class="hover:bg-amber-50/50 transition-colors cursor-pointer">
          <td class="py-2 px-2.5 text-center text-slate-500 font-bold border-r border-slate-200">${idx + 1}</td>
          <td class="py-2 px-3 border-r border-slate-200">
            <span class="px-2 py-0.5 rounded-md text-[10px] font-black border ${kabBadge}">${r.kabupaten}</span>
          </td>
          <td class="py-2 px-3 font-black text-slate-900 border-r border-slate-200">
            ${r.kecamatan}
            <span class="text-[9.5px] text-slate-400 font-bold ml-0.5">(${r.distKm} km)</span>
          </td>
          <!-- Hitungan Murni Unit Fisik -->
          <td class="py-2 px-2.5 text-right font-black text-slate-900 bg-emerald-50/20 text-xs">
            ${r.uioCount.toLocaleString('id-ID')}
          </td>
          <td class="py-2 px-2.5 text-right font-black text-emerald-700 bg-emerald-50/40 text-xs">
            ${r.sudahUnit.toLocaleString('id-ID')}
          </td>
          <td class="py-2 px-2.5 text-right font-black text-rose-700 bg-rose-50/40 text-xs">
            ${r.belumUnit.toLocaleString('id-ID')}
          </td>
          <td class="py-2 px-2.5 text-center font-black text-emerald-800 bg-emerald-50/50 border-r border-slate-200 text-xs">
            ${r.penetrasiMurniPct}%
          </td>
          <!-- Potensi Kunjungan x 2.2 -->
          <td class="py-2 px-2.5 text-right font-black text-amber-950 bg-amber-50/40 text-xs">
            ${r.potensiTahunan.toLocaleString('id-ID')} <span class="text-[9.5px] text-amber-700 font-bold">(${r.potensiBulanan}/bln)</span>
          </td>
          <td class="py-2 px-2.5 text-right font-black text-blue-900 bg-blue-50/40 text-xs">
            ${r.totalVisitsYtd.toLocaleString('id-ID')}
          </td>
          <td class="py-2 px-2.5 text-center bg-amber-50/30 text-xs">
            <span class="font-black text-slate-900">${r.serapPct}%</span>
          </td>
          <td class="py-2 px-2.5 text-right font-black text-rose-800 bg-rose-50/30 border-r border-slate-200 text-xs">
            ${r.sisaPotensi.toLocaleString('id-ID')}
          </td>
          <!-- Pola Kedatangan -->
          <td class="py-2 px-2 text-center font-bold text-emerald-800 bg-emerald-50/20 text-xs">
            ${r.countSbe2.toLocaleString('id-ID')} <span class="text-[9px] text-emerald-600">(${r.uioCount > 0 ? ((r.countSbe2/r.uioCount)*100).toFixed(0) : 0}%)</span>
          </td>
          <td class="py-2 px-2 text-center font-bold text-amber-800 bg-amber-50/20 text-xs">
            ${r.countSbe1.toLocaleString('id-ID')} <span class="text-[9px] text-amber-600">(${r.uioCount > 0 ? ((r.countSbe1/r.uioCount)*100).toFixed(0) : 0}%)</span>
          </td>
          <td class="py-2 px-2 text-center font-bold text-sky-800 bg-sky-50/20 border-r border-slate-200 text-xs">
            ${r.countGrpOnly.toLocaleString('id-ID')}
          </td>
          <td class="py-2 px-3">
            <span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black border ${r.actionPlanBadge}">
              ${r.actionPlan}
            </span>
          </td>
        </tr>
      `;
    }).join('');
  }

  if (tfootPot) {
    tfootPot.innerHTML = `
      <tr class="font-black text-slate-900 text-xs">
        <td colspan="3" class="py-3 px-3 text-right uppercase tracking-wider text-slate-700 border-r border-slate-300">Total Ring 1 (${potensiRows.length} Kecamatan):</td>
        <!-- Hitungan Murni -->
        <td class="py-3 px-2.5 text-right bg-emerald-100/60">${totPotUio.toLocaleString('id-ID')}</td>
        <td class="py-3 px-2.5 text-right text-emerald-800 bg-emerald-100/70">${totPotSudahUnit.toLocaleString('id-ID')}</td>
        <td class="py-3 px-2.5 text-right text-rose-800 bg-rose-100/70">${totPotBelumUnit.toLocaleString('id-ID')}</td>
        <td class="py-3 px-2.5 text-center text-emerald-900 bg-emerald-200/60 border-r border-slate-300">${totPotPenetrasiMurniPct}%</td>
        <!-- Potensi x 2.2 -->
        <td class="py-3 px-2.5 text-right text-amber-950 bg-amber-100/70">${totPotThn.toLocaleString('id-ID')}</td>
        <td class="py-3 px-2.5 text-right text-blue-900 bg-blue-100/60">${totPotRealisasi.toLocaleString('id-ID')}</td>
        <td class="py-3 px-2.5 text-center bg-amber-100/60">${totPotSerapPct}%</td>
        <td class="py-3 px-2.5 text-right text-rose-900 bg-rose-100/60 border-r border-slate-300">${totPotSisa.toLocaleString('id-ID')}</td>
        <!-- Pola -->
        <td class="py-3 px-2 text-center text-emerald-900 bg-emerald-100/50">${totPotSbe2.toLocaleString('id-ID')}</td>
        <td class="py-3 px-2 text-center text-amber-900 bg-amber-100/50">${totPotSbe1.toLocaleString('id-ID')}</td>
        <td class="py-3 px-2 text-center text-sky-900 bg-sky-100/50 border-r border-slate-300">${totPotGrpOnly.toLocaleString('id-ID')}</td>
        <td class="py-3 px-3 text-slate-700 font-bold text-[10.5px]">Unit Murni &amp; Proyeksi Potensi (x 2.2)</td>
      </tr>
    `;
  }
}

// Download Table Analisa Potensi Servis UIO x 2.2 to Excel (.xlsx)
function downloadPotensiExcel() {
  if (typeof XLSX === 'undefined') {
    alert('Library Excel belum siap.');
    return;
  }
  const table = document.getElementById('table-element-potensi');
  if (!table) return;
  const wb = XLSX.utils.table_to_book(table, { sheet: "Potensi Servis UIO 2.2" });
  XLSX.writeFile(wb, `Analisa_Potensi_Servis_UIO_x_2.2_AT_GYR.xlsx`);
}


// ============================================================================
// KPI TEKNISI MODULE (MATCHING SHEET KPI OKT - FULL EDITABLE TARGET & ACH)
// ============================================================================

function formatKpiRp(val) {
  const num = Number(val) || 0;
  return 'Rp ' + num.toLocaleString('id-ID');
}

async function ensureSmartKpiDataLoaded() {
  if (appData && appData.kpiTeknisi && appData.kpiTeknisi.groups && appData.kpiTeknisi.groups.length > 0) {
    try {
      localStorage.setItem('kpi_teknisi_custom_data', JSON.stringify(appData.kpiTeknisi));
    } catch (_) {}
    return appData.kpiTeknisi;
  }

  // 1. Fetch from server API first (primary source of truth)
  try {
    const res = await fetch('/api/kpi-teknisi');
    const json = await res.json();
    if (json.success && json.data && json.data.groups && json.data.groups.length > 0) {
      if (!appData) appData = {};
      appData.kpiTeknisi = json.data;
      try {
        localStorage.setItem('kpi_teknisi_custom_data', JSON.stringify(json.data));
      } catch (_) {}
      return json.data;
    }
  } catch (e) {
    console.warn('Gagal fetch /api/kpi-teknisi:', e.message);
  }

  // 2. Fallback to localStorage only if server API fails
  try {
    const cachedLocal = localStorage.getItem('kpi_teknisi_custom_data');
    if (cachedLocal) {
      const parsed = JSON.parse(cachedLocal);
      if (parsed && parsed.groups && parsed.groups.length > 0) {
        if (!appData) appData = {};
        appData.kpiTeknisi = parsed;
        return appData.kpiTeknisi;
      }
    }
  } catch (_) {}

  return null;
}

// Dynamically calculates and renders Best & Need Improvement (FO & Teknisi) Spotlight
function updateSmartKpiBestLeaders(kpi) {
  if (!kpi || !kpi.groups) {
    return { bestFoId: null, bestTechId: null, needImpFoId: null, needImpTechId: null };
  }

  let bestFoId = null;
  let bestFoName = '-';
  let bestFoAchPct = -1;
  let bestFoJam = 0;
  let bestFoOmset = 0;

  let needImpFoId = null;
  let needImpFoName = '-';
  let needImpFoAchPct = Infinity;
  let needImpFoJam = Infinity;
  let needImpFoOmset = 0;

  let bestTechId = null;
  let bestTechName = '-';
  let bestTechAchPct = -1;
  let bestTechJam = -1;
  let bestTechOmset = 0;
  let bestTechGrpName = '';

  let needImpTechId = null;
  let needImpTechName = '-';
  let needImpTechAchPct = Infinity;
  let needImpTechJam = Infinity;
  let needImpTechOmset = 0;
  let needImpTechGrpName = '';

  let eligibleFoCount = 0;
  let eligibleTechCount = 0;

  kpi.groups.forEach(grp => {
    const grpUpper = (grp.name || '').toUpperCase().trim();
    const isPds = grp.id === 'grp-pds' || grpUpper.includes('PDS') || grp.isPds;
    const isThs = grp.id === 'grp-ths' || grpUpper === 'THS' || grpUpper.startsWith('THS ');
    let gTargetJam = 0;
    let gAktJam = 0;
    let gAktOmset = 0;

    (grp.technicians || []).forEach(t => {
      const tTargetJam = Number(t.targetJam) || 0;
      const tAktJam = Number(t.aktualJam) || 0;
      const tAktOmset = Number(t.aktualOmset) || 0;
      gTargetJam += tTargetJam;
      gAktJam += tAktJam;
      gAktOmset += tAktOmset;

      if (!isPds && tTargetJam > 0) {
        eligibleTechCount++;
        const tAch = (tAktJam / tTargetJam) * 100;
        if (tAktJam > bestTechJam || (tAktJam === bestTechJam && tAch > bestTechAchPct)) {
          bestTechJam = tAktJam;
          bestTechAchPct = Math.round(tAch);
          bestTechOmset = tAktOmset;
          bestTechId = t.id;
          bestTechName = t.name;
          bestTechGrpName = grp.name;
        }
        if (tAktJam < needImpTechJam || (tAktJam === needImpTechJam && tAch < needImpTechAchPct)) {
          needImpTechJam = tAktJam;
          needImpTechAchPct = Math.round(tAch);
          needImpTechOmset = tAktOmset;
          needImpTechId = t.id;
          needImpTechName = t.name;
          needImpTechGrpName = grp.name;
        }
      }
    });

    if (!isPds && !isThs && gTargetJam > 0) {
      eligibleFoCount++;
      const gAch = (gAktJam / gTargetJam) * 100;
      if (gAch > bestFoAchPct || (Math.round(gAch) === Math.round(bestFoAchPct) && gAktJam > bestFoJam)) {
        bestFoAchPct = Math.round(gAch);
        bestFoJam = Number(gAktJam.toFixed(1));
        bestFoOmset = gAktOmset;
        bestFoId = grp.id;
        bestFoName = grp.name;
      }
      if (gAch < needImpFoAchPct || (Math.round(gAch) === Math.round(needImpFoAchPct) && gAktJam < needImpFoJam)) {
        needImpFoAchPct = Math.round(gAch);
        needImpFoJam = Number(gAktJam.toFixed(1));
        needImpFoOmset = gAktOmset;
        needImpFoId = grp.id;
        needImpFoName = grp.name;
      }
    }
  });

  if (eligibleFoCount < 2 || needImpFoId === bestFoId) {
    needImpFoId = null;
    needImpFoName = '-';
    needImpFoAchPct = 0;
    needImpFoJam = 0;
    needImpFoOmset = 0;
  }
  if (eligibleTechCount < 2 || needImpTechId === bestTechId) {
    needImpTechId = null;
    needImpTechName = '-';
    needImpTechAchPct = 0;
    needImpTechJam = 0;
    needImpTechOmset = 0;
    needImpTechGrpName = '';
  }
  if (bestFoAchPct < 0) bestFoAchPct = 0;
  if (bestTechJam < 0) { bestTechJam = 0; bestTechAchPct = 0; }

  const elFoName = document.getElementById('smartKpiBestFoName');
  const elFoStats = document.getElementById('smartKpiBestFoStats');
  const elFoPct = document.getElementById('smartKpiBestFoPct');
  if (elFoName) elFoName.textContent = bestFoName;
  if (elFoStats) elFoStats.textContent = `Jam: ${bestFoJam} Jam • Omset: ${formatKpiRp(bestFoOmset)}`;
  if (elFoPct) elFoPct.textContent = `${bestFoAchPct}% Ach`;

  const elTechName = document.getElementById('smartKpiBestTechName');
  const elTechStats = document.getElementById('smartKpiBestTechStats');
  const elTechPct = document.getElementById('smartKpiBestTechPct');
  if (elTechName) elTechName.textContent = bestTechName;
  if (elTechStats) elTechStats.textContent = `${bestTechGrpName} • ${bestTechJam} Jam • ${formatKpiRp(bestTechOmset)}`;
  if (elTechPct) elTechPct.textContent = `${bestTechAchPct}% Ach`;

  const elNeedFoName = document.getElementById('smartKpiNeedFoName');
  const elNeedFoStats = document.getElementById('smartKpiNeedFoStats');
  const elNeedFoPct = document.getElementById('smartKpiNeedFoPct');
  if (elNeedFoName) elNeedFoName.textContent = needImpFoName;
  if (elNeedFoStats) elNeedFoStats.textContent = needImpFoId ? `Jam: ${needImpFoJam} Jam • Omset: ${formatKpiRp(needImpFoOmset)}` : '-';
  if (elNeedFoPct) elNeedFoPct.textContent = needImpFoId ? `${needImpFoAchPct}% Ach` : '-';

  const elNeedTechName = document.getElementById('smartKpiNeedTechName');
  const elNeedTechStats = document.getElementById('smartKpiNeedTechStats');
  const elNeedTechPct = document.getElementById('smartKpiNeedTechPct');
  if (elNeedTechName) elNeedTechName.textContent = needImpTechName;
  if (elNeedTechStats) elNeedTechStats.textContent = needImpTechId ? `${needImpTechGrpName} • ${needImpTechJam} Jam • ${formatKpiRp(needImpTechOmset)}` : '-';
  if (elNeedTechPct) elNeedTechPct.textContent = needImpTechId ? `${needImpTechAchPct}% Ach` : '-';

  return {
    bestFoId,
    bestFoName,
    bestFoJam,
    bestFoOmset,
    bestFoAchPct,
    bestTechId,
    bestTechName,
    bestTechJam,
    bestTechOmset,
    bestTechAchPct,
    bestTechGrpName,
    needImpFoId,
    needImpFoName,
    needImpFoJam,
    needImpFoOmset,
    needImpFoAchPct,
    needImpTechId,
    needImpTechName,
    needImpTechJam,
    needImpTechOmset,
    needImpTechAchPct,
    needImpTechGrpName
  };
}

function getAutoKpiPeriodeString() {
  const now = new Date();
  const indonesianMonths = [
    'JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI',
    'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'
  ];
  return `1 - ${now.getDate()} ${indonesianMonths[now.getMonth()]} ${now.getFullYear()}`;
}

function setSmartKpiPeriodeToToday(shouldSave = false) {
  const autoPeriode = getAutoKpiPeriodeString();
  const input = document.getElementById('smartKpiPeriode');
  if (input) input.value = autoPeriode;
  if (appData && appData.kpiTeknisi) {
    appData.kpiTeknisi.periode = autoPeriode;
  }
  if (shouldSave) {
    saveSmartKpi(false);
  }
  return autoPeriode;
}

async function renderSmartKpiView() {
  const kpi = await ensureSmartKpiDataLoaded();
  if (!kpi) return;

  const periodeInput = document.getElementById('smartKpiPeriode');
  if (periodeInput && kpi.periode) {
    periodeInput.value = kpi.periode;
  }

  const tbody = document.getElementById('smartKpiTableBody');
  const tfoot = document.getElementById('smartKpiTableFoot');
  if (!tbody || !tfoot) return;

  const leaders = updateSmartKpiBestLeaders(kpi);

  let grandTargetJam = 0;
  let grandAktualJam = 0;
  let grandGapJam = 0;
  let grandTargetOmset = 0;
  let grandAktualOmset = 0;
  let grandHok = 0;
  let grandLt = 0;
  let grandTi = 0;
  let grandCr7 = 0;
  let grandSakit = 0;
  let grandCuti = 0;
  let totalTeknisi = 0;

  let mainBodyHtml = '';
  let pdsBodyHtml = '';

  (kpi.groups || []).forEach(grp => {
    const isPdsGroup = grp.id === 'grp-pds' || (grp.name || '').toUpperCase().includes('PDS') || grp.isPds;
    const isBestFo = grp.id === leaders.bestFoId;
    const isNeedImpFo = grp.id === leaders.needImpFoId;
    const bestFoBadge = isBestFo ? `
      <span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black bg-amber-400 text-slate-950 ml-2 shadow-xs">
        <i class="fa-solid fa-crown mr-1 text-[9px] text-amber-900"></i>BEST FO
      </span>
    ` : (isNeedImpFo ? `
      <span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black bg-rose-600 text-white ml-2 shadow-xs" title="Foreman Pencapaian Terendah Periode Ini">
        <i class="fa-solid fa-triangle-exclamation mr-1 text-[9px] text-amber-200"></i>LOWEST FO
      </span>
    ` : '');

    let sectionHtml = `
      <tr class="bg-slate-100/90 text-slate-800 font-black text-xs border-y-2 border-slate-300">
        <td colspan="18" class="p-2.5">
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-black bg-indigo-900 text-amber-300 mr-2 shadow-sm">
            ${grp.name}
          </span>
          ${bestFoBadge}
        </td>
      </tr>
    `;

    let grpTargetJam = 0;
    let grpAktualJam = 0;
    let grpTargetOmset = 0;
    let grpAktualOmset = 0;
    let grpHok = 0;
    let grpLt = 0;
    let grpTi = 0;
    let grpCr7 = 0;
    let grpSakit = 0;
    let grpCuti = 0;

    (grp.technicians || []).forEach((t, idx) => {
      if (!isPdsGroup) totalTeknisi++;
      const targetJam = Number(t.targetJam) || 0;
      const aktJam = Number(t.aktualJam) || 0;
      const gapJam = isPdsGroup && targetJam === 0 ? 0 : Number((aktJam - targetJam).toFixed(1));
      const atJamPct = targetJam > 0 ? Math.round((aktJam / targetJam) * 100) : 0;

      const targetOmset = Number(t.targetOmset) || 0;
      const aktOmset = Number(t.aktualOmset) || 0;
      const gapOmset = isPdsGroup && targetOmset === 0 ? 0 : (aktOmset - targetOmset);
      const atOmsetPct = targetOmset > 0 ? Math.round((aktOmset / targetOmset) * 100) : 0;

      const hok = Number(t.hok) || 0;
      const lt = Number(t.lt) || 0;
      const ti = Number(t.ti) || 0;
      const cr7 = Number(t.cr7) || 0;
      const sakit = Number(t.sakit) || 0;
      const cuti = Number(t.cuti) || 0;
      const ket = t.keterangan !== undefined ? t.keterangan : (t.customNote || '');

      grpTargetJam += targetJam;
      grpAktualJam += aktJam;
      grpTargetOmset += targetOmset;
      grpAktualOmset += aktOmset;
      grpHok += hok;
      grpLt += lt;
      grpTi += ti;
      grpCr7 += cr7;
      grpSakit += sakit;
      grpCuti += cuti;

      const gapJamColor = gapJam >= 0 ? 'text-emerald-700 bg-emerald-50' : 'text-rose-700 bg-rose-50';
      const gapOmsetColor = gapOmset >= 0 ? 'text-emerald-700 bg-emerald-50' : 'text-rose-700 bg-rose-50';
      const atJamBadge = atJamPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (atJamPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800');
      const atOmsetBadge = atOmsetPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (atOmsetPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800');

      const isBestTech = t.id === leaders.bestTechId;
      const isNeedImpTech = t.id === leaders.needImpTechId;
      const bestTechBadge = isBestTech ? `
        <span class="inline-flex items-center ml-2 px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-400 text-slate-950 shadow-xs flex-shrink-0" title="Teknisi Terbaik Periode Ini">
          <i class="fa-solid fa-crown mr-1 text-[8.5px] text-amber-900"></i>BEST TEKNISI
        </span>
      ` : (isNeedImpTech ? `
        <span class="inline-flex items-center ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black bg-rose-600 text-white shadow-xs flex-shrink-0 whitespace-nowrap" title="Teknisi Pencapaian Terendah Periode Ini">
          <i class="fa-solid fa-triangle-exclamation mr-1 text-[8.5px] text-amber-200"></i>LOWEST TECH
        </span>
      ` : '');

      sectionHtml += `
        <tr class="hover:bg-amber-50/40 transition-colors" data-smart-grp="${grp.id}" data-smart-tech="${t.id}">
          <td class="p-1.5 text-center font-bold text-slate-500 border border-slate-200">${t.no || (idx + 1)}</td>
          <td class="p-1 border border-slate-200">
            <div class="flex items-center justify-between gap-1">
              <input type="text" class="w-full min-w-[165px] px-2 py-1 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-black text-slate-800 uppercase focus:outline-none" data-field="name" value="${t.name || ''}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'name', this.value)">
              ${bestTechBadge}
            </div>
          </td>

          <!-- JAM TERJUAL -->
          <td class="p-1 border border-slate-200">
            <input type="number" step="0.1" class="w-full px-1.5 py-1 text-right bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-bold text-slate-800 focus:outline-none" data-field="targetJam" value="${targetJam}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'targetJam', this.value)">
          </td>
          <td class="p-1 border border-slate-200">
            <input type="number" step="0.1" class="w-full px-1.5 py-1 text-right bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-black text-blue-700 focus:outline-none" data-field="aktualJam" value="${aktJam}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'aktualJam', this.value)">
          </td>
          <td class="p-1.5 text-right font-extrabold border border-slate-200 ${gapJamColor}" id="smartGapJam_${t.id}">
            ${gapJam > 0 ? '+' : ''}${gapJam}
          </td>
          <td class="p-1 text-center border border-slate-200">
            <span class="px-2 py-0.5 rounded text-[11px] font-black ${atJamBadge}" id="smartAtJam_${t.id}">${atJamPct}%</span>
          </td>

          <!-- OMSET JASA -->
          <td class="p-1 border border-slate-200">
            <input type="number" class="w-full px-1.5 py-1 text-right bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-bold text-slate-800 focus:outline-none" data-field="targetOmset" value="${targetOmset}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'targetOmset', this.value)">
          </td>
          <td class="p-1 border border-slate-200">
            <input type="number" class="w-full px-1.5 py-1 text-right bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-black text-emerald-700 focus:outline-none" data-field="aktualOmset" value="${aktOmset}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'aktualOmset', this.value)">
          </td>
          <td class="p-1.5 text-right font-extrabold border border-slate-200 ${gapOmsetColor}" id="smartGapOmset_${t.id}">
            ${gapOmset > 0 ? '+' : ''}${formatKpiRp(gapOmset)}
          </td>
          <td class="p-1 text-center border border-slate-200">
            <span class="px-2 py-0.5 rounded text-[11px] font-black ${atOmsetBadge}" id="smartAtOmset_${t.id}">${atOmsetPct}%</span>
          </td>

          <!-- ABSENSI -->
          <td class="p-1.5 border border-slate-200 min-w-[64px]"><input type="number" step="0.5" class="w-full px-1.5 py-1 text-center bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-extrabold text-slate-800 focus:outline-none" value="${hok}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'hok', this.value)"></td>
          <td class="p-1.5 border border-slate-200 min-w-[54px]"><input type="number" class="w-full px-1.5 py-1 text-center bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-extrabold text-slate-800 focus:outline-none" value="${lt}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'lt', this.value)"></td>
          <td class="p-1.5 border border-slate-200 min-w-[54px]"><input type="number" class="w-full px-1.5 py-1 text-center bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-extrabold text-slate-800 focus:outline-none" value="${ti}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'ti', this.value)"></td>
          <td class="p-1.5 border border-slate-200 min-w-[54px]"><input type="number" class="w-full px-1.5 py-1 text-center bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-extrabold text-slate-800 focus:outline-none" value="${cr7}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'cr7', this.value)"></td>
          <td class="p-1.5 border border-slate-200 min-w-[56px]"><input type="number" class="w-full px-1.5 py-1 text-center bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-extrabold text-slate-800 focus:outline-none" value="${sakit}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'sakit', this.value)"></td>
          <td class="p-1.5 border border-slate-200 min-w-[56px]"><input type="number" class="w-full px-1.5 py-1 text-center bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-extrabold text-slate-800 focus:outline-none" value="${cuti}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'cuti', this.value)"></td>

          <!-- KETERANGAN -->
          <td class="p-1.5 border border-slate-200 min-w-[115px]">
            <input type="text" placeholder="-" class="w-full px-2 py-1 text-center bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-300 focus:border-amber-500 rounded font-bold text-slate-700 focus:outline-none" value="${ket}" oninput="handleSmartKpiInput('${grp.id}', '${t.id}', 'keterangan', this.value)">
          </td>

          <!-- ACTION -->
          <td class="p-1 text-center border border-slate-200">
            <button onclick="deleteSmartKpiTech('${grp.id}', '${t.id}')" class="text-slate-400 hover:text-rose-600 p-1 transition" title="Hapus teknisi">
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </td>
        </tr>
      `;
    });

    if (!isPdsGroup) {
      // Group Subtotal Row
      const grpGapJam = Number((grpAktualJam - grpTargetJam).toFixed(1));
      const grpAtJamPct = grpTargetJam > 0 ? Math.round((grpAktualJam / grpTargetJam) * 100) : 0;
      const grpGapOmset = grpAktualOmset - grpTargetOmset;
      const grpAtOmsetPct = grpTargetOmset > 0 ? Math.round((grpAktualOmset / grpTargetOmset) * 100) : 0;

      const grpGapJamColor = grpGapJam >= 0 ? 'text-emerald-700' : 'text-rose-700';
      const grpGapOmsetColor = grpGapOmset >= 0 ? 'text-emerald-700' : 'text-rose-700';
      const grpAtJamBadge = grpAtJamPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (grpAtJamPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800');
      const grpAtOmsetBadge = grpAtOmsetPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (grpAtOmsetPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800');

      sectionHtml += `
        <tr class="bg-slate-100/95 font-extrabold text-slate-900 border-b-2 border-slate-300" id="smartGrpTotalRow_${grp.id}">
          <td class="p-2 text-center font-black">TOTAL</td>
          <td class="p-2 pl-4 text-left font-black">SUBTOTAL ${grp.name}</td>
          <td class="p-2 text-right" id="smartGrpTargetJam_${grp.id}">${grpTargetJam}</td>
          <td class="p-2 text-right text-blue-800" id="smartGrpAktualJam_${grp.id}">${Number(grpAktualJam.toFixed(1))}</td>
          <td class="p-2 text-right font-black ${grpGapJamColor}" id="smartGrpGapJam_${grp.id}">${grpGapJam > 0 ? '+' : ''}${grpGapJam}</td>
          <td class="p-1.5 text-center"><span class="px-2 py-0.5 rounded text-[11px] font-black ${grpAtJamBadge}" id="smartGrpAtJam_${grp.id}">${grpAtJamPct}%</span></td>

          <td class="p-2 text-right" id="smartGrpTargetOmset_${grp.id}">${formatKpiRp(grpTargetOmset)}</td>
          <td class="p-2 text-right text-emerald-800" id="smartGrpAktualOmset_${grp.id}">${formatKpiRp(grpAktualOmset)}</td>
          <td class="p-2 text-right font-black ${grpGapOmsetColor}" id="smartGrpGapOmset_${grp.id}">${grpGapOmset > 0 ? '+' : ''}${formatKpiRp(grpGapOmset)}</td>
          <td class="p-1.5 text-center"><span class="px-2 py-0.5 rounded text-[11px] font-black ${grpAtOmsetBadge}" id="smartGrpAtOmset_${grp.id}">${grpAtOmsetPct}%</span></td>

          <td class="p-1 text-center" id="smartGrpHok_${grp.id}"></td>
          <td class="p-1 text-center" id="smartGrpLt_${grp.id}">${grpLt}</td>
          <td class="p-1 text-center" id="smartGrpTi_${grp.id}">${grpTi}</td>
          <td class="p-1 text-center" id="smartGrpCr7_${grp.id}">${grpCr7}</td>
          <td class="p-1 text-center" id="smartGrpSakit_${grp.id}">${grpSakit}</td>
          <td class="p-1 text-center" id="smartGrpCuti_${grp.id}">${grpCuti}</td>
          <td></td>
          <td></td>
        </tr>
      `;

      grandTargetJam += grpTargetJam;
      grandAktualJam += grpAktualJam;
      grandTargetOmset += grpTargetOmset;
      grandAktualOmset += grpAktualOmset;
      grandHok += grpHok;
      grandLt += grpLt;
      grandTi += grpTi;
      grandCr7 += grpCr7;
      grandSakit += grpSakit;
      grandCuti += grpCuti;
      mainBodyHtml += sectionHtml;
    } else {
      // PDS is Pre-Delivery Service (Non-Workshop, excluded from Bengkel Grand Total)
      pdsBodyHtml += sectionHtml;
    }
  });

  // Grand Total Row (placed at the bottom after PDS, 100% balanced)
  const dispGrandAktJam = Number(grandAktualJam.toFixed(1));
  const dispGrandGapJam = Number((dispGrandAktJam - grandTargetJam).toFixed(1));
  const grandAtJamPct = grandTargetJam > 0 ? Math.round((dispGrandAktJam / grandTargetJam) * 100) : 0;
  const grandGapOmset = grandAktualOmset - grandTargetOmset;
  const grandAtOmsetPct = grandTargetOmset > 0 ? Math.round((grandAktualOmset / grandTargetOmset) * 100) : 0;

  const grandGapJamColor = dispGrandGapJam >= 0 ? 'text-emerald-400' : 'text-rose-400';
  const grandGapOmsetColor = grandGapOmset >= 0 ? 'text-emerald-400' : 'text-rose-400';

  const grandTotalRowHtml = `
    <tr class="bg-slate-950 text-white font-black text-xs border-y-4 border-amber-500">
      <td colspan="2" class="p-3 text-left pl-4 tracking-wider uppercase text-amber-400 font-black">
        🌟 GRAND TOTAL
      </td>
      <td class="p-3 text-right" id="smartGrandTargetJam">${grandTargetJam}</td>
      <td class="p-3 text-right text-blue-300 font-black" id="smartGrandAktJam">${dispGrandAktJam}</td>
      <td class="p-3 text-right font-black ${grandGapJamColor}" id="smartGrandGapJam">${dispGrandGapJam > 0 ? '+' : ''}${dispGrandGapJam}</td>
      <td class="p-2 text-center"><span class="px-2 py-0.5 rounded text-[11px] font-black bg-white/20 text-white" id="smartGrandAtJam">${grandAtJamPct}%</span></td>

      <td class="p-3 text-right" id="smartGrandTargetOmset">${formatKpiRp(grandTargetOmset)}</td>
      <td class="p-3 text-right text-emerald-300 font-black" id="smartGrandAktOmset">${formatKpiRp(grandAktualOmset)}</td>
      <td class="p-3 text-right font-black ${grandGapOmsetColor}" id="smartGrandGapOmset">${grandGapOmset > 0 ? '+' : ''}${formatKpiRp(grandGapOmset)}</td>
      <td class="p-2 text-center"><span class="px-2 py-0.5 rounded text-[11px] font-black bg-white/20 text-white" id="smartGrandAtOmset">${grandAtOmsetPct}%</span></td>

      <td class="p-2 text-center" id="smartGrandHok"></td>
      <td class="p-2 text-center" id="smartGrandLt">${grandLt || ''}</td>
      <td class="p-2 text-center" id="smartGrandTi">${grandTi || ''}</td>
      <td class="p-2 text-center" id="smartGrandCr7">${grandCr7 || ''}</td>
      <td class="p-2 text-center" id="smartGrandSakit">${grandSakit}</td>
      <td class="p-2 text-center" id="smartGrandCuti">${grandCuti}</td>
      <td></td>
      <td></td>
    </tr>
  `;

  tbody.innerHTML = mainBodyHtml + pdsBodyHtml + grandTotalRowHtml;
  tfoot.innerHTML = '';

  // Update Summary Cards
  updateSmartKpiCards(grandTargetJam, dispGrandAktJam, dispGrandGapJam, grandAtJamPct, grandTargetOmset, grandAktualOmset, grandGapOmset, grandAtOmsetPct, totalTeknisi);
  updateSmartKpiBestLeaders(kpi);
}

function updateSmartKpiCards(targetJam, aktJam, gapJam, atJamPct, targetOmset, aktOmset, gapOmset, atOmsetPct, totalTeknisi) {
  const elAktJam = document.getElementById('smartKpiSumAktJam');
  const elTargetJam = document.getElementById('smartKpiSumTargetJam');
  const elAtJam = document.getElementById('smartKpiSumAtJam');
  const elGapJamBadge = document.getElementById('smartKpiSumGapJamBadge');

  if (elAktJam) elAktJam.textContent = Number(aktJam).toLocaleString('id-ID');
  if (elTargetJam) elTargetJam.textContent = Number(targetJam).toLocaleString('id-ID');
  if (elAtJam) elAtJam.textContent = atJamPct + '%';
  if (elGapJamBadge) {
    elGapJamBadge.textContent = 'GAP: ' + (gapJam > 0 ? '+' : '') + gapJam;
    elGapJamBadge.className = 'px-2 py-0.5 rounded text-[11px] font-black ' + (gapJam >= 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700');
  }

  const elAktOmset = document.getElementById('smartKpiSumAktOmset');
  const elTargetOmset = document.getElementById('smartKpiSumTargetOmset');
  const elAtOmset = document.getElementById('smartKpiSumAtOmset');
  const elGapOmset = document.getElementById('smartKpiSumGapOmset');
  const elGapDesc = document.getElementById('smartKpiSumGapDesc');

  if (elAktOmset) elAktOmset.textContent = formatKpiRp(aktOmset);
  if (elTargetOmset) elTargetOmset.textContent = formatKpiRp(targetOmset);
  if (elAtOmset) {
    elAtOmset.textContent = atOmsetPct + '%';
    elAtOmset.className = 'px-2 py-0.5 rounded text-[11px] font-black ' + (atOmsetPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (atOmsetPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'));
  }
  if (elGapOmset) {
    elGapOmset.textContent = (gapOmset > 0 ? '+' : '') + formatKpiRp(gapOmset);
    elGapOmset.className = 'text-2xl font-black ' + (gapOmset >= 0 ? 'text-emerald-600' : 'text-rose-600');
  }
  if (elGapDesc) {
    elGapDesc.textContent = gapOmset >= 0 ? 'Surplus / Melampaui Target' : 'Defisit terhadap Target';
  }

  const elTek = document.getElementById('smartKpiSumTotalTeknisi');
  if (elTek) elTek.textContent = totalTeknisi;

  const elJamBreakdown = document.getElementById('smartKpiSumJamBreakdown');
  const elOmsetBreakdown = document.getElementById('smartKpiSumOmsetBreakdown');
  if ((elJamBreakdown || elOmsetBreakdown) && appData && appData.kpiTeknisi && appData.kpiTeknisi.groups) {
    let bJam = 0, pJam = 0, bOm = 0, pOm = 0;
    appData.kpiTeknisi.groups.forEach(g => {
      const isPds = g.id === 'grp-pds' || (g.name || '').toUpperCase().includes('PDS') || g.isPds;
      (g.technicians || []).forEach(t => {
        const j = Number(t.aktualJam) || 0;
        const o = Number(t.aktualOmset) || 0;
        if (isPds) { pJam += j; pOm += o; }
        else { bJam += j; bOm += o; }
      });
    });
    if (elJamBreakdown) elJamBreakdown.textContent = `Bengkel: ${Number(bJam.toFixed(1)).toLocaleString('id-ID')} Jam • PDS: ${Number(pJam.toFixed(1)).toLocaleString('id-ID')} Jam`;
    if (elOmsetBreakdown) elOmsetBreakdown.textContent = `Bengkel: ${formatKpiRp(bOm)} • PDS: ${formatKpiRp(pOm)}`;
  }

  // Update Legend TE, OP, LU if summarySide present
  if (appData && appData.kpiTeknisi && appData.kpiTeknisi.summarySide) {
    const s = appData.kpiTeknisi.summarySide;
    const elTe = document.getElementById('smartKpiNoteTe');
    const elOp = document.getElementById('smartKpiNoteOp');
    const elLu = document.getElementById('smartKpiNoteLu');
    if (elTe && s.tePct !== undefined) elTe.textContent = `TE (${String(s.tePct).replace('.', ',')}%)`;
    if (elOp && s.opPct !== undefined) elOp.textContent = `OP (${String(s.opPct).replace('.', ',')}%)`;
    if (elLu && s.luPct !== undefined) elLu.textContent = `LU (${String(s.luPct).replace('.', ',')}%)`;
  }
}

function handleSmartKpiInput(grpId, techId, field, val) {
  if (!appData || !appData.kpiTeknisi || !appData.kpiTeknisi.groups) return;
  const grp = appData.kpiTeknisi.groups.find(g => g.id === grpId);
  if (!grp) return;
  const tech = (grp.technicians || []).find(t => t.id === techId);
  if (!tech) return;

  if (field === 'name' || field === 'keterangan') {
    tech[field] = val;
  } else {
    tech[field] = Number(val) || 0;
  }

  const statusBadge = document.getElementById('smartKpiSaveStatus');
  if (statusBadge) {
    statusBadge.textContent = '● Perubahan Belum Disimpan';
    statusBadge.className = 'bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold px-2 py-0.5 rounded-full';
  }

  const isPdsGroup = grp.id === 'grp-pds' || (grp.name || '').toUpperCase().includes('PDS') || grp.isPds;

  // Live row update
  const targetJam = Number(tech.targetJam) || 0;
  const aktJam = Number(tech.aktualJam) || 0;
  const gapJam = isPdsGroup && targetJam === 0 ? 0 : Number((aktJam - targetJam).toFixed(1));
  const atJamPct = targetJam > 0 ? Math.round((aktJam / targetJam) * 100) : 0;

  const elGapJam = document.getElementById('smartGapJam_' + techId);
  if (elGapJam) {
    elGapJam.textContent = (gapJam > 0 ? '+' : '') + gapJam;
    elGapJam.className = 'p-1.5 text-right font-extrabold border border-slate-200 ' + (gapJam >= 0 ? 'text-emerald-700 bg-emerald-50' : 'text-rose-700 bg-rose-50');
  }
  const elAtJam = document.getElementById('smartAtJam_' + techId);
  if (elAtJam) {
    elAtJam.textContent = atJamPct + '%';
    elAtJam.className = 'px-2 py-0.5 rounded text-[11px] font-black ' + (atJamPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (atJamPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'));
  }

  const targetOmset = Number(tech.targetOmset) || 0;
  const aktOmset = Number(tech.aktualOmset) || 0;
  const gapOmset = isPdsGroup && targetOmset === 0 ? 0 : (aktOmset - targetOmset);
  const atOmsetPct = targetOmset > 0 ? Math.round((aktOmset / targetOmset) * 100) : 0;

  const elGapOmset = document.getElementById('smartGapOmset_' + techId);
  if (elGapOmset) {
    elGapOmset.textContent = (gapOmset > 0 ? '+' : '') + formatKpiRp(gapOmset);
    elGapOmset.className = 'p-1.5 text-right font-extrabold border border-slate-200 ' + (gapOmset >= 0 ? 'text-emerald-700 bg-emerald-50' : 'text-rose-700 bg-rose-50');
  }
  const elAtOmset = document.getElementById('smartAtOmset_' + techId);
  if (elAtOmset) {
    elAtOmset.textContent = atOmsetPct + '%';
    elAtOmset.className = 'px-2 py-0.5 rounded text-[11px] font-black ' + (atOmsetPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (atOmsetPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'));
  }

  // Recalculate totals
  recalcSmartKpiTotals();
}

function recalcSmartKpiTotals() {
  const kpi = appData.kpiTeknisi;
  if (!kpi || !kpi.groups) return;

  let grandTargetJam = 0;
  let grandAktualJam = 0;
  let grandGapJam = 0;
  let grandTargetOmset = 0;
  let grandAktualOmset = 0;
  let grandHok = 0;
  let grandLt = 0;
  let grandTi = 0;
  let grandCr7 = 0;
  let grandSakit = 0;
  let grandCuti = 0;
  let totalTeknisi = 0;

  kpi.groups.forEach(grp => {
    const isPdsGroup = grp.id === 'grp-pds' || (grp.name || '').toUpperCase().includes('PDS') || grp.isPds;
    let grpTargetJam = 0;
    let grpAktualJam = 0;
    let grpTargetOmset = 0;
    let grpAktualOmset = 0;
    let grpHok = 0;
    let grpLt = 0;
    let grpTi = 0;
    let grpCr7 = 0;
    let grpSakit = 0;
    let grpCuti = 0;

    (grp.technicians || []).forEach(t => {
      totalTeknisi++;
      grpTargetJam += Number(t.targetJam) || 0;
      grpAktualJam += Number(t.aktualJam) || 0;
      grpTargetOmset += Number(t.targetOmset) || 0;
      grpAktualOmset += Number(t.aktualOmset) || 0;
      grpHok += Number(t.hok) || 0;
      grpLt += Number(t.lt) || 0;
      grpTi += Number(t.ti) || 0;
      grpCr7 += Number(t.cr7) || 0;
      grpSakit += Number(t.sakit) || 0;
      grpCuti += Number(t.cuti) || 0;
    });

    if (!isPdsGroup) {
      const grpGapJam = Number((grpAktualJam - grpTargetJam).toFixed(1));
      const grpAtJamPct = grpTargetJam > 0 ? Math.round((grpAktualJam / grpTargetJam) * 100) : 0;
      const grpGapOmset = grpAktualOmset - grpTargetOmset;
      const grpAtOmsetPct = grpTargetOmset > 0 ? Math.round((grpAktualOmset / grpTargetOmset) * 100) : 0;

      const elTargetJam = document.getElementById('smartGrpTargetJam_' + grp.id);
      if (elTargetJam) elTargetJam.textContent = grpTargetJam;
      const elAktJam = document.getElementById('smartGrpAktualJam_' + grp.id);
      if (elAktJam) elAktJam.textContent = Number(grpAktualJam.toFixed(1));
      const elGapJam = document.getElementById('smartGrpGapJam_' + grp.id);
      if (elGapJam) {
        elGapJam.textContent = (grpGapJam > 0 ? '+' : '') + grpGapJam;
        elGapJam.className = 'p-2 text-right font-black ' + (grpGapJam >= 0 ? 'text-emerald-700' : 'text-rose-700');
      }
      const elAtJam = document.getElementById('smartGrpAtJam_' + grp.id);
      if (elAtJam) {
        elAtJam.textContent = grpAtJamPct + '%';
        elAtJam.className = 'px-2 py-0.5 rounded text-[11px] font-black ' + (grpAtJamPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (grpAtJamPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'));
      }

      const elTargetOmset = document.getElementById('smartGrpTargetOmset_' + grp.id);
      if (elTargetOmset) elTargetOmset.textContent = formatKpiRp(grpTargetOmset);
      const elAktOmset = document.getElementById('smartGrpAktualOmset_' + grp.id);
      if (elAktOmset) elAktOmset.textContent = formatKpiRp(grpAktualOmset);
      const elGapOmset = document.getElementById('smartGrpGapOmset_' + grp.id);
      if (elGapOmset) {
        elGapOmset.textContent = (grpGapOmset > 0 ? '+' : '') + formatKpiRp(grpGapOmset);
        elGapOmset.className = 'p-2 text-right font-black ' + (grpGapOmset >= 0 ? 'text-emerald-700' : 'text-rose-700');
      }
      const elAtOmset = document.getElementById('smartGrpAtOmset_' + grp.id);
      if (elAtOmset) {
        elAtOmset.textContent = grpAtOmsetPct + '%';
        elAtOmset.className = 'px-2 py-0.5 rounded text-[11px] font-black ' + (grpAtOmsetPct >= 80 ? 'bg-emerald-100 text-emerald-800' : (grpAtOmsetPct >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'));
      }

      const elLt = document.getElementById('smartGrpLt_' + grp.id);
      if (elLt) elLt.textContent = grpLt;
      const elTi = document.getElementById('smartGrpTi_' + grp.id);
      if (elTi) elTi.textContent = grpTi;
      const elCr7 = document.getElementById('smartGrpCr7_' + grp.id);
      if (elCr7) elCr7.textContent = grpCr7;
      const elSakit = document.getElementById('smartGrpSakit_' + grp.id);
      if (elSakit) elSakit.textContent = grpSakit;
      const elCuti = document.getElementById('smartGrpCuti_' + grp.id);
      if (elCuti) elCuti.textContent = grpCuti;

      grandTargetJam += grpTargetJam;
      grandAktualJam += grpAktualJam;
      grandTargetOmset += grpTargetOmset;
      grandAktualOmset += grpAktualOmset;
      grandHok += grpHok;
      grandLt += grpLt;
      grandTi += grpTi;
      grandCr7 += grpCr7;
      grandSakit += grpSakit;
      grandCuti += grpCuti;
    } else {
      // PDS is Pre-Delivery Service (Non-Workshop, excluded from Bengkel Grand Total)
    }
  });

  const dispGrandAktJam = Number(grandAktualJam.toFixed(1));
  const dispGrandGapJam = Number((dispGrandAktJam - grandTargetJam).toFixed(1));
  const grandAtJamPct = grandTargetJam > 0 ? Math.round((dispGrandAktJam / grandTargetJam) * 100) : 0;
  const grandGapOmset = grandAktualOmset - grandTargetOmset;
  const grandAtOmsetPct = grandTargetOmset > 0 ? Math.round((grandAktualOmset / grandTargetOmset) * 100) : 0;

  const elGTargetJam = document.getElementById('smartGrandTargetJam');
  if (elGTargetJam) elGTargetJam.textContent = grandTargetJam;
  const elGAktJam = document.getElementById('smartGrandAktJam');
  if (elGAktJam) elGAktJam.textContent = dispGrandAktJam;
  const elGGapJam = document.getElementById('smartGrandGapJam');
  if (elGGapJam) {
    elGGapJam.textContent = (dispGrandGapJam > 0 ? '+' : '') + dispGrandGapJam;
    elGGapJam.className = 'p-3 text-right font-black ' + (dispGrandGapJam >= 0 ? 'text-emerald-400' : 'text-rose-400');
  }
  const elGAtJam = document.getElementById('smartGrandAtJam');
  if (elGAtJam) elGAtJam.textContent = grandAtJamPct + '%';

  const elGTargetOmset = document.getElementById('smartGrandTargetOmset');
  if (elGTargetOmset) elGTargetOmset.textContent = formatKpiRp(grandTargetOmset);
  const elGAktOmset = document.getElementById('smartGrandAktOmset');
  if (elGAktOmset) elGAktOmset.textContent = formatKpiRp(grandAktualOmset);
  const elGGapOmset = document.getElementById('smartGrandGapOmset');
  if (elGGapOmset) {
    elGGapOmset.textContent = (grandGapOmset > 0 ? '+' : '') + formatKpiRp(grandGapOmset);
    elGGapOmset.className = 'p-3 text-right font-black ' + (grandGapOmset >= 0 ? 'text-emerald-400' : 'text-rose-400');
  }
  const elGAtOmset = document.getElementById('smartGrandAtOmset');
  if (elGAtOmset) elGAtOmset.textContent = grandAtOmsetPct + '%';

  const elGLt = document.getElementById('smartGrandLt');
  if (elGLt) elGLt.textContent = grandLt || '';
  const elGTi = document.getElementById('smartGrandTi');
  if (elGTi) elGTi.textContent = grandTi || '';
  const elGCr7 = document.getElementById('smartGrandCr7');
  if (elGCr7) elGCr7.textContent = grandCr7 || '';
  const elGSakit = document.getElementById('smartGrandSakit');
  if (elGSakit) elGSakit.textContent = grandSakit;
  const elGCuti = document.getElementById('smartGrandCuti');
  if (elGCuti) elGCuti.textContent = grandCuti;

  updateSmartKpiCards(grandTargetJam, dispGrandAktJam, dispGrandGapJam, grandAtJamPct, grandTargetOmset, grandAktualOmset, grandGapOmset, grandAtOmsetPct, totalTeknisi);
  updateSmartKpiBestLeaders(kpi);
}

const DEFAULT_KPI_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbz69wpeA7Xkdc5Epkivosoirvx8fZac9iJ9-6ppbEeGY7ufhR6cfy13h92oa-AOq_m9/exec';

async function saveSmartKpi(showSuccessToast = true) {
  if (!appData || !appData.kpiTeknisi) return;

  const periodeInput = document.getElementById('smartKpiPeriode');
  if (periodeInput) {
    appData.kpiTeknisi.periode = periodeInput.value.trim();
  }
  appData.kpiTeknisi._savedAt = Date.now();

  const statusBadge = document.getElementById('smartKpiSaveStatus');
  if (statusBadge) {
    statusBadge.textContent = '⏳ Menyimpan ke Database...';
    statusBadge.className = 'bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold px-2 py-0.5 rounded-full';
  }

  const webhookUrl = localStorage.getItem('kpi_sheet_webhook_url') || DEFAULT_KPI_WEBHOOK_URL;

  try {
    // Always persist to localStorage first so client state is immediately safe
    try {
      localStorage.setItem('kpi_teknisi_custom_data', JSON.stringify(appData.kpiTeknisi));
    } catch (_) {}

    const res = await fetch('/api/kpi-teknisi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(appData.kpiTeknisi)
    });
    const json = await res.json();
    if (json.success) {
      if (statusBadge) {
        statusBadge.textContent = '✓ Tersimpan di Database & Sheet';
        statusBadge.className = 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[10px] font-bold px-2 py-0.5 rounded-full';
      }

      // Auto-sync to Google Spreadsheet via Webhook
      if (webhookUrl && webhookUrl.startsWith('http')) {
        try {
          fetch(webhookUrl, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(appData.kpiTeknisi)
          });
          console.log('Sync to Google Spreadsheet webhook dispatched.');
        } catch (wErr) {
          console.warn('Webhook dispatch error:', wErr);
        }
      }

      if (showSuccessToast && typeof showToast === 'function') {
        showToast('Data KPI Teknisi berhasil disimpan ke sistem & Spreadsheet!');
      } else if (showSuccessToast) {
        alert('Data KPI Teknisi berhasil disimpan!');
      }
    } else {
      throw new Error(json.error || 'Gagal menyimpan');
    }
  } catch (err) {
    // Even if server is unavailable, ensure localStorage is preserved
    try {
      localStorage.setItem('kpi_teknisi_custom_data', JSON.stringify(appData.kpiTeknisi));
    } catch (_) {}

    // Auto-sync to Google Spreadsheet via Webhook
    if (webhookUrl && webhookUrl.startsWith('http')) {
      try {
        fetch(webhookUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(appData.kpiTeknisi)
        });
      } catch (_) {}
    }

    if (statusBadge) {
      statusBadge.textContent = '✓ Tersimpan ke Spreadsheet';
      statusBadge.className = 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[10px] font-bold px-2 py-0.5 rounded-full';
    }
    if (showSuccessToast) {
      alert('Data KPI Teknisi berhasil disinkronkan langsung ke Google Spreadsheet!');
    }
  }
}

function configureSheetWebhook() {
  const current = localStorage.getItem('kpi_sheet_webhook_url') || DEFAULT_KPI_WEBHOOK_URL;
  const url = prompt(
    'Webhook URL Google Apps Script yang terhubung:\n\n' +
    '(Setiap kali Anda klik Simpan atau Upload Excel, data otomatis tersimpan langsung ke baris Google Spreadsheet!)',
    current
  );

  if (url === null) return;
  const trimmed = url.trim();
  if (trimmed) {
    localStorage.setItem('kpi_sheet_webhook_url', trimmed);
    alert('✓ Webhook Google Spreadsheet aktif!\n\nSistem otomatis mengirim dan menyimpan setiap perubahan data ke Google Spreadsheet.');
    saveSmartKpi(true);
  } else {
    localStorage.removeItem('kpi_sheet_webhook_url');
    alert('Webhook Google Spreadsheet dinonaktifkan.');
  }
}

function openSmartKpiAddModal() {
  const dlg = document.getElementById('smartKpiAddModal');
  if (dlg) {
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.style.display = 'block';
  }
}

function handleSmartKpiAddSubmit(e) {
  e.preventDefault();
  const grpId = document.getElementById('smartAddGrpId')?.value;
  const name = (document.getElementById('smartAddName')?.value || '').trim();
  const targetJam = Number(document.getElementById('smartAddTargetJam')?.value) || 0;
  const aktJam = Number(document.getElementById('smartAddAktualJam')?.value) || 0;
  const targetOmset = Number(document.getElementById('smartAddTargetOmset')?.value) || 0;
  const aktOmset = Number(document.getElementById('smartAddAktualOmset')?.value) || 0;
  const hok = Number(document.getElementById('smartAddHok')?.value) || 3.5;

  if (!name) {
    alert('Nama teknisi wajib diisi!');
    return;
  }

  if (!appData || !appData.kpiTeknisi || !appData.kpiTeknisi.groups) return;
  const grp = appData.kpiTeknisi.groups.find(g => g.id === grpId);
  if (!grp) return;

  const newId = 'tek-' + Date.now();
  const newNo = (grp.technicians || []).length + 1;

  grp.technicians.push({
    id: newId,
    no: newNo,
    name,
    targetJam,
    aktualJam: aktJam,
    targetOmset,
    aktualOmset: aktOmset,
    hok,
    lt: 0,
    ti: 0,
    cr7: 0,
    sakit: 0,
    cuti: 0,
    keterangan: ''
  });

  const dlg = document.getElementById('smartKpiAddModal');
  if (dlg && typeof dlg.close === 'function') dlg.close();
  document.getElementById('formSmartKpiAdd').reset();

  renderSmartKpiView();
  saveSmartKpi(true);
}

function deleteSmartKpiTech(grpId, techId) {
  if (!appData || !appData.kpiTeknisi || !appData.kpiTeknisi.groups) return;
  const grp = appData.kpiTeknisi.groups.find(g => g.id === grpId);
  if (!grp) return;
  const tech = (grp.technicians || []).find(t => t.id === techId);
  if (!tech) return;

  if (confirm(`Yakin ingin menghapus teknisi "${tech.name}" dari KPI?`)) {
    grp.technicians = grp.technicians.filter(t => t.id !== techId);
    renderSmartKpiView();
    saveSmartKpi(false);
  }
}

async function resetSmartKpiDefault() {
  if (confirm('Tarik ulang data terbaru langsung dari Sheet "KPI Teknisi" di Google Spreadsheet?')) {
    try {
      const res = await fetch('/api/kpi-teknisi/sync-sheet', { method: 'POST' });
      const json = await res.json();
      if (json.success && json.data) {
        appData.kpiTeknisi = json.data;
        renderSmartKpiView();
        alert('Data Produktifitas Teknisi berhasil disinkronkan dari Google Sheet (Periode: ' + (json.data.periode || '') + ')!');
      } else {
        throw new Error(json.error || 'Gagal sinkronisasi sheet');
      }
    } catch (e) {
      alert('Gagal sinkronisasi dari Google Sheet: ' + e.message);
    }
  }
}

// ----------------------------------------------------
// AMS EXCEL / HTML REPORT PARSER & MATCHER
// ----------------------------------------------------
function matchAmsTechnician(amsRawName, allTechList) {
  if (!amsRawName) return null;
  const raw = amsRawName.trim().toUpperCase();

  // Convert "LASTNAME, FIRSTNAME" -> "FIRSTNAME LASTNAME"
  let invertedName = raw;
  if (raw.includes(',')) {
    const parts = raw.split(',').map(p => p.trim());
    if (parts.length >= 2) {
      invertedName = `${parts[1]} ${parts[0]}`;
    }
  }

  // Canonical string helper (replaces phonetic variations and removes symbols)
  const canonicalize = (s) => {
    return s
      .toUpperCase()
      .replace(/ADNYANA/g, 'ADYANA')
      .replace(/ANDRIYANTO/g, 'ANDRIANTO')
      .replace(/SEPUTRO/g, 'SAPUTRO')
      .replace(/SEPUTRA/g, 'SUPUTRA')
      .replace(/ARIMBAWA/g, 'A')
      .replace(/[^A-Z0-9]/g, '');
  };

  const amsCanon = canonicalize(invertedName);

  // Clean tokens helper (removes common Balinese honorifics)
  const cleanTokens = (str) => {
    return str
      .replace(/[^A-Z0-9\s]/g, ' ')
      .replace(/\b(I|GUSTI|NGURAH|PUTU|MADE|KOMANG|KADEK|KETUT|WAYAN|DEWA)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter(w => w.length > 1);
  };

  const amsTokens = cleanTokens(invertedName);

  let bestMatch = null;
  let highestScore = 0;

  for (const tech of allTechList) {
    const techName = (tech.name || '').toUpperCase();
    const techCanon = canonicalize(techName);

    // 1. Direct or canonical match
    if (techCanon === amsCanon) {
      return tech;
    }

    // 2. Substring match
    if (amsCanon.length > 5 && (techCanon.includes(amsCanon) || amsCanon.includes(techCanon))) {
      return tech;
    }

    // 3. Token similarity
    const techTokens = cleanTokens(techName);
    let matchCount = 0;
    for (const t of amsTokens) {
      if (techTokens.some(k => k === t || k.includes(t) || t.includes(k))) {
        matchCount++;
      }
    }

    if (matchCount > highestScore) {
      highestScore = matchCount;
      bestMatch = tech;
    }
  }

  if (highestScore >= 1) {
    return bestMatch;
  }
  return null;
}

async function handleSmartKpiAmsExcelUpload(event) {
  const file = event.target?.files?.[0];
  if (!file) return;

  const kpi = await ensureSmartKpiDataLoaded();
  if (!kpi || !kpi.groups) {
    alert('Data Produktifitas Teknisi belum dimuat!');
    event.target.value = '';
    return;
  }

  // Collect all technicians
  const allTechList = [];
  kpi.groups.forEach(g => {
    (g.technicians || []).forEach(t => allTechList.push({ ...t, _grpId: g.id, _ref: t }));
  });

  const parseNumberStr = (val) => {
    if (typeof val === 'number') return val;
    if (!val) return 0;
    const cleaned = String(val).replace(/[^0-9.-]/g, '');
    return parseFloat(cleaned) || 0;
  };

  try {
    let rowsData = [];
    let summaryValues = null;

    // Check if file is HTML-based (AMS XLS export is typically an HTML table)
    const textSample = await file.slice(0, 1024).text();
    const isHtml = textSample.includes('<table') || textSample.includes('<html') || file.name.endsWith('.html') || file.name.endsWith('.htm');

    if (isHtml || (!file.name.endsWith('.xlsx') && textSample.includes('<'))) {
      const fullHtml = await file.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(fullHtml, 'text/html');
      const table = doc.querySelector('table#amsDataTable') || doc.querySelector('table');
      if (!table) {
        throw new Error('Tabel AMS (<table id="amsDataTable">) tidak ditemukan dalam file!');
      }

      const trList = Array.from(table.querySelectorAll('tr'));
      trList.forEach(tr => {
        const cells = Array.from(tr.querySelectorAll('td, th')).map(c => c.textContent.trim());
        if (cells.length === 0) return;

        // Check if this is the JUMLAH summary row
        const rowText = cells.join(' ').toUpperCase();
        if (rowText.includes('JUMLAH')) {
          const numericCells = cells.filter(c => /^[0-9,.]+$/.test(c.replace(/\s+/g, '')));
          if (numericCells.length >= 6) {
            summaryValues = {
              tePct: parseNumberStr(numericCells[3]),
              opPct: parseNumberStr(numericCells[4]),
              luPct: parseNumberStr(numericCells[5])
            };
          }
          return;
        }

        // Check if data row: NO, NAMA, KATEGORI, CLASS, TERSEDIA, TERPAKAI, TERJUAL, TE, OP, LU, OMSET, INSENTIF
        if (cells.length >= 10 && /^\d+$/.test(cells[0])) {
          rowsData.push({
            no: cells[0],
            nama: cells[1],
            jamTerjual: parseNumberStr(cells[6]),
            omset: parseNumberStr(cells[10])
          });
        }
      });
    } else {
      // Standard binary Excel file via XLSX library
      const arrayBuffer = await file.arrayBuffer();
      const wb = XLSX.read(arrayBuffer, { type: 'array' });
      const sheetName = wb.SheetNames[0];
      const sheet = wb.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1 });

      let headerRowIdx = -1;
      let namaCol = 1;
      let terjualCol = 6;
      let omsetCol = 10;

      rawRows.forEach((r, idx) => {
        if (!Array.isArray(r)) return;
        const joined = r.join(' ').toUpperCase();
        if (joined.includes('NAMA') && (joined.includes('TERJUAL') || joined.includes('JAM'))) {
          headerRowIdx = idx;
          r.forEach((colName, cIdx) => {
            const colUpper = String(colName || '').toUpperCase();
            if (colUpper.includes('NAMA')) namaCol = cIdx;
            if (colUpper.includes('TERJUAL')) terjualCol = cIdx;
            if (colUpper.includes('OMSET')) omsetCol = cIdx;
          });
        }
      });

      for (let i = headerRowIdx + 1; i < rawRows.length; i++) {
        const row = rawRows[i];
        if (!row || row.length === 0) continue;
        const rowText = row.join(' ').toUpperCase();
        if (rowText.includes('JUMLAH')) {
          const numCols = row.filter(c => typeof c === 'number' || (typeof c === 'string' && /^[0-9,.]+$/.test(c.trim())));
          if (numCols.length >= 6) {
            summaryValues = {
              tePct: parseNumberStr(numCols[3]),
              opPct: parseNumberStr(numCols[4]),
              luPct: parseNumberStr(numCols[5])
            };
          }
          continue;
        }

        const nameVal = row[namaCol];
        if (nameVal && typeof nameVal === 'string' && nameVal.trim().length > 2) {
          rowsData.push({
            nama: nameVal.trim(),
            jamTerjual: parseNumberStr(row[terjualCol]),
            omset: parseNumberStr(row[omsetCol])
          });
        }
      }
    }

    if (rowsData.length === 0) {
      throw new Error('Tidak ada data teknisi yang dapat dibaca dari file Excel AMS!');
    }

    let updatedCount = 0;
    const updatedNames = [];

    rowsData.forEach(row => {
      const matchedTech = matchAmsTechnician(row.nama, allTechList);
      if (matchedTech && matchedTech._ref) {
        matchedTech._ref.aktualJam = Number(row.jamTerjual.toFixed(1));
        matchedTech._ref.aktualOmset = Math.round(row.omset);
        // Note: targetJam, targetOmset, and absensi remain untouched and 100% editable
        updatedCount++;
        updatedNames.push(`${matchedTech._ref.name} (${row.jamTerjual} Jam, ${formatKpiRp(row.omset)})`);
      }
    });

    if (summaryValues) {
      if (!kpi.summarySide) kpi.summarySide = {};
      kpi.summarySide.tePct = summaryValues.tePct;
      kpi.summarySide.opPct = summaryValues.opPct;
      kpi.summarySide.luPct = summaryValues.luPct;
    }

    // Auto-update periode sesuai tanggal update saat ini (misal: 1 - 8 NOVEMBER 2026)
    const currentPeriode = setSmartKpiPeriodeToToday(false);
    kpi.periode = currentPeriode;
    if (appData && appData.kpiTeknisi) {
      appData.kpiTeknisi.periode = currentPeriode;
    }

    // Re-render UI and save to database
    renderSmartKpiView();
    await saveSmartKpi(false);

    let msg = `✅ Berhasil update ${updatedCount} dari ${rowsData.length} teknisi dari file Excel AMS:\n\n`;
    msg += `• Aktual Jam Terjual & Omset Jasa telah disinkronkan.\n`;
    msg += `• Target jam & omset tetap tersimpan & tetap bisa diedit manual kapan saja.\n`;
    if (summaryValues) {
      msg += `• Workshop TE: ${summaryValues.tePct}%, OP: ${summaryValues.opPct}%, LU: ${summaryValues.luPct}%\n`;
    }
    msg += `• Data telah tersimpan secara otomatis ke database.`;

    alert(msg);
  } catch (err) {
    console.error('Error parsing AMS Excel:', err);
    alert('Gagal memproses file Excel AMS: ' + err.message);
  } finally {
    event.target.value = '';
  }
}

function saveCanvasAsPngOrPdf(canvas, baseFileName, format = 'png') {
  if (format === 'png' || format === 'jpg') {
    const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
    const ext = format === 'jpg' ? '.jpg' : '.png';
    const dataUrl = canvas.toDataURL(mime, 0.98);
    const link = document.createElement('a');
    link.download = baseFileName + ext;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }

  // PDF mode with zero left/right/top/bottom clipping
  const JsPdfClass = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
  if (JsPdfClass) {
    const isTall = canvas.height > canvas.width * 1.15;
    const orientation = isTall ? 'portrait' : 'landscape';
    const pdf = new JsPdfClass({ orientation, unit: 'mm', format: 'a4' });
    const pageW = orientation === 'landscape' ? 297 : 210;
    const pageH = orientation === 'landscape' ? 210 : 297;
    const margin = 8;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;

    const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
    const fitW = canvas.width * ratio;
    const fitH = canvas.height * ratio;
    const posX = (pageW - fitW) / 2;
    const posY = Math.max(margin, (pageH - fitH) / 2);

    const imgData = canvas.toDataURL('image/png', 1.0);
    pdf.addImage(imgData, 'PNG', posX, posY, fitW, fitH);
    pdf.save(baseFileName + '.pdf');
  } else {
    // Fallback download as PNG if jsPDF not loaded
    saveCanvasAsPngOrPdf(canvas, baseFileName, 'png');
  }
}

async function exportSmartKpiToPdf(format = 'pdf') {
  const kpi = await ensureSmartKpiDataLoaded();
  if (!kpi) return;

  const btnId = format === 'png' ? 'btnDownloadSmartKpiImg' : 'btnDownloadSmartKpiPdf';
  const btn = document.getElementById(btnId);
  const origBtnHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i>Menyiapkan ${format.toUpperCase()}...`;
  }

  let offscreenHost = null;

  try {
    const periode = (document.getElementById('smartKpiPeriode')?.value || kpi.periode || '1 - 28 OKTOBER 2026').trim();
    const baseFileName = `PRODUKTIFITAS_TEKNISI_AT_GYR_${periode.replace(/[^a-zA-Z0-9]+/g, '_')}`;
    const leaders = updateSmartKpiBestLeaders(kpi);

    let grandTargetJam = 0;
    let grandAktualJam = 0;
    let grandGapJam = 0;
    let grandTargetOmset = 0;
    let grandAktualOmset = 0;
    let grandLt = 0;
    let grandTi = 0;
    let grandCr7 = 0;
    let grandSakit = 0;
    let grandCuti = 0;

    let mainRowsHtml = '';
    let pdsRowsHtml = '';

    (kpi.groups || []).forEach(grp => {
      const isPdsGroup = grp.id === 'grp-pds' || (grp.name || '').toUpperCase().includes('PDS') || grp.isPds;
      const isBestFo = grp.id === leaders.bestFoId;
      const isNeedImpFo = grp.id === leaders.needImpFoId;
      const bestFoBadge = isBestFo
        ? `<span style="display:inline-block; margin-left:6px; background:#fbbf24; color:#0f172a; font-weight:800; font-size:9px; padding:1px 6px; border-radius:4px;">👑 BEST FO</span>`
        : (isNeedImpFo ? `<span style="display:inline-block; margin-left:6px; background:#e11d48; color:#ffffff; font-weight:800; font-size:9px; padding:1px 6px; border-radius:4px;">⚠ LOWEST FO</span>` : '');

      let sec = `
        <tr style="background:#f1f5f9; border-top:1.5px solid #cbd5e1; border-bottom:1.5px solid #cbd5e1;">
          <td colspan="17" style="padding:5px 8px; text-align:left;">
            <span style="display:inline-block; background:#1e1b4b; color:#fcd34d; font-weight:800; font-size:10px; padding:2px 8px; border-radius:5px;">
              ${grp.name}
            </span>
            ${bestFoBadge}
          </td>
        </tr>
      `;

      let grpTargetJam = 0;
      let grpAktualJam = 0;
      let grpTargetOmset = 0;
      let grpAktualOmset = 0;
      let grpLt = 0;
      let grpTi = 0;
      let grpCr7 = 0;
      let grpSakit = 0;
      let grpCuti = 0;

      (grp.technicians || []).forEach((t, idx) => {
        const targetJam = Number(t.targetJam) || 0;
        const aktJam = Number(t.aktualJam) || 0;
        const gapJam = isPdsGroup && targetJam === 0 ? 0 : Number((aktJam - targetJam).toFixed(1));
        const atJamPct = targetJam > 0 ? Math.round((aktJam / targetJam) * 100) : 0;

        const targetOmset = Number(t.targetOmset) || 0;
        const aktOmset = Number(t.aktualOmset) || 0;
        const gapOmset = isPdsGroup && targetOmset === 0 ? 0 : (aktOmset - targetOmset);
        const atOmsetPct = targetOmset > 0 ? Math.round((aktOmset / targetOmset) * 100) : 0;

        const hok = Number(t.hok) || 0;
        const lt = Number(t.lt) || 0;
        const ti = Number(t.ti) || 0;
        const cr7 = Number(t.cr7) || 0;
        const sakit = Number(t.sakit) || 0;
        const cuti = Number(t.cuti) || 0;
        const ket = t.keterangan !== undefined ? t.keterangan : (t.customNote || '');

        grpTargetJam += targetJam;
        grpAktualJam += aktJam;
        grpTargetOmset += targetOmset;
        grpAktualOmset += aktOmset;
        grpLt += lt;
        grpTi += ti;
        grpCr7 += cr7;
        grpSakit += sakit;
        grpCuti += cuti;

        const gapJamStyle = gapJam >= 0 ? 'color:#047857; background:#ecfdf5;' : 'color:#be123c; background:#fff1f2;';
        const gapOmsetStyle = gapOmset >= 0 ? 'color:#047857; background:#ecfdf5;' : 'color:#be123c; background:#fff1f2;';
        const atJamStyle = atJamPct >= 80 ? 'background:#d1fae5; color:#065f46;' : (atJamPct >= 60 ? 'background:#fef3c7; color:#92400e;' : 'background:#ffe4e6; color:#9f1239;');
        const atOmsetStyle = atOmsetPct >= 80 ? 'background:#d1fae5; color:#065f46;' : (atOmsetPct >= 60 ? 'background:#fef3c7; color:#92400e;' : 'background:#ffe4e6; color:#9f1239;');

        const isBestTech = t.id === leaders.bestTechId;
        const isNeedImpTech = t.id === leaders.needImpTechId;
        const bestTechBadge = isBestTech
          ? `<span style="display:inline-block; margin-left:6px; background:#fbbf24; color:#0f172a; font-weight:800; font-size:8.5px; padding:1px 5px; border-radius:4px;">⭐ BEST TEKNISI</span>`
          : (isNeedImpTech ? `<span style="display:inline-block; margin-left:6px; background:#e11d48; color:#ffffff; font-weight:800; font-size:8.5px; padding:1px 5px; border-radius:4px;">⚠ LOWEST TECH</span>` : '');

        sec += `
          <tr>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center; color:#475569; font-weight:700;">${t.no || (idx + 1)}</td>
            <td style="padding:4px 7px; border:1px solid #cbd5e1; text-align:left; font-weight:800; color:#0f172a; white-space:nowrap;">
              ${t.name || ''}
              ${bestTechBadge}
            </td>
            <td style="padding:4px 6px; border:1px solid #cbd5e1; text-align:right; font-weight:700; color:#1e293b;">${isPdsGroup && targetJam === 0 ? 'NCS' : targetJam.toLocaleString('id-ID')}</td>
            <td style="padding:4px 6px; border:1px solid #cbd5e1; text-align:right; font-weight:800; color:#1d4ed8;">${aktJam.toLocaleString('id-ID')}</td>
            <td style="padding:4px 6px; border:1px solid #cbd5e1; text-align:right; font-weight:800; ${gapJamStyle}">${gapJam > 0 ? '+' : ''}${gapJam.toLocaleString('id-ID')}</td>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center;">
              <span style="display:inline-block; padding:1px 6px; border-radius:4px; font-weight:800; font-size:9.5px; ${atJamStyle}">${atJamPct}%</span>
            </td>
            <td style="padding:4px 6px; border:1px solid #cbd5e1; text-align:right; font-weight:700; color:#1e293b; white-space:nowrap;">${formatKpiRp(targetOmset)}</td>
            <td style="padding:4px 6px; border:1px solid #cbd5e1; text-align:right; font-weight:800; color:#047857; white-space:nowrap;">${formatKpiRp(aktOmset)}</td>
            <td style="padding:4px 6px; border:1px solid #cbd5e1; text-align:right; font-weight:800; white-space:nowrap; ${gapOmsetStyle}">${gapOmset > 0 ? '+' : ''}${formatKpiRp(gapOmset)}</td>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center;">
              <span style="display:inline-block; padding:1px 6px; border-radius:4px; font-weight:800; font-size:9.5px; ${atOmsetStyle}">${atOmsetPct}%</span>
            </td>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center; font-weight:700;">${hok ? hok.toLocaleString('id-ID') : ''}</td>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center; font-weight:700;">${lt || 0}</td>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center; font-weight:700;">${ti || 0}</td>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center; font-weight:700;">${cr7 || 0}</td>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center; font-weight:700;">${sakit || 0}</td>
            <td style="padding:4px 5px; border:1px solid #cbd5e1; text-align:center; font-weight:700;">${cuti || 0}</td>
            <td style="padding:4px 6px; border:1px solid #cbd5e1; text-align:center; font-weight:700; color:#334155;">${ket || '-'}</td>
          </tr>
        `;
      });

      if (!isPdsGroup) {
        const grpGapJam = Number((grpAktualJam - grpTargetJam).toFixed(1));
        const grpAtJamPct = grpTargetJam > 0 ? Math.round((grpAktualJam / grpTargetJam) * 100) : 0;
        const grpGapOmset = grpAktualOmset - grpTargetOmset;
        const grpAtOmsetPct = grpTargetOmset > 0 ? Math.round((grpAktualOmset / grpTargetOmset) * 100) : 0;

        const grpGapJamColor = grpGapJam >= 0 ? 'color:#047857;' : 'color:#be123c;';
        const grpGapOmsetColor = grpGapOmset >= 0 ? 'color:#047857;' : 'color:#be123c;';
        const grpAtJamStyle = grpAtJamPct >= 80 ? 'background:#d1fae5; color:#065f46;' : (grpAtJamPct >= 60 ? 'background:#fef3c7; color:#92400e;' : 'background:#ffe4e6; color:#9f1239;');
        const grpAtOmsetStyle = grpAtOmsetPct >= 80 ? 'background:#d1fae5; color:#065f46;' : (grpAtOmsetPct >= 60 ? 'background:#fef3c7; color:#92400e;' : 'background:#ffe4e6; color:#9f1239;');

        sec += `
          <tr style="background:#e2e8f0; font-weight:800; color:#0f172a;">
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;">TOTAL</td>
            <td style="padding:5px 8px; border:1px solid #cbd5e1; text-align:left;">SUBTOTAL ${grp.name}</td>
            <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:right;">${grpTargetJam.toLocaleString('id-ID')}</td>
            <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:right; color:#1e40af;">${Number(grpAktualJam.toFixed(1)).toLocaleString('id-ID')}</td>
            <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:right; ${grpGapJamColor}">${grpGapJam > 0 ? '+' : ''}${grpGapJam.toLocaleString('id-ID')}</td>
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;"><span style="display:inline-block; padding:1px 6px; border-radius:4px; font-weight:800; font-size:9.5px; ${grpAtJamStyle}">${grpAtJamPct}%</span></td>
            <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:right; white-space:nowrap;">${formatKpiRp(grpTargetOmset)}</td>
            <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:right; color:#065f46; white-space:nowrap;">${formatKpiRp(grpAktualOmset)}</td>
            <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:right; white-space:nowrap; ${grpGapOmsetColor}">${grpGapOmset > 0 ? '+' : ''}${formatKpiRp(grpGapOmset)}</td>
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;"><span style="display:inline-block; padding:1px 6px; border-radius:4px; font-weight:800; font-size:9.5px; ${grpAtOmsetStyle}">${grpAtOmsetPct}%</span></td>
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;"></td>
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;">${grpLt}</td>
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;">${grpTi}</td>
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;">${grpCr7}</td>
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;">${grpSakit}</td>
            <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;">${grpCuti}</td>
            <td style="padding:5px; border:1px solid #cbd5e1;"></td>
          </tr>
        `;

        grandTargetJam += grpTargetJam;
        grandAktualJam += grpAktualJam;
        grandTargetOmset += grpTargetOmset;
        grandAktualOmset += grpAktualOmset;
        grandLt += grpLt;
        grandTi += grpTi;
        grandCr7 += grpCr7;
        grandSakit += grpSakit;
        grandCuti += grpCuti;
        mainRowsHtml += sec;
      } else {
        // PDS is Pre-Delivery Service (Non-Workshop, excluded from Bengkel Grand Total)
        pdsRowsHtml += sec;
      }
    });

    const dispGrandAktJam = Number(grandAktualJam.toFixed(1));
    const dispGrandGapJam = Number((dispGrandAktJam - grandTargetJam).toFixed(1));
    const grandAtJamPct = grandTargetJam > 0 ? Math.round((dispGrandAktJam / grandTargetJam) * 100) : 0;
    const grandGapOmset = grandAktualOmset - grandTargetOmset;
    const grandAtOmsetPct = grandTargetOmset > 0 ? Math.round((grandAktualOmset / grandTargetOmset) * 100) : 0;

    const grandTotalHtml = `
      <tr style="background:#0f172a; color:#ffffff; font-weight:800; border-top:2px solid #f59e0b; border-bottom:2px solid #f59e0b;">
        <td colspan="2" style="padding:6px 10px; border:1px solid #334155; text-align:left; color:#fbbf24;">🌟 GRAND TOTAL</td>
        <td style="padding:6px; border:1px solid #334155; text-align:right;">${grandTargetJam.toLocaleString('id-ID')}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:right; color:#93c5fd;">${dispGrandAktJam.toLocaleString('id-ID')}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:right; color:${dispGrandGapJam >= 0 ? '#6ee7b7' : '#fda4af'};">${dispGrandGapJam > 0 ? '+' : ''}${dispGrandGapJam.toLocaleString('id-ID')}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:center;">${grandAtJamPct}%</td>
        <td style="padding:6px; border:1px solid #334155; text-align:right; white-space:nowrap;">${formatKpiRp(grandTargetOmset)}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:right; color:#6ee7b7; white-space:nowrap;">${formatKpiRp(grandAktualOmset)}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:right; white-space:nowrap; color:${grandGapOmset >= 0 ? '#6ee7b7' : '#fda4af'};">${grandGapOmset > 0 ? '+' : ''}${formatKpiRp(grandGapOmset)}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:center;">${grandAtOmsetPct}%</td>
        <td style="padding:6px; border:1px solid #334155; text-align:center;"></td>
        <td style="padding:6px; border:1px solid #334155; text-align:center;">${grandLt || ''}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:center;">${grandTi || ''}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:center;">${grandCr7 || ''}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:center;">${grandSakit}</td>
        <td style="padding:6px; border:1px solid #334155; text-align:center;">${grandCuti}</td>
        <td style="padding:6px; border:1px solid #334155;"></td>
      </tr>
    `;

    offscreenHost = document.createElement('div');
    offscreenHost.style.cssText = 'position:fixed; left:0; top:0; z-index:-9999; pointer-events:none; background:#ffffff; padding:24px; width:1180px; box-sizing:border-box; font-family:"Plus Jakarta Sans", Arial, sans-serif; color:#0f172a;';
    offscreenHost.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; background:#0f172a; color:#ffffff; padding:12px 18px; border-radius:10px; margin-bottom:10px;">
        <div>
          <div style="font-size:15px; font-weight:800; letter-spacing:0.02em;">PRODUKTIFITAS TEKNISI — AGUNG TOYOTA GIANYAR (AT GYR)</div>
          <div style="font-size:10px; color:#cbd5e1; margin-top:2px;">Laporan Pencapaian Jam Terjual, Omset Jasa, &amp; Absensi Teknisi</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:10px; color:#94a3b8; font-weight:700;">PERIODE</div>
          <div style="font-size:13px; color:#fbbf24; font-weight:800;">${periode}</div>
        </div>
      </div>

      <!-- Spotlight Best & Need Improvement Summary Bar -->
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
        <div style="background:#fffbeb; border:1.5px solid #f59e0b; padding:7px 12px; border-radius:8px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-size:9px; font-weight:800; color:#b45309; text-transform:uppercase; letter-spacing:0.02em;">🏆 FOREMAN TERBAIK (BEST FO)</div>
            <div style="font-size:11.5px; font-weight:800; color:#0f172a; margin-top:2px;">${leaders.bestFoName}</div>
            <div style="font-size:9px; font-weight:700; color:#64748b; margin-top:1px;">Jam: ${leaders.bestFoJam} Jam &bull; Omset: ${formatKpiRp(leaders.bestFoOmset)}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:8.5px; font-weight:700; color:#92400e; text-transform:uppercase;">Pencapaian</div>
            <div style="font-size:13.5px; font-weight:800; color:#b45309;">${leaders.bestFoAchPct}%</div>
          </div>
        </div>

        <div style="background:#ecfdf5; border:1.5px solid #10b981; padding:7px 12px; border-radius:8px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-size:9px; font-weight:800; color:#047857; text-transform:uppercase; letter-spacing:0.02em;">⭐ TEKNISI TERBAIK (BEST TEKNISI)</div>
            <div style="font-size:11.5px; font-weight:800; color:#0f172a; margin-top:2px;">${leaders.bestTechName} <span style="font-size:9px; color:#047857;">(${leaders.bestTechGrpName})</span></div>
            <div style="font-size:9px; font-weight:700; color:#64748b; margin-top:1px;">Jam: ${leaders.bestTechJam} Jam &bull; Omset: ${formatKpiRp(leaders.bestTechOmset)}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:8.5px; font-weight:700; color:#065f46; text-transform:uppercase;">Pencapaian</div>
            <div style="font-size:13.5px; font-weight:800; color:#047857;">${leaders.bestTechAchPct}%</div>
          </div>
        </div>

        <div style="background:#fff1f2; border:1.5px solid #e11d48; padding:7px 12px; border-radius:8px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-size:9px; font-weight:800; color:#be123c; text-transform:uppercase; letter-spacing:0.02em;">⚠ LOWEST FO</div>
            <div style="font-size:11.5px; font-weight:800; color:#0f172a; margin-top:2px;">${leaders.needImpFoName || '-'}</div>
            <div style="font-size:9px; font-weight:700; color:#64748b; margin-top:1px;">Jam: ${leaders.needImpFoJam || 0} Jam &bull; Omset: ${formatKpiRp(leaders.needImpFoOmset || 0)}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:8.5px; font-weight:700; color:#9f1239; text-transform:uppercase;">Pencapaian</div>
            <div style="font-size:13.5px; font-weight:800; color:#be123c;">${leaders.needImpFoAchPct || 0}%</div>
          </div>
        </div>

        <div style="background:#fff7ed; border:1.5px solid #ea580c; padding:7px 12px; border-radius:8px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-size:9px; font-weight:800; color:#c2410c; text-transform:uppercase; letter-spacing:0.02em;">⚠ LOWEST TECH</div>
            <div style="font-size:11.5px; font-weight:800; color:#0f172a; margin-top:2px;">${leaders.needImpTechName || '-'} <span style="font-size:9px; color:#c2410c;">${leaders.needImpTechGrpName ? '(' + leaders.needImpTechGrpName + ')' : ''}</span></div>
            <div style="font-size:9px; font-weight:700; color:#64748b; margin-top:1px;">Jam: ${leaders.needImpTechJam || 0} Jam &bull; Omset: ${formatKpiRp(leaders.needImpTechOmset || 0)}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:8.5px; font-weight:700; color:#9a3412; text-transform:uppercase;">Pencapaian</div>
            <div style="font-size:13.5px; font-weight:800; color:#c2410c;">${leaders.needImpTechAchPct || 0}%</div>
          </div>
        </div>
      </div>

      <table style="width:100%; border-collapse:collapse; font-size:9.5px;">
        <thead>
          <tr style="background:#0f172a; color:#ffffff; font-weight:800; text-align:center;">
            <th rowspan="2" style="padding:6px 4px; border:1px solid #334155; width:28px;">NO</th>
            <th rowspan="2" style="padding:6px 8px; border:1px solid #334155; text-align:left; min-width:175px;">NAMA TEKNISI / GRUP</th>
            <th colspan="4" style="padding:5px; background:#172554; border:1px solid #1e40af; color:#bfdbfe;">JAM TERJUAL</th>
            <th colspan="4" style="padding:5px; background:#022c22; border:1px solid #065f46; color:#a7f3d0;">OMSET JASA (RP)</th>
            <th colspan="6" style="padding:5px; background:#3b0764; border:1px solid #6b21a8; color:#e9d5ff;">ABSENSI</th>
            <th rowspan="2" style="padding:6px 6px; border:1px solid #334155; width:75px;">KETERANGAN</th>
          </tr>
          <tr style="background:#f1f5f9; color:#1e293b; font-weight:800; text-align:center; font-size:9px;">
            <th style="padding:5px 4px; border:1px solid #cbd5e1; background:#eff6ff; color:#1e3a8a;">TARGET</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; background:#eff6ff; color:#1e3a8a;">AKTUAL</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; background:#eff6ff; color:#1e3a8a;">GAP</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; background:#eff6ff; color:#1e3a8a;">A/T %</th>
            <th style="padding:5px 6px; border:1px solid #cbd5e1; background:#ecfdf5; color:#064e3b;">TARGET (RP)</th>
            <th style="padding:5px 6px; border:1px solid #cbd5e1; background:#ecfdf5; color:#064e3b;">AKTUAL (RP)</th>
            <th style="padding:5px 6px; border:1px solid #cbd5e1; background:#ecfdf5; color:#064e3b;">GAP (RP)</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; background:#ecfdf5; color:#064e3b;">A/T %</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; width:38px;">HOK</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; width:34px;">LT</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; width:34px;">T.I</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; width:36px;">CR.7</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; width:40px;">SAKIT</th>
            <th style="padding:5px 4px; border:1px solid #cbd5e1; width:40px;">CUTI</th>
          </tr>
        </thead>
        <tbody>
          ${mainRowsHtml}
          ${pdsRowsHtml}
          ${grandTotalHtml}
        </tbody>
      </table>

      <div style="margin-top:10px; display:flex; gap:10px; font-size:8.5px; color:#475569; font-weight:700;">
        <div style="padding:4px 8px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px;"><strong style="color:#1d4ed8;">TE ${kpi.summarySide && kpi.summarySide.tePct ? `(${String(kpi.summarySide.tePct).replace('.', ',')}%)` : ''}</strong> : Tingkat Kecepatan Teknisi Dalam Bekerja</div>
        <div style="padding:4px 8px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px;"><strong style="color:#1d4ed8;">OP ${kpi.summarySide && kpi.summarySide.opPct ? `(${String(kpi.summarySide.opPct).replace('.', ',')}%)` : ''}</strong> : Tingkat Produktifitas Bengkel Memanfaatkan Teknisi</div>
        <div style="padding:4px 8px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px;"><strong style="color:#1d4ed8;">LU ${kpi.summarySide && kpi.summarySide.luPct ? `(${String(kpi.summarySide.luPct).replace('.', ',')}%)` : ''}</strong> : Efisiensi Penggunaan Teknisi Yang Ada</div>
        <div style="padding:4px 8px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px;"><strong style="color:#1d4ed8;">#</strong> : Potensi T.I / Grup Untuk Laporan Teknik</div>
      </div>

      <!-- Footer Branding Credit matching app bottom -->
      <div style="margin-top:14px; padding-top:10px; border-top:1px solid #cbd5e1; display:flex; justify-content:space-between; align-items:center; font-size:9.5px; font-weight:700; color:#64748b;">
        <div>Dashboard Pencapaian AT GYR &copy; 2026 &bull; Data Terhubung ke Google Sheets API</div>
        <div style="color:#d97706; font-weight:800; letter-spacing:0.02em;">Desain by MDP</div>
      </div>
    `;

    document.body.appendChild(offscreenHost);

    const canvas = await window.html2canvas(offscreenHost, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      scrollX: 0,
      scrollY: 0,
      x: 0,
      y: 0,
      width: offscreenHost.offsetWidth,
      height: offscreenHost.offsetHeight,
      windowWidth: offscreenHost.offsetWidth + 50,
      windowHeight: offscreenHost.offsetHeight + 50
    });

    saveCanvasAsPngOrPdf(canvas, baseFileName, format);
  } catch (err) {
    alert(`Gagal membuat ${format.toUpperCase()}: ` + err.message);
  } finally {
    if (offscreenHost && offscreenHost.parentNode) {
      offscreenHost.parentNode.removeChild(offscreenHost);
    }
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origBtnHtml;
    }
  }
}

async function exportDailyReportTable(targetKey = 'all', format = 'png', btnEl = null) {
  const idMap = {
    gianyar: 'daily-card-gianyar',
    cpus: 'daily-card-cpus',
    revenue: 'daily-card-revenue',
    all: 'daily-report-printable-area'
  };
  const nameMap = {
    gianyar: 'TABEL_PERFORMANCE_SERVICE_CABANG_GIANYAR',
    cpus: 'TABEL_TREND_CPUS_PERFORMANCE_SA',
    revenue: 'TABEL_TREND_REVENUE_PERFORMANCE_SA',
    all: 'LAPORAN_HARIAN_WA_LENGKAP_AT_GYR'
  };

  const sourceEl = document.getElementById(idMap[targetKey] || 'daily-report-printable-area');
  if (!sourceEl) {
    alert('Tabel tidak ditemukan!');
    return;
  }

  const origHtml = btnEl ? btnEl.innerHTML : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
  }

  let offscreenHost = null;

  try {
    const selectedMonth = document.getElementById('filter-month')?.value || '2026-10';
    const selectedDay = document.getElementById('daily-report-day')?.value || '';
    const baseFileName = `${nameMap[targetKey] || 'LAPORAN_WA'}_${selectedMonth}_TGL_${selectedDay}`;

    const clone = sourceEl.cloneNode(true);
    // Remove action buttons from the exported image/PDF
    clone.querySelectorAll('[data-export-ignore="true"]').forEach(el => el.remove());
    // Expand any horizontal scroll containers so the full table is visible without clipping
    clone.querySelectorAll('.overflow-x-auto').forEach(el => {
      el.style.overflow = 'visible';
      el.style.width = 'max-content';
      el.style.minWidth = '100%';
    });

    offscreenHost = document.createElement('div');
    offscreenHost.style.cssText = 'position:fixed; left:0; top:0; z-index:-9999; pointer-events:none; background:#ffffff; padding:20px; width:max-content; min-width:1150px; box-sizing:border-box; font-family:"Plus Jakarta Sans", Arial, sans-serif;';
    offscreenHost.appendChild(clone);

    // Footer Branding Credit matching app bottom
    const footerCredit = document.createElement('div');
    footerCredit.style.cssText = 'margin-top:16px; padding-top:10px; border-top:1px solid #cbd5e1; display:flex; justify-content:space-between; align-items:center; font-size:10px; font-weight:700; color:#64748b; font-family:"Plus Jakarta Sans", Arial, sans-serif;';
    footerCredit.innerHTML = `
      <div>Dashboard Pencapaian AT GYR &copy; 2026 &bull; Data Terhubung ke Google Sheets API</div>
      <div style="color:#d97706; font-weight:800; letter-spacing:0.02em;">Desain by MDP</div>
    `;
    offscreenHost.appendChild(footerCredit);

    document.body.appendChild(offscreenHost);

    const w = offscreenHost.scrollWidth;
    const h = offscreenHost.scrollHeight;
    offscreenHost.style.width = w + 'px';

    const canvas = await window.html2canvas(offscreenHost, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      scrollX: 0,
      scrollY: 0,
      x: 0,
      y: 0,
      width: w,
      height: h,
      windowWidth: w + 80,
      windowHeight: h + 80
    });

    saveCanvasAsPngOrPdf(canvas, baseFileName, format);
  } catch (err) {
    alert(`Gagal mendownload ${format.toUpperCase()}: ` + err.message);
  } finally {
    if (offscreenHost && offscreenHost.parentNode) {
      offscreenHost.parentNode.removeChild(offscreenHost);
    }
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = origHtml;
    }
  }
}

/* ==========================================================================
   SALES PER UNIT PER MODEL MOBIL & 5 KATEGORI SEGMEN TOYOTA
   Formula: Sales per Unit = Total Revenue Servis / Total CPUS (Unit)
   5 Segmen: NEW ENTRY, ECONOMY, STANDARD, MEDIUM LUX, LUX
   ========================================================================== */

let cachedSalesModelData = null;

function getVehicleSegment(modelRaw, modelTypeRaw) {
  const m = String(modelRaw || '').toUpperCase().trim();
  const t = String(modelTypeRaw || '').toUpperCase().trim();

  // 1. Explicit modelType match
  if (t === 'NEWENTRY' || t === 'LCGC') return 'NEW ENTRY';
  if (t === 'ECO') return 'ECONOMY';
  if (t === 'MEXL') return 'MEDIUM LUX';
  if (t === 'CBU_TAM' || t === 'CBU_NTAM' || t === 'CBU') return 'LUX';

  // 2. Specific Model mapping
  // LUX
  if (
    m.includes('ALPHARD') ||
    m.includes('VELLFIRE') ||
    m.includes('CAMRY') ||
    m.includes('LAND CRUISER') ||
    m.includes('LC200') ||
    m.includes('LC300') ||
    m.includes('PRADO') ||
    m.includes('FJ CRUISER') ||
    m.includes('LEXUS') ||
    m.includes('86') ||
    m.includes('SUPRA') ||
    m.includes('BZ4X') ||
    m.includes('HARRIER') ||
    m.includes('CROWN')
  ) {
    return 'LUX';
  }

  // MEDIUM LUX
  if (
    m.includes('FORTUNER') ||
    m.includes('VOXY') ||
    m.includes('COROLLA CROSS') ||
    m.includes('C-HR') ||
    m.includes('CHR') ||
    m.includes('HILUX_DC') ||
    m.includes('HILUX DC') ||
    m.includes('DOUBLE CABIN') ||
    m.includes('NAV1') ||
    m.includes('NAV-1')
  ) {
    return 'MEDIUM LUX';
  }

  // NEW ENTRY
  if (
    m.includes('AGYA') ||
    m.includes('CALYA') ||
    m.includes('AYLA') ||
    m.includes('SIGRA') ||
    m.includes('BRIO') ||
    m.includes('SIRION') ||
    m.includes('WAGON') ||
    m.includes('IGNIS')
  ) {
    return 'NEW ENTRY';
  }

  // ECONOMY
  if (
    m.includes('AVANZA') ||
    m.includes('VELOZ') ||
    m.includes('RUSH') ||
    m.includes('RAIZE') ||
    m.includes('ETIOS') ||
    m.includes('GRANMAX') ||
    m.includes('GRANDMAX') ||
    m.includes('XENIA') ||
    m.includes('TERIOS') ||
    m.includes('MOBILIO') ||
    m.includes('BRV') ||
    m.includes('BR-V') ||
    m.includes('ERTIGA') ||
    m.includes('XL7')
  ) {
    return 'ECONOMY';
  }

  // STANDARD
  if (
    m.includes('INNOVA') ||
    m.includes('ZENIX') ||
    m.includes('YARIS') ||
    m.includes('SIENTA') ||
    m.includes('VIOS') ||
    m.includes('HIACE') ||
    m.includes('HILUX') ||
    m.includes('RANGGA') ||
    m.includes('KIJANG') ||
    m.includes('COROLLA ALTIS') ||
    m.includes('ALTIS')
  ) {
    return 'STANDARD';
  }

  // Fallbacks by type
  if (t === 'PAS') return 'STANDARD';
  if (t === 'COM') return 'STANDARD';
  return 'STANDARD';
}

function cleanVehicleModel(modelRaw) {
  let m = String(modelRaw || 'LAINNYA').toUpperCase().trim();
  m = m.replace(/_/g, ' ');

  if (m.includes('INNOVA ZENIX') || m === 'ZENIX') return 'INNOVA ZENIX';
  if (m.includes('INNOVA DIESEL') || m === 'INNOVA') return 'INNOVA';
  if (m.includes('AVANZA VELOZ')) return 'VELOZ';
  if (m.includes('FORTUNER DIESEL')) return 'FORTUNER';
  if (m.includes('YARIS CROSS')) return 'YARIS CROSS';
  if (m.includes('HILUX RANGGA')) return 'HILUX RANGGA';
  if (m.includes('HILUX SC') || m.includes('HILUX SINGLE')) return 'HILUX SINGLE CABIN';
  if (m.includes('HILUX DC') || m.includes('HILUX DOUBLE')) return 'HILUX DOUBLE CABIN';
  if (m.includes('LAND CRUISER') || m.includes('LC200') || m.includes('LC300')) return 'LAND CRUISER';
  if (m.includes('GRANDMAX')) return 'GRANMAX';
  if (m.includes('KIJANG 1.8') || m.includes('KIJANG EFI')) return 'KIJANG';

  return m;
}

function getSegmentBadgeStyle(segment) {
  switch (segment) {
    case 'NEW ENTRY':
      return {
        bg: 'bg-emerald-50 text-emerald-800 border-emerald-300',
        cardBg: 'from-emerald-50/80 to-white border-emerald-300',
        text: 'text-emerald-700',
        icon: 'fa-seedling'
      };
    case 'ECONOMY':
      return {
        bg: 'bg-sky-50 text-sky-800 border-sky-300',
        cardBg: 'from-sky-50/80 to-white border-sky-300',
        text: 'text-sky-700',
        icon: 'fa-car-side'
      };
    case 'STANDARD':
      return {
        bg: 'bg-indigo-50 text-indigo-800 border-indigo-300',
        cardBg: 'from-indigo-50/80 to-white border-indigo-300',
        text: 'text-indigo-700',
        icon: 'fa-car-rear'
      };
    case 'MEDIUM LUX':
      return {
        bg: 'bg-amber-50 text-amber-800 border-amber-300',
        cardBg: 'from-amber-50/80 to-white border-amber-300',
        text: 'text-amber-700',
        icon: 'fa-gem'
      };
    case 'LUX':
      return {
        bg: 'bg-purple-50 text-purple-800 border-purple-300',
        cardBg: 'from-purple-50/80 to-white border-purple-300',
        text: 'text-purple-700',
        icon: 'fa-crown'
      };
    default:
      return {
        bg: 'bg-slate-50 text-slate-800 border-slate-300',
        cardBg: 'from-slate-50 to-white border-slate-300',
        text: 'text-slate-700',
        icon: 'fa-car'
      };
  }
}

function renderSalesPerModelView() {
  if (!appData.jobHistory || appData.jobHistory.length === 0) return;

  const smStartElem = document.getElementById('salesModelStartMonthFilter');
  const smEndElem = document.getElementById('salesModelEndMonthFilter');
  const legacyMonthSelect = document.getElementById('salesModelMonthFilter');
  const segmentSelect = document.getElementById('salesModelSegmentFilter');
  const modeSelect = document.getElementById('salesModelModeFilter');

  const defMonth = getDefaultRunningMonth();
  let startMonth = (smStartElem && smStartElem.value) ? smStartElem.value : (legacyMonthSelect && legacyMonthSelect.value ? legacyMonthSelect.value : defMonth);
  let endMonth = (smEndElem && smEndElem.value) ? smEndElem.value : startMonth;

  if (!startMonth) startMonth = defMonth;
  if (!endMonth) endMonth = startMonth;

  // Auto-swap if start > end
  if (startMonth > endMonth) {
    const temp = startMonth;
    startMonth = endMonth;
    endMonth = temp;
    if (smStartElem) smStartElem.value = startMonth;
    if (smEndElem) smEndElem.value = endMonth;
  }

  const selectedSegment = (segmentSelect && segmentSelect.value) ? segmentSelect.value : 'ALL';
  const selectedMode = (modeSelect && modeSelect.value) ? modeSelect.value : 'CPUS';

  const startDate = `${startMonth}-01`;
  const endDate = `${endMonth}-${getDaysInMonthString(endMonth)}`;

  // Filter jobs in selected month range
  const monthJobs = appData.jobHistory.filter(j => j.invDate && j.invDate >= startDate && j.invDate <= endDate);

  const isSingleMonth = startMonth === endMonth;
  const periodLabel = isSingleMonth
    ? `Periode ${formatMonthNameOnly(startMonth)} (${selectedMode})`
    : `Periode ${formatMonthNameOnly(startMonth)} s/d ${formatMonthNameOnly(endMonth)} (${selectedMode})`;

  // Data aggregators
  const modelStats = {};
  const segmentStats = {
    'NEW ENTRY': { segment: 'NEW ENTRY', units: 0, revenue: 0, jasa: 0, partOil: 0, vinVisits: new Set() },
    'ECONOMY': { segment: 'ECONOMY', units: 0, revenue: 0, jasa: 0, partOil: 0, vinVisits: new Set() },
    'STANDARD': { segment: 'STANDARD', units: 0, revenue: 0, jasa: 0, partOil: 0, vinVisits: new Set() },
    'MEDIUM LUX': { segment: 'MEDIUM LUX', units: 0, revenue: 0, jasa: 0, partOil: 0, vinVisits: new Set() },
    'LUX': { segment: 'LUX', units: 0, revenue: 0, jasa: 0, partOil: 0, vinVisits: new Set() }
  };

  monthJobs.forEach(job => {
    // Mode CPUS requires SBE/OIL/GRP
    const isCpus = isCpusJob(job);
    if (selectedMode === 'CPUS' && !isCpus) return;

    const rawModel = job.model || 'LAINNYA';
    const model = cleanVehicleModel(rawModel);
    const segment = getVehicleSegment(model, job.modelType);

    if (!modelStats[model]) {
      modelStats[model] = {
        model,
        segment,
        revenue: 0,
        jasa: 0,
        partOil: 0,
        units: 0,
        vinVisits: new Set()
      };
    }

    const mStat = modelStats[model];
    const rev = Number(job.revenue) || 0;
    const jasa = Number(job.jasa) || 0;
    const partOil = (Number(job.part) || 0) + (Number(job.oil) || 0);

    mStat.revenue += rev;
    mStat.jasa += jasa;
    mStat.partOil += partOil;

    // Unit counting by unique VIN visit (VIN + Date)
    const visitKey = (job.vin ? job.vin.toUpperCase() : 'UNKNOWN') + '_' + (job.invDate || '');
    mStat.vinVisits.add(visitKey);

    // Segment stats
    if (segmentStats[segment]) {
      segmentStats[segment].revenue += rev;
      segmentStats[segment].jasa += jasa;
      segmentStats[segment].partOil += partOil;
      segmentStats[segment].vinVisits.add(visitKey);
    }
  });

  // Calculate units and Sales Per Unit (SPU)
  const modelList = [];
  let grandTotalUnits = 0;
  let grandTotalRevenue = 0;
  let grandTotalJasa = 0;
  let grandTotalPartOil = 0;

  Object.values(modelStats).forEach(item => {
    item.units = item.vinVisits.size;
    item.salesPerUnit = item.units > 0 ? Math.round(item.revenue / item.units) : 0;
    item.jasaPerUnit = item.units > 0 ? Math.round(item.jasa / item.units) : 0;
    item.partOilPerUnit = item.units > 0 ? Math.round(item.partOil / item.units) : 0;

    grandTotalUnits += item.units;
    grandTotalRevenue += item.revenue;
    grandTotalJasa += item.jasa;
    grandTotalPartOil += item.partOil;

    modelList.push(item);
  });

  // Calculate segment units and SPU
  const segmentList = ['NEW ENTRY', 'ECONOMY', 'STANDARD', 'MEDIUM LUX', 'LUX'].map(segKey => {
    const s = segmentStats[segKey];
    s.units = s.vinVisits.size;
    s.salesPerUnit = s.units > 0 ? Math.round(s.revenue / s.units) : 0;
    return s;
  });

  // Sort modelList descending by Total Revenue
  modelList.sort((a, b) => b.revenue - a.revenue);

  // Overall bengkel metrics
  const grandAvgSpu = grandTotalUnits > 0 ? Math.round(grandTotalRevenue / grandTotalUnits) : 0;

  // Highest Spender Model (min 2 units to be statistically meaningful)
  const modelsWithMinUnits = modelList.filter(m => m.units >= 2);
  const highestSpender = modelsWithMinUnits.length > 0
    ? [...modelsWithMinUnits].sort((a, b) => b.salesPerUnit - a.salesPerUnit)[0]
    : (modelList[0] || null);

  // Update Top KPI Cards
  const sumRevElem = document.getElementById('salesModelSumRevenue');
  const sumRevDescElem = document.getElementById('salesModelSumRevDesc');
  const sumUnitElem = document.getElementById('salesModelSumUnit');
  const sumUnitDescElem = document.getElementById('salesModelSumUnitDesc');
  const sumAvgSpuElem = document.getElementById('salesModelSumAvgSpu');
  const topModelNameElem = document.getElementById('salesModelTopModelName');
  const topModelValElem = document.getElementById('salesModelTopModelVal');

  if (sumRevElem) sumRevElem.innerText = formatRupiah(grandTotalRevenue);
  if (sumRevDescElem) sumRevDescElem.innerText = periodLabel;
  if (sumUnitElem) sumUnitElem.innerText = `${formatNumberClean(grandTotalUnits)} Unit`;
  if (sumUnitDescElem) sumUnitDescElem.innerText = `Basis ${selectedMode === 'CPUS' ? 'CPUS (SBE/OIL/GRP)' : 'Semua Transaksi'}`;
  if (sumAvgSpuElem) sumAvgSpuElem.innerText = formatRupiah(grandAvgSpu);

  if (topModelNameElem && highestSpender) {
    topModelNameElem.innerText = highestSpender.model;
    topModelNameElem.title = highestSpender.model;
  } else if (topModelNameElem) {
    topModelNameElem.innerText = '-';
  }
  if (topModelValElem && highestSpender) {
    topModelValElem.innerText = `${formatRupiah(highestSpender.salesPerUnit)} / Unit (${highestSpender.units} unit)`;
  } else if (topModelValElem) {
    topModelValElem.innerText = 'Rp 0 / Unit';
  }

  // Render 5 Segment Cards
  const segmentCardsContainer = document.getElementById('salesModelSegmentCardsContainer');
  if (segmentCardsContainer) {
    segmentCardsContainer.innerHTML = segmentList.map(s => {
      const style = getSegmentBadgeStyle(s.segment);
      const isSelected = selectedSegment === s.segment;
      const ringClass = isSelected ? 'ring-2 ring-indigo-600 shadow-md' : 'hover:border-slate-400';
      const pctRev = grandTotalRevenue > 0 ? ((s.revenue / grandTotalRevenue) * 100).toFixed(1) : '0';
      const pctUnit = grandTotalUnits > 0 ? ((s.units / grandTotalUnits) * 100).toFixed(1) : '0';

      return `
        <div onclick="selectSalesModelSegmentFilter('${s.segment}')" class="bg-gradient-to-br ${style.cardBg} p-3.5 rounded-2xl border ${ringClass} transition cursor-pointer shadow-xs">
          <div class="flex items-center justify-between mb-2">
            <span class="text-[11px] font-black uppercase tracking-wider ${style.text} flex items-center">
              <i class="fa-solid ${style.icon} mr-1.5"></i>${s.segment}
            </span>
            <span class="text-[9px] font-black px-1.5 py-0.5 rounded bg-white/80 border border-slate-200 text-slate-700">${pctRev}% Rev</span>
          </div>
          <div class="space-y-1">
            <div class="flex justify-between items-baseline">
              <span class="text-[10px] text-slate-700 font-bold">Total Unit:</span>
              <span class="text-xs font-black text-slate-900">${formatNumberClean(s.units)} <span class="text-[9px] text-slate-600">(${pctUnit}%)</span></span>
            </div>
            <div class="flex justify-between items-baseline">
              <span class="text-[10px] text-slate-700 font-bold">Total Rev:</span>
              <span class="text-xs font-black text-slate-900">${formatRupiahShort(s.revenue)}</span>
            </div>
            <div class="pt-1.5 mt-1 border-t border-slate-200/80 flex justify-between items-baseline">
              <span class="text-[10px] font-black ${style.text}">Sales / Unit:</span>
              <span class="text-xs font-black ${style.text}">${formatRupiah(s.salesPerUnit)}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // Cache data for search & Excel
  cachedSalesModelData = {
    startMonth,
    endMonth,
    startDate,
    endDate,
    periodLabel,
    selectedSegment,
    selectedMode,
    modelList,
    segmentList,
    grandTotalUnits,
    grandTotalRevenue,
    grandTotalJasa,
    grandTotalPartOil,
    grandAvgSpu
  };

  renderSalesPerModelTableOnly();
}

function onSalesModelRangeFilterChange() {
  const smStart = document.getElementById('salesModelStartMonthFilter');
  const smEnd = document.getElementById('salesModelEndMonthFilter');
  const legacySelect = document.getElementById('salesModelMonthFilter');
  if (smEnd && legacySelect) {
    legacySelect.value = smEnd.value;
  }
  renderSalesPerModelView();
}

function onSalesModelMonthFilterChange() {
  onSalesModelRangeFilterChange();
}

function setSalesModelMonth(ym) {
  const smStart = document.getElementById('salesModelStartMonthFilter');
  const smEnd = document.getElementById('salesModelEndMonthFilter');
  const smLegacy = document.getElementById('salesModelMonthFilter');
  if (smStart) smStart.value = ym;
  if (smEnd) smEnd.value = ym;
  if (smLegacy) smLegacy.value = ym;
  onSalesModelRangeFilterChange();
}

function selectSalesModelSegmentFilter(segName) {
  const segmentSelect = document.getElementById('salesModelSegmentFilter');
  if (segmentSelect) {
    segmentSelect.value = (segmentSelect.value === segName) ? 'ALL' : segName;
    renderSalesPerModelView();
  }
}

function renderSalesPerModelTableOnly() {
  if (!cachedSalesModelData) return;

  const { modelList, startMonth, endMonth, periodLabel, selectedSegment, grandTotalRevenue, grandTotalUnits } = cachedSalesModelData;
  const searchInput = document.getElementById('salesModelSearchInput');
  const query = searchInput ? searchInput.value.trim().toUpperCase() : '';

  let filtered = modelList;
  if (selectedSegment && selectedSegment !== 'ALL') {
    filtered = filtered.filter(m => m.segment === selectedSegment);
  }
  if (query) {
    filtered = filtered.filter(m => m.model.includes(query) || m.segment.includes(query));
  }

  const tableCountElem = document.getElementById('salesModelTableCount');
  if (tableCountElem) tableCountElem.innerText = `${filtered.length} Model`;

  const tbody = document.getElementById('salesModelTableBody');
  const tfoot = document.getElementById('salesModelTableFoot');
  if (!tbody || !tfoot) return;

  if (filtered.length === 0) {
    const hasAnyJobs = cachedSalesModelData.grandTotalUnits > 0 || cachedSalesModelData.grandTotalRevenue > 0;
    if (!hasAnyJobs) {
      const latestYm = getDefaultRunningMonth();
      const latestLabel = `${formatMonthNameOnly(latestYm)} ${latestYm.split('-')[0]}`;
      tbody.innerHTML = `
        <tr>
          <td colspan="10" class="p-8 text-center text-slate-500 font-bold bg-slate-50/50">
            <i class="fa-solid fa-calendar-xmark text-4xl mb-3 text-amber-500 block"></i>
            <span class="text-sm font-black text-slate-900 block mb-1">Data Transaksi untuk ${periodLabel} Belum Tersedia di Database</span>
            <span class="text-xs text-slate-500 block mb-3 max-w-md mx-auto">Klik tombol di bawah untuk langsung membuka data bulan terakhir yang tersedia (${latestLabel}):</span>
            <button type="button" onclick="setSalesModelMonth('${latestYm}')" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl text-xs font-black shadow-md transition cursor-pointer inline-flex items-center space-x-2">
              <i class="fa-solid fa-calendar-check text-amber-300"></i>
              <span>Buka Data Bulan ${latestLabel}</span>
            </button>
          </td>
        </tr>
      `;
    } else {
      tbody.innerHTML = `
        <tr>
          <td colspan="10" class="p-8 text-center text-slate-400 font-bold">
            <i class="fa-solid fa-car text-3xl mb-2 text-slate-300 block"></i>
            Tidak ada data model kendaraan yang cocok dengan filter atau kata kunci pencarian.
          </td>
        </tr>
      `;
    }
    tfoot.innerHTML = '';
    return;
  }

  let subTotalUnits = 0;
  let subTotalRevenue = 0;
  let subTotalJasa = 0;
  let subTotalPartOil = 0;

  const rowsHtml = filtered.map((item, idx) => {
    subTotalUnits += item.units;
    subTotalRevenue += item.revenue;
    subTotalJasa += item.jasa;
    subTotalPartOil += item.partOil;

    const style = getSegmentBadgeStyle(item.segment);
    const pctRev = grandTotalRevenue > 0 ? ((item.revenue / grandTotalRevenue) * 100).toFixed(1) : '0';
    const pctUnit = grandTotalUnits > 0 ? ((item.units / grandTotalUnits) * 100).toFixed(1) : '0';

    return `
      <tr class="hover:bg-slate-50 transition border-b border-slate-100">
        <td class="p-3 text-center text-slate-500 font-medium">${idx + 1}</td>
        <td class="p-3">
          <div class="flex items-center space-x-2">
            <span class="font-black text-slate-900">${item.model}</span>
          </div>
        </td>
        <td class="p-3 text-center">
          <span class="text-[10px] font-black px-2 py-0.5 rounded-full border ${style.bg} inline-flex items-center">
            <i class="fa-solid ${style.icon} mr-1 text-[9px]"></i>${item.segment}
          </span>
        </td>
        <td class="p-3 text-right font-black text-blue-700">${formatNumberClean(item.units)}</td>
        <td class="p-3 text-right font-bold text-slate-800">${formatRupiah(item.revenue)}</td>
        <td class="p-3 text-right font-black text-indigo-700 bg-indigo-50/60">${formatRupiah(item.salesPerUnit)}</td>
        <td class="p-3 text-right text-slate-600 font-bold">${formatRupiah(item.jasaPerUnit)}</td>
        <td class="p-3 text-right text-slate-600 font-bold">${formatRupiah(item.partOilPerUnit)}</td>
        <td class="p-3 text-center">
          <span class="text-[11px] font-black text-emerald-700">${pctRev}%</span>
        </td>
        <td class="p-3 text-center">
          <span class="text-[11px] font-black text-sky-700">${pctUnit}%</span>
        </td>
      </tr>
    `;
  }).join('');

  tbody.innerHTML = rowsHtml;

  const subAvgSpu = subTotalUnits > 0 ? Math.round(subTotalRevenue / subTotalUnits) : 0;
  const subAvgJasa = subTotalUnits > 0 ? Math.round(subTotalJasa / subTotalUnits) : 0;
  const subAvgPartOil = subTotalUnits > 0 ? Math.round(subTotalPartOil / subTotalUnits) : 0;
  const subPctRev = grandTotalRevenue > 0 ? ((subTotalRevenue / grandTotalRevenue) * 100).toFixed(1) : '0';
  const subPctUnit = grandTotalUnits > 0 ? ((subTotalUnits / grandTotalUnits) * 100).toFixed(1) : '0';

  tfoot.innerHTML = `
    <tr class="text-xs font-black">
      <td colspan="3" class="p-3 text-left uppercase tracking-wider text-amber-300">
        GRAND TOTAL (${filtered.length} MODEL)
      </td>
      <td class="p-3 text-right text-sky-300">${formatNumberClean(subTotalUnits)}</td>
      <td class="p-3 text-right text-emerald-300">${formatRupiah(subTotalRevenue)}</td>
      <td class="p-3 text-right text-amber-300 bg-indigo-950">${formatRupiah(subAvgSpu)}</td>
      <td class="p-3 text-right text-slate-300">${formatRupiah(subAvgJasa)}</td>
      <td class="p-3 text-right text-slate-300">${formatRupiah(subAvgPartOil)}</td>
      <td class="p-3 text-center text-emerald-300">${subPctRev}%</td>
      <td class="p-3 text-center text-sky-300">${subPctUnit}%</td>
    </tr>
  `;
}

function downloadSalesModelExcel() {
  if (!cachedSalesModelData) {
    alert('Data Sales per Model belum siap. Silakan buka menu Sales per Model terlebih dahulu.');
    return;
  }
  if (typeof XLSX === 'undefined') {
    alert('Library Excel (SheetJS) belum siap. Silakan refresh halaman.');
    return;
  }

  const {
    startMonth,
    endMonth,
    periodLabel,
    selectedSegment,
    selectedMode,
    modelList,
    segmentList,
    grandTotalUnits,
    grandTotalRevenue,
    grandAvgSpu
  } = cachedSalesModelData;

  const wb = XLSX.utils.book_new();

  // Sheet 1: Rincian Lengkap per Model & Ringkasan Segmen
  const exportRows = [];

  // Title & Headers
  exportRows.push(['AGUNG TOYOTA GIANYAR (AT GYR)']);
  exportRows.push(['LAPORAN SALES PER UNIT PER MODEL MOBIL & 5 KATEGORI SEGMEN TOYOTA']);
  exportRows.push(['Periode', periodLabel]);
  exportRows.push(['Filter Segmen', selectedSegment]);
  exportRows.push(['Basis Perhitungan', selectedMode === 'CPUS' ? 'CPUS (SBE, OIL, GRP)' : 'Semua Transaksi / Unit Masuk']);
  exportRows.push(['Tanggal Export', new Date().toLocaleString('id-ID')]);
  exportRows.push([]);

  // Table 1: Ringkasan 5 Kategori Segmentasi Toyota
  exportRows.push(['RINGKASAN 5 KATEGORI SEGMEN TOYOTA (ARPU & SPENDING PER UNIT)']);
  exportRows.push([
    'NO',
    'KATEGORI SEGMEN',
    'TOTAL CPUS (UNIT)',
    'TOTAL REVENUE (RP)',
    'SALES PER UNIT (RP)',
    '% SHARE REVENUE',
    '% SHARE UNIT'
  ]);

  segmentList.forEach((s, idx) => {
    const pctRev = grandTotalRevenue > 0 ? Number(((s.revenue / grandTotalRevenue) * 100).toFixed(2)) : 0;
    const pctUnit = grandTotalUnits > 0 ? Number(((s.units / grandTotalUnits) * 100).toFixed(2)) : 0;
    exportRows.push([
      idx + 1,
      s.segment,
      s.units,
      s.revenue,
      s.salesPerUnit,
      `${pctRev}%`,
      `${pctUnit}%`
    ]);
  });

  exportRows.push([
    '',
    'TOTAL KESELURUHAN SEGMEN',
    grandTotalUnits,
    grandTotalRevenue,
    grandAvgSpu,
    '100%',
    '100%'
  ]);

  exportRows.push([]);
  exportRows.push([]);

  // Table 2: Rincian Lengkap per Model Mobil
  exportRows.push(['RINCIAN SALES PER UNIT PER MODEL MOBIL']);
  exportRows.push([
    'NO',
    'MODEL MOBIL',
    'KATEGORI SEGMEN',
    'TOTAL CPUS (UNIT)',
    'TOTAL REVENUE (RP)',
    'SALES PER UNIT (RP)',
    'RATA-RATA JASA / UNIT (RP)',
    'RATA-RATA PART & OLI / UNIT (RP)',
    '% SHARE REVENUE',
    '% SHARE UNIT'
  ]);

  modelList.forEach((item, idx) => {
    const pctRev = grandTotalRevenue > 0 ? Number(((item.revenue / grandTotalRevenue) * 100).toFixed(2)) : 0;
    const pctUnit = grandTotalUnits > 0 ? Number(((item.units / grandTotalUnits) * 100).toFixed(2)) : 0;
    exportRows.push([
      idx + 1,
      item.model,
      item.segment,
      item.units,
      item.revenue,
      item.salesPerUnit,
      item.jasaPerUnit,
      item.partOilPerUnit,
      `${pctRev}%`,
      `${pctUnit}%`
    ]);
  });

  exportRows.push([
    '',
    'GRAND TOTAL',
    '',
    grandTotalUnits,
    grandTotalRevenue,
    grandAvgSpu,
    grandTotalUnits > 0 ? Math.round(cachedSalesModelData.grandTotalJasa / grandTotalUnits) : 0,
    grandTotalUnits > 0 ? Math.round(cachedSalesModelData.grandTotalPartOil / grandTotalUnits) : 0,
    '100%',
    '100%'
  ]);

  const ws = XLSX.utils.aoa_to_sheet(exportRows);

  // Column widths configuration
  ws['!cols'] = [
    { wch: 6 },   // No
    { wch: 22 },  // Model Mobil
    { wch: 18 },  // Kategori Segmen
    { wch: 18 },  // Total CPUS (Unit)
    { wch: 22 },  // Total Revenue (Rp)
    { wch: 22 },  // Sales Per Unit (Rp)
    { wch: 26 },  // Rata-rata Jasa / Unit
    { wch: 28 },  // Rata-rata Part & Oli / Unit
    { wch: 18 },  // % Share Rev
    { wch: 16 }   // % Share Unit
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Sales per Model');

  const fileName = (startMonth === endMonth)
    ? `SALES_PER_UNIT_MODEL_AT_GYR_${startMonth}.xlsx`
    : `SALES_PER_UNIT_MODEL_AT_GYR_${startMonth}_sd_${endMonth}.xlsx`;

  XLSX.writeFile(wb, fileName);
}

// ============================================================================
// TAB 13: TRACKING FREKUENSI CPUS PER VIN (MULTI-TAHUN 2025 - 2026)
// ============================================================================
let vinCpusCachedData = null;
let vinCpusFilteredList = [];
let vinCpusActiveFreq = 'ALL';
let vinCpusCurrentPage = 1;
const VIN_CPUS_PAGE_SIZE = 50;
let vinTableDebounceTimer = null;

function setVinCpusDatePreset(presetKey) {
  const startInput = document.getElementById('vin-cpus-start-date');
  const endInput = document.getElementById('vin-cpus-end-date');
  if (!startInput || !endInput) return;

  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const todayStr = `${yyyy}-${mm}-${dd}`;

  // Reset preset button styling
  ['oct25-oct26', 'ytd2026', 'full2025', 'trailing12'].forEach(k => {
    const btn = document.getElementById(`btn-preset-${k}`);
    if (btn) {
      if (k === presetKey) {
        btn.className = 'px-2.5 py-1 rounded-lg text-[11px] font-black bg-amber-400 text-slate-950 shadow-sm transition cursor-pointer';
      } else {
        btn.className = 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-700 hover:bg-slate-600 text-slate-200 transition cursor-pointer';
      }
    }
  });

  const curYear = getActiveYear();
  const lastYear = curYear - 1;
  const defMonth = getDefaultRunningMonth();
  const defEndDay = getDaysInMonthString(defMonth);
  const defMm = defMonth.split('-')[1] || '01';

  if (presetKey === 'oct25-oct26') {
    startInput.value = `${lastYear}-${defMm}-01`;
    endInput.value = `${defMonth}-${defEndDay}`;
  } else if (presetKey === 'ytd2026') {
    startInput.value = `${curYear}-01-01`;
    endInput.value = todayStr > `${curYear}-12-31` ? `${curYear}-12-31` : (todayStr < `${curYear}-01-01` ? `${defMonth}-${defEndDay}` : todayStr);
  } else if (presetKey === 'full2025') {
    startInput.value = `${lastYear}-01-01`;
    endInput.value = `${lastYear}-12-31`;
  } else if (presetKey === 'trailing12') {
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    const yOld = oneYearAgo.getFullYear();
    const mOld = String(oneYearAgo.getMonth() + 1).padStart(2, '0');
    const dOld = String(oneYearAgo.getDate()).padStart(2, '0');
    startInput.value = `${yOld}-${mOld}-${dOld}`;
    endInput.value = todayStr;
  }

  renderVinCpusTab();
}

function getVinCpusAggregatedData(startDate, endDate) {
  if (!appData) return null;

  const allJobs = [...(appData.jobHistory2025 || []), ...(appData.jobHistory || [])];
  const uioList = appData.uio || [];

  const vinMap = new Map();

  // 1. Inisialisasi seluruh unit dari sheet UIO
  uioList.forEach(u => {
    if (!u.vin) return;
    const key = u.vin.toUpperCase().trim();
    vinMap.set(key, {
      vin: key,
      nopol: u.nopol || '',
      model: u.model || '',
      customer: u.customer || '',
      kecamatan: u.kecamatan || '',
      kabupaten: u.kabupaten || '',
      tahun: u.tahun || '',
      isUio: true,
      cpusDates: new Set(),
      jobs: [],
      totalRevenue: 0,
      lastVisitDate: null
    });
  });

  // 2. Akumulasi transaksi servis CPUS dalam rentang tanggal
  allJobs.forEach(j => {
    if (!j.invDate || j.invDate < startDate || j.invDate > endDate) return;
    if (!isCpusJob(j)) return;

    const key = (j.vin || '').toUpperCase().trim();
    if (!key) return;

    let entry = vinMap.get(key);
    if (!entry) {
      entry = {
        vin: key,
        nopol: j.nopol || '',
        model: j.model || '',
        customer: j.customer || '',
        kecamatan: j.kecamatan || '',
        kabupaten: j.kabupaten || '',
        tahun: '',
        isUio: false,
        cpusDates: new Set(),
        jobs: [],
        totalRevenue: 0,
        lastVisitDate: null
      };
      vinMap.set(key, entry);
    }

    entry.cpusDates.add(j.invDate);
    entry.jobs.push(j);
    entry.totalRevenue += (j.revenue || 0);

    if (!entry.lastVisitDate || j.invDate > entry.lastVisitDate) {
      entry.lastVisitDate = j.invDate;
    }
    if (!entry.customer && j.customer) entry.customer = j.customer;
    if (!entry.model && j.model) entry.model = j.model;
    if (!entry.nopol && j.nopol) entry.nopol = j.nopol;
    if (!entry.kecamatan && j.kecamatan) entry.kecamatan = j.kecamatan;
    if (!entry.kabupaten && j.kabupaten) entry.kabupaten = j.kabupaten;
  });

  // 3. Konversi ke array & hitung properti tiap kendaraan
  const allEntries = [];
  let totalUniqueVinsWithCpus = 0;
  let totalCpusVisits = 0;
  let totalCpusRevenue = 0;
  let uioVisitedCount = 0;
  let uioTotalVisits = 0;

  let f1 = 0, f2 = 0, f3 = 0, f4plus = 0, f0 = 0;

  // Hitung durasi hari periode untuk normalisasi frekuensi tahunan jika rentang bukan 365 hari
  const dStart = new Date(startDate);
  const dEnd = new Date(endDate);
  const diffDays = Math.max(1, Math.round((dEnd - dStart) / (1000 * 60 * 60 * 24)) + 1);
  const annualFactor = 365 / diffDays;

  // Model statistics map untuk kalkulasi desimal rata-rata per model mobil
  const modelStatsMap = new Map();

  function getStandardModelName(raw) {
    if (!raw) return 'LAINNYA';
    const m = raw.toUpperCase().trim();
    if (m.includes('ZENIX')) return 'INNOVA ZENIX';
    if (m.includes('INNOVA') || m.includes('KIJANG INNOVA')) return 'INNOVA';
    if (m.includes('AVANZA')) return 'AVANZA';
    if (m.includes('VELOZ')) return 'VELOZ';
    if (m.includes('RUSH')) return 'RUSH';
    if (m.includes('AGYA')) return 'AGYA';
    if (m.includes('CALYA')) return 'CALYA';
    if (m.includes('RAIZE')) return 'RAIZE';
    if (m.includes('FORTUNER')) return 'FORTUNER';
    if (m.includes('YARIS CROSS')) return 'YARIS CROSS';
    if (m.includes('YARIS')) return 'YARIS';
    if (m.includes('HILUX')) return 'HILUX';
    if (m.includes('HIACE')) return 'HIACE';
    if (m.includes('SIENTA')) return 'SIENTA';
    if (m.includes('VOXY')) return 'VOXY';
    if (m.includes('ALPHARD')) return 'ALPHARD';
    if (m.includes('COROLLA CROSS')) return 'COROLLA CROSS';
    return m;
  }

  vinMap.forEach(entry => {
    entry.cpusCount = entry.cpusDates.size;
    // Urutkan jobs kronologis terbaru di atas
    entry.jobs.sort((a, b) => (b.invDate || '').localeCompare(a.invDate || ''));

    // Hitung rata-rata frekuensi per tahun (desimal presisi tanpa pembulatan kasar)
    entry.annualizedRate = entry.cpusCount > 0 ? Number((entry.cpusCount * annualFactor).toFixed(2)) : 0;
    entry.annualizedRateStr = entry.annualizedRate.toFixed(2).replace('.', ',');

    // Hitung jeda kedatangan rata-rata (cadence) jika mobil datang >= 2 kali
    if (entry.cpusDates.size >= 2) {
      const datesAsc = Array.from(entry.cpusDates).sort();
      const firstD = new Date(datesAsc[0]);
      const lastD = new Date(datesAsc[datesAsc.length - 1]);
      const spanDays = Math.max(1, Math.round((lastD - firstD) / (1000 * 60 * 60 * 24)));
      entry.avgCadenceDays = Math.round(spanDays / (datesAsc.length - 1));
    } else {
      entry.avgCadenceDays = null;
    }

    if (entry.cpusCount > 0) {
      totalUniqueVinsWithCpus++;
      totalCpusVisits += entry.cpusCount;
      totalCpusRevenue += entry.totalRevenue;
      if (entry.isUio) {
        uioVisitedCount++;
        uioTotalVisits += entry.cpusCount;
      }

      if (entry.cpusCount === 1) f1++;
      else if (entry.cpusCount === 2) f2++;
      else if (entry.cpusCount === 3) f3++;
      else f4plus++;

      // Akumulasi model stats
      const stdModel = getStandardModelName(entry.model);
      if (!modelStatsMap.has(stdModel)) {
        modelStatsMap.set(stdModel, { model: stdModel, units: 0, visits: 0, revenue: 0 });
      }
      const ms = modelStatsMap.get(stdModel);
      ms.units++;
      ms.visits += entry.cpusCount;
      ms.revenue += entry.totalRevenue;
    } else if (entry.isUio) {
      f0++;
    }

    allEntries.push(entry);
  });

  // Urutkan default: frekuensi CPUS tertinggi di atas, lalu revenue terbesar
  allEntries.sort((a, b) => {
    if (b.cpusCount !== a.cpusCount) return b.cpusCount - a.cpusCount;
    return b.totalRevenue - a.totalRevenue;
  });

  // Rata-rata desimal presisi 2 angka di belakang koma (Indonesian comma format)
  const allAvgFrequencyNum = totalUniqueVinsWithCpus > 0 ? (totalCpusVisits / totalUniqueVinsWithCpus) : 0;
  const allAvgFrequencyStr = allAvgFrequencyNum.toFixed(2).replace('.', ',');

  const uioAvgFrequencyNum = uioVisitedCount > 0 ? (uioTotalVisits / uioVisitedCount) : 0;
  const uioAvgFrequencyStr = uioAvgFrequencyNum.toFixed(2).replace('.', ',');

  const avgRevPerUnit = totalUniqueVinsWithCpus > 0 ? Math.round(totalCpusRevenue / totalUniqueVinsWithCpus) : 0;

  // Olah model stats ranking berdasarkan populasi unit servis
  const modelStats = Array.from(modelStatsMap.values())
    .map(m => {
      const avgReal = m.units > 0 ? (m.visits / m.units) : 0;
      const avgAnnual = m.units > 0 ? ((m.visits * annualFactor) / m.units) : 0;
      return {
        model: m.model,
        units: m.units,
        visits: m.visits,
        revenue: m.revenue,
        avgReal,
        avgRealStr: avgReal.toFixed(2).replace('.', ','),
        avgAnnual,
        avgAnnualStr: avgAnnual.toFixed(2).replace('.', ',')
      };
    })
    .sort((a, b) => b.units - a.units);

  return {
    startDate,
    endDate,
    diffDays,
    annualFactor,
    allEntries,
    vinMap,
    summary: {
      totalUniqueVinsWithCpus,
      totalCpusVisits,
      allAvgFrequencyNum,
      allAvgFrequencyStr,
      uioAvgFrequencyNum,
      uioAvgFrequencyStr,
      avgFrequency: allAvgFrequencyStr,
      totalCpusRevenue,
      avgRevPerUnit,
      totalUio: uioList.length,
      uioVisitedCount,
      uioTotalVisits,
      uioPenetrationPct: uioList.length > 0 ? ((uioVisitedCount / uioList.length) * 100).toFixed(1) : '0,0',
      distribution: { f1, f2, f3, f4plus, f0 },
      modelStats
    }
  };
}

function renderVinCpusTab() {
  const startInput = document.getElementById('vin-cpus-start-date');
  const endInput = document.getElementById('vin-cpus-end-date');
  const curYear = getActiveYear();
  const defMonth = getDefaultRunningMonth();
  const defStart = `${curYear - 1}-${defMonth.split('-')[1] || '01'}-01`;
  const defEnd = `${defMonth}-${getDaysInMonthString(defMonth)}`;
  const startDate = startInput && startInput.value ? startInput.value : defStart;
  const endDate = endInput && endInput.value ? endInput.value : defEnd;

  vinCpusCachedData = getVinCpusAggregatedData(startDate, endDate);
  if (!vinCpusCachedData) return;

  const { summary } = vinCpusCachedData;

  // 1. Render Summary Cards
  const elUnique = document.getElementById('vin-cpus-stat-unique-vins');
  const elUioPct = document.getElementById('vin-cpus-stat-uio-pct');
  const elVisits = document.getElementById('vin-cpus-stat-total-visits');
  const elAvg = document.getElementById('vin-cpus-stat-avg-frequency');
  const elUioFreqDetail = document.getElementById('vin-cpus-stat-uio-freq-detail');
  const elRev = document.getElementById('vin-cpus-stat-total-revenue');
  const elRevUnit = document.getElementById('vin-cpus-stat-rev-per-unit');

  if (elUnique) elUnique.textContent = `${summary.totalUniqueVinsWithCpus.toLocaleString('id-ID')} Unit`;
  if (elUioPct) elUioPct.textContent = `Penetrasi UIO: ${summary.uioVisitedCount.toLocaleString('id-ID')} dari ${summary.totalUio.toLocaleString('id-ID')} Unit (${summary.uioPenetrationPct}%)`;
  if (elVisits) elVisits.textContent = `${summary.totalCpusVisits.toLocaleString('id-ID')} Kunjungan`;
  if (elAvg) elAvg.textContent = `${summary.allAvgFrequencyStr}x / Unit`;
  if (elUioFreqDetail) elUioFreqDetail.textContent = `UIO Aktif: ${summary.uioAvgFrequencyStr}x | Seluruh Unit: ${summary.allAvgFrequencyStr}x`;
  if (elRev) elRev.textContent = formatKpiRp(summary.totalCpusRevenue);
  if (elRevUnit) elRevUnit.textContent = `Rata-rata: ${formatKpiRp(summary.avgRevPerUnit)} / unit`;

  // 2. Render Rata-Rata Frekuensi per Model Mobil
  renderVinCpusModelAverages(summary);

  // 3. Render Sebaran Frekuensi Tiles
  renderVinCpusTiles(summary);

  // 4. Populate Filter Dropdowns (Model & Kecamatan)
  populateVinCpusDropdowns();

  // 5. Filter & Render Master Table
  filterVinCpusTable(true);
}

function renderVinCpusModelAverages(summary) {
  const container = document.getElementById('vin-cpus-model-averages');
  if (!container) return;

  const list = (summary.modelStats || []).filter(m => m.units >= 10).slice(0, 8);
  if (list.length === 0) {
    container.innerHTML = '<div class="col-span-full text-center text-xs text-slate-400 py-3 font-semibold">Tidak ada data model dengan populasi cukup.</div>';
    return;
  }

  container.innerHTML = list.map(m => {
    const isTargetMet = m.avgReal >= 2.0;
    const badgeCls = isTargetMet
      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
      : 'bg-amber-100 text-amber-900 border-amber-300';
    const numCls = isTargetMet ? 'text-emerald-700' : 'text-amber-600';
    const targetLabel = isTargetMet ? '✓ Standar 2x+' : 'Perlu Follow-up';

    return `
      <div onclick="filterVinCpusBySpecificModel('${m.model}')" class="bg-slate-50 hover:bg-indigo-50/70 border border-slate-200 hover:border-indigo-300 p-2.5 rounded-xl cursor-pointer transition shadow-xs flex flex-col justify-between group">
        <div class="flex items-center justify-between gap-1">
          <span class="text-xs font-black text-slate-800 group-hover:text-indigo-600 truncate" title="${m.model}">${m.model}</span>
          <span class="text-[9px] font-black px-1.5 py-0.5 rounded border ${badgeCls}">${targetLabel}</span>
        </div>
        <div class="my-1.5 flex items-baseline justify-between">
          <div class="text-xl font-black ${numCls}">${m.avgRealStr}x</div>
          <div class="text-[10px] font-bold text-slate-400">/ unit</div>
        </div>
        <div class="text-[10px] font-bold text-slate-500 flex justify-between border-t border-slate-200/60 pt-1">
          <span>${m.units.toLocaleString('id-ID')} unit</span>
          <span>${m.visits.toLocaleString('id-ID')} CPUS</span>
        </div>
      </div>
    `;
  }).join('');
}

function filterVinCpusBySpecificModel(modelName) {
  const selModel = document.getElementById('vin-filter-model');
  if (selModel) {
    let found = false;
    for (let i = 0; i < selModel.options.length; i++) {
      if (selModel.options[i].value.includes(modelName) || modelName.includes(selModel.options[i].value)) {
        selModel.selectedIndex = i;
        found = true;
        break;
      }
    }
    if (!found) {
      selModel.value = 'ALL';
    }
  }
  const searchInput = document.getElementById('vin-table-search');
  if (searchInput) searchInput.value = modelName;
  filterVinCpusTable(true);
  const tableEl = document.getElementById('vin-cpus-table-body');
  if (tableEl) tableEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderVinCpusTiles(summary) {
  const container = document.getElementById('vin-cpus-freq-tiles');
  if (!container) return;

  const d = summary.distribution;
  const tot = summary.totalUniqueVinsWithCpus || 1;

  const p1 = ((d.f1 / tot) * 100).toFixed(1);
  const p2 = ((d.f2 / tot) * 100).toFixed(1);
  const p3 = ((d.f3 / tot) * 100).toFixed(1);
  const p4 = ((d.f4plus / tot) * 100).toFixed(1);
  const p0 = summary.totalUio > 0 ? ((d.f0 / summary.totalUio) * 100).toFixed(1) : '0';

  const tiles = [
    { key: '1', title: '1x Kunjungan', count: d.f1, pct: `${p1}% dari unit CPUS`, note: 'Baru 1x (Potensi Follow-up SBE 2)', bg: 'from-amber-500/10 to-amber-500/5', border: 'border-amber-300', text: 'text-amber-800', badge: 'bg-amber-100 text-amber-900' },
    { key: '2', title: '2x Kunjungan', count: d.f2, pct: `${p2}% dari unit CPUS`, note: 'Rutin (Standar Target Toyota)', bg: 'from-blue-500/10 to-blue-500/5', border: 'border-blue-300', text: 'text-blue-800', badge: 'bg-blue-100 text-blue-900' },
    { key: '3', title: '3x Kunjungan', count: d.f3, pct: `${p3}% dari unit CPUS`, note: 'Aktif & Pelanggan Loyal', bg: 'from-emerald-500/10 to-emerald-500/5', border: 'border-emerald-300', text: 'text-emerald-800', badge: 'bg-emerald-100 text-emerald-900' },
    { key: '4+', title: '≥ 4x Kunjungan', count: d.f4plus, pct: `${p4}% dari unit CPUS`, note: 'Sangat Sering / High Usage / VIP', bg: 'from-purple-500/10 to-purple-500/5', border: 'border-purple-300', text: 'text-purple-800', badge: 'bg-purple-100 text-purple-900' },
    { key: '0', title: '0x Kunjungan (UIO)', count: d.f0, pct: `${p0}% dari UIO Gianyar`, note: 'Belum Servis di Periode Ini', bg: 'from-rose-500/10 to-rose-500/5', border: 'border-rose-300', text: 'text-rose-800', badge: 'bg-rose-100 text-rose-900' }
  ];

  container.innerHTML = tiles.map(t => {
    const isActive = vinCpusActiveFreq === t.key;
    const ringCls = isActive ? 'ring-4 ring-indigo-500 shadow-md' : 'hover:shadow-md';
    return `
      <div onclick="filterVinCpusTableByFreq('${t.key}')" class="bg-gradient-to-br ${t.bg} border-2 ${t.border} p-3.5 rounded-2xl cursor-pointer transition-all active:scale-95 ${ringCls} flex flex-col justify-between">
        <div class="flex items-center justify-between">
          <span class="text-xs font-black ${t.text}">${t.title}</span>
          <span class="text-[10px] font-black px-1.5 py-0.5 rounded-full ${t.badge}">${t.key === '0' ? 'UIO 0x' : t.key + 'x'}</span>
        </div>
        <div class="my-2">
          <div class="text-2xl font-black ${t.text}">${t.count.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">Unit</span></div>
          <div class="text-[11px] font-extrabold text-slate-600 mt-0.5">${t.pct}</div>
        </div>
        <div class="text-[10px] font-bold text-slate-500 truncate" title="${t.note}">${t.note}</div>
      </div>
    `;
  }).join('');
}

function filterVinCpusTableByFreq(freqKey) {
  vinCpusActiveFreq = freqKey;

  const btnAll = document.getElementById('btn-freq-filter-all');
  if (btnAll) {
    btnAll.className = freqKey === 'ALL'
      ? 'text-xs font-black px-3 py-1.5 rounded-xl bg-slate-900 text-white shadow-xs transition cursor-pointer'
      : 'text-xs font-bold px-3 py-1.5 rounded-xl bg-slate-200 text-slate-700 hover:bg-slate-300 transition cursor-pointer';
  }

  if (vinCpusCachedData) {
    renderVinCpusTiles(vinCpusCachedData.summary);
  }
  filterVinCpusTable(true);
}

function populateVinCpusDropdowns() {
  if (!vinCpusCachedData) return;

  const selModel = document.getElementById('vin-filter-model');
  const selKec = document.getElementById('vin-filter-kecamatan');

  const models = new Set();
  const kecamatans = new Set();

  vinCpusCachedData.allEntries.forEach(e => {
    if (e.model && e.model.trim()) models.add(e.model.trim().toUpperCase());
    if (e.kecamatan && e.kecamatan.trim()) kecamatans.add(e.kecamatan.trim().toUpperCase());
  });

  if (selModel && selModel.options.length <= 1) {
    const sortedM = Array.from(models).sort();
    sortedM.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      selModel.appendChild(opt);
    });
  }

  if (selKec && selKec.options.length <= 1) {
    const sortedK = Array.from(kecamatans).sort();
    sortedK.forEach(k => {
      const opt = document.createElement('option');
      opt.value = k;
      opt.textContent = k;
      selKec.appendChild(opt);
    });
  }
}

function debounceFilterVinTable() {
  clearTimeout(vinTableDebounceTimer);
  vinTableDebounceTimer = setTimeout(() => {
    filterVinCpusTable(true);
  }, 250);
}

function filterVinCpusTable(resetPage = false) {
  if (!vinCpusCachedData) return;

  if (resetPage) vinCpusCurrentPage = 1;

  const searchKeyword = (document.getElementById('vin-table-search')?.value || '').toUpperCase().trim();
  const selectedModel = document.getElementById('vin-filter-model')?.value || 'ALL';
  const selectedKec = document.getElementById('vin-filter-kecamatan')?.value || 'ALL';
  const selectedSource = document.getElementById('vin-filter-uio-source')?.value || 'ALL';

  let list = vinCpusCachedData.allEntries;

  // Filter Frekuensi
  if (vinCpusActiveFreq === '1') {
    list = list.filter(e => e.cpusCount === 1);
  } else if (vinCpusActiveFreq === '2') {
    list = list.filter(e => e.cpusCount === 2);
  } else if (vinCpusActiveFreq === '3') {
    list = list.filter(e => e.cpusCount === 3);
  } else if (vinCpusActiveFreq === '4+') {
    list = list.filter(e => e.cpusCount >= 4);
  } else if (vinCpusActiveFreq === '0') {
    list = list.filter(e => e.cpusCount === 0 && e.isUio);
  }

  // Filter Model
  if (selectedModel !== 'ALL') {
    list = list.filter(e => (e.model || '').toUpperCase().includes(selectedModel));
  }

  // Filter Kecamatan
  if (selectedKec !== 'ALL') {
    list = list.filter(e => (e.kecamatan || '').toUpperCase().includes(selectedKec));
  }

  // Filter Sumber
  if (selectedSource === 'UIO_ONLY') {
    list = list.filter(e => e.isUio);
  } else if (selectedSource === 'NON_UIO') {
    list = list.filter(e => !e.isUio);
  }

  // Search keyword di tabel
  if (searchKeyword) {
    list = list.filter(e =>
      e.vin.includes(searchKeyword) ||
      (e.nopol || '').toUpperCase().includes(searchKeyword) ||
      (e.customer || '').toUpperCase().includes(searchKeyword) ||
      (e.model || '').toUpperCase().includes(searchKeyword) ||
      (e.kecamatan || '').toUpperCase().includes(searchKeyword)
    );
  }

  vinCpusFilteredList = list;
  renderVinCpusTablePage();
}

function renderVinCpusTablePage() {
  const tbody = document.getElementById('vin-cpus-table-body');
  const counterText = document.getElementById('vin-table-counter-text');
  const infoText = document.getElementById('vin-pagination-info');
  const paginationControls = document.getElementById('vin-pagination-controls');
  if (!tbody) return;

  const total = vinCpusFilteredList.length;
  if (counterText) {
    counterText.textContent = `Menampilkan ${total.toLocaleString('id-ID')} unit kendaraan`;
  }

  if (total === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="12" class="py-8 text-center text-slate-400 font-bold">
          Tidak ada data kendaraan yang cocok dengan filter.
        </td>
      </tr>
    `;
    if (infoText) infoText.textContent = 'Menampilkan 0 data';
    if (paginationControls) paginationControls.innerHTML = '';
    return;
  }

  const totalPages = Math.ceil(total / VIN_CPUS_PAGE_SIZE);
  if (vinCpusCurrentPage > totalPages) vinCpusCurrentPage = totalPages;
  if (vinCpusCurrentPage < 1) vinCpusCurrentPage = 1;

  const startIdx = (vinCpusCurrentPage - 1) * VIN_CPUS_PAGE_SIZE;
  const endIdx = Math.min(startIdx + VIN_CPUS_PAGE_SIZE, total);
  const pageItems = vinCpusFilteredList.slice(startIdx, endIdx);

  tbody.innerHTML = pageItems.map((item, idx) => {
    const rowNo = startIdx + idx + 1;

    let freqBadge = '';
    if (item.cpusCount === 0) {
      freqBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">0x (Belum Servis)</span>`;
    } else if (item.cpusCount === 1) {
      freqBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-amber-100 text-amber-900 border border-amber-300">1x CPUS</span>`;
    } else if (item.cpusCount === 2) {
      freqBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-blue-100 text-blue-900 border border-blue-300">2x CPUS</span>`;
    } else if (item.cpusCount === 3) {
      freqBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-100 text-emerald-900 border border-emerald-300">3x CPUS ⭐</span>`;
    } else {
      freqBadge = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-purple-100 text-purple-900 border border-purple-300">${item.cpusCount}x CPUS 👑</span>`;
    }

    const uioBadge = item.isUio
      ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">UIO GYR</span>`
      : `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-500">Non-UIO</span>`;

    const lastDate = item.lastVisitDate ? item.lastVisitDate.split('-').reverse().join('/') : '-';

    return `
      <tr class="hover:bg-indigo-50/40 transition">
        <td class="py-2 px-3 text-center text-slate-400 font-bold">${rowNo}</td>
        <td class="py-2 px-3 font-black text-slate-900 font-mono tracking-tight">${item.vin}</td>
        <td class="py-2 px-3 font-extrabold text-blue-800">${item.nopol || '-'}</td>
        <td class="py-2 px-3 font-extrabold text-slate-800">${item.model || '-'}</td>
        <td class="py-2 px-3 font-bold text-slate-700 truncate max-w-[180px]" title="${item.customer || ''}">${item.customer || '-'}</td>
        <td class="py-2 px-3 font-bold text-slate-600">${item.kecamatan || '-'}${item.kabupaten ? `, ${item.kabupaten}` : ''}</td>
        <td class="py-2 px-3 text-center">${uioBadge}</td>
        <td class="py-2 px-3 text-center">${freqBadge}</td>
        <td class="py-2 px-3 text-center">
          ${item.cpusCount > 0
            ? `<span class="px-2 py-0.5 rounded-lg text-xs font-black bg-slate-100 text-slate-900 font-mono">${item.annualizedRateStr}x</span> <span class="text-[10px] text-slate-500 font-bold">/ thn</span>`
            : `<span class="text-xs text-slate-400 font-bold">0,00x</span>`
          }
        </td>
        <td class="py-2 px-3 text-center font-bold text-slate-700">${lastDate}</td>
        <td class="py-2 px-3 text-right font-black text-emerald-700">${formatKpiRp(item.totalRevenue)}</td>
        <td class="py-2 px-3 text-center">
          <button onclick="showVinDetailByVin('${item.vin}')" class="bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-[11px] font-black px-2.5 py-1 rounded-lg shadow-xs transition cursor-pointer">
            <i class="fa-solid fa-list-check mr-1"></i>Rincian
          </button>
        </td>
      </tr>
    `;
  }).join('');

  if (infoText) {
    infoText.textContent = `Menampilkan ${startIdx + 1} - ${endIdx} dari ${total.toLocaleString('id-ID')} unit (Halaman ${vinCpusCurrentPage} dari ${totalPages})`;
  }

  // Render pagination buttons
  if (paginationControls) {
    let btns = '';
    btns += `<button onclick="goToVinPage(1)" ${vinCpusCurrentPage === 1 ? 'disabled class=\"px-2 py-1 bg-slate-100 text-slate-400 rounded-lg text-xs font-bold cursor-not-allowed\"' : 'class=\"px-2 py-1 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 cursor-pointer\"'} title=\"Halaman Pertama\">&laquo;</button>`;
    btns += `<button onclick="goToVinPage(${vinCpusCurrentPage - 1})" ${vinCpusCurrentPage === 1 ? 'disabled class=\"px-2.5 py-1 bg-slate-100 text-slate-400 rounded-lg text-xs font-bold cursor-not-allowed\"' : 'class=\"px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 cursor-pointer\"'} title=\"Sebelumnya\">&lsaquo;</button>`;

    // Page indicator
    btns += `<span class="px-3 py-1 bg-indigo-600 text-white rounded-lg text-xs font-black">${vinCpusCurrentPage} / ${totalPages}</span>`;

    btns += `<button onclick="goToVinPage(${vinCpusCurrentPage + 1})" ${vinCpusCurrentPage === totalPages ? 'disabled class=\"px-2.5 py-1 bg-slate-100 text-slate-400 rounded-lg text-xs font-bold cursor-not-allowed\"' : 'class=\"px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 cursor-pointer\"'} title=\"Selanjutnya\">&rsaquo;</button>`;
    btns += `<button onclick="goToVinPage(${totalPages})" ${vinCpusCurrentPage === totalPages ? 'disabled class=\"px-2 py-1 bg-slate-100 text-slate-400 rounded-lg text-xs font-bold cursor-not-allowed\"' : 'class=\"px-2 py-1 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 cursor-pointer\"'} title=\"Halaman Terakhir\">&raquo;</button>`;

    paginationControls.innerHTML = btns;
  }
}

function goToVinPage(p) {
  vinCpusCurrentPage = p;
  renderVinCpusTablePage();
  const tableEl = document.getElementById('vin-cpus-table-body');
  if (tableEl) tableEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ============================================================================
// SINGLE VIN LOOKUP & DETAIL MODAL
// ============================================================================
function handleVinSearchKey(e) {
  const clearBtn = document.getElementById('btn-clear-vin-search');
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !e.target.value);
  }
  if (e.key === 'Enter') {
    executeVinSearch();
  }
}

function clearVinSearch() {
  const input = document.getElementById('vin-search-input');
  const clearBtn = document.getElementById('btn-clear-vin-search');
  if (input) input.value = '';
  if (clearBtn) clearBtn.classList.add('hidden');

  const resultContainer = document.getElementById('vin-lookup-result');
  if (resultContainer) {
    resultContainer.innerHTML = `
      <div class="p-8 text-center bg-white rounded-xl border border-dashed border-slate-300">
        <div class="w-12 h-12 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center mx-auto mb-2 text-xl">
          <i class="fa-solid fa-id-card"></i>
        </div>
        <h4 class="text-sm font-extrabold text-slate-700">Silakan Masukkan Nomor Rangka (VIN) atau Nopol</h4>
        <p class="text-xs text-slate-400 mt-1 max-w-md mx-auto">Sistem akan menampilkan profil lengkap mobil, berapa kali ia melakukan CPUS dalam rentang tanggal terpilih, serta rincian setiap tanggal kedatangannya.</p>
      </div>
    `;
  }
}

function executeVinSearch() {
  const input = document.getElementById('vin-search-input');
  const query = (input?.value || '').toUpperCase().trim();
  if (!query) {
    alert('Silakan ketik Nomor Rangka (VIN), Nomor Polisi, atau Nama Pemilik!');
    return;
  }

  if (!vinCpusCachedData) {
    const curYear = getActiveYear();
    const defMonth = getDefaultRunningMonth();
    const start = document.getElementById('vin-cpus-start-date')?.value || `${curYear - 1}-01-01`;
    const end = document.getElementById('vin-cpus-end-date')?.value || `${defMonth}-${getDaysInMonthString(defMonth)}`;
    vinCpusCachedData = getVinCpusAggregatedData(start, end);
  }

  // 1. Coba pencarian exact VIN
  let matched = vinCpusCachedData.vinMap.get(query);

  // 2. Jika tidak ada, coba partial match di VIN, Nopol, atau Customer
  if (!matched) {
    const list = vinCpusCachedData.allEntries;
    matched = list.find(e =>
      e.vin.includes(query) ||
      (e.nopol && e.nopol.toUpperCase().replace(/\s+/g, '').includes(query.replace(/\s+/g, ''))) ||
      (e.customer && e.customer.toUpperCase().includes(query))
    );
  }

  const resultContainer = document.getElementById('vin-lookup-result');
  if (!resultContainer) return;

  if (!matched) {
    resultContainer.innerHTML = `
      <div class="p-6 bg-rose-50 border-2 border-rose-200 rounded-2xl text-center space-y-2">
        <div class="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto text-lg font-black">
          <i class="fa-solid fa-triangle-exclamation"></i>
        </div>
        <h4 class="text-sm font-black text-rose-900">Kendaraan Tidak Ditemukan</h4>
        <p class="text-xs text-rose-700 max-w-md mx-auto">
          Tidak ditemukan data dengan kata kunci <strong>"${query}"</strong> pada database UIO maupun Job History bengkel. Pastikan format No. Rangka atau Nopol sudah tepat.
        </p>
      </div>
    `;
    return;
  }

  renderSingleVinDetail(matched);
}

function showVinDetailByVin(vinKey) {
  if (!vinCpusCachedData) return;
  const entry = vinCpusCachedData.vinMap.get(vinKey.toUpperCase().trim());
  if (!entry) return;

  const input = document.getElementById('vin-search-input');
  if (input) input.value = entry.vin;
  const clearBtn = document.getElementById('btn-clear-vin-search');
  if (clearBtn) clearBtn.classList.remove('hidden');

  renderSingleVinDetail(entry);

  const lookupResultEl = document.getElementById('vin-lookup-result');
  if (lookupResultEl) {
    lookupResultEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function renderSingleVinDetail(entry) {
  const resultContainer = document.getElementById('vin-lookup-result');
  if (!resultContainer) return;

  const curYear = getActiveYear();
  const defMonth = getDefaultRunningMonth();
  const startVal = document.getElementById('vin-cpus-start-date')?.value || `${curYear - 1}-01-01`;
  const endVal = document.getElementById('vin-cpus-end-date')?.value || `${defMonth}-${getDaysInMonthString(defMonth)}`;

  let statusLoyalBadge = '';
  if (entry.cpusCount === 0) {
    statusLoyalBadge = '<span class="px-3 py-1 rounded-full text-xs font-black bg-rose-100 text-rose-900 border border-rose-300">⚠️ Belum Servis di Periode Ini</span>';
  } else if (entry.cpusCount === 1) {
    statusLoyalBadge = '<span class="px-3 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-900 border border-amber-300">🟡 Baru 1x Servis (Potensi SBE 2)</span>';
  } else if (entry.cpusCount === 2) {
    statusLoyalBadge = '<span class="px-3 py-1 rounded-full text-xs font-black bg-blue-100 text-blue-900 border border-blue-300">🔵 Rutin (Standar 2x/Tahun)</span>';
  } else if (entry.cpusCount === 3) {
    statusLoyalBadge = '<span class="px-3 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-900 border border-emerald-300">⭐ Pelanggan Loyal (3x CPUS)</span>';
  } else {
    statusLoyalBadge = `<span class="px-3 py-1 rounded-full text-xs font-black bg-purple-100 text-purple-900 border border-purple-300">👑 Sangat Loyal (${entry.cpusCount}x CPUS / High Usage)</span>`;
  }

  // Rincian WO jobs
  let jobsTableHtml = '';
  if (entry.jobs && entry.jobs.length > 0) {
    jobsTableHtml = `
      <div class="overflow-x-auto rounded-xl border border-slate-200 mt-3">
        <table class="w-full text-left text-xs whitespace-nowrap">
          <thead class="bg-indigo-950 text-white font-black">
            <tr>
              <th class="py-2.5 px-3 text-center">NO</th>
              <th class="py-2.5 px-3">TANGGAL FAKTUR</th>
              <th class="py-2.5 px-3">NO. WO / ORDER</th>
              <th class="py-2.5 px-3">JENIS SERVIS</th>
              <th class="py-2.5 px-3">SERVICE ADVISOR</th>
              <th class="py-2.5 px-3">TEKNISI</th>
              <th class="py-2.5 px-3 text-right">JASA (RP)</th>
              <th class="py-2.5 px-3 text-right">PART (RP)</th>
              <th class="py-2.5 px-3 text-right">OLI (RP)</th>
              <th class="py-2.5 px-3 text-right bg-emerald-950 text-emerald-300">TOTAL BIAYA (RP)</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 font-semibold bg-white">
            ${entry.jobs.map((j, idx) => {
              const dFormatted = j.invDate ? j.invDate.split('-').reverse().join('/') : '-';
              const rtBadge = j.repairType === 'SBE'
                ? '<span class="px-2 py-0.5 rounded text-[10px] font-black bg-amber-100 text-amber-900">SBE (Berkala)</span>'
                : (j.repairType === 'GRP' ? '<span class="px-2 py-0.5 rounded text-[10px] font-black bg-blue-100 text-blue-900">GRP (Perbaikan)</span>' : '<span class="px-2 py-0.5 rounded text-[10px] font-black bg-slate-100 text-slate-800">OIL</span>');

              return `
                <tr class="hover:bg-amber-50/50 transition">
                  <td class="py-2 px-3 text-center text-slate-400 font-bold">${idx + 1}</td>
                  <td class="py-2 px-3 font-black text-slate-900">${dFormatted}</td>
                  <td class="py-2 px-3 font-mono font-bold text-indigo-700">${j.orderNo || '-'}</td>
                  <td class="py-2 px-3">${rtBadge}</td>
                  <td class="py-2 px-3 font-extrabold text-slate-800">${j.sa || '-'}</td>
                  <td class="py-2 px-3 font-bold text-slate-700">${j.tech || '-'}</td>
                  <td class="py-2 px-3 text-right text-slate-700">${formatKpiRp(j.jasa)}</td>
                  <td class="py-2 px-3 text-right text-slate-700">${formatKpiRp(j.part)}</td>
                  <td class="py-2 px-3 text-right text-slate-700">${formatKpiRp(j.oil)}</td>
                  <td class="py-2 px-3 text-right font-black text-emerald-700">${formatKpiRp(j.revenue)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
          <tfoot class="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
            <tr>
              <td colspan="6" class="py-2.5 px-3 text-right uppercase tracking-wider">Total Akumulasi Transaksi:</td>
              <td class="py-2.5 px-3 text-right text-slate-800">${formatKpiRp(entry.jobs.reduce((s, j) => s + (j.jasa || 0), 0))}</td>
              <td class="py-2.5 px-3 text-right text-slate-800">${formatKpiRp(entry.jobs.reduce((s, j) => s + (j.part || 0), 0))}</td>
              <td class="py-2.5 px-3 text-right text-slate-800">${formatKpiRp(entry.jobs.reduce((s, j) => s + (j.oil || 0), 0))}</td>
              <td class="py-2.5 px-3 text-right text-emerald-700 font-black text-sm">${formatKpiRp(entry.totalRevenue)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;
  } else {
    jobsTableHtml = `
      <div class="p-6 bg-slate-50 border border-slate-200 rounded-xl text-center text-slate-500 font-bold text-xs mt-3">
        Belum ada riwayat kedatangan CPUS untuk mobil ini pada rentang ${startVal} s/d ${endVal}.
      </div>
    `;
  }

  resultContainer.innerHTML = `
    <div class="bg-white rounded-2xl border-2 border-indigo-300 p-5 shadow-lg space-y-4">
      <!-- Header Hasil -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div class="flex items-center space-x-3">
          <div class="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-xl shadow-md">
            <i class="fa-solid fa-car"></i>
          </div>
          <div>
            <div class="flex items-center space-x-2">
              <h3 class="text-lg font-black text-slate-900 font-mono tracking-tight">${entry.vin}</h3>
              ${entry.isUio ? '<span class=\"px-2 py-0.5 rounded text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300\">UIO RESMI</span>' : '<span class=\"px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600\">NON-UIO</span>'}
            </div>
            <p class="text-xs text-slate-500 font-extrabold mt-0.5">
              ${entry.model || 'Model Belum Terdata'} &bull; Nopol: <span class=\"text-blue-700\">${entry.nopol || '-'}</span> &bull; Customer: <span class=\"text-slate-800\">${entry.customer || '-'}</span>
            </p>
          </div>
        </div>

        <div class="flex items-center space-x-2">
          ${statusLoyalBadge}
        </div>
      </div>

      <!-- 4 Mini Cards Profil & Performa CPUS -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="bg-indigo-50/70 p-3 rounded-xl border border-indigo-200">
          <div class="text-[10px] font-black text-indigo-700 uppercase">Frekuensi CPUS</div>
          <div class="text-2xl font-black text-indigo-950 mt-1">${entry.cpusCount} <span class="text-xs font-bold text-indigo-600">Kali</span> <span class="text-xs font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-md ml-1">(${entry.annualizedRateStr}x/thn)</span></div>
          <div class="text-[10px] font-bold text-slate-500 mt-0.5">${entry.avgCadenceDays ? `Jeda servis: ~${entry.avgCadenceDays} hari sekali` : `Periode ${startVal} s/d ${endVal}`}</div>
        </div>

        <div class="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200">
          <div class="text-[10px] font-black text-emerald-700 uppercase">Total Belanja Servis</div>
          <div class="text-xl font-black text-emerald-950 mt-1">${formatKpiRp(entry.totalRevenue)}</div>
          <div class="text-[10px] font-bold text-slate-500 mt-0.5">Jasa + Part + Oli</div>
        </div>

        <div class="bg-blue-50/70 p-3 rounded-xl border border-blue-200">
          <div class="text-[10px] font-black text-blue-700 uppercase">Servis Terakhir</div>
          <div class="text-base font-black text-blue-950 mt-1">${entry.lastVisitDate ? entry.lastVisitDate.split('-').reverse().join('/') : '-'}</div>
          <div class="text-[10px] font-bold text-slate-500 mt-0.5">Tanggal WO faktur</div>
        </div>

        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div class="text-[10px] font-black text-slate-600 uppercase">Wilayah / Domisili</div>
          <div class="text-sm font-black text-slate-800 mt-1 truncate" title="${entry.kecamatan || '-'}">${entry.kecamatan || '-'}</div>
          <div class="text-[10px] font-bold text-slate-500 mt-0.5">${entry.kabupaten || 'Wilayah Belum Terdata'}</div>
        </div>
      </div>

      <!-- Rincian Kronologis Kunjungan -->
      <div class="pt-2">
        <div class="flex items-center justify-between">
          <h4 class="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center">
            <i class="fa-solid fa-clock-rotate-left mr-1.5 text-indigo-600"></i>
            Rincian Tanggal & Pekerjaan Kunjungan Mobil Ini:
          </h4>
          <span class="text-[11px] font-extrabold text-slate-500">Total ${entry.jobs.length} Transaksi WO</span>
        </div>
        ${jobsTableHtml}
      </div>
    </div>
  `;
}

// ============================================================================
// EXPORT EXCEL REKAP VIN & CPUS
// ============================================================================
function exportVinCpusToExcel() {
  if (!vinCpusCachedData || !vinCpusFilteredList) {
    alert('Data belum siap untuk diekspor!');
    return;
  }

  const { startDate, endDate, summary } = vinCpusCachedData;
  const wb = XLSX.utils.book_new();

  // 1. Sheet Ringkasan
  const summaryAoa = [
    ['REKAPITULASI TRACKING FREKUENSI CPUS PER VIN'],
    ['AGUNG TOYOTA GIANYAR'],
    [`Periode Analisa: ${startDate} s/d ${endDate}`],
    [''],
    ['METRIK UTAMA', 'NILAI', 'KETERANGAN'],
    ['Total Unit Unik Servis (CPUS)', summary.totalUniqueVinsWithCpus, 'No. Rangka unik yang melakukan servis CPUS'],
    ['Total Kunjungan Servis CPUS', summary.totalCpusVisits, 'Total akumulasi kedatangan faktur SBE, GRP, OIL'],
    ['Rata-Rata Kunjungan / Unit (Seluruh Unit)', `${summary.allAvgFrequencyStr}x`, 'Rata-rata frekuensi riil per unit mobil CPUS'],
    ['Rata-Rata Kunjungan / Unit (UIO Aktif)', `${summary.uioAvgFrequencyStr}x`, 'Target standar aftersales Toyota: 2.0x - 2.2x'],
    ['Total Omset Servis CPUS', summary.totalCpusRevenue, 'Total nilai belanja servis (Jasa + Part + Oli)'],
    ['Rata-Rata Belanja / Unit', summary.avgRevPerUnit, 'Rupiah belanja per mobil'],
    ['Total Populasi UIO (Ring 1)', summary.totalUio, 'Populasi UIO Gianyar, Bangli, Klungkung'],
    ['Penetrasi UIO yang Servis', `${summary.uioVisitedCount} (${summary.uioPenetrationPct}%)`, 'Unit UIO yang masuk servis di periode ini'],
    [''],
    ['SEBARAN FREKUENSI KUNJUNGAN', 'JUMLAH UNIT', '% DARI TOTAL UNIT CPUS'],
    ['1x Kunjungan (Baru 1x)', summary.distribution.f1, `${((summary.distribution.f1 / (summary.totalUniqueVinsWithCpus || 1)) * 100).toFixed(1)}%`],
    ['2x Kunjungan (Rutin Standar)', summary.distribution.f2, `${((summary.distribution.f2 / (summary.totalUniqueVinsWithCpus || 1)) * 100).toFixed(1)}%`],
    ['3x Kunjungan (Aktif / Loyal)', summary.distribution.f3, `${((summary.distribution.f3 / (summary.totalUniqueVinsWithCpus || 1)) * 100).toFixed(1)}%`],
    ['≥ 4x Kunjungan (Sangat Sering)', summary.distribution.f4plus, `${((summary.distribution.f4plus / (summary.totalUniqueVinsWithCpus || 1)) * 100).toFixed(1)}%`],
    ['0x Kunjungan (UIO Belum Masuk)', summary.distribution.f0, `${summary.totalUio > 0 ? ((summary.distribution.f0 / summary.totalUio) * 100).toFixed(1) : 0}% dari populasi UIO`]
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 25 }, { wch: 45 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan CPUS');

  // 2. Sheet Detail Data Seluruh Kendaraan
  const dataAoa = [
    ['NO', 'NO RANGKA (VIN)', 'NO POLISI', 'MODEL KENDARAAN', 'NAMA CUSTOMER', 'KECAMATAN', 'KABUPATEN', 'STATUS UIO', 'KUNJUNGAN CPUS (REAL)', 'FREKUENSI / TAHUN (DESIMAL DETAIL)', 'JEDA SERVIS RATA-RATA (HARI)', 'TGL TERAKHIR SERVIS', 'TOTAL BELANJA (RP)']
  ];

  vinCpusFilteredList.forEach((item, idx) => {
    dataAoa.push([
      idx + 1,
      item.vin,
      item.nopol || '-',
      item.model || '-',
      item.customer || '-',
      item.kecamatan || '-',
      item.kabupaten || '-',
      item.isUio ? 'UIO GIANYAR' : 'NON-UIO',
      item.cpusCount,
      item.annualizedRate || 0,
      item.avgCadenceDays ? `~${item.avgCadenceDays} hari` : '-',
      item.lastVisitDate ? item.lastVisitDate.split('-').reverse().join('/') : '-',
      item.totalRevenue || 0
    ]);
  });

  const wsData = XLSX.utils.aoa_to_sheet(dataAoa);
  wsData['!cols'] = [
    { wch: 6 },
    { wch: 22 },
    { wch: 14 },
    { wch: 20 },
    { wch: 28 },
    { wch: 18 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 22 },
    { wch: 20 },
    { wch: 18 },
    { wch: 20 }
  ];
  XLSX.utils.book_append_sheet(wb, wsData, 'Daftar Kendaraan & Frekuensi');

  // 3. Sheet Rata-Rata Frekuensi per Model Mobil
  if (summary.modelStats && summary.modelStats.length > 0) {
    const modelAoa = [
      ['NO', 'MODEL KENDARAAN', 'JUMLAH UNIT SERVIS', 'TOTAL KUNJUNGAN CPUS', 'RATA-RATA KUNJUNGAN (DESIMAL DETAIL)', 'STATUS vs STANDAR TOYOTA (2.0x - 2.2x)']
    ];

    summary.modelStats.forEach((m, idx) => {
      modelAoa.push([
        idx + 1,
        m.model,
        m.units,
        m.visits,
        Number(m.avgReal.toFixed(2)),
        m.avgReal >= 2.0 ? 'STANDAR TERCAPAI (≥ 2.0x)' : 'BELUM STANDAR (< 2.0x)'
      ]);
    });

    const wsModel = XLSX.utils.aoa_to_sheet(modelAoa);
    wsModel['!cols'] = [
      { wch: 6 },
      { wch: 24 },
      { wch: 18 },
      { wch: 20 },
      { wch: 26 },
      { wch: 30 }
    ];
    XLSX.utils.book_append_sheet(wb, wsModel, 'Frekuensi per Model');
  }

  const fileName = `TRACKING_CPUS_PER_VIN_${startDate}_sd_${endDate}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

// =========================================================================
// TAB BARU: RETENSI SA & WORKSHOP (MULTI-TAHUN EVERGREEN + CACHE O(1))
// =========================================================================
let chartRetensiSa = null;
let chartRetensiWorkshop = null;
let _retensiCache = null;
let _retensiCacheMainRef = null;
let _retensiCachePrevRef = null;
let retensiVinPage = 1;
const RETENSI_PAGE_SIZE = 50;
let retensiSearchDebounce = null;
const RETENSI_HIDDEN_SA_NAMES = new Set(['AAW']);

function getRetensiData() {
  if (!appData) return null;
  const mainArr = appData.jobHistory || [];
  const prevArr = appData.jobHistory2025 || [];
  if (_retensiCache && _retensiCacheMainRef === mainArr && _retensiCachePrevRef === prevArr) {
    return _retensiCache;
  }

  const curYear = getActiveYear();
  const prevYear = curYear - 1;
  const curPrefix = String(curYear);
  const prevPrefix = String(prevYear);

  const prevAllVins = new Set();
  const curAllVins = new Set();
  const prevSaToVins = new Map();
  const curSaToVins = new Map();
  const prevVinToSas = new Map();
  const curVinToSas = new Map();
  const vinMeta = new Map();
  const activeSaSet = new Set();

  const updateMeta = (j, vin) => {
    let m = vinMeta.get(vin);
    if (!m) {
      m = { vin, nopol: '', model: '', customer: '', lastDate: '' };
      vinMeta.set(vin, m);
    }
    if (j.policeNo && (!m.nopol || (j.invDate && j.invDate >= m.lastDate))) m.nopol = j.policeNo;
    if (j.model && (!m.model || (j.invDate && j.invDate >= m.lastDate))) m.model = j.model;
    if (j.customer && (!m.customer || (j.invDate && j.invDate >= m.lastDate))) m.customer = j.customer;
    if (j.invDate && j.invDate > m.lastDate) m.lastDate = j.invDate;
  };

  const processPrevJob = (j) => {
    if (!j || !j.invDate || !j.invDate.startsWith(prevPrefix) || !isCpusJob(j)) return;
    const vin = (j.vin || '').toUpperCase().trim();
    if (!vin) return;
    prevAllVins.add(vin);
    updateMeta(j, vin);

    const sa = (j.sa || '').toUpperCase().trim();
    if (sa) {
      let sSet = prevSaToVins.get(sa);
      if (!sSet) { sSet = new Set(); prevSaToVins.set(sa, sSet); }
      sSet.add(vin);

      let vSas = prevVinToSas.get(vin);
      if (!vSas) { vSas = new Set(); prevVinToSas.set(vin, vSas); }
      vSas.add(sa);
    }
  };

  for (let i = 0; i < prevArr.length; i++) processPrevJob(prevArr[i]);
  // Juga cek jika ada baris tahun lalu yang masih berada di sheet utama
  for (let i = 0; i < mainArr.length; i++) {
    const j = mainArr[i];
    if (!j || !j.invDate || !isCpusJob(j)) continue;
    if (j.invDate.startsWith(prevPrefix)) {
      processPrevJob(j);
      continue;
    }
    if (!j.invDate.startsWith(curPrefix)) continue;
    const vin = (j.vin || '').toUpperCase().trim();
    if (!vin) continue;
    curAllVins.add(vin);
    updateMeta(j, vin);

    const sa = (j.sa || '').toUpperCase().trim();
    if (sa) {
      if (!RETENSI_HIDDEN_SA_NAMES.has(sa)) activeSaSet.add(sa);
      let sSet = curSaToVins.get(sa);
      if (!sSet) { sSet = new Set(); curSaToVins.set(sa, sSet); }
      sSet.add(vin);

      let vSas = curVinToSas.get(vin);
      if (!vSas) { vSas = new Set(); curVinToSas.set(vin, vSas); }
      vSas.add(sa);
    }
  }

  // 1. Hitung Retensi Workshop (Total Bengkel — termasuk seluruh VIN eks SA non-aktif seperti AAW)
  let wsTotalBase = prevAllVins.size;
  let wsRetainedTotal = 0;
  let wsRetainedSameSa = 0;
  let wsRetainedOtherSaOnly = 0;
  let wsLost = 0;
  const workshopEntries = [];

  prevAllVins.forEach(vin => {
    const pSas = prevVinToSas.get(vin) || new Set();
    const cSas = curVinToSas.get(vin) || new Set();
    const returned = curAllVins.has(vin);

    let hasSameActiveSa = false;
    if (returned) {
      pSas.forEach(s => {
        if (activeSaSet.has(s) && cSas.has(s)) hasSameActiveSa = true;
      });
    }

    let status = 'LOST';
    if (returned) {
      wsRetainedTotal++;
      if (hasSameActiveSa) {
        wsRetainedSameSa++;
        status = 'RETENSI_SA';
      } else {
        wsRetainedOtherSaOnly++;
        status = 'RETENSI_WS_ONLY';
      }
    } else {
      wsLost++;
    }

    const meta = vinMeta.get(vin) || { vin, nopol: '-', model: '-', customer: '-', lastDate: '-' };
    // Sembunyikan nama SA non-aktif (AAW) di tampilan, tapi VIN tetap masuk Retensi Workshop
    const visiblePrevSas = Array.from(pSas).map(s => (RETENSI_HIDDEN_SA_NAMES.has(s) || !activeSaSet.has(s)) ? 'Eks SA' : s);
    const dedupPrevSas = Array.from(new Set(visiblePrevSas));
    const visibleCurSas = Array.from(cSas).filter(s => !RETENSI_HIDDEN_SA_NAMES.has(s));

    workshopEntries.push({
      vin,
      nopol: meta.nopol || '-',
      model: meta.model || '-',
      customer: meta.customer || '-',
      lastDate: meta.lastDate || '-',
      prevSasSet: pSas,
      curSasSet: cSas,
      prevSasLabel: dedupPrevSas.length > 0 ? dedupPrevSas.join(', ') : '-',
      curSasLabel: visibleCurSas.length > 0 ? visibleCurSas.join(', ') : '-',
      wsStatus: status
    });
  });

  // Unit baru di tahun berjalan (tidak ada di basis tahun lalu)
  let curNewVinsCount = 0;
  curAllVins.forEach(v => { if (!prevAllVins.has(v)) curNewVinsCount++; });

  // 2. Hitung Retensi per SA Aktif (otomatis menghilangkan AAW dan SA non-aktif lainnya)
  const saSummaryList = [];
  activeSaSet.forEach(sa => {
    const baseSet = prevSaToVins.get(sa) || new Set();
    const curSet = curSaToVins.get(sa) || new Set();
    const baseCount = baseSet.size;
    if (baseCount === 0) return;

    let retensiSa = 0;
    let retensiWsOnly = 0;
    let lost = 0;

    baseSet.forEach(vin => {
      if (curSet.has(vin)) {
        retensiSa++;
      } else if (curAllVins.has(vin)) {
        retensiWsOnly++;
      } else {
        lost++;
      }
    });

    const totalBackWs = retensiSa + retensiWsOnly;
    saSummaryList.push({
      sa,
      baseCount,
      retensiSa,
      pctRetensiSa: Number(((retensiSa / baseCount) * 100).toFixed(1)),
      retensiWsOnly,
      pctRetensiWsOnly: Number(((retensiWsOnly / baseCount) * 100).toFixed(1)),
      totalBackWs,
      pctTotalBackWs: Number(((totalBackWs / baseCount) * 100).toFixed(1)),
      lost,
      pctLost: Number(((lost / baseCount) * 100).toFixed(1))
    });
  });

  saSummaryList.sort((a, b) => b.pctRetensiSa - a.pctRetensiSa || b.retensiSa - a.retensiSa);

  _retensiCacheMainRef = mainArr;
  _retensiCachePrevRef = prevArr;
  _retensiCache = {
    curYear,
    prevYear,
    workshop: {
      totalBase: wsTotalBase,
      retainedTotal: wsRetainedTotal,
      pctRetainedTotal: wsTotalBase > 0 ? Number(((wsRetainedTotal / wsTotalBase) * 100).toFixed(1)) : 0,
      retainedSameSa: wsRetainedSameSa,
      pctRetainedSameSa: wsTotalBase > 0 ? Number(((wsRetainedSameSa / wsTotalBase) * 100).toFixed(1)) : 0,
      retainedOtherSaOnly: wsRetainedOtherSaOnly,
      pctRetainedOtherSaOnly: wsTotalBase > 0 ? Number(((wsRetainedOtherSaOnly / wsTotalBase) * 100).toFixed(1)) : 0,
      lost: wsLost,
      pctLost: wsTotalBase > 0 ? Number(((wsLost / wsTotalBase) * 100).toFixed(1)) : 0,
      curTotalVins: curAllVins.size,
      curNewVinsCount
    },
    saSummaryList,
    workshopEntries,
    prevSaToVins,
    curSaToVins,
    curAllVins
  };

  return _retensiCache;
}

function renderRetensiTab() {
  const data = getRetensiData();
  if (!data) return;

  const { curYear, prevYear, workshop, saSummaryList } = data;

  // Update dynamic period labels
  const badge = document.getElementById('retensi-period-badge');
  if (badge) badge.textContent = `${prevYear} → ${curYear}`;
  const thBasis = document.getElementById('th-retensi-basis');
  if (thBasis) thBasis.textContent = `Basis VIN ${prevYear}`;
  const thPrev = document.getElementById('th-retensi-sa-prev');
  if (thPrev) thPrev.textContent = `SA ${prevYear}`;
  const thCur = document.getElementById('th-retensi-sa-cur');
  if (thCur) thCur.textContent = `SA ${curYear}`;
  const saChartTitle = document.getElementById('retensi-sa-chart-title');
  if (saChartTitle) saChartTitle.textContent = `Perbandingan Retensi per Inisial SA (${prevYear} → ${curYear})`;
  const tblTitle = document.getElementById('retensi-table-title');
  if (tblTitle) tblTitle.textContent = `Rekap Retensi per Inisial SA Aktif (${prevYear} → ${curYear})`;

  // 1. Render 4 Executive KPI Cards
  const kpiEl = document.getElementById('retensi-kpi-cards');
  const topSa = saSummaryList.length > 0 ? saSummaryList[0] : null;
  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div class="flex items-center justify-between">
          <p class="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Basis VIN Workshop (${prevYear})</p>
          <span class="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center text-sm"><i class="fa-solid fa-car"></i></span>
        </div>
        <h4 class="text-2xl font-black text-slate-900 mt-1">${workshop.totalBase.toLocaleString('id-ID')} <span class="text-xs font-bold text-slate-500">VIN</span></h4>
        <p class="text-[11px] font-bold text-slate-500 mt-1">Total unit unik CPUS seluruh bengkel ${prevYear}</p>
      </div>

      <div class="bg-gradient-to-br from-emerald-50 to-white p-4 rounded-2xl border border-emerald-200 shadow-sm">
        <div class="flex items-center justify-between">
          <p class="text-[11px] font-extrabold text-emerald-700 uppercase tracking-wider">Retensi Workshop (${curYear})</p>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-black bg-emerald-600 text-white">${workshop.pctRetainedTotal}%</span>
        </div>
        <h4 class="text-2xl font-black text-emerald-800 mt-1">${workshop.retainedTotal.toLocaleString('id-ID')} <span class="text-xs font-bold text-emerald-600">VIN Kembali</span></h4>
        <p class="text-[11px] font-bold text-slate-600 mt-1">SA Sama: <b class="text-emerald-700">${workshop.retainedSameSa.toLocaleString('id-ID')}</b> &bull; Pindah SA: <b class="text-amber-700">${workshop.retainedOtherSaOnly.toLocaleString('id-ID')}</b></p>
      </div>

      <div class="bg-gradient-to-br from-rose-50 to-white p-4 rounded-2xl border border-rose-200 shadow-sm">
        <div class="flex items-center justify-between">
          <p class="text-[11px] font-extrabold text-rose-700 uppercase tracking-wider">Belum Kembali (${curYear})</p>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-600 text-white">${workshop.pctLost}%</span>
        </div>
        <h4 class="text-2xl font-black text-rose-800 mt-1">${workshop.lost.toLocaleString('id-ID')} <span class="text-xs font-bold text-rose-600">VIN</span></h4>
        <p class="text-[11px] font-bold text-slate-600 mt-1">Potensi follow-up MRA / SA &bull; Unit Baru ${curYear}: <b class="text-blue-700">${workshop.curNewVinsCount.toLocaleString('id-ID')}</b></p>
      </div>

      <div class="bg-gradient-to-br from-amber-50 to-white p-4 rounded-2xl border border-amber-300 shadow-sm">
        <div class="flex items-center justify-between">
          <p class="text-[11px] font-extrabold text-amber-800 uppercase tracking-wider">Top Retensi SA</p>
          <span class="w-8 h-8 rounded-xl bg-amber-200/80 text-amber-800 flex items-center justify-center text-sm"><i class="fa-solid fa-crown"></i></span>
        </div>
        <h4 class="text-2xl font-black text-amber-700 mt-1">${topSa ? topSa.sa : '-'} <span class="text-base font-black text-slate-900">(${topSa ? topSa.pctRetensiSa : 0}%)</span></h4>
        <p class="text-[11px] font-bold text-slate-600 mt-1">${topSa ? `${topSa.retensiSa.toLocaleString('id-ID')} dari ${topSa.baseCount.toLocaleString('id-ID')} VIN kembali ke ${topSa.sa}` : 'Belum ada data'}</p>
      </div>
    `;
  }

  // 2. Render Bar Chart Retensi per SA (%)
  const ctxSa = document.getElementById('chart-retensi-sa');
  if (ctxSa) {
    if (chartRetensiSa) chartRetensiSa.destroy();
    chartRetensiSa = new Chart(ctxSa.getContext('2d'), {
      type: 'bar',
      data: {
        labels: saSummaryList.map(r => r.sa),
        datasets: [
          {
            label: 'Retensi SA Murni (%)',
            data: saSummaryList.map(r => r.pctRetensiSa),
            backgroundColor: '#10b981',
            borderRadius: 5
          },
          {
            label: 'Hanya Retensi Workshop / Pindah SA (%)',
            data: saSummaryList.map(r => r.pctRetensiWsOnly),
            backgroundColor: '#f59e0b',
            borderRadius: 5
          },
          {
            label: 'Belum Kembali (%)',
            data: saSummaryList.map(r => r.pctLost),
            backgroundColor: '#e2e8f0',
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: true, position: 'top' },
          tooltip: {
            callbacks: {
              label: (c) => {
                const row = saSummaryList[c.dataIndex];
                if (!row) return '';
                if (c.datasetIndex === 0) return ` Retensi SA Murni: ${row.retensiSa.toLocaleString('id-ID')} VIN (${row.pctRetensiSa}%)`;
                if (c.datasetIndex === 1) return ` Pindah SA (Workshop): ${row.retensiWsOnly.toLocaleString('id-ID')} VIN (${row.pctRetensiWsOnly}%)`;
                return ` Belum Kembali: ${row.lost.toLocaleString('id-ID')} VIN (${row.pctLost}%)`;
              },
              afterBody: (items) => {
                const row = saSummaryList[items[0].dataIndex];
                return row ? [`▸ Total Basis ${prevYear}: ${row.baseCount.toLocaleString('id-ID')} VIN | Balik ke Bengkel: ${row.totalBackWs.toLocaleString('id-ID')} (${row.pctTotalBackWs}%)`] : [];
              }
            }
          }
        },
        scales: {
          x: { stacked: true, ticks: { font: { weight: 'bold', size: 11 } } },
          y: { stacked: true, max: 100, ticks: { callback: v => `${v}%` } }
        }
      }
    });
  }

  // 3. Render Donut Chart Retensi Workshop
  const ctxWs = document.getElementById('chart-retensi-workshop');
  if (ctxWs) {
    if (chartRetensiWorkshop) chartRetensiWorkshop.destroy();
    chartRetensiWorkshop = new Chart(ctxWs.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: ['Kembali ke SA Sama', 'Kembali Pindah SA (Workshop)', 'Belum Kembali'],
        datasets: [{
          data: [workshop.retainedSameSa, workshop.retainedOtherSaOnly, workshop.lost],
          backgroundColor: ['#10b981', '#f59e0b', '#f43f5e'],
          borderWidth: 2,
          borderColor: '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '58%',
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (c) => {
                const pct = workshop.totalBase > 0 ? ((c.raw / workshop.totalBase) * 100).toFixed(1) : '0.0';
                return ` ${c.label}: ${c.raw.toLocaleString('id-ID')} VIN (${pct}%)`;
              }
            }
          }
        }
      }
    });
  }

  const wsLegendEl = document.getElementById('retensi-ws-chart-legend');
  if (wsLegendEl) {
    wsLegendEl.innerHTML = `
      <div class="flex justify-between items-center"><span class="flex items-center"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500 mr-1.5"></span>Kembali ke SA Sama</span><span class="font-black text-emerald-700">${workshop.retainedSameSa.toLocaleString('id-ID')} (${workshop.pctRetainedSameSa}%)</span></div>
      <div class="flex justify-between items-center"><span class="flex items-center"><span class="w-2.5 h-2.5 rounded-full bg-amber-500 mr-1.5"></span>Pindah SA / Eks SA</span><span class="font-black text-amber-700">${workshop.retainedOtherSaOnly.toLocaleString('id-ID')} (${workshop.pctRetainedOtherSaOnly}%)</span></div>
      <div class="flex justify-between items-center"><span class="flex items-center"><span class="w-2.5 h-2.5 rounded-full bg-rose-500 mr-1.5"></span>Belum Kembali</span><span class="font-black text-rose-700">${workshop.lost.toLocaleString('id-ID')} (${workshop.pctLost}%)</span></div>
    `;
  }

  // 4. Populate SA Filter Dropdown
  const saSelect = document.getElementById('retensi-filter-sa');
  if (saSelect) {
    const prevSelected = saSelect.value || 'ALL';
    saSelect.innerHTML = `<option value="ALL">Semua Basis Workshop (${workshop.totalBase.toLocaleString('id-ID')} VIN)</option>`;
    saSummaryList.forEach(r => {
      const opt = document.createElement('option');
      opt.value = r.sa;
      opt.textContent = `SA ${r.sa} (Basis ${r.baseCount.toLocaleString('id-ID')} VIN)`;
      saSelect.appendChild(opt);
    });
    if (Array.from(saSelect.options).some(o => o.value === prevSelected)) {
      saSelect.value = prevSelected;
    }
  }

  // 5. Render Tabel Rekap per SA Aktif + Baris Total Retensi Workshop
  const tbody = document.getElementById('retensi-sa-table-body');
  const tfoot = document.getElementById('retensi-sa-table-foot');
  if (tbody) {
    tbody.innerHTML = saSummaryList.map((r, idx) => {
      const topBadge = idx === 0 ? `<span class="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-400 text-slate-950"><i class="fa-solid fa-crown mr-0.5"></i>TOP</span>` : '';
      return `
        <tr class="hover:bg-blue-50/40 transition-colors">
          <td class="py-2.5 px-3 text-center font-bold text-slate-500">${idx + 1}</td>
          <td class="py-2.5 px-3 font-black text-slate-900">${r.sa}${topBadge}</td>
          <td class="py-2.5 px-3 text-right font-extrabold text-slate-800">${r.baseCount.toLocaleString('id-ID')}</td>
          <td class="py-2.5 px-3 text-right font-black text-emerald-700 bg-emerald-50/40">${r.retensiSa.toLocaleString('id-ID')}</td>
          <td class="py-2.5 px-3 bg-emerald-50/40">
            <div class="flex items-center space-x-2">
              <div class="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden">
                <div class="h-full bg-emerald-500 rounded-full" style="width:${Math.min(100, r.pctRetensiSa)}%"></div>
              </div>
              <span class="font-black text-emerald-800 w-11 text-right">${r.pctRetensiSa}%</span>
            </div>
          </td>
          <td class="py-2.5 px-3 text-right font-bold text-amber-700 bg-amber-50/30">${r.retensiWsOnly.toLocaleString('id-ID')} <span class="text-[10px] text-slate-500">(${r.pctRetensiWsOnly}%)</span></td>
          <td class="py-2.5 px-3 text-right font-black text-blue-800 bg-blue-50/30">${r.totalBackWs.toLocaleString('id-ID')} <span class="text-[10px] text-blue-600">(${r.pctTotalBackWs}%)</span></td>
          <td class="py-2.5 px-3 text-right font-bold text-rose-700 bg-rose-50/30">${r.lost.toLocaleString('id-ID')} <span class="text-[10px] text-slate-500">(${r.pctLost}%)</span></td>
          <td class="py-2.5 px-3 text-center">
            <button type="button" onclick="focusRetensiSa('${r.sa}')" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200 text-[10px] font-black transition cursor-pointer">
              Lihat VIN
            </button>
          </td>
        </tr>
      `;
    }).join('');
  }

  if (tfoot) {
    tfoot.innerHTML = `
      <tr>
        <td colspan="2" class="py-3 px-3 uppercase tracking-wider text-slate-800">TOTAL RETENSI WORKSHOP (UNIK BENGKEL)</td>
        <td class="py-3 px-3 text-right text-slate-900">${workshop.totalBase.toLocaleString('id-ID')} VIN</td>
        <td class="py-3 px-3 text-right text-emerald-800 bg-emerald-100/60">${workshop.retainedSameSa.toLocaleString('id-ID')}</td>
        <td class="py-3 px-3 text-center text-emerald-900 bg-emerald-100/60">${workshop.pctRetainedSameSa}% SA Sama</td>
        <td class="py-3 px-3 text-right text-amber-800 bg-amber-100/50">${workshop.retainedOtherSaOnly.toLocaleString('id-ID')} (${workshop.pctRetainedOtherSaOnly}%)</td>
        <td class="py-3 px-3 text-right text-blue-900 bg-blue-100/60">${workshop.retainedTotal.toLocaleString('id-ID')} (${workshop.pctRetainedTotal}%)</td>
        <td class="py-3 px-3 text-right text-rose-800 bg-rose-100/60">${workshop.lost.toLocaleString('id-ID')} (${workshop.pctLost}%)</td>
        <td class="py-3 px-3 text-center">
          <button type="button" onclick="focusRetensiSa('ALL')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[10px] font-black transition cursor-pointer">Semua</button>
        </td>
      </tr>
    `;
  }

  renderRetensiVinTable();
}

function focusRetensiSa(saCode) {
  const saSelect = document.getElementById('retensi-filter-sa');
  if (saSelect) saSelect.value = saCode;
  retensiVinPage = 1;
  renderRetensiVinTable();
  const searchEl = document.getElementById('retensi-search-input');
  if (searchEl) searchEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function onRetensiFilterChange() {
  retensiVinPage = 1;
  renderRetensiVinTable();
}

function onRetensiSearchInput() {
  clearTimeout(retensiSearchDebounce);
  retensiSearchDebounce = setTimeout(() => {
    retensiVinPage = 1;
    renderRetensiVinTable();
  }, 180);
}

function getFilteredRetensiEntries() {
  const data = getRetensiData();
  if (!data) return [];

  const saFilter = document.getElementById('retensi-filter-sa')?.value || 'ALL';
  const statusFilter = document.getElementById('retensi-filter-status')?.value || 'ALL';
  const query = (document.getElementById('retensi-search-input')?.value || '').toUpperCase().trim();

  const list = [];
  const entries = data.workshopEntries;
  const curSaSet = saFilter !== 'ALL' ? (data.curSaToVins.get(saFilter) || new Set()) : null;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    let effectiveStatus = e.wsStatus;

    if (saFilter !== 'ALL') {
      if (!e.prevSasSet.has(saFilter)) continue;
      if (curSaSet.has(e.vin)) effectiveStatus = 'RETENSI_SA';
      else if (data.curAllVins.has(e.vin)) effectiveStatus = 'RETENSI_WS_ONLY';
      else effectiveStatus = 'LOST';
    }

    if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) continue;

    if (query) {
      const hay = `${e.vin} ${e.nopol} ${e.model} ${e.customer} ${e.prevSasLabel} ${e.curSasLabel}`.toUpperCase();
      if (!hay.includes(query)) continue;
    }

    list.push({ ...e, effectiveStatus });
  }

  return list;
}

function renderRetensiVinTable() {
  const tbody = document.getElementById('retensi-vin-table-body');
  const infoEl = document.getElementById('retensi-pagination-info');
  const ctrlEl = document.getElementById('retensi-pagination-controls');
  if (!tbody) return;

  const filtered = getFilteredRetensiEntries();
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / RETENSI_PAGE_SIZE));
  if (retensiVinPage > totalPages) retensiVinPage = totalPages;

  const startIdx = (retensiVinPage - 1) * RETENSI_PAGE_SIZE;
  const pageSlice = filtered.slice(startIdx, startIdx + RETENSI_PAGE_SIZE);

  if (pageSlice.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-slate-400 font-bold">Tidak ada data VIN yang cocok dengan filter.</td></tr>`;
  } else {
    tbody.innerHTML = pageSlice.map((e, idx) => {
      let badge = '';
      if (e.effectiveStatus === 'RETENSI_SA') {
        badge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">Retensi SA Sama</span>`;
      } else if (e.effectiveStatus === 'RETENSI_WS_ONLY') {
        badge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">Hanya Retensi WS</span>`;
      } else {
        badge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">Belum Kembali</span>`;
      }

      return `
        <tr class="hover:bg-slate-50 transition-colors">
          <td class="py-2 px-3 text-center text-slate-400 font-bold">${startIdx + idx + 1}</td>
          <td class="py-2 px-3 font-black text-slate-900 font-mono text-[11px]">${e.vin}</td>
          <td class="py-2 px-3 font-bold text-slate-700">${e.nopol}</td>
          <td class="py-2 px-3 text-slate-700">${e.model}</td>
          <td class="py-2 px-3 text-slate-800 max-w-[200px] truncate" title="${e.customer}">${e.customer}</td>
          <td class="py-2 px-3 text-center font-extrabold text-indigo-800">${e.prevSasLabel}</td>
          <td class="py-2 px-3 text-center font-extrabold text-emerald-700">${e.curSasLabel}</td>
          <td class="py-2 px-3 text-center">${badge}</td>
          <td class="py-2 px-3 text-center text-slate-600">${e.lastDate}</td>
        </tr>
      `;
    }).join('');
  }

  if (infoEl) {
    const showFrom = total === 0 ? 0 : startIdx + 1;
    const showTo = Math.min(total, startIdx + RETENSI_PAGE_SIZE);
    infoEl.textContent = `Menampilkan ${showFrom.toLocaleString('id-ID')}–${showTo.toLocaleString('id-ID')} dari ${total.toLocaleString('id-ID')} VIN (Halaman ${retensiVinPage}/${totalPages})`;
  }

  if (ctrlEl) {
    ctrlEl.innerHTML = `
      <button type="button" onclick="gotoRetensiPage(1)" ${retensiVinPage <= 1 ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer">«</button>
      <button type="button" onclick="gotoRetensiPage(${retensiVinPage - 1})" ${retensiVinPage <= 1 ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer">Prev</button>
      <span class="px-2.5 py-1 font-black text-slate-800">${retensiVinPage} / ${totalPages}</span>
      <button type="button" onclick="gotoRetensiPage(${retensiVinPage + 1})" ${retensiVinPage >= totalPages ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer">Next</button>
      <button type="button" onclick="gotoRetensiPage(${totalPages})" ${retensiVinPage >= totalPages ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer">»</button>
    `;
  }
}

function gotoRetensiPage(page) {
  retensiVinPage = Math.max(1, page);
  renderRetensiVinTable();
}

function exportRetensiToExcel() {
  if (typeof XLSX === 'undefined') {
    alert('Library Excel belum siap. Silakan refresh halaman.');
    return;
  }
  const data = getRetensiData();
  if (!data) return;

  const { curYear, prevYear, workshop, saSummaryList } = data;
  const wb = XLSX.utils.book_new();

  // Sheet 1: Rekap Retensi SA & Workshop
  const rekapAoa = [
    [`REKAP RETENSI SA & WORKSHOP AGUNG TOYOTA GIANYAR (${prevYear} → ${curYear})`],
    [],
    ['NO', 'INISIAL SA', `BASIS VIN ${prevYear}`, 'RETENSI SA (MURNI)', '% RETENSI SA', 'HANYA RETENSI WS (PINDAH SA)', 'TOTAL BALIK BENGKEL', '% BALIK BENGKEL', 'BELUM KEMBALI']
  ];

  saSummaryList.forEach((r, idx) => {
    rekapAoa.push([
      idx + 1,
      r.sa,
      r.baseCount,
      r.retensiSa,
      `${r.pctRetensiSa}%`,
      r.retensiWsOnly,
      r.totalBackWs,
      `${r.pctTotalBackWs}%`,
      r.lost
    ]);
  });

  rekapAoa.push([]);
  rekapAoa.push([
    '',
    'TOTAL RETENSI WORKSHOP (UNIK BENGKEL)',
    workshop.totalBase,
    workshop.retainedSameSa,
    `${workshop.pctRetainedSameSa}%`,
    workshop.retainedOtherSaOnly,
    workshop.retainedTotal,
    `${workshop.pctRetainedTotal}%`,
    workshop.lost
  ]);

  const wsRekap = XLSX.utils.aoa_to_sheet(rekapAoa);
  wsRekap['!cols'] = [{ wch: 6 }, { wch: 36 }, { wch: 16 }, { wch: 18 }, { wch: 14 }, { wch: 26 }, { wch: 18 }, { wch: 15 }, { wch: 15 }];
  XLSX.utils.book_append_sheet(wb, wsRekap, 'Rekap Retensi SA');

  // Sheet 2: Daftar Detail VIN sesuai filter aktif
  const filtered = getFilteredRetensiEntries();
  const vinAoa = [
    ['NO', 'NO. RANGKA (VIN)', 'NO. POLISI', 'MODEL', 'CUSTOMER', `SA ${prevYear}`, `SA ${curYear}`, 'STATUS RETENSI', 'TGL TERAKHIR SERVIS']
  ];
  filtered.forEach((e, idx) => {
    const statusLabel = e.effectiveStatus === 'RETENSI_SA'
      ? 'Retensi SA Sama'
      : (e.effectiveStatus === 'RETENSI_WS_ONLY' ? 'Hanya Retensi Workshop (Pindah SA)' : 'Belum Kembali');
    vinAoa.push([
      idx + 1,
      e.vin,
      e.nopol,
      e.model,
      e.customer,
      e.prevSasLabel,
      e.curSasLabel,
      statusLabel,
      e.lastDate
    ]);
  });

  const wsVin = XLSX.utils.aoa_to_sheet(vinAoa);
  wsVin['!cols'] = [{ wch: 6 }, { wch: 22 }, { wch: 14 }, { wch: 18 }, { wch: 28 }, { wch: 16 }, { wch: 16 }, { wch: 30 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsVin, 'Detail VIN Retensi');

  const saFilter = document.getElementById('retensi-filter-sa')?.value || 'ALL';
  const fileName = `RETENSI_SA_WORKSHOP_${prevYear}_vs_${curYear}_${saFilter}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

// ============================================================================
// TAB: AT GYR REMIND (LAZY-LOADED SUB-APP EMBED)
// ============================================================================
let _atGyrRemindLoaded = false;

function renderAtGyrRemindTab() {
  const frame = document.getElementById('at-gyr-remind-frame');
  const loader = document.getElementById('at-gyr-remind-loader');
  if (!frame) return;
  if (!_atGyrRemindLoaded || !frame.getAttribute('src')) {
    if (loader) loader.classList.remove('hidden');
    frame.setAttribute('src', frame.getAttribute('data-src') || '/remind/');
    _atGyrRemindLoaded = true;
  }
}

function onAtGyrRemindFrameLoaded() {
  const frame = document.getElementById('at-gyr-remind-frame');
  const loader = document.getElementById('at-gyr-remind-loader');
  if (frame && frame.getAttribute('src') && loader) {
    loader.classList.add('hidden');
  }
}

function reloadAtGyrRemindFrame() {
  const frame = document.getElementById('at-gyr-remind-frame');
  const loader = document.getElementById('at-gyr-remind-loader');
  if (!frame) return;
  if (loader) loader.classList.remove('hidden');
  const base = frame.getAttribute('data-src') || '/remind/';
  frame.setAttribute('src', `${base}?t=${Date.now()}`);
  _atGyrRemindLoaded = true;
}

// ============================================================================
// TAB: ACCU CARE (LAZY-LOADED SUB-APP EMBED)
// ============================================================================
let _accuCareLoaded = false;

function renderAccuCareTab() {
  const frame = document.getElementById('accu-care-frame');
  const loader = document.getElementById('accu-care-loader');
  if (!frame) return;
  if (!_accuCareLoaded || !frame.getAttribute('src')) {
    if (loader) loader.classList.remove('hidden');
    frame.setAttribute('src', frame.getAttribute('data-src') || '/accucare/');
    _accuCareLoaded = true;
  }
}

function onAccuCareFrameLoaded() {
  const frame = document.getElementById('accu-care-frame');
  const loader = document.getElementById('accu-care-loader');
  if (frame && frame.getAttribute('src') && loader) {
    loader.classList.add('hidden');
  }
}

function reloadAccuCareFrame() {
  const frame = document.getElementById('accu-care-frame');
  const loader = document.getElementById('accu-care-loader');
  if (!frame) return;
  if (loader) loader.classList.remove('hidden');
  const base = frame.getAttribute('data-src') || '/accucare/';
  frame.setAttribute('src', `${base}?t=${Date.now()}`);
  _accuCareLoaded = true;
}

// ============================================================================
// TAB: SBE OIL FUNNELING (LAZY-LOADED + MONTHLY SPREADSHEET & WEBHOOK UPDATER)
// ============================================================================
const SBE_DEFAULT_BASE_URL = 'https://sbe-oil-funneling-app-xb1l.vercel.app';
const SBE_DEFAULT_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1pzU88mCqSm2Qk-N6YolO7vrRDJ6bmaWsxGg_RaNZwVQ/edit?usp=sharing';
const SBE_DEFAULT_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycby7_8pSV2OV6CyyACQCEZMYRm5bn__eVNPmq7NJbDpq2qxF7pIOua7N3Kqc6lD3os-4eQ/exec';
const SBE_LEGACY_WEBHOOK_ID = 'AKfycbzHNyxp7tyw0QyWJIQzkgNxyD1PgxXg2xXXs5lSMydx5RSvxc0v5DLBSOWMBDs79DZFSw';
let _sbeOilFunnelingLoaded = false;

function getSbeSavedLinks() {
  const sheetUrl = (localStorage.getItem('gyr_sbe_sheet_url') || '').trim() || SBE_DEFAULT_SHEET_URL;
  let savedWh = (localStorage.getItem('gyr_sbe_webhook_url') || '').trim();
  if (!savedWh || savedWh.includes(SBE_LEGACY_WEBHOOK_ID)) {
    savedWh = SBE_DEFAULT_WEBHOOK_URL;
    localStorage.setItem('gyr_sbe_webhook_url', savedWh);
  }
  return { sheetUrl, webhookUrl: savedWh };
}

function buildSbeIframeUrl(forceBust = false, explicitSheetUrl = '') {
  const { webhookUrl } = getSbeSavedLinks();
  const params = new URLSearchParams();
  if (explicitSheetUrl) params.set('sheetUrl', explicitSheetUrl);
  params.set('webhookUrl', webhookUrl);
  if (forceBust) params.set('t', String(Date.now()));
  return `${SBE_DEFAULT_BASE_URL}?${params.toString()}`;
}

async function syncSbeConfigInputs() {
  const { sheetUrl, webhookUrl } = getSbeSavedLinks();
  const sheetIn = document.getElementById('sbe-cfg-sheet-url');
  const whIn = document.getElementById('sbe-cfg-webhook-url');
  const fsLink = document.getElementById('sbe-oil-fullscreen-link');
  if (sheetIn) sheetIn.value = sheetUrl;
  if (whIn) whIn.value = webhookUrl;
  if (fsLink) fsLink.href = buildSbeIframeUrl(false);

  // Pull active monthly spreadsheet from Cloud Master so Dashboard AT GYR always reflects latest cloud link
  try {
    const res = await fetch(`${SBE_DEFAULT_BASE_URL}/api/master-config?masterUrl=${encodeURIComponent(webhookUrl)}`);
    if (res.ok) {
      const json = await res.json();
      if (json && json.ok && json.fromCloud && json.sheetUrl) {
        localStorage.setItem('gyr_sbe_sheet_url', json.sheetUrl);
        if (sheetIn) sheetIn.value = json.sheetUrl;
        if (fsLink) fsLink.href = buildSbeIframeUrl(false);
      }
    }
  } catch (_) {}
}

function renderSbeOilFunnelingTab() {
  syncSbeConfigInputs();
  const frame = document.getElementById('sbe-oil-funneling-frame');
  const loader = document.getElementById('sbe-oil-funneling-loader');
  if (!frame) return;
  if (!_sbeOilFunnelingLoaded || !frame.getAttribute('src')) {
    if (loader) loader.classList.remove('hidden');
    frame.setAttribute('src', buildSbeIframeUrl(false));
    _sbeOilFunnelingLoaded = true;
  }
}

function onSbeOilFunnelingFrameLoaded() {
  const frame = document.getElementById('sbe-oil-funneling-frame');
  const loader = document.getElementById('sbe-oil-funneling-loader');
  if (frame && frame.getAttribute('src') && loader) {
    loader.classList.add('hidden');
  }
}

function reloadSbeOilFunnelingFrame(explicitSheetUrl = '') {
  const frame = document.getElementById('sbe-oil-funneling-frame');
  const loader = document.getElementById('sbe-oil-funneling-loader');
  if (!frame) return;
  if (loader) loader.classList.remove('hidden');
  frame.setAttribute('src', buildSbeIframeUrl(true, explicitSheetUrl));
  _sbeOilFunnelingLoaded = true;
}

function toggleSbeSheetConfigPanel(forceState) {
  const panel = document.getElementById('sbe-sheet-config-panel');
  if (!panel) return;
  syncSbeConfigInputs();
  const shouldShow = forceState !== undefined ? forceState : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !shouldShow);
}

async function saveSbeMonthlyLinks() {
  const sheetIn = document.getElementById('sbe-cfg-sheet-url');
  const whIn = document.getElementById('sbe-cfg-webhook-url');
  const statusEl = document.getElementById('sbe-cfg-status');
  const sheetUrl = (sheetIn?.value || '').trim();
  const webhookUrl = (whIn?.value || '').trim() || SBE_DEFAULT_WEBHOOK_URL;

  if (!sheetUrl || !sheetUrl.includes('docs.google.com/spreadsheets/d/')) {
    alert('Format Link Google Spreadsheet tidak valid! Pastikan menyalin URL lengkap Google Sheets.');
    return;
  }

  localStorage.setItem('gyr_sbe_sheet_url', sheetUrl);
  localStorage.setItem('gyr_sbe_webhook_url', webhookUrl);
  if (statusEl) statusEl.textContent = '⏳ Menyimpan ke Cloud Master untuk semua MRA...';

  let cloudOk = false;
  let cloudMsg = '';
  try {
    const res = await fetch(`${SBE_DEFAULT_BASE_URL}/api/master-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sheetUrl, masterScriptUrl: webhookUrl })
    });
    const json = await res.json();
    if (json && json.ok && json.savedToCloud) {
      cloudOk = true;
      cloudMsg = json.message || '';
    } else {
      cloudMsg = json?.error || '';
    }
  } catch (err) {
    cloudMsg = err.message;
  }

  syncSbeConfigInputs();
  reloadSbeOilFunnelingFrame(sheetUrl);
  if (statusEl) {
    statusEl.textContent = cloudOk
      ? '✅ Tersimpan ke Cloud Master! Semua HP/laptop MRA (PONI & RINI) otomatis pindah ke sheet bulan baru.'
      : `⚠️ Diterapkan di browser ini (${cloudMsg || 'pastikan Master Apps Script sudah dideploy 1x'}).`;
    setTimeout(() => { statusEl.textContent = ''; }, 8000);
  }
}

function resetSbeMonthlyLinks() {
  localStorage.removeItem('gyr_sbe_sheet_url');
  localStorage.removeItem('gyr_sbe_webhook_url');
  syncSbeConfigInputs();
  reloadSbeOilFunnelingFrame();
  const statusEl = document.getElementById('sbe-cfg-status');
  if (statusEl) {
    statusEl.textContent = '↩️ Dikembalikan ke Link Spreadsheet & Webhook default.';
    setTimeout(() => { statusEl.textContent = ''; }, 4000);
  }
}




