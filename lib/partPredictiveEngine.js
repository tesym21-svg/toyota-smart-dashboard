'use strict';

// ============================================================================
// PART PREDICTIVE — AUTO-BEHAVIOR ENGINE (Evergreen Multi-Year)
// Reads AT Gianyar's own Part History + Service Sales data to:
//   1) Auto-learn empirical part replacement intervals per Model (Curve Onset)
//   2) Compute Monthly Potensi vs Ganti vs % & Ganti dari Potensi (Excel format)
//   3) Compute Per-VIN Part Predictions ready for Follow-Up Funneling
// ============================================================================

const PART_CATEGORIES = [
  { key: 'Accu',              basis: 'months', tol: 3,    minInt: 24,     maxInt: 48,     step: 6,     defaultInt: 30 },
  { key: 'FR Pad',            basis: 'km',     tol: 5000, minInt: 35000,  maxInt: 80000,  step: 5000,  defaultInt: 45000 },
  { key: 'RR Brake',          basis: 'km',     tol: 5000, minInt: 45000,  maxInt: 140000, step: 5000,  defaultInt: 80000 },
  { key: 'Wiper Blade',       basis: 'months', tol: 3,    minInt: 24,     maxInt: 48,     step: 6,     defaultInt: 36 },
  { key: 'Ribbed Belt',       basis: 'km',     tol: 5000, minInt: 70000,  maxInt: 130000, step: 5000,  defaultInt: 85000 },
  { key: 'Motor Fan',         basis: 'km',     tol: 5000, minInt: 80000,  maxInt: 160000, step: 10000, defaultInt: 100000 },
  { key: 'Fuel Filter',       basis: 'km',     tol: 5000, minInt: 40000,  maxInt: 100000, step: 5000,  defaultInt: 70000 },
  { key: 'Servis Alternator', basis: 'km',     tol: 5000, minInt: 100000, maxInt: 200000, step: 10000, defaultInt: 130000 },
  { key: 'Servis Starter',    basis: 'km',     tol: 5000, minInt: 120000, maxInt: 220000, step: 10000, defaultInt: 150000 }
];

const CAT_BY_KEY = Object.fromEntries(PART_CATEGORIES.map(c => [c.key, c]));

const AGE_CURVE_BINS = [
  [0, 12], [12, 24], [24, 36], [36, 48], [48, 60], [60, 72], [72, 96], [96, 120], [120, 240]
];
const KM_CURVE_BINS = [
  [0, 20000], [20000, 40000], [40000, 60000], [60000, 80000],
  [80000, 100000], [100000, 120000], [120000, 160000], [160000, 300000]
];

function parseCsvFast(text) {
  const rows = [];
  let row = [], cur = '', inQ = false;
  const len = text.length;
  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur);
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = []; cur = '';
      } else cur += ch;
    }
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

function parseExcelOrDate(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s || s === '-' || s === '0' || s.startsWith('0000')) return null;
  if (/^\d{4,6}(\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (num > 20000 && num < 70000) {
      const ms = Math.round((num - 25569) * 86400 * 1000);
      const d = new Date(ms);
      if (!isNaN(d.getTime())) return d;
    }
  }
  let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) {
    const d1 = Number(m[1]), d2 = Number(m[2]), yr = Number(m[3]);
    if (d2 >= 1 && d2 <= 12 && d1 >= 1 && d1 <= 31) return new Date(Date.UTC(yr, d2 - 1, d1));
    if (d1 >= 1 && d1 <= 12 && d2 >= 1 && d2 <= 31) return new Date(Date.UTC(yr, d1 - 1, d2));
  }
  m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return null;
}

function formatYmd(d) {
  if (!d) return '';
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}

function cleanPhone(raw) {
  if (!raw) return '';
  const parts = String(raw).split('/').map(s => s.trim()).filter(Boolean);
  const uniq = [...new Set(parts)];
  return uniq.join(' / ');
}

function formatYm(d) {
  if (!d) return '';
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
}

function normalizeModelGroup(rawModel) {
  const m = String(rawModel || '').toUpperCase().trim();
  if (!m) return 'LAINNYA';
  if (m.includes('VELOZ')) return 'VELOZ';
  if (m.includes('AVANZA') || m.includes('TRANSMOV')) return 'AVANZA';
  if (m.includes('ZENIX')) return 'INNOVA ZENIX';
  if (m.includes('INNOVA') || m.includes('KIJANG')) return 'INNOVA';
  if (m.includes('FORTUNER')) return 'FORTUNER';
  if (m.includes('RUSH')) return 'RUSH';
  if (m.includes('RAIZE')) return 'RAIZE';
  if (m.includes('AGYA')) return 'AGYA';
  if (m.includes('CALYA')) return 'CALYA';
  if (m.includes('YARIS') && m.includes('CROSS')) return 'YARIS CROSS';
  if (m.includes('YARIS')) return 'YARIS';
  if (m.includes('SIENTA')) return 'SIENTA';
  if (m.includes('HIACE')) return 'HIACE';
  if (m.includes('ALPHARD') || m.includes('VELLFIRE')) return 'ALPHARD';
  if (m.includes('HILUX')) return 'HILUX';
  if (m.includes('VOXY')) return 'VOXY';
  if (m.includes('CAMRY')) return 'CAMRY';
  if (m.includes('VIOS') || m.includes('LIMO')) return 'VIOS';
  if (m.includes('COROLLA') || m.includes('ALTIS')) return 'COROLLA';
  if (m.includes('LAND CRUISER') || m.includes('PRADO')) return 'LAND CRUISER';
  return m.replace(/_/g, ' ');
}

