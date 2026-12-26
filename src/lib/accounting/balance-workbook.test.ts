import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import {
  countInclusiveMonths,
  inspectBalanceWorkbook,
  parseBalanceWorksheet,
  parseFrenchNumber,
  type BalanceColumnMapping,
} from "./balance-workbook";

function workbookBuffer(rows: unknown[][]): ArrayBuffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Balance");
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

const mapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  period_debit: 2,
  period_credit: 3,
};

describe("Durée des périodes comptables", () => {
  it("compte les mois inclusifs, y compris les exercices décalés ou raccourcis", () => {
    expect(countInclusiveMonths("2026-01-01", "2026-12-31")).toBe(12);
    expect(countInclusiveMonths("2026-04-01", "2027-03-31")).toBe(12);
    expect(countInclusiveMonths("2026-07-01", "2026-12-31")).toBe(6);
    expect(countInclusiveMonths("2026-01-01", "2026-01-31")).toBe(1);
  });

  it("refuse des dates invalides ou inversées", () => {
    expect(countInclusiveMonths("2026-02-30", "2026-03-31")).toBeNull();
    expect(countInclusiveMonths("2026-04-01", "2026-03-31")).toBeNull();
  });
});

describe("parseFrenchNumber", () => {
  it("lit les formats français avec espaces et virgule décimale", () => {
    expect(parseFrenchNumber("1 234 567,89")).toEqual({ kind: "ok", value: 1234567.89 });
    expect(parseFrenchNumber("1\u00A0234,50")).toEqual({ kind: "ok", value: 1234.5 });
  });

  it("lit les formats mixtes avec séparateur de milliers et décimal", () => {
    expect(parseFrenchNumber("1.234,56")).toEqual({ kind: "ok", value: 1234.56 });
    expect(parseFrenchNumber("1,234.56")).toEqual({ kind: "ok", value: 1234.56 });
  });

  it("ne devine pas un séparateur unique suivi de trois chiffres", () => {
    expect(parseFrenchNumber("1,234")).toEqual({ kind: "ambiguous" });
    expect(parseFrenchNumber("1234.567")).toEqual({ kind: "ambiguous" });
  });

  it("gère les montants négatifs et les cellules vides", () => {
    expect(parseFrenchNumber("(1 250)")).toEqual({ kind: "ok", value: -1250 });
    expect(parseFrenchNumber("-250")).toEqual({ kind: "ok", value: -250 });
    expect(parseFrenchNumber(" ")).toEqual({ kind: "empty" });
  });

  it("refuse les valeurs non numériques", () => {
    expect(parseFrenchNumber("douze mille")).toEqual({ kind: "invalid" });
    expect(parseFrenchNumber("12,3,4")).toEqual({ kind: "invalid" });
  });
});

