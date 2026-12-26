const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;

// Inlined static seed data for instant sub-millisecond cold starts on Vercel
let bundledRecords = [];
try {
  bundledRecords = require('./data/accu_records.json');
} catch (e) {}

let bundledWip = [];
try {
  bundledWip = require('./data/wip_records.json');
} catch (e) {}

let bundledFir = [];
try {
  bundledFir = require('./data/fir_records.json');
} catch (e) {}

const isVercel = process.env.VERCEL || false;
const DATA_DIR = isVercel ? '/tmp/data' : path.join(__dirname, 'data');
const UPLOADS_DIR = isVercel ? '/tmp/uploads' : path.join(__dirname, 'uploads');
const RUNTIME_DB_FILE = path.join(DATA_DIR, 'runtime_accu_records.json');
const WIP_DB_FILE = path.join(DATA_DIR, 'wip_records.json');
const FIR_DB_FILE = path.join(DATA_DIR, 'fir_records.json');
const OPTIONS_DB_FILE = path.join(DATA_DIR, 'options.json');

try {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch (err) {
  console.warn('Directory creation warning:', err);
}

// Clean and normalize Nopol (Smart hyphen insertion between letters and numbers)
function cleanNopol(nopol) {
  if (!nopol) return '';
  const str = String(nopol).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!str) return '';
  return str
    .replace(/([A-Z]+)([0-9]+)/g, '$1-$2')
    .replace(/([0-9]+)([A-Z]+)/g, '$1-$2');
}