function classifyPartName(partNameRaw) {
  const s = String(partNameRaw || '').toUpperCase().trim();
  if (!s) return null;
  // 1. Accu
  if ((s.includes('BATTERY') || s.includes('ACCU')) &&
      !s.includes('ZUUR') && !s.includes('AIR ACCU') && !s.includes('REMOTE') &&
      !s.includes('TRANSMITTER') && !s.includes('FILTER') && !s.includes('CLAMP') &&
      !s.includes('CARRIER') && !s.includes('HV SUPPLY') && !s.includes('SENSOR') &&
      !s.includes('TRACTION') && !s.includes('HOLE') && !s.includes('TRAY') &&
      !s.includes('HOLD') && !s.includes('KEY')) {
    return 'Accu';
  }
  // 2. RR Brake
  if ((s.includes('SHOE KIT') && !s.includes('PIN') && !s.includes('FR BRAKE')) ||
      (s.includes('PAD KIT') && (/\bRR\b/.test(s) || s.includes(',RR') || s.includes('REAR')))) {
    return 'RR Brake';
  }
  // 3. FR Pad
  if (s.includes('PAD KIT')) return 'FR Pad';
  // 4. Wiper Blade
  if (s.includes('BLADE') && s.includes('WIPER')) return 'Wiper Blade';
  // 5. Ribbed Belt
  if ((s.includes('V-RIBBED') || s.includes('V RIBBED') || s.includes('V BELT') || s.includes('V-BELT') || /^BELT[\s,]+V\b/.test(s)) &&
      !s.includes('TENSIONER') && !s.includes('TIMING') && !s.includes('SEAT')) {
    return 'Ribbed Belt';
  }
  // 6. Motor Fan
  if (s.includes('COOLING FAN') || /FAN\s+ASSY.*W\/?MOTOR/.test(s)) {
    return 'Motor Fan';
  }
  // 7. Fuel Filter
  if ((s.includes('ELEMENT') || s.includes('FILTER')) && s.includes('FUEL') && !s.includes('LID')) {
    return 'Fuel Filter';
  }
  // 8. Servis Alternator
  if (s.includes('ALTERNATOR') && !s.includes('PULLEY') && !s.includes('PULEY') && !s.includes('CAP')) {
    return 'Servis Alternator';
  }
  // 9. Servis Starter
  if (s.includes('STARTER') && !s.includes('WIRE') && !s.includes('SWITCH') && !s.includes('GEN CONT') && !s.includes('LAS BAUT')) {
    return 'Servis Starter';
  }
  return null;
}