describe("inspection et parsing du classeur", () => {
  it("inspecte les feuilles et retourne un aperçu sans écrire de données", () => {
    const result = inspectBalanceWorkbook(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Achats", 1500, 0],
    ]));

    expect(result.sheetNames).toEqual(["Balance"]);
    expect(result.sheets[0]?.rowCount).toBe(2);
    expect(result.sheets[0]?.preview[0]).toEqual(["Compte", "Libellé", "Débit", "Crédit"]);
  });

  it("convertit une balance simple et conserve la ligne source", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Achats", "1 500", "0"],
      ["701", "Ventes", "0", "2 000"],
    ]), { sheetName: "Balance", headerRow: 0, mapping });

    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toMatchObject({
      source_row: 2,
      account_number: "601",
      account_label: "Achats",
      period_debit: 1500,
      period_credit: 0,
    });
    expect(result.totals.period_debit).toBe(1500);
    expect(result.totals.period_credit).toBe(2000);
    expect(result.issues).toHaveLength(0);
  });

  it("bloque les numéros de compte manquants et les doublons sans les agréger", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Achats A", 100, 0],
      ["601", "Achats B", 200, 0],
      ["", "Ligne sans compte", 300, 0],
    ]), { sheetName: "Balance", headerRow: 0, mapping });

    expect(result.lines).toHaveLength(1);
    expect(result.issues.map((issue) => issue.code)).toContain("DUPLICATE_ACCOUNT");
    expect(result.issues.map((issue) => issue.code)).toContain("ACCOUNT_NUMBER_MISSING");
  });

  it("signale les montants invalides et les séparateurs ambigus sans les convertir en zéro", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Montant invalide", "1O00", 0],
      ["602", "Format ambigu", "1,234", 0],
    ]), { sheetName: "Balance", headerRow: 0, mapping });

    expect(result.issues.map((issue) => issue.code)).toContain("AMOUNT_NOT_NUMERIC");
    expect(result.issues.map((issue) => issue.code)).toContain("AMOUNT_SEPARATOR_AMBIGUOUS");
    expect(result.lines[0]?.period_debit).toBeNull();
    expect(result.lines[1]?.period_debit).toBeNull();
  });

  it("signale un numéro de compte stocké en nombre", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      [601, "Achats", 100, 0],
    ]), { sheetName: "Balance", headerRow: 0, mapping });

    expect(result.issues.some((issue) => issue.code === "ACCOUNT_NUMBER_NUMERIC_CELL" && issue.severity === "a_verifier")).toBe(true);
  });

  it("ne dépasse jamais la limite de lignes et signale le dépassement", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "A", 1, 0],
      ["602", "B", 2, 0],
      ["603", "C", 3, 0],
    ]), { sheetName: "Balance", headerRow: 0, mapping, maxRows: 2 });

    expect(result.lines).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(result.issues.some((issue) => issue.code === "ROW_LIMIT_EXCEEDED" && issue.severity === "bloquant")).toBe(true);
  });


  it("inspecte et analyse un CSV français séparé par des points-virgules", () => {
    const text = "Compte;Libellé;Débit;Crédit\r\n601;Achats;1 500;0\r\n701;Ventes;0;2 000";
    const bytes = new TextEncoder().encode(text);
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const inspection = inspectBalanceWorkbook(data, "csv");
    const sheetName = inspection.sheetNames[0];

    expect(sheetName).toBeTruthy();
    expect(inspection.sheets[0]?.rowCount).toBe(3);

    const result = parseBalanceWorksheet(data, {
      sheetName: sheetName!,
      headerRow: 0,
      mapping,
      fileType: "csv",
    });

    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toMatchObject({
      account_number: "601",
      account_label: "Achats",
      period_debit: 1500,
      period_credit: 0,
    });
    expect(result.totals.period_credit).toBe(2000);
    expect(result.issues).toHaveLength(0);
  });

  it("refuse un fichier vide ou une feuille inexistante", () => {
    expect(() => inspectBalanceWorkbook(new ArrayBuffer(0))).toThrow("vide ou illisible");
    expect(() => parseBalanceWorksheet(workbookBuffer([["Compte"]]), {
      sheetName: "Introuvable",
      headerRow: 0,
      mapping,
    })).toThrow("n'existe pas");
  });
});
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import {
  countInclusiveMonths,
  inspectBalanceWorkbook,
  parseBalanceWorksheet,
  parseFrenchNumber,
  type BalanceColumnMapping,
} from "./balance-workbook";

function workbookBuffer(rows: unknown[][]): ArrayBuffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Balance");
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

const mapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  period_debit: 2,
  period_credit: 3,
};

describe("Durée des périodes comptables", () => {
  it("compte les mois inclusifs, y compris les exercices décalés ou raccourcis", () => {
    expect(countInclusiveMonths("2026-01-01", "2026-12-31")).toBe(12);
    expect(countInclusiveMonths("2026-04-01", "2027-03-31")).toBe(12);
    expect(countInclusiveMonths("2026-07-01", "2026-12-31")).toBe(6);
    expect(countInclusiveMonths("2026-01-01", "2026-01-31")).toBe(1);
  });

  it("refuse des dates invalides ou inversées", () => {
    expect(countInclusiveMonths("2026-02-30", "2026-03-31")).toBeNull();
    expect(countInclusiveMonths("2026-04-01", "2026-03-31")).toBeNull();
  });
});

describe("parseFrenchNumber", () => {
  it("lit les formats français avec espaces et virgule décimale", () => {
    expect(parseFrenchNumber("1 234 567,89")).toEqual({ kind: "ok", value: 1234567.89 });
    expect(parseFrenchNumber("1\u00A0234,50")).toEqual({ kind: "ok", value: 1234.5 });
  });

  it("lit les formats mixtes avec séparateur de milliers et décimal", () => {
    expect(parseFrenchNumber("1.234,56")).toEqual({ kind: "ok", value: 1234.56 });
    expect(parseFrenchNumber("1,234.56")).toEqual({ kind: "ok", value: 1234.56 });
  });

  it("ne devine pas un séparateur unique suivi de trois chiffres", () => {
    expect(parseFrenchNumber("1,234")).toEqual({ kind: "ambiguous" });
    expect(parseFrenchNumber("1234.567")).toEqual({ kind: "ambiguous" });
  });

  it("gère les montants négatifs et les cellules vides", () => {
    expect(parseFrenchNumber("(1 250)")).toEqual({ kind: "ok", value: -1250 });
    expect(parseFrenchNumber("-250")).toEqual({ kind: "ok", value: -250 });
    expect(parseFrenchNumber(" ")).toEqual({ kind: "empty" });
  });

  it("refuse les valeurs non numériques", () => {
    expect(parseFrenchNumber("douze mille")).toEqual({ kind: "invalid" });
    expect(parseFrenchNumber("12,3,4")).toEqual({ kind: "invalid" });
  });
});

