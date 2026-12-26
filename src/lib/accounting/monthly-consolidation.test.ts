import { describe, expect, it } from "vitest";
import { SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { consolidateMonthlyFinancialSources } from "@/lib/accounting/monthly-consolidation";

const absentExceptSales = SYSCOHADA_VARIABLES
  .filter((item) => item.id !== "V301")
  .map((item) => item.id);

describe("consolidateMonthlyFinancialSources", () => {
  it("cumule les mouvements de résultat et conserve le dernier bilan", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 120 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
      {
        periodStart: "2026-02-01",
        periodEnd: "2026-02-28",
        variables: { V301: 200, V201: 140 },
        openingVariables: { V201: 120 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
    ], "2026-01-01", "2026-02-28");

    expect(result.variables.V301).toBe(300);
    expect(result.variables.V201).toBe(140);
    expect(result.openingVariables.V201).toBe(100);
    expect(result.durationMonths).toBe(2);
    expect(result.complete).toBe(true);
    expect(result.variables.V342).toBe(300);
    expect(result.variables.V207).toBe(300);
  });

  it("avertit lorsque les soldes d'ouverture d'un mois empêchent le contrôle de continuité", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 120 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
      {
        periodStart: "2026-02-01",
        periodEnd: "2026-02-28",
        variables: { V301: 200, V201: 140 },
        openingVariables: {},
        openingBalancesComplete: false,
        assumedAbsentIds: absentExceptSales,
      },
    ], "2026-01-01", "2026-02-28");

    expect(result.complete).toBe(true);
    expect(result.warnings.some((warning) => warning.includes("2026-02"))).toBe(true);
  });

  it("signale une rupture entre la clôture d'un mois et l'ouverture du suivant", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 120 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
      {
        periodStart: "2026-02-01",
        periodEnd: "2026-02-28",
        variables: { V301: 200, V201: 140 },
        openingVariables: { V201: 121 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
    ], "2026-01-01", "2026-02-28");

    expect(result.issues).toEqual(expect.arrayContaining([
      expect.stringContaining("Rupture de continuité du bilan"),
    ]));
    expect(result.complete).toBe(false);
  });

  it("cumule aussi les reprises 759 dans la valeur ajoutée et les neutralise dans la CAF", () => {
    const absentExceptSalesAndReprises = SYSCOHADA_VARIABLES
      .filter((item) => !["V201", "V301", "V350"].includes(item.id))
      .map((item) => item.id);
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V201: 120, V301: 100, V350: 10 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSalesAndReprises,
      },
      {
        periodStart: "2026-02-01",
        periodEnd: "2026-02-28",
        variables: { V201: 140, V301: 200, V350: 20 },
        openingVariables: { V201: 120 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSalesAndReprises,
      },
    ], "2026-01-01", "2026-02-28");

    expect(result.complete).toBe(true);
    expect(result.variables.V301).toBe(300);
    expect(result.variables.V350).toBe(30);
    expect(result.variables.V321).toBe(330);
    expect(result.variables.V342).toBe(330);
    expect(result.variables.V401).toBe(300);
  });

  it("gère un exercice décalé et conserve un résultat déficitaire cumulé", () => {
    const absentExceptSalesAndPurchases = SYSCOHADA_VARIABLES
      .filter((item) => item.id !== "V301" && item.id !== "V302")
      .map((item) => item.id);
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-07-01",
        periodEnd: "2026-07-31",
        variables: { V301: 100, V302: 300, V201: 450 },
        openingVariables: { V201: 500 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSalesAndPurchases,
      },
      {
        periodStart: "2026-08-01",
        periodEnd: "2026-08-31",
        variables: { V301: 100, V302: 300, V201: 400 },
        openingVariables: { V201: 450 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSalesAndPurchases,
      },
    ], "2026-07-01", "2026-08-31");

    expect(result.complete).toBe(true);
    expect(result.durationMonths).toBe(2);
    expect(result.variables.V301).toBe(200);
    expect(result.variables.V302).toBe(600);
    expect(result.variables.V342).toBe(-400);
    expect(result.variables.V207).toBe(-400);
    expect(result.variables.V201).toBe(400);
  });

  it("refuse les balances qui ne couvrent pas le mois civil complet", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-15",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 120 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
    ], "2026-01-01", "2026-01-31");
    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("mois civil complet"))).toBe(true);
  });

  it("avertit si les soldes d'ouverture du premier mois sont partiels", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 120 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: false,
        assumedAbsentIds: absentExceptSales,
      },
    ], "2026-01-01", "2026-01-31");
    expect(result.complete).toBe(true);
    expect(result.openingBalancesComplete).toBe(false);
    expect(result.warnings.some((warning) => warning.includes("Soldes d'ouverture du premier mois incomplets"))).toBe(true);
  });

  it("refuse une balance mensuelle qui échoue à ses contrôles de recalcul", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 120 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
        ready: false,
        sourceIssues: ["Une ligne de compte n'est pas affectée."],
      },
    ], "2026-01-01", "2026-01-31");

    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("n'a pas passé les contrôles"))).toBe(true);
    expect(result.issues.some((issue) => issue.includes("Une ligne de compte n'est pas affectée"))).toBe(true);
  });

  it("signale un mois manquant sans comparer des soldes de mois non consécutifs", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 100 },
        openingVariables: { V201: 80 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
      {
        periodStart: "2026-03-01",
        periodEnd: "2026-03-31",
        variables: { V301: 300, V201: 300 },
        openingVariables: { V201: 280 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
    ], "2026-01-01", "2026-03-31");

    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("2026-02"))).toBe(true);
    expect(result.issues.some((issue) => issue.includes("Rupture de continuité du bilan"))).toBe(false);
  });

  it("refuse deux balances de référence pour le même mois", () => {
    const month = {
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      variables: { V301: 100 },
      openingVariables: {},
      assumedAbsentIds: absentExceptSales,
    };
    const result = consolidateMonthlyFinancialSources([month, month], "2026-01-01", "2026-01-31");
    expect(result.complete).toBe(false);
    expect(result.issues.some((issue) => issue.includes("même mois"))).toBe(true);
  });

  it("n'est pas bloqué par une balance ultérieure lorsque l'analyse s'arrête à un mois antérieur", () => {
    const result = consolidateMonthlyFinancialSources([
      {
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        variables: { V301: 100, V201: 120 },
        openingVariables: { V201: 100 },
        openingBalancesComplete: true,
        assumedAbsentIds: absentExceptSales,
      },
      {
        periodStart: "2026-02-01",
        periodEnd: "2026-02-28",
        variables: { V301: 200, V201: 140 },
        openingVariables: {},
        openingBalancesComplete: false,
        ready: false,
        sourceIssues: ["Import de février encore en cours de contrôle."],
      },
    ], "2026-01-01", "2026-01-31");

    expect(result.complete).toBe(true);
    expect(result.variables.V301).toBe(100);
    expect(result.issues).toEqual([]);
    expect(result.durationMonths).toBe(1);
  });
});