// Format any Date or epoch ms strictly in WITA (GMT+8) as unambiguous YYYY-MM-DD HH:mm:ss
function formatEpochToWita(epochOrDate = Date.now()) {
  const d = epochOrDate instanceof Date ? epochOrDate : new Date(Number(epochOrDate));
  if (isNaN(d.getTime())) return '';
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const parts = formatter.formatToParts(d).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});
  const hh = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day} ${hh}:${parts.minute}:${parts.second}`;
}

// Lock timezone strictly to WITA (GMT+8 / Asia/Makassar) in ISO-safe YYYY-MM-DD HH:mm:ss
function getWitaTimestamp() {
  return formatEpochToWita(Date.now());
}

// Heal Nov/Dec+ rows using their exact WITA epoch ID so MM/DD vs DD/MM never swaps dates
function healRecordTimestamp(record) {
  if (!record) return record;
  const idNum = Number(record.id);
  if (idNum >= 1793462400000 && idNum <= 4102444800000) {
    return { ...record, timestamp: formatEpochToWita(idNum) };
  }
  return record;
}

function getAccuRecordKey(r) {
  const idNum = Number(r && r.id);
  if (idNum >= 1793462400000 && idNum <= 4102444800000) {
    return `id:${idNum}`;
  }
  return `${cleanNopol(r.nopol)}|${String(r.timestamp || r.time || '').trim()}`;
}

// Robust date parser to YYYY-MM-DD for date-range filtering
function parseDateToYmd(str) {
  if (!str) return null;
  const m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) {
    const month = m[1].padStart(2, '0');
    const day = m[2].padStart(2, '0');
    const year = m[3];
    return `${year}-${month}-${day}`;
  }
  const y = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (y) return `${y[1]}-${y[2]}-${y[3]}`;
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
  return null;
}

// Default options for SA, FO, Teknisi, Reason, Repair Type, and Brochures
const defaultOptions = {
  saList: ['AJS', 'AYU', 'FIK', 'WBN', 'RUDI'],
  foList: ['WAH', 'PHW', 'WJY', 'WSK', 'BRY'],
  teknisiList: ['WPA', 'EKA', 'EDY', 'TAN', 'DWP', 'GNR', 'MAP', 'SPT', 'KDW', 'IKA', 'ADT', 'ASP'],
  repairTypeList: ['SBE', 'SBI', 'OIL', 'GRP', 'PRT', 'TWC'],
  reasonList: ['Tunggu Part', 'Tunggu Konfirmasi Pelanggan', 'Proses Instal', 'Analisa'],
  brosurList: [
    { id: 1, model: 'New Raize GR Sport', kategori: 'Compact SUV', fileUrl: '/docs/brosur-raize.pdf', imageUrl: '/images/cars/raize.jpg', highlight: '1.0T GR Sport Aerokit & Turbocharged' },
    { id: 2, model: 'New Agya Stylix GR Parts', kategori: 'Hatchback', fileUrl: '/docs/brosur-agya.pdf', imageUrl: '/images/cars/agya.webp', highlight: 'Drive in Style & Superior Fuel Efficiency' },
    { id: 3, model: 'All New Voxy', kategori: 'Premium MPV', fileUrl: '/docs/brosur-voxy.pdf', imageUrl: '/images/cars/voxy.webp', highlight: 'Dual Sliding Door & Toyota Safety Sense 3.0' },
    { id: 4, model: 'New Calya', kategori: 'MPV Keluarga', fileUrl: '/docs/brosur-calya.pdf', imageUrl: '/images/cars/calya.jpg', highlight: 'Partner in Times 7-Seater Ekonomis' },
    { id: 5, model: 'New Rush GR Sport', kategori: 'SUV Keluarga', fileUrl: '/docs/brosur-rush.pdf', imageUrl: '/images/cars/rush.webp', highlight: 'Dynamic Styling & High Ground Clearance' },
    { id: 6, model: 'New Fortuner GR Sport', kategori: 'SUV Tangguh', fileUrl: '/docs/brosur-fortuner.pdf', imageUrl: '/images/cars/fortuner.webp', highlight: 'Commitment to Greatness & Powerful 2.8 GR Sport Engine' },
    { id: 7, model: 'All New Avanza', kategori: 'MPV Keluarga', fileUrl: '/docs/brosur-avanza.pdf', imageUrl: '/images/cars/avanza.jpg', highlight: 'Sahabat Keluarga Indonesia 7-Seater Modern' },
    { id: 8, model: 'All New Veloz', kategori: 'MPV Premium', fileUrl: '/docs/brosur-veloz.pdf', imageUrl: '/images/cars/veloz.webp', highlight: 'Advanced Comfort & Toyota Safety Sense' },
    { id: 9, model: 'All New Kijang Innova Zenix', kategori: 'Crossover MPV', fileUrl: '/docs/brosur-zenix.pdf', imageUrl: '/images/cars/zenix.jpg', highlight: 'TNGA Platform & Superior Hybrid EV Performance' },
    { id: 10, model: 'New Hilux GR Sport', kategori: 'Commercial & 4x4', fileUrl: '/docs/brosur-hilux.pdf', imageUrl: '', highlight: 'Tough Performance & Heavy Duty Durability' },
    { id: 11, model: 'All New Yaris Cross', kategori: 'Compact SUV', fileUrl: '/docs/brosur-yaris-cross.pdf', imageUrl: '', highlight: 'Solid Dynamic Style & Modern Features' },
    { id: 12, model: 'All New Alphard HEV', kategori: 'Luxury MPV', fileUrl: '/docs/brosur-alphard.pdf', imageUrl: '', highlight: 'First Class Luxury & Executive Lounge' },
    { id: 13, model: 'Hilux Rangga', kategori: 'Commercial', fileUrl: '/docs/brosur-hilux-rangga.pdf', imageUrl: '', highlight: 'Solusi Mobilitas Bisnis Serbaguna' },
    { id: 14, model: 'Innova Reborn', kategori: 'MPV Tangguh', fileUrl: '/docs/brosur-innova-reborn.pdf', imageUrl: '/images/cars/zenix.jpg', highlight: 'Legenda MPV Diesel Tangguh & Teruji' },
    { id: 15, model: 'Toyota bZ4X EV', kategori: 'Electric Vehicle', fileUrl: '/docs/brosur-bz4x.pdf', imageUrl: '', highlight: '100% Pure Electric Beyond Zero Experience' },
    { id: 16, model: 'Corolla Cross Hybrid', kategori: 'Hybrid SUV', fileUrl: '/docs/brosur-corolla-cross.pdf', imageUrl: '', highlight: 'Efficient Hybrid Mobility & Sophisticated Design' },
    { id: 17, model: 'All New Corolla Altis', kategori: 'Sedan Premium', fileUrl: '/docs/brosur-corolla-altis.pdf', imageUrl: '', highlight: 'Prestige & Elegance with Hybrid Synergy Drive' },
    { id: 18, model: 'All New Camry Hybrid', kategori: 'Executive Sedan', fileUrl: '/docs/brosur-camry.pdf', imageUrl: '', highlight: 'Supreme Luxury Sedan & Advanced Technology' },
    { id: 19, model: 'All New Vios', kategori: 'Sedan Kompak', fileUrl: '/docs/brosur-vios.pdf', imageUrl: '', highlight: 'Fastback Silhouette & Dynamic Driving' },
    { id: 20, model: 'Toyota Land Cruiser 300', kategori: 'Premium 4x4', fileUrl: '/docs/brosur-land-cruiser.pdf', imageUrl: '', highlight: 'King of 4WD & Luxury Off-Road Mastery' },
    { id: 21, model: 'Toyota GR 86', kategori: 'Sports Car', fileUrl: '/docs/brosur-gr86.pdf', imageUrl: '', highlight: 'Pure Sports Car Heritage & Rear-Wheel Drive' },
    { id: 22, model: 'Toyota GR Supra', kategori: 'Sports Car', fileUrl: '/docs/brosur-supra.pdf', imageUrl: '', highlight: 'Born on the Track, Engineered for Pure Excitement' },
    { id: 23, model: 'New GR Yaris', kategori: 'Hot Hatch', fileUrl: '/docs/brosur-gr-yaris.pdf', imageUrl: '', highlight: 'WRC Homologation & GR-FOUR All-Wheel Drive' },
    { id: 24, model: 'New Yaris Hatchback', kategori: 'Hatchback', fileUrl: '/docs/brosur-yaris-hatchback.pdf', imageUrl: '', highlight: 'Energetic Driving & Urban Style' }
  ],
  priceListConfig: {
    title: 'Price List Toyota Bali - Juli 2026',
    imageUrl: '/docs/pricelist-toyota-bali.jpg',
    periode: 'Juli 2026'
  }
};

function fixBrosurImages(list) {
  if (!Array.isArray(list)) return list;
  return list.map(b => {
    const text = `${b.model || ''} ${b.fileUrl || ''}`.toLowerCase();
    // Hapus gambar Hilux, Yaris Cross, dan Alphard agar user bebas memasukkan link foto model terbaru sendiri
    if (text.includes('hilux') || text.includes('yaris') || text.includes('alphard')) {
      if (b.imageUrl && (b.imageUrl.includes('hilux.jpg') || b.imageUrl.includes('yaris.jpg') || b.imageUrl.includes('alphard.jpg') || b.imageUrl.includes('cloudfront.net') || b.imageUrl.includes('raize.jpg'))) {
        b.imageUrl = '';
      }
      return b;
    }

    if (!b.imageUrl || b.imageUrl.trim() === '' || b.imageUrl.includes('cloudfront.net')) {
      if (text.includes('fortuner')) b.imageUrl = '/images/cars/fortuner.webp';
      else if (text.includes('zenix') || text.includes('innova')) b.imageUrl = '/images/cars/zenix.jpg';
      else if (text.includes('veloz')) b.imageUrl = '/images/cars/veloz.webp';
      else if (text.includes('avanza')) b.imageUrl = '/images/cars/avanza.jpg';
      else if (text.includes('rush')) b.imageUrl = '/images/cars/rush.webp';
      else if (text.includes('raize')) b.imageUrl = '/images/cars/raize.jpg';
      else if (text.includes('agya')) b.imageUrl = '/images/cars/agya.webp';
      else if (text.includes('voxy')) b.imageUrl = '/images/cars/voxy.webp';
      else if (text.includes('calya')) b.imageUrl = '/images/cars/calya.jpg';
    }
    return b;
  });
}

function normalizeBrosurList(list) {
  if (!Array.isArray(list)) return defaultOptions.brosurList;
  const normalized = list.map(b => {
    let fileUrl = b.fileUrl || '';
    if (fileUrl.includes('file:///') || fileUrl.includes('C:/Users/')) {
      const lower = fileUrl.toLowerCase();
      if (lower.includes('fortuner')) fileUrl = '/docs/brosur-fortuner.pdf';
      else if (lower.includes('hilux') && lower.includes('rangga')) fileUrl = '/docs/brosur-hilux-rangga.pdf';
      else if (lower.includes('hilux')) fileUrl = '/docs/brosur-hilux.pdf';
      else if (lower.includes('rush')) fileUrl = '/docs/brosur-rush.pdf';
      else if (lower.includes('bz4x')) fileUrl = '/docs/brosur-bz4x.pdf';
      else if (lower.includes('gr%2086') || lower.includes('gr 86')) fileUrl = '/docs/brosur-gr86.pdf';
      else if (lower.includes('inova%20zenix') || lower.includes('zenix')) fileUrl = '/docs/brosur-zenix.pdf';
      else if (lower.includes('ycross') || lower.includes('yaris-cross')) fileUrl = '/docs/brosur-yaris-cross.pdf';
      else if (lower.includes('supra')) fileUrl = '/docs/brosur-supra.pdf';
      else if (lower.includes('avanza')) fileUrl = '/docs/brosur-avanza.pdf';
      else if (lower.includes('corola') || lower.includes('corolla%20cross')) fileUrl = '/docs/brosur-corolla-cross.pdf';
      else if (lower.includes('camry')) fileUrl = '/docs/brosur-camry.pdf';
      else if (lower.includes('altis')) fileUrl = '/docs/brosur-corolla-altis.pdf';
      else if (lower.includes('alphard')) fileUrl = '/docs/brosur-alphard.pdf';
      else if (lower.includes('veloz')) fileUrl = '/docs/brosur-veloz.pdf';
      else if (lower.includes('gryaris') || lower.includes('gr%20yaris')) fileUrl = '/docs/brosur-gr-yaris.pdf';
      else if (lower.includes('land%20cruiser') || lower.includes('land cruiser')) fileUrl = '/docs/brosur-land-cruiser.pdf';
      else if (lower.includes('yaris%20gr%20sport')) fileUrl = '/docs/brosur-yaris-hatchback.pdf';
      else if (lower.includes('reborn')) fileUrl = '/docs/brosur-innova-reborn.pdf';
      else if (lower.includes('vios')) fileUrl = '/docs/brosur-vios.pdf';
      else if (lower.includes('agya')) fileUrl = '/docs/brosur-agya.pdf';
      else if (lower.includes('voxy')) fileUrl = '/docs/brosur-voxy.pdf';
      else if (lower.includes('calya')) fileUrl = '/docs/brosur-calya.pdf';
      else if (lower.includes('raize')) fileUrl = '/docs/brosur-raize.pdf';
    }
    return { ...b, fileUrl };
  });

  return fixBrosurImages(normalized);
}

async function getOptions() {
  try {
    const cloudOpt = await cloudLoad('options');
    const parsed = (cloudOpt && typeof cloudOpt === 'object')
      ? cloudOpt
      : (fs.existsSync(OPTIONS_DB_FILE) ? JSON.parse(fs.readFileSync(OPTIONS_DB_FILE, 'utf8')) : null);

    if (parsed) {
      return {
        saList: parsed.saList || defaultOptions.saList,
        foList: parsed.foList || defaultOptions.foList,
        teknisiList: parsed.teknisiList || defaultOptions.teknisiList,
        repairTypeList: parsed.repairTypeList || defaultOptions.repairTypeList,
        reasonList: parsed.reasonList || defaultOptions.reasonList,
        brosurList: normalizeBrosurList(parsed.brosurList || defaultOptions.brosurList),
        priceListConfig: parsed.priceListConfig || defaultOptions.priceListConfig
      };
    }
  } catch (e) {}
  return {
    ...defaultOptions,
    brosurList: normalizeBrosurList(defaultOptions.brosurList)
  };
}

// ==================== CLOUD PERSISTENCE ENGINE (GOOGLE SPREADSHEET AS PERMANENT DB) ====================
const GOOGLE_SHEET_ID = '1OA4SVjed1364WTER1AkjZ6_mGLWBC4iaLIb57w3jgu8';
const ACCU_SHEET_GID = '510157981';
const GOOGLE_SHEET_API = 'https://script.google.com/macros/s/AKfycbyyxz8AztYgV09BgivCNvY3_5CDZfUp5WtC7jyBPpSL48EgKzn9MKirGoBITDtUNSdVrw/exec';
const CLOUD_BIN_BASE = `https://bytebin.lucko.me`;
const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || 'z7rwmbqn';
const CLOUDINARY_UPLOAD_PRESET = process.env.CLOUDINARY_UPLOAD_PRESET || 'accucare_gyr';

