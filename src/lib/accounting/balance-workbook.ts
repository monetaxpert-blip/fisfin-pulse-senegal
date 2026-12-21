import * as XLSX from "xlsx";

export const MAX_BALANCE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_BALANCE_ROWS = 20_000;
/**
 * Vérifie la durée réelle d'une période comptable.
 * Pour une balance périodique, selectedPeriodMonths désigne le rang du mois
 * dans l'exercice (ex. 3 pour mars), et non sa durée, qui reste égale à 1.
 * Pour une balance cumulée, il désigne bien le nombre de mois couverts.
 */
export function isPeriodDurationConsistent(
  periodType: "annuelle" | "cumulee" | "periodique",
  selectedPeriodMonths: number | undefined,
  actualDurationMonths: number,
): boolean {
  if (periodType === "periodique") return actualDurationMonths === 1;
  return selectedPeriodMonths === undefined || selectedPeriodMonths === actualDurationMonths;
}

/** Nombre de mois calendaires couverts par une période comptable inclusive. */
export function countInclusiveMonths(startDate: string, endDate: string): number | null {
  const start = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);
  const end = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDate);
  if (!start || !end) return null;
  const startYear = Number(start[1]);
  const startMonth = Number(start[2]);
  const startDay = Number(start[3]);
  const endYear = Number(end[1]);
  const endMonth = Number(end[2]);
  const endDay = Number(end[3]);
  const startDateUtc = new Date(Date.UTC(startYear, startMonth - 1, startDay));
  const endDateUtc = new Date(Date.UTC(endYear, endMonth - 1, endDay));
  if (
    startDateUtc.getUTCFullYear() !== startYear || startDateUtc.getUTCMonth() !== startMonth - 1 || startDateUtc.getUTCDate() !== startDay ||
    endDateUtc.getUTCFullYear() !== endYear || endDateUtc.getUTCMonth() !== endMonth - 1 || endDateUtc.getUTCDate() !== endDay ||
    endDateUtc < startDateUtc
  ) return null;
  return (endYear - startYear) * 12 + endMonth - startMonth + 1;
}


export type BalanceColumn =
  | "account_number"
  | "account_label"
  | "opening_debit"
  | "opening_credit"
  | "period_debit"
  | "period_credit"
  | "closing_debit"
  | "closing_credit";

export type BalanceColumnMapping = Partial<Record<BalanceColumn, number>>;
export type BalanceIssueSeverity = "bloquant" | "a_verifier" | "avertissement";

export interface BalanceImportIssue {
  code: string;
  severity: BalanceIssueSeverity;
  message: string;
  sourceRow?: number;
  details?: Record<string, unknown>;
}

export interface BalanceLineDraft {
  source_row: number;
  account_number: string;
  account_number_raw: string;
  account_label: string | null;
  opening_debit: number | null;
  opening_credit: number | null;
  period_debit: number | null;
  period_credit: number | null;
  closing_debit: number | null;
  closing_credit: number | null;
  raw: Record<string, string | number | boolean | null>;
}

export interface SheetPreview {
  name: string;
  startRow: number;
  startColumn: number;
  rowCount: number;
  columnCount: number;
  preview: (string | number | boolean | null)[][];
}

export interface WorkbookInspection {
  sheetNames: string[];
  sheets: SheetPreview[];
}

export interface ParseBalanceOptions {
  sheetName: string;
  headerRow: number;
  mapping: BalanceColumnMapping;
  maxRows?: number;
  fileType?: "xlsx" | "csv";
}

export interface ParseBalanceResult {
  sheetName: string;
  headerRow: number;
  columns: string[];
  lines: BalanceLineDraft[];
  issues: BalanceImportIssue[];
  rowsSeen: number;
  truncated: boolean;
  totals: {
    opening_debit: number;
    opening_credit: number;
    period_debit: number;
    period_credit: number;
    closing_debit: number;
    closing_credit: number;
  };
}

type NumericParse =
  | { kind: "empty" }
  | { kind: "ok"; value: number }
  | { kind: "invalid" }
  | { kind: "ambiguous" };

