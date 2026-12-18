/**
 * Google Apps Script for the holiday claim form: each claim becomes a row in
 * the Google Sheet this script is attached to.
 *
 * Setup:
 * 1. Make a Google Sheet. Extensions > Apps Script. Replace the code with this file.
 * 2. Deploy > New deployment > type "Web app".
 *    Execute as: Me. Who has access: Anyone. Deploy, and allow access.
 * 3. Copy the web app URL (ends in /exec) and set it as VITE_HOLIDAY_ENDPOINT,
 *    in .env.local for local dev and in the Vercel project's environment
 *    variables for the live site. Redeploy the site after setting it.
 *
 * After editing this script, use Deploy > Manage deployments > Edit > New
 * version, so the same URL keeps working.
 */

const SHEET_NAME = "Claims";
const HEADERS = ["Submitted at", "Name", "Email", "Phone", "Address", "Size"];
const SIZES = ["XS", "S", "M", "L", "XL", "XXL"];

function doPost(e) {
  // One write at a time, so two claims at once never land on the same row.
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const claim = JSON.parse(e.postData.contents);
    const text = (value, max) => String(value == null ? "" : value).trim().slice(0, max);

    const row = [
      new Date(),
      text(claim.name, 200),
      text(claim.email, 200),
      text(claim.phone, 50),
      text(claim.address, 500),
      SIZES.indexOf(claim.size) >= 0 ? claim.size : "",
    ];
    if (!row[1] || !row[2] || !row[4] || !row[5]) return reply({ ok: false, error: "missing fields" });

    // A leading = + - or @ would make Sheets read the cell as a formula.
    for (let i = 1; i < row.length; i++) {
      if (/^[=+\-@]/.test(row[i])) row[i] = "'" + row[i];
    }

    sheet().appendRow(row);
    return reply({ ok: true });
  } catch (error) {
    return reply({ ok: false, error: String(error) });
  } finally {
    lock.releaseLock();
  }
}

function sheet() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let tab = book.getSheetByName(SHEET_NAME);
  if (!tab) {
    tab = book.insertSheet(SHEET_NAME);
    tab.appendRow(HEADERS);
    tab.setFrozenRows(1);
    tab.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
  }
  return tab;
}

function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
