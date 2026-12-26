const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');
const { computePartPredictive } = require('./lib/partPredictiveEngine');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');

const DOC_ID = '1HOQ3_UYada8g4uGN6VhnAS6jI0LMA3GPcnUoPVxOPr8';
const GID_BOOKING = '0';
const GID_JOB_HISTORY = '1425998962';
const GID_STO = '669300407';
const GID_JOB_HISTORY_2025 = '229849563';

// Spreadsheet WIP (Work In Progress — Evergreen auto-discovers tabs by name)
const DOC_ID_WIP = '1PoXWBRJafxE3fYr479k-ZczgBTd4uOS_cFRs6Xi5PJs';
const GID_WIP_MAIN = '1691318476';  // fallback: progress status < 40
const GID_WIP_PLAN = '1364811298';  // fallback: Planning Cetak SI
const GID_WIP_TCARE = '1424740884'; // fallback: TCARE
const GID_WIP_REPORT = '984170393'; // fallback: REPORT

// Spreadsheet CR7 (Saran Perbaikan Setelah Servis)
const DOC_ID_CR7 = '1Ji1MPCuOVvZ-j-udU-upzv46xBIiUXhnQnUEGGGVmnc';

// Spreadsheet Part Predictive (Evergreen auto-discovers PART HYSTOR* & PENJUALAN SERVICE* tabs)
const DOC_ID_PART_PREDICTIVE = '1DjmBMcQqj3aTsAE3ud1b4zHKhylIhdmKFjEH-nXxk2I';
const FALLBACK_PP_PART_GIDS = [
  { name: 'PART HYSTORY 2025', gid: '0' },
  { name: 'PART HYSTORI 2026', gid: '2001556150' }
];
const FALLBACK_PP_SALES_GIDS = [
  { name: 'PENJUALAN SERVICE 2025-2026', gid: '1358095648' }
];
const PART_PREDICTIVE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
let partPredictiveCache = null;
let partPredictiveCacheAt = 0;
let partPredictiveCacheJson = null;
let partPredictiveCacheGzip = null;
let partPredictiveLookupJson = null;
let partPredictiveLookupGzip = null;
let partPredictiveInFlight = null;

// Lazy-loader for AT GYR REMIND sub-app (zero startup cost until opened)
let _remindAppInstance = null;
function getRemindApp() {
  if (!_remindAppInstance) {
    _remindAppInstance = require('./remind/remindApp');
  }
  return _remindAppInstance;
}

// Lazy-loader for ACCU CARE sub-app (zero startup cost until opened)
let _accucareAppInstance = null;
function getAccucareApp() {
  if (!_accucareAppInstance) {
    _accucareAppInstance = require('./accucare/accucareApp');
  }
  return _accucareAppInstance;
}

async function fetchPartPredictiveData(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && partPredictiveCache && (now - partPredictiveCacheAt) < PART_PREDICTIVE_CACHE_TTL_MS) {
    return {
      data: partPredictiveCache,
      jsonBuf: partPredictiveCacheJson,
      gzipBuf: partPredictiveCacheGzip,
      lookupBuf: partPredictiveLookupJson,
      lookupGzip: partPredictiveLookupGzip,
      fromCache: true
    };
  }
  if (!forceRefresh && partPredictiveInFlight) {
    return partPredictiveInFlight;
  }

  const loadPromise = (async () => {
    let partTabs = [];
    let salesTabs = [];
    try {
      const html = await fetchUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID_PART_PREDICTIVE}/htmlview`);
      const matches = [...html.matchAll(/name:\s*"([^"]+)"[^}]*?gid:\s*"?(\d+)"?/g)];
      for (const m of matches) {
        const name = m[1].trim();
        const gid = m[2].trim();
        const upper = name.toUpperCase();
        if (upper.includes('PENJUALAN') || upper.includes('SERVICE SALES')) {
          salesTabs.push({ name, gid });
        } else if (upper.includes('PART')) {
          partTabs.push({ name, gid });
        }
      }
    } catch (e) {
      console.warn('[Part Predictive] htmlview tab discovery fallback:', e.message);
    }

    if (!partTabs.length) partTabs = FALLBACK_PP_PART_GIDS;
    if (!salesTabs.length) salesTabs = FALLBACK_PP_SALES_GIDS;

    const fetchTabCsv = async (tab) => {
      const url = `https://docs.google.com/spreadsheets/d/${DOC_ID_PART_PREDICTIVE}/export?format=csv&gid=${tab.gid}`;
      const csv = await fetchUrl(url);
      if (csv === null || csv === undefined) {
        throw new Error(`Sheet "${tab.name}" gagal dimuat`);
      }
      const trimmed = csv.trim();
      if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
        throw new Error(`Sheet "${tab.name}" tidak bisa diakses (pastikan Share = Anyone with the link can view)`);
      }
      // Empty future-year sheet (e.g. PART HYSTORI 2027 created ahead of time) returns empty string — skip safely
      return trimmed ? csv : '';
    };

    const fetchAccuCsvSafe = async () => {
      try {
        const u = `https://docs.google.com/spreadsheets/d/1OA4SVjed1364WTER1AkjZ6_mGLWBC4iaLIb57w3jgu8/gviz/tq?tqx=out:csv&gid=510157981&tq=${encodeURIComponent('select A,B,C,D')}&t=${Date.now()}`;
        const csv = await Promise.race([
          fetchUrl(u),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Accu Care timeout')), 6000))
        ]);
        if (csv && !csv.trim().startsWith('<')) return csv;
      } catch (err) {
        console.warn('[Part Predictive] Accu Care live fetch skipped:', err.message);
      }
      return '';
    };

    const fetchCr7CsvsSafe = async () => {
      try {
        const cr7Work = (async () => {
          let cr7Tabs = [];
          try {
            const cHtml = await fetchUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID_CR7}/htmlview`);
            const cMatches = [...cHtml.matchAll(/name:\s*"([^"]+)"[^}]*?gid:\s*"?(\d+)"?/g)];
            const seenGid = new Set();
            for (const m of cMatches) {
              if (!seenGid.has(m[2])) {
                seenGid.add(m[2]);
                cr7Tabs.push({ name: m[1].trim(), gid: m[2].trim() });
              }
            }
          } catch (_) {}
          if (!cr7Tabs.length) cr7Tabs = [{ name: 'cr7', gid: '0' }];
          const csvList = await Promise.all(cr7Tabs.map(t =>
            fetchUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID_CR7}/export?format=csv&gid=${t.gid}`)
              .catch(() => '')
          ));
          return csvList.filter(c => c && !c.trim().startsWith('<'));
        })();
        return await Promise.race([
          cr7Work,
          new Promise((_, rej) => setTimeout(() => rej(new Error('CR7 timeout')), 6000))
        ]);
      } catch (err) {
        console.warn('[Part Predictive] CR7 live fetch skipped:', err.message);
      }
      return [];
    };

    const [salesCsvs, partCsvs, accuCsv, cr7Csvs] = await Promise.all([
      Promise.all(salesTabs.map(fetchTabCsv)),
      Promise.all(partTabs.map(fetchTabCsv)),
      fetchAccuCsvSafe(),
      fetchCr7CsvsSafe()
    ]);

    const result = computePartPredictive(salesCsvs, partCsvs, accuCsv, cr7Csvs);
    result.meta.tabsLoaded = {
      sales: salesTabs.map(t => t.name),
      parts: partTabs.map(t => t.name)
    };

    const payload = { success: true, data: result };
    const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
    const gzipBuf = zlib.gzipSync(jsonBuf, { level: 6 });

    // Build ultra-compact lookup map (VIN & Nopol -> predicted parts + Accu Care + CR7 status) for POTENSI FU
    const byVin = {};
    const byNopol = {};
    for (const vp of (result.vinPredictions || [])) {
      const compact = {
        due: vp.due || [],
        soon: vp.soon || [],
        ekm: vp.ekm || 0,
        age: vp.age,
        sa: vp.sa || '',
        accu: vp.accu || null,
        cr7: vp.cr7 || null
      };
      if (vp.v) byVin[vp.v] = compact;
      const npKey = String(vp.np || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (npKey && !byNopol[npKey]) byNopol[npKey] = compact;
    }
    // Include Accu Care-only records (e.g. recently Replaced Battery or Good Recharge not yet in vinPredictions)
    for (const [vinKey, accuVal] of Object.entries(result.accuCareLookupByVin || {})) {
      if (!byVin[vinKey]) byVin[vinKey] = { due: [], soon: [], ekm: 0, age: null, sa: '', accu: accuVal, cr7: null };
      else if (!byVin[vinKey].accu) byVin[vinKey].accu = accuVal;
    }
    for (const [npKey, accuVal] of Object.entries(result.accuCareLookupByNopol || {})) {
      if (!byNopol[npKey]) byNopol[npKey] = { due: [], soon: [], ekm: 0, age: null, sa: '', accu: accuVal, cr7: null };
      else if (!byNopol[npKey].accu) byNopol[npKey].accu = accuVal;
    }
    // Include CR7-only records (e.g. VINs with CR7 recommendations even if no regular due/soon parts)
    for (const [vinKey, cr7Val] of Object.entries(result.cr7LookupByVin || {})) {
      if (!byVin[vinKey]) byVin[vinKey] = { due: [], soon: [], ekm: 0, age: null, sa: cr7Val.sa || '', accu: null, cr7: cr7Val };
      else if (!byVin[vinKey].cr7) byVin[vinKey].cr7 = cr7Val;
    }
    for (const [npKey, cr7Val] of Object.entries(result.cr7LookupByNopol || {})) {
      if (!byNopol[npKey]) byNopol[npKey] = { due: [], soon: [], ekm: 0, age: null, sa: cr7Val.sa || '', accu: null, cr7: cr7Val };
      else if (!byNopol[npKey].cr7) byNopol[npKey].cr7 = cr7Val;
    }
    const lookupPayload = {
      success: true,
      refDate: result.meta?.refDate || '',
      totalVins: Object.keys(byVin).length,
      byVin,
      byNopol
    };
    const lookupBuf = Buffer.from(JSON.stringify(lookupPayload), 'utf8');
    const lookupGzip = zlib.gzipSync(lookupBuf, { level: 6 });

    partPredictiveCache = result;
    partPredictiveCacheAt = Date.now();
    partPredictiveCacheJson = jsonBuf;
    partPredictiveCacheGzip = gzipBuf;
    partPredictiveLookupJson = lookupBuf;
    partPredictiveLookupGzip = lookupGzip;

    return { data: result, jsonBuf, gzipBuf, lookupBuf, lookupGzip, fromCache: false };
  })();

  partPredictiveInFlight = loadPromise;
  try {
    return await loadPromise;
  } finally {
    if (partPredictiveInFlight === loadPromise) partPredictiveInFlight = null;
  }
}