async function uploadImageToCloudinary(fileDataUriOrPath, publicIdHint = '') {
  try {
    let dataUri = '';
    if (typeof fileDataUriOrPath === 'string' && fileDataUriOrPath.startsWith('data:image')) {
      dataUri = fileDataUriOrPath;
    } else if (fileDataUriOrPath && fs.existsSync(fileDataUriOrPath)) {
      const buf = fs.readFileSync(fileDataUriOrPath);
      dataUri = `data:image/jpeg;base64,${buf.toString('base64')}`;
    }
    if (!dataUri) return '';

    const payload = {
      file: dataUri,
      upload_preset: CLOUDINARY_UPLOAD_PRESET
    };
    if (publicIdHint) {
      payload.public_id = `${publicIdHint}_${Date.now()}`;
    }
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(tid);
    if (res.ok) {
      const json = await res.json();
      if (json && json.secure_url) return json.secure_url;
    } else {
      console.warn('Cloudinary upload HTTP', res.status);
    }
  } catch (err) {
    console.warn('Cloudinary upload error:', err.message);
  }
  return '';
}

const cloudCache = {
  wip: { data: null, ts: 0, fetching: false },
  fir: { data: null, ts: 0, fetching: false },
  accu_rt: { data: null, ts: 0, fetching: false },
  options: { data: null, ts: 0, fetching: false }
};

const CLOUD_CACHE_TTL_MS = 15000; // 15 detik fresh cache setelah live fetch berhasil

function parseSimpleCsv(text) {
  const rows = [];
  let row = [], cur = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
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
        rows.push(row);
        row = []; cur = '';
      } else cur += ch;
    }
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

function sanitizePhotoUrl(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  if (
    s.startsWith('http://') ||
    s.startsWith('https://') ||
    s.startsWith('data:image/') ||
    s.startsWith('/api/accucare/accu/photo/') ||
    s.startsWith('/api/accu/photo/') ||
    s.startsWith('/uploads/') ||
    s.startsWith('/docs/') ||
    s.startsWith('/images/')
  ) {
    return s;
  }
  return '';
}

const photoBlobCache = new Map();
const MAX_PHOTO_BLOB_CACHE = 40;

// Ultra-fast direct Google Sheets gviz reader (~0.8s instead of 15.6s Apps Script) with on-demand base64 photo proxy
async function fetchAccuFastFromSheet(timeoutMs = 8000) {
  const baseUrl = `https://docs.google.com/spreadsheets/d/${GOOGLE_SHEET_ID}/gviz/tq?tqx=out:csv&gid=${ACCU_SHEET_GID}`;
  const mainUrl = `${baseUrl}&tq=${encodeURIComponent('select A,B,C,D,E,F')}&t=${Date.now()}`;
  const photoUrlQ = `${baseUrl}&tq=${encodeURIComponent("select A,G where G starts with 'http'")}&t=${Date.now()}`;
  const base64IdsQ = `${baseUrl}&tq=${encodeURIComponent("select A where G starts with 'data:image'")}&t=${Date.now()}`;

  const fetchCsv = async (u) => {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(u, { redirect: 'follow', cache: 'no-store', signal: controller.signal });
      clearTimeout(tid);
      if (!res.ok) return null;
      const txt = await res.text();
      if (!txt || txt.trim().startsWith('<')) return null;
      return parseSimpleCsv(txt);
    } catch (err) {
      clearTimeout(tid);
      return null;
    }
  };

  const [mainRows, photoRows, base64IdRows] = await Promise.all([
    fetchCsv(mainUrl),
    fetchCsv(photoUrlQ),
    fetchCsv(base64IdsQ)
  ]);
  if (!Array.isArray(mainRows) || mainRows.length < 2) return null;

  const photoMap = new Map();
  if (Array.isArray(photoRows) && photoRows.length > 1) {
    for (let i = 1; i < photoRows.length; i++) {
      const pid = String(photoRows[i][0] || '').trim();
      const purl = String(photoRows[i][1] || '').trim();
      if (pid && purl.startsWith('http')) photoMap.set(pid, purl);
    }
  }
  if (Array.isArray(base64IdRows) && base64IdRows.length > 1) {
    for (let i = 1; i < base64IdRows.length; i++) {
      const pid = String(base64IdRows[i][0] || '').trim();
      if (pid && /^\d+$/.test(pid) && !photoMap.has(pid)) {
        photoMap.set(pid, `/api/accucare/accu/photo/${pid}`);
      }
    }
  }

  const out = [];
  for (let i = 1; i < mainRows.length; i++) {
    const r = mainRows[i];
    if (!r || r.length < 3) continue;
    const idStr = String(r[0] || '').trim();
    const nopol = cleanNopol(r[2] || '');
    if (!nopol) continue;
    const idNum = Number(idStr) || (Date.now() - i);
    out.push({
      id: idNum,
      timestamp: String(r[1] || '').trim(),
      nopol,
      hasil: String(r[3] || '').trim() || 'Good Battery',
      sa: String(r[4] || '').trim() || '-',
      inputter: String(r[5] || '').trim(),
      photoUrl: photoMap.get(idStr) || ''
    });
  }
  return out.length > 0 ? out : null;
}

async function fetchGoogleSheetJson(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      cache: 'no-store',
      ...options,
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.trim().startsWith('<')) return null;
    return JSON.parse(text);
  } catch (err) {
    clearTimeout(timeoutId);
    console.warn('[AccuCare Sheet Sync]', err.message);
    return null;
  }
}