function medianNum(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function roundToStep(val, step, minV, maxV) {
  const r = Math.round(val / step) * step;
  return Math.max(minV, Math.min(maxV, r));
}

function detectOnsetInterval(visitsList, replacedSet, catMeta) {
  const isMonths = catMeta.basis === 'months';
  const fineStep = isMonths ? 6 : 10000;
  const maxVal = isMonths ? 180 : 260000;
  const numBins = Math.ceil(maxVal / fineStep);

  const binVisits = new Array(numBins).fill(0);
  const binGanti = new Array(numBins).fill(0);
  let totalGanti = 0;

  for (const v of visitsList) {
    const val = isMonths ? v.ageM : v.km;
    if (val === null || val === undefined || val < 0) continue;
    const bIdx = Math.min(numBins - 1, Math.floor(val / fineStep));
    binVisits[bIdx]++;
    if (replacedSet.has(`${v.ym}|${catMeta.key}|${v.vin}`)) {
      binGanti[bIdx]++;
      totalGanti++;
    }
  }

  // Build smoothed rates (3-bin moving window for stability)
  const rates = [];
  for (let i = 0; i < numBins; i++) {
    let vSum = 0, gSum = 0;
    for (let j = Math.max(0, i - 1); j <= Math.min(numBins - 1, i + 1); j++) {
      vSum += binVisits[j];
      gSum += binGanti[j];
    }
    const rate = vSum >= 12 ? (gSum / vSum) : 0;
    rates.push({
      lo: i * fineStep,
      hi: (i + 1) * fineStep,
      mid: (i + 0.5) * fineStep,
      visits: binVisits[i],
      ganti: binGanti[i],
      vSum,
      gSum,
      rate
    });
  }

  // Mature plateau = average of top active bins (starting from minInt * 0.8)
  const matureRates = rates
    .filter(b => b.lo >= catMeta.minInt * 0.7 && b.vSum >= 25 && b.gSum >= 2)
    .map(b => b.rate)
    .sort((a, b) => a - b);

  if (totalGanti < 10 || matureRates.length === 0) {
    return { interval: null, totalGanti, plateauRate: 0, peakRate: 0, confident: false };
  }

  const p75Idx = Math.min(matureRates.length - 1, Math.floor(matureRates.length * 0.75));
  const plateauRate = matureRates[p75Idx];
  const peakRate = matureRates[matureRates.length - 1];
  const threshold = plateauRate * 0.48; // ~50% of mature replacement rate = clear onset

  let detected = null;
  for (const b of rates) {
    if (b.hi < catMeta.minInt) continue;
    if (b.lo > catMeta.maxInt) break;
    if (b.vSum >= 15 && b.gSum >= 2 && b.rate >= threshold) {
      detected = roundToStep(b.mid, catMeta.step, catMeta.minInt, catMeta.maxInt);
      break;
    }
  }

  return {
    interval: detected,
    totalGanti,
    plateauRate: Number((plateauRate * 100).toFixed(2)),
    peakRate: Number((peakRate * 100).toFixed(2)),
    confident: Boolean(detected && totalGanti >= 15)
  };
}

function buildDisplayCurve(visitsList, replacedSet, catMeta) {
  const isMonths = catMeta.basis === 'months';
  const bins = isMonths ? AGE_CURVE_BINS : KM_CURVE_BINS;
  return bins.map(([lo, hi]) => {
    let visits = 0, ganti = 0;
    for (const v of visitsList) {
      const val = isMonths ? v.ageM : v.km;
      if (val === null || val === undefined || val < lo || val >= hi) continue;
      visits++;
      if (replacedSet.has(`${v.ym}|${catMeta.key}|${v.vin}`)) ganti++;
    }
    return {
      label: isMonths ? `${lo}-${hi} bln` : `${lo / 1000}k-${hi / 1000}k`,
      lo,
      hi,
      visits,
      ganti,
      rate: visits > 0 ? Number(((ganti / visits) * 100).toFixed(2)) : 0
    };
  });
}

function normalizeNopolKey(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseAccuDateMs(idVal, tsStr) {
  const idNum = Number(idVal);
  if (idNum >= 1793462400000 && idNum <= 4102444800000) {
    return idNum;
  }
  const s = String(tsStr || '').trim();
  if (!s) return 0;
  // ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  // MM/DD/YYYY (format used by Accu Care Google Sheet)
  const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mdy) return Date.UTC(Number(mdy[3]), Number(mdy[1]) - 1, Number(mdy[2]));
  const d = new Date(s);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

function buildAccuCareByNopol(accuCsvText) {
  const map = new Map();
  if (!accuCsvText) return map;
  const rows = parseCsvFast(accuCsvText);
  if (rows.length < 2) return map;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 4) continue;
    const key = normalizeNopolKey(r[2]);
    if (!key) continue;
    const ms = parseAccuDateMs(r[0], r[1]);
    if (!ms) continue;
    const hasil = String(r[3] || '').trim();
    const ymd = formatYmd(new Date(ms));

    let cur = map.get(key);
    if (!cur) {
      cur = { latest: null, latestReplaced: null };
      map.set(key, cur);
    }
    if (!cur.latest || ms >= cur.latest.ms) {
      cur.latest = { ms, ymd, hasil };
    }
    if (hasil.toLowerCase().includes('replace') && (!cur.latestReplaced || ms >= cur.latestReplaced.ms)) {
      cur.latestReplaced = { ms, ymd, hasil };
    }
  }
  return map;
}