describe("inspection et parsing du classeur", () => {
  it("inspecte les feuilles et retourne un aperçu sans écrire de données", () => {
    const result = inspectBalanceWorkbook(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Achats", 1500, 0],
    ]));

    expect(result.sheetNames).toEqual(["Balance"]);
    expect(result.sheets[0]?.rowCount).toBe(2);
    expect(result.sheets[0]?.preview[0]).toEqual(["Compte", "Libellé", "Débit", "Crédit"]);
  });

  it("convertit une balance simple et conserve la ligne source", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Achats", "1 500", "0"],
      ["701", "Ventes", "0", "2 000"],
    ]), { sheetName: "Balance", headerRow: 0, mapping });

    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toMatchObject({
      source_row: 2,
      account_number: "601",
      account_label: "Achats",
      period_debit: 1500,
      period_credit: 0,
    });
    expect(result.totals.period_debit).toBe(1500);
    expect(result.totals.period_credit).toBe(2000);
    expect(result.issues).toHaveLength(0);
  });

  it("bloque les numéros de compte manquants et les doublons sans les agréger", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Achats A", 100, 0],
      ["601", "Achats B", 200, 0],
      ["", "Ligne sans compte", 300, 0],
    ]), { sheetName: "Balance", headerRow: 0, mapping });

    expect(result.lines).toHaveLength(1);
    expect(result.issues.map((issue) => issue.code)).toContain("DUPLICATE_ACCOUNT");
    expect(result.issues.map((issue) => issue.code)).toContain("ACCOUNT_NUMBER_MISSING");
  });

  it("signale les montants invalides et les séparateurs ambigus sans les convertir en zéro", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "Montant invalide", "1O00", 0],
      ["602", "Format ambigu", "1,234", 0],
    ]), { sheetName: "Balance", headerRow: 0, mapping });

    expect(result.issues.map((issue) => issue.code)).toContain("AMOUNT_NOT_NUMERIC");
    expect(result.issues.map((issue) => issue.code)).toContain("AMOUNT_SEPARATOR_AMBIGUOUS");
    expect(result.lines[0]?.period_debit).toBeNull();
    expect(result.lines[1]?.period_debit).toBeNull();
  });

  it("signale un numéro de compte stocké en nombre", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      [601, "Achats", 100, 0],
    ]), { sheetName: "Balance", headerRow: 0, mapping });

    expect(result.issues.some((issue) => issue.code === "ACCOUNT_NUMBER_NUMERIC_CELL" && issue.severity === "a_verifier")).toBe(true);
  });

  it("ne dépasse jamais la limite de lignes et signale le dépassement", () => {
    const result = parseBalanceWorksheet(workbookBuffer([
      ["Compte", "Libellé", "Débit", "Crédit"],
      ["601", "A", 1, 0],
      ["602", "B", 2, 0],
      ["603", "C", 3, 0],
    ]), { sheetName: "Balance", headerRow: 0, mapping, maxRows: 2 });

    expect(result.lines).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(result.issues.some((issue) => issue.code === "ROW_LIMIT_EXCEEDED" && issue.severity === "bloquant")).toBe(true);
  });


  it("inspecte et analyse un CSV français séparé par des points-virgules", () => {
    const text = "Compte;Libellé;Débit;Crédit\r\n601;Achats;1 500;0\r\n701;Ventes;0;2 000";
    const bytes = new TextEncoder().encode(text);
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const inspection = inspectBalanceWorkbook(data, "csv");
    const sheetName = inspection.sheetNames[0];

    expect(sheetName).toBeTruthy();
    expect(inspection.sheets[0]?.rowCount).toBe(3);

    const result = parseBalanceWorksheet(data, {
      sheetName: sheetName!,
      headerRow: 0,
      mapping,
      fileType: "csv",
    });

    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toMatchObject({
      account_number: "601",
      account_label: "Achats",
      period_debit: 1500,
      period_credit: 0,
    });
    expect(result.totals.period_credit).toBe(2000);
    expect(result.issues).toHaveLength(0);
  });

  it("refuse un fichier vide ou une feuille inexistante", () => {
    expect(() => inspectBalanceWorkbook(new ArrayBuffer(0))).toThrow("vide ou illisible");
    expect(() => parseBalanceWorksheet(workbookBuffer([["Compte"]]), {
      sheetName: "Introuvable",
      headerRow: 0,
      mapping,
    })).toThrow("n'existe pas");
  });
});
