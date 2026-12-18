import { describe, expect, it } from "vitest";
import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";
import { calculateFinancialIndicators, DERIVED_FINANCIAL_VARIABLE_IDS, type FinancialPeriod } from "./financial-engine";
import { evaluateFinancialControls } from "./financial-controls";
import { aggregateMappedBalanceLines, deriveFinancialVariables, SYSCOHADA_VARIABLES } from "./syscohada-mapping";

type FixtureRow = [
  account: string,
  label: string,
  openingDebit: number,
  openingCredit: number,
  periodDebit: number,
  periodCredit: number,
  closingDebit: number,
  closingCredit: number,
  variableId: string,
];

const fixture: FixtureRow[] = [
  ["101", "Capital social", 0, 50_000_000, 0, 0, 0, 50_000_000, "V201"],
  ["111", "Réserve légale", 0, 8_000_000, 0, 0, 0, 8_000_000, "V205"],
  ["121", "Report à nouveau créditeur", 0, 3_500_000, 0, 0, 0, 3_500_000, "V206"],
  ["161", "Emprunts bancaires", 0, 18_000_000, 0, 0, 0, 18_000_000, "V211"],
  ["231", "Bâtiments", 20_000_000, 0, 0, 0, 20_000_000, 0, "V103"],
  ["241", "Matériel et outillage industriel", 10_000_000, 0, 0, 0, 10_000_000, 0, "V105"],
  ["244", "Matériel et mobilier", 2_000_000, 0, 0, 0, 2_000_000, 0, "V105"],
  ["245", "Matériel de transport", 3_000_000, 0, 0, 0, 3_000_000, 0, "V106"],
  ["2831", "Amortissements bâtiments", 0, 2_000_000, 0, 800_000, 0, 2_800_000, "V103"],
  ["2841", "Amortissements matériel industriel", 0, 300_000, 0, 300_000, 0, 600_000, "V105"],
  ["2844", "Amortissements matériel et mobilier", 0, 200_000, 0, 100_000, 0, 300_000, "V105"],
  ["2845", "Amortissements matériel de transport", 0, 500_000, 0, 300_000, 0, 800_000, "V106"],
  ["311", "Stocks de marchandises", 8_000_000, 0, 0, 18_000_000, 0, 10_000_000, "V111"],
  ["321", "Matières premières", 4_000_000, 0, 0, 0, 4_000_000, 0, "V112"],
  ["401", "Fournisseurs", 0, 9_000_000, 20_000_000, 29_000_000, 0, 18_000_000, "V218"],
  ["411", "Clients", 18_000_000, 0, 38_000_000, 25_000_000, 31_000_000, 0, "V115"],
  ["421", "Personnel rémunérations dues", 0, 0, 0, 6_000_000, 0, 6_000_000, "V220"],
  ["431", "Organismes sociaux", 0, 1_000_000, 0, 1_000_000, 0, 2_000_000, "V219"],
  ["4431", "TVA facturée", 0, 0, 0, 2_000_000, 0, 2_000_000, "V219"],
  ["4441", "TVA due", 0, 500_000, 500_000, 0, 0, 0, "V219"],
  ["4452", "TVA récupérable sur achats", 0, 0, 1_500_000, 0, 1_500_000, 0, "V116"],
  ["521", "Banque", 27_000_000, 0, 40_200_000, 28_500_000, 38_700_000, 0, "V120"],
  ["571", "Caisse", 1_000_000, 0, 0, 0, 1_000_000, 0, "V120"],
  ["601", "Achats de marchandises", 0, 0, 30_000_000, 0, 30_000_000, 0, "V302"],
  ["602", "Achats de matières premières", 0, 0, 4_000_000, 0, 4_000_000, 0, "V312"],
  ["6031", "Variation de stocks de marchandises", 0, 0, 18_000_000, 0, 18_000_000, 0, "V303"],
  ["622", "Locations et charges locatives", 0, 0, 2_000_000, 0, 2_000_000, 0, "V317"],
  ["625", "Primes d'assurance", 0, 0, 500_000, 0, 500_000, 0, "V317"],
  ["631", "Frais bancaires", 0, 0, 200_000, 0, 200_000, 0, "V317"],
  ["641", "Rémunérations du personnel", 0, 0, 6_000_000, 0, 6_000_000, 0, "V322"],
  ["645", "Charges sociales", 0, 0, 1_000_000, 0, 1_000_000, 0, "V322"],
  ["671", "Intérêts des emprunts", 0, 0, 800_000, 0, 800_000, 0, "V331"],
  ["681", "Dotations aux amortissements", 0, 0, 1_500_000, 0, 1_500_000, 0, "V326"],
  ["701", "Ventes de marchandises", 0, 0, 0, 50_000_000, 0, 50_000_000, "V301"],
  ["706", "Services vendus", 0, 0, 0, 3_000_000, 0, 3_000_000, "V306"],
  ["758", "Produits divers", 0, 0, 0, 200_000, 0, 200_000, "V320"],
];

