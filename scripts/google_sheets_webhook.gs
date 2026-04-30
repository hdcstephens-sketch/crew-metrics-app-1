const SHEET_NAME = 'Results';

function doGet() {
  return json_({
    ok: true,
    message: 'Timed interval webhook is live.',
  });
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    const sheet = getOrCreateSheet_();
    const maxRounds = Math.max(1, Number(payload.maxRounds) || 1);
    const results = Array.isArray(payload.results) ? payload.results : [];
    const session = payload.session && typeof payload.session === 'object' ? payload.session : {};

    const headers = ['Erg', 'Athlete'];
    for (let index = 1; index <= maxRounds; index += 1) {
      headers.push(`Round ${index} Avg500`);
    }
    headers.push('Avg');

    const rows = results.map((result) => {
      const roundValues = Array.isArray(result.rounds)
        ? result.rounds.map((value) => formatPace_(value))
        : [];

      while (roundValues.length < maxRounds) {
        roundValues.push('');
      }

      return [
        String(result.ergNumber || ''),
        String(result.athleteName || ''),
        ...roundValues,
        formatPace_(result.averageSeconds),
      ];
    });

    sheet.clearContents();
    sheet.getRange(1, 1).setValue('Session');
    sheet.getRange(1, 2).setValue(String(session.title || 'Timed Interval Results'));
    sheet.getRange(2, 1).setValue('Mode');
    sheet.getRange(2, 2).setValue(String(session.summaryLabel || 'TIME INT'));
    sheet.getRange(3, 1).setValue('Structure');
    sheet.getRange(3, 2).setValue(String(session.structureLabel || ''));
    sheet.getRange(5, 1, 1, headers.length).setValues([headers]);

    if (rows.length > 0) {
      sheet.getRange(6, 1, rows.length, headers.length).setValues(rows);
    }

    return json_({
      ok: true,
      rowsWritten: rows.length,
    });
  } catch (error) {
    return json_({
      ok: false,
      error: error && error.message ? error.message : String(error),
    });
  }
}

function getOrCreateSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  return spreadsheet.getSheetByName(SHEET_NAME) || spreadsheet.insertSheet(SHEET_NAME);
}

function formatPace_(value) {
  if (value == null || value === '' || !isFinite(Number(value))) {
    return '';
  }

  const totalTenths = Math.round(Number(value) * 10);
  const minutes = Math.floor(totalTenths / 600);
  const seconds = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;

  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