const NUMERIC_FIELDS: Exclude<BalanceColumn, "account_number" | "account_label">[] = [
  "opening_debit",
  "opening_credit",
  "period_debit",
  "period_credit",
  "closing_debit",
  "closing_credit",
];

function getCell(sheet: XLSX.WorkSheet, row: number, col: number): XLSX.CellObject | undefined {
  return sheet[XLSX.utils.encode_cell({ r: row, c: col })] as XLSX.CellObject | undefined;
}

function cellValue(sheet: XLSX.WorkSheet, row: number, col: number): unknown {
  return getCell(sheet, row, col)?.v ?? null;
}

function isFormulaCell(sheet: XLSX.WorkSheet, row: number, col: number): boolean {
  return Boolean(getCell(sheet, row, col)?.f);
}

function serializable(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return String(value);
}

function getSheetBounds(sheet: XLSX.WorkSheet) {
  if (!sheet["!ref"]) return { startRow: 0, endRow: -1, startCol: 0, endCol: -1 };
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  return {
    startRow: range.s.r,
    endRow: range.e.r,
    startCol: range.s.c,
    endCol: range.e.c,
  };
}

function detectCsvDelimiter(text: string): string {
  const firstLine = text.split(/\r\n|\n|\r/).find((line) => line.trim().length > 0) ?? "";
  const candidates = [";", ",", "\t", "|"];
  const counts = new Map(candidates.map((candidate) => [candidate, 0]));
  let quoted = false;

  for (let index = 0; index < firstLine.length; index += 1) {
    const character = firstLine[index]!;
    if (character === '"') {
      if (quoted && firstLine[index + 1] === '"') index += 1;
      else quoted = !quoted;
      continue;
    }
    if (!quoted && counts.has(character)) counts.set(character, (counts.get(character) ?? 0) + 1);
  }

  return candidates.sort((left, right) => (counts.get(right) ?? 0) - (counts.get(left) ?? 0))[0] ?? ",";
}

function readWorkbook(data: ArrayBuffer, fileType: "xlsx" | "csv" = "xlsx"): XLSX.WorkBook {
  if (!data || typeof data !== "object" || typeof data.byteLength !== "number" || data.byteLength === 0) {
    throw new Error("Le fichier de balance est vide ou illisible.");
  }
  if (data.byteLength > MAX_BALANCE_FILE_BYTES) {
    throw new Error("Le fichier dépasse la limite de 10 Mo.");
  }
  try {
    if (fileType === "csv") {
      const utf8Text = new TextDecoder("utf-8").decode(data);
      const decodedText = utf8Text.includes("\uFFFD")
        ? new TextDecoder("windows-1252").decode(data)
        : utf8Text;
      const text = decodedText.replace(/^\uFEFF/, "");
      return XLSX.read(text, {
        type: "string",
        FS: detectCsvDelimiter(text),
        codepage: 65001,
        raw: true,
        cellDates: false,
        dense: false,
      });
    }
    return XLSX.read(data, { type: "array", cellDates: false, dense: false });
  } catch {
    throw new Error(fileType === "csv"
      ? "Impossible de lire ce CSV. Vérifiez son encodage UTF-8/Windows-1252 et son séparateur."
      : "Impossible de lire ce classeur. Vérifiez qu'il s'agit d'un fichier .xlsx non protégé.");
  }
}

export function inspectBalanceWorkbook(data: ArrayBuffer, fileType: "xlsx" | "csv" = "xlsx"): WorkbookInspection {
  const workbook = readWorkbook(data, fileType);
  const sheets = workbook.SheetNames.map((name): SheetPreview => {
    const sheet = workbook.Sheets[name];
    if (!sheet) throw new Error(`Feuille introuvable : ${name}`);
    const bounds = getSheetBounds(sheet);
    if (bounds.endRow < bounds.startRow || bounds.endCol < bounds.startCol) {
      return { name, startRow: 0, startColumn: 0, rowCount: 0, columnCount: 0, preview: [] };
    }

    const preview: (string | number | boolean | null)[][] = [];
    const lastRow = Math.min(bounds.endRow, bounds.startRow + 9);
    const lastCol = Math.min(bounds.endCol, bounds.startCol + 19);
    for (let row = bounds.startRow; row <= lastRow; row += 1) {
      const values: (string | number | boolean | null)[] = [];
      for (let col = bounds.startCol; col <= lastCol; col += 1) {
        values.push(serializable(cellValue(sheet, row, col)));
      }
      preview.push(values);
    }

    return {
      name,
      startRow: bounds.startRow,
      startColumn: bounds.startCol,
      rowCount: bounds.endRow - bounds.startRow + 1,
      columnCount: bounds.endCol - bounds.startCol + 1,
      preview,
    };
  });

  return { sheetNames: workbook.SheetNames, sheets };
}