function toLine(row: FixtureRow, index: number): BalanceLineDraft {
  const [account, label, openingDebit, openingCredit, periodDebit, periodCredit, closingDebit, closingCredit] = row;
  return {
    source_row: index + 2,
    account_number: account,
    account_number_raw: account,
    account_label: label,
    opening_debit: openingDebit,
    opening_credit: openingCredit,
    period_debit: periodDebit,
    period_credit: periodCredit,
    closing_debit: closingDebit,
    closing_credit: closingCredit,
    raw: {},
  };
}

const mapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  opening_debit: 3,
  opening_credit: 4,
  period_debit: 5,
  period_credit: 6,
  closing_debit: 7,
  closing_credit: 8,
};

describe("Régression intégrée — balance de référence FISFIN 2026", () => {
  it("reconstruit les états SYSCOHADA, calcule les indicateurs et signale le stock créditeur", () => {
    const lines = fixture.map(toLine);
    const assignments = Object.fromEntries(fixture.map((row, index) => [index + 2, row[8]]));
    const mappedVariableIds = new Set(fixture.map((row) => row[8]));
    const absentIds = SYSCOHADA_VARIABLES
      .filter((definition) => !mappedVariableIds.has(definition.id) && !DERIVED_FINANCIAL_VARIABLE_IDS.has(definition.id))
      .map((definition) => definition.id);

    const aggregation = aggregateMappedBalanceLines(lines, {
      mapping,
      assignments,
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.issues).toEqual([]);
    expect(aggregation.openingBalancesComplete).toBe(true);

    const derived = deriveFinancialVariables(
      aggregation.variables,
      absentIds,
      aggregation.incompleteCafAdjustmentIds,
    );
    const period: FinancialPeriod = {
      variables: derived.variables,
      assumedAbsentIds: derived.assumedAbsentIds,
      derivedVariableIds: derived.derivedIds,
      structurallyAbsentVariables: absentIds,
      openingVariables: aggregation.openingVariables,
      openingBalancesComplete: aggregation.openingBalancesComplete,
      durationMonths: aggregation.durationMonths ?? 12,
      tftProvided: false,
    };
    const indicators = calculateFinancialIndicators(period);
    const controls = evaluateFinancialControls(period, indicators);

    expect(derived.variables["V320"]).toBe(200_000);
    expect(derived.variables["V304"]).toBe(2_000_000);
    expect(derived.variables["V310"]).toBe(53_000_000);
    expect(derived.variables["V321"]).toBe(-1_500_000);
    expect(derived.variables["V323"]).toBe(-8_500_000);
    expect(derived.variables["V342"]).toBe(-10_800_000);
    expect(derived.variables["V401"]).toBe(-9_300_000);
    expect(derived.variables["V123"]).toBe(96_700_000);
    expect(derived.variables["V226"]).toBe(96_700_000);

    expect(indicators.IND013.value).toBe(38_200_000);
    expect(indicators.IND014.value).toBe(-1_500_000);
    expect(indicators.IND017.value).toBe(39_700_000);
    expect(indicators.IND023.status).toBe("non_calculable");
    expect(indicators.IND024.value).toBeCloseTo(166.415094, 4);
    expect(indicators.IND025.value).toBeCloseTo(142.941176, 4);
    expect(indicators.IND026.status).toBe("non_calculable");
    expect(indicators.IND027.status).toBe("non_calculable");
    expect(indicators.IND014.status).toBe("a_verifier");
    expect(indicators.IND018.status).toBe("a_verifier");

    expect(controls.find((control) => control.id === "CTRL023")?.status).toBe("ok");
    expect(controls.find((control) => control.id === "CTRL036")?.status).toBe("ecart");
    expect(controls.find((control) => control.id === "CTRL037")?.status).toBe("ok");
  });
});
