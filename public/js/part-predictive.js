// ============================================================================
// PART PREDICTIVE — FRONTEND CONTROLLER (Lazy-Loaded + Cached)
// ============================================================================

let ppData = null;
let ppLoading = false;
let ppActiveSubTab = 'matrix'; // 'matrix' | 'behavior' | 'vin'
let ppSelectedYear = 'ALL';    // 'ALL' | '2025' | '2026' | ...
let ppChartOverview = null;
let ppChartCurve = null;
let ppVinFiltered = [];
let ppVinPage = 1;
const PP_VIN_PAGE_SIZE = 50;
let ppVinSearchTimer = null;

const PP_MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function ppFormatYmShort(ym) {
  if (!ym || ym.length < 7) return ym || '-';
  const yr = ym.slice(2, 4);
  const mIdx = parseInt(ym.slice(5, 7), 10) - 1;
  return `${PP_MONTH_SHORT_ID[mIdx] || ym.slice(5, 7)} ${yr}`;
}

function ppFmtNum(n) {
  if (n === null || n === undefined || isNaN(n)) return '0';
  return Number(n).toLocaleString('id-ID');
}

function ppFmtPct(n) {
  if (n === null || n === undefined || isNaN(n)) return '0,00%';
  return Number(n).toFixed(2).replace('.', ',') + '%';
}

function ppEscHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PP_CUSTOMER_PART_LABELS = {
  'Accu': 'Aki / Baterai',
  'FR Pad': 'Kampas Rem Depan',
  'RR Brake': 'Kampas Rem Belakang',
  'Wiper Blade': 'Karet Wiper',
  'Ribbed Belt': 'Tali Kipas (Fan Belt)',
  'Motor Fan': 'Motor Fan Radiator',
  'Fuel Filter': 'Filter Bahan Bakar',
  'Servis Alternator': 'Pengecekan / Servis Alternator',
  'Servis Starter': 'Pengecekan / Servis Dinamo Starter'
};

function ppCustomerPartName(key) {
  return PP_CUSTOMER_PART_LABELS[key] || key;
}

function ppBuildWaLink(phoneStr, vinObj) {
  if (!phoneStr) return '';
  const firstPhone = String(phoneStr).split('/')[0].replace(/[^\d]/g, '');
  if (firstPhone.length < 8) return '';
  let waNum = firstPhone;
  if (waNum.startsWith('0')) waNum = '62' + waNum.slice(1);
  else if (!waNum.startsWith('62')) waNum = '62' + waNum;

  const rawParts = [...(vinObj.due || []), ...(vinObj.soon || [])].slice(0, 4);
  const partsText = rawParts.map(ppCustomerPartName).join(', ');
  const accuNote = vinObj.accu?.st === 'RECHARGE'
    ? ` (termasuk pengecekan ulang Aki karena pemeriksaan Midtronics ${vinObj.accu.dt || 'sebelumnya'} tercatat Good Recharge)`
    : '';
  const kmInfo = vinObj.ekm ? ` (est. ${ppFmtNum(vinObj.ekm)} km)` : '';
  const msg = encodeURIComponent(
    `Halo Bapak/Ibu ${vinObj.cp || vinObj.c || ''}, kami dari Agung Toyota Gianyar. ` +
    `Menginformasikan kendaraan ${vinObj.m || ''} (${vinObj.np || vinObj.v})${kmInfo} berdasarkan umur & pemakaiannya ` +
    `direkomendasikan pengecekan/penggantian: ${partsText}${accuNote} agar kendaraan tetap prima & aman. ` +
    `Apakah berkenan kami bantu jadwalkan booking servis?`
  );
  return `https://wa.me/${waNum}?text=${msg}`;
}

async function renderPartPredictiveTab() {
  if (ppData) {
    renderPartPredictiveAll();
    return;
  }
  await loadPartPredictiveData(false);
}

async function refreshPartPredictiveData() {
  await loadPartPredictiveData(true);
}

async function loadPartPredictiveData(forceRefresh = false) {
  if (ppLoading) return;
  ppLoading = true;

  const loadingBox = document.getElementById('pp-loading-box');
  const errorBox = document.getElementById('pp-error-box');
  const mainContent = document.getElementById('pp-main-content');
  const refreshIcon = document.getElementById('pp-refresh-icon');
  const cacheBadge = document.getElementById('pp-cache-badge');

  if (loadingBox && (!ppData || forceRefresh)) loadingBox.classList.remove('hidden');
  if (errorBox) errorBox.classList.add('hidden');
  if (mainContent && !ppData) mainContent.classList.add('hidden');
  if (refreshIcon) refreshIcon.classList.add('fa-spin');

  try {
    const url = forceRefresh ? '/api/part-predictive?refresh=1' : '/api/part-predictive';
    const resp = await fetch(url);
    const cacheStatus = resp.headers.get('X-Part-Predictive-Cache') || '';
    const json = await resp.json();
    if (!resp.ok || !json.success || !json.data) {
      throw new Error(json.error || `HTTP ${resp.status}`);
    }

    ppData = json.data;
    if (cacheBadge) {
      cacheBadge.textContent = cacheStatus === 'HIT'
        ? `Cache Instan • Hitung ${ppData.meta.computeMs} ms`
        : `Live Sync • Hitung ${ppData.meta.computeMs} ms`;
      cacheBadge.classList.remove('hidden');
    }

    initPartPredictiveControls();
    if (loadingBox) loadingBox.classList.add('hidden');
    if (errorBox) errorBox.classList.add('hidden');
    if (mainContent) mainContent.classList.remove('hidden');

    renderPartPredictiveAll();
  } catch (err) {
    console.error('[Part Predictive] Load failed:', err);
    if (loadingBox) loadingBox.classList.add('hidden');
    if (errorBox) {
      errorBox.classList.remove('hidden');
      const msgEl = document.getElementById('pp-error-msg');
      if (msgEl) msgEl.textContent = err.message || 'Gagal mengambil data dari Google Sheets.';
    }
  } finally {
    ppLoading = false;
    if (refreshIcon) refreshIcon.classList.remove('fa-spin');
  }
}

