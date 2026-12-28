'use strict';

/**
 * Neutralizes CSV formula injection for Excel / LibreOffice / Google Sheets.
 * Any value starting with =, +, -, @, tab, or carriage return (even after leading whitespace)
 * is prefixed with a single quote inside the quoted CSV cell.
 */
const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/;

function sanitizeCsvValue(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Strip null bytes and normalize line endings
  str = str.replace(/\0/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  return str;
}

function csvCell(value) {
  const safe = sanitizeCsvValue(value);
  return `"${safe.replace(/"/g, '""')}"`;
}

function buildCsvRow(values) {
  return values.map(csvCell).join(',');
}

module.exports = {
  sanitizeCsvValue,
  csvCell,
  buildCsvRow,
};