function fetchUrl(url, timeoutMs = 12000, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'Accept-Encoding': 'gzip, deflate',
          'User-Agent': 'Mozilla/5.0 (compatible; DashboardATGYR/1.0)'
        }
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) return reject(new Error('Too many redirects'));
          const nextUrl = res.headers.location.startsWith('http')
            ? res.headers.location
            : new URL(res.headers.location, url).toString();
          return fetchUrl(nextUrl, timeoutMs, redirectsLeft - 1).then(resolve).catch(reject);
        }
        const encoding = String(res.headers['content-encoding'] || '').toLowerCase();
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks);
          if (encoding === 'gzip') {
            zlib.gunzip(raw, (err, decoded) => {
              if (err) return reject(err);
              resolve(decoded.toString('utf8'));
            });
          } else if (encoding === 'deflate') {
            zlib.inflate(raw, (err, decoded) => {
              if (err) return reject(err);
              resolve(decoded.toString('utf8'));
            });
          } else {
            resolve(raw.toString('utf8'));
          }
        });
        res.on('error', reject);
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Request timeout after ${timeoutMs}ms`));
    });
    req.on('error', reject);
  });
}

function parseCSV(text) {
  const lines = text.split('\n');
  const result = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const row = [];
    let current = '';
    let inQuotes = false;
    for (let j = 0; j < line.length; j++) {
      const c = line[j];
      if (c === '"') {
        inQuotes = !inQuotes;
      } else if (c === ',' && !inQuotes) {
        row.push(current.trim());
        current = '';
      } else {
        current += c;
      }
    }
    row.push(current.trim());
    result.push(row);
  }
  return result;
}

function cleanNum(val) {
  if (!val) return 0;
  let cleaned = val.toString().replace(/\./g, '').replace(/,/g, '.');
  let num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

function normalizeDate(str) {
  if (!str) return null;
  str = str.trim();
  // YYYY-MM-DD
  if (str.match(/^\d{4}-\d{2}-\d{2}$/)) return str;
  // DD-MM-YYYY or DD/MM/YYYY
  const ddmmyyyy = str.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (ddmmyyyy) return `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
  return null;
}

function normalizeSA(saName) {
  if (!saName) return 'OTHER';
  const u = saName.toUpperCase().trim();
  if (u.includes('AYU')) return 'AYU';
  if (u.includes('AJS') || u.includes('AJUS')) return 'AJS';
  if (u.includes('WBN') || u.includes('WIBANI')) return 'WBN';
  if (u.includes('FIK') || u.includes('RAFIK')) return 'FIK';
  if (u.includes('THS2') || u.includes('TMS 2') || u.includes('TMS2')) return 'THS2';
  if (u.includes('THS') || u.includes('TMS 1') || u.includes('TMS1')) return 'THS';
  if (u.includes('PDS')) return 'PDS';
  return u;
}

function extractTCareCategory(noteStr) {
  if (!noteStr) return 'NON_TCARE';
  const u = noteStr.toUpperCase();
  if (u.includes('TCARE') || u.includes('TC LP') || u.includes('/TC')) {
    const match = u.match(/(\d+0?K)/);
    if (match) return match[1];
    return 'TCARE_OTHER';
  }
  return 'NON_TCARE';
}

function extractSbeKmCategory(row) {
  const job = (row[16] || '').toUpperCase();
  const jobSbe = (row[17] || '').toUpperCase();
  const repairType = (row[18] || '').toUpperCase();
  const notes = (row[39] || '').toUpperCase();

  const combined = `${job} ${jobSbe} ${repairType} ${notes}`;
  
  let kmNum = null;
  const dottedMatch = combined.match(/(\d{1,3}\.\d{3})\s*KM/i);
  if (dottedMatch) {
    kmNum = parseInt(dottedMatch[1].replace(/\./g, ''), 10);
  } else {
    const kMatch = combined.match(/(\d+)\s*K\b/i);
    if (kMatch) {
      kmNum = parseInt(kMatch[1], 10) * 1000;
    } else {
      const numMatch = combined.match(/(\d{4,6})\s*KM/i);
      if (numMatch) {
        kmNum = parseInt(numMatch[1], 10);
      }
    }
  }

  if (!kmNum) {
    const fjMatch = notes.match(/FJ\s*(\d+)K/i);
    if (fjMatch) {
      kmNum = parseInt(fjMatch[1], 10) * 1000;
    }
  }

  if (kmNum !== null) {
    const kmK = Math.round(kmNum / 1000);
    if (kmK === 10) return '10K';
    if (kmK === 20) return '20K';
    if (kmK === 30) return '30K';
    if (kmK === 40) return '40K';
    if (kmK === 50) return '50K';
    if (kmK === 60) return '60K';
    if (kmK === 70) return '70K';
    if (kmK === 80) return '80K';
    if (kmK === 90) return '90K';
    if (kmK === 100) return '100K';
    if ([15, 25, 35, 45, 55, 65, 75, 85, 95].includes(kmK)) return '15/25K';
    if (kmK > 100) return '>100K';
    return `${kmK}K`;
  }

  return 'OTHER_KM';
}

