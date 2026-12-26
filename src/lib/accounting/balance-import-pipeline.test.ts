import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import {
  countInclusiveMonths,
  inspectBalanceWorkbook,
  parseBalanceWorksheet,
  type BalanceColumnMapping,
} from "./balance-workbook";
import { validateBalanceControls } from "./balance-validation";
import {
  aggregateMappedBalanceLines,
  deriveFinancialVariables,
  suggestSyscohadaVariable,
  SYSCOHADA_VARIABLES,
} from "./syscohada-mapping";
import {
  calculateFinancialIndicators,
  DERIVED_FINANCIAL_VARIABLE_IDS,
  FINANCIAL_ENGINE_VERSION,
  type FinancialPeriod,
} from "./financial-engine";
import { evaluateFinancialControls } from "./financial-controls";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics } from "./financial-insights";

const fullMapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  opening_debit: 2,
  opening_credit: 3,
  period_debit: 4,
  period_credit: 5,
  closing_debit: 6,
  closing_credit: 7,
};

function makeXlsxBuffer(rows: unknown[][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Balance");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

describe("Pipeline complet d'import et d'analyse financière FISFIN", () => {
  it("traite une balance Excel mensuelle périodique équilibrée de bout en bout jusqu'aux indicateurs, contrôles et alertes", () => {
    const rows = [
      ["Compte", "Intitulé", "Ouv Débit", "Ouv Crédit", "Mvt Débit", "Mvt Crédit", "Clot Débit", "Clot Crédit"],
      ["101", "Capital social", 0, 1000, 0, 0, 0, 1000],
      ["521", "Banques", 1000, 0, 2500, 1500, 2000, 0],
      ["601", "Achats de marchandises", 0, 0, 1500, 0, 1500, 0],
      ["701", "Ventes de marchandises", 0, 0, 0, 2500, 0, 2500],
    ];
    const buffer = makeXlsxBuffer(rows);
    const inspection = inspectBalanceWorkbook(buffer, "xlsx");
    expect(inspection.sheetNames).toEqual(["Balance"]);

    const parsed = parseBalanceWorksheet(buffer, {
      sheetName: "Balance",
      headerRow: 0,
      mapping: fullMapping,
      fileType: "xlsx",
    });
    expect(parsed.lines).toHaveLength(4);
    expect(parsed.issues.filter((issue) => issue.severity === "bloquant")).toHaveLength(0);

    const controlResult = validateBalanceControls(parsed.lines, fullMapping, []);
    expect(controlResult.issues.filter((issue) => issue.severity === "bloquant")).toHaveLength(0);

    const assignments: Record<number, string> = {};
    for (const line of parsed.lines) {
      const suggestion = suggestSyscohadaVariable(line);
      expect(suggestion.suggestedVariableId).toBeTruthy();
      assignments[line.source_row] = suggestion.suggestedVariableId!;
    }

    const duration = countInclusiveMonths("2026-03-01", "2026-03-31");
    expect(duration).toBe(1);

    const aggregation = aggregateMappedBalanceLines(parsed.lines, {
      mapping: fullMapping,
      assignments,
      excludedSourceRows: [],
      exclusionReasons: {},
      periodType: "periodique",
      periodMonths: duration!,
      hasBlockingIssues: false,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.variables["V201"]).toBe(1000);
    expect(aggregation.variables["V120"]).toBe(2000);
    expect(aggregation.variables["V302"]).toBe(1500);
    expect(aggregation.variables["V301"]).toBe(2500);

    const absentVariables = SYSCOHADA_VARIABLES.filter(
      (item) =>
        item.statement !== "TFT" &&
        !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) &&
        aggregation.variables[item.id] === undefined,
    ).map((item) => item.id);

    const derived = deriveFinancialVariables(aggregation.variables, absentVariables);
    expect(derived.variables["V304"]).toBe(1000);
    expect(derived.variables["V310"]).toBe(2500);
    expect(derived.variables["V342"]).toBe(1000);
    expect(derived.variables["V207"]).toBe(1000);
    expect(derived.variables["V123"]).toBe(2000);
    expect(derived.variables["V226"]).toBe(2000);

    const period: FinancialPeriod = {
      variables: derived.variables,
      durationMonths: aggregation.durationMonths ?? 12,
      tftProvided: false,
      structurallyAbsentVariables: absentVariables,
      derivedVariableIds: derived.derivedIds,
    };

    const indicators = calculateFinancialIndicators(period);
    expect(FINANCIAL_ENGINE_VERSION).toBe("1.9.1");
    expect(indicators.IND003.value).toBe(40);
    expect(indicators.IND008.value).toBe(40);
    expect(indicators.IND012.value).toBe(100);
    expect(indicators.IND017.value).toBe(2000);
    expect(indicators.IND028.status).toBe("non_calculable");

    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("ok");
    const diagnostics = evaluateFinancialDiagnostics(period, undefined, indicators, undefined);
    const alerts = evaluateFinancialAlerts(period, undefined, indicators, diagnostics);
    expect(Array.isArray(diagnostics)).toBe(true);
    expect(Array.isArray(alerts)).toBe(true);
  });

  it("reconstitue la comparaison N-1 en conservant les derivedIds du snapshot précédent", () => {
    const previousDerived = deriveFinancialVariables(
      { V301: 1000, V302: 600, V305: 0, V306: 0, V309: 0, V303: 0, V343: 0 },
      ["V307", "V308", "V320", "V312", "V313", "V314", "V315", "V316", "V317", "V318", "V319", "V325", "V344", "V345", "V346", "V347", "V348", "V349"],
    );
    const currentDerived = deriveFinancialVariables(
      { V301: 1250, V302: 700, V305: 0, V306: 0, V309: 0, V303: 0, V343: 0 },
      ["V307", "V308", "V320", "V312", "V313", "V314", "V315", "V316", "V317", "V318", "V319", "V325", "V344", "V345", "V346", "V347", "V348", "V349"],
    );

    const previousPeriod: FinancialPeriod = {
      variables: previousDerived.variables,
      durationMonths: 12,
      periodType: "annuelle",
      tftProvided: false,
      structurallyAbsentVariables: previousDerived.assumedAbsentIds,
      derivedVariableIds: previousDerived.derivedIds,
    };
    const currentPeriod: FinancialPeriod = {
      variables: currentDerived.variables,
      durationMonths: 12,
      periodType: "annuelle",
      tftProvided: false,
      structurallyAbsentVariables: currentDerived.assumedAbsentIds,
      derivedVariableIds: currentDerived.derivedIds,
    };

    const indicators = calculateFinancialIndicators(currentPeriod, previousPeriod);
    expect(indicators.IND001.value).toBe(25);
    expect(indicators.IND002.value).toBeCloseTo(37.5, 5);
  });

  it("analyse un CSV français UTF-8 et calcule les mouvements mensuels du compte de résultat", () => {
    const csv = "\uFEFFCompte;Intitulé;Débit période;Crédit période;Débit clôture;Crédit clôture\r\n" +
      "521;Banques;1 500;500;1 000;0\r\n" +
      "601;Achats de marchandises;500;0;500;0\r\n" +
      "701;Ventes de marchandises;0;1 500;0;1 500";
    const bytes = new TextEncoder().encode(csv);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const csvMapping: BalanceColumnMapping = {
      account_number: 0,
      account_label: 1,
      period_debit: 2,
      period_credit: 3,
      closing_debit: 4,
      closing_credit: 5,
    };

    const inspection = inspectBalanceWorkbook(buffer, "csv");
    const sheetName = inspection.sheetNames[0]!;
    const parsed = parseBalanceWorksheet(buffer, { sheetName, headerRow: 0, mapping: csvMapping, fileType: "csv" });
    expect(parsed.lines).toHaveLength(3);

    const aggregation = aggregateMappedBalanceLines(parsed.lines, {
      mapping: csvMapping,
      assignments: { 2: "V120", 3: "V302", 4: "V301" },
      periodType: "periodique",
      periodMonths: 1,
      hasBlockingIssues: false,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.durationMonths).toBe(1);
    expect(aggregation.variables["V120"]).toBe(1000);
    expect(aggregation.variables["V302"]).toBe(500);
    expect(aggregation.variables["V301"]).toBe(1500);

    const assumedAbsent = ["V303", "V305", "V306", "V309"];
    const derived = deriveFinancialVariables(aggregation.variables, assumedAbsent);
    const monthlyPeriod: FinancialPeriod = {
      variables: derived.variables,
      durationMonths: aggregation.durationMonths ?? 1,
      tftProvided: false,
      structurallyAbsentVariables: assumedAbsent,
      derivedVariableIds: derived.derivedIds,
    };
    const indicators = calculateFinancialIndicators(monthlyPeriod, { ...monthlyPeriod, durationMonths: 1 });
    expect(derived.variables["V304"]).toBe(1000);
    expect(derived.variables["V310"]).toBe(1500);
    expect(indicators.IND003.value).toBeCloseTo(1000 / 1500 * 100, 5);
    expect(indicators.IND001.status).toBe("a_verifier");
  });

  it("reconstitue une balance mensuelle SYSCOHADA complète et calcule les indicateurs du mois", () => {
    const rows = [
      ["Compte", "Intitulé", "Ouv Débit", "Ouv Crédit", "Mvt Débit", "Mvt Crédit", "Clot Débit", "Clot Crédit"],
      ["101", "Capital social", 0, 15_000_000, 0, 0, 0, 15_000_000],
      ["106", "Réserves", 0, 2_000_000, 0, 0, 0, 2_000_000],
      ["164", "Emprunts bancaires", 0, 8_000_000, 0, 0, 0, 8_000_000],
      ["211", "Terrains", 5_000_000, 0, 0, 0, 5_000_000, 0],
      ["244", "Matériel et outillage", 10_000_000, 0, 0, 0, 10_000_000, 0],
      ["311", "Marchandises", 8_000_000, 0, 0, 0, 8_000_000, 0],
      ["401", "Fournisseurs", 0, 3_000_000, 3_000_000, 3_658_000, 0, 3_658_000],
      ["411", "Clients", 4_000_000, 0, 7_316_000, 5_500_000, 5_816_000, 0],
      ["421", "Personnel, rémunérations dues", 0, 1_000_000, 900_000, 1_000_000, 0, 1_100_000],
      ["431", "Organismes sociaux", 0, 500_000, 0, 150_000, 0, 650_000],
      ["491", "Dépréciations des comptes clients", 0, 500_000, 0, 0, 0, 500_000],
      ["521", "Banques", 5_000_000, 0, 5_700_000, 4_225_000, 6_475_000, 0],
      ["571", "Caisse", 500_000, 0, 250_000, 200_000, 550_000, 0],
      ["601", "Achats de marchandises", 0, 0, 3_000_000, 0, 3_000_000, 0],
      ["605", "Autres achats", 0, 0, 100_000, 0, 100_000, 0],
      ["622", "Locations", 0, 0, 300_000, 0, 300_000, 0],
      ["631", "Frais bancaires", 0, 0, 25_000, 0, 25_000, 0],
      ["661", "Rémunérations directes", 0, 0, 1_000_000, 0, 1_000_000, 0],
      ["664", "Charges sociales", 0, 0, 150_000, 0, 150_000, 0],
      ["681", "Dotations aux amortissements", 0, 0, 100_000, 0, 100_000, 0],
      ["701", "Ventes de marchandises", 0, 0, 0, 5_250_000, 0, 5_250_000],
      ["706", "Services vendus", 0, 0, 0, 1_200_000, 0, 1_200_000],
      ["2844", "Amortissements du matériel", 0, 3_000_000, 0, 100_000, 0, 3_100_000],
      ["4431", "TVA facturée", 0, 0, 0, 1_116_000, 0, 1_116_000],
      ["4452", "TVA récupérable sur achats", 500_000, 0, 558_000, 0, 1_058_000, 0],
    ];
    const buffer = makeXlsxBuffer(rows);
    const parsed = parseBalanceWorksheet(buffer, {
      sheetName: "Balance",
      headerRow: 0,
      mapping: fullMapping,
      fileType: "xlsx",
    });
    const suggestionByAccount = Object.fromEntries(
      parsed.lines.map((line) => [line.account_number, suggestSyscohadaVariable(line)]),
    );
    expect(suggestionByAccount["106"]?.suggestedVariableId).toBe("V205");
    expect(suggestionByAccount["421"]?.suggestedVariableId).toBe("V220");
    expect(suggestionByAccount["491"]?.suggestedVariableId).toBe("V115");
    expect(suggestionByAccount["2844"]?.suggestedVariableId).toBe("V105");

    const accountAssignments: Record<string, string> = {
      "101": "V201", "106": "V205", "164": "V211", "211": "V102", "244": "V105",
      "311": "V111", "401": "V218", "411": "V115", "421": "V220", "431": "V219",
      "491": "V115", "521": "V120", "571": "V120", "601": "V302", "605": "V314",
      "622": "V317", "631": "V317", "661": "V322", "664": "V322", "681": "V326",
      "701": "V301", "706": "V306", "2844": "V105", "4431": "V219", "4452": "V116",
    };
    const assignments = Object.fromEntries(parsed.lines.map((line) => [line.source_row, accountAssignments[line.account_number]!]));
    const controlResult = validateBalanceControls(parsed.lines, fullMapping, []);
    expect(controlResult.issues.filter((issue) => issue.severity === "bloquant")).toHaveLength(0);

    const aggregation = aggregateMappedBalanceLines(parsed.lines, {
      mapping: fullMapping,
      assignments,
      periodType: "periodique",
      periodMonths: 1,
      hasBlockingIssues: false,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.durationMonths).toBe(1);
    // Les comptes correcteurs (491 et 2844) diminuent les postes d'actif concernés.
    expect(aggregation.variables["V115"]).toBe(5_316_000);
    expect(aggregation.variables["V105"]).toBe(6_900_000);

    const absentVariables = SYSCOHADA_VARIABLES.filter(
      (item) => item.statement !== "TFT" && !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) && aggregation.variables[item.id] === undefined,
    ).map((item) => item.id);
    const derived = deriveFinancialVariables(aggregation.variables, absentVariables);
    const period: FinancialPeriod = {
      variables: derived.variables,
      durationMonths: 1,
      tftProvided: false,
      structurallyAbsentVariables: absentVariables,
      derivedVariableIds: derived.derivedIds,
    };
    const indicators = calculateFinancialIndicators(period);
    const controls = evaluateFinancialControls(period, indicators);

    expect(derived.variables["V310"]).toBe(6_450_000);
    expect(derived.variables["V321"]).toBe(3_025_000);
    expect(derived.variables["V323"]).toBe(1_875_000);
    expect(derived.variables["V342"]).toBe(1_775_000);
    expect(indicators.IND003.value).toBeCloseTo(42.857142857, 5);
    expect(indicators.IND008.value).toBeCloseTo(27.519379845, 5);
    expect(indicators.IND012.value).toBeCloseTo(56.383074567, 5);
    expect(indicators.IND013.value).toBe(14_875_000);
    expect(indicators.IND016.value).toBe(7_850_000);
    expect(indicators.IND017.value).toBe(7_025_000);
    expect(indicators.IND018.value).toBeCloseTo(3.280042918, 5);
    expect(indicators.IND021.value).toBeCloseTo(42.609853529, 5);
    expect(indicators.IND028.status).toBe("non_calculable");
    expect(indicators.IND029.status).toBe("non_calculable");
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("ok");
  });

  it("exige un motif d'exclusion d'au moins 10 caractères et bloque les lignes non affectées", () => {
    const buffer = makeXlsxBuffer([
      ["Compte", "Intitulé", "Mvt Débit", "Mvt Crédit", "Clot Débit", "Clot Crédit"],
      ["60", "Sous-total classe 60", 100, 0, 100, 0],
      ["601", "Achats", 100, 0, 100, 0],
      ["701", "Ventes", 0, 100, 0, 100],
    ]);
    const mapping: BalanceColumnMapping = {
      account_number: 0,
      account_label: 1,
      period_debit: 2,
      period_credit: 3,
      closing_debit: 4,
      closing_credit: 5,
    };
    const parsed = parseBalanceWorksheet(buffer, { sheetName: "Balance", headerRow: 0, mapping });

    const shortReason = aggregateMappedBalanceLines(parsed.lines, {
      mapping,
      assignments: { 3: "V302", 4: "V301" },
      excludedSourceRows: [2],
      exclusionReasons: { 2: "doublon" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(shortReason.readyToCalculate).toBe(false);
    expect(shortReason.issues.some((message) => message.includes("motif d'exclusion"))).toBe(true);

    const validExclusion = aggregateMappedBalanceLines(parsed.lines, {
      mapping,
      assignments: { 3: "V302", 4: "V301" },
      excludedSourceRows: [2],
      exclusionReasons: { 2: "Ligne de regroupement déjà ventilée dans 601" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(validExclusion.readyToCalculate).toBe(true);
    expect(validExclusion.excludedRows).toEqual([2]);
    expect(validExclusion.variables["V302"]).toBe(100);
    expect(validExclusion.variables["V301"]).toBe(100);

    const unmapped = aggregateMappedBalanceLines(parsed.lines, {
      mapping,
      assignments: { 3: "V302" },
      excludedSourceRows: [2],
      exclusionReasons: { 2: "Ligne de regroupement déjà ventilée dans 601" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(unmapped.readyToCalculate).toBe(false);
    expect(unmapped.unmappedRows).toEqual([4]);
  });
});

describe("Cloisonnement serveur / navigateur des secrets Supabase", () => {
  it("conserve SUPABASE_SERVICE_ROLE_KEY strictement côté serveur et sans import statique client", () => {
    const serverClientSource = readFileSync(resolve(process.cwd(), "src/integrations/supabase/client.server.ts"), "utf8");
    const balanceFnSource = readFileSync(resolve(process.cwd(), "src/lib/accounting/balance-import.functions.ts"), "utf8");
    const authMiddlewareSource = readFileSync(resolve(process.cwd(), "src/integrations/supabase/auth-middleware.ts"), "utf8");
    const cloudEnvSource = readFileSync(resolve(process.cwd(), "config/cloud-env.ts"), "utf8");

    expect(serverClientSource).toContain("process.env['SUPABASE_SERVICE_ROLE_KEY']");
    expect(serverClientSource).not.toContain("VITE_SUPABASE_SERVICE_ROLE_KEY");
    expect(cloudEnvSource).not.toContain("SERVICE_ROLE");
    expect(authMiddlewareSource).not.toContain("SERVICE_ROLE");

    expect(balanceFnSource).not.toMatch(/^import .*client\.server/m);
    expect(balanceFnSource).toContain('await import("@/integrations/supabase/client.server")');
    expect(balanceFnSource).toContain(".middleware([clientAuth, requireSupabaseAuth])");
    expect(balanceFnSource).toContain('.eq("company_id", visibleImport.company_id)');
    expect(balanceFnSource).toContain('.in("status", ["brouillon", "analyse"])');
    expect(balanceFnSource).toContain('.eq("status", "brouillon")');
  });
});
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import {
  countInclusiveMonths,
  inspectBalanceWorkbook,
  parseBalanceWorksheet,
  type BalanceColumnMapping,
} from "./balance-workbook";
import { validateBalanceControls } from "./balance-validation";
import {
  aggregateMappedBalanceLines,
  deriveFinancialVariables,
  suggestSyscohadaVariable,
  SYSCOHADA_VARIABLES,
} from "./syscohada-mapping";
import {
  calculateFinancialIndicators,
  DERIVED_FINANCIAL_VARIABLE_IDS,
  FINANCIAL_ENGINE_VERSION,
  type FinancialPeriod,
} from "./financial-engine";
import { evaluateFinancialControls } from "./financial-controls";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics } from "./financial-insights";

const fullMapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  opening_debit: 2,
  opening_credit: 3,
  period_debit: 4,
  period_credit: 5,
  closing_debit: 6,
  closing_credit: 7,
};

function makeXlsxBuffer(rows: unknown[][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Balance");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

describe("Pipeline complet d'import et d'analyse financière FISFIN", () => {
  it("traite une balance Excel mensuelle périodique équilibrée de bout en bout jusqu'aux indicateurs, contrôles et alertes", () => {
    const rows = [
      ["Compte", "Intitulé", "Ouv Débit", "Ouv Crédit", "Mvt Débit", "Mvt Crédit", "Clot Débit", "Clot Crédit"],
      ["101", "Capital social", 0, 1000, 0, 0, 0, 1000],
      ["521", "Banques", 1000, 0, 2500, 1500, 2000, 0],
      ["601", "Achats de marchandises", 0, 0, 1500, 0, 1500, 0],
      ["701", "Ventes de marchandises", 0, 0, 0, 2500, 0, 2500],
    ];
    const buffer = makeXlsxBuffer(rows);
    const inspection = inspectBalanceWorkbook(buffer, "xlsx");
    expect(inspection.sheetNames).toEqual(["Balance"]);

    const parsed = parseBalanceWorksheet(buffer, {
      sheetName: "Balance",
      headerRow: 0,
      mapping: fullMapping,
      fileType: "xlsx",
    });
    expect(parsed.lines).toHaveLength(4);
    expect(parsed.issues.filter((issue) => issue.severity === "bloquant")).toHaveLength(0);

    const controlResult = validateBalanceControls(parsed.lines, fullMapping, []);
    expect(controlResult.issues.filter((issue) => issue.severity === "bloquant")).toHaveLength(0);

    const assignments: Record<number, string> = {};
    for (const line of parsed.lines) {
      const suggestion = suggestSyscohadaVariable(line);
      expect(suggestion.suggestedVariableId).toBeTruthy();
      assignments[line.source_row] = suggestion.suggestedVariableId!;
    }

    const duration = countInclusiveMonths("2026-03-01", "2026-03-31");
    expect(duration).toBe(1);

    const aggregation = aggregateMappedBalanceLines(parsed.lines, {
      mapping: fullMapping,
      assignments,
      excludedSourceRows: [],
      exclusionReasons: {},
      periodType: "periodique",
      periodMonths: duration!,
      hasBlockingIssues: false,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.variables["V201"]).toBe(1000);
    expect(aggregation.variables["V120"]).toBe(2000);
    expect(aggregation.variables["V302"]).toBe(1500);
    expect(aggregation.variables["V301"]).toBe(2500);

    const absentVariables = SYSCOHADA_VARIABLES.filter(
      (item) =>
        item.statement !== "TFT" &&
        !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) &&
        aggregation.variables[item.id] === undefined,
    ).map((item) => item.id);

    const derived = deriveFinancialVariables(aggregation.variables, absentVariables);
    expect(derived.variables["V304"]).toBe(1000);
    expect(derived.variables["V310"]).toBe(2500);
    expect(derived.variables["V342"]).toBe(1000);
    expect(derived.variables["V207"]).toBe(1000);
    expect(derived.variables["V123"]).toBe(2000);
    expect(derived.variables["V226"]).toBe(2000);

    const period: FinancialPeriod = {
      variables: derived.variables,
      durationMonths: aggregation.durationMonths ?? 12,
      tftProvided: false,
      structurallyAbsentVariables: absentVariables,
      derivedVariableIds: derived.derivedIds,
    };

    const indicators = calculateFinancialIndicators(period);
    expect(FINANCIAL_ENGINE_VERSION).toBe("1.9.1");
    expect(indicators.IND003.value).toBe(40);
    expect(indicators.IND008.value).toBe(40);
    expect(indicators.IND012.value).toBe(100);
    expect(indicators.IND017.value).toBe(2000);
    expect(indicators.IND028.status).toBe("non_calculable");

    const controls = evaluateFinancialControls(period, indicators);
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("ok");
    const diagnostics = evaluateFinancialDiagnostics(period, undefined, indicators, undefined);
    const alerts = evaluateFinancialAlerts(period, undefined, indicators, diagnostics);
    expect(Array.isArray(diagnostics)).toBe(true);
    expect(Array.isArray(alerts)).toBe(true);
  });

  it("reconstitue la comparaison N-1 en conservant les derivedIds du snapshot précédent", () => {
    const previousDerived = deriveFinancialVariables(
      { V301: 1000, V302: 600, V305: 0, V306: 0, V309: 0, V303: 0, V343: 0 },
      ["V307", "V308", "V320", "V312", "V313", "V314", "V315", "V316", "V317", "V318", "V319", "V325", "V344", "V345", "V346", "V347", "V348", "V349"],
    );
    const currentDerived = deriveFinancialVariables(
      { V301: 1250, V302: 700, V305: 0, V306: 0, V309: 0, V303: 0, V343: 0 },
      ["V307", "V308", "V320", "V312", "V313", "V314", "V315", "V316", "V317", "V318", "V319", "V325", "V344", "V345", "V346", "V347", "V348", "V349"],
    );

    const previousPeriod: FinancialPeriod = {
      variables: previousDerived.variables,
      durationMonths: 12,
      periodType: "annuelle",
      tftProvided: false,
      structurallyAbsentVariables: previousDerived.assumedAbsentIds,
      derivedVariableIds: previousDerived.derivedIds,
    };
    const currentPeriod: FinancialPeriod = {
      variables: currentDerived.variables,
      durationMonths: 12,
      periodType: "annuelle",
      tftProvided: false,
      structurallyAbsentVariables: currentDerived.assumedAbsentIds,
      derivedVariableIds: currentDerived.derivedIds,
    };

    const indicators = calculateFinancialIndicators(currentPeriod, previousPeriod);
    expect(indicators.IND001.value).toBe(25);
    expect(indicators.IND002.value).toBeCloseTo(37.5, 5);
  });

  it("analyse un CSV français UTF-8 et calcule les mouvements mensuels du compte de résultat", () => {
    const csv = "\uFEFFCompte;Intitulé;Débit période;Crédit période;Débit clôture;Crédit clôture\r\n" +
      "521;Banques;1 500;500;1 000;0\r\n" +
      "601;Achats de marchandises;500;0;500;0\r\n" +
      "701;Ventes de marchandises;0;1 500;0;1 500";
    const bytes = new TextEncoder().encode(csv);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const csvMapping: BalanceColumnMapping = {
      account_number: 0,
      account_label: 1,
      period_debit: 2,
      period_credit: 3,
      closing_debit: 4,
      closing_credit: 5,
    };

    const inspection = inspectBalanceWorkbook(buffer, "csv");
    const sheetName = inspection.sheetNames[0]!;
    const parsed = parseBalanceWorksheet(buffer, { sheetName, headerRow: 0, mapping: csvMapping, fileType: "csv" });
    expect(parsed.lines).toHaveLength(3);

    const aggregation = aggregateMappedBalanceLines(parsed.lines, {
      mapping: csvMapping,
      assignments: { 2: "V120", 3: "V302", 4: "V301" },
      periodType: "periodique",
      periodMonths: 1,
      hasBlockingIssues: false,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.durationMonths).toBe(1);
    expect(aggregation.variables["V120"]).toBe(1000);
    expect(aggregation.variables["V302"]).toBe(500);
    expect(aggregation.variables["V301"]).toBe(1500);

    const assumedAbsent = ["V303", "V305", "V306", "V309"];
    const derived = deriveFinancialVariables(aggregation.variables, assumedAbsent);
    const monthlyPeriod: FinancialPeriod = {
      variables: derived.variables,
      durationMonths: aggregation.durationMonths ?? 1,
      tftProvided: false,
      structurallyAbsentVariables: assumedAbsent,
      derivedVariableIds: derived.derivedIds,
    };
    const indicators = calculateFinancialIndicators(monthlyPeriod, { ...monthlyPeriod, durationMonths: 1 });
    expect(derived.variables["V304"]).toBe(1000);
    expect(derived.variables["V310"]).toBe(1500);
    expect(indicators.IND003.value).toBeCloseTo(1000 / 1500 * 100, 5);
    expect(indicators.IND001.status).toBe("a_verifier");
  });

  it("reconstitue une balance mensuelle SYSCOHADA complète et calcule les indicateurs du mois", () => {
    const rows = [
      ["Compte", "Intitulé", "Ouv Débit", "Ouv Crédit", "Mvt Débit", "Mvt Crédit", "Clot Débit", "Clot Crédit"],
      ["101", "Capital social", 0, 15_000_000, 0, 0, 0, 15_000_000],
      ["106", "Réserves", 0, 2_000_000, 0, 0, 0, 2_000_000],
      ["164", "Emprunts bancaires", 0, 8_000_000, 0, 0, 0, 8_000_000],
      ["211", "Terrains", 5_000_000, 0, 0, 0, 5_000_000, 0],
      ["244", "Matériel et outillage", 10_000_000, 0, 0, 0, 10_000_000, 0],
      ["311", "Marchandises", 8_000_000, 0, 0, 0, 8_000_000, 0],
      ["401", "Fournisseurs", 0, 3_000_000, 3_000_000, 3_658_000, 0, 3_658_000],
      ["411", "Clients", 4_000_000, 0, 7_316_000, 5_500_000, 5_816_000, 0],
      ["421", "Personnel, rémunérations dues", 0, 1_000_000, 900_000, 1_000_000, 0, 1_100_000],
      ["431", "Organismes sociaux", 0, 500_000, 0, 150_000, 0, 650_000],
      ["491", "Dépréciations des comptes clients", 0, 500_000, 0, 0, 0, 500_000],
      ["521", "Banques", 5_000_000, 0, 5_700_000, 4_225_000, 6_475_000, 0],
      ["571", "Caisse", 500_000, 0, 250_000, 200_000, 550_000, 0],
      ["601", "Achats de marchandises", 0, 0, 3_000_000, 0, 3_000_000, 0],
      ["605", "Autres achats", 0, 0, 100_000, 0, 100_000, 0],
      ["622", "Locations", 0, 0, 300_000, 0, 300_000, 0],
      ["631", "Frais bancaires", 0, 0, 25_000, 0, 25_000, 0],
      ["661", "Rémunérations directes", 0, 0, 1_000_000, 0, 1_000_000, 0],
      ["664", "Charges sociales", 0, 0, 150_000, 0, 150_000, 0],
      ["681", "Dotations aux amortissements", 0, 0, 100_000, 0, 100_000, 0],
      ["701", "Ventes de marchandises", 0, 0, 0, 5_250_000, 0, 5_250_000],
      ["706", "Services vendus", 0, 0, 0, 1_200_000, 0, 1_200_000],
      ["2844", "Amortissements du matériel", 0, 3_000_000, 0, 100_000, 0, 3_100_000],
      ["4431", "TVA facturée", 0, 0, 0, 1_116_000, 0, 1_116_000],
      ["4452", "TVA récupérable sur achats", 500_000, 0, 558_000, 0, 1_058_000, 0],
    ];
    const buffer = makeXlsxBuffer(rows);
    const parsed = parseBalanceWorksheet(buffer, {
      sheetName: "Balance",
      headerRow: 0,
      mapping: fullMapping,
      fileType: "xlsx",
    });
    const suggestionByAccount = Object.fromEntries(
      parsed.lines.map((line) => [line.account_number, suggestSyscohadaVariable(line)]),
    );
    expect(suggestionByAccount["106"]?.suggestedVariableId).toBe("V205");
    expect(suggestionByAccount["421"]?.suggestedVariableId).toBe("V220");
    expect(suggestionByAccount["491"]?.suggestedVariableId).toBe("V115");
    expect(suggestionByAccount["2844"]?.suggestedVariableId).toBe("V105");

    const accountAssignments: Record<string, string> = {
      "101": "V201", "106": "V205", "164": "V211", "211": "V102", "244": "V105",
      "311": "V111", "401": "V218", "411": "V115", "421": "V220", "431": "V219",
      "491": "V115", "521": "V120", "571": "V120", "601": "V302", "605": "V314",
      "622": "V317", "631": "V317", "661": "V322", "664": "V322", "681": "V326",
      "701": "V301", "706": "V306", "2844": "V105", "4431": "V219", "4452": "V116",
    };
    const assignments = Object.fromEntries(parsed.lines.map((line) => [line.source_row, accountAssignments[line.account_number]!]));
    const controlResult = validateBalanceControls(parsed.lines, fullMapping, []);
    expect(controlResult.issues.filter((issue) => issue.severity === "bloquant")).toHaveLength(0);

    const aggregation = aggregateMappedBalanceLines(parsed.lines, {
      mapping: fullMapping,
      assignments,
      periodType: "periodique",
      periodMonths: 1,
      hasBlockingIssues: false,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.durationMonths).toBe(1);
    // Les comptes correcteurs (491 et 2844) diminuent les postes d'actif concernés.
    expect(aggregation.variables["V115"]).toBe(5_316_000);
    expect(aggregation.variables["V105"]).toBe(6_900_000);

    const absentVariables = SYSCOHADA_VARIABLES.filter(
      (item) => item.statement !== "TFT" && !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) && aggregation.variables[item.id] === undefined,
    ).map((item) => item.id);
    const derived = deriveFinancialVariables(aggregation.variables, absentVariables);
    const period: FinancialPeriod = {
      variables: derived.variables,
      durationMonths: 1,
      tftProvided: false,
      structurallyAbsentVariables: absentVariables,
      derivedVariableIds: derived.derivedIds,
    };
    const indicators = calculateFinancialIndicators(period);
    const controls = evaluateFinancialControls(period, indicators);

    expect(derived.variables["V310"]).toBe(6_450_000);
    expect(derived.variables["V321"]).toBe(3_025_000);
    expect(derived.variables["V323"]).toBe(1_875_000);
    expect(derived.variables["V342"]).toBe(1_775_000);
    expect(indicators.IND003.value).toBeCloseTo(42.857142857, 5);
    expect(indicators.IND008.value).toBeCloseTo(27.519379845, 5);
    expect(indicators.IND012.value).toBeCloseTo(56.383074567, 5);
    expect(indicators.IND013.value).toBe(14_875_000);
    expect(indicators.IND016.value).toBe(7_850_000);
    expect(indicators.IND017.value).toBe(7_025_000);
    expect(indicators.IND018.value).toBeCloseTo(3.280042918, 5);
    expect(indicators.IND021.value).toBeCloseTo(42.609853529, 5);
    expect(indicators.IND028.status).toBe("non_calculable");
    expect(indicators.IND029.status).toBe("non_calculable");
    expect(controls.find((item) => item.id === "CTRL001")?.status).toBe("ok");
  });

  it("exige un motif d'exclusion d'au moins 10 caractères et bloque les lignes non affectées", () => {
    const buffer = makeXlsxBuffer([
      ["Compte", "Intitulé", "Mvt Débit", "Mvt Crédit", "Clot Débit", "Clot Crédit"],
      ["60", "Sous-total classe 60", 100, 0, 100, 0],
      ["601", "Achats", 100, 0, 100, 0],
      ["701", "Ventes", 0, 100, 0, 100],
    ]);
    const mapping: BalanceColumnMapping = {
      account_number: 0,
      account_label: 1,
      period_debit: 2,
      period_credit: 3,
      closing_debit: 4,
      closing_credit: 5,
    };
    const parsed = parseBalanceWorksheet(buffer, { sheetName: "Balance", headerRow: 0, mapping });

    const shortReason = aggregateMappedBalanceLines(parsed.lines, {
      mapping,
      assignments: { 3: "V302", 4: "V301" },
      excludedSourceRows: [2],
      exclusionReasons: { 2: "doublon" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(shortReason.readyToCalculate).toBe(false);
    expect(shortReason.issues.some((message) => message.includes("motif d'exclusion"))).toBe(true);

    const validExclusion = aggregateMappedBalanceLines(parsed.lines, {
      mapping,
      assignments: { 3: "V302", 4: "V301" },
      excludedSourceRows: [2],
      exclusionReasons: { 2: "Ligne de regroupement déjà ventilée dans 601" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(validExclusion.readyToCalculate).toBe(true);
    expect(validExclusion.excludedRows).toEqual([2]);
    expect(validExclusion.variables["V302"]).toBe(100);
    expect(validExclusion.variables["V301"]).toBe(100);

    const unmapped = aggregateMappedBalanceLines(parsed.lines, {
      mapping,
      assignments: { 3: "V302" },
      excludedSourceRows: [2],
      exclusionReasons: { 2: "Ligne de regroupement déjà ventilée dans 601" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(unmapped.readyToCalculate).toBe(false);
    expect(unmapped.unmappedRows).toEqual([4]);
  });
});

describe("Cloisonnement serveur / navigateur des secrets Supabase", () => {
  it("conserve SUPABASE_SERVICE_ROLE_KEY strictement côté serveur et sans import statique client", () => {
    const serverClientSource = readFileSync(resolve(process.cwd(), "src/integrations/supabase/client.server.ts"), "utf8");
    const balanceFnSource = readFileSync(resolve(process.cwd(), "src/lib/accounting/balance-import.functions.ts"), "utf8");
    const authMiddlewareSource = readFileSync(resolve(process.cwd(), "src/integrations/supabase/auth-middleware.ts"), "utf8");
    const cloudEnvSource = readFileSync(resolve(process.cwd(), "config/cloud-env.ts"), "utf8");

    expect(serverClientSource).toContain("process.env['SUPABASE_SERVICE_ROLE_KEY']");
    expect(serverClientSource).not.toContain("VITE_SUPABASE_SERVICE_ROLE_KEY");
    expect(cloudEnvSource).not.toContain("SERVICE_ROLE");
    expect(authMiddlewareSource).not.toContain("SERVICE_ROLE");

    expect(balanceFnSource).not.toMatch(/^import .*client\.server/m);
    expect(balanceFnSource).toContain('await import("@/integrations/supabase/client.server")');
    expect(balanceFnSource).toContain(".middleware([clientAuth, requireSupabaseAuth])");
    expect(balanceFnSource).toContain('.eq("company_id", visibleImport.company_id)');
    expect(balanceFnSource).toContain('.in("status", ["brouillon", "analyse"])');
    expect(balanceFnSource).toContain('.eq("status", "brouillon")');
  });
});