async function cloudSave(collection, data) {
  cloudCache[collection] = { data, ts: Date.now(), fetching: false };
  try {
    if (collection === 'wip' && Array.isArray(data)) {
      await fetchGoogleSheetJson(GOOGLE_SHEET_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_wip', items: data })
      }, 25000);
      return;
    }

    if (collection === 'fir' && Array.isArray(data)) {
      await fetchGoogleSheetJson(GOOGLE_SHEET_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_fir', items: data })
      }, 25000);
      return;
    }

    if (collection === 'options') {
      const jsonStr = JSON.stringify(data);
      await fetch(`${CLOUD_BIN_BASE}/post`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: jsonStr
      }).catch(() => {});
    }
  } catch (err) {}
}

async function cloudLoad(collection, forceLive = false) {
  const entry = cloudCache[collection];
  if (!forceLive && entry?.data && entry.ts > 0 && (Date.now() - entry.ts < CLOUD_CACHE_TTL_MS)) {
    return entry.data;
  }
  if (collection === 'accu_rt') {
    const fastData = await fetchAccuFastFromSheet(8000);
    if (Array.isArray(fastData) && fastData.length > 0) {
      cloudCache.accu_rt = { data: fastData, ts: Date.now(), fetching: false };
      return fastData;
    }
  }
  const actionName = collection === 'accu_rt' ? 'accu' : collection;
  const json = await fetchGoogleSheetJson(`${GOOGLE_SHEET_API}?action=${actionName}&t=${Date.now()}`, {}, 25000);
  if (json && json.success && Array.isArray(json.data) && json.data.length > 0) {
    cloudCache[collection] = { data: json.data, ts: Date.now(), fetching: false };
    return json.data;
  }
  if (entry?.data) return entry.data;
  if (collection === 'wip' && Array.isArray(bundledWip)) return bundledWip;
  if (collection === 'fir' && Array.isArray(bundledFir)) return bundledFir;
  return null;
}

function deduplicateWipArray(arr) {
  if (!Array.isArray(arr)) return [];
  const seenNopol = new Map();
  // Sort newest first so we keep the most recently updated entry for each Nopol
  const sorted = [...arr].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  for (const item of sorted) {
    if (!item || !item.nopol) continue;
    const key = cleanNopol(item.nopol);
    if (!seenNopol.has(key)) {
      seenNopol.set(key, { ...item, id: Number(item.id) || Date.now(), nopol: key });
    }
  }
  return Array.from(seenNopol.values());
}

function deduplicateFirArray(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Map();
  const sorted = [...arr].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  for (const item of sorted) {
    if (!item || !item.nopol) continue;
    const key = `${cleanNopol(item.nopol)}|${(item.keluhan || '').trim().toLowerCase()}`;
    if (!seen.has(key)) {
      seen.set(key, { ...item, id: Number(item.id) || Date.now(), nopol: cleanNopol(item.nopol) });
    }
  }
  return Array.from(seen.values());
}

async function saveOptions(options) {
  try {
    if (options.brosurList) {
      options.brosurList = fixBrosurImages(options.brosurList);
    }
    fs.writeFileSync(OPTIONS_DB_FILE, JSON.stringify(options, null, 2));
  } catch (e) {
    console.warn('Unable to write options to disk:', e);
  }
  await cloudSave('options', options);
}

// Accu Records Handlers
let inMemoryRuntimeRecords = [];