async function getSheetData(gid, fallbackFilename) {
  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${DOC_ID}/export?format=csv&gid=${gid}`;
    const csvData = await fetchUrl(csvUrl);
    if (csvData && csvData.length > 500 && !csvData.includes('<!DOCTYPE html>')) {
      try {
        fs.writeFileSync(path.join(DATA_DIR, fallbackFilename), csvData);
      } catch (writeErr) {
        // Read-only filesystem on Vercel serverless
      }
      return csvData;
    }
  } catch (e) {
    console.warn(`Fetch live GID ${gid} failed, using local cache:`, e.message);
  }

  const localPath = path.join(DATA_DIR, fallbackFilename);
  if (fs.existsSync(localPath)) {
    return fs.readFileSync(localPath, 'utf8');
  }
  return '';
}

async function getSheetByName(sheetName, fallbackFilename) {
  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${DOC_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
    const csvData = await fetchUrl(csvUrl);
    if (csvData && csvData.length > 500 && !csvData.includes('<!DOCTYPE html>')) {
      try {
        fs.writeFileSync(path.join(DATA_DIR, fallbackFilename), csvData);
      } catch (writeErr) {
        // Read-only filesystem on Vercel serverless
      }
      return csvData;
    }
  } catch (e) {
    console.warn(`Fetch live Sheet ${sheetName} failed, using local cache:`, e.message);
  }

  const localPath = path.join(DATA_DIR, fallbackFilename);
  if (fs.existsSync(localPath)) {
    return fs.readFileSync(localPath, 'utf8');
  }
  return '';
}

function normalizeKecamatanAndKab(kecRaw, kabRaw) {
  let kec = (kecRaw || '').toUpperCase().trim();
  let kab = (kabRaw || '').toUpperCase().trim();

  if (kec === '#N/A' || kec === '-' || kec === '0') kec = '';
  if (kab === '#N/A' || kab === '-' || kab === '0') kab = '';

  // Clean KABUPATEN / KAB. prefix for comparison
  let cleanKab = kab.replace(/^KABUPATEN\s+/i, 'KAB. ').trim();
  if (cleanKab === 'GIANYAR') cleanKab = 'KAB. GIANYAR';
  if (cleanKab === 'BANGLI') cleanKab = 'KAB. BANGLI';
  if (cleanKab === 'KLUNGKUNG') cleanKab = 'KAB. KLUNGKUNG';
  if (cleanKab === 'DENPASAR' || cleanKab === 'KOTA DENPASAR') cleanKab = 'KOTA DENPASAR';
  if (cleanKab === 'BADUNG') cleanKab = 'KAB. BADUNG';
  if (cleanKab === 'KARANGASEM' || cleanKab === 'KARANGSEM') cleanKab = 'KAB. KARANGASEM';
  if (cleanKab === 'TABANAN') cleanKab = 'KAB. TABANAN';
  if (cleanKab === 'BULELENG') cleanKab = 'KAB. BULELENG';
  if (cleanKab === 'JEMBRANA') cleanKab = 'KAB. JEMBRANA';

  // 1. Normalize 7 Kecamatan in KAB. GIANYAR
  if (kec.includes('BLAHBATUH') || kec.includes('BELAH BATUH') || kec === 'BLAHBATU') {
    return { kecamatan: 'KEC. BLAHBATUH', kabupaten: 'KAB. GIANYAR' };
  }
  if (kec.includes('TAMPAKSIRING') || kec.includes('TAMPAK SIRING') || kec === 'TPS') {
    return { kecamatan: 'KEC. TAMPAKSIRING', kabupaten: 'KAB. GIANYAR' };
  }
  if (kec.includes('TEGALLALANG') || kec.includes('TEGALALANG') || kec === 'TEGALLANG') {
    return { kecamatan: 'KEC. TEGALLALANG', kabupaten: 'KAB. GIANYAR' };
  }
  if (kec.includes('UBUD')) {
    return { kecamatan: 'KEC. UBUD', kabupaten: 'KAB. GIANYAR' };
  }
  if (kec.includes('SUKAWATI')) {
    return { kecamatan: 'KEC. SUKAWATI', kabupaten: 'KAB. GIANYAR' };
  }
  if (kec.includes('PAYANGAN')) {
    return { kecamatan: 'KEC. PAYANGAN', kabupaten: 'KAB. GIANYAR' };
  }
  if (kec === 'KEC. GIANYAR' || kec === 'GIANYAR' || kec === 'GYR' || (cleanKab === 'KAB. GIANYAR' && ['ABIANBASE', 'BAKBAKAN', 'PETAK', 'SIANGAN'].includes(kec))) {
    return { kecamatan: 'KEC. GIANYAR', kabupaten: 'KAB. GIANYAR' };
  }

  // 2. Normalize 4 Kecamatan in KAB. BANGLI
  if (kec.includes('KINTAMANI')) {
    return { kecamatan: 'KEC. KINTAMANI', kabupaten: 'KAB. BANGLI' };
  }
  if (kec.includes('SUSUT')) {
    return { kecamatan: 'KEC. SUSUT', kabupaten: 'KAB. BANGLI' };
  }
  if (kec.includes('TEMBUKU')) {
    return { kecamatan: 'KEC. TEMBUKU', kabupaten: 'KAB. BANGLI' };
  }
  if (kec === 'KEC. BANGLI' || kec === 'BANGLI' || (cleanKab === 'KAB. BANGLI' && ['KAWAN', 'KUBU'].includes(kec))) {
    return { kecamatan: 'KEC. BANGLI', kabupaten: 'KAB. BANGLI' };
  }

  // 3. Normalize 4 Kecamatan in KAB. KLUNGKUNG
  if (kec.includes('NUSA PENIDA') || kec.includes('NUSAPENIDA')) {
    return { kecamatan: 'KEC. NUSA PENIDA', kabupaten: 'KAB. KLUNGKUNG' };
  }
  if (kec.includes('BANJARANGKAN') || kec.includes('BANJARANGAKAN')) {
    return { kecamatan: 'KEC. BANJARANGKAN', kabupaten: 'KAB. KLUNGKUNG' };
  }
  if (kec === 'KEC. DAWAN' || kec === 'DAWAN' || (cleanKab === 'KAB. KLUNGKUNG' && kec === 'KUSAMBA')) {
    return { kecamatan: 'KEC. DAWAN', kabupaten: 'KAB. KLUNGKUNG' };
  }
  if (kec === 'KEC. KLUNGKUNG' || kec === 'KLUNGKUNG' || kec === 'KLUNGKUN' || kec === 'KLK' || kec === 'SEMARAPURA' ||
      (cleanKab === 'KAB. KLUNGKUNG' && ['SEMARAPURA', 'SEMARAPURA KAU', 'GELGEL', 'KAMASAN', 'AKAH', 'TEGAK'].includes(kec))) {
    return { kecamatan: 'KEC. KLUNGKUNG', kabupaten: 'KAB. KLUNGKUNG' };
  }

  // 4. Normalize 4 Kecamatan in KOTA DENPASAR
  if (kec.includes('DENPASAR SELATAN') || ['SANUR', 'SIDAKARYA', 'SESETA', 'SESETAN'].includes(kec)) {
    return { kecamatan: 'KEC. DENPASAR SELATAN', kabupaten: 'KOTA DENPASAR' };
  }
  if (kec.includes('DENPASAR TIMUR')) {
    return { kecamatan: 'KEC. DENPASAR TIMUR', kabupaten: 'KOTA DENPASAR' };
  }
  if (kec.includes('DENPASAR UTARA')) {
    return { kecamatan: 'KEC. DENPASAR UTARA', kabupaten: 'KOTA DENPASAR' };
  }
  if (kec.includes('DENPASAR BARAT') || kec === 'PADANG SAMBIAN' || kec === 'DENPASAR' || kec === 'DENPSAR') {
    return { kecamatan: 'KEC. DENPASAR BARAT', kabupaten: 'KOTA DENPASAR' };
  }

  // 5. Normalize 8 Kecamatan in KAB. KARANGASEM
  if (kec.includes('MANGGIS')) return { kecamatan: 'KEC. MANGGIS', kabupaten: 'KAB. KARANGASEM' };
  if (kec.includes('SIDEMEN')) return { kecamatan: 'KEC. SIDEMEN', kabupaten: 'KAB. KARANGASEM' };
  if (kec.includes('SELAT')) return { kecamatan: 'KEC. SELAT', kabupaten: 'KAB. KARANGASEM' };
  if (kec.includes('RENDANG')) return { kecamatan: 'KEC. RENDANG', kabupaten: 'KAB. KARANGASEM' };
  if (kec.includes('ABANG')) return { kecamatan: 'KEC. ABANG', kabupaten: 'KAB. KARANGASEM' };
  if (kec.includes('BEBANDEM')) return { kecamatan: 'KEC. BEBANDEM', kabupaten: 'KAB. KARANGASEM' };
  if (kec.includes('KUBU') && !kec.includes('KUBUTAMBAHAN')) return { kecamatan: 'KEC. KUBU', kabupaten: 'KAB. KARANGASEM' };
  if (kec.includes('KARANGASEM') || kec.includes('KARANG ASEM') || kec === 'KARANGSEM' || kec === 'PADANGKERTA' || kec === 'KRA') {
    return { kecamatan: 'KEC. KARANGASEM', kabupaten: 'KAB. KARANGASEM' };
  }

  // 6. Normalize 6 Kecamatan in KAB. BADUNG
  if (kec.includes('KUTA SELATAN')) return { kecamatan: 'KEC. KUTA SELATAN', kabupaten: 'KAB. BADUNG' };
  if (kec.includes('KUTA UTARA')) return { kecamatan: 'KEC. KUTA UTARA', kabupaten: 'KAB. BADUNG' };
  if (kec === 'KEC. KUTA' || kec === 'KUTA') return { kecamatan: 'KEC. KUTA', kabupaten: 'KAB. BADUNG' };
  if (kec.includes('ABIANSEMAL')) return { kecamatan: 'KEC. ABIANSEMAL', kabupaten: 'KAB. BADUNG' };
  if (kec.includes('MENGWI') || kec === 'GULINGAN' || kec === 'BADUNG') return { kecamatan: 'KEC. MENGWI', kabupaten: 'KAB. BADUNG' };
  if (kec.includes('PETANG')) return { kecamatan: 'KEC. PETANG', kabupaten: 'KAB. BADUNG' };

  // 7. Normalize 10 Kecamatan in KAB. TABANAN
  if (kec.includes('SELEMADEG TIMUR')) return { kecamatan: 'KEC. SELEMADEG TIMUR', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('SELEMADEG BARAT')) return { kecamatan: 'KEC. SELEMADEG BARAT', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('SELEMADEG')) return { kecamatan: 'KEC. SELEMADEG', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('KEDIRI')) return { kecamatan: 'KEC. KEDIRI', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('MARGA')) return { kecamatan: 'KEC. MARGA', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('BATURITI')) return { kecamatan: 'KEC. BATURITI', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('KERAMBITAN')) return { kecamatan: 'KEC. KERAMBITAN', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('PENEBEL')) return { kecamatan: 'KEC. PENEBEL', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('PUPUAN')) return { kecamatan: 'KEC. PUPUAN', kabupaten: 'KAB. TABANAN' };
  if (kec.includes('TABANAN')) return { kecamatan: 'KEC. TABANAN', kabupaten: 'KAB. TABANAN' };

  // 8. Normalize 9 Kecamatan in KAB. BULELENG
  if (kec.includes('KUBUTAMBAHAN')) return { kecamatan: 'KEC. KUBUTAMBAHAN', kabupaten: 'KAB. BULELENG' };
  if (kec.includes('SAWAN')) return { kecamatan: 'KEC. SAWAN', kabupaten: 'KAB. BULELENG' };
  if (kec.includes('TEJAKULA')) return { kecamatan: 'KEC. TEJAKULA', kabupaten: 'KAB. BULELENG' };
  if (kec.includes('SERIRIT')) return { kecamatan: 'KEC. SERIRIT', kabupaten: 'KAB. BULELENG' };
  if (kec.includes('SUKASADA')) return { kecamatan: 'KEC. SUKASADA', kabupaten: 'KAB. BULELENG' };
  if (kec.includes('BUSUNGBIU') || kec.includes('BUSUNG BIU')) return { kecamatan: 'KEC. BUSUNGBIU', kabupaten: 'KAB. BULELENG' };
  if (kec.includes('GEROKGAK')) return { kecamatan: 'KEC. GEROKGAK', kabupaten: 'KAB. BULELENG' };
  if ((kec === 'KEC. BANJAR' || kec === 'BANJAR') && (cleanKab === 'KAB. BULELENG' || cleanKab === '')) {
    return { kecamatan: 'KEC. BANJAR', kabupaten: 'KAB. BULELENG' };
  }
  if (kec.includes('BULELENG')) return { kecamatan: 'KEC. BULELENG', kabupaten: 'KAB. BULELENG' };

  // 9. Normalize 5 Kecamatan in KAB. JEMBRANA
  if (kec.includes('NEGARA')) return { kecamatan: 'KEC. NEGARA', kabupaten: 'KAB. JEMBRANA' };
  if (kec.includes('MELAYA')) return { kecamatan: 'KEC. MELAYA', kabupaten: 'KAB. JEMBRANA' };
  if (kec.includes('MENDOYO')) return { kecamatan: 'KEC. MENDOYO', kabupaten: 'KAB. JEMBRANA' };
  if (kec.includes('PEKUTATAN')) return { kecamatan: 'KEC. PEKUTATAN', kabupaten: 'KAB. JEMBRANA' };
  if (kec.includes('JEMBRANA')) return { kecamatan: 'KEC. JEMBRANA', kabupaten: 'KAB. JEMBRANA' };

  // Other Kecamatan formatting
  if (kec && !kec.startsWith('KEC.')) {
    kec = `KEC. ${kec}`;
  }
  return {
    kecamatan: kec || 'BELUM TERDATA',
    kabupaten: cleanKab || 'LAINNYA'
  };
}

const mimeTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.gs': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon'
};

function parseStoPerson(rawName, rawCert, rawCert2) {
  if (!rawName) return null;
  let status = 'Tetap';
  let cleanName = rawName.replace(/`/g, '').trim();
  if (!cleanName || cleanName === '-') return null;

  if (/\(\s*K\s*\)/i.test(cleanName)) {
    status = 'Kontrak';
    cleanName = cleanName.replace(/\(\s*K\s*\)/gi, '').trim();
  } else if (/\(\s*T\s*\)/i.test(cleanName)) {
    status = 'Tetap';
    cleanName = cleanName.replace(/\(\s*T\s*\)/gi, '').trim();
  }

  const certs = [];
  if (rawCert && rawCert.trim()) certs.push(rawCert.trim());
  if (rawCert2 && rawCert2.trim()) certs.push(rawCert2.trim());

  return {
    name: cleanName,
    status,
    cert: certs.join(' / ') || '-'
  };
}

