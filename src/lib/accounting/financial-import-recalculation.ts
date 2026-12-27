import { supabase } from "@/integrations/supabase/client";
import { aggregateMappedBalanceLines, deriveFinancialVariables, normalizeLegacySyscohadaAssignments, SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { calculateFinancialIndicators, DERIVED_FINANCIAL_VARIABLE_IDS, FINANCIAL_ENGINE_VERSION, type FinancialIndicatorSet, type FinancialPeriod } from "@/lib/accounting/financial-engine";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics, type FinancialAlert, type FinancialDiagnostic } from "@/lib/accounting/financial-insights";
import { evaluateFinancialControls, type FinancialControl } from "@/lib/accounting/financial-controls";
import { countInclusiveMonths, type BalanceColumnMapping, type BalanceLineDraft } from "@/lib/accounting/balance-workbook";
import { validateBalanceControls } from "@/lib/accounting/balance-validation";

const MONTHLY_DEFERRED_MISSING_IDS = new Set(["V207", "V210", "V215", "V226"]);

/**
 * A periodic monthly balance may legitimately omit account 12 and the balance
 * totals that depend on it. Those values are rebuilt after the monthly 6/7
 * movements have been consolidated across the fiscal year.
 */
export function hasExplicitCompletenessConfirmation(metadata: Record<string, unknown> | null | undefined): boolean {
  return metadata?.completenessConfirmed === true;
}

export function getConfirmedStructurallyAbsentVariables(metadata: Record<string, unknown> | null | undefined): string[] {
  if (!hasExplicitCompletenessConfirmation(metadata) || !Array.isArray(metadata?.structurallyAbsentVariables)) return [];
  return metadata.structurallyAbsentVariables.filter((value): value is string => typeof value === "string");
}

export function isMonthlySourceReadyForConsolidation(
  aggregationReady: boolean,
  blockingIssueIds: string[],
  missingDirectVariableIds: string[],
  missingDerivedVariableIds: string[],
): boolean {
  return aggregationReady
    && blockingIssueIds.length === 0
    && missingDirectVariableIds.length === 0
    && missingDerivedVariableIds.every((id) => MONTHLY_DEFERRED_MISSING_IDS.has(id));
}

export interface FinancialImportForRecalculation {
  id: string;
  column_mapping: Record<string, unknown> | null;
  excluded_rows: unknown;
  period_start: string;
  period_end: string;
  summary: Record<string, unknown> | null;
}

export interface RecalculatedFinancialSnapshot {
  engineVersion: string;
  durationMonths: number | null;
  variables: Record<string, number>;
  openingVariables: Record<string, number>;
  openingBalancesComplete: boolean;
  derivedIds: string[];
  assumedAbsentIds: string[];
  indicators: FinancialIndicatorSet;
  alerts: FinancialAlert[];
  diagnostics: FinancialDiagnostic[];
  controls: FinancialControl[];
  ready: boolean;
  issues: string[];
}