// Parse date strings to millisecond timestamps for newest-first sorting
function parseRecordTimestamp(str) {
  if (!str) return 0;
  const s = String(str).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (iso) {
    const h = (iso[4] || '00').padStart(2, '0');
    const mi = (iso[5] || '00').padStart(2, '0');
    const sec = (iso[6] || '00').padStart(2, '0');
    return new Date(`${iso[1]}-${iso[2]}-${iso[3]}T${h}:${mi}:${sec}+08:00`).getTime();
  }
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(\d{1,2})?:?(\d{1,2})?:?(\d{1,2})?/);
  if (m) {
    const month = m[1].padStart(2, '0');
    const day = m[2].padStart(2, '0');
    const year = m[3];
    const hour = (m[4] || '00').padStart(2, '0');
    const minute = (m[5] || '00').padStart(2, '0');
    const second = (m[6] || '00').padStart(2, '0');
    return new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`).getTime();
  }
  const d = new Date(s);
  return !isNaN(d.getTime()) ? d.getTime() : 0;
}

async function getRecords(forceLive = false) {
  let runtimeRecords = [];
  try {
    const cloudRt = await cloudLoad('accu_rt', forceLive);
    if (Array.isArray(cloudRt) && cloudRt.length > 0) {
      runtimeRecords = cloudRt;
      inMemoryRuntimeRecords = cloudRt;
    } else if (fs.existsSync(RUNTIME_DB_FILE)) {
      runtimeRecords = JSON.parse(fs.readFileSync(RUNTIME_DB_FILE, 'utf8'));
    }
  } catch (err) {
    runtimeRecords = [];
  }

  const finalMap = new Map();

  // 1. Masukkan data bundel historis (Bulan 6, 7, 8, dan data historis tersimpan)
  bundledRecords.forEach(raw => {
    const r = healRecordTimestamp(raw);
    if (r && r.nopol) {
      const key = getAccuRecordKey(r);
      finalMap.set(key, { ...r, photoUrl: sanitizePhotoUrl(r.photoUrl), nopol: cleanNopol(r.nopol) });
    }
  });

  // 2. Masukkan data in-memory runtime (jangan menimpa photoUrl yang sudah ada dengan string kosong)
  inMemoryRuntimeRecords.forEach(raw => {
    const r = healRecordTimestamp(raw);
    if (r && r.nopol) {
      const key = getAccuRecordKey(r);
      const existing = finalMap.get(key);
      const photoUrl = sanitizePhotoUrl(r.photoUrl) || sanitizePhotoUrl(existing && existing.photoUrl) || '';
      finalMap.set(key, {
        ...(existing || {}),
        ...r,
        photoUrl,
        nopol: cleanNopol(r.nopol)
      });
    }
  });

  // 3. Masukkan data live dari Google Spreadsheet (termasuk inputan terbaru hari ini)
  runtimeRecords.forEach(raw => {
    const r = healRecordTimestamp(raw);
    if (r && r.nopol) {
      const key = getAccuRecordKey(r);
      const existing = finalMap.get(key);
      const photoUrl = sanitizePhotoUrl(r.photoUrl) || sanitizePhotoUrl(existing && existing.photoUrl) || '';
      finalMap.set(key, {
        ...(existing || {}),
        ...r,
        photoUrl,
        nopol: cleanNopol(r.nopol)
      });
    }
  });

  // Urutkan strictly berdasarkan tanggal terbaru di paling atas
  const allRecords = Array.from(finalMap.values()).sort((a, b) => {
    const timeA = parseRecordTimestamp(a.timestamp || a.time);
    const timeB = parseRecordTimestamp(b.timestamp || b.time);
    if (timeA !== timeB) return timeB - timeA;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });

  return allRecords;
}

async function saveRuntimeRecords(newEntry) {
  let runtimeRecords = [];
  try {
    const cloudRt = await cloudLoad('accu_rt');
    if (Array.isArray(cloudRt)) {
      runtimeRecords = cloudRt;
    } else if (fs.existsSync(RUNTIME_DB_FILE)) {
      runtimeRecords = JSON.parse(fs.readFileSync(RUNTIME_DB_FILE, 'utf8'));
    }
  } catch (e) {}

  runtimeRecords = [newEntry, ...runtimeRecords.filter(r => String(r.id) !== String(newEntry.id))];
  inMemoryRuntimeRecords = runtimeRecords;

  try {
    fs.writeFileSync(RUNTIME_DB_FILE, JSON.stringify(runtimeRecords, null, 2));
  } catch (err) {}

  // Avoid bloating Google Sheet cells with raw 50KB+ base64 images
  const sheetSafeItem = {
    ...newEntry,
    photoUrl: (newEntry.photoUrl && String(newEntry.photoUrl).startsWith('data:image') && String(newEntry.photoUrl).length > 2000)
      ? ''
      : (newEntry.photoUrl || '')
  };

  // WAJIB await sebelum response selesai agar Vercel serverless tidak memutus POST ke Google Sheets!
  const sheetRes = await fetchGoogleSheetJson(GOOGLE_SHEET_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'add_accu', item: sheetSafeItem })
  }, 25000);

  cloudCache.accu_rt = { data: runtimeRecords, ts: Date.now(), fetching: false };
  return Boolean(sheetRes && (sheetRes.success || sheetRes.ok));
}

// WIP Records Handlers
let inMemoryWipRecords = [];

async function getWipRecords() {
  try {
    const cloudWip = await cloudLoad('wip');
    if (Array.isArray(cloudWip)) {
      const clean = deduplicateWipArray(cloudWip);
      inMemoryWipRecords = clean;
      try { fs.writeFileSync(WIP_DB_FILE, JSON.stringify(clean, null, 2)); } catch (e) {}
      return clean;
    }
    if (fs.existsSync(WIP_DB_FILE)) {
      const disk = JSON.parse(fs.readFileSync(WIP_DB_FILE, 'utf8'));
      return deduplicateWipArray(disk);
    }
  } catch (err) {}
  return deduplicateWipArray(inMemoryWipRecords);
}

async function saveWipRecords(records) {
  const clean = deduplicateWipArray(records);
  inMemoryWipRecords = clean;
  try {
    fs.writeFileSync(WIP_DB_FILE, JSON.stringify(clean, null, 2));
  } catch (err) {
    console.warn('Unable to write WIP records to disk:', err);
  }
  await cloudSave('wip', clean);
}

// FIR (Fix It Right) Records Handlers
let inMemoryFirRecords = [];

async function getFirRecords() {
  try {
    const cloudFir = await cloudLoad('fir');
    if (Array.isArray(cloudFir)) {
      const clean = deduplicateFirArray(cloudFir);
      inMemoryFirRecords = clean;
      try { fs.writeFileSync(FIR_DB_FILE, JSON.stringify(clean, null, 2)); } catch (e) {}
      return clean;
    }
    if (fs.existsSync(FIR_DB_FILE)) {
      const disk = JSON.parse(fs.readFileSync(FIR_DB_FILE, 'utf8'));
      return deduplicateFirArray(disk);
    }
  } catch (err) {}
  return deduplicateFirArray(inMemoryFirRecords);
}

async function saveFirRecords(records) {
  const clean = deduplicateFirArray(records);
  inMemoryFirRecords = clean;
  try {
    fs.writeFileSync(FIR_DB_FILE, JSON.stringify(clean, null, 2));
  } catch (err) {
    console.warn('Unable to write FIR records to disk:', err);
  }
  await cloudSave('fir', clean);
}

// Multer Storage for photos
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `accu_${Date.now()}_${Math.round(Math.random() * 1E4)}${ext}`);
  }
});
const upload = multer({ storage: storage, limits: { fileSize: 10 * 1024 * 1024 } });

// Middlewares
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static frontend, uploads, and docs
app.use(express.static(path.join(__dirname, '..', 'public', 'accucare')));
app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/api/uploads', express.static(UPLOADS_DIR));
app.use('/docs', express.static(path.join(__dirname, '..', 'public', 'docs')));
app.use('/images', express.static(path.join(__dirname, '..', 'public', 'images')));

// ==================== ACCU API ROUTES ====================
app.get('/api/accu', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const forceLive = req.query.force === '1' || req.query.force === 'true';
  const records = await getRecords(forceLive);
  res.json({ success: true, count: records.length, data: records, branch: 'Agung Toyota Gianyar' });
});

// On-demand image endpoint for historical Base64 photos stored in Google Sheet Column G
app.get('/api/accu/photo/:id', async (req, res) => {
  try {
    const idStr = String(req.params.id || '').trim();
    if (!/^\d+$/.test(idStr)) {
      return res.status(400).json({ success: false, message: 'ID foto tidak valid' });
    }

    const cached = photoBlobCache.get(idStr);
    if (cached && cached.buf) {
      res.setHeader('Content-Type', cached.mime);
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      return res.status(200).send(cached.buf);
    }

    const baseUrl = `https://docs.google.com/spreadsheets/d/${GOOGLE_SHEET_ID}/gviz/tq?tqx=out:csv&gid=${ACCU_SHEET_GID}`;
    const qUrl = `${baseUrl}&tq=${encodeURIComponent(`select G where A = ${idStr} limit 1`)}`;
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 12000);
    const gRes = await fetch(qUrl, { redirect: 'follow', cache: 'no-store', signal: controller.signal });
    clearTimeout(tid);

    if (!gRes.ok) {
      return res.status(502).json({ success: false, message: 'Gagal mengambil foto dari Google Sheet' });
    }
    const txt = await gRes.text();
    if (!txt || txt.trim().startsWith('<')) {
      return res.status(502).json({ success: false, message: 'Respon Google Sheet tidak valid' });
    }

    const rows = parseSimpleCsv(txt);
    const rawVal = (Array.isArray(rows) && rows.length > 1 && rows[1][0]) ? String(rows[1][0]).trim() : '';
    if (!rawVal) {
      return res.status(404).json({ success: false, message: 'Foto tidak ditemukan' });
    }

    if (rawVal.startsWith('http://') || rawVal.startsWith('https://')) {
      return res.redirect(302, rawVal);
    }

    const dataMatch = rawVal.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
    if (!dataMatch) {
      return res.status(404).json({ success: false, message: 'Format foto tidak dikenali' });
    }

    const mime = dataMatch[1];
    const buf = Buffer.from(dataMatch[2], 'base64');
    if (photoBlobCache.size >= MAX_PHOTO_BLOB_CACHE) {
      const oldestKey = photoBlobCache.keys().next().value;
      if (oldestKey) photoBlobCache.delete(oldestKey);
    }
    photoBlobCache.set(idStr, { mime, buf });

    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    return res.status(200).send(buf);
  } catch (err) {
    console.warn('[Photo Proxy Error]', err.message);
    return res.status(500).json({ success: false, message: 'Gagal memuat foto' });
  }
});

app.post('/api/accu', upload.single('photo'), async (req, res) => {
  try {
    const { id, nopol, hasil, sa, inputter, photoBase64 } = req.body;

    if (!nopol || !hasil || !sa) {
      return res.status(400).json({ success: false, message: 'Nomor Polisi, Hasil Tes, dan SA wajib diisi' });
    }

    let photoUrl = req.body.photoUrl || '';
    const cleanedNopolHint = `accu_${cleanNopol(nopol).replace(/[^A-Z0-9]/g, '') || 'unit'}`;

    if (req.file) {
      const cloudUrl = await uploadImageToCloudinary(req.file.path, cleanedNopolHint);
      photoUrl = cloudUrl || `/api/accucare/uploads/${req.file.filename}`;
    } else if (!photoUrl && photoBase64 && photoBase64.startsWith('data:image')) {
      const cloudUrl = await uploadImageToCloudinary(photoBase64, cleanedNopolHint);
      photoUrl = cloudUrl || photoBase64;
    }

    const formattedWitaDate = req.body.timestamp || getWitaTimestamp();

    const newEntry = {
      id: id ? Number(id) : Date.now(),
      timestamp: formattedWitaDate,
      nopol: cleanNopol(nopol),
      hasil: hasil,
      sa: sa,
      inputter: inputter || req.body.penginput || '',
      photoUrl: photoUrl
    };

    const sheetSynced = await saveRuntimeRecords(newEntry);

    res.json({ success: true, sheetSynced, message: sheetSynced ? 'Data berhasil disimpan ke Google Spreadsheet!' : 'Data tersimpan di server!', data: newEntry });
  } catch (error) {
    console.error('Error saving accu record:', error);
    res.status(500).json({ success: false, message: 'Gagal menyimpan data server' });
  }
});