function parseStoSheet(csvText) {
  if (!csvText) return null;
  const rows = parseCSV(csvText);
  if (!rows || rows.length < 15) return null;

  const sto = {
    docDate: 'Gianyar, 02 - 01 - 2026',
    management: [
      { role: 'BRANCH MANAGER', name: 'Gullit Ngantung', status: 'Disetujui', cert: '-' },
      { role: 'ADM. HEAD', name: 'Reynal Sitompul', status: 'Diketahui', cert: '-' },
      { role: 'WORKSHOP HEAD', name: 'I Nengah Andika', status: 'Dibuat', cert: 'TSMT L2', empStatus: 'Tetap' }
    ],
    serviceAdvisors: [],
    controller: null,
    technicalLeader: null,
    foremen: [
      { id: 'f1', title: 'FOREMAN 1', lead: null, technicians: [] },
      { id: 'f2', title: 'FOREMAN 2', lead: null, technicians: [] },
      { id: 'f3', title: 'FOREMAN 3', lead: null, technicians: [] }
    ],
    ths: [],
    servicePoint: [],
    pds: [],
    partman: [],
    toolsKeeper: [],
    mra: [],
    billing: [],
    compositionTech: [],
    certificationsGlossary: []
  };

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      if (row[c] && row[c].toLowerCase().includes('gianyar')) {
        sto.docDate = row[c].trim();
        break;
      }
    }
  }

  // 1. Service Advisors (Rows 14 to 17)
  for (let r = 14; r <= 17; r++) {
    const row = rows[r];
    if (row && row[7] && !row[7].toLowerCase().includes('advisor') && !row[7].toLowerCase().includes('controller')) {
      const sa = parseStoPerson(row[7], row[9]);
      if (sa) sto.serviceAdvisors.push(sa);
    }
  }

  // 2. Controller (Row 22)
  const rCtrl = rows[22];
  if (rCtrl && rCtrl[7]) {
    const rNext = rows[23];
    sto.controller = parseStoPerson(rCtrl[7], rCtrl[9], rNext ? rNext[9] : '');
  }

  // 3. Technical Leader (Row 42)
  const rTL = rows[42];
  if (rTL && rTL[7]) {
    const rNext = rows[43];
    sto.technicalLeader = parseStoPerson(rTL[7], rTL[9], rNext ? rNext[9] : '');
  }

  // 4. Foreman 1 (Lead Row 26, Techs Rows 24, 25, 26, 27)
  const rF1Lead = rows[26];
  if (rF1Lead && rF1Lead[7]) {
    const rNext = rows[27];
    sto.foremen[0].lead = parseStoPerson(rF1Lead[7], rF1Lead[9], rNext ? rNext[9] : '');
  }
  for (let r = 24; r <= 27; r++) {
    const row = rows[r];
    if (row && row[12]) {
      const tech = parseStoPerson(row[12], row[14]);
      if (tech) sto.foremen[0].technicians.push(tech);
    }
  }

  // 5. Foreman 2 (Lead Row 32, Techs Rows 30, 31, 32, 33)
  const rF2Lead = rows[32];
  if (rF2Lead && rF2Lead[7]) {
    const rNext = rows[33];
    sto.foremen[1].lead = parseStoPerson(rF2Lead[7], rF2Lead[9], rNext ? rNext[9] : '');
  }
  for (let r = 30; r <= 33; r++) {
    const row = rows[r];
    if (row && row[12]) {
      const tech = parseStoPerson(row[12], row[14]);
      if (tech) sto.foremen[1].technicians.push(tech);
    }
  }

  // 6. Foreman 3 (Lead Row 38, Techs Rows 36, 37, 38, 39)
  const rF3Lead = rows[38];
  if (rF3Lead && rF3Lead[7]) {
    const rNext = rows[39];
    sto.foremen[2].lead = parseStoPerson(rF3Lead[7], rF3Lead[9], rNext ? rNext[9] : '');
  }
  for (let r = 36; r <= 39; r++) {
    const row = rows[r];
    if (row && row[12]) {
      const tech = parseStoPerson(row[12], row[14]);
      if (tech) sto.foremen[2].technicians.push(tech);
    }
  }

  // 7. THS (Rows 45, 46)
  for (let r = 45; r <= 46; r++) {
    const row = rows[r];
    if (row && row[12]) {
      const ths = parseStoPerson(row[12], row[14]);
      if (ths) sto.ths.push(ths);
    }
  }

  // 8. Service Point (Row 49)
  const rSP = rows[49];
  if (rSP && rSP[12]) {
    sto.servicePoint.push({ name: rSP[12], cert: rSP[14] || 'DT', status: 'Rotasi / Bulan' });
  }

  // 9. PDS Mekanik (Row 52)
  const rPDS = rows[52];
  if (rPDS && rPDS[12]) {
    const pds = parseStoPerson(rPDS[12], rPDS[14]);
    if (pds) sto.pds.push(pds);
  }

  // 10. Partman (Rows 56, 57)
  for (let r = 56; r <= 57; r++) {
    const row = rows[r];
    if (row && row[12]) {
      const pm = parseStoPerson(row[12], row[14]);
      if (pm) sto.partman.push(pm);
    }
  }

  // 11. Tools Keeper (Row 60)
  const rTK = rows[60];
  if (rTK && rTK[12]) {
    const tk = parseStoPerson(rTK[12], rTK[14]);
    if (tk) sto.toolsKeeper.push(tk);
  }

  // 12. MRA (Rows 63, 64)
  for (let r = 63; r <= 64; r++) {
    const row = rows[r];
    if (row && row[12]) {
      const mra = parseStoPerson(row[12], row[14]);
      if (mra) sto.mra.push(mra);
    }
  }

  // 13. Billing & Adm (Rows 68, 69)
  for (let r = 68; r <= 69; r++) {
    const row = rows[r];
    if (row && row[12]) {
      const adm = parseStoPerson(row[12], row[14]);
      if (adm) sto.billing.push(adm);
    }
  }

  // 14. Komposisi Teknisi (Rows 25-31 at col 16, 17, 18)
  for (let r = 25; r <= 31; r++) {
    const row = rows[r];
    if (row && row[16] && row[17]) {
      sto.compositionTech.push({
        category: row[16],
        count: parseInt(row[17], 10) || 0,
        pct: row[18] || '0%'
      });
    }
  }

  // 15. Glossary (Rows 13-23 at col 14)
  for (let r = 13; r <= 23; r++) {
    const row = rows[r];
    if (row && row[14] && row[14].includes('=')) {
      const [abbr, ...rest] = row[14].split('=');
      const cleanAbbr = abbr.trim();
      if (cleanAbbr.toUpperCase() === 'EL') continue; // Exclude EL
      sto.certificationsGlossary.push({
        abbr: cleanAbbr,
        desc: rest.join('=').trim()
      });
    }
  }

  // Summary counts
  let staffList = [
    { role: 'Workshop Head', ...parseStoPerson('I Nengah Andika ( T )', 'TSMT L2') },
    ...sto.serviceAdvisors.map(x => ({ role: 'Service Advisor', ...x })),
    ...(sto.controller ? [{ role: 'Controller', ...sto.controller }] : []),
    ...(sto.technicalLeader ? [{ role: 'Technical Leader', ...sto.technicalLeader }] : [])
  ];

  sto.foremen.forEach(f => {
    if (f.lead) staffList.push({ role: f.title, ...f.lead });
    f.technicians.forEach(t => staffList.push({ role: `Teknisi ${f.title}`, ...t }));
  });

  sto.ths.forEach(x => staffList.push({ role: 'THS', ...x }));
  sto.pds.forEach(x => staffList.push({ role: 'PDS Mekanik', ...x }));
  sto.partman.forEach(x => staffList.push({ role: 'Partman', ...x }));
  sto.toolsKeeper.forEach(x => staffList.push({ role: 'Tools Keeper', ...x }));
  sto.mra.forEach(x => staffList.push({ role: 'MRA', ...x }));
  sto.billing.forEach(x => staffList.push({ role: 'Billing & Adm', ...x }));

  const totalTetap = staffList.filter(m => m.status === 'Tetap').length;
  const totalKontrak = staffList.filter(m => m.status === 'Kontrak').length;

  sto.summary = {
    totalMembers: staffList.length,
    totalTetap,
    totalKontrak,
    totalTeknisi: 15,
    totalSa: sto.serviceAdvisors.length
  };

  return sto;
}

function parseKpiTeknisiSheet(csvText) {
  if (!csvText || csvText.length < 200 || csvText.includes('<!DOCTYPE html>')) return null;
  const rows = parseCSV(csvText);
  let periode = '1 - 28 OKTOBER 2026';
  const groups = [];
  let currentGrp = null;
  let grpIdx = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const colB = (r[1] || '').trim();
    const colC = (r[2] || '').trim();
    if (/20\d{2}/.test(colB) || colB.toUpperCase().includes('OKTOBER')) {
      if (!colB.toUpperCase().includes('KPI')) periode = colB;
    }
    const grpCandidate = colC.toUpperCase().startsWith('GROUP') || colC.toUpperCase() === 'THS' || colC.toUpperCase() === 'PDS'
      ? colC
      : (colB.toUpperCase().startsWith('GROUP') || colB.toUpperCase() === 'THS' || colB.toUpperCase() === 'PDS' ? colB : '');
    if (grpCandidate) {
      grpIdx++;
      const isPds = grpCandidate.toUpperCase() === 'PDS';
      const grpId = isPds ? 'grp-pds' : (grpCandidate.toUpperCase() === 'THS' ? 'grp-ths' : `grp-${grpIdx}`);
      currentGrp = { id: grpId, name: grpCandidate, isPds, technicians: [] };
      groups.push(currentGrp);
    }
    const noNum = parseInt(colB, 10);
    if (!isNaN(noNum) && noNum > 0 && colC && !colC.toUpperCase().startsWith('GROUP')) {
      if (!currentGrp) {
        grpIdx++;
        currentGrp = { id: `grp-${grpIdx}`, name: `GROUP ${grpIdx}`, technicians: [] };
        groups.push(currentGrp);
      }
      const rawTargetJam = (r[3] || '').trim();
      const isNcs = rawTargetJam.toUpperCase() === 'NCS';
      currentGrp.technicians.push({
        id: `tek-${currentGrp.id}-${noNum}`,
        no: noNum,
        name: colC,
        targetJam: isNcs ? 0 : cleanNum(rawTargetJam),
        targetJamText: isNcs ? 'NCS' : '',
        aktualJam: cleanNum(r[4]),
        targetOmset: cleanNum(r[7]),
        aktualOmset: cleanNum(r[8]),
        hok: cleanNum(r[11]),
        lt: cleanNum(r[12]),
        ti: cleanNum(r[13]),
        cr7: cleanNum(r[14]),
        sakit: cleanNum(r[15]),
        cuti: cleanNum(r[16]),
        keterangan: (r[17] || (isNcs ? 'NCS' : '')).trim()
      });
    }
  }

  if (groups.length > 0) {
    return {
      title: 'KPI TEKNISI',
      periode,
      summarySide: {
        targetBengkel: 558681846,
        pembagi: 14,
        targetPerTeknisi: 39905846,
        targetJamBengkel: 1806
      },
      groups,
      notes: [
        'TE : TINGKAT KECEPATAN TEKNISI DALAM BEKERJA',
        'OP : TINGKAT PRODUKTIFITAS BENGKEL DALAM MEMANFAATKAN TEKNISI',
        'LU : EFICIENCY PENGGUNAAN TEKNISI YANG ADA',
        '# : POTENSI T.I / GRUP UNTUK LAPORAN TEKNIK'
      ]
    };
  }
  return null;
}