function computePartPredictive(salesCsvList, partCsvList, accuCsvText = '') {
  const t0 = Date.now();

  // 1. Parse all PENJUALAN SERVICE CSVs (supports future multi-sheet 2027+)
  const soMap = new Map();
  const invMap = new Map();
  const allVisits = [];
  const vinVisitsMap = new Map(); // vin -> visits[]

  for (const csvText of salesCsvList) {
    if (!csvText) continue;
    const rows = parseCsvFast(csvText);
    if (rows.length < 2) continue;
    const hdr = rows[0].map(h => String(h || '').trim().toLowerCase());

    const findCol = (candidates, fallback) => {
      for (const c of candidates) {
        const idx = hdr.findIndex(h => h === c || h.includes(c));
        if (idx !== -1) return idx;
      }
      return fallback;
    };

    const idxInv = findCol(['no invoice'], 1);
    const idxTgl = findCol(['tgl'], 2);
    const idxNopol = findCol(['no polisi'], 3);
    const idxCust = findCol(['customer'], 4);
    const idxKM = findCol(['km'], 15);
    const idxRT = findCol(['repair type'], 17);
    const idxModel = findCol(['model'], 18);
    const idxVIN = findCol(['no rangka'], 20);
    const idxSA = findCol(['sa'], 21);
    const idxContact = findCol(['contact person'], 25);
    const idxPhone = findCol(['tlp/hp', 'hp', 'telp'], 26);
    const idxDeliv = findCol(['delivery'], 27);
    const idxSO = findCol(['service order'], 45);

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const tgl = parseExcelOrDate(r[idxTgl]);
      const vin = String(r[idxVIN] || '').trim().toUpperCase();
      if (!tgl || vin.length < 6) continue;

      const so = String(r[idxSO] || '').trim();
      const inv = String(r[idxInv] || '').trim();
      const km = Number(String(r[idxKM] || '').replace(/[^\d]/g, '')) || 0;
      const rt = String(r[idxRT] || '').trim().toUpperCase();
      const modelRaw = String(r[idxModel] || '').trim().toUpperCase();
      const modelGroup = normalizeModelGroup(modelRaw);
      const deliv = parseExcelOrDate(r[idxDeliv]);
      const ym = formatYm(tgl);

      const rec = {
        so,
        inv,
        tgl,
        ymd: formatYmd(tgl),
        ym,
        year: String(tgl.getUTCFullYear()),
        vin,
        nopol: String(r[idxNopol] || '').trim(),
        customer: String(r[idxCust] || '').trim(),
        contact: String(r[idxContact] || '').trim(),
        phone: cleanPhone(r[idxPhone]),
        sa: String(r[idxSA] || '').trim().toUpperCase(),
        km,
        rt,
        modelRaw,
        modelGroup,
        deliv,
        ageM: deliv ? (tgl - deliv) / (86400000 * 30.4375) : null
      };

      if (so) soMap.set(so, rec);
      if (inv) invMap.set(inv, rec);
      allVisits.push(rec);
      if (!vinVisitsMap.has(vin)) vinVisitsMap.set(vin, []);
      vinVisitsMap.get(vin).push(rec);
    }
  }

  // 2. Estimate per-VIN daily KM rate & fill missing delivery dates
  const kmRates = [];
  const vinKmPerDay = new Map();
  const vinBestDeliv = new Map();

  for (const [vin, vList] of vinVisitsMap.entries()) {
    vList.sort((a, b) => a.tgl - b.tgl);
    for (const v of vList) {
      if (v.deliv) { vinBestDeliv.set(vin, v.deliv); break; }
    }
    const validKm = vList.filter(v => v.km > 0);
    if (validKm.length >= 2) {
      const first = validKm[0], last = validKm[validKm.length - 1];
      const days = (last.tgl - first.tgl) / 86400000;
      const dKm = last.km - first.km;
      if (days >= 14 && dKm > 0) {
        const rate = dKm / days;
        if (rate >= 3 && rate <= 300) {
          vinKmPerDay.set(vin, rate);
          kmRates.push(rate);
        }
      }
    }
  }
  const medianKmPerDay = kmRates.length ? Number(medianNum(kmRates).toFixed(1)) : 26.8;

  for (const v of allVisits) {
    const rate = vinKmPerDay.get(v.vin) || medianKmPerDay;
    if (!v.deliv) {
      if (vinBestDeliv.has(v.vin)) {
        v.deliv = vinBestDeliv.get(v.vin);
      } else if (v.km > 0) {
        const estDays = v.km / rate;
        v.deliv = new Date(v.tgl.getTime() - estDays * 86400000);
        v.delivEstimated = true;
      }
    }
    v.ageM = v.deliv ? Math.max(0, (v.tgl - v.deliv) / (86400000 * 30.4375)) : null;
  }

  // 3. Parse all PART HYSTORY CSVs and join to PENJUALAN SERVICE via Service Order (Col B -> Col AT)
  const replacedSet = new Set();          // `${ym}|${cat}|${vin}`
  const vinReplacements = new Map();      // `${vin}|${cat}` -> [{tgl, ymd, ym, km}]
  const gantiByMonthCat = {};             // `${ym}|${cat}` -> count
  const partMonthsAvailable = new Set();
  let totalPartLines = 0, matchedPartLines = 0, twcExcluded = 0;

  for (const csvText of partCsvList) {
    if (!csvText) continue;
    const rows = parseCsvFast(csvText);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const so = String(r[1] || '').trim();
      if (!so || so === 'Service Order' || !/^\d{5,}$/.test(so)) continue;
      totalPartLines++;

      const qty = Number(String(r[8] || '1').replace(',', '.')) || 1;
      if (qty <= 0) continue;

      const inv = String(r[12] || '').trim();
      let sRec = soMap.get(so);
      if (!sRec && inv) sRec = invMap.get(inv);
      if (!sRec) continue;

      matchedPartLines++;
      partMonthsAvailable.add(sRec.ym);

      const cat = classifyPartName(r[5]);
      if (!cat) continue;
      if (sRec.rt === 'TWC' || sRec.rt.includes('TWC')) {
        twcExcluded++;
        continue;
      }

      const dedupKey = `${sRec.ym}|${cat}|${sRec.vin}`;
      if (replacedSet.has(dedupKey)) continue;
      replacedSet.add(dedupKey);

      const mcKey = `${sRec.ym}|${cat}`;
      gantiByMonthCat[mcKey] = (gantiByMonthCat[mcKey] || 0) + 1;

      const vk = `${sRec.vin}|${cat}`;
      if (!vinReplacements.has(vk)) vinReplacements.set(vk, []);
      vinReplacements.get(vk).push({ tgl: sRec.tgl, ymd: sRec.ymd, ym: sRec.ym, km: sRec.km });
    }
  }

  for (const arr of vinReplacements.values()) {
    arr.sort((a, b) => a.tgl - b.tgl);
  }

  // 4. Deduplicate non-PRT, non-TWC, non-PDI visits to 1 unique VIN per month (keep highest KM)
  const monthVinMap = new Map();
  for (const v of allVisits) {
    if (v.rt === 'PRT' || v.rt === 'TWC' || v.rt === 'PDI') continue;
    if (!partMonthsAvailable.has(v.ym)) continue; // only months where Part History exists
    const key = `${v.ym}|${v.vin}`;
    const existing = monthVinMap.get(key);
    if (!existing || v.km > existing.km) {
      monthVinMap.set(key, v);
    }
  }
  const uniqueNonPrtVisits = [...monthVinMap.values()].sort((a, b) => a.tgl - b.tgl);

  // Group visits by modelGroup
  const visitsByModel = new Map();
  for (const v of uniqueNonPrtVisits) {
    if (!visitsByModel.has(v.modelGroup)) visitsByModel.set(v.modelGroup, []);
    visitsByModel.get(v.modelGroup).push(v);
  }

  // 5. AUTO-BEHAVIOR LEARNING (Global first, then Per-Model!)
  const globalBehavior = {};
  for (const catMeta of PART_CATEGORIES) {
    const res = detectOnsetInterval(uniqueNonPrtVisits, replacedSet, catMeta);
    const interval = res.interval || catMeta.defaultInt;
    globalBehavior[catMeta.key] = {
      interval,
      basis: catMeta.basis,
      tol: Math.min(catMeta.tol, Math.round(interval * 0.25)),
      totalGanti: res.totalGanti,
      plateauRate: res.plateauRate,
      peakRate: res.peakRate,
      source: res.interval ? 'Auto-Global' : 'Default',
      curve: buildDisplayCurve(uniqueNonPrtVisits, replacedSet, catMeta)
    };
  }

  // Per-Model Auto-Behavior (only show models with >= 50 visits in UI table, but compute for all)
  const modelBehaviorMap = {}; // modelGroup -> { visits, parts: { [cat]: {...} } }
  const modelBehaviorList = [];
  const sortedModels = [...visitsByModel.entries()].sort((a, b) => b[1].length - a[1].length);

  for (const [mg, mVisits] of sortedModels) {
    const partsObj = {};
    for (const catMeta of PART_CATEGORIES) {
      const res = detectOnsetInterval(mVisits, replacedSet, catMeta);
      const useModel = res.confident && res.interval !== null;
      const gInfo = globalBehavior[catMeta.key];
      const interval = useModel ? res.interval : gInfo.interval;
      partsObj[catMeta.key] = {
        interval,
        basis: catMeta.basis,
        tol: Math.min(catMeta.tol, Math.round(interval * 0.25)),
        totalGanti: res.totalGanti,
        plateauRate: useModel ? res.plateauRate : gInfo.plateauRate,
        source: useModel ? 'Model' : 'Global',
        curve: mVisits.length >= 150 ? buildDisplayCurve(mVisits, replacedSet, catMeta) : null
      };
    }
    modelBehaviorMap[mg] = { visits: mVisits.length, parts: partsObj };
    if (mVisits.length >= 50) {
      modelBehaviorList.push({
        model: mg,
        visits: mVisits.length,
        parts: Object.fromEntries(PART_CATEGORIES.map(c => {
          const p = partsObj[c.key];
          return [c.key, {
            interval: p.interval,
            basis: p.basis,
            tol: p.tol,
            sampleGanti: p.totalGanti,
            plateauRate: p.plateauRate,
            source: p.source,
            curve: p.curve
          }];
        }))
      });
    }
  }

  // 6. CHRONOLOGICAL REPLAY: Compute Potensi, Ganti, and Ganti dari Potensi per Month
  const monthsSorted = [...partMonthsAvailable].sort();
  const yearsSorted = [...new Set(monthsSorted.map(m => m.slice(0, 4)))].sort();

  const potensiByMonthCat = {};
  const gantiFromPotensiByMonthCat = {};

  // Pre-group visits by VIN chronologically to track last replacement properly
  const vinChronoVisits = new Map();
  for (const v of uniqueNonPrtVisits) {
    if (!vinChronoVisits.has(v.vin)) vinChronoVisits.set(v.vin, []);
    vinChronoVisits.get(v.vin).push(v);
  }

  for (const [vin, vList] of vinChronoVisits.entries()) {
    vList.sort((a, b) => a.tgl - b.tgl);
    const rate = vinKmPerDay.get(vin) || medianKmPerDay;

    for (const v of vList) {
      const mBeh = modelBehaviorMap[v.modelGroup]?.parts;
      for (const catMeta of PART_CATEGORIES) {
        const cat = catMeta.key;
        const rule = mBeh ? mBeh[cat] : globalBehavior[cat];
        const interval = rule.interval;
        const tol = rule.tol;

        // Find last replacement strictly BEFORE this month
        const reps = vinReplacements.get(`${vin}|${cat}`) || [];
        let lastRep = null;
        for (let rIdx = reps.length - 1; rIdx >= 0; rIdx--) {
          if (reps[rIdx].ym < v.ym) {
            lastRep = reps[rIdx];
            break;
          }
        }

        let usage = null;
        if (catMeta.basis === 'months') {
          if (lastRep) {
            usage = (v.tgl - lastRep.tgl) / (86400000 * 30.4375);
          } else if (v.ageM !== null) {
            usage = v.ageM;
          }
        } else {
          if (lastRep) {
            const deltaDays = Math.max(0, (v.tgl - lastRep.tgl) / 86400000);
            const kmDiff = (v.km > 0 && lastRep.km > 0 && v.km >= lastRep.km) ? (v.km - lastRep.km) : (deltaDays * rate);
            usage = kmDiff;
          } else if (v.km > 0) {
            usage = v.km;
          }
        }

        if (usage !== null && usage >= (interval - tol)) {
          const mcKey = `${v.ym}|${cat}`;
          potensiByMonthCat[mcKey] = (potensiByMonthCat[mcKey] || 0) + 1;
          if (replacedSet.has(`${v.ym}|${cat}|${vin}`)) {
            gantiFromPotensiByMonthCat[mcKey] = (gantiFromPotensiByMonthCat[mcKey] || 0) + 1;
          }
        }
      }
    }
  }

  // Build Excel-matching structured matrix tables
  const monthlyMatrix = PART_CATEGORIES.map(catMeta => {
    const cat = catMeta.key;
    const byMonth = {};
    const byYear = {};
    let totalPot = 0, totalGan = 0, totalGdp = 0;

    for (const ym of monthsSorted) {
      const yr = ym.slice(0, 4);
      const mcKey = `${ym}|${cat}`;
      const pot = potensiByMonthCat[mcKey] || 0;
      const gan = gantiByMonthCat[mcKey] || 0;
      const gdp = gantiFromPotensiByMonthCat[mcKey] || 0;
      byMonth[ym] = {
        potensi: pot,
        ganti: gan,
        pct: pot > 0 ? Number(((gan / pot) * 100).toFixed(2)) : 0,
        gantiDariPotensi: gdp,
        purePct: pot > 0 ? Number(((gdp / pot) * 100).toFixed(2)) : 0
      };
      if (!byYear[yr]) byYear[yr] = { potensi: 0, ganti: 0, gantiDariPotensi: 0, monthsCount: 0 };
      byYear[yr].potensi += pot;
      byYear[yr].ganti += gan;
      byYear[yr].gantiDariPotensi += gdp;
      byYear[yr].monthsCount++;
      totalPot += pot;
      totalGan += gan;
      totalGdp += gdp;
    }

    for (const yr of yearsSorted) {
      if (!byYear[yr]) byYear[yr] = { potensi: 0, ganti: 0, gantiDariPotensi: 0, monthsCount: 0 };
      byYear[yr].pct = byYear[yr].potensi > 0 ? Number(((byYear[yr].ganti / byYear[yr].potensi) * 100).toFixed(2)) : 0;
      byYear[yr].purePct = byYear[yr].potensi > 0 ? Number(((byYear[yr].gantiDariPotensi / byYear[yr].potensi) * 100).toFixed(2)) : 0;
    }

    return {
      part: cat,
      basis: catMeta.basis,
      globalInterval: globalBehavior[cat].interval,
      byMonth,
      byYear,
      total: {
        potensi: totalPot,
        ganti: totalGan,
        pct: totalPot > 0 ? Number(((totalGan / totalPot) * 100).toFixed(2)) : 0,
        gantiDariPotensi: totalGdp,
        purePct: totalPot > 0 ? Number(((totalGdp / totalPot) * 100).toFixed(2)) : 0
      }
    };
  });

  // Grand Totals per month & per year
  const grandTotals = { byMonth: {}, byYear: {}, total: { potensi: 0, ganti: 0, gantiDariPotensi: 0 } };
  for (const ym of monthsSorted) {
    let pot = 0, gan = 0, gdp = 0;
    for (const row of monthlyMatrix) {
      pot += row.byMonth[ym].potensi;
      gan += row.byMonth[ym].ganti;
      gdp += row.byMonth[ym].gantiDariPotensi;
    }
    grandTotals.byMonth[ym] = {
      potensi: pot,
      ganti: gan,
      pct: pot > 0 ? Number(((gan / pot) * 100).toFixed(2)) : 0,
      gantiDariPotensi: gdp,
      purePct: pot > 0 ? Number(((gdp / pot) * 100).toFixed(2)) : 0
    };
  }
  for (const yr of yearsSorted) {
    let pot = 0, gan = 0, gdp = 0, mc = 0;
    for (const row of monthlyMatrix) {
      pot += row.byYear[yr].potensi;
      gan += row.byYear[yr].ganti;
      gdp += row.byYear[yr].gantiDariPotensi;
      mc = Math.max(mc, row.byYear[yr].monthsCount);
    }
    grandTotals.byYear[yr] = {
      potensi: pot,
      ganti: gan,
      pct: pot > 0 ? Number(((gan / pot) * 100).toFixed(2)) : 0,
      gantiDariPotensi: gdp,
      purePct: pot > 0 ? Number(((gdp / pot) * 100).toFixed(2)) : 0,
      monthsCount: mc
    };
    grandTotals.total.potensi += pot;
    grandTotals.total.ganti += gan;
    grandTotals.total.gantiDariPotensi += gdp;
  }
  grandTotals.total.pct = grandTotals.total.potensi > 0
    ? Number(((grandTotals.total.ganti / grandTotals.total.potensi) * 100).toFixed(2)) : 0;
  grandTotals.total.purePct = grandTotals.total.potensi > 0
    ? Number(((grandTotals.total.gantiDariPotensi / grandTotals.total.potensi) * 100).toFixed(2)) : 0;

  // 7. PER-VIN PREDICTIVE PROFILES (Ready for Follow-Up Funneling!)
  const accuByNopol = buildAccuCareByNopol(accuCsvText);
  let accuMatchedCount = 0;
  let accuReplacedSuppressed = 0;
  let accuRechargeFlagged = 0;

  let maxDateMs = 0;
  for (const v of allVisits) {
    if (v.tgl.getTime() > maxDateMs) maxDateMs = v.tgl.getTime();
  }
  const refDate = new Date(maxDateMs || Date.now());
  const refYmd = formatYmd(refDate);

  const vinPredictions = [];
  const accuCareLookupByVin = {};
  const accuCareLookupByNopol = {};

  for (const [vin, vList] of vinVisitsMap.entries()) {
    // Take latest non-PDI visit
    const nonPdi = vList.filter(v => v.rt !== 'PDI');
    const latest = nonPdi.length ? nonPdi[nonPdi.length - 1] : vList[vList.length - 1];
    if (!latest) continue;

    // Cross-match with Accu Care live Midtronics history by Nopol
    let accuEntry = null;
    const npKey = normalizeNopolKey(latest.nopol);
    if (npKey && accuByNopol.has(npKey)) {
      accuEntry = accuByNopol.get(npKey);
    } else {
      for (let k = vList.length - 1; k >= 0; k--) {
        const altKey = normalizeNopolKey(vList[k].nopol);
        if (altKey && accuByNopol.has(altKey)) {
          accuEntry = accuByNopol.get(altKey);
          break;
        }
      }
    }

    let accuInfo = null;
    if (accuEntry) {
      accuMatchedCount++;
      const refMs = Math.max(refDate.getTime(), Date.now());
      const rep = accuEntry.latestReplaced;
      const lat = accuEntry.latest;
      if (rep && ((refMs - rep.ms) / (86400000 * 30.4375)) <= 24) {
        accuInfo = { st: 'REPLACED', dt: rep.ymd, lbl: 'Sudah Ganti Aki (Accu Care)' };
      } else if (lat && lat.hasil.toLowerCase().includes('recharge') && ((refMs - lat.ms) / (86400000 * 30.4375)) <= 12) {
        accuInfo = { st: 'RECHARGE', dt: lat.ymd, lbl: 'Good Recharge (Accu Care)' };
      } else if (lat && lat.hasil.toLowerCase().includes('good') && ((refMs - lat.ms) / 86400000) <= 90) {
        accuInfo = { st: 'GOOD', dt: lat.ymd, lbl: 'Good Battery (Accu Care)' };
      }
      if (accuInfo) {
        accuCareLookupByVin[vin] = accuInfo;
        if (npKey) accuCareLookupByNopol[npKey] = accuInfo;
      }
    }

    const rate = vinKmPerDay.get(vin) || medianKmPerDay;
    const daysSinceLast = Math.max(0, (refDate - latest.tgl) / 86400000);
    const estKm = latest.km > 0 ? Math.round(latest.km + daysSinceLast * rate) : 0;
    const estAgeM = latest.deliv ? Math.max(0, Math.round((refDate - latest.deliv) / (86400000 * 30.4375))) : null;

    const mBeh = modelBehaviorMap[latest.modelGroup]?.parts;
    const dueParts = [];
    const soonParts = [];
    const recentParts = [];

    for (const catMeta of PART_CATEGORIES) {
      const cat = catMeta.key;
      const rule = mBeh ? mBeh[cat] : globalBehavior[cat];
      const reps = vinReplacements.get(`${vin}|${cat}`) || [];
      const lastRep = reps.length ? reps[reps.length - 1] : null;

      let usage = null;
      if (catMeta.basis === 'months') {
        if (lastRep) usage = (refDate - lastRep.tgl) / (86400000 * 30.4375);
        else if (estAgeM !== null) usage = estAgeM;
      } else {
        if (lastRep) {
          const dDays = Math.max(0, (refDate - lastRep.tgl) / 86400000);
          usage = (estKm > 0 && lastRep.km > 0 && estKm >= lastRep.km) ? (estKm - lastRep.km) : (dDays * rate);
        } else if (estKm > 0) {
          usage = estKm;
        }
      }

      if (usage === null) continue;
      if (usage >= rule.interval) {
        dueParts.push(cat);
      } else if (usage >= rule.interval - rule.tol) {
        soonParts.push(cat);
      } else if (lastRep) {
        recentParts.push(cat);
      }
    }

    // Apply Accu Care intelligence to Accu predictions
    if (accuInfo?.st === 'REPLACED') {
      const hadAccu = dueParts.includes('Accu') || soonParts.includes('Accu');
      if (hadAccu) accuReplacedSuppressed++;
      const dIdx = dueParts.indexOf('Accu');
      if (dIdx !== -1) dueParts.splice(dIdx, 1);
      const sIdx = soonParts.indexOf('Accu');
      if (sIdx !== -1) soonParts.splice(sIdx, 1);
    } else if (accuInfo?.st === 'RECHARGE') {
      accuRechargeFlagged++;
      const sIdx = soonParts.indexOf('Accu');
      if (sIdx !== -1) soonParts.splice(sIdx, 1);
      if (!dueParts.includes('Accu')) dueParts.unshift('Accu');
    } else if (accuInfo?.st === 'GOOD') {
      const dIdx = dueParts.indexOf('Accu');
      if (dIdx !== -1) dueParts.splice(dIdx, 1);
      const sIdx = soonParts.indexOf('Accu');
      if (sIdx !== -1) soonParts.splice(sIdx, 1);
    }

    if (dueParts.length > 0 || soonParts.length > 0) {
      // Compact representation so JSON stays fast and light!
      vinPredictions.push({
        v: vin,
        np: latest.nopol,
        m: latest.modelGroup,
        mr: latest.modelRaw,
        c: latest.customer,
        cp: latest.contact,
        ph: latest.phone,
        sa: latest.sa,
        ld: latest.ymd,
        lym: latest.ym,
        lkm: latest.km,
        ekm: estKm,
        age: estAgeM,
        del: latest.deliv ? formatYmd(latest.deliv) : '',
        due: dueParts,
        soon: soonParts,
        accu: accuInfo,
        cnt: dueParts.length * 10 + soonParts.length + (accuInfo?.st === 'RECHARGE' ? 5 : 0)
      });
    }
  }

  // Also index standalone Accu Care checks (for Nopol not yet in Part Predictive sales history)
  for (const [npKey, entry] of accuByNopol.entries()) {
    if (accuCareLookupByNopol[npKey]) continue;
    const refMs = Math.max(refDate.getTime(), Date.now());
    const rep = entry.latestReplaced;
    const lat = entry.latest;
    if (rep && ((refMs - rep.ms) / (86400000 * 30.4375)) <= 24) {
      accuCareLookupByNopol[npKey] = { st: 'REPLACED', dt: rep.ymd, lbl: 'Sudah Ganti Aki (Accu Care)' };
    } else if (lat && lat.hasil.toLowerCase().includes('recharge') && ((refMs - lat.ms) / (86400000 * 30.4375)) <= 12) {
      accuCareLookupByNopol[npKey] = { st: 'RECHARGE', dt: lat.ymd, lbl: 'Good Recharge (Accu Care)' };
    } else if (lat && lat.hasil.toLowerCase().includes('good') && ((refMs - lat.ms) / 86400000) <= 90) {
      accuCareLookupByNopol[npKey] = { st: 'GOOD', dt: lat.ymd, lbl: 'Good Battery (Accu Care)' };
    }
  }

  // Sort VIN predictions: most recent active customers with highest predicted part needs first
  vinPredictions.sort((a, b) => {
    if (b.lym !== a.lym) return b.lym.localeCompare(a.lym);
    return b.cnt - a.cnt;
  });

  return {
    meta: {
      computedAt: new Date().toISOString(),
      computeMs: Date.now() - t0,
      refDate: refYmd,
      months: monthsSorted,
      years: yearsSorted,
      totalSalesRows: allVisits.length,
      totalNonPrtVisits: uniqueNonPrtVisits.length,
      totalUniqueVins: vinVisitsMap.size,
      totalVinsWithPrediction: vinPredictions.length,
      totalPartLines,
      matchedPartLines,
      twcExcluded,
      medianKmPerDay,
      accuCareRows: accuByNopol.size,
      accuMatchedCount,
      accuReplacedSuppressed,
      accuRechargeFlagged
    },
    categories: PART_CATEGORIES.map(c => ({ key: c.key, basis: c.basis })),
    globalBehavior,
    modelBehavior: modelBehaviorList,
    monthlyMatrix,
    grandTotals,
    vinPredictions,
    accuCareLookupByVin,
    accuCareLookupByNopol
  };
}

module.exports = {
  PART_CATEGORIES,
  computePartPredictive,
  classifyPartName,
  normalizeModelGroup
};