function initPartPredictiveControls() {
  if (!ppData) return;
  const meta = ppData.meta;

  // Period badge
  const periodBadge = document.getElementById('pp-period-badge');
  if (periodBadge && meta.months.length) {
    periodBadge.textContent = `${ppFormatYmShort(meta.months[0])} – ${ppFormatYmShort(meta.months[meta.months.length - 1])} • Auto-Behavior`;
  }

  // VIN pill count
  const vinPill = document.getElementById('pp-vin-count-pill');
  if (vinPill) vinPill.textContent = ppFmtNum(meta.totalVinsWithPrediction);

  // Year filter buttons
  const yrWrap = document.getElementById('pp-year-filter-wrap');
  if (yrWrap) {
    const btns = [`<button onclick="setPartPredictiveYear('ALL')" id="pp-yr-btn-ALL" class="pp-yr-btn px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer">Semua (${meta.years.join('–')})</button>`];
    for (const yr of meta.years) {
      btns.push(`<button onclick="setPartPredictiveYear('${yr}')" id="pp-yr-btn-${yr}" class="pp-yr-btn px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer">${yr}</button>`);
    }
    yrWrap.innerHTML = btns.join('');
    updatePpYearButtonStyles();
  }

  // Behavior Curve selectors
  const curveModelSel = document.getElementById('pp-curve-model');
  if (curveModelSel) {
    const opts = ['<option value="GLOBAL">SEMUA MODEL (Global AT Gianyar)</option>'];
    for (const m of ppData.modelBehavior) {
      if (m.visits >= 150) {
        opts.push(`<option value="${ppEscHtml(m.model)}">${ppEscHtml(m.model)} (${ppFmtNum(m.visits)} kunjungan)</option>`);
      }
    }
    curveModelSel.innerHTML = opts.join('');
  }

  const curvePartSel = document.getElementById('pp-curve-part');
  if (curvePartSel) {
    curvePartSel.innerHTML = ppData.categories.map(c =>
      `<option value="${ppEscHtml(c.key)}">${ppEscHtml(c.key)} (${c.basis === 'months' ? 'Basis Umur/Bulan' : 'Basis KM'})</option>`
    ).join('');
  }

  // VIN Filter dropdowns
  const vinSaSel = document.getElementById('pp-vin-filter-sa');
  if (vinSaSel) {
    const saCounts = {};
    for (const v of ppData.vinPredictions) {
      const sa = String(v.sa || '').trim() || '-';
      if (sa !== '-') saCounts[sa] = (saCounts[sa] || 0) + 1;
    }
    const sortedSa = Object.entries(saCounts).sort((a, b) => b[1] - a[1]);
    vinSaSel.innerHTML = '<option value="ALL">Semua SA</option>' +
      sortedSa.map(([s, c]) => `<option value="${ppEscHtml(s)}">SA: ${ppEscHtml(s)} (${ppFmtNum(c)} VIN)</option>`).join('');
  }

  const vinModelSel = document.getElementById('pp-vin-filter-model');
  if (vinModelSel) {
    const modelCounts = {};
    for (const v of ppData.vinPredictions) {
      modelCounts[v.m] = (modelCounts[v.m] || 0) + 1;
    }
    const sorted = Object.entries(modelCounts).sort((a, b) => b[1] - a[1]);
    vinModelSel.innerHTML = '<option value="ALL">Semua Model</option>' +
      sorted.map(([m, c]) => `<option value="${ppEscHtml(m)}">${ppEscHtml(m)} (${ppFmtNum(c)} VIN)</option>`).join('');
  }

  const vinPartSel = document.getElementById('pp-vin-filter-part');
  if (vinPartSel) {
    vinPartSel.innerHTML = '<option value="ALL">Semua Prediksi Part</option>' +
      ppData.categories.map(c => `<option value="${ppEscHtml(c.key)}">${ppEscHtml(c.key)}</option>`).join('');
  }

  const vinMonthSel = document.getElementById('pp-vin-filter-month');
  if (vinMonthSel) {
    const revMonths = [...meta.months].reverse();
    vinMonthSel.innerHTML = '<option value="ALL">Semua Bulan Kunjungan Terakhir</option>' +
      revMonths.map(ym => `<option value="${ym}">${ppFormatYmShort(ym)} (${ym})</option>`).join('');
  }

  // Footnote
  const foot = document.getElementById('pp-meta-footnote');
  if (foot) {
    const tabsS = (meta.tabsLoaded?.sales || []).join(', ');
    const tabsP = (meta.tabsLoaded?.parts || []).join(', ');
    foot.textContent = `Tab aktif: [${tabsS}] × [${tabsP}] • Total ${ppFmtNum(meta.totalSalesRows)} baris penjualan, ${ppFmtNum(meta.matchedPartLines)} baris part cocok, ${ppFmtNum(meta.totalUniqueVins)} VIN unik, median laju ${String(meta.medianKmPerDay).replace('.', ',')} km/hari, TWC dikeluarkan: ${ppFmtNum(meta.twcExcluded)} kejadian.`;
  }
}

function updatePpYearButtonStyles() {
  document.querySelectorAll('.pp-yr-btn').forEach(btn => {
    const isAct = btn.id === `pp-yr-btn-${ppSelectedYear}`;
    btn.className = isAct
      ? 'pp-yr-btn px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer bg-cyan-500 text-slate-950 shadow-sm'
      : 'pp-yr-btn px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer bg-slate-100 text-slate-700 hover:bg-slate-200';
  });
}

function setPartPredictiveYear(yr) {
  ppSelectedYear = yr;
  updatePpYearButtonStyles();
  renderPpKpiCards();
  renderPpMatrixTab();
}

function switchPartPredictiveSubTab(subTab) {
  ppActiveSubTab = subTab;
  const tabs = ['matrix', 'behavior', 'vin'];
  for (const t of tabs) {
    const btn = document.getElementById(`pp-subtab-${t}`);
    const panel = document.getElementById(`pp-panel-${t}`);
    const active = t === subTab;
    if (panel) panel.classList.toggle('hidden', !active);
    if (btn) {
      btn.className = active
        ? 'pp-subtab-btn px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer bg-slate-900 text-white shadow-sm flex items-center space-x-2'
        : 'pp-subtab-btn px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center space-x-2';
    }
  }
  const yrWrap = document.getElementById('pp-year-filter-wrap');
  if (yrWrap) yrWrap.classList.toggle('hidden', subTab !== 'matrix');

  if (subTab === 'matrix') renderPpMatrixTab();
  else if (subTab === 'behavior') renderPpBehaviorTab();
  else if (subTab === 'vin') applyPpVinFilters();
}

function renderPartPredictiveAll() {
  if (!ppData) return;
  renderPpKpiCards();
  if (ppActiveSubTab === 'matrix') renderPpMatrixTab();
  else if (ppActiveSubTab === 'behavior') renderPpBehaviorTab();
  else if (ppActiveSubTab === 'vin') applyPpVinFilters();
}