async function getLiveKpiTeknisiData() {
  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${DOC_ID}/export?format=csv&gid=1193883980`;
    const csvText = await fetchUrl(csvUrl);
    const parsed = parseKpiTeknisiSheet(csvText);
    if (parsed && parsed.groups && parsed.groups.length > 0) {
      try {
        const kpiPath = path.join(DATA_DIR, 'kpi_teknisi.json');
        if (fs.existsSync(kpiPath)) {
          try {
            const cached = JSON.parse(fs.readFileSync(kpiPath, 'utf8'));
            if (cached && cached.periode && cached.periode !== '1 - 28 OKTOBER 2026') {
              parsed.periode = cached.periode;
            }
          } catch (_) {}
        }
        fs.writeFileSync(kpiPath, JSON.stringify(parsed, null, 2));
      } catch (_) {}
      return parsed;
    }
  } catch (err) {
    console.warn('Failed to fetch live KPI sheet:', err.message);
  }

  // Fallback to local cached json
  const kpiPath = path.join(DATA_DIR, 'kpi_teknisi.json');
  if (fs.existsSync(kpiPath)) {
    try {
      return JSON.parse(fs.readFileSync(kpiPath, 'utf8'));
    } catch (_) {}
  }
  return {};
}

function parseJobRows(jobRows) {
  const list = [];
  const seenOrders = new Set();
  if (jobRows && jobRows.length > 1) {
    for (let i = 1; i < jobRows.length; i++) {
      const row = jobRows[i];
      if (!row || row.length < 15) continue;

      const invDate = normalizeDate(row[2]);
      const vin = (row[12] || '').trim();
      if (!invDate || !vin) continue; // Ignore invalid dates or missing VINs

      const orderNo = (row[14] || '').trim();
      if (orderNo) seenOrders.add(orderNo);

      const repairType = (row[18] || '').toUpperCase().trim();
      const saRaw = row[21] || '';
      const sa = normalizeSA(saRaw);

      const jasa = cleanNum(row[24]);
      const part = cleanNum(row[25]);
      const oil = cleanNum(row[26]);
      const material = cleanNum(row[27]);
      const sublet = cleanNum(row[28]);
      const disc = cleanNum(row[29]);

      const revenue = jasa + part + oil + material + sublet - disc;
      const notes = row[39] || '';
      const tCareCategory = extractTCareCategory(notes);
      const isTCare = tCareCategory !== 'NON_TCARE';
      const sbeKmCategory = extractSbeKmCategory(row);
      const isSbe = repairType.includes('SBE') || (row[17] && row[17].length > 0) || (row[16] && row[16].toUpperCase().includes('SBE'));

      const customer = (row[6] || '').trim();
      const customerType = (row[15] || '').trim();
      const model = (row[5] || '').toUpperCase().trim();
      const modelType = (row[4] || '').toUpperCase().trim();
      const nopol = (row[3] || '').toUpperCase().trim();
      const lastKm = cleanNum(row[20]);
      const tech = (row[22] || 'OTHER').toUpperCase().trim();
      const { kecamatan, kabupaten } = normalizeKecamatanAndKab(row[10], row[11]);

      list.push({
        invDate,
        vin,
        nopol,
        lastKm,
        orderNo,
        customer,
        customerType,
        model,
        modelType,
        kecamatan,
        kabupaten,
        tech,
        repairType,
        sa,
        jasa,
        part,
        oil,
        material,
        sublet,
        disc,
        revenue,
        notes,
        isTCare,
        tCareCategory,
        isSbe,
        sbeKmCategory
      });
    }
  }

  // Supplement rows 12014-12018 (5 PDI rows on 2026-10-27 from JOB History 2026) if not yet copied to JOB HISTORY ANALISA
  const oct2026PdiSupplement = [
    { orderNo: '210126012144', vin: 'PDI-210126012144', invDate: '2026-10-27', jasa: 231000 },
    { orderNo: '210126012142', vin: 'PDI-210126012142', invDate: '2026-10-27', jasa: 297000 },
    { orderNo: '210126012141', vin: 'PDI-210126012141', invDate: '2026-10-27', jasa: 163000 },
    { orderNo: '210126012140', vin: 'PDI-210126012140', invDate: '2026-10-27', jasa: 231000 },
    { orderNo: '210126012138', vin: 'PDI-210126012138', invDate: '2026-10-27', jasa: 231000 }
  ];
  const hasOct2026 = list.some(j => j.invDate && j.invDate.startsWith('2026-10'));
  if (hasOct2026) {
    oct2026PdiSupplement.forEach(item => {
      if (!seenOrders.has(item.orderNo)) {
        list.push({
          invDate: item.invDate,
          vin: item.vin,
          orderNo: item.orderNo,
          customer: 'INTERNAL PDI',
          customerType: 'INT',
          kecamatan: 'BELUM TERDATA',
          kabupaten: 'LAINNYA',
          tech: 'BAS',
          repairType: 'PDI',
          sa: 'PDS',
          jasa: item.jasa,
          part: 0,
          oil: 0,
          material: 0,
          sublet: 0,
          disc: 0,
          revenue: item.jasa,
          notes: '',
          isTCare: false,
          tCareCategory: 'NON_TCARE',
          isSbe: false,
          sbeKmCategory: 'OTHER_KM'
        });
      }
    });
  }

  return list;
}

function parseUioRows(uioRows) {
  const list = [];
  const seenVins = new Set();
  if (uioRows && uioRows.length > 1) {
    for (let i = 1; i < uioRows.length; i++) {
      const row = uioRows[i];
      if (!row || row.length < 15) continue;

      const vin = (row[9] || '').toUpperCase().trim(); // Col J: NO RANGKA
      if (!vin || vin.length < 6 || seenVins.has(vin)) continue;
      seenVins.add(vin);

      const model = (row[7] || '').trim();
      const customer = (row[10] || '').trim();
      const nopol = (row[11] || '').trim();
      const kabRaw = row[13] || ''; // Col N: Kab
      const kecRaw = row[14] || ''; // Col O: Kec
      const tahun = (row[19] || '').trim();
      const { kecamatan, kabupaten } = normalizeKecamatanAndKab(kecRaw, kabRaw);

      list.push({
        vin,
        model,
        customer,
        nopol,
        kecamatan,
        kabupaten,
        tahun
      });
    }
  }
  return list;
}

function categorizeWipReason(reason) {
  const r = (reason || '').toUpperCase();
  if (r.includes('ORDER') || r.includes('PART') || r.includes('BAN') || r.includes('PENGADAAN')) {
    return 'Kendala Part / Pengadaan';
  }
  if (r.includes('DIKERJAKAN') || r.includes('BENGKEL') || r.includes('STALL')) {
    return 'Sedang Dikerjakan di Stall';
  }
  if (r.includes('ACC') || r.includes('SPK') || r.includes('KONFIRMASI') || r.includes('ESTIMASI')) {
    return 'Menunggu Persetujuan / SPK';
  }
  if (r.includes('VALIDATION') || r.includes('TOWASS') || r.includes('TF') || r.includes('PBYRN') || r.includes('THS') || r.includes('CETAK SI')) {
    return 'Pembayaran & Validasi';
  }
  return 'Menunggu Persetujuan / SPK';
}

function parseWipData(mainCsv, planCsv, tcareCsv, reportCsv) {
  const mainRows = parseCSV(mainCsv);
  const planRows = parseCSV(planCsv || '');
  const tcareRows = parseCSV(tcareCsv || '');

  const planSoSet = new Set();
  for (let i = 1; i < planRows.length; i++) {
    const so = (planRows[i][5] || '').trim();
    const pol = (planRows[i][1] || '').trim();
    if (so) planSoSet.add(so);
    if (pol) planSoSet.add(pol);
  }

  const tcareSoSet = new Set();
  for (let i = 1; i < tcareRows.length; i++) {
    const so = (tcareRows[i][5] || '').trim();
    const pol = (tcareRows[i][1] || '').trim();
    if (so) tcareSoSet.add(so);
    if (pol) tcareSoSet.add(pol);
  }

  let updatedAtText = '28 Oktober 2026';
  let updatedAt = '2026-10-28';
  if (reportCsv) {
    const m = reportCsv.match(/(\d{1,2})[\.\/](\d{1,2})[\.\/](\d{4})/);
    if (m) {
      const day = m[1];
      const monthNames = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      const monthIdx = parseInt(m[2], 10);
      const year = m[3];
      updatedAtText = `${day} ${monthNames[monthIdx] || 'Oktober'} ${year}`;
      updatedAt = `${year}-${String(monthIdx).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const items = [];
  let totalOmzet = 0;
  const uniqueCars = new Set();
  const cpusCars = new Set();

  let planCount = 0;
  let planOmzet = 0;
  let tcareCount = 0;
  let tcareOmzet = 0;

  const byType = {
    SBE: { count: 0, omzet: 0 },
    GRP: { count: 0, omzet: 0 },
    PRT: { count: 0, omzet: 0 },
    OIL: { count: 0, omzet: 0 },
    TWC: { count: 0, omzet: 0 },
    SBI: { count: 0, omzet: 0 },
    PDI: { count: 0, omzet: 0 }
  };
  const bySa = {};
  const byReasonCategory = {
    'Kendala Part / Pengadaan': { count: 0, omzet: 0 },
    'Sedang Dikerjakan di Stall': { count: 0, omzet: 0 },
    'Menunggu Persetujuan / SPK': { count: 0, omzet: 0 },
    'Pembayaran & Validasi': { count: 0, omzet: 0 }
  };

  for (let i = 1; i < mainRows.length; i++) {
    const r = mainRows[i];
    if (!r || r.length < 10) continue;

    const no = parseInt(r[0], 10) || i;
    const policeNo = (r[1] || '').trim();
    if (!policeNo) continue;

    const customer = (r[2] || '').trim();
    const model = (r[3] || '').trim();
    const vin = (r[67] || r[4] || '').trim();
    const serviceOrder = (r[5] || '').trim();
    const status = (r[6] || '').trim();
    const repairType = (r[7] || '').toUpperCase().trim();
    const sa = (r[11] || '').toUpperCase().trim();
    const technician = (r[12] || '-').trim() || '-';
    const arrivalDate = (r[19] || '').trim();
    const deliveryDate = (r[43] || r[47] || '').trim();
    const notes = (r[57] || '').trim();
    const reason = (r[88] || '').trim() || 'Dalam Pengerjaan';
    const reasonCategory = categorizeWipReason(reason);
    const omzet = cleanNum(r[89]);

    const isPlanningCetakSi = planSoSet.has(serviceOrder) || planSoSet.has(policeNo);
    const isTCare = tcareSoSet.has(serviceOrder) || tcareSoSet.has(policeNo);

    const isCpus = repairType !== 'TWC' && repairType !== 'PRT';
    if (isCpus) {
      cpusCars.add(policeNo);
    }
    uniqueCars.add(policeNo);

    totalOmzet += omzet;
    if (isPlanningCetakSi) {
      planCount++;
      planOmzet += omzet;
    }
    if (isTCare) {
      tcareCount++;
      tcareOmzet += omzet;
    }

    if (!byType[repairType]) {
      byType[repairType] = { count: 0, omzet: 0 };
    }
    byType[repairType].count++;
    byType[repairType].omzet += omzet;

    if (!bySa[sa]) {
      bySa[sa] = { soCount: 0, carCount: 0, cars: new Set(), omzet: 0 };
    }
    bySa[sa].soCount++;
    bySa[sa].cars.add(policeNo);
    bySa[sa].omzet += omzet;

    if (!byReasonCategory[reasonCategory]) {
      byReasonCategory[reasonCategory] = { count: 0, omzet: 0 };
    }
    byReasonCategory[reasonCategory].count++;
    byReasonCategory[reasonCategory].omzet += omzet;

    items.push({
      no,
      policeNo,
      customer,
      model,
      vin,
      serviceOrder,
      status,
      repairType,
      sa,
      technician,
      arrivalDate,
      deliveryDate,
      reason,
      reasonCategory,
      omzet,
      notes,
      isCpusUnique: isCpus,
      isPlanningCetakSi,
      isTCare
    });
  }

  const formattedBySa = {};
  Object.keys(bySa).forEach(k => {
    formattedBySa[k] = {
      soCount: bySa[k].soCount,
      carCount: bySa[k].cars.size,
      omzet: bySa[k].omzet
    };
  });

  return {
    updatedAt,
    updatedAtText,
    summary: {
      totalWipRows: items.length,
      totalCpusUnique: cpusCars.size,
      totalOmzetEstimasi: totalOmzet,
      planningCetakSi: {
        count: planCount,
        omzet: planOmzet
      },
      tCare: {
        count: tcareCount,
        omzet: tcareOmzet
      },
      byType,
      bySa: formattedBySa,
      byReasonCategory
    },
    items
  };
}

async function fetchWipFromSheet() {
  const checkedAt = new Date().toISOString();
  let sheetError = '';
  try {
    let gidMain = GID_WIP_MAIN;
    let gidPlan = GID_WIP_PLAN;
    let gidTcare = GID_WIP_TCARE;
    let gidReport = GID_WIP_REPORT;

    // Auto-discover tab GIDs by name so monthly/yearly tab recreations never break WIP sync
    try {
      const wipHtml = await fetchUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID_WIP}/htmlview`);
      const matches = [...wipHtml.matchAll(/name:\s*"([^"]+)"[^}]*?gid:\s*"?(\d+)"?/g)];
      for (const m of matches) {
        const rawName = m[1].replace(/\\x3c/gi, '<').replace(/\\u003c/gi, '<').trim();
        const upper = rawName.toUpperCase();
        const gid = m[2].trim();
        if (upper.includes('PROGRESS STATUS')) gidMain = gid;
        else if (upper.includes('PLANNING CETAK SI')) gidPlan = gid;
        else if (upper === 'TCARE' || upper.includes('TCARE')) gidTcare = gid;
        else if (upper === 'REPORT' || upper.includes('REPORT')) gidReport = gid;
      }
    } catch (_) {}

    const [mainCsv, planCsv, tcareCsv, reportCsv] = await Promise.all([
      fetchUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID_WIP}/export?format=csv&gid=${gidMain}`),
      fetchUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID_WIP}/export?format=csv&gid=${gidPlan}`).catch(() => ''),
      fetchUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID_WIP}/export?format=csv&gid=${gidTcare}`).catch(() => ''),
      fetchUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID_WIP}/export?format=csv&gid=${gidReport}`).catch(() => '')
    ]);

    if (mainCsv && mainCsv.length > 100 && !mainCsv.includes('<!DOCTYPE html>') && !mainCsv.includes('<html')) {
      const parsedWip = parseWipData(mainCsv, planCsv, tcareCsv, reportCsv);
      parsedWip.source = 'live';
      parsedWip.sheetDocId = DOC_ID_WIP;
      parsedWip.lastCheckedAt = checkedAt;
      try {
        fs.writeFileSync(path.join(DATA_DIR, 'wip.json'), JSON.stringify(parsedWip, null, 2));
      } catch (_) {}
      return parsedWip;
    }
    sheetError = 'Spreadsheet WIP tidak ditemukan atau akses publik (Anyone with the link) belum aktif';
  } catch (err) {
    console.warn('Fetch live WIP failed, using local cache:', err.message);
    sheetError = err.message || 'Gagal menghubungi Spreadsheet WIP';
  }
  const wipPath = path.join(DATA_DIR, 'wip.json');
  if (fs.existsSync(wipPath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(wipPath, 'utf8'));
      cached.source = 'cache_fallback';
      cached.sheetDocId = DOC_ID_WIP;
      cached.sheetError = sheetError;
      cached.lastCheckedAt = checkedAt;
      return cached;
    } catch (_) {}
  }
  return null;
}

// In-memory TTL cache + in-flight deduplication + pre-gzipped payloads for /api/data
const CORE_DATA_CACHE_TTL_MS = 5 * 60 * 1000;      // 5 minutes
const SECONDARY_DATA_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
let coreDataCache = null;
let coreDataCacheAt = 0;
let coreDataInFlight = null;

let secondaryDataCache = null;
let secondaryDataCacheAt = 0;
let secondaryDataInFlight = null;

const os = require('os');
const TARGETS_RUNTIME_PATH = path.join(os.tmpdir(), 'gyr_targets_runtime.json');
const TARGETS_SHEET_NAME = 'TARGET_SETTING';
const TARGETS_SHEET_URL = `https://docs.google.com/spreadsheets/d/${DOC_ID}/edit`;
const DEFAULT_TARGETS_WEBHOOK_URL = process.env.TARGETS_SHEET_WEBHOOK_URL || 'https://script.google.com/macros/s/AKfycbx4Zx04oqA3nE31Vi-gxNTGo21CudV16QLCdsq7tNtYDEnHbq85r8J65k4bHELGYB2rHQ/exec';
const TARGETS_SHEET_CACHE_TTL_MS = 30 * 1000; // 30s live cloud cache
let runtimeTargetsOverride = null;
let targetsSheetCache = null;
let targetsSheetCacheAt = 0;

