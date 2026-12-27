import { getFinancialVariableName } from "./financial-engine";

export interface ComparableFinancialPeriod {
  periodStart: string;
  periodEnd: string;
  periodType: string;
  variables: Record<string, number>;
}

export interface HorizontalAnalysisRow {
  id: string;
  label: string;
  currentValue: number | null;
  previousValue: number | null;
  absoluteChange: number | null;
  relativeChange: number | null;
}

export interface VerticalAnalysisRow {
  id: string;
  label: string;
  value: number | null;
  base: number | null;
  baseLabel: string;
  percentage: number | null;
}

export interface DynamicAnalysisRow {
  id: string;
  label: string;
  currentValue: number | null;
  previousValue: number | null;
  previous2Value: number | null;
  changeN: number | null;
  changeN1: number | null;
  trend: string;
}

export const ANALYSIS_VARIABLE_IDS = [
  "V310", "V321", "V323", "V327", "V342", "V109",
  "V117", "V121", "V210", "V214", "V221", "V123",
] as const;

const VERTICAL_SPECS = [
  { id: "V310", baseId: "V310", baseLabel: "Chiffre d’affaires" },
  { id: "V321", baseId: "V310", baseLabel: "Chiffre d’affaires" },
  { id: "V323", baseId: "V310", baseLabel: "Chiffre d’affaires" },
  { id: "V327", baseId: "V310", baseLabel: "Chiffre d’affaires" },
  { id: "V342", baseId: "V310", baseLabel: "Chiffre d’affaires" },
  { id: "V109", baseId: "V123", baseLabel: "Total actif" },
  { id: "V117", baseId: "V123", baseLabel: "Total actif" },
  { id: "V121", baseId: "V123", baseLabel: "Total actif" },
  { id: "V210", baseId: "V226", baseLabel: "Total passif" },
  { id: "V214", baseId: "V226", baseLabel: "Total passif" },
  { id: "V221", baseId: "V226", baseLabel: "Total passif" },
] as const;


export interface FunctionalEquilibriumPart {
  label: "BFR" | "Trésorerie nette";
  value: number;
  share: number;
}

/**
 * FRNG = BFR + trésorerie nette. A donut may show only the two components
 * when all values are non-negative and the accounting identity reconciles.
 */
export function buildFunctionalEquilibriumBreakdown(
  frng: number | null | undefined,
  bfr: number | null | undefined,
  netCash: number | null | undefined,
): FunctionalEquilibriumPart[] {
  if (
    typeof frng !== "number" || !Number.isFinite(frng) || frng <= 0 ||
    typeof bfr !== "number" || !Number.isFinite(bfr) || bfr < 0 ||
    typeof netCash !== "number" || !Number.isFinite(netCash) || netCash < 0
  ) return [];
  if (Math.abs(frng - (bfr + netCash)) > Math.max(1, Math.abs(frng) * 0.000001)) return [];
  return [
    { label: "BFR", value: bfr, share: bfr / frng * 100 },
    { label: "Trésorerie nette", value: netCash, share: netCash / frng * 100 },
  ];
}

export function getPeriodDurationMonths(periodStart: string, periodEnd: string): number {
  const start = new Date(`${periodStart}T00:00:00.000Z`);
  const end = new Date(`${periodEnd}T00:00:00.000Z`);
  return Math.max(1, (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 1);
}

function shiftIsoDateByYears(value: string, years: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() + years);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

export function findComparableHistoryPoint<T extends ComparableFinancialPeriod>(
  history: T[],
  current: ComparableFinancialPeriod,
  yearsBack: number,
): T | null {
  if (!Number.isInteger(yearsBack) || yearsBack < 1) return null;
  const expectedStart = shiftIsoDateByYears(current.periodStart, -yearsBack);
  const expectedEnd = shiftIsoDateByYears(current.periodEnd, -yearsBack);
  return history.find((point) =>
    point.periodStart === expectedStart &&
    point.periodEnd === expectedEnd &&
    point.periodType === current.periodType,
  ) ?? null;
}

export function relativeFinancialChange(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (typeof current !== "number" || typeof previous !== "number" || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function buildHorizontalAnalysis(
  current: ComparableFinancialPeriod,
  previous: ComparableFinancialPeriod | null,
): HorizontalAnalysisRow[] {
  return ANALYSIS_VARIABLE_IDS.map((id) => {
    const currentValue = current.variables[id] ?? null;
    const previousValue = previous?.variables[id] ?? null;
    const absoluteChange = typeof currentValue === "number" && typeof previousValue === "number"
      ? currentValue - previousValue
      : null;
    return {
      id,
      label: getFinancialVariableName(id),
      currentValue,
      previousValue,
      absoluteChange,
      relativeChange: relativeFinancialChange(currentValue, previousValue),
    };
  });
}

export function buildVerticalAnalysis(current: ComparableFinancialPeriod): VerticalAnalysisRow[] {
  return VERTICAL_SPECS.map((spec) => {
    const value = current.variables[spec.id] ?? null;
    const base = current.variables[spec.baseId] ?? null;
    return {
      id: spec.id,
      label: getFinancialVariableName(spec.id),
      value,
      base,
      baseLabel: spec.baseLabel,
      percentage: typeof value === "number" && typeof base === "number" && base !== 0
        ? (value / base) * 100
        : null,
    };
  });
}

export function buildDynamicAnalysis(
  current: ComparableFinancialPeriod,
  previous: ComparableFinancialPeriod | null,
  previous2: ComparableFinancialPeriod | null,
): DynamicAnalysisRow[] {
  return ANALYSIS_VARIABLE_IDS.map((id) => {
    const currentValue = current.variables[id] ?? null;
    const previousValue = previous?.variables[id] ?? null;
    const previous2Value = previous2?.variables[id] ?? null;
    const changeN = relativeFinancialChange(currentValue, previousValue);
    const changeN1 = relativeFinancialChange(previousValue, previous2Value);
    let trend = "Données insuffisantes";
    if (changeN !== null && changeN1 !== null) {
      if (changeN === 0 && changeN1 === 0) trend = "Stabilité";
      else if (Math.sign(changeN) !== Math.sign(changeN1)) trend = "Inversion de tendance";
      else if (changeN === 0 || changeN1 === 0) trend = "Stabilisation";
      else if (changeN > 0) trend = Math.abs(changeN) > Math.abs(changeN1) ? "Accélération de la hausse" : "Ralentissement de la hausse";
      else trend = Math.abs(changeN) > Math.abs(changeN1) ? "Accélération de la baisse" : "Ralentissement de la baisse";
    }
    return {
      id,
      label: getFinancialVariableName(id),
      currentValue,
      previousValue,
      previous2Value,
      changeN,
      changeN1,
      trend,
    };
  });
}


export interface ProfitabilityIndicatorRow {
  label: string;
  actual: number | null;
  previous: number | null;
}

export function buildProfitabilityIndicatorRows(values: {
  netMargin: number | null; roe: number | null; roa: number | null;
  previousNetMargin: number | null; previousRoe: number | null; previousRoa: number | null;
}): ProfitabilityIndicatorRow[] {
  return [
    { label: "Marge nette", actual: values.netMargin, previous: values.previousNetMargin },
    { label: "ROE", actual: values.roe, previous: values.previousRoe },
    { label: "ROA", actual: values.roa, previous: values.previousRoa },
  ];
}