function getPpActivePeriodStats() {
  if (!ppData) return { potensi: 0, ganti: 0, pct: 0, gantiDariPotensi: 0, purePct: 0, label: '' };
  if (ppSelectedYear === 'ALL') {
    const t = ppData.grandTotals.total;
    const ms = ppData.meta.months;
    return {
      ...t,
      label: ms.length ? `${ppFormatYmShort(ms[0])} – ${ppFormatYmShort(ms[ms.length - 1])}` : 'Semua Periode'
    };
  }
  const y = ppData.grandTotals.byYear[ppSelectedYear] || { potensi: 0, ganti: 0, pct: 0, gantiDariPotensi: 0, purePct: 0, monthsCount: 0 };
  return {
    ...y,
    label: `Tahun ${ppSelectedYear} (${y.monthsCount || 0} bulan)`
  };
}

function renderPpKpiCards() {
  const container = document.getElementById('pp-kpi-cards');
  if (!container || !ppData) return;
  const st = getPpActivePeriodStats();
  const meta = ppData.meta;
  const captureRate = st.ganti > 0 ? ((st.gantiDariPotensi / st.ganti) * 100) : 0;

  // Find highest conversion part in selected period
  let bestPart = { name: '-', pct: -1, ganti: 0 };
  for (const row of ppData.monthlyMatrix) {
    const src = ppSelectedYear === 'ALL' ? row.total : (row.byYear[ppSelectedYear] || { pct: 0, ganti: 0 });
    if (src.pct > bestPart.pct && src.ganti > 0) {
      bestPart = { name: row.part, pct: src.pct, ganti: src.ganti };
    }
  }

  container.innerHTML = `
    <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden">
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-black uppercase tracking-wider text-slate-500">Total Potensi Part</span>
        <span class="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><i class="fa-solid fa-layer-group"></i></span>
      </div>
      <div class="text-2xl sm:text-3xl font-black text-slate-900 mt-2">${ppFmtNum(st.potensi)}</div>
      <div class="text-[11px] font-bold text-indigo-600 mt-1">${ppEscHtml(st.label)} &bull; 9 Kategori Part</div>
    </div>

    <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden">
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-black uppercase tracking-wider text-slate-500">Total Part Change (Ganti)</span>
        <span class="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><i class="fa-solid fa-wrench"></i></span>
      </div>
      <div class="text-2xl sm:text-3xl font-black text-emerald-700 mt-2">${ppFmtNum(st.ganti)}</div>
      <div class="text-[11px] font-bold text-slate-500 mt-1">
        Dari Potensi: <span class="text-emerald-700 font-black">${ppFmtNum(st.gantiDariPotensi)}</span> (${ppFmtPct(captureRate)} akurasi tangkap)
      </div>
    </div>

    <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden">
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-black uppercase tracking-wider text-slate-500">Rasio Konversi (Ganti/Potensi)</span>
        <span class="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center"><i class="fa-solid fa-percent"></i></span>
      </div>
      <div class="text-2xl sm:text-3xl font-black text-amber-600 mt-2">${ppFmtPct(st.pct)}</div>
      <div class="text-[11px] font-bold text-slate-500 mt-1">
        Tertinggi: <span class="text-slate-800 font-black">${ppEscHtml(bestPart.name)}</span> (${ppFmtPct(bestPart.pct)})
      </div>
    </div>

    <div class="bg-gradient-to-br from-cyan-950 to-slate-900 p-5 rounded-2xl border border-cyan-800 shadow-sm text-white relative overflow-hidden cursor-pointer hover:brightness-110 transition" onclick="switchPartPredictiveSubTab('vin')">
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-black uppercase tracking-wider text-cyan-300">VIN Siap Follow-Up</span>
        <span class="w-9 h-9 rounded-xl bg-cyan-400/20 text-cyan-300 flex items-center justify-center"><i class="fa-solid fa-phone-volume"></i></span>
      </div>
      <div class="text-2xl sm:text-3xl font-black text-white mt-2">${ppFmtNum(meta.totalVinsWithPrediction)} <span class="text-xs font-bold text-cyan-300">VIN</span></div>
      <div class="text-[11px] font-bold text-cyan-200/90 mt-1">
        Dari ${ppFmtNum(meta.totalUniqueVins)} total VIN &bull; Klik untuk buka daftar &rarr;
      </div>
    </div>
  `;
}

