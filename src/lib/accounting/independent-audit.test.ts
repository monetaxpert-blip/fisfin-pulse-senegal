import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  calculateFinancialIndicators,
  FINANCIAL_ENGINE_VERSION,
  getFinancialIndicatorName,
  type FinancialPeriod,
  type IndicatorId,
} from "./financial-engine";
import { evaluateFinancialControls } from "./financial-controls";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics } from "./financial-insights";
import { aggregateMappedBalanceLines, deriveFinancialVariables } from "./syscohada-mapping";
import { parseBalanceWorksheet } from "./balance-workbook";
import { sanitizeSpreadsheetCell } from "../validation";
import { financialStatusLabel, severityLabel } from "./dashboard-metrics";

/**
 * Audit indépendant complet des 30 indicateurs SYSCOHADA (IND001 à IND030).
 * Chaque valeur attendue est recalculée à la main à partir des formules brutes
 * du référentiel OHADA, sans réutiliser les fonctions internes du moteur.
 */
const prevVars: Record<string, number> = {
  V101: 20_000, V102: 50_000, V103: 100_000, V104: 30_000, V105: 40_000, V106: 20_000,
  V107: 240_000, V108: 10_000, V109: 270_000,
  V110: 5_000, V111: 40_000, V112: 20_000, V113: 15_000, V114: 5_000, V115: 90_000, V116: 10_000,
  V117: 185_000, V121: 45_000, V123: 500_000,
  V210: 250_000, V211: 100_000, V212: 0, V213: 0, V214: 100_000, V215: 350_000,
  V216: 5_000, V217: 10_000, V218: 70_000, V219: 25_000, V220: 15_000, V221: 125_000, V227: 0, V228: 0,
  V222: 0, V223: 25_000, V224: 25_000, V226: 500_000,
  V301: 300_000, V302: 180_000, V303: 10_000, V304: 110_000,
  V305: 200_000, V306: 80_000, V307: 0, V308: 0, V309: 20_000,
  V310: 600_000, V311: 280_000,
  V312: 60_000, V313: 0, V314: 20_000, V315: 0, V316: 15_000, V317: 45_000, V318: 10_000, V319: 5_000, V320: 15_000,
  V321: 270_000, V322: 120_000, V323: 150_000,
  V324: 5_000, V325: 0, V326: 35_000, V327: 120_000, V349: 0, V350: 0,
  V328: 2_000, V329: 0, V330: 0, V331: 12_000, V332: 0, V333: -10_000, V334: 110_000,
  V335: 0, V336: 4_000, V337: 0, V338: 2_000, V339: 2_000,
  V340: 0, V341: 32_000, V342: 80_000,
  V401: 110_000, V403: 90_000, V406: -30_000,
};

const currVars: Record<string, number> = {
  V101: 25_000, V102: 50_000, V103: 110_000, V104: 35_000, V105: 45_000, V106: 25_000,
  V107: 265_000, V108: 10_000, V109: 300_000,
  V110: 10_000, V111: 50_000, V112: 25_000, V113: 20_000, V114: 5_000, V115: 120_000, V116: 10_000,
  V117: 240_000, V121: 60_000, V123: 600_000,
  V210: 300_000, V211: 120_000, V212: 0, V213: 0, V214: 120_000, V215: 420_000,
  V216: 8_000, V217: 12_000, V218: 80_000, V219: 30_000, V220: 20_000, V221: 150_000, V227: 0, V228: 0,
  V222: 0, V223: 30_000, V224: 30_000, V226: 600_000,
  V301: 400_000, V302: 220_000, V303: 20_000, V304: 160_000,
  V305: 250_000, V306: 100_000, V307: 0, V308: 0, V309: 25_000,
  V310: 775_000, V311: 350_000,
  V312: 80_000, V313: 0, V314: 25_000, V315: 0, V316: 20_000, V317: 55_000, V318: 15_000, V319: 5_000, V320: 20_000,
  V321: 355_000, V322: 145_000, V323: 210_000,
  V324: 5_000, V325: 0, V326: 45_000, V327: 170_000, V349: 0, V350: 0,
  V328: 3_000, V329: 0, V330: 0, V331: 15_000, V332: 0, V333: -12_000, V334: 158_000,
  V335: 0, V336: 10_000, V337: 0, V338: 4_000, V339: 6_000,
  V340: 0, V341: 44_000, V342: 120_000,
  V401: 160_000, V403: 132_000, V406: -52_000,
};

const prevPeriod: FinancialPeriod = { periodType: "annuelle", durationMonths: 12, tftProvided: true, variables: prevVars };
const currPeriod: FinancialPeriod = { periodType: "annuelle", durationMonths: 12, tftProvided: true, variables: currVars };

