import { describe, expect, it } from "vitest";
import { calculateFinancialIndicators, isFinancialVariableAffectedByAssumptions, type FinancialIndicatorSet, type FinancialPeriod, type FinancialValue } from "./financial-engine";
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
  periodType: "annuelle",
  durationMonths: 12,
  tftProvided: true,
  variables: {
    V301: 200, V302: 100, V304: 70, V310: 1100, V312: 10, V313: 10, V314: 10, V315: 10,
    V321: 450, V322: 300, V323: 120, V327: 70, V339: 5, V342: 55,
    V109: 300, V110: 10, V111: 20, V112: 10, V113: 5, V114: 10, V115: 150, V116: 5,
    V117: 80, V121: 10, V123: 1000, V210: 100, V211: 120, V212: 30, V213: 0, V214: 150, V215: 400,
    V216: 10, V217: 20, V218: 30, V219: 10, V220: 10, V221: 100, V222: 0, V223: 60, V224: 60, V226: 500, V227: 0, V228: 0,
  },
};

const previousPeriod: FinancialPeriod = {
  periodType: "annuelle",
  durationMonths: 12,
  tftProvided: true,
  variables: {
    V301: 200, V302: 100, V304: 80, V310: 1000, V312: 10, V313: 10, V314: 10, V315: 10,
    V321: 400, V322: 300, V323: 100, V327: 100, V339: 5, V342: 80,
    V109: 250, V110: 10, V111: 10, V112: 10, V113: 10, V114: 10, V115: 100, V116: 5,
    V117: 70, V121: 30, V123: 1000, V210: 200, V211: 80, V212: 20, V213: 0, V214: 100, V215: 450,
    V216: 10, V217: 10, V218: 20, V219: 10, V220: 10, V221: 100, V222: 0, V223: 40, V224: 40, V226: 500, V227: 0, V228: 0,
    V401: 30, V403: 40, V406: -5,
  },
};