// ============================================================================
// SUB-TAB 1: POTENSI VS GANTI (EXCEL FORMAT)
// ============================================================================
function renderPpMatrixTab() {
  if (!ppData) return;
  const activeMonths = ppSelectedYear === 'ALL'
    ? ppData.meta.months
    : ppData.meta.months.filter(m => m.startsWith(ppSelectedYear));

  // 1. Overview Chart (Potensi vs Ganti + % Konversi line)
  const chartSub = document.getElementById('pp-chart-subtitle');
  if (chartSub) chartSub.textContent = getPpActivePeriodStats().label;

  const labels = ppData.monthlyMatrix.map(r => r.part);
  const potData = ppData.monthlyMatrix.map(r => ppSelectedYear === 'ALL' ? r.total.potensi : (r.byYear[ppSelectedYear]?.potensi || 0));
  const ganData = ppData.monthlyMatrix.map(r => ppSelectedYear === 'ALL' ? r.total.ganti : (r.byYear[ppSelectedYear]?.ganti || 0));
  const pctData = ppData.monthlyMatrix.map(r => ppSelectedYear === 'ALL' ? r.total.pct : (r.byYear[ppSelectedYear]?.pct || 0));

  const ctx = document.getElementById('chart-pp-overview');
  if (ctx) {
    if (ppChartOverview) ppChartOverview.destroy();
    ppChartOverview = new Chart(ctx, {
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: 'Potensi',
            data: potData,
            backgroundColor: 'rgba(99, 102, 241, 0.25)',
            borderColor: '#4f46e5',
            borderWidth: 1.5,
            borderRadius: 6,
            yAxisID: 'y'
          },
          {
            type: 'bar',
            label: 'Part Change (Ganti)',
            data: ganData,
            backgroundColor: 'rgba(16, 185, 129, 0.85)',
            borderColor: '#059669',
            borderWidth: 1,
            borderRadius: 6,
            yAxisID: 'y'
          },
          {
            type: 'line',
            label: '% Konversi',
            data: pctData,
            borderColor: '#f59e0b',
            backgroundColor: '#f59e0b',
            borderWidth: 2.5,
            pointRadius: 4,
            tension: 0.25,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { font: { weight: 'bold', size: 11 } } },
          tooltip: {
            callbacks: {
              label: (c) => c.dataset.yAxisID === 'y1'
                ? `${c.dataset.label}: ${ppFmtPct(c.parsed.y)}`
                : `${c.dataset.label}: ${ppFmtNum(c.parsed.y)}`
            }
          }
        },
        scales: {
          x: { ticks: { font: { size: 10, weight: 'bold' } }, grid: { display: false } },
          y: { beginAtZero: true, title: { display: true, text: 'Jumlah Unit', font: { size: 10, weight: 'bold' } } },
          y1: {
            beginAtZero: true,
            position: 'right',
            grid: { drawOnChartArea: false },
            ticks: { callback: v => v + '%' },
            title: { display: true, text: '% Konversi', font: { size: 10, weight: 'bold' } }
          }
        }
      }
    });
  }

  // 2. Yearly Summary Table (RASIO KONVERSI PART CHANGE vs POTENSI PER TAHUN)
  const years = ppData.meta.years;
  const yThead = document.getElementById('pp-yearly-thead');
  const yTbody = document.getElementById('pp-yearly-tbody');
  if (yThead && yTbody) {
    let h1 = `<tr><th rowspan="2" class="py-2 px-3 border-r border-slate-700">Part</th>`;
    let h2 = `<tr>`;
    years.forEach((yr, idx) => {
      const bg = idx % 2 === 0 ? 'bg-indigo-900' : 'bg-cyan-900';
      const mc = ppData.grandTotals.byYear[yr]?.monthsCount || 0;
      h1 += `<th colspan="3" class="py-1.5 px-2 text-center border-r border-slate-700 ${bg}">${yr} (${mc} Bln)</th>`;
      h2 += `<th class="py-1.5 px-2 text-right bg-slate-800 text-[10px]">Potensi</th>
             <th class="py-1.5 px-2 text-right bg-slate-800 text-[10px]">Ganti</th>
             <th class="py-1.5 px-2 text-right bg-slate-800 text-amber-300 text-[10px] border-r border-slate-700">%</th>`;
    });
    h1 += `</tr>`;
    h2 += `</tr>`;
    yThead.innerHTML = h1 + h2;

    const rowsHtml = ppData.monthlyMatrix.map(r => {
      let cols = `<td class="py-2 px-3 font-black text-slate-900 border-r border-slate-200">${ppEscHtml(r.part)}</td>`;
      for (const yr of years) {
        const y = r.byYear[yr] || { potensi: 0, ganti: 0, pct: 0 };
        cols += `<td class="py-2 px-2 text-right text-slate-600">${ppFmtNum(y.potensi)}</td>
                 <td class="py-2 px-2 text-right font-bold text-emerald-700">${ppFmtNum(y.ganti)}</td>
                 <td class="py-2 px-2 text-right font-black text-indigo-700 border-r border-slate-200">${ppFmtPct(y.pct)}</td>`;
      }
      return `<tr class="hover:bg-slate-50">${cols}</tr>`;
    });

    let totCols = `<td class="py-2.5 px-3 font-black text-slate-950 border-r border-slate-300">TOTAL</td>`;
    for (const yr of years) {
      const y = ppData.grandTotals.byYear[yr] || { potensi: 0, ganti: 0, pct: 0 };
      totCols += `<td class="py-2.5 px-2 text-right font-black text-slate-900">${ppFmtNum(y.potensi)}</td>
                  <td class="py-2.5 px-2 text-right font-black text-emerald-800">${ppFmtNum(y.ganti)}</td>
                  <td class="py-2.5 px-2 text-right font-black text-amber-700 border-r border-slate-300">${ppFmtPct(y.pct)}</td>`;
    }
    rowsHtml.push(`<tr class="bg-slate-100 border-t-2 border-slate-300">${totCols}</tr>`);
    yTbody.innerHTML = rowsHtml.join('');
  }

  // 3. Monthly Matrix Table (Exact Excel: Potensi | Ganti | % per month + Total)
  const rangeLbl = document.getElementById('pp-matrix-range-label');
  if (rangeLbl && activeMonths.length) {
    rangeLbl.textContent = `${ppFormatYmShort(activeMonths[0])} – ${ppFormatYmShort(activeMonths[activeMonths.length - 1])} (${activeMonths.length} Bulan)`;
  }

  const mThead = document.getElementById('pp-monthly-thead');
  const mTbody = document.getElementById('pp-monthly-tbody');
  if (mThead && mTbody) {
    let h1 = `<tr><th rowspan="2" class="py-2 px-3 text-left sticky left-0 z-20 bg-slate-900 border-r border-slate-700 min-w-[140px]">Part</th>`;
    let h2 = `<tr>`;
    activeMonths.forEach((ym, idx) => {
      const isYr2 = ym.startsWith('2026') || Number(ym.slice(0, 4)) % 2 === 0;
      const bg = isYr2 ? 'bg-cyan-950' : 'bg-indigo-950';
      h1 += `<th colspan="3" class="py-1.5 px-2 text-center border-r border-slate-700 ${bg}">${ppFormatYmShort(ym)}</th>`;
      h2 += `<th class="py-1 px-1.5 text-[10px] bg-slate-800 text-slate-300">Pot</th>
             <th class="py-1 px-1.5 text-[10px] bg-slate-800 text-emerald-300">Gnt</th>
             <th class="py-1 px-1.5 text-[10px] bg-slate-800 text-amber-300 border-r border-slate-700">%</th>`;
    });
    h1 += `<th colspan="3" class="py-1.5 px-2 text-center bg-amber-600 text-slate-950">TOTAL</th></tr>`;
    h2 += `<th class="py-1 px-2 text-[10px] bg-amber-500 text-slate-950">Potensi</th>
           <th class="py-1 px-2 text-[10px] bg-amber-500 text-slate-950">Ganti</th>
           <th class="py-1 px-2 text-[10px] bg-amber-500 text-slate-950">%</th></tr>`;
    mThead.innerHTML = h1 + h2;

    const bodyRows = ppData.monthlyMatrix.map(row => {
      let sumP = 0, sumG = 0;
      let tds = `<td class="py-2 px-3 text-left font-black text-slate-900 sticky left-0 z-10 bg-white border-r border-slate-200">${ppEscHtml(row.part)}</td>`;
      for (const ym of activeMonths) {
        const cell = row.byMonth[ym] || { potensi: 0, ganti: 0, pct: 0 };
        sumP += cell.potensi;
        sumG += cell.ganti;
        const pctColor = cell.pct >= 10 ? 'text-emerald-700 font-black' : (cell.pct >= 5 ? 'text-indigo-700 font-bold' : 'text-slate-500');
        tds += `<td class="py-2 px-1.5 text-slate-600">${ppFmtNum(cell.potensi)}</td>
                <td class="py-2 px-1.5 font-bold text-emerald-700">${ppFmtNum(cell.ganti)}</td>
                <td class="py-2 px-1.5 ${pctColor} border-r border-slate-200">${cell.pct.toFixed(1).replace('.', ',')}%</td>`;
      }
      const totPct = sumP > 0 ? (sumG / sumP) * 100 : 0;
      tds += `<td class="py-2 px-2 font-black bg-amber-50 text-slate-900">${ppFmtNum(sumP)}</td>
              <td class="py-2 px-2 font-black bg-amber-50 text-emerald-800">${ppFmtNum(sumG)}</td>
              <td class="py-2 px-2 font-black bg-amber-100 text-amber-900">${ppFmtPct(totPct)}</td>`;
      return `<tr class="hover:bg-slate-50">${tds}</tr>`;
    });

    // Grand Total row
    let gtP = 0, gtG = 0;
    let gtTds = `<td class="py-2.5 px-3 text-left font-black text-slate-950 sticky left-0 z-10 bg-slate-200 border-r border-slate-300">TOTAL</td>`;
    for (const ym of activeMonths) {
      const c = ppData.grandTotals.byMonth[ym] || { potensi: 0, ganti: 0, pct: 0 };
      gtP += c.potensi;
      gtG += c.ganti;
      gtTds += `<td class="py-2.5 px-1.5 font-black text-slate-900">${ppFmtNum(c.potensi)}</td>
                <td class="py-2.5 px-1.5 font-black text-emerald-800">${ppFmtNum(c.ganti)}</td>
                <td class="py-2.5 px-1.5 font-black text-indigo-800 border-r border-slate-300">${c.pct.toFixed(1).replace('.', ',')}%</td>`;
    }
    const gtPct = gtP > 0 ? (gtG / gtP) * 100 : 0;
    gtTds += `<td class="py-2.5 px-2 font-black bg-amber-200 text-slate-950">${ppFmtNum(gtP)}</td>
              <td class="py-2.5 px-2 font-black bg-amber-200 text-emerald-950">${ppFmtNum(gtG)}</td>
              <td class="py-2.5 px-2 font-black bg-amber-300 text-slate-950">${ppFmtPct(gtPct)}</td>`;
    bodyRows.push(`<tr class="bg-slate-100 border-t-2 border-slate-300">${gtTds}</tr>`);
    mTbody.innerHTML = bodyRows.join('');
  }

  // 4. Table 3: Ganti dari Potensi (Sheet 2 of Excel)
  const gThead = document.getElementById('pp-gdp-thead');
  const gTbody = document.getElementById('pp-gdp-tbody');
  if (gThead && gTbody) {
    gThead.innerHTML = `<tr>
      <th class="py-2 px-3 text-left sticky left-0 z-20 bg-emerald-950 border-r border-emerald-800 min-w-[140px]">Part</th>
      ${activeMonths.map(ym => `<th class="py-2 px-2 text-right border-r border-emerald-900/60">${ppFormatYmShort(ym)}</th>`).join('')}
      <th class="py-2 px-3 text-right bg-emerald-700 text-white">Total</th>
    </tr>`;

    const gdpRows = ppData.monthlyMatrix.map(row => {
      let sum = 0;
      const cells = activeMonths.map(ym => {
        const val = row.byMonth[ym]?.gantiDariPotensi || 0;
        sum += val;
        return `<td class="py-2 px-2 text-slate-700 border-r border-slate-100">${ppFmtNum(val)}</td>`;
      }).join('');
      return `<tr class="hover:bg-emerald-50/40">
        <td class="py-2 px-3 text-left font-black text-slate-900 sticky left-0 z-10 bg-white border-r border-slate-200">${ppEscHtml(row.part)}</td>
        ${cells}
        <td class="py-2 px-3 font-black bg-emerald-50 text-emerald-800">${ppFmtNum(sum)}</td>
      </tr>`;
    });

    let gtSum = 0;
    const gtCells = activeMonths.map(ym => {
      const v = ppData.grandTotals.byMonth[ym]?.gantiDariPotensi || 0;
      gtSum += v;
      return `<td class="py-2.5 px-2 font-black text-emerald-900 border-r border-slate-200">${ppFmtNum(v)}</td>`;
    }).join('');
    gdpRows.push(`<tr class="bg-emerald-50/80 border-t-2 border-emerald-200">
      <td class="py-2.5 px-3 text-left font-black text-emerald-950 sticky left-0 z-10 bg-emerald-100 border-r border-emerald-200">TOTAL</td>
      ${gtCells}
      <td class="py-2.5 px-3 font-black bg-emerald-200 text-emerald-950">${ppFmtNum(gtSum)}</td>
    </tr>`);
    gTbody.innerHTML = gdpRows.join('');
  }
}

