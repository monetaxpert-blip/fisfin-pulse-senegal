import { describe, expect, it } from "vitest";
import {
  buildDynamicAnalysis,
  buildHorizontalAnalysis,
  buildVerticalAnalysis,
  findComparableHistoryPoint,
  getPeriodDurationMonths,
  type ComparableFinancialPeriod,
} from "./financial-analysis-methods";

describe("financial analysis methods", () => {
  it("finds only the exact comparable prior-year period", () => {
    const current: ComparableFinancialPeriod = {
      periodStart: "2025-01-01",
      periodEnd: "2025-12-31",
      periodType: "annuelle",
      variables: { V310: 200 },
    };
    const history: ComparableFinancialPeriod[] = [
      { periodStart: "2024-01-01", periodEnd: "2024-12-31", periodType: "annuelle", variables: { V310: 100 } },
      { periodStart: "2024-01-01", periodEnd: "2024-12-31", periodType: "cumulee", variables: { V310: 120 } },
      { periodStart: "2024-02-01", periodEnd: "2024-12-31", periodType: "annuelle", variables: { V310: 130 } },
    ];
    expect(findComparableHistoryPoint(history, current, 1)?.variables["V310"]).toBe(100);
    expect(findComparableHistoryPoint(history, current, 2)).toBeNull();
    expect(getPeriodDurationMonths("2025-01-01", "2025-12-31")).toBe(12);
  });

  it("calculates absolute and relative horizontal variations without dividing by zero", () => {
    const current: ComparableFinancialPeriod = {
      periodStart: "2025-01-01", periodEnd: "2025-12-31", periodType: "annuelle",
      variables: { V310: 200, V321: 80, V323: 0 },
    };
    const previous: ComparableFinancialPeriod = {
      periodStart: "2024-01-01", periodEnd: "2024-12-31", periodType: "annuelle",
      variables: { V310: 100, V321: 40, V323: 0 },
    };
    const rows = buildHorizontalAnalysis(current, previous);
    expect(rows.find((row) => row.id === "V310")).toMatchObject({ absoluteChange: 100, relativeChange: 100 });
    expect(rows.find((row) => row.id === "V321")).toMatchObject({ absoluteChange: 40, relativeChange: 100 });
    expect(rows.find((row) => row.id === "V323")?.relativeChange).toBeNull();
    expect(rows[0]?.label).toContain("Chiffre");
  });

  it("uses turnover, total assets and total liabilities as vertical-analysis bases", () => {
    const current: ComparableFinancialPeriod = {
      periodStart: "2025-01-01", periodEnd: "2025-12-31", periodType: "annuelle",
      variables: { V310: 100, V321: 50, V323: 20, V327: 10, V342: 5, V109: 100, V117: 100, V121: 20, V123: 200, V210: 80, V214: 60, V221: 60, V226: 200 },
    };
    const rows = buildVerticalAnalysis(current);
    expect(rows.find((row) => row.id === "V321")?.percentage).toBe(50);
    expect(rows.find((row) => row.id === "V109")?.percentage).toBe(50);
    expect(rows.find((row) => row.id === "V210")?.percentage).toBe(40);
  });

  it("classifies a three-period acceleration without inventing missing history", () => {
    const current: ComparableFinancialPeriod = {
      periodStart: "2025-01-01", periodEnd: "2025-12-31", periodType: "annuelle",
      variables: { V310: 150 },
    };
    const previous: ComparableFinancialPeriod = {
      periodStart: "2024-01-01", periodEnd: "2024-12-31", periodType: "annuelle",
      variables: { V310: 100 },
    };
    const previous2: ComparableFinancialPeriod = {
      periodStart: "2023-01-01", periodEnd: "2023-12-31", periodType: "annuelle",
      variables: { V310: 80 },
    };
    const rows = buildDynamicAnalysis(current, previous, previous2);
    expect(rows.find((row) => row.id === "V310")?.trend).toBe("Accélération de la hausse");
    expect(buildDynamicAnalysis(current, previous, null).find((row) => row.id === "V310")?.trend).toBe("Données insuffisantes");
  });
});
import { describe, expect, it } from "vitest";
import {
  buildDynamicAnalysis,
  buildHorizontalAnalysis,
  buildVerticalAnalysis,
  findComparableHistoryPoint,
  getPeriodDurationMonths,
  type ComparableFinancialPeriod,
} from "./financial-analysis-methods";

