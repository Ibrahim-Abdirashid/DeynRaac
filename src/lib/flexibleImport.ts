import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import JSZip from 'jszip';

export type ColumnMapping = Record<string, string>;
export type HeaderAliases = Record<string, string[]>;

export interface FlexibleTableResult {
  headers: string[];
  mapping: ColumnMapping;
  rows: Array<Record<string, string>>;
  headerRow: number;
  skippedRows: number;
}

export async function preprocessOpenXmlBuffer(rawBuffer: Buffer): Promise<Buffer> {
  try {
    const zip = await JSZip.loadAsync(rawBuffer);
    for (const filename of Object.keys(zip.files)) {
      if (!filename.endsWith('.xml') && !filename.endsWith('.rels')) continue;
      let content = await zip.file(filename)!.async('string');
      content = content.replace(/^\uFEFF/, '').replace(/xmlns:x=/g, 'xmlns=');
      content = content.replace(/<(\/)?x:([a-zA-Z0-9_-]+)/g, (_match, slash, tag) => `<${slash || ''}${tag}`);
      if (filename.endsWith('.rels')) {
        content = filename.includes('worksheets')
          ? content.replace(/Target="\/xl\//g, 'Target="../')
          : content.replace(/Target="\/xl\//g, 'Target="');
      }
      zip.file(filename, content);
    }
    return await zip.generateAsync({ type: 'nodebuffer' });
  } catch {
    return rawBuffer;
  }
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().split('T')[0];
  if (typeof value === 'object') {
    if ('result' in value) return String(value.result ?? '');
    if ('text' in value) return String(value.text ?? '');
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('hyperlink' in value) {
      const hyperlinkValue = value as { text?: string; hyperlink?: string };
      return String(hyperlinkValue.text || hyperlinkValue.hyperlink || '');
    }
  }
  return String(value);
}

function normalizeLabel(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function suggestColumnMapping(headers: string[], aliases: HeaderAliases): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalizedHeaders = headers.map((header) => ({ header, normalized: normalizeLabel(header) }));
  for (const [field, fieldAliases] of Object.entries(aliases)) {
    const normalizedAliases = new Set([field, ...fieldAliases].map(normalizeLabel));
    const exact = normalizedHeaders.find(({ normalized }) => normalizedAliases.has(normalized));
    if (exact) mapping[field] = exact.header;
  }
  return mapping;
}

function isPhoneValue(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return /^(?:252|0)?(?:6[013789]|7\d|9\d)\d{6,8}$/.test(digits);
}

function isNumericValue(value: string): boolean {
  const cleaned = value.trim().replace(/[,$€£\s]/g, '').replace(/^\((.+)\)$/, '-$1');
  return cleaned !== '' && /^-?\d+(?:\.\d+)?$/.test(cleaned);
}

function isTextValue(value: string): boolean {
  return /[A-Za-z]{2,}/.test(value) && !isPhoneValue(value) && !isNumericValue(value);
}

function inferMappingFromContent(
  headers: string[],
  rows: string[][],
  aliases: HeaderAliases,
  initial: ColumnMapping,
): ColumnMapping {
  const mapping = { ...initial };
  const fields = Object.keys(aliases);
  const nameField = fields.includes('business_name') ? 'business_name' : fields.includes('customer_name') ? 'customer_name' : undefined;
  const balanceField = fields.includes('remaining_amount') ? 'remaining_amount' : fields.includes('balance') ? 'balance' : undefined;
  const phoneField = fields.includes('phone') ? 'phone' : undefined;
  const samples = headers.map((_, columnIndex) => rows.map((row) => row[columnIndex]?.trim() ?? '').filter(Boolean));
  const used = new Set(Object.values(mapping));

  if (phoneField && !mapping[phoneField]) {
    const ranked = samples
      .map((values, index) => ({ index, matches: values.filter(isPhoneValue).length, total: values.length }))
      .filter((item) => item.matches > 0)
      .sort((a, b) => (b.matches / Math.max(b.total, 1)) - (a.matches / Math.max(a.total, 1)) || b.matches - a.matches);
    if (ranked[0]) {
      mapping[phoneField] = headers[ranked[0].index];
      used.add(headers[ranked[0].index]);
    }
  }

  if (balanceField && !mapping[balanceField]) {
    const numericColumn = samples.findIndex((values, index) =>
      !used.has(headers[index]) && values.length > 0 && values.filter(isNumericValue).length >= Math.ceil(values.length * 0.6));
    if (numericColumn >= 0) {
      mapping[balanceField] = headers[numericColumn];
      used.add(headers[numericColumn]);
    }
  }

  if (nameField && !mapping[nameField]) {
    const textColumn = samples.findIndex((values, index) =>
      !used.has(headers[index]) && values.length > 0 && values.filter(isTextValue).length >= Math.ceil(values.length * 0.6));
    if (textColumn >= 0) mapping[nameField] = headers[textColumn];
  }

  return mapping;
}

function headerScore(row: string[], aliases: HeaderAliases): number {
  const suggested = suggestColumnMapping(row.filter(Boolean), aliases);
  const nonEmpty = row.filter(Boolean);
  const unique = new Set(nonEmpty.map(normalizeLabel)).size;
  return Object.keys(suggested).length * 100 + Math.min(unique, 20);
}

function detectHeaderRow(matrix: string[][], aliases: HeaderAliases): number {
  let bestIndex = 0;
  let bestScore = -1;
  matrix.slice(0, 30).forEach((row, index) => {
    const score = headerScore(row, aliases);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });
  const candidate = matrix[bestIndex] ?? [];
  const hasKnownHeader = Object.keys(suggestColumnMapping(candidate.filter(Boolean), aliases)).length > 0;
  const looksLikeData = candidate.some(isPhoneValue) && candidate.some((value) => isNumericValue(value) || isTextValue(value));
  if (!hasKnownHeader && looksLikeData) return -1;
  return bestIndex;
}

function shouldSkipRow(values: string[], headers: string[]): boolean {
  const nonEmpty = values.map((value) => value.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  const joined = nonEmpty.join(' ').toLowerCase();
  if (/\b(?:printed\s+by|approved\s+by|partner\s+sign|prepared\s+by|authorized\s+signature)\b/.test(joined)) {
    return true;
  }
  const first = normalizeLabel(nonEmpty[0]);
  if (/^(grand )?(total|summary|subtotal)s?$/.test(first)) return true;
  const normalizedHeaders = new Set(headers.map(normalizeLabel));
  const repeatedHeaders = nonEmpty.filter((value) => normalizedHeaders.has(normalizeLabel(value))).length;
  return repeatedHeaders >= Math.max(2, Math.ceil(nonEmpty.length * 0.6));
}

function extractStatementMetadata(matrix: string[][], headerIndex: number): Record<string, string> {
  const metadata: Record<string, string> = {};
  const preamble = matrix.slice(0, Math.max(headerIndex, 0));
  preamble.forEach((row, index) => {
    const nonEmpty = row.filter((cell) => cell.trim() !== '');
    for (const cell of nonEmpty) {
      const customerId = cell.match(/customer\s*id\s*:\s*(.+)$/i);
      const phone = cell.match(/(?:phone|mobile)\s*:\s*(.+?)(?=\s+customer\s*id\s*:|$)/i);
      const customer = cell.match(/^customer\s*:\s*(.+)$/i);
      if (customerId) metadata.customer_id = customerId[1].trim();
      if (phone) metadata.phone = phone[1].trim();
      if (customer) metadata.customer_name = customer[1].trim();
    }
    if (nonEmpty.some((cell) => /^statement\s+for$/i.test(cell.trim()))) {
      const customerRow = preamble
        .slice(index + 1, index + 5)
        .flatMap((candidate) => candidate.filter((cell) => cell.trim() !== ''))
        .find((cell) => /[A-Za-z]/.test(cell)
          && !/^\w+\s*:/i.test(cell)
          && !/^\d{1,2}[\/-]/.test(cell)
          && Number.isNaN(Date.parse(cell)));
      if (customerRow) metadata.customer_name = customerRow.trim();
    }
  });
  return metadata;
}

async function readMatrix(buffer: Buffer, fileName: string): Promise<string[][]> {
  const extension = fileName.split('.').pop()?.toLowerCase();
  if (extension === 'csv') {
    const parsed = Papa.parse<string[]>(buffer.toString('utf8'), { header: false, skipEmptyLines: false });
    return (parsed.data ?? []).map((row) => row.map((value) => String(value ?? '')));
  }
  if (extension === 'pdf') {
    const { extractTextItems, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const extracted = await extractTextItems(pdf);
    return extracted.items.flatMap((pageItems) => {
      const rows: Array<{ y: number; cells: Array<{ x: number; text: string }> }> = [];
      for (const item of pageItems.filter((candidate) => candidate.str.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x)) {
        let row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= 1.5);
        if (!row) {
          row = { y: item.y, cells: [] };
          rows.push(row);
        }
        row.cells.push({ x: item.x, text: item.str });
      }
      return rows
        .sort((a, b) => b.y - a.y)
        .map((row) => row.cells.sort((a, b) => a.x - b.x).map((cell) => cell.text));
    });
  }
  if (!['xlsx', 'xls'].includes(extension ?? '')) throw new Error('Supported formats are .xlsx, .xls, .csv, and text-based .pdf');

  const workbook = new ExcelJS.Workbook();
  const cleaned = await preprocessOpenXmlBuffer(buffer);
  await workbook.xlsx.load(cleaned as never);
  const worksheet = workbook.worksheets.find((sheet) => sheet.actualRowCount > 0);
  if (!worksheet) return [];
  const matrix: string[][] = [];
  worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const values: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      values[columnNumber - 1] = cellText(cell.value);
    });
    matrix[rowNumber - 1] = values;
  });
  return matrix;
}