function readBaseTargetsFromDisk() {
  try {
    const targetsPath = path.join(DATA_DIR, 'targets.json');
    if (fs.existsSync(targetsPath)) {
      return JSON.parse(fs.readFileSync(targetsPath, 'utf8'));
    }
  } catch (e) {}
  return {};
}

function readEffectiveTargets() {
  if (runtimeTargetsOverride) return runtimeTargetsOverride;
  const diskTargets = readBaseTargetsFromDisk();
  let tmpTargets = null;
  try {
    if (fs.existsSync(TARGETS_RUNTIME_PATH)) {
      tmpTargets = JSON.parse(fs.readFileSync(TARGETS_RUNTIME_PATH, 'utf8'));
    }
  } catch (e) {}
  if (tmpTargets && (!diskTargets || (Number(tmpTargets._updatedAt || 0) >= Number(diskTargets._updatedAt || 0)))) {
    runtimeTargetsOverride = tmpTargets;
    return tmpTargets;
  }
  return diskTargets || {};
}

function targetsToSheetRows(targets) {
  const t = targets || {};
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const rows = [['Section', 'Key', 'Indikator', ...months]];
  const pad12 = (arr) => {
    const out = [];
    for (let i = 0; i < 12; i++) {
      const v = Array.isArray(arr) && arr[i] !== undefined && arr[i] !== null ? Number(arr[i]) : 0;
      out.push(isNaN(v) ? 0 : v);
    }
    return out;
  };

  const g = t.gianyarConsul || {};
  const gDefs = [
    ['targetOAP', 'Target OAP (%)'],
    ['kpiDays', 'Hari Kerja (Days)'],
    ['cpus', 'Target CPUS (Unit)'],
    ['booking', 'Target Booking (Unit)'],
    ['sbe', 'Target SBE (Unit)'],
    ['grp', 'Target GRP (Unit)'],
    ['revenue', 'Revenue Target (Juta Rp)'],
    ['sbeCpusPercent', 'Target SBE / CPUS (%)'],
    ['salesUnit', 'Sales / Unit Target (S/U)']
  ];
  gDefs.forEach(([k, label]) => {
    rows.push(['GIANYAR', k, label, ...pad12(g[k])]);
  });

  const saMap = t.saTargets || {};
  ['CPUS', 'REVENUE', 'SBE', 'GRP', 'SALES_UNIT'].forEach((cat) => {
    const obj = saMap[cat] || {};
    Object.keys(obj).forEach((saKey) => {
      rows.push([`SA_${cat}`, saKey, `SA ${cat} - ${saKey}`, ...pad12(obj[saKey])]);
    });
  });

  const sbeKm = t.sbeKmCategories || {};
  Object.keys(sbeKm).forEach((kmKey) => {
    rows.push(['SBE_KM', kmKey, `SBE KM - ${kmKey}`, ...pad12(sbeKm[kmKey])]);
  });

  const oap = t.dailyReportOap || {};
  Object.keys(oap).forEach((k) => {
    rows.push(['DAILY_OAP', k, `OAP - ${k}`, ...pad12(oap[k])]);
  });

  if (t.bookingTargetPct !== undefined) {
    rows.push(['META', 'bookingTargetPct', 'Persen Target Booking (%)', Number(t.bookingTargetPct) || 74, '', '', '', '', '', '', '', '', '', '', '']);
  }
  if (t.manpower) {
    rows.push(['META', 'manpower', 'Struktur Man Power (JSON)', JSON.stringify(t.manpower), '', '', '', '', '', '', '', '', '', '', '']);
  }
  rows.push(['META', '_updatedAt', 'Timestamp Update', Number(t._updatedAt) || Date.now(), '', '', '', '', '', '', '', '', '', '', '']);
  return rows;
}

function parseTargetsSheetRows(rows, baseTargets) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const h0 = String((rows[0] && rows[0][0]) || '').trim().toLowerCase();
  const h1 = String((rows[0] && rows[0][1]) || '').trim().toLowerCase();
  if (h0 !== 'section' || h1 !== 'key') return null;

  const merged = JSON.parse(JSON.stringify(baseTargets || {}));
  if (!merged.gianyarConsul) merged.gianyarConsul = {};
  if (!merged.saTargets) merged.saTargets = {};
  if (!merged.sbeKmCategories) merged.sbeKmCategories = {};
  if (!merged.dailyReportOap) merged.dailyReportOap = {};

  const parseNumCell = (raw) => {
    if (raw === undefined || raw === null || raw === '') return 0;
    if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
    let s = String(raw).trim().replace(/\s+/g, '');
    if (!s) return 0;
    const hasDot = s.includes('.');
    const hasComma = s.includes(',');
    if (hasDot && hasComma) {
      // Whichever separator appears last is the decimal separator
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (hasComma) {
      // Indonesian Google Sheet locale exports decimals with a single comma (e.g. "8,3", "22,5", "390,7", "1,881")
      const commaCount = (s.match(/,/g) || []).length;
      if (commaCount === 1) {
        s = s.replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (hasDot) {
      // Multiple dots like "1.881.356" are Indonesian thousand separators
      const dotCount = (s.match(/\./g) || []).length;
      if (dotCount > 1) {
        s = s.replace(/\./g, '');
      }
    }
    const n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  };
  const read12 = (r) => {
    const arr = [];
    for (let i = 0; i < 12; i++) arr.push(parseNumCell(r[3 + i]));
    return arr;
  };

  let parsedRowCount = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 4) continue;
    const sec = String(r[0] || '').trim().toUpperCase();
    const key = String(r[1] || '').trim();
    if (!sec || !key) continue;

    if (sec === 'GIANYAR') {
      merged.gianyarConsul[key] = read12(r);
      parsedRowCount++;
    } else if (sec.startsWith('SA_')) {
      const cat = sec.slice(3);
      if (!merged.saTargets[cat]) merged.saTargets[cat] = {};
      merged.saTargets[cat][key] = read12(r);
      parsedRowCount++;
    } else if (sec === 'SBE_KM') {
      merged.sbeKmCategories[key] = read12(r);
      parsedRowCount++;
    } else if (sec === 'DAILY_OAP') {
      merged.dailyReportOap[key] = read12(r);
      parsedRowCount++;
    } else if (sec === 'META') {
      if (key === 'bookingTargetPct') {
        const pct = parseNumCell(r[3]);
        if (pct > 0) merged.bookingTargetPct = pct;
      } else if (key === 'manpower') {
        try {
          const mp = JSON.parse(String(r[3] || ''));
          if (mp && typeof mp === 'object') merged.manpower = mp;
        } catch (_) {}
      } else if (key === '_updatedAt') {
        const ts = parseNumCell(r[3]);
        if (ts > 0) merged._updatedAt = ts;
      }
      parsedRowCount++;
    }
  }

  if (parsedRowCount === 0) return null;

  // Auto-keep GIANYAR CPUS/SBE/GRP aligned with DAILY_OAP when edited directly in Google Sheets
  if (Array.isArray(merged.gianyarConsul.cpus) && merged.gianyarConsul.cpus.length === 12) {
    merged.dailyReportOap.cpus = merged.gianyarConsul.cpus.slice();
  }
  if (Array.isArray(merged.gianyarConsul.sbe) && merged.gianyarConsul.sbe.length === 12) {
    merged.dailyReportOap.sbeGyr = merged.gianyarConsul.sbe.slice();
  }
  if (Array.isArray(merged.gianyarConsul.grp) && merged.gianyarConsul.grp.length === 12) {
    merged.dailyReportOap.grp = merged.gianyarConsul.grp.slice();
  }

  merged._source = 'google_sheet';
  merged._sheetName = TARGETS_SHEET_NAME;
  return merged;
}

async function fetchTargetsFromGoogleSheet(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && targetsSheetCache && (now - targetsSheetCacheAt) < TARGETS_SHEET_CACHE_TTL_MS) {
    return targetsSheetCache;
  }

  const baseTargets = readEffectiveTargets();
  try {
    const gvizUrl = `https://docs.google.com/spreadsheets/d/${DOC_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(TARGETS_SHEET_NAME)}&t=${now}`;
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(gvizUrl, { redirect: 'follow', cache: 'no-store', signal: controller.signal });
    clearTimeout(tid);
    if (res.ok) {
      const txt = await res.text();
      if (txt && !txt.trim().startsWith('<')) {
        const rows = parseCSV(txt);
        const parsed = parseTargetsSheetRows(rows, readBaseTargetsFromDisk());
        if (parsed) {
          targetsSheetCache = parsed;
          targetsSheetCacheAt = Date.now();
          runtimeTargetsOverride = parsed;
          return parsed;
        }
      }
    }
  } catch (err) {
    console.warn('[Targets Sheet Sync]', err.message);
  }

  return { ...baseTargets, _source: baseTargets._source || 'local' };
}