describe("FISFIN diagnostics and alerts", () => {
  it("déclenche DR001 uniquement lorsque les quatre conditions du référentiel sont réunies", () => {
    // Réconcilier les soldes de trésorerie directs avec FRNG − BFR dans les deux exercices.
    const currentFixture = { ...currentPeriod, variables: { ...currentPeriod.variables, V121: 30 } };
    const previousFixture = { ...previousPeriod, variables: { ...previousPeriod.variables, V121: 145 } };
    const current = calculateFinancialIndicators(currentFixture, previousFixture);
    const previous = calculateFinancialIndicators(previousFixture);
    const diagnostics = evaluateFinancialDiagnostics(currentFixture, previousFixture, current, previous);
    expect(diagnostics.some((item) => item.id === "DR001")).toBe(true);
    expect(diagnostics.find((item) => item.id === "DR001")?.severity).toBe("critique");
  });

  it("ne déclenche aucun diagnostic à partir d'indicateurs marqués À vérifier", () => {
    const current = calculateFinancialIndicators(currentPeriod, previousPeriod);
    const previous = calculateFinancialIndicators(previousPeriod);
    const uncertain = {
      ...current,
      IND001: { ...current.IND001, status: "a_verifier" as const },
      IND008: { ...current.IND008, status: "a_verifier" as const },
      IND016: { ...current.IND016, status: "a_verifier" as const },
      IND017: { ...current.IND017, status: "a_verifier" as const },
    };
    const diagnostics = evaluateFinancialDiagnostics(currentPeriod, previousPeriod, uncertain, previous);
    expect(diagnostics.some((item) => item.id === "DR001")).toBe(false);
  });

  it("présente les noms financiers et non les identifiants techniques dans les diagnostics", () => {
    const current = calculateFinancialIndicators(currentPeriod, previousPeriod);
    const previous = calculateFinancialIndicators(previousPeriod);
    const diagnostics = evaluateFinancialDiagnostics(currentPeriod, previousPeriod, current, previous);
    const alerts = evaluateFinancialAlerts(currentPeriod, previousPeriod, current, diagnostics);
    const visibleText = JSON.stringify({
      diagnostics: diagnostics.map(({ name, message, recommendation, conditions }) => ({ name, message, recommendation, conditions })),
      alerts: alerts.map(({ name, message }) => ({ name, message })),
    });
    expect(visibleText).not.toMatch(/\b(?:IND|V)\d{3}\b/);
    expect(visibleText).not.toMatch(/\b(?:BFR|FRNG|ROE|ROA|EBE|HAO|CAF|TFT)\b/);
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

  it("n'émet pas d'alerte à partir d'une variable dérivée affectée par un poste absent", () => {
    const uncertainPeriod: FinancialPeriod = {
      ...currentPeriod,
      structurallyAbsentVariables: ["V312"],
      derivedVariableIds: ["V342", "V334", "V327", "V323", "V321"],
    };
    const indicators = calculateFinancialIndicators(uncertainPeriod, previousPeriod);
    const alerts = evaluateFinancialAlerts(uncertainPeriod, previousPeriod, indicators, []);
    expect(isFinancialVariableAffectedByAssumptions("V342", uncertainPeriod)).toBe(true);
    expect(alerts.some((item) => item.id === "AL006")).toBe(false);
  });

  it("n'émet pas d'alerte TFT lorsque le tableau des flux est absent", () => {
    const period = { ...currentPeriod, tftProvided: false };
    const indicators = calculateFinancialIndicators(period);
    const alerts = evaluateFinancialAlerts(period, undefined, indicators, []);
    expect(alerts.some((item) => item.id === "AL017")).toBe(false);
  });
});


describe("DR001–DR008 — couverture des règles du classeur maître", () => {
  it("déclenche DR002 lorsque FRNG baisse, BFR augmente et trésorerie diminue", () => {
    const current = { variables: { V222: 0, V223: 20, V224: 20, V342: 20 } };
    const previous = { variables: { V222: 0, V223: 10, V224: 10, V342: 18 } };
    const now = indicatorSet({ IND013: 90, IND016: 120, IND017: -10 });
    const before = indicatorSet({ IND013: 100, IND016: 100, IND017: 10 });
    expect(evaluateFinancialDiagnostics(current, previous, now, before).find((item) => item.id === "DR002")?.severity).toBe("attention");
  });

  it("déclenche DR003 quand le ROE et le gearing progressent avec rentabilité économique quasi stable", () => {
    const current = { variables: { V342: 20 } };
    const previous = { variables: { V342: 18 } };
    const now = indicatorSet({ IND010: 20, IND021: 110, IND011: 8 });
    const before = indicatorSet({ IND010: 15, IND021: 90, IND011: 8.5 });
    expect(evaluateFinancialDiagnostics(current, previous, now, before).find((item) => item.id === "DR003")?.severity).toBe("attention");
  });

  it("déclenche DR004 avec EBE stable et marge opérationnelle en baisse d'au moins 3 points", () => {
    const current = { variables: {} };
    const previous = { variables: {} };
    const now = indicatorSet({ IND005: 18, IND006: 7 });
    const before = indicatorSet({ IND005: 18.5, IND006: 10 });
    expect(evaluateFinancialDiagnostics(current, previous, now, before).find((item) => item.id === "DR004")?.severity).toBe("info");
  });

  it("déclenche DR005 seulement si le stock augmente plus vite que le CA de plus de 5 points", () => {
    const current = { variables: { V111: 30, V112: 0, V113: 0, V310: 300 } };
    const previous = { variables: { V111: 20, V112: 0, V113: 0, V310: 270 } };
    const now = indicatorSet({ IND001: 11.11, IND023: 80 });
    const before = indicatorSet({ IND023: 70 });
    expect(evaluateFinancialDiagnostics(current, previous, now, before).some((item) => item.id === "DR005")).toBe(true);
  });

  it("déclenche DR006 seulement si les créances augmentent plus vite que le CA de plus de 5 points", () => {
    const current = { variables: { V115: 200, V310: 300 } };
    const previous = { variables: { V115: 100, V310: 270 } };
    const now = indicatorSet({ IND001: 11.11, IND024: 60 });
    const before = indicatorSet({ IND024: 50 });
    expect(evaluateFinancialDiagnostics(current, previous, now, before).some((item) => item.id === "DR006")).toBe(true);
  });

  it("ne déclenche aucun diagnostic sur le cas sain de référence PME1", () => {
    const current = { variables: { V111: 29, V112: 0, V113: 0, V115: 118.4, V222: 0, V223: 10, V224: 10, V342: 20, V210: 100, V310: 300 } };
    const previous = { variables: { V111: 24.1667, V112: 0, V113: 0, V115: 100, V222: 0, V223: 8, V224: 8, V342: 18, V210: 90, V310: 260 } };
    const now = indicatorSet({ IND001: 15.38, IND008: 6.67, IND016: 35, IND017: 15, IND013: 50, IND010: 20, IND021: 30, IND011: 18.38, IND005: 18, IND006: 11.33, IND023: 61.71, IND024: 54, IND012: 54.05 });
    const before = indicatorSet({ IND008: 6.93, IND016: 29, IND017: 8, IND013: 37, IND010: 21.18, IND021: 25, IND011: 18.4, IND005: 18.08, IND006: 11.54, IND023: 60, IND024: 53 });
    expect(evaluateFinancialDiagnostics(current, previous, now, before)).toHaveLength(0);
  });
});