function normalizeAccountNumber(value: unknown): { value: string; numericCell: boolean } | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const text = Number.isInteger(value) ? String(value) : String(value).replace(/\.0+$/, "");
    return { value: text, numericCell: true };
  }
  const text = String(value).trim();
  if (!text) return null;
  return { value: text.replace(/\s+/g, ""), numericCell: false };
}

export function parseFrenchNumber(input: unknown): NumericParse {
  if (input === null || input === undefined || input === "") return { kind: "empty" };
  if (typeof input === "number") {
    return Number.isFinite(input) ? { kind: "ok", value: input } : { kind: "invalid" };
  }
  if (typeof input !== "string") return { kind: "invalid" };

  let text = input.trim().replace(/[\u00A0\u202F\s]/g, "");
  if (!text) return { kind: "empty" };

  let negative = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith("-")) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.startsWith("+")) {
    text = text.slice(1);
  }

  text = text.replace(/(?:FCFA|XOF|CFA)/gi, "");
  if (!text || !/^[0-9.,]+$/.test(text)) return { kind: "invalid" };

  const commaCount = (text.match(/,/g) ?? []).length;
  const dotCount = (text.match(/\./g) ?? []).length;
  let normalized = text;

  if (commaCount > 0 && dotCount > 0) {
    const decimalSeparator = text.lastIndexOf(",") > text.lastIndexOf(".") ? "," : ".";
    const thousandsSeparator = decimalSeparator === "," ? "." : ",";
    const decimalIndex = text.lastIndexOf(decimalSeparator);
    const integerPart = text.slice(0, decimalIndex).split(thousandsSeparator).join("");
    const decimalPart = text.slice(decimalIndex + 1);
    if (!/^\d+$/.test(integerPart) || !/^\d+$/.test(decimalPart) || decimalPart.length > 6) {
      return { kind: "invalid" };
    }
    normalized = integerPart + "." + decimalPart;
  } else if (commaCount > 1 || dotCount > 1) {
    const separator = commaCount > 1 ? "," : ".";
    const groups = text.split(separator);
    if (!/^\d{1,3}$/.test(groups[0] ?? "") || groups.slice(1).some((part) => !/^\d{3}$/.test(part))) {
      return { kind: "invalid" };
    }
    normalized = groups.join("");
  } else if (commaCount === 1 || dotCount === 1) {
    const separator = commaCount === 1 ? "," : ".";
    const [integerPart, decimalPart] = text.split(separator);
    if (!integerPart || !decimalPart || !/^\d+$/.test(integerPart) || !/^\d+$/.test(decimalPart)) {
      return { kind: "invalid" };
    }
    if (decimalPart.length === 3) return { kind: "ambiguous" };
    if (decimalPart.length > 6) return { kind: "invalid" };
    normalized = integerPart + "." + decimalPart;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) return { kind: "invalid" };
  return { kind: "ok", value: negative ? -value : value };
}

function addIssue(
  issues: BalanceImportIssue[],
  code: string,
  severity: BalanceIssueSeverity,
  message: string,
  sourceRow?: number,
  details?: Record<string, unknown>,
) {
  issues.push({ code, severity, message, ...(sourceRow === undefined ? {} : { sourceRow }), ...(details ? { details } : {}) });
}

function isBlankRow(sheet: XLSX.WorkSheet, row: number, startCol: number, endCol: number): boolean {
  for (let col = startCol; col <= endCol; col += 1) {
    const value = cellValue(sheet, row, col);
    if (value !== null && value !== undefined && String(value).trim() !== "") return false;
  }
  return true;
}