// ============================================================================
// SUB-TAB 2: AUTO-BEHAVIOR PER MODEL & CURVE
// ============================================================================
function renderPpBehaviorTab() {
  if (!ppData) return;
  renderBehaviorCurveChart();

  const bThead = document.getElementById('pp-behavior-thead');
  const bTbody = document.getElementById('pp-behavior-tbody');
  if (!bThead || !bTbody) return;

  bThead.innerHTML = `<tr>
    <th class="py-2.5 px-3 sticky left-0 z-10 bg-slate-900 border-r border-slate-700">Model</th>
    <th class="py-2.5 px-3 text-right border-r border-slate-700">Kunjungan</th>
    ${ppData.categories.map(c => `<th class="py-2.5 px-2.5 text-center border-r border-slate-700">${ppEscHtml(c.key)}<div class="text-[9px] font-normal text-cyan-300">(${c.basis === 'months' ? 'Bulan' : 'KM'})</div></th>`).join('')}
  </tr>`;

  const fmtInt = (val, basis) => basis === 'months' ? `${val} bln` : `${(val / 1000).toLocaleString('id-ID')}k km`;

  // Row 0: GLOBAL baseline
  let html = `<tr class="bg-indigo-50/90 border-b-2 border-indigo-200">
    <td class="py-2.5 px-3 font-black text-indigo-950 sticky left-0 z-10 bg-indigo-100 border-r border-indigo-200">GLOBAL (Semua Model)</td>
    <td class="py-2.5 px-3 text-right font-black text-indigo-900 border-r border-indigo-200">${ppFmtNum(ppData.meta.totalNonPrtVisits)}</td>
    ${ppData.categories.map(c => {
      const g = ppData.globalBehavior[c.key];
      return `<td class="py-2.5 px-2.5 text-center border-r border-indigo-200" title="Sampel: ${g.totalGanti} ganti | Plateau: ${g.plateauRate}%">
        <div class="font-black text-indigo-900">${fmtInt(g.interval, c.basis)}</div>
        <div class="text-[9px] text-indigo-600 font-bold">n=${g.totalGanti} • ${g.plateauRate}%</div>
      </td>`;
    }).join('')}
  </tr>`;

  // Per-Model rows
  for (const m of ppData.modelBehavior) {
    html += `<tr class="hover:bg-slate-50">
      <td class="py-2 px-3 font-black text-slate-900 sticky left-0 z-10 bg-white border-r border-slate-200">${ppEscHtml(m.model)}</td>
      <td class="py-2 px-3 text-right font-bold text-slate-600 border-r border-slate-200">${ppFmtNum(m.visits)}</td>
      ${ppData.categories.map(c => {
        const p = m.parts[c.key];
        const isModel = p.source === 'Model';
        const badge = isModel
          ? `<span class="inline-block px-1 py-0.2 rounded bg-cyan-100 text-cyan-800 text-[9px] font-black ml-1">M</span>`
          : `<span class="inline-block px-1 py-0.2 rounded bg-slate-100 text-slate-500 text-[9px] font-bold ml-1">G</span>`;
        return `<td class="py-2 px-2.5 text-center border-r border-slate-100 ${isModel ? 'bg-cyan-50/40' : ''}" title="Sumber: ${p.source} | Sampel ganti model ini: ${p.sampleGanti} | Toleransi: ±${p.tol}">
          <div class="${isModel ? 'font-black text-slate-900' : 'font-semibold text-slate-500'}">${fmtInt(p.interval, c.basis)}${badge}</div>
          <div class="text-[9px] text-slate-400">n=${p.sampleGanti}</div>
        </td>`;
      }).join('')}
    </tr>`;
  }

  bTbody.innerHTML = html;
}

