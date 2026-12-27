import { describe, expect, it } from "vitest";
import { SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { consolidateMonthlyFinancialSources } from "@/lib/accounting/monthly-consolidation";

const absentExceptSales = SYSCOHADA_VARIABLES
  .filter((item) => item.id !== "V301")
  .map((item) => item.id);

function month(
  periodStart: string,
  periodEnd: string,
  variables: Record<string, number>,
  overrides: Partial<{
    openingVariables: Record<string, number>;
    openingBalancesComplete: boolean;
    assumedAbsentIds: string[];
    ready: boolean;
    sourceIssues: string[];
  }> = {},
) {
  return {
    periodStart,
    periodEnd,
    variables,
    openingVariables: overrides.openingVariables ?? {},
    openingBalancesComplete: overrides.openingBalancesComplete ?? true,
    assumedAbsentIds: overrides.assumedAbsentIds ?? absentExceptSales,
    ...(overrides.ready === undefined ? {} : { ready: overrides.ready }),
    ...(overrides.sourceIssues ? { sourceIssues: overrides.sourceIssues } : {}),
  };
}

describe("consolidateMonthlyFinancialSources — résultat mensuel et résultat YTD du bilan", () => {
  it("garde le compte de résultat du mois et calcule le résultat cumulé dans les capitaux propres", () => {
    const result = consolidateMonthlyFinancialSources([
      month("2026-01-01", "2026-01-31", { V301: 100, V201: 120 }, { openingVariables: { V201: 100 } }),
      month("2026-02-01", "2026-02-28", { V301: 200, V201: 140 }, { openingVariables: { V201: 120 } }),
    ], "2026-01-01", "2026-02-28");

    expect(result.variables.V301).toBe(200);
    expect(result.variables.V342).toBe(200);
    expect(result.variables.V207).toBe(300);
    expect(result.yearToDateNetIncome).toBe(300);
    expect(result.variables.V201).toBe(140);
    expect(result.openingVariables.V201).toBe(120);
    expect(result.durationMonths).toBe(1);
    expect(result.complete).toBe(true);
  });

  it("conserve le résultat mensuel mais bloque le bilan YTD si un mois précédent manque", () => {
    const result = consolidateMonthlyFinancialSources([
      month("2026-03-01", "2026-03-31", { V301: 300, V201: 150 }),
    ], "2026-01-01", "2026-03-31");

    expect(result.variables.V301).toBe(300);
    expect(result.variables.V342).toBe(300);
    expect(result.variables.V207).toBeUndefined();
    expect(result.yearToDateNetIncome).toBeNull();
    expect(result.durationMonths).toBe(1);
    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("2026-01"))).toBe(true);
    expect(result.issues.some((issue) => issue.includes("2026-02"))).toBe(true);
  });

  it("ignore les imports ultérieurs invalides lorsque l'analyse vise un mois antérieur", () => {
    const result = consolidateMonthlyFinancialSources([
      month("2026-01-01", "2026-01-31", { V301: 100, V201: 120 }),
      month("2026-02-01", "2026-02-28", { V301: 200, V201: 140 }, {
        openingBalancesComplete: false,
        ready: false,
        sourceIssues: ["Import de février encore en cours de contrôle."],
      }),
    ], "2026-01-01", "2026-01-31");

    expect(result.complete).toBe(true);
    expect(result.variables.V301).toBe(100);
    expect(result.variables.V342).toBe(100);
    expect(result.variables.V207).toBe(100);
    expect(result.issues).toEqual([]);
    expect(result.durationMonths).toBe(1);
  });

  it("ne cumule pas les ventes et charges du mois précédent dans le compte de résultat sélectionné", () => {
    const result = consolidateMonthlyFinancialSources([
      month("2026-07-01", "2026-07-31", { V301: 100, V302: 300, V201: 450 }),
      month("2026-08-01", "2026-08-31", { V301: 100, V302: 300, V201: 400 }),
    ], "2026-07-01", "2026-08-31");

    expect(result.complete).toBe(true);
    expect(result.durationMonths).toBe(1);
    expect(result.variables.V301).toBe(100);
    expect(result.variables.V302).toBe(300);
    expect(result.variables.V342).toBe(-200);
    expect(result.variables.V207).toBe(-400);
    expect(result.yearToDateNetIncome).toBe(-400);
    expect(result.variables.V201).toBe(400);
  });

  it("calcule les reprises de la CAF sur le seul mois tout en conservant le résultat YTD au bilan", () => {
    const absentExceptSalesAndReprises = SYSCOHADA_VARIABLES
      .filter((item) => !["V201", "V301", "V350"].includes(item.id))
      .map((item) => item.id);
    const result = consolidateMonthlyFinancialSources([
      month("2026-01-01", "2026-01-31", { V201: 120, V301: 100, V350: 10 }, {
        assumedAbsentIds: absentExceptSalesAndReprises,
      }),
      month("2026-02-01", "2026-02-28", { V201: 140, V301: 200, V350: 20 }, {
        assumedAbsentIds: absentExceptSalesAndReprises,
      }),
    ], "2026-01-01", "2026-02-28");

    expect(result.complete).toBe(true);
    expect(result.variables.V301).toBe(200);
    expect(result.variables.V350).toBe(20);
    expect(result.variables.V321).toBe(220);
    expect(result.variables.V342).toBe(220);
    expect(result.variables.V401).toBe(200);
    expect(result.variables.V207).toBe(330);
  });

  it("refuse les périodes qui ne couvrent pas le mois civil complet", () => {
    const result = consolidateMonthlyFinancialSources([
      month("2026-01-15", "2026-01-31", { V301: 100, V201: 120 }),
    ], "2026-01-01", "2026-01-31");

    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("mois civil complet"))).toBe(true);
  });

  it("avertit si les soldes d'ouverture du mois sélectionné sont partiels", () => {
    const result = consolidateMonthlyFinancialSources([
      month("2026-01-01", "2026-01-31", { V301: 100, V201: 120 }, {
        openingVariables: { V201: 100 },
        openingBalancesComplete: false,
      }),
    ], "2026-01-01", "2026-01-31");

    expect(result.complete).toBe(true);
    expect(result.openingBalancesComplete).toBe(false);
    expect(result.openingVariables.V201).toBe(100);
    expect(result.warnings.some((warning) => warning.includes("Soldes d'ouverture incomplets"))).toBe(true);
  });

  it("refuse une balance mensuelle qui échoue à ses contrôles de recalcul", () => {
    const result = consolidateMonthlyFinancialSources([
      month("2026-01-01", "2026-01-31", { V301: 100, V201: 120 }, {
        ready: false,
        sourceIssues: ["Une ligne de compte n'est pas affectée."],
      }),
    ], "2026-01-01", "2026-01-31");

    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("n'a pas passé les contrôles"))).toBe(true);
    expect(result.issues.some((issue) => issue.includes("Une ligne de compte n'est pas affectée"))).toBe(true);
  });

  it("refuse deux balances de référence pour le même mois", () => {
    const selected = month("2026-01-01", "2026-01-31", { V301: 100, V201: 100 });
    const result = consolidateMonthlyFinancialSources([selected, selected], "2026-01-01", "2026-01-31");

    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("Plusieurs balances de référence"))).toBe(true);
  });

  it("refuse un mois situé hors des douze mois de l'exercice", () => {
    const result = consolidateMonthlyFinancialSources([
      month("2027-01-01", "2027-01-31", { V301: 100, V201: 120 }),
    ], "2026-01-01", "2027-01-31");

    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("douze mois de l'exercice"))).toBe(true);
  });

  it("refuse de reconstituer le résultat YTD lorsqu'un poste manque sans absence confirmée", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 120 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: true,
        assumedAbsentIds: [],
      },
    ], "2026-01-01", "2026-01-31");

    expect(result.complete).toBe(false);
    expect(result.yearToDateNetIncome).toBeNull();
    expect(result.issues.some((issue) => issue.includes("est absent de la balance 2026-01 sans confirmation"))).toBe(true);
  });
});