export function parseBalanceWorksheet(data: ArrayBuffer, options: ParseBalanceOptions): ParseBalanceResult {
  const workbook = readWorkbook(data, options.fileType ?? "xlsx");
  const issues: BalanceImportIssue[] = [];
  const sheet = workbook.Sheets[options.sheetName];
  if (!sheet) throw new Error("La feuille sélectionnée n'existe pas dans le classeur.");

  const bounds = getSheetBounds(sheet);
  if (bounds.endRow < 0 || bounds.endCol < 0) {
    addIssue(issues, "EMPTY_SHEET", "bloquant", "La feuille sélectionnée est vide.");
    return emptyResult(options.sheetName, options.headerRow, issues);
  }
  if (!Number.isInteger(options.headerRow) || options.headerRow < 0 || options.headerRow > bounds.endRow) {
    throw new Error("La ligne d'en-tête sélectionnée est invalide.");
  }

  const requestedMaxRows = options.maxRows ?? MAX_BALANCE_ROWS;
  const maxRows = Number.isInteger(requestedMaxRows) && requestedMaxRows > 0
    ? Math.min(requestedMaxRows, MAX_BALANCE_ROWS)
    : MAX_BALANCE_ROWS;
  const headers = Array.from({ length: bounds.endCol - bounds.startCol + 1 }, (_, i) => {
    const value = cellValue(sheet, options.headerRow, bounds.startCol + i);
    return value === null ? "" : String(value).trim();
  });

  const mapped = Object.entries(options.mapping).filter(([, index]) => index !== undefined) as [BalanceColumn, number][];
  const mappedIndexes = mapped.map(([, index]) => index);
  if (!Number.isInteger(options.mapping.account_number) || options.mapping.account_number === undefined) {
    addIssue(issues, "ACCOUNT_COLUMN_REQUIRED", "bloquant", "Associez une colonne au numéro de compte.");
  }
  if (!NUMERIC_FIELDS.some((field) => options.mapping[field] !== undefined)) {
    addIssue(issues, "AMOUNT_COLUMN_REQUIRED", "bloquant", "Associez au moins une colonne de montant (débit/crédit ou solde).");
  }
  if (mapped.some(([, index]) => !Number.isInteger(index) || index < bounds.startCol || index > bounds.endCol)) {
    addIssue(issues, "MAPPING_OUT_OF_RANGE", "bloquant", "Une colonne associée se trouve hors de la feuille.");
  }
  if (new Set(mappedIndexes).size !== mappedIndexes.length) {
    addIssue(issues, "MAPPING_DUPLICATE_COLUMN", "bloquant", "Une même colonne ne peut pas être associée à plusieurs champs.");
  }

  const totals = {
    opening_debit: 0,
    opening_credit: 0,
    period_debit: 0,
    period_credit: 0,
    closing_debit: 0,
    closing_credit: 0,
  };
  const lines: BalanceLineDraft[] = [];
  const seenAccounts = new Set<string>();
  let rowsSeen = 0;
  let truncated = false;

  for (let row = options.headerRow + 1; row <= bounds.endRow; row += 1) {
    if (isBlankRow(sheet, row, bounds.startCol, bounds.endCol)) continue;
    rowsSeen += 1;
    if (rowsSeen > maxRows) {
      truncated = true;
      continue;
    }

    const sourceRow = row + 1;
    const raw: Record<string, string | number | boolean | null> = {};
    for (let col = bounds.startCol; col <= bounds.endCol; col += 1) {
      raw[String(headers[col - bounds.startCol] || `COL_${col + 1}`)] = serializable(cellValue(sheet, row, col));
    }

    const accountIndex = options.mapping.account_number;
    const accountRaw = accountIndex === undefined ? null : cellValue(sheet, row, accountIndex);
    if (accountIndex !== undefined && isFormulaCell(sheet, row, accountIndex)) {
      addIssue(issues, "FORMULA_CELL", "a_verifier", "Le numéro de compte provient d'une formule Excel ; vérifiez sa valeur calculée.", sourceRow, { field: "account_number" });
    }
    const account = normalizeAccountNumber(accountRaw);
    if (!account) {
      addIssue(issues, "ACCOUNT_NUMBER_MISSING", "bloquant", "Numéro de compte manquant.", sourceRow);
      continue;
    }
    if (account.numericCell) {
      addIssue(
        issues,
        "ACCOUNT_NUMBER_NUMERIC_CELL",
        "a_verifier",
        "Le numéro de compte est stocké comme nombre dans Excel ; d'éventuels zéros initiaux ont pu être perdus.",
        sourceRow,
        { accountNumber: account.value },
      );
    }
    if (seenAccounts.has(account.value)) {
      addIssue(
        issues,
        "DUPLICATE_ACCOUNT",
        "bloquant",
        "Ce numéro de compte apparaît plusieurs fois. Les lignes ne seront pas additionnées automatiquement.",
        sourceRow,
        { accountNumber: account.value },
      );
      continue;
    }
    seenAccounts.add(account.value);

    const parsed: Record<string, number | null> = {};
    for (const field of NUMERIC_FIELDS) {
      const index = options.mapping[field];
      if (index === undefined) {
        parsed[field] = null;
        continue;
      }
      const value = cellValue(sheet, row, index);
      if (isFormulaCell(sheet, row, index)) {
        addIssue(issues, "FORMULA_CELL", "a_verifier", `La valeur de ${field} provient d'une formule Excel ; vérifiez le résultat calculé.`, sourceRow, { field });
      }
      const result = parseFrenchNumber(value);
      if (result.kind === "invalid") {
        addIssue(issues, "AMOUNT_NOT_NUMERIC", "bloquant", `Montant invalide dans la colonne ${field}.`, sourceRow, { field, value: serializable(value) });
        parsed[field] = null;
      } else if (result.kind === "ambiguous") {
        addIssue(issues, "AMOUNT_SEPARATOR_AMBIGUOUS", "a_verifier", `Séparateur numérique ambigu dans la colonne ${field} ; confirmez le format avant validation.`, sourceRow, { field, value: serializable(value) });
        parsed[field] = null;
      } else {
        parsed[field] = result.kind === "empty" ? null : result.value;
        if (result.kind === "ok") totals[field] += result.value;
      }
    }

    const labelValue = options.mapping.account_label === undefined ? null : cellValue(sheet, row, options.mapping.account_label);
    lines.push({
      source_row: sourceRow,
      account_number: account.value,
      account_number_raw: String(accountRaw),
      account_label: labelValue === null || labelValue === undefined || String(labelValue).trim() === "" ? null : String(labelValue).trim(),
      opening_debit: parsed["opening_debit"] ?? null,
      opening_credit: parsed["opening_credit"] ?? null,
      period_debit: parsed["period_debit"] ?? null,
      period_credit: parsed["period_credit"] ?? null,
      closing_debit: parsed["closing_debit"] ?? null,
      closing_credit: parsed["closing_credit"] ?? null,
      raw,
    });
  }

  if (truncated) {
    addIssue(
      issues,
      "ROW_LIMIT_EXCEEDED",
      "bloquant",
      `Le fichier dépasse la limite de ${maxRows.toLocaleString("fr-FR")} lignes. Aucune ligne supplémentaire n'a été importée ; utilisez un fichier complet respectant la limite.`,
      undefined,
      { rowsSeen, maxRows },
    );
  }
  if (lines.length === 0 && !issues.some((issue) => issue.code === "EMPTY_SHEET")) {
    addIssue(issues, "NO_VALID_ROWS", "bloquant", "Aucune ligne de balance exploitable n'a été trouvée.");
  }

  return {
    sheetName: options.sheetName,
    headerRow: options.headerRow,
    columns: headers,
    lines,
    issues,
    rowsSeen,
    truncated,
    totals,
  };
}

function emptyResult(sheetName: string, headerRow: number, issues: BalanceImportIssue[]): ParseBalanceResult {
  return {
    sheetName,
    headerRow,
    columns: [],
    lines: [],
    issues,
    rowsSeen: 0,
    truncated: false,
    totals: {
      opening_debit: 0,
      opening_credit: 0,
      period_debit: 0,
      period_credit: 0,
      closing_debit: 0,
      closing_credit: 0,
    },
  };
}