function renderBehaviorCurveChart() {
  if (!ppData) return;
  const modelKey = document.getElementById('pp-curve-model')?.value || 'GLOBAL';
  const partKey = document.getElementById('pp-curve-part')?.value || 'Accu';

  let curve = null;
  let intervalVal = 0;
  let basis = 'km';
  let sourceLbl = 'Global';

  if (modelKey === 'GLOBAL') {
    const g = ppData.globalBehavior[partKey];
    curve = g?.curve || [];
    intervalVal = g?.interval || 0;
    basis = g?.basis || 'km';
    sourceLbl = 'Global AT Gianyar';
  } else {
    const mObj = ppData.modelBehavior.find(x => x.model === modelKey);
    const p = mObj?.parts?.[partKey];
    curve = p?.curve || ppData.globalBehavior[partKey]?.curve || [];
    intervalVal = p?.interval || 0;
    basis = p?.basis || 'km';
    sourceLbl = `${modelKey} (${p?.source === 'Model' ? 'Data Model' : 'Fallback Global'})`;
  }

  const ctx = document.getElementById('chart-pp-curve');
  if (!ctx) return;
  if (ppChartCurve) ppChartCurve.destroy();

  const labels = curve.map(b => b.label);
  const rates = curve.map(b => b.rate);
  const gantis = curve.map(b => b.ganti);
  const visits = curve.map(b => b.visits);
  const bgColors = curve.map(b => b.hi >= intervalVal ? 'rgba(6, 182, 212, 0.8)' : 'rgba(148, 163, 184, 0.45)');

  ppChartCurve = new Chart(ctx, {
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: 'Tingkat Penggantian (% dari Kunjungan)',
          data: rates,
          backgroundColor: bgColors,
          borderColor: curve.map(b => b.hi >= intervalVal ? '#0891b2' : '#94a3b8'),
          borderWidth: 1.5,
          borderRadius: 6,
          yAxisID: 'y'
        },
        {
          type: 'line',
          label: 'Jumlah Unit Ganti',
          data: gantis,
          borderColor: '#f59e0b',
          backgroundColor: '#f59e0b',
          borderWidth: 2.5,
          pointRadius: 4,
          tension: 0.25,
          yAxisID: 'y1'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        title: {
          display: true,
          text: `${partKey} — ${sourceLbl} | Titik Jatuh Tempo Auto-Detected: ${basis === 'months' ? intervalVal + ' Bulan' : ppFmtNum(intervalVal) + ' KM'} (Batang Biru = Zona Potensi)`,
          font: { size: 12, weight: 'bold' },
          color: '#0f172a'
        },
        legend: { position: 'top', labels: { font: { size: 11, weight: 'bold' } } },
        tooltip: {
          callbacks: {
            afterBody: (items) => {
              const idx = items[0]?.dataIndex;
              if (idx === undefined) return '';
              return `Total Kunjungan di rentang ini: ${ppFmtNum(visits[idx])} unit`;
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10, weight: 'bold' } } },
        y: { beginAtZero: true, ticks: { callback: v => v + '%' }, title: { display: true, text: 'Replacement Rate (%)', font: { size: 10, weight: 'bold' } } },
        y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Jumlah Ganti (Unit)', font: { size: 10, weight: 'bold' } } }
      }
    }
  });
}

// ============================================================================
// SUB-TAB 3: PREDIKSI PER VIN (SIAP FOLLOW-UP FUNNELING)
// ============================================================================
function onPpVinSearchInput() {
  clearTimeout(ppVinSearchTimer);
  ppVinSearchTimer = setTimeout(() => applyPpVinFilters(), 180);
}

