import { describe, expect, it } from "vitest";
import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";
import { aggregateMappedBalanceLines, suggestSyscohadaVariable } from "./syscohada-mapping";

function line(
  sourceRow: number,
  accountNumber: string,
  accountLabel: string,
  values: Partial<BalanceLineDraft> = {},
): BalanceLineDraft {
  return {
    source_row: sourceRow,
    account_number: accountNumber,
    account_number_raw: accountNumber,
    account_label: accountLabel,
    opening_debit: null,
    opening_credit: null,
    period_debit: null,
    period_credit: null,
    closing_debit: null,
    closing_credit: null,
    raw: {},
    ...values,
  };
}

const closingMapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  closing_debit: 2,
  closing_credit: 3,
};

describe("SYSCOHADA account mapping", () => {
  it("propose un mapping exact sur un libellé du référentiel sans l'appliquer automatiquement", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "411", "Clients"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V115");
  });

  it("ne force pas de correspondance pour un libellé inconnu", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "471", "Compte d'attente divers"));
    expect(suggestion.status).toBe("aucune");
    expect(suggestion.suggestedVariableId).toBeNull();
  });

  it("agrège les soldes débiteurs et créditeurs selon la nature SYSCOHADA", () => {
    const lines = [
      line(2, "411", "Clients", { closing_debit: 100, closing_credit: null }),
      line(3, "401", "Fournisseurs", { closing_debit: null, closing_credit: 50 }),
    ];
    const result = aggregateMappedBalanceLines(lines, {
      mapping: closingMapping,
      assignments: { 2: "V115", 3: "V218" },
      periodType: "annuelle",
    });
    expect(result.variables.V115).toBe(100);
    expect(result.variables.V218).toBe(50);
    expect(result.readyToCalculate).toBe(true);
    expect(result.durationMonths).toBe(12);
    expect(result.tftProvided).toBe(false);
  });

  it("conserve le signe des comptes créditeurs ou débiteurs selon le signe", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "12", "Report à nouveau", { closing_debit: 50, closing_credit: 40 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V206" },
      periodType: "annuelle",
    });
    expect(result.variables.V206).toBe(-10);
  });

  it("ne considère jamais les lignes non affectées comme zéro", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients", { closing_debit: 100 }),
    ], { mapping: closingMapping, assignments: {}, periodType: "annuelle" });
    expect(result.unmappedRows).toEqual([2]);
    expect(result.readyToCalculate).toBe(false);
    expect(result.variables.V115).toBeUndefined();
  });

  it("n'autorise pas l'affectation d'un sous-total calculé à partir des comptes", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "41", "Total clients", { closing_debit: 100 }),
    ], { mapping: closingMapping, assignments: { 2: "V117" }, periodType: "annuelle" });
    expect(result.issues[0]).toContain("non importable");
    expect(result.readyToCalculate).toBe(false);
  });

  it("refuse de calculer un compte de résultat annuel à partir d'un seul mois isolé", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "701", "Ventes de marchandises", { period_credit: 100 }),
    ], {
      mapping: { ...closingMapping, period_debit: 4, period_credit: 5 },
      assignments: { 2: "V301" },
      periodType: "periodique",
    });
    expect(result.issues[0]).toContain("mouvement mensuel isolé");
    expect(result.readyToCalculate).toBe(false);
  });

  it("exige le nombre de mois pour une balance cumulée", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients", { closing_debit: 100 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V115" },
      periodType: "cumulee",
    });
    expect(result.durationMonths).toBeNull();
    expect(result.readyToCalculate).toBe(false);
  });

  it("bloque une ligne sans aucun montant au lieu de l'agréger à zéro", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients"),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V115" },
      periodType: "annuelle",
    });
    expect(result.issues[0]).toContain("aucun montant");
    expect(result.readyToCalculate).toBe(false);
  });

  it("n'inclut pas les lignes explicitement exclues dans l'agrégation", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients", { closing_debit: 100 }),
      line(3, "41", "Total clients", { closing_debit: 100 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V115" },
      excludedSourceRows: [3],
      periodType: "annuelle",
    });
    expect(result.variables.V115).toBe(100);
    expect(result.excludedRows).toEqual([3]);
    expect(result.readyToCalculate).toBe(true);
  });
});