export async function analyzeFlexibleTable(
  buffer: Buffer,
  fileName: string,
  aliases: HeaderAliases,
  requestedMapping: ColumnMapping = {},
): Promise<FlexibleTableResult> {
  const matrix = await readMatrix(buffer, fileName);
  if (matrix.length === 0) return { headers: [], mapping: {}, rows: [], headerRow: 0, skippedRows: 0 };
  const headerIndex = detectHeaderRow(matrix, aliases);
  const rawHeaders = headerIndex >= 0
    ? matrix[headerIndex] ?? []
    : Array.from({ length: Math.max(...matrix.map((row) => row.length)) }, (_, index) => `Column ${index + 1}`);
  const headers = rawHeaders.map((header, index) => header.trim() || `Column ${index + 1}`);
  const sourceRows = matrix.slice(headerIndex + 1);
  const dataRows = sourceRows.filter((row) => !shouldSkipRow(row, headers)).slice(0, 50);
  const inferredMapping = inferMappingFromContent(headers, dataRows, aliases, suggestColumnMapping(headers, aliases));
  const mapping = { ...inferredMapping, ...requestedMapping };
  const metadata = extractStatementMetadata(matrix, headerIndex);
  const sourceIndex = new Map(headers.map((header, index) => [header, index]));
  const rows: Array<Record<string, string>> = [];
  let skippedRows = Math.max(headerIndex, 0);

  for (const values of sourceRows) {
    if (shouldSkipRow(values, headers)) {
      skippedRows += 1;
      continue;
    }
    const mapped: Record<string, string> = {};
    for (const [field, sourceHeader] of Object.entries(mapping)) {
      const index = sourceIndex.get(sourceHeader);
      if (index !== undefined) mapped[field] = values[index] ?? '';
    }
    for (const [field, value] of Object.entries(metadata)) {
      if (field in aliases) mapped[field] = value;
    }
    const mappedSourceCells = Object.entries(mapping)
      .filter(([field]) => !(field in metadata))
      .filter(([, sourceHeader]) => {
        const index = sourceIndex.get(sourceHeader);
        return index !== undefined && Boolean(values[index]?.trim());
      });
    if (mappedSourceCells.length < 3) {
      skippedRows += 1;
      continue;
    }
    rows.push(mapped);
  }

  return { headers, mapping, rows, headerRow: headerIndex + 1, skippedRows };
}