function applyPpVinFilters() {
  if (!ppData) return;
  const q = (document.getElementById('pp-vin-search')?.value || '').trim().toUpperCase();
  const fSa = document.getElementById('pp-vin-filter-sa')?.value || 'ALL';
  const fModel = document.getElementById('pp-vin-filter-model')?.value || 'ALL';
  const fPart = document.getElementById('pp-vin-filter-part')?.value || 'ALL';
  const fStatus = document.getElementById('pp-vin-filter-status')?.value || 'ALL';
  const fMonth = document.getElementById('pp-vin-filter-month')?.value || 'ALL';

  ppVinFiltered = ppData.vinPredictions.filter(v => {
    if (fSa !== 'ALL' && (v.sa || '') !== fSa) return false;
    if (fModel !== 'ALL' && v.m !== fModel) return false;
    if (fMonth !== 'ALL' && v.lym !== fMonth) return false;
    if (fStatus === 'DUE' && (!v.due || v.due.length === 0)) return false;
    if (fStatus === 'SOON' && (!v.soon || v.soon.length === 0)) return false;
    if (fPart !== 'ALL') {
      const inDue = v.due && v.due.includes(fPart);
      const inSoon = v.soon && v.soon.includes(fPart);
      if (fStatus === 'DUE' && !inDue) return false;
      if (fStatus === 'SOON' && !inSoon) return false;
      if (fStatus === 'ALL' && !inDue && !inSoon) return false;
    }
    if (q) {
      const hay = `${v.v} ${v.np} ${v.c} ${v.cp} ${v.sa} ${v.m}`.toUpperCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  ppVinPage = 1;
  renderPpVinPage();
}

function goToPpVinPage(p) {
  const maxP = Math.max(1, Math.ceil(ppVinFiltered.length / PP_VIN_PAGE_SIZE));
  ppVinPage = Math.max(1, Math.min(maxP, p));
  renderPpVinPage();
}

function renderPpVinPage() {
  const tbody = document.getElementById('pp-vin-tbody');
  const infoEl = document.getElementById('pp-vin-pagination-info');
  const ctrlEl = document.getElementById('pp-vin-pagination-controls');
  const subEl = document.getElementById('pp-vin-subtitle');
  if (!tbody || !ppData) return;

  const total = ppVinFiltered.length;
  const maxPage = Math.max(1, Math.ceil(total / PP_VIN_PAGE_SIZE));
  const start = (ppVinPage - 1) * PP_VIN_PAGE_SIZE;
  const slice = ppVinFiltered.slice(start, start + PP_VIN_PAGE_SIZE);

  if (subEl) {
    subEl.textContent = `Ditemukan ${ppFmtNum(total)} VIN dengan prediksi kebutuhan part (proyeksi per ${ppData.meta.refDate}). Siap digunakan sebagai target funneling follow-up MRA/SA.`;
  }

  if (!slice.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="py-10 text-center text-slate-400 font-bold">Tidak ada VIN yang sesuai filter pencarian.</td></tr>`;
  } else {
    tbody.innerHTML = slice.map((v, idx) => {
      const dueBadges = (v.due || []).map(p =>
        `<span class="inline-block px-1.5 py-0.5 mr-1 mb-1 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black" title="Jatuh Tempo (Due): ${ppEscHtml(ppCustomerPartName(p))}">${ppEscHtml(p)}</span>`
      ).join('');
      const soonBadges = (v.soon || []).map(p =>
        `<span class="inline-block px-1.5 py-0.5 mr-1 mb-1 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold" title="Mendekati Jatuh Tempo (Soon): ${ppEscHtml(ppCustomerPartName(p))}">${ppEscHtml(p)}</span>`
      ).join('');
      let accuBadge = '';
      if (v.accu) {
        if (v.accu.st === 'RECHARGE') {
          accuBadge = `<span class="inline-block px-1.5 py-0.5 mr-1 mb-1 rounded-md bg-orange-100 text-orange-900 border border-orange-300 text-[10px] font-black" title="Riwayat Accu Care: Good Recharge (${ppEscHtml(v.accu.dt)})">⚡ Accu Care: Good Recharge (${ppEscHtml(v.accu.dt)})</span>`;
        } else if (v.accu.st === 'REPLACED') {
          accuBadge = `<span class="inline-block px-1.5 py-0.5 mr-1 mb-1 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-200 text-[10px] font-black" title="Accu Care: Sudah Replaced Battery (${ppEscHtml(v.accu.dt)})">✅ Accu Care: Ganti (${ppEscHtml(v.accu.dt)})</span>`;
        } else if (v.accu.st === 'GOOD') {
          accuBadge = `<span class="inline-block px-1.5 py-0.5 mr-1 mb-1 rounded-md bg-sky-100 text-sky-900 border border-sky-200 text-[10px] font-bold" title="Accu Care: Good Battery (${ppEscHtml(v.accu.dt)})">🔋 Accu Care: Good (${ppEscHtml(v.accu.dt)})</span>`;
        }
      }
      const waUrl = ppBuildWaLink(v.ph, v);
      const waBtn = waUrl
        ? `<a href="${waUrl}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-[10px] font-black transition"><i class="fa-brands fa-whatsapp"></i><span>${ppEscHtml(v.ph.split('/')[0].trim())}</span></a>`
        : `<span class="text-[10px] text-slate-400">-</span>`;

      return `<tr class="hover:bg-cyan-50/40">
        <td class="py-2 px-3 text-center text-slate-400">${start + idx + 1}</td>
        <td class="py-2 px-3">
          <div class="font-black text-slate-900 font-mono text-[11px]">${ppEscHtml(v.v)}</div>
          <div class="text-[10px] font-bold text-indigo-700">${ppEscHtml(v.np || '-')}</div>
        </td>
        <td class="py-2 px-3">
          <div class="font-black text-slate-800">${ppEscHtml(v.m)}</div>
          <div class="text-[10px] text-slate-400">${v.del ? 'Deliv: ' + v.del : ''}</div>
        </td>
        <td class="py-2 px-3 text-center">
          <span class="font-black text-slate-800">${v.age !== null ? v.age + ' bln' : '-'}</span>
        </td>
        <td class="py-2 px-3 text-right">
          <div class="font-bold text-slate-700">${ppFmtNum(v.lkm)} km</div>
          <div class="text-[10px] font-black text-cyan-700">Est: ${ppFmtNum(v.ekm)} km</div>
        </td>
        <td class="py-2 px-3 whitespace-normal min-w-[260px]">${dueBadges}${soonBadges}${accuBadge}</td>
        <td class="py-2 px-3 text-center font-bold text-slate-700">${ppEscHtml(v.ld)}</td>
        <td class="py-2 px-3 text-center"><span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 font-black text-[10px]">${ppEscHtml(v.sa || '-')}</span></td>
        <td class="py-2 px-3">
          <div class="font-bold text-slate-800 truncate max-w-[190px]" title="${ppEscHtml(v.c)}">${ppEscHtml(v.c || '-')}</div>
          ${waBtn}
        </td>
      </tr>`;
    }).join('');
  }

  if (infoEl) {
    infoEl.textContent = total
      ? `Menampilkan ${ppFmtNum(start + 1)}–${ppFmtNum(Math.min(total, start + PP_VIN_PAGE_SIZE))} dari ${ppFmtNum(total)} VIN (Halaman ${ppVinPage}/${maxPage})`
      : 'Menampilkan 0 data';
  }

  if (ctrlEl) {
    const btns = [];
    btns.push(`<button onclick="goToPpVinPage(${ppVinPage - 1})" ${ppVinPage <= 1 ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer">&laquo; Prev</button>`);
    const pStart = Math.max(1, ppVinPage - 2);
    const pEnd = Math.min(maxPage, pStart + 4);
    for (let p = pStart; p <= pEnd; p++) {
      btns.push(`<button onclick="goToPpVinPage(${p})" class="px-2.5 py-1 rounded-lg border ${p === ppVinPage ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-300 hover:bg-slate-100'} cursor-pointer">${p}</button>`);
    }
    btns.push(`<button onclick="goToPpVinPage(${ppVinPage + 1})" ${ppVinPage >= maxPage ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer">Next &raquo;</button>`);
    ctrlEl.innerHTML = btns.join('');
  }
}

// ============================================================================
// EXCEL EXPORT (4 SHEETS — MATCHING REFERENCE EXCEL + AUTO-BEHAVIOR + VIN LIST)
// ============================================================================
function exportPartPredictiveToExcel() {
  if (!ppData || typeof XLSX === 'undefined') {
    alert('Data belum siap atau library Excel belum termuat.');
    return;
  }
  const wb = XLSX.utils.book_new();
  const months = ppData.meta.months;
  const years = ppData.meta.years;

  // Sheet 1: Potensi vs Ganti
  const s1 = [
    [`AT Gianyar – Part Predictive (Auto-Behavior) vs Penggantian Part, ${ppFormatYmShort(months[0])} – ${ppFormatYmShort(months[months.length - 1])}`],
    [],
    ['Part', ...months.flatMap(ym => [ppFormatYmShort(ym), '', '']), 'TOTAL', '', ''],
    ['', ...months.flatMap(() => ['Potensi', 'Ganti', '%']), 'Potensi', 'Ganti', '%']
  ];
  for (const r of ppData.monthlyMatrix) {
    s1.push([
      r.part,
      ...months.flatMap(ym => {
        const c = r.byMonth[ym] || { potensi: 0, ganti: 0, pct: 0 };
        return [c.potensi, c.ganti, c.pct / 100];
      }),
      r.total.potensi, r.total.ganti, r.total.pct / 100
    ]);
  }
  s1.push([
    'TOTAL',
    ...months.flatMap(ym => {
      const c = ppData.grandTotals.byMonth[ym] || { potensi: 0, ganti: 0, pct: 0 };
      return [c.potensi, c.ganti, c.pct / 100];
    }),
    ppData.grandTotals.total.potensi, ppData.grandTotals.total.ganti, ppData.grandTotals.total.pct / 100
  ]);
  s1.push([]);
  s1.push(['RASIO KONVERSI PART CHANGE vs POTENSI PER TAHUN']);
  s1.push(['Part', ...years.flatMap(yr => [yr, '', ''])]);
  s1.push(['', ...years.flatMap(() => ['Potensi', 'Part Change', '% Konversi'])]);
  for (const r of ppData.monthlyMatrix) {
    s1.push(['' + r.part, ...years.flatMap(yr => {
      const y = r.byYear[yr] || { potensi: 0, ganti: 0, pct: 0 };
      return [y.potensi, y.ganti, y.pct / 100];
    })]);
  }
  s1.push(['TOTAL', ...years.flatMap(yr => {
    const y = ppData.grandTotals.byYear[yr] || { potensi: 0, ganti: 0, pct: 0 };
    return [y.potensi, y.ganti, y.pct / 100];
  })]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s1), 'Potensi vs Ganti');

  // Sheet 2: Ganti dari Potensi
  const s2 = [
    ['Bagian dari Ganti yang berasal dari unit potensi (pembanding)'],
    [],
    ['Part', ...months.map(ppFormatYmShort), 'Total']
  ];
  for (const r of ppData.monthlyMatrix) {
    s2.push([r.part, ...months.map(ym => r.byMonth[ym]?.gantiDariPotensi || 0), r.total.gantiDariPotensi]);
  }
  s2.push(['TOTAL', ...months.map(ym => ppData.grandTotals.byMonth[ym]?.gantiDariPotensi || 0), ppData.grandTotals.total.gantiDariPotensi]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s2), 'Ganti dari Potensi');

  // Sheet 3: Auto-Behavior Model
  const s3 = [
    ['Tabel Auto-Behavior Interval Part per Model (Hasil Bacaan Data AT Gianyar)'],
    [],
    ['Model', 'Kunjungan', ...ppData.categories.map(c => `${c.key} (${c.basis === 'months' ? 'Bln' : 'KM'})`)]
  ];
  s3.push(['GLOBAL (Semua Model)', ppData.meta.totalNonPrtVisits, ...ppData.categories.map(c => ppData.globalBehavior[c.key].interval)]);
  for (const m of ppData.modelBehavior) {
    s3.push([m.model, m.visits, ...ppData.categories.map(c => m.parts[c.key].interval)]);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s3), 'Auto-Behavior Model');

  // Sheet 4: Prediksi per VIN (top 5000 or all)
  const s4 = [
    ['No Rangka (VIN)', 'No Polisi', 'Model', 'Delivery Date', 'Umur (Bln)', 'KM Terakhir', 'Est KM Kini', 'Part Jatuh Tempo (Due)', 'Part Mendekati (Soon)', 'Last Service', 'SA', 'Customer', 'Contact Person', 'No HP']
  ];
  for (const v of ppData.vinPredictions) {
    s4.push([v.v, v.np, v.m, v.del, v.age ?? '', v.lkm, v.ekm, (v.due || []).join(', '), (v.soon || []).join(', '), v.ld, v.sa, v.c, v.cp, v.ph]);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s4), 'Prediksi per VIN');

  XLSX.writeFile(wb, `GYR_Part_Predictive_AutoBehavior_${ppData.meta.refDate || 'export'}.xlsx`);
}

function exportFilteredVinPredictions() {
  if (!ppData || typeof XLSX === 'undefined') return;
  const rows = [
    ['No Rangka (VIN)', 'No Polisi', 'Model', 'Delivery Date', 'Umur (Bln)', 'KM Terakhir', 'Est KM Kini', 'Part Jatuh Tempo (Due)', 'Part Mendekati (Soon)', 'Last Service', 'SA', 'Customer', 'Contact Person', 'No HP']
  ];
  for (const v of ppVinFiltered) {
    rows.push([v.v, v.np, v.m, v.del, v.age ?? '', v.lkm, v.ekm, (v.due || []).join(', '), (v.soon || []).join(', '), v.ld, v.sa, v.c, v.cp, v.ph]);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Target Follow-Up VIN');
  XLSX.writeFile(wb, `GYR_FollowUp_Part_Predictive_${ppData.meta.refDate || 'export'}.xlsx`);
}