describe("financial analysis methods", () => {
  it("finds only the exact comparable prior-year period", () => {
    const current: ComparableFinancialPeriod = {
      periodStart: "2025-01-01",
      periodEnd: "2025-12-31",
      periodType: "annuelle",
      variables: { V310: 200 },
    };
    const history: ComparableFinancialPeriod[] = [
      { periodStart: "2024-01-01", periodEnd: "2024-12-31", periodType: "annuelle", variables: { V310: 100 } },
      { periodStart: "2024-01-01", periodEnd: "2024-12-31", periodType: "cumulee", variables: { V310: 120 } },
      { periodStart: "2024-02-01", periodEnd: "2024-12-31", periodType: "annuelle", variables: { V310: 130 } },
    ];
    expect(findComparableHistoryPoint(history, current, 1)?.variables["V310"]).toBe(100);
    expect(findComparableHistoryPoint(history, current, 2)).toBeNull();
    expect(getPeriodDurationMonths("2025-01-01", "2025-12-31")).toBe(12);
  });

  it("calculates absolute and relative horizontal variations without dividing by zero", () => {
    const current: ComparableFinancialPeriod = {
      periodStart: "2025-01-01", periodEnd: "2025-12-31", periodType: "annuelle",
      variables: { V310: 200, V321: 80, V323: 0 },
    };
    const previous: ComparableFinancialPeriod = {
      periodStart: "2024-01-01", periodEnd: "2024-12-31", periodType: "annuelle",
      variables: { V310: 100, V321: 40, V323: 0 },
    };
    const rows = buildHorizontalAnalysis(current, previous);
    expect(rows.find((row) => row.id === "V310")).toMatchObject({ absoluteChange: 100, relativeChange: 100 });
    expect(rows.find((row) => row.id === "V321")).toMatchObject({ absoluteChange: 40, relativeChange: 100 });
    expect(rows.find((row) => row.id === "V323")?.relativeChange).toBeNull();
    expect(rows[0]?.label).toContain("Chiffre");
  });

  it("uses turnover, total assets and total liabilities as vertical-analysis bases", () => {
    const current: ComparableFinancialPeriod = {
      periodStart: "2025-01-01", periodEnd: "2025-12-31", periodType: "annuelle",
      variables: { V310: 100, V321: 50, V323: 20, V327: 10, V342: 5, V109: 100, V117: 100, V121: 20, V123: 200, V210: 80, V214: 60, V221: 60, V226: 200 },
    };
    const rows = buildVerticalAnalysis(current);
    expect(rows.find((row) => row.id === "V321")?.percentage).toBe(50);
    expect(rows.find((row) => row.id === "V109")?.percentage).toBe(50);
    expect(rows.find((row) => row.id === "V210")?.percentage).toBe(40);
  });

  it("classifies a three-period acceleration without inventing missing history", () => {
    const current: ComparableFinancialPeriod = {
      periodStart: "2025-01-01", periodEnd: "2025-12-31", periodType: "annuelle",
      variables: { V310: 150 },
    };
    const previous: ComparableFinancialPeriod = {
      periodStart: "2024-01-01", periodEnd: "2024-12-31", periodType: "annuelle",
      variables: { V310: 100 },
    };
    const previous2: ComparableFinancialPeriod = {
      periodStart: "2023-01-01", periodEnd: "2023-12-31", periodType: "annuelle",
      variables: { V310: 80 },
    };
    const rows = buildDynamicAnalysis(current, previous, previous2);
    expect(rows.find((row) => row.id === "V310")?.trend).toBe("Accélération de la hausse");
    expect(buildDynamicAnalysis(current, previous, null).find((row) => row.id === "V310")?.trend).toBe("Données insuffisantes");
  });
});
