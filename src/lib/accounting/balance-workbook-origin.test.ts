import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { inspectBalanceWorkbook, parseBalanceWorksheet } from "./balance-workbook";

describe("classeur dont la zone utile ne commence pas en A1", () => {
  it("conserve l'origine réelle des cellules pour l'aperçu et le mapping", () => {
    const sheet = {} as XLSX.WorkSheet;
    XLSX.utils.sheet_add_aoa(sheet, [
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Achats", 1250, 0],
    ], { origin: "B3" });
    sheet["!ref"] = "B3:E4";
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Balance");
    const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const inspection = inspectBalanceWorkbook(buffer);
    expect(inspection.sheets[0]).toMatchObject({ startRow: 2, startColumn: 1 });

    const parsed = parseBalanceWorksheet(buffer, {
      sheetName: "Balance",
      headerRow: 2,
      mapping: { account_number: 1, account_label: 2, period_debit: 3, period_credit: 4 },
    });
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({
      source_row: 4,
      account_number: "601",
      period_debit: 1250,
      period_credit: 0,
    });
  });
});
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { inspectBalanceWorkbook, parseBalanceWorksheet } from "./balance-workbook";

describe("classeur dont la zone utile ne commence pas en A1", () => {
  it("conserve l'origine réelle des cellules pour l'aperçu et le mapping", () => {
    const sheet = {} as XLSX.WorkSheet;
    XLSX.utils.sheet_add_aoa(sheet, [
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Achats", 1250, 0],
    ], { origin: "B3" });
    sheet["!ref"] = "B3:E4";
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Balance");
    const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const inspection = inspectBalanceWorkbook(buffer);
    expect(inspection.sheets[0]).toMatchObject({ startRow: 2, startColumn: 1 });

    const parsed = parseBalanceWorksheet(buffer, {
      sheetName: "Balance",
      headerRow: 2,
      mapping: { account_number: 1, account_label: 2, period_debit: 3, period_credit: 4 },
    });
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({
      source_row: 4,
      account_number: "601",
      period_debit: 1250,
      period_credit: 0,
    });
  });
});