app.delete('/api/accu/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  bundledRecords = bundledRecords.filter(r => Number(r.id) !== id);
  inMemoryRuntimeRecords = inMemoryRuntimeRecords.filter(r => Number(r.id) !== id);
  try {
    const cloudRt = await cloudLoad('accu_rt');
    if (Array.isArray(cloudRt)) {
      const filtered = cloudRt.filter(r => Number(r.id) !== id);
      await cloudSave('accu_rt', filtered);
    }
    if (fs.existsSync(RUNTIME_DB_FILE)) {
      let runtimeRecords = JSON.parse(fs.readFileSync(RUNTIME_DB_FILE, 'utf8'));
      runtimeRecords = runtimeRecords.filter(r => Number(r.id) !== id);
      fs.writeFileSync(RUNTIME_DB_FILE, JSON.stringify(runtimeRecords, null, 2));
    }
  } catch (e) {}
  res.json({ success: true, message: 'Data berhasil dihapus' });
});

app.post('/api/upload-image', async (req, res) => {
  try {
    const { imageBase64, nameHint } = req.body || {};
    if (!imageBase64 || !String(imageBase64).startsWith('data:image')) {
      return res.status(400).json({ success: false, message: 'Gambar tidak valid' });
    }
    const safeHint = String(nameHint || 'img').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'img';
    const url = await uploadImageToCloudinary(imageBase64, safeHint);
    if (!url) {
      return res.status(502).json({ success: false, message: 'Upload ke Cloudinary gagal' });
    }
    return res.json({ success: true, url });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// CSV / Excel Export endpoint with Date Range Filter
app.get('/api/export', async (req, res) => {
  const { startDate, endDate } = req.query;
  // If no date filters, redirect directly to official Google Spreadsheet XLSX export
  if (!startDate && !endDate) {
    return res.redirect('https://docs.google.com/spreadsheets/d/1OA4SVjed1364WTER1AkjZ6_mGLWBC4iaLIb57w3jgu8/export?format=xlsx');
  }

  let records = await getRecords();

  if (startDate || endDate) {
    records = records.filter(r => {
      const recordYmd = parseDateToYmd(r.timestamp);
      if (!recordYmd) return true;
      if (startDate && recordYmd < startDate) return false;
      if (endDate && recordYmd > endDate) return false;
      return true;
    });
  }

  // Format Excel XML Spreadsheet (.xls) kompatibel dengan Microsoft Excel, Google Sheets, & WPS
  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#475569"/>
   </Borders>
  </Style>
  <Style ss:ID="DataCell">
   <Alignment ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Pass">
   <Font ss:Bold="1" ss:Color="#15803D"/>
   <Interior ss:Color="#DCFCE7" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Recharge">
   <Font ss:Bold="1" ss:Color="#B45309"/>
   <Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Replace">
   <Font ss:Bold="1" ss:Color="#B91C1C"/>
   <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Laporan Accu">
  <Table>
   <Column ss:Width="130"/>
   <Column ss:Width="100"/>
   <Column ss:Width="140"/>
   <Column ss:Width="100"/>
   <Column ss:Width="150"/>
   <Column ss:Width="180"/>
   <Column ss:Width="150"/>
   <Column ss:Width="110"/>
   <Row ss:Height="24">
    <Cell ss:StyleID="Header"><Data ss:Type="String">Timestamp (WITA)</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Nomor Polisi</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Hasil Pemeriksaan Accu</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Service Advisor</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">PIC (FO / Teknisi)</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Link Foto Midtronics</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Cabang</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Creator</Data></Cell>
   </Row>`;

  records.forEach(r => {
    const fullPhotoUrl = r.photoUrl ? (r.photoUrl.startsWith('data:') ? 'Terlampir (Base64)' : (r.photoUrl.startsWith('http') ? r.photoUrl : `${req.protocol}://${req.get('host')}${r.photoUrl}`)) : '-';
    let style = 'DataCell';
    const h = (r.hasil || '').toLowerCase();
    if (h.includes('bagus') || h.includes('good') || h.includes('pass')) style = 'Pass';
    else if (h.includes('charge') || h.includes('isi')) style = 'Recharge';
    else if (h.includes('ganti') || h.includes('replace') || h.includes('bad')) style = 'Replace';

    const escapeXml = (str) => String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    xml += `
   <Row ss:Height="20">
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.timestamp)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.nopol)}</Data></Cell>
    <Cell ss:StyleID="${style}"><Data ss:Type="String">${escapeXml(r.hasil)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.sa)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.inputter || r.penginput || '-')}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(fullPhotoUrl)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">Agung Toyota Gianyar</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">Wahyu Widayat</Data></Cell>
   </Row>`;
  });

  xml += `
  </Table>
 </Worksheet>
</Workbook>`;

  const filename = `Agung_Toyota_Gianyar_Laporan_Accu_${startDate || 'Awal'}_sd_${endDate || 'Akhir'}.xls`;
  res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(xml);
});

// ==================== WIP API ROUTES ====================
app.get('/api/wip', async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=5, stale-while-revalidate=59');
  const records = await getWipRecords();
  res.json({ success: true, count: records.length, data: records });
});

app.post('/api/wip', async (req, res) => {
  try {
    const nowWita = getWitaTimestamp();
    let records = await getWipRecords();

    // Support bulk sync array of items in 1 atomic operation
    if (Array.isArray(req.body.items)) {
      for (const item of req.body.items) {
        if (!item || !item.nopol) continue;
        const cleanedNopol = cleanNopol(item.nopol);
        const existingIdx = records.findIndex(r => (item.id && Number(r.id) === Number(item.id)) || cleanNopol(r.nopol) === cleanedNopol);
        if (existingIdx === -1) {
          records.push({
            id: item.id ? Number(item.id) : Date.now() + Math.floor(Math.random() * 1000),
            nopol: cleanedNopol,
            sa: item.sa || '',
            fo: item.fo || '',
            teknisi: item.teknisi || '',
            tipeMobilWarna: item.tipeMobilWarna || '',
            repairType: item.repairType || 'SBE',
            reason: item.reason || 'Tunggu Part',
            etaPart: item.etaPart || '',
            tanggalSelesai: item.tanggalSelesai || item.waktuPengerjaan || '',
            keterangan: item.keterangan || '',
            createdAt: item.createdAt || nowWita,
            updatedAt: item.updatedAt || nowWita
          });
        }
      }
      await saveWipRecords(records);
      const updated = await getWipRecords();
      return res.json({ success: true, count: updated.length, data: updated });
    }

    const { id, nopol, sa, fo, teknisi, tipeMobilWarna, repairType, reason, etaPart, tanggalSelesai, waktuPengerjaan, keterangan, createdAt } = req.body;
    if (!nopol) {
      return res.status(400).json({ success: false, message: 'Nomor Polisi wajib diisi' });
    }

    const cleanedNopol = cleanNopol(nopol);

    // Cek apakah Nopol atau ID sudah ada agar tidak pernah terjadi data kembar (duplikat)
    const existingIdx = records.findIndex(r => (id && Number(r.id) === Number(id)) || cleanNopol(r.nopol) === cleanedNopol);

    let savedEntry;
    if (existingIdx !== -1) {
      records[existingIdx] = {
        ...records[existingIdx],
        nopol: cleanedNopol,
        sa: sa || records[existingIdx].sa || '',
        fo: fo || records[existingIdx].fo || '',
        teknisi: teknisi || records[existingIdx].teknisi || '',
        tipeMobilWarna: tipeMobilWarna || records[existingIdx].tipeMobilWarna || '',
        repairType: repairType || records[existingIdx].repairType || 'SBE',
        reason: reason || records[existingIdx].reason || 'Tunggu Part',
        etaPart: etaPart !== undefined ? etaPart : (records[existingIdx].etaPart || ''),
        tanggalSelesai: (tanggalSelesai || waktuPengerjaan) !== undefined ? (tanggalSelesai || waktuPengerjaan) : (records[existingIdx].tanggalSelesai || ''),
        keterangan: keterangan !== undefined ? keterangan : (records[existingIdx].keterangan || ''),
        updatedAt: nowWita
      };
      savedEntry = records[existingIdx];
    } else {
      savedEntry = {
        id: id ? Number(id) : Date.now(),
        nopol: cleanedNopol,
        sa: sa || '',
        fo: fo || '',
        teknisi: teknisi || '',
        tipeMobilWarna: tipeMobilWarna || '',
        repairType: repairType || 'SBE',
        reason: reason || 'Tunggu Part',
        etaPart: etaPart || '',
        tanggalSelesai: tanggalSelesai || waktuPengerjaan || '',
        keterangan: keterangan || '',
        createdAt: createdAt || nowWita,
        updatedAt: nowWita
      };
      records.unshift(savedEntry);
    }

    await saveWipRecords(records);

    res.json({ success: true, message: 'Data WIP berhasil disimpan!', data: savedEntry });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Gagal menyimpan data WIP' });
  }
});

