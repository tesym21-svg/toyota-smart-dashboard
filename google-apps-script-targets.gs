/**
 * =========================================================================
 * GOOGLE APPS SCRIPT: TARGET SETTING LIVE SYNC (AGUNG TOYOTA GIANYAR)
 * =========================================================================
 * Cara pasang (hanya 1 kali, ~30 detik):
 * 1. Buka Google Spreadsheet utama Dashboard:
 *    https://docs.google.com/spreadsheets/d/1HOQ3_UYada8g4uGN6VhnAS6jI0LMA3GPcnUoPVxOPr8/edit
 * 2. Klik menu: Ekstensi (Extensions) -> Apps Script
 * 3. Buat file script baru (atau paste di akhir kode yang ada dengan nama file TargetSettingSync.gs)
 *    Catatan: Jika sudah ada fungsi doPost/doGet di project Apps Script yang sama,
 *    bisa buat project Apps Script BARU (script.google.com -> Proyek Baru) atau gabungkan blok
 *    `if (data.action === 'save_targets')` ke doPost yang ada.
 * 4. Klik Terapkan (Deploy) -> Deployment Baru -> Jenis: Aplikasi Web (Web App)
 *    - Jalankan sebagai (Execute as): Saya (Me)
 *    - Yang memiliki akses (Who has access): Siapa saja (Anyone)
 * 5. Salin URL Web App (.../exec) lalu paste ke tombol "Set Webhook Sheet" di menu Target Setting Dashboard.
 * =========================================================================
 */

var TARGET_SPREADSHEET_ID = '1HOQ3_UYada8g4uGN6VhnAS6jI0LMA3GPcnUoPVxOPr8';
var TARGET_SHEET_NAME = 'TARGET_SETTING';

function getTargetSpreadsheet_() {
  try {
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (e) {}
  return SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
}

function getOrCreateTargetSheet_() {
  var ss = getTargetSpreadsheet_();
  var sheet = ss.getSheetByName(TARGET_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(TARGET_SHEET_NAME);
  }
  return sheet;
}

function writeTargetsRowsToSheet_(rows) {
  if (!Array.isArray(rows) || rows.length < 2) {
    throw new Error('Data baris target kosong atau tidak valid');
  }
  var sheet = getOrCreateTargetSheet_();
  var numCols = 15; // Section, Key, Indikator, Jan..Des
  var normalized = rows.map(function(r) {
    var out = [];
    for (var c = 0; c < numCols; c++) {
      out.push(c < r.length && r[c] !== undefined && r[c] !== null ? r[c] : '');
    }
    return out;
  });

  sheet.clearContents();
  sheet.clearFormats();

  var range = sheet.getRange(1, 1, normalized.length, numCols);
  range.setValues(normalized);

  // Format Header Row
  var headerRange = sheet.getRange(1, 1, 1, numCols);
  headerRange.setBackground('#0f172a')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');
  sheet.setFrozenRows(1);

  // Format Section column & numeric columns
  if (normalized.length > 1) {
    sheet.getRange(2, 1, normalized.length - 1, 2).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.getRange(2, 4, normalized.length - 1, 12).setHorizontalAlignment('right');

    // Highlight key GIANYAR CPUS & Revenue rows
    for (var i = 1; i < normalized.length; i++) {
      var sec = String(normalized[i][0] || '');
      var key = String(normalized[i][1] || '');
      if (sec === 'GIANYAR' && (key === 'cpus' || key === 'revenue')) {
        sheet.getRange(i + 1, 1, 1, numCols).setBackground('#dcfce7').setFontWeight('bold');
      } else if (sec === 'DAILY_OAP' && (key === 'cpus' || key === 'totalOmzet')) {
        sheet.getRange(i + 1, 1, 1, numCols).setBackground('#fef3c7').setFontWeight('bold');
      }
    }
  }

  sheet.autoResizeColumns(1, 3);
  return {
    success: true,
    sheetName: TARGET_SHEET_NAME,
    rowsWritten: normalized.length - 1,
    updatedAt: new Date().toISOString()
  };
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'targets';
    if (action === 'targets' || action === 'ping') {
      var ss = getTargetSpreadsheet_();
      var sheet = ss.getSheetByName(TARGET_SHEET_NAME);
      if (!sheet) {
        return ContentService.createTextOutput(JSON.stringify({
          success: true,
          exists: false,
          sheetName: TARGET_SHEET_NAME,
          rows: []
        })).setMimeType(ContentService.MimeType.JSON);
      }
      var values = sheet.getDataRange().getValues();
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        exists: true,
        sheetName: TARGET_SHEET_NAME,
        rows: values
      })).setMimeType(ContentService.MimeType.JSON);
    }
    return ContentService.createTextOutput(JSON.stringify({ success: true, status: 'OK' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);

    if (payload && payload.action === 'save_targets') {
      var result = writeTargetsRowsToSheet_(payload.rows);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      error: 'Action tidak dikenali: ' + (payload && payload.action ? payload.action : 'none')
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      error: err.message
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