describe("audit indépendant complet — 30 indicateurs SYSCOHADA (IND001–IND030)", () => {
  it("vérifie chaque indicateur IND001 à IND030 contre son calcul arithmétique indépendant", () => {
    const out = calculateFinancialIndicators(currPeriod, prevPeriod);

    const achats = 220_000 + 20_000 + 80_000 + 0 + 25_000 + 0; // 345 000, coût des stocks consommés avec variation de marchandises
    const stocks = 50_000 + 25_000 + 20_000; // 95 000
    const bfro = (50_000 + 25_000 + 20_000 + 5_000 + 120_000 + 10_000) - (12_000 + 80_000 + 30_000 + 20_000); // 230 000 - 142 000 = 88 000
    const bfrHao = 10_000 - 8_000; // 2 000
    const bfrGlobal = bfro + bfrHao; // 90 000
    const frng = 420_000 - 300_000; // 120 000
    const tn = 60_000 - 30_000; // 30 000
    const stockDays = (stocks / achats) * 360;
    const clientDays = ((120_000 - 12_000) / 775_000) * 360;
    const achatsFournisseurs = 220_000 + 80_000 + 25_000 + 20_000 + 55_000;
    const supplierDays = ((80_000 - 5_000) / achatsFournisseurs) * 360;

    const expected: Record<IndicatorId, number> = {
      IND001: ((775_000 - 600_000) / 600_000) * 100,
      IND002: ((355_000 - 270_000) / 270_000) * 100,
      IND003: (160_000 / 400_000) * 100,
      IND004: (355_000 / 775_000) * 100,
      IND005: (210_000 / 775_000) * 100,
      IND006: (170_000 / 775_000) * 100,
      IND007: (145_000 / 355_000) * 100,
      IND008: (120_000 / 775_000) * 100,
      IND009: (6_000 / 120_000) * 100,
      IND010: (120_000 / ((250_000 + 300_000) / 2)) * 100,
      IND011: (170_000 / 600_000) * 100,
      IND012: (300_000 / 600_000) * 100,
      IND013: frng,
      IND014: bfro,
      IND015: bfrHao,
      IND016: bfrGlobal,
      IND017: tn,
      IND018: (240_000 + 60_000) / (150_000 + 30_000),
      IND019: (240_000 - stocks + 60_000) / (150_000 + 30_000),
      IND020: 60_000 / (150_000 + 30_000),
      IND021: (120_000 / 300_000) * 100,
      IND022: 120_000 / 160_000,
      IND023: stockDays,
      IND024: clientDays,
      IND025: supplierDays,
      IND026: stockDays + clientDays,
      IND027: stockDays + clientDays - supplierDays,
      IND028: 132_000 / 120_000,
      IND029: 132_000 + (-52_000),
      IND030: (160_000 / 775_000) * 100,
    };

    const keys = Object.keys(expected) as IndicatorId[];
    expect(keys).toHaveLength(30);
    for (const id of keys) {
      expect(out[id].status, `${id} status`).toBe(
        ["IND023", "IND024", "IND025", "IND026", "IND027"].includes(id) ? "a_verifier" : "calcule",
      );
      expect(typeof out[id].value, `${id} type`).toBe("number");
      expect(out[id].value as number, `${id} value`).toBeCloseTo(expected[id], 2);
    }

    // Identité fondamentale d'équilibre fonctionnel : TN === FRNG - BFR global
    expect(tn).toBe(frng - bfrGlobal);

    // Tous les contrôles critiques doivent être conformes
    const controls = evaluateFinancialControls(currPeriod, out);
    expect(controls.filter((c) => c.severity === "critique" && c.status === "ecart")).toHaveLength(0);
  });

  it("gère rigoureusement les cas limites (CA nul, capitaux propres négatifs, TFT absent, exercice partiel)", () => {
    // 1. CA nul & dettes nulles -> aucune division par zéro (jamais Infinity ni NaN)
    const zeroRev = calculateFinancialIndicators({
      durationMonths: 12,
      tftProvided: false,
      variables: { ...currVars, V310: 0, V301: 0, V321: 0, V210: -50_000, V221: 0, V224: 0, V302: 0, V303: 0, V312: 0, V313: 0, V314: 0, V315: 0 },
    });
    for (const id of Object.keys(zeroRev) as IndicatorId[]) {
      const val = zeroRev[id].value;
      if (typeof val === "number") {
        expect(Number.isFinite(val), `${id} ne doit jamais être Infinity/NaN`).toBe(true);
      }
    }
    expect(zeroRev.IND008.value).toBeNull(); // Marge nette non calculable si CA = 0
    expect(zeroRev.IND010.value).toBeNull(); // ROE non pertinent si capitaux propres <= 0
    expect(zeroRev.IND018.value).toBeNull(); // Liquidité générale si passif CT = 0
    expect(zeroRev.IND021.value).toBeNull(); // Gearing si capitaux propres <= 0
    expect(zeroRev.IND023.value).toBeNull(); // Rotation stocks si achats = 0
    expect(zeroRev.IND024.value).toBeNull(); // DSO si CA = 0
    expect(zeroRev.IND028.value).toBeNull(); // TFT absent
    expect(zeroRev.IND029.value).toBeNull(); // TFT absent
    expect(zeroRev.IND030.value).toBeNull(); // TFT absent

    // 2. Exercice partiel (6 mois) -> croissance N-1 désactivée
    const partial = calculateFinancialIndicators(
      { durationMonths: 6, tftProvided: false, variables: currVars },
      { durationMonths: 12, tftProvided: false, variables: prevVars },
    );
    expect(partial.IND001.status).toBe("non_applicable");
    expect(partial.IND001.value).toBeNull();
    expect(partial.IND002.status).toBe("non_applicable");
    expect(partial.IND002.value).toBeNull();
  });

  it("agrège fidèlement plus de 1 200 comptes sans troncature ni erreur d'arrondi", () => {
    const rows: Array<Array<string | number>> = [["Compte", "Intitulé", "Débit période", "Crédit période"]];
    const assignments: Record<number, string> = {};
    for (let i = 1; i <= 600; i++) {
      rows.push([`701${String(i).padStart(3, "0")}`, `Vente ${i}`, 0, 1000]);
      assignments[i + 1] = "V301";
    }
    for (let i = 1; i <= 600; i++) {
      rows.push([`601${String(i).padStart(3, "0")}`, `Achat ${i}`, 600, 0]);
      assignments[601 + i] = "V302";
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Balance");
    const buffer = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const mapping = { account_number: 0, account_label: 1, period_debit: 2, period_credit: 3 };
    const parsed = parseBalanceWorksheet(buffer, { sheetName: "Balance", headerRow: 0, mapping, fileType: "xlsx" });
    expect(parsed.lines).toHaveLength(1200);
    const agg = aggregateMappedBalanceLines(parsed.lines, { mapping, assignments, periodType: "annuelle", periodMonths: 12 });
    expect(agg.readyToCalculate).toBe(true);
    expect(agg.variables["V301"]).toBe(600_000);
    expect(agg.variables["V302"]).toBe(360_000);
    // Sans confirmation explicite que V303 (variation de stocks) est absent, V304 ne doit PAS être inventé
    const withoutAssumption = deriveFinancialVariables(agg.variables, []);
    expect(withoutAssumption.variables["V304"]).toBeUndefined();

    // Une fois V303 confirmé absent, V304 = V301 - V302 - 0 = 240 000 avec réserve propagée
    const derived = deriveFinancialVariables(agg.variables, ["V303"]);
    expect(derived.variables["V304"]).toBe(240_000);
    expect(derived.assumedAbsentIds).toContain("V303");
    expect(derived.derivedIds).toContain("V304");
  });

  it("génère et relit un export Excel multi-feuilles protégé contre l'injection de formules", () => {
    const indicators = calculateFinancialIndicators(currPeriod, prevPeriod);
    const diagnostics = evaluateFinancialDiagnostics(currPeriod, prevPeriod, indicators, calculateFinancialIndicators(prevPeriod));
    const alerts = evaluateFinancialAlerts(currPeriod, prevPeriod, indicators, diagnostics);
    const controls = evaluateFinancialControls(currPeriod, indicators);

    const safeRows = (rows: unknown[][]) => rows.map((row) => row.map(sanitizeSpreadsheetCell));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(safeRows([
      ["Rapport financier FISFIN"],
      ["Entreprise", "=CMD|' /C calc'!A0"],
      ["Version du moteur", FINANCIAL_ENGINE_VERSION],
    ])), "Synthèse");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(safeRows([
      ["Indicateur financier", "Valeur", "Unité", "Statut"],
      ...Object.entries(indicators).map(([id, item]) => [
        getFinancialIndicatorName(id as IndicatorId),
        item.value,
        item.unit,
        financialStatusLabel(item.status),
      ]),
    ])), "Indicateurs");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(safeRows([
      ["Alerte", "Sévérité", "Message"],
      ...alerts.map((a) => [a.name, severityLabel(a.severity), a.message]),
    ])), "Alertes");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(safeRows([
      ["Contrôle", "Statut", "Sévérité"],
      ...controls.map((c) => [c.name, financialStatusLabel(c.status), severityLabel(c.severity)]),
    ])), "Contrôles");

    const written = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const readBack = XLSX.read(written, { type: "array" });
    expect(readBack.SheetNames).toEqual(["Synthèse", "Indicateurs", "Alertes", "Contrôles"]);

    const synthese = XLSX.utils.sheet_to_json<unknown[]>(readBack.Sheets["Synthèse"]!, { header: 1 });
    expect(synthese[1]?.[1]).toBe("'=CMD|' /C calc'!A0");

    const indicateurs = XLSX.utils.sheet_to_json<unknown[]>(readBack.Sheets["Indicateurs"]!, { header: 1 });
    expect(indicateurs).toHaveLength(31); // 1 header + 30 indicators
    const frngRow = indicateurs.find((r) => String(r[0]).toLowerCase().includes("fonds de roulement net global"));
    expect(frngRow?.[1]).toBe(120_000);
    expect(frngRow?.[3]).toBe("Calculé");
  });
});