app.put('/api/wip/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { nopol, sa, fo, teknisi, tipeMobilWarna, repairType, reason, etaPart, tanggalSelesai, waktuPengerjaan, keterangan } = req.body;

    let records = await getWipRecords();
    const index = records.findIndex(r => Number(r.id) === id || (nopol && cleanNopol(r.nopol) === cleanNopol(nopol)));
    if (index === -1) {
      return res.status(404).json({ success: false, message: 'Data WIP tidak ditemukan' });
    }

    const nowWita = getWitaTimestamp();
    records[index] = {
      ...records[index],
      nopol: nopol ? cleanNopol(nopol) : records[index].nopol,
      sa: sa !== undefined ? sa : records[index].sa,
      fo: fo !== undefined ? fo : (records[index].fo || ''),
      teknisi: teknisi !== undefined ? teknisi : (records[index].teknisi || ''),
      tipeMobilWarna: tipeMobilWarna !== undefined ? tipeMobilWarna : records[index].tipeMobilWarna,
      repairType: repairType !== undefined ? repairType : records[index].repairType,
      reason: reason !== undefined ? reason : records[index].reason,
      etaPart: etaPart !== undefined ? etaPart : records[index].etaPart,
      tanggalSelesai: tanggalSelesai !== undefined ? tanggalSelesai : (waktuPengerjaan !== undefined ? waktuPengerjaan : (records[index].tanggalSelesai || records[index].waktuPengerjaan || '')),
      keterangan: keterangan !== undefined ? keterangan : records[index].keterangan,
      updatedAt: nowWita
    };

    await saveWipRecords(records);
    res.json({ success: true, message: 'Data WIP berhasil diperbarui!', data: records[index] });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Gagal memperbarui data WIP' });
  }
});

app.delete('/api/wip/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  let records = await getWipRecords();
  records = records.filter(r => Number(r.id) !== id);
  await saveWipRecords(records);
  res.json({ success: true, message: 'Data WIP berhasil dihapus' });
});

app.get('/api/export-wip', async (req, res) => {
  const { startDate, endDate } = req.query;
  if (!startDate && !endDate) {
    return res.redirect('https://docs.google.com/spreadsheets/d/1OA4SVjed1364WTER1AkjZ6_mGLWBC4iaLIb57w3jgu8/export?format=xlsx');
  }

  let records = await getWipRecords();

  if (startDate || endDate) {
    records = records.filter(r => {
      const recordYmd = parseDateToYmd(r.createdAt || r.updatedAt);
      if (!recordYmd) return true;
      if (startDate && recordYmd < startDate) return false;
      if (endDate && recordYmd > endDate) return false;
      return true;
    });
  }

  const escapeXml = (str) => String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0369A1" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#0284C7"/>
   </Borders>
  </Style>
  <Style ss:ID="DataCell">
   <Alignment ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Nopol">
   <Font ss:Bold="1" ss:Color="#0F172A"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="WIP Mobil Menginap">
  <Table>
   <Column ss:Width="130"/>
   <Column ss:Width="130"/>
   <Column ss:Width="100"/>
   <Column ss:Width="80"/>
   <Column ss:Width="80"/>
   <Column ss:Width="80"/>
   <Column ss:Width="160"/>
   <Column ss:Width="90"/>
   <Column ss:Width="140"/>
   <Column ss:Width="120"/>
   <Column ss:Width="120"/>
   <Column ss:Width="200"/>
   <Column ss:Width="150"/>
   <Column ss:Width="110"/>
   <Row ss:Height="24">
    <Cell ss:StyleID="Header"><Data ss:Type="String">Waktu Dibuat</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Terakhir Diedit</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Nomor Polisi</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">SA</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">FO</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Teknisi</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Jenis Mobil &amp; Warna</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Repair Type</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Alasan Menginap</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">ETA Part</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Tanggal Selesai</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Keterangan Tambahan</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Cabang</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Creator</Data></Cell>
   </Row>`;

  records.forEach(r => {
    xml += `
   <Row ss:Height="20">
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.createdAt)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.updatedAt)}</Data></Cell>
    <Cell ss:StyleID="Nopol"><Data ss:Type="String">${escapeXml(r.nopol)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.sa)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.fo)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.teknisi)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.tipeMobilWarna)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.repairType)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.reason)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.etaPart)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.tanggalSelesai || r.waktuPengerjaan)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.keterangan)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">Agung Toyota Gianyar</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">Wahyu Widayat</Data></Cell>
   </Row>`;
  });

  xml += `
  </Table>
 </Worksheet>