async function loadAllBalanceLines(importId: string): Promise<BalanceLineDraft[]> {
  const pageSize = 1000;
  const maximumLines = 20000;
  const fields = "source_row, account_number, account_number_raw, account_label, opening_debit, opening_credit, period_debit, period_credit, closing_debit, closing_credit, raw";
  const allLines: BalanceLineDraft[] = [];

  for (let offset = 0; offset < maximumLines; offset += pageSize) {
    const { data, error } = await supabase
      .from("balance_lines")
      .select(fields)
      .eq("import_id", importId)
      .order("source_row", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("Lecture incomplète des lignes de la balance : " + error.message);
    const page = (data ?? []) as unknown as BalanceLineDraft[];
    allLines.push(...page);
    if (page.length < pageSize) return allLines;
  }
  return allLines;
}

/** Recalcule toujours avec le moteur courant à partir des lignes persistées, jamais avec une ancienne synthèse. */
export async function recalculateFinancialImport(
  imported: FinancialImportForRecalculation,
): Promise<RecalculatedFinancialSnapshot> {
  const lines = await loadAllBalanceLines(imported.id);
  if (lines.length === 0) throw new Error("La balance ne contient aucune ligne exploitable.");

  const metadata = imported.column_mapping ?? {};
  const assignmentsSource = (metadata.variableAssignments ?? {}) as Record<string, string>;
  const assignments = Object.fromEntries(Object.entries(assignmentsSource).map(([row, variable]) => [Number(row), variable]));
  const completenessConfirmed = hasExplicitCompletenessConfirmation(metadata);
  const structurallyAbsent = getConfirmedStructurallyAbsentVariables(metadata);
  const storedExclusions = Array.isArray(imported.excluded_rows)
    ? imported.excluded_rows as Array<{ source_row?: number; reason?: string }>
    : [];
  const excludedRows = storedExclusions.map((item) => Number(item.source_row)).filter(Number.isInteger);
  const legacyMapping = normalizeLegacySyscohadaAssignments(lines, assignments, excludedRows);
  Object.assign(assignments, legacyMapping.assignments);
  const exclusionReasons = Object.fromEntries(storedExclusions.map((item) => [Number(item.source_row), item.reason ?? ""]));
  const periodMonths = countInclusiveMonths(imported.period_start, imported.period_end);
  if (periodMonths === null || periodMonths < 1 || periodMonths > 12) {
    throw new Error("La période de la balance est invalide ou dépasse 12 mois ; vérifiez les dates de début et de fin avant le recalcul.");
  }
  const mapping = Object.fromEntries(
    ["account_number", "account_label", "opening_debit", "opening_credit", "period_debit", "period_credit", "closing_debit", "closing_credit"]
      .filter((key) => typeof metadata[key] === "number")
      .map((key) => [key, metadata[key]]),
  ) as BalanceColumnMapping;

  const balanceValidation = validateBalanceControls(lines, mapping, excludedRows);
  const blockingBalanceIssues = balanceValidation.issues.filter((issue) =>
    issue.severity === "bloquant" || issue.code === "L02" || issue.code === "N07",
  );
  const aggregation = aggregateMappedBalanceLines(lines, {
    mapping,
    assignments,
    excludedSourceRows: excludedRows,
    exclusionReasons,
    periodType: "periodique",
    periodMonths,
  });

  // L'absence structurelle doit provenir d'une confirmation explicite actuelle.
  // Un ancien snapshot "ready" ne prouve pas que les postes manquants étaient réellement absents.
  if (completenessConfirmed) {
    for (const item of SYSCOHADA_VARIABLES) {
      if (
        item.statement !== "TFT" &&
        !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) &&
        aggregation.variables[item.id] === undefined &&
        !structurallyAbsent.includes(item.id)
      ) structurallyAbsent.push(item.id);
    }
  }

  const derived = deriveFinancialVariables(aggregation.variables, structurallyAbsent, "periodique");
  const openingVariables = { ...aggregation.openingVariables };
  for (const variableId of derived.assumedAbsentIds) {
    if (openingVariables[variableId] === undefined) openingVariables[variableId] = 0;
  }
  const financialPeriod: FinancialPeriod = {
    variables: derived.variables,
    openingVariables,
    openingBalancesComplete: aggregation.openingBalancesComplete,
    ...(aggregation.durationMonths === null ? {} : { durationMonths: aggregation.durationMonths }),
    tftProvided: false,
    structurallyAbsentVariables: derived.assumedAbsentIds,
    derivedVariableIds: derived.derivedIds,
    periodType: "periodique",
  };
  const indicators = calculateFinancialIndicators(financialPeriod);
  const diagnostics = evaluateFinancialDiagnostics(financialPeriod, undefined, indicators);
  const alerts = evaluateFinancialAlerts(financialPeriod, undefined, indicators, diagnostics);
  const controls = evaluateFinancialControls(financialPeriod, indicators);
  const blockingControls = controls.filter((control) =>
    control.severity === "critique" && control.status === "ecart",
  );
  const missingDirectVariables = SYSCOHADA_VARIABLES.filter((item) =>
    item.statement !== "TFT" &&
    !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) &&
    aggregation.variables[item.id] === undefined &&
    !structurallyAbsent.includes(item.id),
  );
  const completenessMessage = missingDirectVariables.length > 0
    ? "Postes SYSCOHADA non présents et non confirmés comme absents : " + missingDirectVariables.map((item) => item.label).join(", ") + "."
    : null;
  const unexpectedMissingDerivedIds = derived.missingIds.filter((id) => !MONTHLY_DEFERRED_MISSING_IDS.has(id));
  const derivedMissingMessage = unexpectedMissingDerivedIds.length > 0
    ? "Certains sous-totaux ne peuvent pas être reconstitués à partir des postes disponibles : " + unexpectedMissingDerivedIds.join(", ") + "."
    : null;
  const ready = isMonthlySourceReadyForConsolidation(
    aggregation.readyToCalculate && blockingBalanceIssues.length === 0,
    [...blockingControls.map((control) => control.id), ...blockingBalanceIssues.map((issue) => issue.code)],
    missingDirectVariables.map((item) => item.id),
    derived.missingIds,
  );
  return {
    engineVersion: FINANCIAL_ENGINE_VERSION,
    durationMonths: aggregation.durationMonths,
    variables: derived.variables,
    openingVariables,
    openingBalancesComplete: aggregation.openingBalancesComplete,
    derivedIds: derived.derivedIds,
    assumedAbsentIds: derived.assumedAbsentIds,
    indicators,
    alerts,
    diagnostics,
    controls,
    ready,
    issues: [
      ...legacyMapping.corrections,
      ...balanceValidation.issues.map((issue) => issue.message),
      ...aggregation.issues,
      ...(completenessMessage ? [completenessMessage] : []),
      ...(derivedMissingMessage ? [derivedMissingMessage] : []),
      ...blockingControls.map((control) => control.message),
    ],
  };
}