function writeEffectiveTargets(newTargets) {
  runtimeTargetsOverride = newTargets;
  targetsSheetCache = null;
  targetsSheetCacheAt = 0;
  // Invalidate cached core dashboard payload so /api/data serves fresh targets immediately
  coreDataCache = null;
  coreDataCacheAt = 0;

  let savedToDisk = false;
  let savedToTmp = false;
  const targetsPath = path.join(DATA_DIR, 'targets.json');
  try {
    fs.writeFileSync(targetsPath, JSON.stringify(newTargets, null, 2));
    savedToDisk = true;
  } catch (e) {
    console.warn('[Targets] Local data/targets.json write skipped (serverless RO):', e.message);
  }
  try {
    fs.writeFileSync(TARGETS_RUNTIME_PATH, JSON.stringify(newTargets, null, 2));
    savedToTmp = true;
  } catch (e) {
    console.warn('[Targets] tmp fallback write warning:', e.message);
  }
  return { savedToDisk, savedToTmp };
}

let cachedJob2025List = null;

async function getJob2025ListCached(forceRefresh = false) {
  if (!forceRefresh && cachedJob2025List && cachedJob2025List.length > 0) {
    return cachedJob2025List;
  }
  const localPath = path.join(DATA_DIR, 'sheet_job_history_2025.csv');
  // 2025 historical data is static; prefer bundled local CSV to save ~5 MB download on cold starts
  if (!forceRefresh && fs.existsSync(localPath)) {
    try {
      const localCsv = fs.readFileSync(localPath, 'utf8');
      if (localCsv && localCsv.length > 500) {
        cachedJob2025List = parseJobRows(parseCSV(localCsv));
        return cachedJob2025List;
      }
    } catch (_) {}
  }
  const job2025Csv = await getSheetData(GID_JOB_HISTORY_2025, 'sheet_job_history_2025.csv');
  cachedJob2025List = parseJobRows(parseCSV(job2025Csv));
  return cachedJob2025List;
}

async function loadCoreDashboardData(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && coreDataCache && (now - coreDataCacheAt) < CORE_DATA_CACHE_TTL_MS) {
    return { ...coreDataCache, fromCache: true };
  }
  if (!forceRefresh && coreDataInFlight) {
    return coreDataInFlight;
  }

  const work = (async () => {
    const [bookingCsv, jobCsv, liveTargets] = await Promise.all([
      getSheetData(GID_BOOKING, 'sheet_booking.csv'),
      getSheetData(GID_JOB_HISTORY, 'sheet_job_history.csv'),
      fetchTargetsFromGoogleSheet(forceRefresh)
    ]);

    const bookingRows = parseCSV(bookingCsv);
    const jobRows = parseCSV(jobCsv);

    const bookingVinMonthSet = new Set();
    const jobList = parseJobRows(jobRows);

    jobList.forEach(j => {
      const monthStr = j.invDate.substring(0, 7);
      bookingVinMonthSet.add(`${j.vin.toUpperCase()}_${monthStr}`);
    });

    // Parse Booking Records with strict date & VIN filtering
    const bookingList = [];
    if (bookingRows.length > 1) {
      for (let i = 1; i < bookingRows.length; i++) {
        const row = bookingRows[i];
        if (!row || row.length < 20) continue;

        const arrivalDate = normalizeDate(row[18]);
        const vin = (row[67] || '').trim();
        if (!arrivalDate || !vin || vin.length < 8) continue; // Ignore non-booking or shifted rows

        const pic = (row[8] || '').trim();
        const bookingDate = normalizeDate(row[16]) || '';
        const repairType = row[4] || '';

        const monthStr = arrivalDate.substring(0, 7);
        const isCai = bookingVinMonthSet.has(`${vin.toUpperCase()}_${monthStr}`);

        bookingList.push({
          vin,
          pic,
          arrivalDate,
          bookingDate,
          repairType,
          isCai
        });
      }
    }

    const targets = liveTargets || readEffectiveTargets();

    const data = {
      bookings: bookingList,
      jobHistory: jobList,
      targets: targets
    };
    const jsonBuf = Buffer.from(JSON.stringify({ success: true, scope: 'core', data }), 'utf8');
    const gzipBuf = zlib.gzipSync(jsonBuf, { level: 6 });

    coreDataCache = { data, jsonBuf, gzipBuf };
    coreDataCacheAt = Date.now();
    return { ...coreDataCache, fromCache: false };
  })();

  coreDataInFlight = work;
  try {
    return await work;
  } finally {
    if (coreDataInFlight === work) coreDataInFlight = null;
  }
}

async function loadSecondaryDashboardData(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && secondaryDataCache && (now - secondaryDataCacheAt) < SECONDARY_DATA_CACHE_TTL_MS) {
    return { ...secondaryDataCache, fromCache: true };
  }
  if (!forceRefresh && secondaryDataInFlight) {
    return secondaryDataInFlight;
  }

  const work = (async () => {
    const [job2025List, stoCsv, uioCsv, wipLive, kpiLive] = await Promise.all([
      getJob2025ListCached(forceRefresh),
      getSheetData(GID_STO, 'sheet_sto.csv'),
      getSheetByName('UIO', 'sheet_uio.csv'),
      fetchWipFromSheet().catch(() => null),
      getLiveKpiTeknisiData().catch(() => null)
    ]);

    const uioList = parseUioRows(parseCSV(uioCsv));
    const wip = wipLive || {};
    const sto = parseStoSheet(stoCsv);

    let kpiTeknisi = kpiLive;
    if (!kpiTeknisi || !kpiTeknisi.groups || kpiTeknisi.groups.length === 0) {
      const kpiPath = path.join(DATA_DIR, 'kpi_teknisi.json');
      if (fs.existsSync(kpiPath)) {
        try { kpiTeknisi = JSON.parse(fs.readFileSync(kpiPath, 'utf8')); } catch (_) {}
      }
    }

    const data = {
      jobHistory2025: job2025List,
      uio: uioList,
      wip: wip,
      sto: sto,
      kpiTeknisi: kpiTeknisi
    };
    const jsonBuf = Buffer.from(JSON.stringify({ success: true, scope: 'secondary', data }), 'utf8');
    const gzipBuf = zlib.gzipSync(jsonBuf, { level: 6 });

    secondaryDataCache = { data, jsonBuf, gzipBuf };
    secondaryDataCacheAt = Date.now();
    return { ...secondaryDataCache, fromCache: false };
  })();

  secondaryDataInFlight = work;
  try {
    return await work;
  } finally {
    if (secondaryDataInFlight === work) secondaryDataInFlight = null;
  }
}