</Workbook>`;

  const filename = `Agung_Toyota_Gianyar_Laporan_WIP_${startDate || 'Awal'}_sd_${endDate || 'Akhir'}.xls`;
  res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(xml);
});

// ==================== FIR (FIX IT RIGHT) API ROUTES ====================
app.get('/api/fir', async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=5, stale-while-revalidate=59');
  const records = await getFirRecords();
  res.json({ success: true, count: records.length, data: records });
});

app.post('/api/fir', async (req, res) => {
  try {
    const { id, nopol, sa, fo, teknisi, repairType, keluhan, actionPlan, dueDate, status, createdAt } = req.body;
    if (!nopol) {
      return res.status(400).json({ success: false, message: 'Nomor Polisi wajib diisi' });
    }

    const cleanedNopol = cleanNopol(nopol);
    const nowWita = getWitaTimestamp();
    let records = await getFirRecords();

    const existingIdx = records.findIndex(r =>
      (id && Number(r.id) === Number(id)) ||
      (cleanNopol(r.nopol) === cleanedNopol && (r.keluhan || '').trim().toLowerCase() === (keluhan || '').trim().toLowerCase())
    );

    let savedEntry;
    if (existingIdx !== -1) {
      records[existingIdx] = {
        ...records[existingIdx],
        nopol: cleanedNopol,
        sa: sa || records[existingIdx].sa || '',
        fo: fo || records[existingIdx].fo || '',
        teknisi: teknisi || records[existingIdx].teknisi || '',
        repairType: repairType || records[existingIdx].repairType || 'SBE',
        keluhan: keluhan || records[existingIdx].keluhan || '',
        actionPlan: actionPlan !== undefined ? actionPlan : (records[existingIdx].actionPlan || ''),
        dueDate: dueDate !== undefined ? dueDate : (records[existingIdx].dueDate || ''),
        status: status || records[existingIdx].status || 'Dalam Proses',
        updatedAt: nowWita
      };
      savedEntry = records[existingIdx];
    } else {
      savedEntry = {
        id: id ? Number(id) : Date.now(),
        nopol: cleanedNopol,
        sa: sa || '',
        fo: fo || '',
        teknisi: teknisi || '',
        repairType: repairType || 'SBE',
        keluhan: keluhan || '',
        actionPlan: actionPlan || '',
        dueDate: dueDate || '',
        status: status || 'Dalam Proses',
        createdAt: createdAt || nowWita,
        updatedAt: nowWita
      };
      records.unshift(savedEntry);
    }

    await saveFirRecords(records);

    res.json({ success: true, message: 'Data FIR berhasil disimpan!', data: savedEntry });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Gagal menyimpan data FIR' });
  }
});

app.put('/api/fir/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { nopol, sa, fo, teknisi, repairType, keluhan, actionPlan, dueDate, status } = req.body;

    let records = await getFirRecords();
    const index = records.findIndex(r => Number(r.id) === id);
    if (index === -1) {
      return res.status(404).json({ success: false, message: 'Data FIR tidak ditemukan' });
    }

    const nowWita = getWitaTimestamp();
    records[index] = {
      ...records[index],
      nopol: nopol ? cleanNopol(nopol) : records[index].nopol,
      sa: sa !== undefined ? sa : records[index].sa,
      fo: fo !== undefined ? fo : records[index].fo,
      teknisi: teknisi !== undefined ? teknisi : records[index].teknisi,
      repairType: repairType !== undefined ? repairType : records[index].repairType,
      keluhan: keluhan !== undefined ? keluhan : records[index].keluhan,
      actionPlan: actionPlan !== undefined ? actionPlan : records[index].actionPlan,
      dueDate: dueDate !== undefined ? dueDate : records[index].dueDate,
      status: status !== undefined ? status : (records[index].status || 'Dalam Proses'),
      updatedAt: nowWita
    };

    await saveFirRecords(records);
    res.json({ success: true, message: 'Data FIR berhasil diperbarui!', data: records[index] });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Gagal memperbarui data FIR' });
  }
});

app.delete('/api/fir/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  let records = await getFirRecords();
  records = records.filter(r => Number(r.id) !== id);
  await saveFirRecords(records);
  res.json({ success: true, message: 'Data FIR berhasil dihapus' });
});

app.get('/api/export-fir', async (req, res) => {
  const { startDate, endDate } = req.query;
  if (!startDate && !endDate) {
    return res.redirect('https://docs.google.com/spreadsheets/d/1OA4SVjed1364WTER1AkjZ6_mGLWBC4iaLIb57w3jgu8/export?format=xlsx');
  }

  let records = await getFirRecords();

  if (startDate || endDate) {
    records = records.filter(r => {
      const recordYmd = parseDateToYmd(r.createdAt || r.updatedAt);
      if (!recordYmd) return true;
      if (startDate && recordYmd < startDate) return false;
      if (endDate && recordYmd > endDate) return false;
      return true;
    });
  }

  const escapeXml = (str) => String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#BE123C" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E11D48"/>
   </Borders>
  </Style>
  <Style ss:ID="DataCell">
   <Alignment ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Nopol">
   <Font ss:Bold="1" ss:Color="#0F172A"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Resolved">
   <Font ss:Bold="1" ss:Color="#15803D"/>
   <Interior ss:Color="#DCFCE7" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Pending">
   <Font ss:Bold="1" ss:Color="#B45309"/>
   <Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Laporan FIR">
  <Table>
   <Column ss:Width="130"/>
   <Column ss:Width="130"/>
   <Column ss:Width="100"/>
   <Column ss:Width="80"/>
   <Column ss:Width="80"/>
   <Column ss:Width="80"/>
   <Column ss:Width="90"/>
   <Column ss:Width="200"/>
   <Column ss:Width="200"/>
   <Column ss:Width="120"/>
   <Column ss:Width="100"/>
   <Column ss:Width="150"/>
   <Column ss:Width="110"/>
   <Row ss:Height="24">
    <Cell ss:StyleID="Header"><Data ss:Type="String">Waktu Dibuat</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Terakhir Diedit</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Nomor Polisi</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">SA</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">FO</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Teknisi</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Repair Type</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Keluhan Pelanggan</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Action Plan</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Due Date</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Status</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Cabang</Data></Cell>
    <Cell ss:StyleID="Header"><Data ss:Type="String">Creator</Data></Cell>
   </Row>`;

  records.forEach(r => {
    const isDone = (r.status || '').toLowerCase().includes('selesai');
    xml += `
   <Row ss:Height="20">
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.createdAt)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.updatedAt)}</Data></Cell>
    <Cell ss:StyleID="Nopol"><Data ss:Type="String">${escapeXml(r.nopol)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.sa)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.fo)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.teknisi)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.repairType)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.keluhan)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.actionPlan)}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">${escapeXml(r.dueDate)}</Data></Cell>
    <Cell ss:StyleID="${isDone ? 'Resolved' : 'Pending'}"><Data ss:Type="String">${escapeXml(r.status || 'Dalam Proses')}</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">Agung Toyota Gianyar</Data></Cell>
    <Cell ss:StyleID="DataCell"><Data ss:Type="String">Wahyu Widayat</Data></Cell>
   </Row>`;
  });

  xml += `
  </Table>
 </Worksheet>
</Workbook>`;

  const filename = `Agung_Toyota_Gianyar_Laporan_FIR_${startDate || 'Awal'}_sd_${endDate || 'Akhir'}.xls`;
  res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(xml);
});

// ==================== MASTER DATA OPTIONS API ====================
app.get('/api/options', async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
  const data = await getOptions();
  res.json({ success: true, data });
});

app.post('/api/options', async (req, res) => {
  try {
    const { saList, foList, teknisiList, repairTypeList, reasonList, brosurList, priceListConfig } = req.body;
    const current = await getOptions();
    const updated = {
      saList: Array.isArray(saList) ? saList : current.saList,
      foList: Array.isArray(foList) ? foList : current.foList,
      teknisiList: Array.isArray(teknisiList) ? teknisiList : current.teknisiList,
      repairTypeList: Array.isArray(repairTypeList) ? repairTypeList : current.repairTypeList,
      reasonList: Array.isArray(reasonList) ? reasonList : current.reasonList,
      brosurList: Array.isArray(brosurList) ? brosurList : current.brosurList,
      priceListConfig: priceListConfig ? { ...current.priceListConfig, ...priceListConfig } : current.priceListConfig
    };
    await saveOptions(updated);
    res.json({ success: true, message: 'Pilihan Master Data berhasil disimpan', data: updated });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Gagal menyimpan pilihan' });
  }
});

// Run local server if executed directly
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`🚀 Agung Toyota Gianyar - AccuCare App server running on http://localhost:${PORT}`);
  });
}

// Export app for Vercel
module.exports = app;
