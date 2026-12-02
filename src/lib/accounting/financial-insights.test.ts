import { describe, expect, it } from "vitest";
import { calculateFinancialIndicators, type FinancialIndicatorSet, type FinancialPeriod, type FinancialValue } from "./financial-engine";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics } from "./financial-insights";

function indicator(value: number | null): FinancialValue {
  return { value, status: value === null ? "non_calculable" : "calcule", unit: "%", formula: "test", dependencies: [], explanation: "fixture" };
}

function indicatorSet(values: Partial<Record<keyof FinancialIndicatorSet, number | null>>): FinancialIndicatorSet {
  return Object.fromEntries(
    Object.entries(values).map(([id, value]) => [id, indicator(value)]),
  ) as FinancialIndicatorSet;
}

const currentPeriod: FinancialPeriod = {
  durationMonths: 12,
  tftProvided: true,
  variables: {
    V301: 200, V302: 100, V304: 70, V310: 1100, V312: 10, V313: 10, V314: 10, V315: 10,
    V321: 450, V322: 300, V323: 120, V327: 70, V339: 5, V342: 55,
    V109: 300, V110: 10, V111: 20, V112: 10, V113: 5, V114: 10, V115: 150, V116: 5,
    V117: 80, V121: 10, V123: 1000, V210: 100, V214: 150, V215: 400,
    V216: 10, V217: 20, V218: 30, V219: 10, V220: 10, V221: 100, V224: 60, V226: 500,
    V401: 40, V403: 30, V406: -5,
  },
};

const previousPeriod: FinancialPeriod = {
  durationMonths: 12,
  tftProvided: true,
  variables: {
    V301: 200, V302: 100, V304: 80, V310: 1000, V312: 10, V313: 10, V314: 10, V315: 10,
    V321: 400, V322: 300, V323: 100, V327: 100, V339: 5, V342: 80,
    V109: 250, V110: 10, V111: 10, V112: 10, V113: 10, V114: 10, V115: 100, V116: 5,
    V117: 70, V121: 30, V123: 1000, V210: 200, V214: 100, V215: 450,
    V216: 10, V217: 10, V218: 20, V219: 10, V220: 10, V221: 100, V224: 40, V226: 500,
    V401: 30, V403: 40, V406: -5,
  },
};

describe("FISFIN diagnostics and alerts", () => {
  it("déclenche DR001 uniquement lorsque les quatre conditions du référentiel sont réunies", () => {
    const current = calculateFinancialIndicators(currentPeriod, previousPeriod);
    const previous = calculateFinancialIndicators(previousPeriod);
    const diagnostics = evaluateFinancialDiagnostics(currentPeriod, previousPeriod, current, previous);
    expect(diagnostics.some((item) => item.id === "DR001")).toBe(true);
    expect(diagnostics.find((item) => item.id === "DR001")?.severity).toBe("critique");
  });

  it("ne déclenche pas DR001 lorsque la base N-1 du BFR est nulle", () => {
    const prior = { ...previousPeriod, variables: { ...previousPeriod.variables, V111: 0, V112: 0, V113: 0, V114: 0, V115: 0, V116: 0, V110: 0, V216: 0 } };
    const current = calculateFinancialIndicators(currentPeriod, prior);
    const previous = calculateFinancialIndicators(prior);
    const diagnostics = evaluateFinancialDiagnostics(currentPeriod, prior, current, previous);
    expect(diagnostics.some((item) => item.id === "DR001")).toBe(false);
  });

  it("classe DR007 en critique lorsque la dépendance au découvert s'aggrave sur deux exercices", () => {
    const current = calculateFinancialIndicators(currentPeriod, previousPeriod);
    const previous = calculateFinancialIndicators(previousPeriod);
    const diagnostics = evaluateFinancialDiagnostics(currentPeriod, previousPeriod, current, previous);
    expect(diagnostics.find((item) => item.id === "DR007")?.severity).toBe("critique");
  });

  it("déclenche DR008 seulement avec capitaux propres non positifs et pertes répétées", () => {
    const current = { ...currentPeriod, variables: { ...currentPeriod.variables, V210: -10, V342: -20 } };
    const previous = { ...previousPeriod, variables: { ...previousPeriod.variables, V342: -5 } };
    const currentIndicators = calculateFinancialIndicators(current, previous);
    const previousIndicators = calculateFinancialIndicators(previous);
    const diagnostics = evaluateFinancialDiagnostics(current, previous, currentIndicators, previousIndicators);
    expect(diagnostics.find((item) => item.id === "DR008")?.severity).toBe("critique");
  });

  it("applique la précédence des alertes sur une même source (Critique > Attention > Info)", () => {
    const current = { ...currentPeriod, variables: { ...currentPeriod.variables, V342: -50 } };
    const previous = { ...previousPeriod, variables: { ...previousPeriod.variables, V342: -10 } };
    const indicators = calculateFinancialIndicators(current, previous);
    const alerts = evaluateFinancialAlerts(current, previous, indicators, []);
    const netIncomeAlerts = alerts.filter((item) => item.sourceId === "IND008");
    expect(netIncomeAlerts).toHaveLength(1);
    expect(netIncomeAlerts[0]?.id).toBe("AL006");
    expect(netIncomeAlerts[0]?.severity).toBe("critique");
  });

  it("n'émet pas d'alerte TFT lorsque le tableau des flux est absent", () => {
    const period = { ...currentPeriod, tftProvided: false };
    const indicators = calculateFinancialIndicators(period);
    const alerts = evaluateFinancialAlerts(period, undefined, indicators, []);
    expect(alerts.some((item) => item.id === "AL017")).toBe(false);
  });
});