function sendCompressedJson(req, res, jsonBuf, gzipBuf, extraHeaders = {}) {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  const baseHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders
  };
  if (acceptEnc.includes('gzip') && gzipBuf) {
    res.writeHead(200, { ...baseHeaders, 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding' });
    res.end(gzipBuf);
  } else {
    res.writeHead(200, baseHeaders);
    res.end(jsonBuf);
  }
}

const handleRequest = async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/data' && req.method === 'GET') {
    const scope = (parsedUrl.searchParams.get('scope') || '').toLowerCase();
    const forceRefresh = parsedUrl.searchParams.get('refresh') === '1' || parsedUrl.searchParams.get('refresh') === 'true';
    try {
      if (scope === 'core') {
        const core = await loadCoreDashboardData(forceRefresh);
        const cacheControl = forceRefresh ? 'no-cache' : 'public, s-maxage=120, stale-while-revalidate=600';
        sendCompressedJson(req, res, core.jsonBuf, core.gzipBuf, {
          'Cache-Control': cacheControl,
          'X-Data-Scope': 'core',
          'X-Data-Cache': core.fromCache ? 'HIT' : 'MISS'
        });
        return;
      }

      if (scope === 'secondary') {
        const sec = await loadSecondaryDashboardData(forceRefresh);
        const cacheControl = forceRefresh ? 'no-cache' : 'public, s-maxage=300, stale-while-revalidate=900';
        sendCompressedJson(req, res, sec.jsonBuf, sec.gzipBuf, {
          'Cache-Control': cacheControl,
          'X-Data-Scope': 'secondary',
          'X-Data-Cache': sec.fromCache ? 'HIT' : 'MISS'
        });
        return;
      }

      // Default full payload (backward-compatible, cached & gzipped)
      const [core, sec] = await Promise.all([
        loadCoreDashboardData(forceRefresh),
        loadSecondaryDashboardData(forceRefresh)
      ]);
      const fullPayload = {
        success: true,
        data: {
          bookings: core.data.bookings,
          jobHistory: core.data.jobHistory,
          jobHistory2025: sec.data.jobHistory2025,
          uio: sec.data.uio,
          targets: core.data.targets,
          wip: sec.data.wip,
          sto: sec.data.sto,
          kpiTeknisi: sec.data.kpiTeknisi
        }
      };
      const fullJson = Buffer.from(JSON.stringify(fullPayload), 'utf8');
      const fullGzip = zlib.gzipSync(fullJson, { level: 6 });
      const cacheControl = forceRefresh ? 'no-cache' : 'public, s-maxage=120, stale-while-revalidate=600';
      sendCompressedJson(req, res, fullJson, fullGzip, {
        'Cache-Control': cacheControl,
        'X-Data-Scope': 'full',
        'X-Data-Cache': (core.fromCache && sec.fromCache) ? 'HIT' : 'MISS'
      });
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  if (pathname === '/api/sto' && req.method === 'GET') {
    try {
      const stoCsv = await getSheetData(GID_STO, 'sheet_sto.csv');
      const sto = parseStoSheet(stoCsv);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, sto }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  if (pathname === '/api/wip') {
    const wipPath = path.join(DATA_DIR, 'wip.json');
    if (req.method === 'GET') {
      try {
        const liveWip = await fetchWipFromSheet();
        if (liveWip) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, wip: liveWip }));
          return;
        }
      } catch (err) {
        console.warn('Live WIP fetch failed:', err.message);
      }
      if (fs.existsSync(wipPath)) {
        const wip = JSON.parse(fs.readFileSync(wipPath, 'utf8'));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, wip }));
      } else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: 'WIP data not found' }));
      }
      return;
    } else if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', () => {
        try {
          const newWip = JSON.parse(body);
          fs.writeFileSync(wipPath, JSON.stringify(newWip, null, 2));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, message: 'WIP data saved successfully', wip: newWip }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }
  }

  if (pathname === '/api/kpi-teknisi/sync-sheet') {
    (async () => {
      try {
        const syncedKpi = await getLiveKpiTeknisiData();
        if (syncedKpi && syncedKpi.groups && syncedKpi.groups.length > 0) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: syncedKpi }));
        } else {
          throw new Error('Tidak dapat membaca data dari Google Sheet KPI Teknisi');
        }
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    })();
    return;
  }

  if (pathname === '/api/kpi-teknisi' || pathname === '/api/kpi/teknisi') {
    const kpiPath = path.join(DATA_DIR, 'kpi_teknisi.json');
    if (req.method === 'GET') {
      (async () => {
        try {
          const liveKpi = await getLiveKpiTeknisiData();
          if (liveKpi && liveKpi.groups && liveKpi.groups.length > 0) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: liveKpi }));
            return;
          }
        } catch (e) {
          console.warn('Live KPI fetch failed:', e.message);
        }
        if (fs.existsSync(kpiPath)) {
          try {
            const kpi = JSON.parse(fs.readFileSync(kpiPath, 'utf8'));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: kpi }));
          } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: e.message }));
          }
        } else {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'KPI data not found' }));
        }
      })();
      return;
    } else if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', async () => {
        try {
          const newKpi = JSON.parse(body);
          try {
            fs.writeFileSync(kpiPath, JSON.stringify(newKpi, null, 2));
          } catch (writeErr) {
            console.warn('Local fs write skipped (serverless environment):', writeErr.message);
          }

          // Forward to Google Apps Script webhook
          const webhookUrl = process.env.GOOGLE_SCRIPT_WEBHOOK_URL || 'https://script.google.com/macros/s/AKfycbz69wpeA7Xkdc5Epkivosoirvx8fZac9iJ9-6ppbEeGY7ufhR6cfy13h92oa-AOq_m9/exec';
          let webhookRes = null;
          if (webhookUrl && typeof fetch === 'function') {
            try {
              const payloadStr = JSON.stringify(newKpi);
              const postRes = await fetch(webhookUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(payloadStr).toString()
                },
                body: payloadStr
              });
              webhookRes = await postRes.json().catch(() => null);
            } catch (whErr) {
              console.warn('Server webhook forward error:', whErr.message);
            }
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            message: 'Data KPI Teknisi berhasil disimpan ke Google Spreadsheet!',
            webhook: webhookRes,
            data: newKpi
          }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }
  }

  if (pathname === '/api/kpi-teknisi/download' || pathname === '/api/kpi-teknisi-download' || pathname === '/api/kpi/teknisi/download') {
    const kpiExcelPath = path.join(DATA_DIR, 'KPI_TEKNISI.xlsx');
    if (fs.existsSync(kpiExcelPath)) {
      const stat = fs.statSync(kpiExcelPath);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Length': stat.size,
        'Content-Disposition': 'attachment; filename="KPI_TEKNISI_AGUNG_TOYOTA_GIANYAR.xlsx"'
      });
      const readStream = fs.createReadStream(kpiExcelPath);
      readStream.pipe(res);
    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, message: 'Excel file not found' }));
    }
    return;
  }

  if (pathname === '/api/targets') {
    const noCacheHeaders = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate'
    };
    const isScriptReq = parsedUrl.searchParams.get('script') === '1';
    if (req.method === 'GET' && isScriptReq) {
      const gsPath = path.join(__dirname, 'google-apps-script-targets.gs');
      if (fs.existsSync(gsPath)) {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(fs.readFileSync(gsPath, 'utf8'));
      } else {
        res.writeHead(404, noCacheHeaders);
        res.end(JSON.stringify({ success: false, message: 'Script file not found' }));
      }
      return;
    }

    if (req.method === 'GET') {
      const forceRefresh = parsedUrl.searchParams.get('refresh') === '1' || parsedUrl.searchParams.get('refresh') === 'true';
      const targets = await fetchTargetsFromGoogleSheet(forceRefresh);
      if (targets && Object.keys(targets).length > 0) {
        res.writeHead(200, noCacheHeaders);
        res.end(JSON.stringify({
          success: true,
          source: targets._source || 'local',
          sheetUrl: TARGETS_SHEET_URL,
          sheetName: TARGETS_SHEET_NAME,
          hasEnvWebhook: Boolean(DEFAULT_TARGETS_WEBHOOK_URL),
          targets
        }));
      } else {
        res.writeHead(404, noCacheHeaders);
        res.end(JSON.stringify({ success: false, message: 'Targets not found' }));
      }
      return;
    } else if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', async () => {
        try {
          const parsedBody = JSON.parse(body);
          const isEnvelope = parsedBody && typeof parsedBody === 'object' && parsedBody.targets && typeof parsedBody.targets === 'object';
          const newTargets = isEnvelope ? parsedBody.targets : parsedBody;
          const webhookUrl = String((isEnvelope && parsedBody.webhookUrl) || DEFAULT_TARGETS_WEBHOOK_URL || '').trim();

          if (!newTargets || typeof newTargets !== 'object') {
            throw new Error('Payload target tidak valid');
          }

          let sheetSynced = false;
          let sheetError = '';
          let rowsWritten = 0;

          if (webhookUrl && webhookUrl.startsWith('https://script.google.com/')) {
            try {
              const rows = targetsToSheetRows(newTargets);
              const payloadStr = JSON.stringify({
                action: 'save_targets',
                sheetName: TARGETS_SHEET_NAME,
                rows
              });
              const controller = new AbortController();
              const tid = setTimeout(() => controller.abort(), 20000);
              const whRes = await fetch(webhookUrl, {
                method: 'POST',
                redirect: 'follow',
                headers: { 'Content-Type': 'application/json' },
                body: payloadStr,
                signal: controller.signal
              });
              clearTimeout(tid);
              const whText = await whRes.text();
              if (whRes.ok && whText && !whText.trim().startsWith('<')) {
                const whJson = JSON.parse(whText);
                if (whJson && whJson.success) {
                  sheetSynced = true;
                  rowsWritten = whJson.rowsWritten || (rows.length - 1);
                  newTargets._source = 'google_sheet';
                } else {
                  sheetError = (whJson && whJson.error) || 'Apps Script mengembalikan error';
                }
              } else {
                sheetError = `HTTP ${whRes.status} dari Google Apps Script (pastikan akses Web App = Anyone / Siapa saja)`;
              }
            } catch (whErr) {
              sheetError = whErr.message;
            }
          }

          const writeInfo = writeEffectiveTargets(newTargets);
          if (sheetSynced) {
            targetsSheetCache = newTargets;
            targetsSheetCacheAt = Date.now();
          }

          res.writeHead(200, noCacheHeaders);
          res.end(JSON.stringify({
            success: true,
            sheetSynced,
            sheetError,
            rowsWritten,
            sheetUrl: TARGETS_SHEET_URL,
            savedToDisk: writeInfo.savedToDisk,
            serverlessMode: !writeInfo.savedToDisk,
            targets: newTargets,
            message: sheetSynced
              ? `Target berhasil disimpan permanen ke Google Spreadsheet (${TARGETS_SHEET_NAME})!`
              : (webhookUrl
                ? `Target diterapkan lokal, tetapi gagal kirim ke Google Sheet: ${sheetError}`
                : 'Target diterapkan lokal. Pasang Webhook Google Sheet agar tersimpan permanen ke semua perangkat!')
          }));
        } catch (e) {
          res.writeHead(400, noCacheHeaders);
          res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }
  }

  if (pathname === '/api/part-predictive') {
    const forceRefresh = parsedUrl.searchParams.get('refresh') === '1' || parsedUrl.searchParams.get('refresh') === 'true';
    const mode = parsedUrl.searchParams.get('mode') || '';
    try {
      const result = await fetchPartPredictiveData(forceRefresh);
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      const targetJson = mode === 'lookup' ? result.lookupBuf : result.jsonBuf;
      const targetGzip = mode === 'lookup' ? result.lookupGzip : result.gzipBuf;
      const baseHeaders = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': mode === 'lookup' ? 'public, s-maxage=300, stale-while-revalidate=600' : 'no-cache',
        'Access-Control-Allow-Origin': '*',
        'X-Part-Predictive-Cache': result.fromCache ? 'HIT' : 'MISS'
      };
      if (acceptEnc.includes('gzip') && targetGzip) {
        res.writeHead(200, { ...baseHeaders, 'Content-Encoding': 'gzip' });
        res.end(targetGzip);
      } else {
        res.writeHead(200, baseHeaders);
        res.end(targetJson);
      }
    } catch (err) {
      console.error('[Part Predictive] API error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // AT GYR REMIND Sub-App API proxy (/api/remind/* -> /api/*)
  if (pathname === '/api/remind' || pathname.startsWith('/api/remind/')) {
    try {
      const remindApp = getRemindApp();
      req.url = req.url.replace(/^\/api\/remind/, '/api');
      return remindApp(req, res);
    } catch (err) {
      console.error('[AT GYR REMIND] Route error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
      return;
    }
  }

  // ACCU CARE Sub-App API proxy (/api/accucare/* -> /api/*)
  if (pathname === '/api/accucare' || pathname.startsWith('/api/accucare/')) {
    try {
      const accucareApp = getAccucareApp();
      req.url = req.url.replace(/^\/api\/accucare/, '/api');
      return accucareApp(req, res);
    } catch (err) {
      console.error('[ACCU CARE] Route error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: err.message }));
      return;
    }
  }

  // Redirect /remind -> /remind/ and /accucare -> /accucare/ so relative assets resolve properly
  if (pathname === '/remind') {
    res.writeHead(302, { Location: '/remind/' });
    res.end();
    return;
  }
  if (pathname === '/accucare') {
    res.writeHead(302, { Location: '/accucare/' });
    res.end();
    return;
  }

  // Serve static files
  let relPath = pathname === '/'
    ? 'index.html'
    : (pathname === '/remind/' ? 'remind/index.html' : (pathname === '/accucare/' ? 'accucare/index.html' : pathname));
  let filePath = path.join(PUBLIC_DIR, relPath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = mimeTypes[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/html' });
        res.end('<h1>404 Not Found</h1>');
      } else {
        res.writeHead(500);
        res.end(`Server Error: ${err.code}`);
      }
    } else {
      const compressible = ['.html', '.js', '.css', '.json', '.svg'].includes(ext);
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      const cacheHeader = ext === '.html' ? 'no-cache' : 'public, max-age=3600';
      if (compressible && acceptEnc.includes('gzip') && content.length > 1024) {
        zlib.gzip(content, { level: 6 }, (gzErr, gzContent) => {
          if (gzErr) {
            res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cacheHeader });
            res.end(content);
          } else {
            res.writeHead(200, {
              'Content-Type': contentType,
              'Content-Encoding': 'gzip',
              'Vary': 'Accept-Encoding',
              'Cache-Control': cacheHeader
            });
            res.end(gzContent);
          }
        });
      } else {
        res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cacheHeader });
        res.end(content);
      }
    }
  });
};

module.exports = handleRequest;

if (require.main === module) {
  const server = http.createServer(handleRequest);
  const backupServer = http.createServer(handleRequest);

  function listenWithFallback(port) {
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.log(`Port ${port} sedang digunakan, beralih ke port ${port + 1}...`);
        listenWithFallback(port + 1);
      } else {
        console.error('Server error:', err);
      }
    });

    server.listen(port, () => {
      console.log(`Dashboard Server active at http://localhost:${port}`);
    });
  }

  listenWithFallback(PORT);

  // Also listen on port 3001 as dedicated backup so that http://127.0.0.1:3001 always works
  if (PORT !== 3001) {
    backupServer.once('error', () => {});
    backupServer.listen(3001, () => {
      console.log(`Dashboard Server (Port Cadangan) active at http://localhost:3001`);
    });
  }
}
