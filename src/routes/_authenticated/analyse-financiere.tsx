import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, BarChart3, Download, RefreshCw, Upload, TrendingUp, Wallet, ShieldCheck, Gem, Trophy, Database, Scale, Lightbulb, CheckCircle2, Info, CircleDollarSign, Gauge, CalendarDays, Target, PieChart, Rocket, FileText } from "lucide-react";
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/lib/workspace";
import { formatDate } from "@/lib/format";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { aggregateMappedBalanceLines, deriveFinancialVariables, normalizeLegacySyscohadaAssignments, SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { calculateFinancialIndicators, DERIVED_FINANCIAL_VARIABLE_IDS, FINANCIAL_ENGINE_VERSION, getFinancialIndicatorName, getFinancialVariableName, getReadableFinancialFormula, type FinancialIndicatorSet, type FinancialPeriod, type IndicatorId } from "@/lib/accounting/financial-engine";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics, type FinancialAlert, type FinancialDiagnostic } from "@/lib/accounting/financial-insights";
import { evaluateFinancialControls, type FinancialControl } from "@/lib/accounting/financial-controls";
import { severityLabel } from "@/lib/accounting/dashboard-metrics";
import { buildFunctionalEquilibriumBreakdown, buildProfitabilityIndicatorRows, findComparableHistoryPoint, getPeriodDurationMonths } from "@/lib/accounting/financial-analysis-methods";
import { countInclusiveMonths, type BalanceColumnMapping, type BalanceLineDraft } from "@/lib/accounting/balance-workbook";
import { sanitizeSpreadsheetCell } from "@/lib/validation";
import { recalculateFinancialImport } from "@/lib/accounting/financial-import-recalculation";
import { consolidateMonthlyFinancialSources } from "@/lib/accounting/monthly-consolidation";

export const Route = createFileRoute("/_authenticated/analyse-financiere")({
  head: () => ({ meta: [{ title: "Analyse financière | FISFIN" }, { name: "description", content: "Indicateurs financiers, équilibre fonctionnel, diagnostics et contrôles issus de votre balance validée." }, { property: "og:title", content: "Analyse financière | FISFIN" }, { property: "og:description", content: "Analyse de votre balance validée dans FISFIN." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: FinancialAnalysisPage,
});

interface StoredFinancialSnapshot {
  engineVersion: string;
  durationMonths: number | null;
  variables: Record<string, number>;
  derivedIds?: string[];
  assumedAbsentIds?: string[];
  indicators: FinancialIndicatorSet;
  alerts: FinancialAlert[];
  diagnostics: FinancialDiagnostic[];
  controls: FinancialControl[];
  ready: boolean;
  issues: string[];
  comparisonStatus?: "compare" | "indisponible" | "version_precedente_incompatible" | "aucune_periode_comparable";
  comparisonPeriodEnd?: string | null;
}

interface AnalysisHistoryPoint {
  importName: string;
  version: number;
  periodStart: string;
  periodEnd: string;
  periodType: "annuelle" | "cumulee" | "periodique";
  status?: "valide" | "analyse";
  variables: Record<string, number>;
  indicators: FinancialIndicatorSet;
}

function shiftIsoDateByYears(value: string, years: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() + years);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

function readFinancialSnapshot(summary: unknown, periodEnd?: string): StoredFinancialSnapshot | null {
  if (!summary || typeof summary !== "object") return null;
  const candidate = (summary as Record<string, unknown>)["financialSnapshot"];
  if (!candidate || typeof candidate !== "object") return null;
  const snapshot = candidate as StoredFinancialSnapshot;
  if (
    snapshot.engineVersion !== FINANCIAL_ENGINE_VERSION ||
    !snapshot.variables ||
    !snapshot.indicators ||
    !Array.isArray(snapshot.alerts) ||
    !Array.isArray(snapshot.diagnostics) ||
    !Array.isArray(snapshot.controls) ||
    !Array.isArray(snapshot.issues)
  ) return null;
  if (!periodEnd || snapshot.comparisonPeriodEnd === shiftIsoDateByYears(periodEnd, -1)) return snapshot;

  const indicators = { ...snapshot.indicators };
  for (const id of ["IND001", "IND002"] as const) {
    const previous = indicators[id];
    if (previous) indicators[id] = {
      ...previous,
      value: null,
      status: "non_calculable",
      explanation: "La croissance annuelle exige la même période de l’exercice précédent.",
    };
  }
  return {
    ...snapshot,
    indicators,
    comparisonStatus: "aucune_periode_comparable",
    comparisonPeriodEnd: null,
  };
}

interface SavedAnalysis {
  importName: string;
  version: number;
  validatedAt: string | null;
  periodStart: string;
  periodEnd: string;
  periodType: "annuelle" | "cumulee" | "periodique";
  durationMonths: number | null;
  indicators: FinancialIndicatorSet;
  alerts: FinancialAlert[];
  diagnostics: FinancialDiagnostic[];
  controls: FinancialControl[];
  variables: Record<string, number>;
  ready: boolean;
  issues: string[];
  comparisonStatus: "compare" | "indisponible" | "version_precedente_incompatible" | "aucune_periode_comparable";
  comparisonPeriodEnd: string | null;
  history: AnalysisHistoryPoint[];
  historyUnavailableCount: number;
  isRecalculatedPreview: boolean;
  isUnvalidatedPreview: boolean;
}

function formatFinancialValue(value: number | string | null, unit: string, currencyLabel = "FCFA"): string {
  if (value === null) return "Non disponible";
  if (typeof value === "number") {
    const formatted = value.toLocaleString("fr-FR", { maximumFractionDigits: unit === "FCFA" ? 0 : 2 });
    return unit === "FCFA"
      ? `${formatted} ${currencyLabel}`
      : `${formatted}${unit === "x" ? " x" : unit === "%" ? " %" : unit === "jours" ? " jours" : unit === "années" ? " ans" : ""}`;
  }
  return value;
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    calcule: "Calculé",
    non_calculable: "Données indisponibles",
    non_applicable: "Non concerné",
    a_verifier: "À vérifier",
    non_pertinent: "Non pertinent",
    ok: "Conforme",
    ecart: "Écart détecté",
  };
  return labels[status] ?? status.replaceAll("_", " ");
}

/**
 * Supabase applique une limite de lignes par réponse REST (souvent 1 000).
 * Une balance peut contenir jusqu'à 20 000 lignes : la lecture doit donc être paginée,
 * sinon les indicateurs seraient calculés sur une balance tronquée sans le signaler.
 */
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


function AnimatedCount({ value, suffix = "" }: { value: number; suffix?: string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(value)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setDisplay(value); return; }
    let frame = 0;
    const start = performance.now();
    const duration = 900;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(value * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{display.toLocaleString("fr-FR")}{suffix}</>;
}

function AnimatedFinancialValue({ value, unit, currencyLabel }: { value: number | null; unit: string; currencyLabel: string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (value === null || !Number.isFinite(value)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setDisplay(value); return; }
    let frame = 0;
    const start = performance.now();
    const duration = 850;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(value * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{value === null ? "Non disponible" : formatFinancialValue(display, unit, currencyLabel)}</>;
}

function FinancialAnalysisPage() {
  const ws = useWorkspace();
  const [analysis, setAnalysis] = useState<SavedAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [selectedPeriodEnd, setSelectedPeriodEnd] = useState("");
  const [availablePeriods, setAvailablePeriods] = useState<Array<{ periodEnd: string; label: string }>>([]);
  const [activityRange, setActivityRange] = useState<3 | 6 | 12>(12);
  const [profitabilityScope, setProfitabilityScope] = useState<"all" | "margins" | "returns">("all");
  const [structureRange, setStructureRange] = useState<3 | 6 | 12>(12);
  const [diagnosticScope, setDiagnosticScope] = useState<"all" | "strengths" | "attention" | "verify">("all");
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false);
  const [calculatedExpanded, setCalculatedExpanded] = useState(false);
  const [unavailableExpanded, setUnavailableExpanded] = useState(false);
  const [stockExpanded, setStockExpanded] = useState(false);
  const [recommendationsExpanded, setRecommendationsExpanded] = useState(false);
  const [conclusionExpanded, setConclusionExpanded] = useState(false);
  const [methodologyExpanded, setMethodologyExpanded] = useState(false);

  const currencyLabel = ws.activeCompany?.currency === "XOF" ? "FCFA" : ws.activeCompany?.currency ?? "FCFA";

  function exportFinancialPdf() { window.print(); }

  useEffect(() => {
    let active = true;
    async function loadAnalysis() {
      setLoading(true);
      setError(null);
      setAnalysis(null);
      if (!ws.activeCompany?.id || !ws.activeFiscalYear?.id) {
        setLoading(false);
        return;
      }
      const { data: importedRows, error: importError } = await supabase
        .from("balance_imports")
        .select("id, file_name, version, status, is_reference, period_start, period_end, validated_at, column_mapping, excluded_rows, balance_type, amount_basis, summary")
        .eq("company_id", ws.activeCompany.id)
        .eq("balance_type", "mensuelle")
        .eq("amount_basis", "periodique")
        .in("status", ["valide", "analyse"])
        .order("period_end", { ascending: false })
        .limit(48);

      if (importError) {
        if (active) { setError(importError.message); setLoading(false); }
        return;
      }
      const candidates = importedRows ?? [];
      const currentYearCandidates = candidates.filter((item) =>
        item.period_start >= ws.activeFiscalYear!.start_date && item.period_end <= ws.activeFiscalYear!.end_date,
      );
      const validatedImports = candidates
        .filter((item) => item.status === "valide" && item.is_reference)
        .sort((a, b) => a.period_end.localeCompare(b.period_end));
      const analyzedImports = currentYearCandidates
        .filter((item) => item.status === "analyse")
        .sort((a, b) => a.period_end.localeCompare(b.period_end));
      const currentYearValidated = currentYearCandidates
        .filter((item) => item.status === "valide" && item.is_reference)
        .sort((a, b) => a.period_end.localeCompare(b.period_end));
      const latestValidated = currentYearValidated[currentYearValidated.length - 1] ?? null;
      const latestAnalyzed = analyzedImports[analyzedImports.length - 1] ?? null;
      const periodOptionsByEnd = new Map<string, (typeof currentYearValidated)[number] | (typeof analyzedImports)[number]>();
      [...currentYearValidated, ...analyzedImports]
        .sort((a, b) => a.period_end.localeCompare(b.period_end) || Number(b.status === "valide") - Number(a.status === "valide"))
        .forEach((item) => { if (!periodOptionsByEnd.has(item.period_end)) periodOptionsByEnd.set(item.period_end, item); });
      const periodOptions = [...periodOptionsByEnd.values()].map((item) => ({
        periodEnd: item.period_end,
        label: new Date(item.period_end + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }),
      }));
      if (active) {
        setAvailablePeriods(periodOptions);
        if (!selectedPeriodEnd && (latestValidated || latestAnalyzed)) {
          setSelectedPeriodEnd((latestValidated ?? latestAnalyzed)!.period_end);
        }
      }
      // La période choisie filtre l'analyse ; à défaut, conserver la dernière période disponible.
      const selectedValidated = selectedPeriodEnd
        ? currentYearValidated.find((item) => item.period_end === selectedPeriodEnd) ?? null
        : null;
      const selectedAnalyzed = selectedPeriodEnd
        ? analyzedImports.find((item) => item.period_end === selectedPeriodEnd) ?? null
        : null;
      const imported = selectedValidated ?? selectedAnalyzed ?? (
        latestAnalyzed && (!latestValidated || latestAnalyzed.period_end >= latestValidated.period_end)
          ? latestAnalyzed
          : latestValidated
      );
      if (!imported) {
        if (active) setLoading(false);
        return;
      }

      const historyUnavailableCount = validatedImports.filter((item) => {
        const snapshot = readFinancialSnapshot(item.summary, item.period_end);
        return !snapshot || !snapshot.ready;
      }).length;
      const history: AnalysisHistoryPoint[] = validatedImports.flatMap((item) => {
        const snapshot = readFinancialSnapshot(item.summary, item.period_end);
        if (!snapshot || !snapshot.ready) return [];
        return [{
          importName: item.file_name,
          version: item.version,
          periodStart: item.period_start,
          periodEnd: item.period_end,
          periodType: "periodique",
          status: "valide",
          variables: snapshot.variables,
          indicators: snapshot.indicators,
        }];
      });

      const latestSnapshot = readFinancialSnapshot(imported.summary, imported.period_end);

      // Les fichiers mensuels FISFIN contiennent les mouvements du seul mois.
      // Les mois antérieurs servent uniquement à reconstituer le résultat YTD porté
      // aux capitaux propres ; les SIG et la CAF affichés restent ceux du mois sélectionné.
      const monthlyImports = [
        ...currentYearValidated.filter((item) => item.period_end <= imported.period_end && item.period_end !== imported.period_end),
        imported,
      ].sort((a, b) => a.period_end.localeCompare(b.period_end));
      try {
        const recalculatedMonths = await Promise.all(monthlyImports.map(async (item) => ({
          item,
          snapshot: await recalculateFinancialImport({
            id: item.id,
            column_mapping: item.column_mapping as Record<string, unknown> | null,
            excluded_rows: item.excluded_rows,
            period_start: item.period_start,
            period_end: item.period_end,
            summary: item.summary as Record<string, unknown> | null,
          }),
        })));
        const consolidated = consolidateMonthlyFinancialSources(
          recalculatedMonths.map(({ item, snapshot }) => ({
            periodStart: item.period_start,
            periodEnd: item.period_end,
            variables: snapshot.variables,
            openingVariables: snapshot.openingVariables,
            openingBalancesComplete: snapshot.openingBalancesComplete,
            assumedAbsentIds: snapshot.assumedAbsentIds,
            ready: snapshot.ready,
            sourceIssues: snapshot.ready ? [] : snapshot.issues,
          })),
          ws.activeFiscalYear.start_date,
          imported.period_end,
        );
        const financialPeriod: FinancialPeriod = {
          variables: consolidated.variables,
          openingVariables: consolidated.openingVariables,
          openingBalancesComplete: consolidated.openingBalancesComplete,
          durationMonths: consolidated.durationMonths,
          tftProvided: false,
          structurallyAbsentVariables: consolidated.assumedAbsentIds,
          derivedVariableIds: consolidated.derivedIds,
          periodType: "periodique",
          yearToDateNetIncome: consolidated.yearToDateNetIncome,
        };
        const latestMonth = new Date(imported.period_end + "T00:00:00.000Z");
        const previousMonthEnd = new Date(Date.UTC(latestMonth.getUTCFullYear(), latestMonth.getUTCMonth(), 0)).toISOString().slice(0, 10);
        const previousMonth = recalculatedMonths.find(({ item }) => item.period_end === previousMonthEnd) ?? null;
        const previousFinancialPeriod: FinancialPeriod | undefined = previousMonth ? {
          variables: previousMonth.snapshot.variables,
          openingVariables: previousMonth.snapshot.openingVariables,
          openingBalancesComplete: previousMonth.snapshot.openingBalancesComplete,
          durationMonths: countInclusiveMonths(previousMonth.item.period_start, previousMonth.item.period_end),
          tftProvided: false,
          structurallyAbsentVariables: previousMonth.snapshot.assumedAbsentIds,
          derivedVariableIds: previousMonth.snapshot.derivedIds,
          periodType: "periodique",
        } : undefined;
        const previousIndicators = previousFinancialPeriod ? calculateFinancialIndicators(previousFinancialPeriod) : undefined;
        const indicators = calculateFinancialIndicators(financialPeriod, previousFinancialPeriod);
        const diagnostics = evaluateFinancialDiagnostics(financialPeriod, previousFinancialPeriod, indicators, previousIndicators);
        const alerts = evaluateFinancialAlerts(financialPeriod, previousFinancialPeriod, indicators, diagnostics);
        const controls = evaluateFinancialControls(financialPeriod, indicators, previousFinancialPeriod);
        const blockingControls = controls.filter((control) =>
          control.severity === "critique" &&
          (control.status === "ecart" || (control.id === "CTRL001" && control.status === "non_calculable")),
        );
        const monthlyHistory: AnalysisHistoryPoint[] = recalculatedMonths.map(({ item, snapshot }) => ({
          importName: item.file_name,
          version: item.version,
          periodStart: item.period_start,
          periodEnd: item.period_end,
          periodType: "periodique",
          status: item.status === "valide" ? "valide" : "analyse",
          variables: snapshot.variables,
          indicators: snapshot.indicators,
        }));
        const ready = consolidated.complete && blockingControls.length === 0;
        if (active) {
          setAnalysis({
            importName: imported.file_name,
            version: imported.version,
            validatedAt: imported.validated_at,
            periodStart: imported.period_start,
            periodEnd: imported.period_end,
            periodType: "periodique",
            durationMonths: consolidated.durationMonths,
            indicators,
            alerts,
            diagnostics,
            controls,
            variables: consolidated.variables,
            ready,
            issues: [
              ...consolidated.issues,
              ...consolidated.warnings,
              ...blockingControls.map((control) => control.message),
              ...(!consolidated.openingBalancesComplete ? ["Les ratios reposant sur les soldes moyens d'ouverture et de clôture ne sont pas pleinement fiables."] : []),
            ],
            comparisonStatus: previousMonth ? "compare" : "aucune_periode_comparable",
            comparisonPeriodEnd: previousMonth?.item.period_end ?? null,
            history: monthlyHistory,
            historyUnavailableCount,
            isRecalculatedPreview: true,
            isUnvalidatedPreview: imported.status === "analyse",
          });
          setLoading(false);
        }
        return;
      } catch (consolidationError) {
        if (active) {
          setError(consolidationError instanceof Error ? consolidationError.message : "La consolidation des balances mensuelles a échoué.");
          setLoading(false);
        }
        return;
      }

      if (latestSnapshot?.ready) {
        const latestHistory = [
          ...history.filter((point) => point.periodEnd !== imported.period_end),
          {
            importName: imported.file_name,
            version: imported.version,
            periodStart: imported.period_start,
            periodEnd: imported.period_end,
            periodType: "periodique",
            status: imported.status === "valide" ? "valide" : "analyse",
            variables: latestSnapshot.variables,
            indicators: latestSnapshot.indicators,
          },
        ].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
        if (active) {
          setAnalysis({
            importName: imported.file_name,
            version: imported.version,
            validatedAt: imported.validated_at,
            periodStart: imported.period_start,
            periodEnd: imported.period_end,
            periodType: "periodique",
            durationMonths: latestSnapshot.durationMonths,
            indicators: latestSnapshot.indicators,
            alerts: latestSnapshot.alerts,
            diagnostics: latestSnapshot.diagnostics,
            controls: latestSnapshot.controls,
            variables: latestSnapshot.variables,
            ready: latestSnapshot.ready,
            issues: latestSnapshot.issues,
            comparisonStatus: latestSnapshot.comparisonStatus ?? "aucune_periode_comparable",
            comparisonPeriodEnd: latestSnapshot.comparisonPeriodEnd ?? null,
            history: latestHistory,
            historyUnavailableCount,
            isRecalculatedPreview: false,
            isUnvalidatedPreview: imported.status === "analyse",
          });
          setLoading(false);
        }
        return;
      }

      let storedLines: BalanceLineDraft[];
      try {
        storedLines = await loadAllBalanceLines(imported.id);
      } catch (linesError) {
        if (active) {
          setError((linesError as Error).message);
          setLoading(false);
        }
        return;
      }

      if (storedLines.length === 0) {
        if (active) {
          setError("La balance de référence ne contient aucune ligne exploitable.");
          setLoading(false);
        }
        return;
      }

      const metadata = (imported.column_mapping ?? {}) as Record<string, unknown>;
      const assignmentsSource = (metadata["variableAssignments"] ?? {}) as Record<string, string>;
      const assignments = Object.fromEntries(Object.entries(assignmentsSource).map(([row, variable]) => [Number(row), variable]));
      const structurallyAbsent: string[] = Array.isArray(metadata["structurallyAbsentVariables"])
        ? metadata["structurallyAbsentVariables"].filter((value): value is string => typeof value === "string")
        : [];
      const periodType = "periodique" as const;
      const storedExclusions = Array.isArray(imported.excluded_rows) ? imported.excluded_rows as Array<{ source_row?: number; reason?: string }> : [];
      const excludedRows = storedExclusions.map((item) => Number(item.source_row)).filter(Number.isInteger);
      const exclusionReasons = Object.fromEntries(storedExclusions.map((item) => [Number(item.source_row), item.reason ?? ""]));
      const periodMonths = countInclusiveMonths(imported.period_start, imported.period_end) ?? 1;
      const mapping = Object.fromEntries(
        ["account_number", "account_label", "opening_debit", "opening_credit", "period_debit", "period_credit", "closing_debit", "closing_credit"]
          .filter((key) => typeof metadata[key] === "number")
          .map((key) => [key, metadata[key]]),
      ) as BalanceColumnMapping;
      const lines = storedLines;
      const legacyMapping = normalizeLegacySyscohadaAssignments(lines, assignments, excludedRows);
      Object.assign(assignments, legacyMapping.assignments);
      const aggregation = aggregateMappedBalanceLines(lines, {
        mapping,
        assignments,
        excludedSourceRows: excludedRows,
        exclusionReasons,
        periodType,
        periodMonths,
      });
      const rawSummary = imported.summary && typeof imported.summary === "object"
        ? imported.summary as Record<string, unknown>
        : {};
      const rawSnapshot = rawSummary["financialSnapshot"] && typeof rawSummary["financialSnapshot"] === "object"
        ? rawSummary["financialSnapshot"] as Record<string, unknown>
        : {};
      // A prior 1.3.1 analysis with an explicit list of absent posts and ready=true
      // records the user's whole-balance confirmation. Preserve that declaration
      // for later dictionary additions; never infer it from an empty list.
      const completenessConfirmed = metadata["completenessConfirmed"] === true || (
        metadata["completenessConfirmed"] === undefined &&
        rawSnapshot["engineVersion"] === "1.3.1" &&
        rawSnapshot["ready"] === true &&
        structurallyAbsent.length > 0
      );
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
      const derived = deriveFinancialVariables(aggregation.variables, structurallyAbsent, periodType);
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
        periodType,
      };
      const comparablePrevious = findComparableHistoryPoint(history, {
        periodStart: imported.period_start,
        periodEnd: imported.period_end,
        periodType,
        variables: derived.variables,
      }, 1);
      const previousFinancialPeriod: FinancialPeriod | undefined = comparablePrevious ? {
        variables: comparablePrevious.variables,
        durationMonths: getPeriodDurationMonths(comparablePrevious.periodStart, comparablePrevious.periodEnd),
        periodType,
        tftProvided: false,
      } : undefined;
      const indicators = calculateFinancialIndicators(financialPeriod, previousFinancialPeriod);
      const diagnostics = evaluateFinancialDiagnostics(financialPeriod, previousFinancialPeriod, indicators);
      const alerts = evaluateFinancialAlerts(financialPeriod, previousFinancialPeriod, indicators, diagnostics);
      const controls = evaluateFinancialControls(financialPeriod, indicators, previousFinancialPeriod);
      const blockingControls = controls.filter((control) =>
        control.severity === "critique" &&
        (control.status === "ecart" || (control.id === "CTRL001" && control.status === "non_calculable")),
      );
      const missingDirectVariables = SYSCOHADA_VARIABLES.filter((item) =>
        item.statement !== "TFT" &&
        !DERIVED_FINANCIAL_VARIABLE_IDS.has(item.id) &&
        aggregation.variables[item.id] === undefined &&
        !structurallyAbsent.includes(item.id),
      );
      const completenessMessage = missingDirectVariables.length > 0
        ? `Postes SYSCOHADA non présents et non confirmés comme absents : ${missingDirectVariables.map((item) => item.label).join(", ")}.`
        : null;
      const derivedMissingMessage = derived.missingIds.includes("V207")
        ? "Le résultat cumulé de l’exercice (compte 12) n’est pas présent. FISFIN ne le remplace pas par le résultat du seul mois ; les ratios de capitaux propres et le FRNG restent masqués."
        : derived.missingIds.length > 0
          ? "Certains sous-totaux du bilan ne peuvent pas être reconstitués à partir des postes disponibles."
          : null;
      const recalculatedReady = aggregation.readyToCalculate && blockingControls.length === 0 && missingDirectVariables.length === 0 && derived.missingIds.length === 0;
      const recalculatedIssues = [
        ...legacyMapping.corrections,
        ...aggregation.issues,
        ...(completenessMessage ? [completenessMessage] : []),
        ...(derivedMissingMessage ? [derivedMissingMessage] : []),
        ...blockingControls.map((control) => control.message),
      ];

      if (active) {
        setAnalysis({
          importName: imported.file_name,
          version: imported.version,
          validatedAt: imported.validated_at,
          periodStart: imported.period_start,
          periodEnd: imported.period_end,
          periodType,
          durationMonths: aggregation.durationMonths,
          indicators,
          alerts,
          diagnostics,
          controls,
          variables: derived.variables,
          ready: recalculatedReady,
          issues: recalculatedIssues,
          comparisonStatus: previousFinancialPeriod ? "compare" : "aucune_periode_comparable",
          comparisonPeriodEnd: comparablePrevious?.periodEnd ?? null,
          history: [
            ...history.filter((point) => point.periodEnd !== imported.period_end),
            {
              importName: imported.file_name,
              version: imported.version,
              periodStart: imported.period_start,
              periodEnd: imported.period_end,
              periodType,
              status: imported.status === "valide" ? "valide" : "analyse",
              variables: derived.variables,
              indicators,
            },
          ].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd)),
          historyUnavailableCount,
          isRecalculatedPreview: true,
          isUnvalidatedPreview: imported.status === "analyse",
        });
        setLoading(false);
      }
    }
    void loadAnalysis().catch((analysisError: unknown) => {
      if (!active) return;
      const message = analysisError instanceof Error ? analysisError.message : "Une erreur inattendue a interrompu le calcul financier.";
      setError(message);
      setLoading(false);
    });
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id, reload, selectedPeriodEnd]);

  if (ws.loading || loading) return <div className="space-y-4"><PageHeader title="Analyse financière" subtitle="Chargement des données comptables…" /><Panel><p className="text-sm text-muted-foreground">Lecture de la balance de référence et recalcul des indicateurs.</p></Panel></div>;

  if (!ws.activeCompany || !ws.activeFiscalYear) {
    return <div className="space-y-4"><PageHeader title="Analyse financière" subtitle="Entreprise ou exercice non sélectionné." /><Panel><p className="text-sm text-muted-foreground">Sélectionnez une entreprise et un exercice comptable pour accéder à l’analyse.</p></Panel></div>;
  }

  if (error) {
    return <div className="space-y-4"><PageHeader title="Analyse financière" subtitle={ws.activeCompany.name} /><Panel><p className="text-sm text-destructive">{error}</p><Button className="mt-4" variant="outline" onClick={() => setReload((value) => value + 1)}><RefreshCw className="mr-2 h-4 w-4" />Réessayer</Button></Panel></div>;
  }

  if (!analysis) {
    return <div className="space-y-4">
      <PageHeader title="Analyse financière" subtitle={ws.activeCompany.name + " · Exercice " + ws.activeFiscalYear.label} />
      <Panel>
        <div className="mx-auto max-w-xl py-8 text-center">
          <BarChart3 className="mx-auto h-10 w-10 text-muted-foreground" />
          <h2 className="mt-4 text-lg font-semibold">Aucune balance de référence</h2>
          <p className="mt-2 text-sm text-muted-foreground">Importez une balance Excel, vérifiez les anomalies puis validez-la. Les indicateurs seront calculés à partir de cette version de référence.</p>
          <Button asChild variant="brand" className="mt-5"><Link to="/imports"><Upload className="mr-2 h-4 w-4" />Importer une balance</Link></Button>
        </div>
      </Panel>
    </div>;
  }

  const previousPoint = analysis.comparisonPeriodEnd
    ? analysis.history.find((point) => point.periodEnd === analysis.comparisonPeriodEnd) ?? null
    : null;
  const comparisonPeriodLabel = previousPoint
    ? new Date(previousPoint.periodEnd + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })
    : null;
  const previousValue = (id: string): number | null => {
    if (!previousPoint) return null;
    if (["V310","V321","V323","V342","V401"].includes(id)) {
      const value = previousPoint.variables[id];
      return typeof value === "number" ? value : null;
    }
    const value = previousPoint.indicators[id as IndicatorId]?.value;
    return typeof value === "number" ? value : null;
  };
  const cardValue = (id: string): number | null => {
    if (["V310","V321","V323","V342","V401"].includes(id)) {
      const value = analysis.variables[id];
      return typeof value === "number" ? value : null;
    }
    const value = analysis.indicators[id as IndicatorId]?.value;
    return typeof value === "number" ? value : null;
  };
  const comparisonMarkup = (id: string, current: number | null, unit: string) => {
    const prior = previousValue(id);
    if (current === null || prior === null) return <span className="text-[10px] font-medium text-slate-400">Comparaison indisponible</span>;
    const delta = current - prior;
    const isRate = unit === "%" || unit === "ratio";
    const change = isRate ? delta : (prior === 0 ? null : (delta / Math.abs(prior)) * 100);
    const favorable = id === "IND016" ? delta <= 0 : id === "IND010" || id === "IND011" ? delta >= 0 : delta >= 0;
    const tone = delta === 0 ? "text-slate-500" : favorable ? "text-emerald-700" : "text-red-700";
    const amount = isRate
      ? (delta > 0 ? "+" : "") + delta.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + (unit === "%" ? " pt" : "")
      : change === null ? "Écart " + formatFinancialValue(delta, unit, currencyLabel) : (change > 0 ? "+" : "") + change.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " %";
    return <span className={"text-[10px] font-bold " + tone}>{delta > 0 ? "↑ " : delta < 0 ? "↓ " : "• "}{amount}</span>;
  };
  const executiveCards = [
    { id: "V310", label: "Chiffre d’affaires", description: "Activité réalisée sur la période.", value: cardValue("V310"), unit: "FCFA", icon: TrendingUp },
    { id: "V321", label: "Valeur ajoutée", description: "Richesse créée par l’entreprise.", value: cardValue("V321"), unit: "FCFA", icon: Gem },
    { id: "V323", label: "EBE", description: "Performance opérationnelle.", value: cardValue("V323"), unit: "FCFA", icon: Gauge },
    { id: "V342", label: "Résultat net", description: "Bénéfice ou perte de la période.", value: cardValue("V342"), unit: "FCFA", icon: Trophy },
    { id: "V401", label: "CAF", description: "Ressources internes générées.", value: cardValue("V401"), unit: "FCFA", icon: Database },
    { id: "IND013", label: "FRNG", description: "Ressources stables disponibles.", value: cardValue("IND013"), unit: "FCFA", icon: ShieldCheck },
    { id: "IND016", label: "BFR", description: "Besoin de financement du cycle.", value: cardValue("IND016"), unit: "FCFA", icon: Scale },
    { id: "IND017", label: "Trésorerie nette", description: "Position nette de trésorerie.", value: cardValue("IND017"), unit: "FCFA", icon: Wallet },
  ];
  const activityHistory = analysis.history.slice(-12).map((point) => ({
    period: new Date(point.periodEnd + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" }),
    ca: point.variables.V310 ?? null,
    ebe: point.variables.V323 ?? null,
    result: point.variables.V342 ?? null,
  }));
  const structureHistory = analysis.history.slice(-12).map((point) => ({
    period: new Date(point.periodEnd + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" }),
    frng: point.indicators.IND013?.value ?? null,
    bfr: point.indicators.IND016?.value ?? null,
    treasury: point.indicators.IND017?.value ?? null,
  }));
  const profitabilityChartRows = [
    { name: "Marge commerciale", value: analysis.indicators.IND003.value },
    { name: "Marge d’EBE", value: analysis.indicators.IND005.value },
    { name: "Marge nette", value: analysis.indicators.IND008.value },
    { name: "ROE", value: analysis.indicators.IND010.value },
    { name: "ROA", value: analysis.indicators.IND011.value },
  ].filter((item): item is {name:string;value:number} => typeof item.value === "number");
  const activityChartData = activityHistory.slice(-activityRange);
  const structureChartData = structureHistory.slice(-structureRange);
  const visibleProfitabilityRows = profitabilityChartRows.filter((item) =>
    profitabilityScope === "all" ||
    (profitabilityScope === "margins" && ["Marge commerciale", "Marge d’EBE", "Marge nette"].includes(item.name)) ||
    (profitabilityScope === "returns" && ["ROE", "ROA"].includes(item.name))
  );
  const profitabilityScale = Math.max(60, Math.ceil(Math.max(0, ...visibleProfitabilityRows.map((item) => Math.abs(item.value))) / 15) * 15);
  const verificationItems = Object.entries(analysis.indicators)
    .filter(([, item]) => item.status === "a_verifier")
    .map(([id, item]) => ({ id, name: getFinancialIndicatorName(id as IndicatorId), explanation: item.explanation, value: item.value, unit: item.unit }));
  const reservedIndicators = verificationItems.filter((item) => item.value !== null);
  // Vue de pilotage : conserver les indicateurs utiles à la lecture financière.
  // Les autres restent calculés et disponibles dans le moteur, sans encombrer cette liste.
  const priorityCalculatedIds: IndicatorId[] = [
    "IND003", "IND004", "IND005", "IND006", "IND007", "IND008",
    "IND012", "IND013", "IND014", "IND016", "IND017", "IND018",
    "IND021", "IND030",
  ];
  const calculatedWithoutReserve = priorityCalculatedIds
    .filter((id) => analysis.indicators[id]?.status === "calcule")
    .map((id) => {
      const item = analysis.indicators[id];
      return { id, name: getFinancialIndicatorName(id), explanation: item.explanation, value: item.value, unit: item.unit };
    });
  const nonCalculableIndicators = Object.entries(analysis.indicators)
    .filter(([, item]) => item.status === "non_calculable")
    .map(([id, item]) => ({ id, name: getFinancialIndicatorName(id as IndicatorId), explanation: item.explanation, value: item.value, unit: item.unit }));
  const stockDuration = analysis.indicators.IND023;
  const calculatedCount = Object.values(analysis.indicators).filter((item) => item.status === "calcule").length;
  const toVerifyCount = Object.values(analysis.indicators).filter((item) => item.status === "a_verifier").length;
  const calculatedWithReservationsCount = Object.values(analysis.indicators).filter((item) => item.status === "a_verifier" && item.value !== null).length;
  const reviewWithoutValueCount = toVerifyCount - calculatedWithReservationsCount;
  const unavailableCount = Object.values(analysis.indicators).filter((item) => item.status === "non_calculable").length;
  const anomalyCount = analysis.controls.filter((item) => item.status === "ecart").length;
  const financialStatus = (id: string, value: number | null) => value === null ? "Non disponible" : id === "IND016" ? (value > 0 ? "À surveiller" : "Favorable") : id === "IND013" ? (value > 0 ? "Équilibré" : "À surveiller") : id === "IND017" ? (value > 0 ? "Confortable" : "À surveiller") : value >= 0 ? "Favorable" : "À surveiller";
  const priorityItems = [
    ...analysis.diagnostics.map((item) => ({ ...item, kind: "Diagnostic" })),
    ...analysis.alerts.map((item) => ({ ...item, kind: "Alerte", recommendation: "" })),
  ].sort((a, b) => ({ info: 1, attention: 2, critique: 3 }[b.severity] - { info: 1, attention: 2, critique: 3 }[a.severity]));
  const strengthCandidates = [
    analysis.variables.V323 > 0 ? { message: "L’activité dégage un excédent brut d’exploitation positif sur la période." } : null,
    analysis.variables.V342 > 0 ? { message: "L’entreprise réalise un résultat net bénéficiaire sur la période." } : null,
    analysis.indicators.IND013.value !== null && Number(analysis.indicators.IND013.value) > 0 ? { message: "Les ressources stables couvrent les emplois durables : le FRNG est positif." } : null,
    analysis.indicators.IND017.value !== null && Number(analysis.indicators.IND017.value) > 0 ? { message: "La trésorerie nette ressort positive à la date de clôture." } : null,
    analysis.indicators.IND008.value !== null && Number(analysis.indicators.IND008.value) > 0 ? { message: "La marge nette est positive : une part du chiffre d’affaires est conservée en résultat." } : null,
  ].filter((item): item is { message: string } => item !== null);
  const strongItems = strengthCandidates.slice(0, 3);
  const attentionCandidates = [
    ...priorityItems.filter((item) => item.severity === "attention" || item.severity === "critique").map((item) => ({ message: item.message })),
    ...(analysis.variables.V323 < 0 ? [{ message: "L’EBE est négatif : l’activité ne couvre pas ses charges opérationnelles courantes." }] : []),
    ...(analysis.variables.V342 < 0 ? [{ message: "Le résultat net est déficitaire sur la période." }] : []),
    ...(analysis.indicators.IND013.value !== null && Number(analysis.indicators.IND013.value) < 0 ? [{ message: "Le FRNG négatif indique qu’une partie des emplois durables est financée par des ressources à court terme." }] : []),
    ...(analysis.indicators.IND017.value !== null && Number(analysis.indicators.IND017.value) < 0 ? [{ message: "La trésorerie nette est négative : le financement de court terme doit être surveillé." }] : []),
    ...(analysis.indicators.IND018.value !== null && Number(analysis.indicators.IND018.value) < 1 ? [{ message: "La liquidité générale est inférieure à 1 : l’actif circulant et la trésorerie ne couvrent pas les dettes à court terme." }] : []),
  ];
  const attentionItems = attentionCandidates.filter((item, index, all) => all.findIndex((candidate) => candidate.message === item.message) === index).slice(0, 3);
  const recommendationItems = [
    ...priorityItems
      .filter((item) => Boolean(item.recommendation?.trim()))
      .map((item) => ({ title: item.name, detail: item.recommendation })),
    ...(analysis.variables.V342 < 0 ? [{ title: "Résultat déficitaire", detail: "Analyser les principales charges et les produits du mois, puis isoler les postes responsables du déficit avant de définir un plan d’action." }] : []),
    ...(typeof analysis.indicators.IND017.value === "number" && analysis.indicators.IND017.value < 0 ? [{ title: "Trésorerie nette négative", detail: "Établir un prévisionnel de trésorerie à court terme, prioriser les encaissements et négocier les échéances fournisseurs." }] : []),
    ...(typeof analysis.indicators.IND013.value === "number" && analysis.indicators.IND013.value < 0 ? [{ title: "FRNG négatif", detail: "Examiner le financement des immobilisations et renforcer les ressources stables pour couvrir les emplois durables." }] : []),
    ...(typeof analysis.indicators.IND018.value === "number" && analysis.indicators.IND018.value < 1 ? [{ title: "Liquidité générale insuffisante", detail: "Suivre les échéances à court terme et accélérer le recouvrement des créances pour améliorer la couverture des dettes." }] : []),
    ...(reservedIndicators.some((item) => item.id === "IND010" || item.id === "IND011") ? [{ title: "Interprétation des rendements", detail: "Le ROE et le ROA calculés sur une balance mensuelle sont des taux périodiques non annualisés. Ne pas les comparer directement à des ratios annuels ; privilégier une lecture sur douze mois." }] : []),
    ...(reservedIndicators.some((item) => item.id === "IND024" || item.id === "IND025") ? [{ title: "Homogénéiser les bases TTC / HT", detail: "Les délais clients et fournisseurs sont provisoires tant que les encours TTC ne sont pas rapprochés de flux TTC comparables. Vérifier les bases de calcul avant toute décision sur les délais." }] : []),
    ...(reservedIndicators.some((item) => item.id === "IND022") ? [{ title: "CAF annualisée", detail: "La capacité de remboursement extrapole la CAF mensuelle sur douze mois. Confirmer la tendance sur plusieurs mois avant de l'utiliser comme capacité annuelle constatée." }] : []),
  ].filter((item, index, all) => all.findIndex((candidate) => candidate.title === item.title) === index).slice(0, 3);
  if (recommendationItems.length === 0) recommendationItems.push({
    title: "Maintenir le suivi financier",
    detail: analysis.comparisonPeriodEnd
      ? "Comparer chaque clôture mensuelle à la période précédente et surveiller les marges, le BFR et la trésorerie."
      : "La comparaison nécessite une période mensuelle antérieure validée ; poursuivre le suivi pour confirmer la tendance.",
  });
  const marginNet = analysis.indicators.IND008;
  const netMarginValue = typeof marginNet.value === "number" ? marginNet.value : null;
  const ebeMarginValue = typeof analysis.indicators.IND005.value === "number" ? analysis.indicators.IND005.value : null;
  const frngValue = typeof analysis.indicators.IND013.value === "number" ? analysis.indicators.IND013.value : null;
  const bfrValue = typeof analysis.indicators.IND016.value === "number" ? analysis.indicators.IND016.value : null;
  const treasuryValue = typeof analysis.indicators.IND017.value === "number" ? analysis.indicators.IND017.value : null;
  const equilibriumParts = buildFunctionalEquilibriumBreakdown(frngValue, bfrValue, treasuryValue)
    .map((part) => ({ ...part, color: part.label === "BFR" ? "#9CC8F5" : "#159947" }));
  const equilibriumDonut = equilibriumParts.length === 2
    ? `conic-gradient(${equilibriumParts[0]!.color} 0% ${equilibriumParts[0]!.share}%, ${equilibriumParts[1]!.color} ${equilibriumParts[0]!.share}% 100%)`
    : "conic-gradient(#E8EDF5 0% 100%)";
  const liquidityValue = typeof analysis.indicators.IND018.value === "number" ? analysis.indicators.IND018.value : null;
  const readingItems = [
    { label: "Marge nette", value: formatFinancialValue(netMarginValue, "%", currencyLabel), tone: netMarginValue === null ? "muted" : netMarginValue < 0 ? "warning" : "positive",
      interpretation: netMarginValue === null ? "Non interprétable : le résultat net ou le chiffre d’affaires nécessaire au calcul manque." : netMarginValue < 0 ? "Pour 100 FCFA de chiffre d’affaires, l’entreprise enregistre une perte nette d’environ " + Math.abs(netMarginValue).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " FCFA." : "Pour 100 FCFA de chiffre d’affaires, l’entreprise conserve environ " + netMarginValue.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " FCFA de résultat net.",
      action: netMarginValue === null ? "Compléter les postes du compte de résultat." : netMarginValue < 0 ? "Examiner les charges d’exploitation, les frais financiers et les éléments non récurrents." : "Suivre l’évolution de cette marge sur les prochains mois et la rapprocher de la structure des charges." },
    { label: "Marge d’EBE", value: formatFinancialValue(ebeMarginValue, "%", currencyLabel), tone: ebeMarginValue === null ? "muted" : ebeMarginValue < 0 ? "warning" : "positive",
      interpretation: ebeMarginValue === null ? "Les données ne permettent pas de mesurer la performance opérationnelle." : ebeMarginValue < 0 ? "L’activité ne génère pas suffisamment de ressources pour couvrir les charges prises en compte dans l’EBE." : "L’entreprise génère " + ebeMarginValue.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " FCFA d’EBE pour 100 FCFA de chiffre d’affaires.",
      action: ebeMarginValue === null ? "Vérifier les postes nécessaires au calcul de l’EBE." : ebeMarginValue < 0 ? "Analyser la valeur ajoutée, les charges de personnel et les autres charges opérationnelles." : "Surveiller la progression de l’EBE par rapport au chiffre d’affaires." },
    { label: "Équilibre FRNG / BFR", value: frngValue === null || bfrValue === null ? "Partiellement disponible" : formatFinancialValue(frngValue - bfrValue, "FCFA", currencyLabel), tone: frngValue === null || bfrValue === null ? "muted" : frngValue - bfrValue < 0 ? "warning" : "positive",
      interpretation: frngValue === null || bfrValue === null ? "Le FRNG ou le BFR manque : l’équilibre de financement ne peut pas être conclu." : frngValue - bfrValue < 0 ? "Le BFR dépasse le FRNG. Le cycle d’exploitation absorbe davantage de ressources que le financement stable disponible." : "Le FRNG couvre le BFR. L’équilibre fonctionnel dégage une trésorerie nette positive ou nulle.",
      action: frngValue === null || bfrValue === null ? "Compléter les postes du bilan nécessaires au calcul du FRNG et du BFR." : frngValue - bfrValue < 0 ? "Agir sur le besoin d’exploitation et examiner les ressources de financement stables." : "Préserver cet équilibre en pilotant les stocks, les créances clients et les dettes fournisseurs." },
    { label: "Liquidité générale", value: formatFinancialValue(liquidityValue, "x", currencyLabel), tone: liquidityValue === null ? "muted" : liquidityValue < 1 ? "warning" : "positive",
      interpretation: liquidityValue === null ? "La couverture des dettes à court terme ne peut pas être évaluée avec les données disponibles." : liquidityValue < 1 ? "L’actif circulant et la trésorerie disponibles sont inférieurs aux dettes à court terme." : "L’actif circulant et la trésorerie représentent " + liquidityValue.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " fois les dettes à court terme.",
      action: liquidityValue === null ? "Compléter les postes d’actif et de passif circulants." : liquidityValue < 1 ? "Suivre les échéances à court terme et renforcer le recouvrement des créances." : "Interpréter ce ratio avec les délais réels d’encaissement et de règlement." },
    { label: "Trésorerie nette", value: formatFinancialValue(treasuryValue, "FCFA", currencyLabel), tone: treasuryValue === null ? "muted" : treasuryValue < 0 ? "warning" : "positive",
      interpretation: treasuryValue === null ? "La position nette de trésorerie n’est pas calculable." : treasuryValue < 0 ? "La trésorerie-passif excède la trésorerie-actif : l’entreprise dépend de financements de trésorerie." : "La trésorerie-actif couvre la trésorerie-passif à la date de clôture.",
      action: treasuryValue === null ? "Vérifier les comptes de trésorerie et les concours bancaires." : treasuryValue < 0 ? "Sécuriser les encaissements et négocier les conditions de financement à court terme." : "Maintenir un suivi des flux et des échéances pour préserver cette position." },
  ];
  const balanceIds: IndicatorId[] = ["IND013", "IND016", "IND017"];
  const reliabilityText = anomalyCount === 0 && analysis.ready
    ? "Données globalement fiables pour une analyse pertinente."
    : "Certaines données doivent être vérifiées avant de conclure.";
  const updatedAt = analysis.validatedAt
    ? new Date(analysis.validatedAt).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : formatDate(analysis.periodEnd);

  const periodLabel = new Date(analysis.periodEnd + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  const updatedLabel = analysis.validatedAt ? new Date(analysis.validatedAt).toLocaleString("fr-FR", { day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit" }) : formatDate(analysis.periodEnd);
  const activityTakeaway = previousPoint
    ? "Le chiffre d’affaires " + (typeof analysis.variables.V310==="number" && typeof previousPoint.variables.V310==="number" && analysis.variables.V310>=previousPoint.variables.V310 ? "progresse" : "recule") + " par rapport à la période comparable. Vérifiez la contribution de l’EBE et du résultat net."
    : "Une seule période est disponible. Les montants décrivent la situation observée, sans permettre de conclure à une hausse ou à une baisse.";
  const profitabilityAppreciation = netMarginValue===null ? "La rentabilité ne peut pas être appréciée complètement avec les données disponibles." : netMarginValue<0 ? "La marge nette est négative. L’analyse des charges et des produits doit être prioritaire." : "La marge nette est positive à " + netMarginValue.toLocaleString("fr-FR",{maximumFractionDigits:2}) + " %. L’entreprise conserve une part de son chiffre d’affaires en résultat.";
  const balanceMax = Math.max(1,...[frngValue,bfrValue,treasuryValue].filter((v):v is number=>v!==null).map(v=>Math.abs(v)));
  const diagnosticStrength = strongItems[0]?.message ?? "Aucun point fort ne peut être confirmé avec les indicateurs disponibles.";
  const diagnosticAttention = attentionItems[0]?.message ?? "Aucun risque financier prioritaire n’a été détecté sur la période. Cette conclusion ne préjuge pas de la fiabilité des indicateurs à vérifier.";
  const diagnosticVerify = verificationItems[0]
    ? `${calculatedWithReservationsCount} indicateurs disposent d’une valeur calculée avec réserve ; ${reviewWithoutValueCount} restent à résoudre et ${unavailableCount} sont non calculables. Exemple de réserve — ` + verificationItems[0].name + " : " + (verificationItems[0].explanation || "données à vérifier.") + (verificationItems[0].id === "IND003" ? " Formule : V304 / V301. Vérifier les comptes de marchandises et leurs affectations ; seuls les postes explicitement confirmés absents sont traités à zéro." : "")
    : "Aucun indicateur n’est actuellement signalé à vérifier.";
  const revenue = cardValue("V310");
  const netResult = cardValue("V342");
  const netMargin = netMarginValue;
  const roe = typeof analysis.indicators.IND010.value === "number" ? analysis.indicators.IND010.value : null;
  const autonomy = typeof analysis.indicators.IND012.value === "number" ? analysis.indicators.IND012.value : null;
  const displayMoney = (value: number | null) => value === null ? "Non disponible" : formatFinancialValue(value, "FCFA", currencyLabel);
  const displayRate = (value: number | null) => value === null ? "—" : value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " %";
  const bfrText = bfrValue === null ? "Non calculable" : displayMoney(bfrValue);
  const frngText = frngValue === null ? "—" : displayMoney(frngValue);
  const treasuryText = displayMoney(treasuryValue);
  // Structure du passif calculée à partir des montants réels du bilan.
  const equityAmount = typeof analysis.variables.V210 === "number" && Number.isFinite(analysis.variables.V210) ? analysis.variables.V210 : null;
  const totalLiabilitiesAmount = typeof analysis.variables.V226 === "number" && Number.isFinite(analysis.variables.V226) ? analysis.variables.V226 : null;
  const otherLiabilitiesAmount = equityAmount !== null && totalLiabilitiesAmount !== null ? totalLiabilitiesAmount - equityAmount : null;
  const structureTotal = equityAmount !== null && otherLiabilitiesAmount !== null && equityAmount >= 0 && otherLiabilitiesAmount >= 0
    ? equityAmount + otherLiabilitiesAmount : null;
  const structureParts = structureTotal !== null && structureTotal > 0
    ? [
        { label: "Capitaux propres", amount: equityAmount as number, color: "#0A2A5E" },
        { label: "Autres passifs", amount: otherLiabilitiesAmount as number, color: "#9CC8F5" },
      ].map((part) => ({ ...part, share: part.amount / structureTotal * 100 }))
    : [];
  const structureDonut = structureParts.length === 2
    ? `conic-gradient(${structureParts[0]!.color} 0% ${structureParts[0]!.share}%, ${structureParts[1]!.color} ${structureParts[0]!.share}% 100%)`
    : "conic-gradient(#E8EDF5 0% 100%)";
  const autonomyValue = autonomy === null ? 0 : Math.max(0, Math.min(100, autonomy));
  const structureValue = structureParts.length === 2 ? structureParts[0]!.share : autonomyValue;
  const chartRows = activityChartData;
  const ratioRows = buildProfitabilityIndicatorRows({
    netMargin, roe,
    roa: typeof analysis.indicators.IND011.value === "number" ? analysis.indicators.IND011.value : null,
    previousNetMargin: previousValue("IND008"),
    previousRoe: previousValue("IND010"),
    previousRoa: previousValue("IND011"),
  });
  const kpis = [
    { id: "V310", label: "Chiffre d’affaires", value: revenue, unit: "FCFA", icon: TrendingUp, tone: "blue", change: previousValue("V310") },
    { id: "V342", label: "Résultat net", value: netResult, unit: "FCFA", icon: Database, tone: "green", change: previousValue("V342") },
    { id: "IND008", label: "Marge nette", value: netMargin, unit: "%", icon: CircleDollarSign, tone: "purple", change: previousValue("IND008") },
    { id: "IND017", label: "Trésorerie nette", value: treasuryValue, unit: "FCFA", icon: ShieldCheck, tone: "teal", change: previousValue("IND017") },
  ];
  return (
    <main className="fisfin-analysis fa-dashboard">
      <style>{String.raw`
        .fa-dashboard{display:flex;flex-direction:column;width:100%;min-height:100vh;padding:28px;background:linear-gradient(180deg,#EEF4FC 0%,#F7FAFD 100%);color:#0A2A5E;font-family:Inter,ui-sans-serif,system-ui,sans-serif;gap:18px;box-sizing:border-box}
        .fa-dashboard:before{content:"";position:fixed;z-index:0;top:0;right:0;width:38vw;height:260px;pointer-events:none;opacity:.055;background:linear-gradient(135deg,transparent 10%,#1450B4 10% 13%,transparent 13% 20%,#2E7DE0 20% 23%,transparent 23%),linear-gradient(90deg,transparent 0 8%,#1450B4 8% 10%,transparent 10% 18%,#1450B4 18% 21%,transparent 21%);filter:blur(12px)}
        .fa-dashboard>*{position:relative;z-index:1}
        .fa-exec-head{display:flex;align-items:flex-start;justify-content:space-between;gap:22px;padding:0 0 4px}
        .fa-exec-title-wrap{display:flex;align-items:flex-start;gap:14px;min-width:300px}
        .fa-exec-title-icon{width:4px;height:68px;flex:none;background:#1450B4;border-radius:4px;font-size:0}
        .fa-exec-title-icon svg{display:none}
        .fa-page-title{margin:0;color:#0A2A5E;font-size:38px;font-weight:850;letter-spacing:-.045em;line-height:1.08}
        .fa-page-subtitle{margin:8px 0 0;color:#5B6B82;font-size:16px}
        .fa-exec-title-wrap:before{content:"FISFIN / ESPACE FINANCIER";position:absolute;margin:0 0 0 18px;transform:translateY(-2px);color:#71829a;font-size:11px;font-weight:750;letter-spacing:.13em}
        .fa-exec-title-wrap>div:last-child{padding-top:18px}
        .fa-exec-meta{display:flex;align-items:center;justify-content:flex-end;gap:9px;flex-wrap:wrap;background:transparent;padding:0}
        .fa-meta-item,.fa-status{height:44px;display:flex;align-items:center;gap:9px;padding:0 13px;border:1px solid #DCE7F5;border-radius:10px;background:#fff;color:#0A2A5E;box-shadow:0 3px 12px rgba(20,80,180,.05)}
        .fa-meta-item>svg,.fa-status>svg{width:16px;height:16px;color:#1450B4}
        .fa-meta-item span{font-size:12px;color:#5B6B82;white-space:nowrap}
        .fa-meta-item strong{font-size:13px;color:#0A2A5E}
        .fa-meta-item:nth-child(2) span,.fa-meta-item:nth-child(3){font-weight:750}
        .fa-status{font-size:13px;font-weight:800;background:#fff}
        .fa-section{height:100%;min-width:0;overflow:hidden;border:1px solid #DCE7F5;border-radius:16px;background:#fff;box-shadow:0 7px 22px rgba(20,80,180,.07)}
        .fa-section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:54px;padding:14px 18px;background:#fff;color:#0A2A5E;border-bottom:1px solid #edf2f8}
        .fa-section-title{display:flex;align-items:center;gap:10px;margin:0;color:#0A2A5E;font-size:16px;font-weight:800}
        .fa-section-title svg{width:19px;height:19px;color:#1450B4}
        .fa-kpi-section{overflow:visible;border:0;background:transparent;box-shadow:none}
        .fa-kpi-section .fa-section-head{display:none}
        .fa-kpi-groups{padding:0}
        .fa-kpi-grid{display:grid;width:100%;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
        .fa-kpi-card{position:relative;min-height:150px;padding:18px;border:1px solid #DCE7F5;border-radius:16px;background:#fff;box-shadow:0 6px 18px rgba(20,80,180,.06)}
        .fa-kpi-card-top{flex-direction:row;align-items:center;gap:13px}
        .fa-kpi-card-icon{width:52px;height:52px;flex:none;border-radius:50%;color:#fff}
        .fa-kpi-card-icon svg{width:23px;height:23px;color:#fff}
        .fa-kpi-card:nth-child(1) .fa-kpi-card-icon{background:#1450B4}
        .fa-kpi-card:nth-child(2) .fa-kpi-card-icon{background:#159947}
        .fa-kpi-card:nth-child(3) .fa-kpi-card-icon{background:#7654C8}
        .fa-kpi-card:nth-child(4) .fa-kpi-card-icon{background:#12A9A0}
        .fa-kpi-card-label{color:#5B6B82;font-size:13px;font-weight:650}
        .fa-kpi-card-value{margin:12px 0 0;color:#0A2A5E;font-size:26px;font-weight:900;letter-spacing:-.04em;line-height:1.1}
        .fa-kpi-card-foot{display:flex;align-items:center;gap:8px;margin-top:8px;padding:0}
        .fa-kpi-card-description,.fa-kpi-badge{display:none}
        .fa-kpi-comparison{margin:0;color:#159947;font-size:12px;font-weight:750}
        .fa-kpi-card:after{content:"";position:absolute;right:14px;bottom:13px;width:76px;height:30px;opacity:.7;background:linear-gradient(165deg,transparent 0 16%,#d6f1e3 17% 22%,transparent 23% 39%,#d6f1e3 40% 45%,transparent 46% 61%,#d6f1e3 62% 67%,transparent 68%)}
        .fa-exec-grid{display:grid;width:100%;grid-template-columns:minmax(0,46fr) minmax(0,27fr) minmax(0,27fr);gap:16px;align-items:start}
        .fa-exec-grid>.fa-section{min-width:0}
        .fa-activity-section{grid-column:auto}
        .fa-profitability-section{grid-column:auto}
        .fa-analyst-card{padding:20px 19px;border-radius:16px;background:#0A2A5E;color:#fff;box-shadow:0 7px 22px rgba(10,42,94,.16)}
        .fa-analyst-card h2{display:flex;align-items:center;gap:9px;margin:0 0 18px;color:#fff;font-size:16px;font-weight:800}
        .fa-analyst-card h2 svg{color:#FFD45A}
        .fa-analyst-card h3{margin:0 0 12px;color:#fff;font-size:22px;font-weight:850;line-height:1.22}
        .fa-analyst-card>p{margin:0;color:#E7EFFB;font-size:13px;line-height:1.65}
        .fa-analyst-points{display:grid;gap:12px;margin-top:20px}
        .fa-analyst-points span{display:flex;align-items:center;gap:9px;color:#fff;font-size:12px;font-weight:700}
        .fa-analyst-points i{display:grid;width:23px;height:23px;place-items:center;border-radius:50%;background:#173d78;font-style:normal}
        .fa-analyst-points span:nth-child(1) i{color:#52D68C}.fa-analyst-points span:nth-child(2) i{color:#FFB54A}.fa-analyst-points span:nth-child(3) i{color:#75B9FF}
        .fa-filter-chip{border:1px solid #DCE7F5;border-radius:999px;background:#F1F5FA;padding:7px 12px;color:#5B6B82;font-size:11px;font-weight:750;cursor:pointer}
        .fa-filter-chip.active{border-color:#1450B4;background:#1450B4;color:#fff}
        .fa-head-tools{display:flex;gap:5px}
        .fa-chart-body{padding:12px 17px 16px}
        .fa-performance-body{display:block}
        .fa-performance-legend{display:flex;justify-content:center;gap:22px;margin:2px 0 8px}
        .fa-chart-legend span{font-size:11px;color:#5B6B82}
        .fa-chart-area{height:250px}
        .fa-reading,.fa-chart-footnote{display:none}
        .fa-profitability-body{display:block;padding:16px 18px}
        .fa-profit-ratios{display:flex;flex-direction:column}
        .fa-profit-ratio{position:relative;min-height:88px;padding:10px 0 12px;border-bottom:1px solid #edf2f8;font-size:12px;color:#5B6B82}
        .fa-profit-ratio strong{display:block;margin-top:6px;color:#0A2A5E;font-size:23px;font-weight:900}
        .fa-profit-ratio:after{content:"";display:block;height:11px;margin-top:8px;border-radius:10px;background:linear-gradient(90deg,#0A2A5E 0 68%,#9CC8F5 68% 100%)}
        .fa-balance-diagnostic{display:grid;width:100%;grid-template-columns:minmax(0,28fr) minmax(0,24fr) minmax(0,24fr) minmax(0,24fr);gap:16px;align-items:start;grid-auto-rows:min-content}
        .fa-balance-section,.fa-diagnostic-section{min-width:0}
        .fa-balance-grid{display:grid;grid-template-columns:1fr;padding:14px 16px 8px}
        .fa-balance-card{display:none}
        .fa-balance-section .fa-section-head:after,.fa-balance-section .fa-section-head:before{content:none}
        .fa-balance-insight{margin:6px 14px 14px;padding:12px;border:1px solid #dceafa;border-radius:10px;background:#EFF6FF;color:#31547D;font-size:11px;line-height:1.5}
        .fa-balance-insight:before{content:"BFR  "+ " ";font-weight:800}
        .fa-diagnostic-content{padding:5px 16px}
        .fa-diagnostic-row{grid-template-columns:18px minmax(0,1fr);gap:8px;padding:12px 0}
        .fa-diagnostic-row strong{font-size:12px}
        .fa-diagnostic-row p{grid-column:2;font-size:11px;color:#5B6B82}
        .fa-recommendation{display:flex;margin:0 14px 14px;padding:10px;border-radius:9px;background:#EFF6FF;color:#1450B4;font-size:11px}
        .fa-reliability-wrap{display:grid;width:100%;grid-template-columns:minmax(0,72fr) minmax(0,28fr);gap:16px;align-items:stretch}
        .fa-reliability-section{background:#0A2A5E;border-color:#0A2A5E}
        .fa-reliability-section .fa-section-head{background:#0A2A5E;border-color:#234577}
        .fa-reliability-section .fa-section-title{color:#fff}
        .fa-reliability-section .fa-section-title svg{color:#9CC8F5}
        .fa-reliability{grid-template-columns:repeat(5,minmax(0,1fr)) 1.5fr;margin:0 14px 14px;border-color:#294978;background:#0f356f}
        .fa-reliability-cell{border-color:#294978}
        .fa-reliability-cell span{color:#c3d5ef}
        .fa-reliability-cell strong{color:#fff}
        .fa-reliability-cell p{color:#e4eefc}
        .fa-export{min-height:100%;border-radius:16px;background:#fff;border:1px solid #DCE7F5;color:#1450B4;box-shadow:0 6px 18px rgba(20,80,180,.06);font-size:13px}
        .fa-export:hover{background:#f4f8ff;color:#0A2A5E}
        .fa-conclusion{display:flex;align-items:center;gap:26px;min-height:205px;padding:24px;border-radius:16px;background:#0A2A5E;color:#fff}
        .fa-conclusion-art{display:flex;width:34%;min-width:190px;height:150px;align-items:flex-end;justify-content:center;gap:12px;border-radius:12px;background:linear-gradient(145deg,#102f64,#071b40)}
        .fa-conclusion-art i{display:block;width:28px;border-radius:5px 5px 0 0;background:linear-gradient(180deg,#4b9af0,#1450B4);box-shadow:0 0 20px #2e7de055}
        .fa-conclusion-art i:nth-child(1){height:42%}.fa-conclusion-art i:nth-child(2){height:65%}.fa-conclusion-art i:nth-child(3){height:82%}
        .fa-conclusion-copy{flex:1}
        .fa-conclusion-copy h2{margin:0 0 14px;color:#fff;font-size:16px}
        .fa-conclusion-copy h3{margin:0 0 10px;color:#fff;font-size:20px;font-weight:850}
        .fa-conclusion-copy p{margin:0;color:#E7EFFB;font-size:13px;line-height:1.6}
        .fa-methodology{display:flex;flex-direction:column;justify-content:space-between;padding:18px}
        .fa-methodology p{color:#5B6B82;font-size:13px;line-height:1.65}
        .fa-methodology .fa-method-status{align-self:flex-end;padding:7px 12px;border-radius:999px;background:#DDF7E8;color:#159947;font-size:11px;font-weight:800}
        .fa-methodology .fa-method-status.warning{background:#FFF2D9;color:#9A5B00}
        .fa-risk-badge{align-self:center;padding:5px 8px;border-radius:999px;font-size:9px;font-weight:800;white-space:nowrap}.fa-risk-badge.red{background:#FDE8E8;color:#C9353D}.fa-risk-badge.blue{background:#E7F1FF;color:#245FAE}.fa-risk-badge.green{background:#E2F7EA;color:#138444}
        .fa-history-availability{align-self:center;color:#64748b;font-size:11px;font-weight:700}.fa-indicator-status-section{min-width:0}.fa-status-pill{padding:5px 8px;border-radius:999px;background:#eef4fb;color:#31547d;font-size:10px;font-weight:800}.fa-stock-dependency-value{padding:8px 16px 0;color:#0A2A5E;font-size:22px;font-weight:850}.fa-stock-dependency>p{padding:0 16px;color:#5B6B82;font-size:11px;line-height:1.5}.fa-stock-dependency-note{margin-bottom:16px;padding:10px;border-radius:9px;background:#eff6ff;color:#31547d!important}.fa-reserved-intro{margin:0;padding:0 16px 12px;color:#5B6B82;font-size:12px;line-height:1.55}
        .fa-reserved-list{display:grid;gap:0;padding:0 16px 12px}
        .fa-reserved-item{padding:12px 0;border-top:1px solid #E7EDF5}
        .fa-reserved-item>div{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;color:#0A2A5E;font-size:12px}
        .fa-reserved-item>div span{flex:none;font-weight:800}
        .fa-reserved-item p{margin:5px 0 0;color:#5B6B82;font-size:11px;line-height:1.55}
        .fa-recommendation-list{display:grid;padding:10px 14px 14px;gap:15px}.fa-recommendation-list>div{display:flex;align-items:flex-start;gap:10px}.fa-recommendation-list b{display:grid;width:25px;height:25px;flex:none;place-items:center;border-radius:50%;background:#1450B4;color:#fff;font-size:12px}.fa-recommendation-list p{display:grid;gap:4px;margin:0;color:#0A2A5E;font-size:11px;line-height:1.35}.fa-recommendation-list small{color:#7B899D;font-size:10px}
        .fa-balance-section .fa-section-head:before{display:none}
        .fa-balance-section .fa-section-head:after{content:none}
        .fa-balance-grid{display:block}
        .fa-balance-section .fa-balance-grid>div{min-height:138px}
        .fa-balance-section .fa-balance-grid>div>div:first-child{width:105px;height:105px}
        .fa-balance-insight:before{content:none}
        .fa-activity-section .fa-chart-area{height:250px}
        .fa-profit-ratio:after{display:none}
        .fa-profit-ratio{min-height:96px}
        .fa-diagnostic-row{grid-template-columns:18px minmax(0,1fr) auto}
        .fa-diagnostic-row p{grid-column:2}
        @media(max-width:1200px){.fa-exec-grid,.fa-balance-diagnostic{grid-template-columns:1fr}.fa-risk-badge{font-size:10px}}
        @media(max-width:700px){.fa-diagnostic-row{grid-template-columns:18px minmax(0,1fr)}.fa-risk-badge{grid-column:2;justify-self:start}.fa-meta-item:nth-child(3){display:flex}}

        @media(max-width:1200px){.fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-exec-grid,.fa-balance-diagnostic,.fa-reliability-wrap{grid-template-columns:minmax(0,1fr)}.fa-exec-head{flex-direction:column}.fa-exec-meta{justify-content:flex-start}}
        @media(max-width:700px){.fa-dashboard{padding:16px;gap:14px}.fa-page-title{font-size:30px}.fa-page-subtitle{font-size:13px}.fa-exec-title-wrap{min-width:0}.fa-exec-meta{display:grid;width:100%;grid-template-columns:1fr 1fr}.fa-meta-item{padding:0 8px}.fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.fa-kpi-card{padding:13px;min-height:140px}.fa-kpi-card-icon{width:42px;height:42px}.fa-kpi-card-value{font-size:19px}.fa-chart-area{height:220px}.fa-conclusion{flex-direction:column;align-items:stretch}.fa-conclusion-art{width:100%;min-width:0}.fa-reliability{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-reliability-cell:last-child{grid-column:1/-1}}
.fa-dashboard{padding:20px 22px;gap:13px}.fa-kpi-grid{gap:12px}.fa-kpi-card{min-height:124px;padding:14px 16px}.fa-kpi-card-icon{width:44px;height:44px}.fa-kpi-card-value{font-size:23px;margin-top:9px}.fa-exec-grid{grid-template-columns:minmax(0,1.8fr) minmax(260px,1fr) minmax(260px,1fr);gap:12px}.fa-section-head{min-height:46px;padding:11px 14px}.fa-chart-area,.fa-activity-section .fa-chart-area{height:205px}.fa-chart-body{padding:0 12px 10px}.fa-analyst-card{padding:15px}.fa-analyst-card h3{font-size:18px}.fa-analyst-points{gap:8px;margin-top:12px}.fa-balance-diagnostic{grid-template-columns:minmax(0,1.08fr) repeat(3,minmax(0,1fr));gap:12px}.fa-balance-grid{padding:8px 12px 4px}.fa-balance-section .fa-balance-grid>div{min-height:112px}.fa-balance-section .fa-balance-grid>div>div:first-child{width:88px!important;height:88px!important}.fa-balance-insight{margin:4px 10px 10px;padding:9px;font-size:10px}.fa-diagnostic-content{padding:2px 12px}.fa-diagnostic-row{padding:9px 0}.fa-recommendation-list{padding:9px 12px 12px;gap:10px}.fa-reliability-wrap{grid-template-columns:minmax(0,1.65fr) minmax(260px,1fr);gap:12px}.fa-conclusion{min-height:0;padding:18px 20px}.fa-conclusion-copy h2{margin-bottom:9px}.fa-conclusion-copy h3{font-size:18px;margin-bottom:7px}.fa-conclusion-copy p{font-size:12px;line-height:1.5}.fa-methodology{padding:14px}@media(max-width:1450px){.fa-exec-grid{grid-template-columns:minmax(0,1.5fr) minmax(230px,1fr) minmax(230px,1fr)}.fa-balance-diagnostic{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:1200px){.fa-exec-grid,.fa-balance-diagnostic,.fa-reliability-wrap{grid-template-columns:minmax(0,1fr)}}@media(max-width:700px){.fa-dashboard{padding:14px;gap:11px}.fa-kpi-card{min-height:118px;padding:12px}.fa-kpi-card-value{font-size:18px}.fa-chart-area,.fa-activity-section .fa-chart-area{height:205px}.fa-conclusion{padding:16px}}        /* Géométrie desktop calée sur la maquette de référence */
        .fa-dashboard{padding:22px 24px;gap:16px;background:linear-gradient(115deg,#F2F7FD 0%,#F5F9FF 58%,#EAF3FF 100%)}
        .fa-dashboard:before{width:46vw;height:330px;opacity:.11;filter:blur(1px);background:linear-gradient(150deg,transparent 0 43%,rgba(46,125,224,.22) 43.2% 44%,transparent 44.2%),linear-gradient(160deg,transparent 0 51%,rgba(20,80,180,.18) 51.2% 52%,transparent 52.2%),linear-gradient(90deg,transparent 0 34%,rgba(46,125,224,.10) 34% 40%,transparent 40% 44%,rgba(46,125,224,.13) 44% 52%,transparent 52% 56%,rgba(46,125,224,.10) 56% 65%,transparent 65%)}
        .fa-exec-head{gap:14px;padding-bottom:2px}
        .fa-exec-title-icon{height:88px}
        .fa-page-title{font-size:38px;letter-spacing:-.04em}
        .fa-page-subtitle{font-size:16px;margin-top:5px}
        .fa-exec-meta{gap:10px;flex-wrap:nowrap}
        .fa-meta-item,.fa-status{height:40px;padding:0 12px;border-radius:11px}
        .fa-section{border-radius:16px;box-shadow:0 5px 18px rgba(20,80,180,.055)}
        .fa-section-head{min-height:48px;padding:11px 16px}
        .fa-kpi-grid{gap:12px}
        .fa-kpi-card{min-height:104px;padding:12px 14px;border-radius:14px}
        .fa-kpi-card-top{display:flex;flex-direction:row;align-items:center;gap:12px}
        .fa-kpi-card-icon{width:48px;height:48px}
        .fa-kpi-card-label{font-size:13px}
        .fa-kpi-card-value{font-size:25px;margin:6px 0 0}
        .fa-kpi-card-foot{margin-top:5px}
        .fa-exec-grid{grid-template-columns:minmax(0,46fr) minmax(0,23fr) minmax(0,23fr);gap:12px}
        .fa-activity-section .fa-chart-area{height:206px}
        .fa-chart-body{padding:8px 12px 12px}
        .fa-performance-legend{margin:0 0 4px}
        .fa-profitability-chart{display:block;width:100%;height:206px;min-height:206px;padding:4px 8px 10px;box-sizing:border-box}
        .fa-analyst-card{padding:18px 17px;border-radius:16px}
        .fa-analyst-card h2{margin-bottom:14px;font-size:16px}
        .fa-analyst-card h3{font-size:20px;line-height:1.2}
        .fa-analyst-card>p{font-size:13px;line-height:1.55}
        .fa-analyst-points{gap:9px;margin-top:14px}
        .fa-balance-diagnostic{grid-template-columns:minmax(0,28fr) minmax(0,22fr) minmax(0,26fr) minmax(0,24fr);gap:12px}
        .fa-balance-grid{padding:8px 12px 4px}
        .fa-balance-section .fa-balance-grid>div{min-height:130px}
        .fa-balance-section .fa-balance-grid>div>div:first-child{width:104px!important;height:104px!important}
        .fa-balance-insight{margin:5px 12px 12px;padding:10px;font-size:11px}
        .fa-diagnostic-content{padding:3px 13px}
        .fa-diagnostic-row{padding:10px 0;gap:9px}
        .fa-recommendation-list{padding:10px 12px 12px;gap:10px}
        .fa-reliability-wrap{grid-template-columns:minmax(0,72fr) minmax(0,28fr);gap:12px}
        .fa-conclusion{position:relative;min-height:138px;padding:18px 20px;gap:18px;overflow:hidden}
        .fa-conclusion-art{display:flex;position:relative;width:150px;min-width:150px;height:100px;align-items:flex-end;justify-content:center;gap:9px;border-radius:12px;background:radial-gradient(circle at 30% 15%,#1d65b5 0%,#0b2a5b 60%,#061a3b 100%)}
        .fa-conclusion-art:after{content:"";position:absolute;right:10px;top:8px;width:40px;height:40px;border-top:5px solid #69baff;border-right:5px solid #69baff;transform:rotate(-35deg);border-radius:3px;filter:drop-shadow(0 0 8px #4aa7ff)}
        .fa-conclusion-art i{width:22px;z-index:1}
        .fa-conclusion-art i:nth-child(1){height:34%}.fa-conclusion-art i:nth-child(2){height:55%}.fa-conclusion-art i:nth-child(3){height:76%}
        .fa-conclusion-copy h2{margin-bottom:8px}
        .fa-conclusion-copy h3{font-size:19px;margin-bottom:7px}
        .fa-conclusion-copy p{font-size:12px;line-height:1.5}
        .fa-methodology{padding:16px}
        /* Compactage ciblé : cartes, graphiques et densité de la maquette */
        .fa-kpi-grid{gap:10px}
        .fa-kpi-card{min-height:88px;padding:10px 12px;border-radius:13px}
        .fa-kpi-card-top{gap:9px}
        .fa-kpi-card-icon{width:36px;height:36px}
        .fa-kpi-card-icon svg{width:18px;height:18px}
        .fa-kpi-card-label{font-size:12px}
        .fa-kpi-card-value{font-size:22px;margin:7px 0 0}
        .fa-kpi-card-foot{margin-top:4px}
        .fa-kpi-comparison{font-size:10px}
        .fa-kpi-card:after{width:58px;height:20px;right:10px;bottom:9px}
        .fa-exec-grid{gap:10px;grid-template-columns:minmax(0,46fr) minmax(0,23fr) minmax(0,23fr)}
        .fa-section-head{min-height:44px;padding:9px 13px}
        .fa-section-title{font-size:14px;gap:8px}
        .fa-filterable-head{gap:6px;flex-wrap:nowrap}
        .fa-filterable-head .fa-section-title{font-size:13px;white-space:nowrap}
        .fa-filter-group{display:flex;flex-wrap:nowrap;gap:4px}
        .fa-filter-chip{padding:5px 8px;font-size:10px;white-space:nowrap}
        .fa-chart-body{padding:6px 10px 10px}
        .fa-performance-legend{gap:8px;font-size:9px;flex-wrap:nowrap;white-space:nowrap}
        .fa-activity-section .fa-chart-area{height:188px}
        .fa-profitability-legend{justify-content:center;gap:12px;padding:8px 5px 0;font-size:10px}
        .fa-profitability-chart{height:188px;min-height:188px;padding:3px 7px 8px}
        .fa-analyst-card{padding:15px 14px}
        .fa-analyst-card h2{margin-bottom:10px;font-size:14px}
        .fa-analyst-card h3{font-size:18px}
        .fa-analyst-card>p{font-size:12px;line-height:1.45}
        .fa-analyst-points{gap:7px;margin-top:11px}
        .fa-analyst-points span{font-size:11px}
        .fa-balance-diagnostic{gap:10px;grid-template-columns:minmax(0,28fr) minmax(0,24fr) minmax(0,24fr) minmax(0,24fr)}
        .fa-balance-section .fa-balance-grid>div{min-height:112px}
        .fa-balance-section .fa-balance-grid>div>div:first-child{width:82px!important;height:82px!important}
        .fa-balance-section .fa-balance-grid>div>div:first-child>div{width:60px!important;height:60px!important;font-size:11px!important}
        .fa-balance-grid{padding:5px 9px 3px}
        .fa-balance-insight{margin:4px 9px 9px;padding:8px;font-size:10px;line-height:1.4}
        .fa-diagnostic-content{padding:2px 10px}
        .fa-diagnostic-row{padding:7px 0;gap:6px}
        .fa-diagnostic-row strong{font-size:11px}
        .fa-diagnostic-row p{font-size:10px;line-height:1.35}
        .fa-recommendation-list{padding:8px 10px 10px;gap:8px}
        .fa-recommendation-list p{font-size:10px}
        .fa-recommendation-list small{font-size:9px}
        .fa-reliability-wrap{grid-template-columns:minmax(0,72fr) minmax(0,28fr);gap:10px}
        .fa-conclusion{min-height:112px;padding:15px 17px;gap:0}
        .fa-conclusion-copy h2{font-size:14px;margin-bottom:6px}
        .fa-conclusion-copy h3{font-size:17px;margin-bottom:5px}
        .fa-conclusion-copy p{font-size:11px;line-height:1.4}
        .fa-methodology{padding:12px}
        .fa-methodology p{font-size:11px;line-height:1.45}
        @media(max-width:1450px){.fa-exec-grid{grid-template-columns:minmax(0,1.6fr) minmax(210px,1fr) minmax(210px,1fr)}.fa-exec-meta{flex-wrap:wrap}}
        @media(max-width:1200px){.fa-exec-grid,.fa-balance-diagnostic,.fa-reliability-wrap{grid-template-columns:minmax(0,1fr)}.fa-exec-meta{flex-wrap:wrap}.fa-balance-section .fa-balance-grid>div{min-height:120px}}
        @media(max-width:700px){.fa-dashboard{padding:14px;gap:11px}.fa-kpi-card{min-height:88px;padding:10px}.fa-kpi-card-value{font-size:18px}.fa-chart-area,.fa-activity-section .fa-chart-area{height:190px}.fa-conclusion{padding:14px}.fa-profitability-chart{height:200px;min-height:200px}.fa-filterable-head{flex-wrap:wrap}.fa-performance-legend{flex-wrap:wrap}}

        .fa-chart-period-note{margin:2px 12px 8px;color:#64748b;font-size:10px;line-height:1.4;text-align:center}
        .fa-period-filter{gap:8px;cursor:pointer}.fa-period-filter-label{font-size:11px;color:#64748b;font-weight:600}.fa-period-select{max-width:135px;min-width:105px;border:0;outline:0;background:transparent;color:#0A2A5E;font:inherit;font-size:12px;font-weight:800;text-transform:capitalize;cursor:pointer}.fa-period-select option{background:#fff;color:#0A2A5E}
        @media(max-width:700px){.fa-period-filter{min-width:0}.fa-period-select{max-width:120px}}
        .fa-performance-legend{align-items:center;gap:20px}
        .fa-performance-legend span{display:inline-flex;align-items:center;gap:7px;font-weight:650;color:#334155}
        .fa-performance-legend .fa-chart-dot{display:inline-block;width:18px;height:4px;min-width:18px;border-radius:999px;box-shadow:0 0 0 2px rgba(255,255,255,.85)}
        .fa-performance-legend span:nth-child(1) .fa-chart-dot{background:#0A2A5E!important}
        .fa-performance-legend span:nth-child(2) .fa-chart-dot{background:#2E7DE0!important}
        .fa-performance-legend span:nth-child(3) .fa-chart-dot{background:#18A6A1!important}
        /* Animations sobres des indicateurs et visualisations */
        @keyframes fa-card-enter{from{opacity:0;transform:translateY(9px)}to{opacity:1;transform:translateY(0)}}
        @keyframes fa-soft-glow{0%,100%{filter:drop-shadow(0 0 0 rgba(46,125,224,0))}50%{filter:drop-shadow(0 3px 7px rgba(46,125,224,.14))}}
        .fa-kpi-card{animation:fa-card-enter .55s cubic-bezier(.2,.75,.25,1) both}
        .fa-kpi-card:nth-child(2){animation-delay:.07s}
        .fa-kpi-card:nth-child(3){animation-delay:.14s}
        .fa-kpi-card:nth-child(4){animation-delay:.21s}
        .fa-kpi-card-value{font-variant-numeric:tabular-nums}
        .fa-chart-area .recharts-line-curve{filter:drop-shadow(0 2px 2px rgba(20,80,180,.12))}
        .fa-chart-area .recharts-dot{animation:fa-soft-glow 2.8s ease-in-out infinite}
        .fa-profitability-chart .recharts-bar-rectangle{transition:filter .25s ease}
        .fa-profitability-chart .recharts-bar-rectangle:hover{filter:brightness(1.12)}
        .fa-balance-diagnostic>.fa-section{animation:fa-card-enter .6s ease-out both}
        .fa-balance-diagnostic>.fa-section:nth-child(2){animation-delay:.06s}
        .fa-balance-diagnostic>.fa-section:nth-child(3){animation-delay:.12s}
        .fa-balance-diagnostic>.fa-section:nth-child(4){animation-delay:.18s}
        @media(prefers-reduced-motion:reduce){.fa-kpi-card,.fa-balance-diagnostic>.fa-section,.fa-chart-area .recharts-dot{animation:none!important}.fa-profitability-chart .recharts-bar-rectangle{transition:none!important}}
        /* Ajustements finaux : espaces, icônes et courbe réelle */
        .fa-balance-diagnostic{align-items:start}
        .fa-balance-diagnostic>.fa-section{height:auto;min-height:0;align-self:start}
        .fa-balance-section .fa-balance-grid>div{min-height:0}
        .fa-balance-section .fa-balance-grid{padding-top:8px;padding-bottom:5px}
        .fa-balance-insight{margin-top:5px}
        .fa-diagnostic-content{padding-top:5px;padding-bottom:8px}
        .fa-diagnostic-row{align-items:start;grid-template-columns:20px minmax(0,1fr);column-gap:8px}
        .fa-diagnostic-row>svg{display:block;width:19px;height:19px;max-width:19px;flex:none;overflow:visible}
        .fa-section-title{min-width:0}
        .fa-section-title>svg{width:18px;height:18px;min-width:18px;max-width:18px;flex:none;overflow:visible}
        .fa-kpi-card{min-width:0;overflow:hidden}
        .fa-kpi-card-top{min-width:0}
        .fa-kpi-card-icon{display:grid;place-items:center;overflow:hidden;flex:0 0 36px;min-width:36px;min-height:36px}
        .fa-kpi-card-icon>svg{display:block;width:19px;height:19px;max-width:19px;max-height:19px;flex:none;overflow:visible}
        .fa-analyst-card h2>svg{width:19px;height:19px;flex:none}
        .fa-analyst-points{gap:9px;margin-top:13px}
        .fa-analyst-points span{display:grid;grid-template-columns:20px minmax(0,1fr);align-items:center;gap:8px;line-height:1.35}
        .fa-analyst-points span>svg{width:18px;height:18px;display:block;flex:none}
        .fa-analyst-points span:nth-child(1)>svg{color:#52D68C}
        .fa-analyst-points span:nth-child(2)>svg{color:#FFB54A}
        .fa-analyst-points span:nth-child(3)>svg{color:#75B9FF}
        .fa-chart-empty-state{height:100%;min-height:160px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;padding:20px;text-align:center;color:#5B6B82}
        .fa-chart-empty-state>svg{width:27px;height:27px;color:#2E7DE0}
        .fa-chart-empty-state strong{font-size:13px;color:#0A2A5E}
        .fa-chart-empty-state p{max-width:340px;margin:0;font-size:11px;line-height:1.5}
        .fa-activity-section .fa-chart-area{height:205px}
        @media(max-width:1450px){.fa-balance-diagnostic{align-items:start}.fa-balance-diagnostic>.fa-section{height:auto}}
        @media(max-width:1200px){.fa-balance-diagnostic{align-items:stretch}.fa-balance-diagnostic>.fa-section{height:auto}}
        @media(max-width:700px){.fa-activity-section .fa-chart-area{height:205px}.fa-analyst-points span{font-size:11px}}
        @media print{.fa-dashboard{padding:0;background:#fff}.fa-exec-meta .fa-meta-item:nth-child(n+2){display:none}.fa-export{display:none}}
      `}</style>
      <header className="fa-exec-head">
        <div className="fa-exec-title-wrap">
          <div className="fa-exec-title-icon" />
          <div><h1 className="fa-page-title">Analyse financière</h1><p className="fa-page-subtitle">Diagnostic, performance et recommandations</p></div>
        </div>
        <div className="fa-exec-meta">
          <div className="fa-meta-item"><BarChart3/><span><strong>{ws.activeCompany.name}</strong></span></div>
          <div className="fa-meta-item"><Info/><span><strong>Exercice {ws.activeFiscalYear.label}</strong></span></div>
          <label className="fa-meta-item fa-period-filter"><CalendarDays/><span className="fa-period-filter-label">Période</span><select aria-label="Filtrer l’analyse par mois" value={selectedPeriodEnd || analysis.periodEnd} onChange={(event) => setSelectedPeriodEnd(event.target.value)} className="fa-period-select">
            {availablePeriods.map((period) => <option key={period.periodEnd} value={period.periodEnd}>{period.label}</option>)}
          </select></label>
          <button type="button" className="fa-meta-item" onClick={exportFinancialPdf}><Download/><span><strong>Exporter</strong></span></button>
        </div>
      </header>

      <section className="fa-section fa-kpi-section">
        <div className="fa-kpi-groups"><div className="fa-kpi-group"><div className="fa-kpi-grid">
          {kpis.map((card) => { const Icon=card.icon; const delta=card.change!==null&&card.change!==0&&card.value!==null?((card.value-card.change)/Math.abs(card.change))*100:null; return <article key={card.id} className="fa-kpi-card"><div className="fa-kpi-card-top"><span className="fa-kpi-card-icon"><Icon/></span><span className="fa-kpi-card-label">{card.label}</span></div><p className="fa-kpi-card-value"><AnimatedFinancialValue value={card.value} unit={card.unit} currencyLabel={currencyLabel}/></p><div className="fa-kpi-card-foot"><p className="fa-kpi-comparison">{delta===null?"Comparaison indisponible":(delta>=0?"↑ +":"↓ ")+Math.abs(delta).toLocaleString("fr-FR",{maximumFractionDigits:1})+" % vs mois précédent"}</p></div></article>})}
        </div></div></div>
      </section>

      <div className="fa-exec-grid">
        <section className="fa-section fa-activity-section">
          <div className="fa-section-head fa-filterable-head"><h2 className="fa-section-title"><TrendingUp/>Évolution de la performance</h2>{chartRows.length >= 2 ? <div className="fa-head-tools"><div className="fa-filter-group">{[3,6,12].filter((range)=>range<=analysis.history.length).map((range)=><button type="button" key={range} aria-pressed={activityRange===range} className={activityRange===range?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setActivityRange(range as 3|6|12)}>{range} mois</button>)}</div></div> : <span className="fa-history-availability">{chartRows.length === 1 ? "1 période disponible" : "Aucun historique disponible"}</span>}</div>
          <div className="fa-chart-body">
            <div className="fa-chart-legend fa-performance-legend"><span><i className="fa-chart-dot" style={{background:"#0A2A5E"}}/>Chiffre d’affaires</span><span><i className="fa-chart-dot" style={{background:"#2E7DE0"}}/>Résultat net</span><span><i className="fa-chart-dot" style={{background:"#18A6A1"}}/>EBE</span></div>
            <div className="fa-chart-area">{chartRows.length>=2?<ResponsiveContainer width="100%" height="100%"><LineChart data={chartRows} margin={{top:14,right:12,left:0,bottom:0}}><CartesianGrid stroke="#e8eff8" strokeDasharray="3 4" vertical={false}/><XAxis dataKey="period" tick={{fontSize:10,fill:"#5B6B82"}} tickLine={false} axisLine={{stroke:"#dce7f5"}}/><YAxis tick={{fontSize:10,fill:"#5B6B82"}} tickFormatter={(v:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:0}).format(v)} tickLine={false} axisLine={false}/><Tooltip formatter={(v)=>typeof v==="number"?formatFinancialValue(v,"FCFA",currencyLabel):"—"}/><Line isAnimationActive animationDuration={1500} animationEasing="ease-out" type="monotone" dataKey="ca" name="Chiffre d’affaires" stroke="#0A2A5E" strokeWidth={3.5} dot={{r:4,fill:"#0A2A5E",stroke:"#fff",strokeWidth:2}} activeDot={{r:6}} connectNulls={false}/><Line isAnimationActive animationDuration={1700} animationEasing="ease-out" type="monotone" dataKey="result" name="Résultat net" stroke="#2E7DE0" strokeWidth={2.5} dot={{r:3.5,fill:"#2E7DE0",stroke:"#fff",strokeWidth:1.5}} activeDot={{r:5}} connectNulls={false}/><Line isAnimationActive animationDuration={1900} animationEasing="ease-out" type="monotone" dataKey="ebe" name="EBE" stroke="#18A6A1" strokeWidth={2.5} dot={{r:3.5,fill:"#18A6A1",stroke:"#fff",strokeWidth:1.5}} activeDot={{r:5}} connectNulls={false}/></LineChart></ResponsiveContainer>:chartRows.length===1?<ResponsiveContainer width="100%" height="100%"><BarChart data={chartRows} margin={{top:14,right:12,left:0,bottom:0}} barGap={9}><CartesianGrid stroke="#e8eff8" strokeDasharray="3 4" vertical={false}/><XAxis dataKey="period" tick={{fontSize:11,fill:"#5B6B82"}} tickLine={false} axisLine={{stroke:"#dce7f5"}}/><YAxis tick={{fontSize:10,fill:"#5B6B82"}} tickFormatter={(v:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:0}).format(v)} tickLine={false} axisLine={false}/><Tooltip formatter={(v)=>typeof v==="number"?formatFinancialValue(v,"FCFA",currencyLabel):"—"}/><Bar isAnimationActive animationDuration={1200} animationEasing="ease-out" dataKey="ca" name="Chiffre d’affaires" fill="#0A2A5E" radius={[5,5,0,0]} maxBarSize={42}/><Bar isAnimationActive animationDuration={1400} animationEasing="ease-out" dataKey="result" name="Résultat net" fill="#2E7DE0" radius={[5,5,0,0]} maxBarSize={42}/><Bar isAnimationActive animationDuration={1600} animationEasing="ease-out" dataKey="ebe" name="EBE" fill="#18A6A1" radius={[5,5,0,0]} maxBarSize={42}/></BarChart></ResponsiveContainer>:<div className="fa-chart-empty-state"><TrendingUp aria-hidden="true"/><strong>Aucune période mensuelle exploitable</strong><p>Importez et validez une balance mensuelle pour afficher les premières données de performance.</p></div>}</div>{chartRows.length===1&&<p className="fa-chart-period-note">{analysis.isUnvalidatedPreview ? "Une seule période en cours d’analyse est disponible" : "Une seule période validée est disponible"} ({chartRows[0].period}). Aucune tendance sur 3, 6 ou 12 mois n’est calculée tant que d’autres périodes mensuelles comparables ne sont pas disponibles.</p>}
          </div>
        </section>

        <section className="fa-section fa-profitability-section">
          <div className="fa-section-head"><h2 className="fa-section-title"><Target/>Rentabilité</h2></div>
          <div className="fa-chart-legend fa-profitability-legend"><span><i className="fa-chart-dot" style={{background:"#0A2A5E"}}/>Entreprise</span>{previousPoint&&<span><i className="fa-chart-dot" style={{background:"#9CC8F5"}}/>Période précédente</span>}</div>
          <div className="fa-profitability-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={ratioRows} margin={{top:12,right:8,left:0,bottom:4}} barGap={5}><CartesianGrid stroke="#e8eff8" strokeDasharray="3 4" vertical={false}/><XAxis dataKey="label" tick={{fontSize:10,fill:"#5B6B82"}} tickLine={false} axisLine={{stroke:"#dce7f5"}}/><YAxis domain={["auto","auto"]} tick={{fontSize:10,fill:"#5B6B82"}} tickFormatter={(v:number)=>v+"%"} tickLine={false} axisLine={false}/><Tooltip formatter={(v)=>typeof v==="number"?v.toLocaleString("fr-FR",{maximumFractionDigits:2})+" %":"—"}/><Bar isAnimationActive animationDuration={1100} animationEasing="ease-out" dataKey="actual" name="Entreprise" fill="#0A2A5E" radius={[5,5,0,0]} maxBarSize={26}/>{previousPoint&&<Bar isAnimationActive animationDuration={1300} animationEasing="ease-out" dataKey="previous" name="Période précédente" fill="#9CC8F5" radius={[5,5,0,0]} maxBarSize={26}/>}</BarChart></ResponsiveContainer></div>
        </section>

        <section className="fa-analyst-card">
          <h2><Lightbulb/>Synthèse de l’analyste</h2>
          <h3>{netMarginValue===null?"Une rentabilité à préciser avec les données disponibles.":netMarginValue>=0?"Une rentabilité positive à consolider.":"Une rentabilité négative à redresser."}</h3>
          <p>{profitabilityAppreciation} {bfrValue===null?"Le BFR ne peut pas être apprécié avec les postes actuellement disponibles.":bfrValue>0?"Le BFR mobilise des ressources dans le cycle d’exploitation et doit être suivi.":"Le BFR ne fait pas apparaître de besoin positif sur la période."}</p>
          <div className="fa-analyst-points"><span><CheckCircle2 aria-hidden="true"/>{strongItems[0]?.message??"Aucun point fort confirmé"}</span><span><AlertTriangle aria-hidden="true"/>{attentionItems[0]?.message??"Aucun risque prioritaire détecté"}</span><span><Info aria-hidden="true"/>{calculatedCount} calculés sans réserve · {calculatedWithReservationsCount} calculés avec réserve · {reviewWithoutValueCount} à résoudre · {unavailableCount} non calculables</span></div>
        </section>
      </div>

      <div className="fa-balance-diagnostic">
        <section className="fa-section fa-balance-section">
          <div className="fa-section-head"><h2 className="fa-section-title"><Scale/>Équilibre financier</h2></div>
          <div className="fa-balance-grid"><div style={{display:"flex",gap:16,alignItems:"center",padding:"14px 4px 8px"}}>
            <div style={{width:105,height:105,flex:"none",borderRadius:"50%",background:equilibriumDonut,display:"grid",placeItems:"center"}}><div style={{width:75,height:75,borderRadius:"50%",background:"#fff",display:"grid",placeItems:"center",fontSize:12,fontWeight:900,color:frngValue!==null&&frngValue<0?"#C6535B":"#0A2A5E",textAlign:"center",padding:4}}>{frngValue===null?"Non calculable":(frngValue/1000000).toLocaleString("fr-FR",{maximumFractionDigits:2})+" M"}</div></div>
            <div style={{display:"grid",gap:10,fontSize:11,color:"#5B6B82",flex:1,minWidth:0}}>
              {equilibriumParts.length === 2 ? equilibriumParts.map((item)=><div key={item.label} style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",alignItems:"center",gap:8}}><span><b style={{color:item.color}}>●</b> {item.label} <small style={{color:"#8994A5"}}>({item.share.toLocaleString("fr-FR",{maximumFractionDigits:1})} % du FRNG)</small></span><strong style={{color:"#0A2A5E",textAlign:"right"}}>{displayMoney(item.value)}</strong></div>) : <span style={{fontSize:11,color:"#8994A5"}}>Décomposition non représentable : vérifier la cohérence FRNG = BFR + trésorerie nette et le signe des montants.</span>}
            </div>
          </div></div>
          <div className="fa-balance-insight">{frngValue===null||bfrValue===null?"L’équilibre fonctionnel reste partiellement indéterminé : FRNG ou BFR non calculable.":frngValue-bfrValue<0?"Le BFR dépasse le FRNG : le cycle d’exploitation nécessite un financement complémentaire.":"Le FRNG couvre le BFR : l’équilibre fonctionnel dégage une trésorerie nette positive ou nulle."}</div>
        </section>

        <section className="fa-section">
          <div className="fa-section-head"><h2 className="fa-section-title"><PieChart/>Structure financière</h2></div>
          <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:16,padding:"24px 12px"}}><div style={{width:112,height:112,flex:"none",borderRadius:"50%",background:structureDonut,display:"grid",placeItems:"center"}}><div style={{width:78,height:78,borderRadius:"50%",background:"#fff",display:"grid",placeItems:"center",fontSize:20,fontWeight:900,color:"#0A2A5E"}}>{structureParts.length===2?displayRate(structureParts[0]!.share):"—"}</div></div><div style={{fontSize:11,color:"#5B6B82",lineHeight:2}}>{structureParts.length===2?structureParts.map((part)=><div key={part.label}><b style={{color:part.color}}>●</b> {part.label} <strong>{formatFinancialValue(part.amount,"FCFA",currencyLabel)} · {displayRate(part.share)}</strong></div>):<div>Structure non calculable : montants du passif absents ou incohérents.</div>}</div></div>
          <div className="fa-balance-insight">{autonomy===null?"L’autonomie financière n’est pas calculable avec les données disponibles.":autonomy<30?"L’autonomie financière est limitée : surveiller la dépendance aux financements externes.":"L’entreprise finance une part significative de ses actifs par ses capitaux propres."}</div>
        </section>

        <section className="fa-section fa-diagnostic-section">
          <div className="fa-section-head"><h2 className="fa-section-title"><AlertTriangle style={{color:"#E8871A"}}/>Diagnostic des risques</h2></div>
          <div className="fa-diagnostic-content">
            {[
              {title:"Risque financier prioritaire",detail:diagnosticAttention,tone:attentionItems.length?"red":"green",label:attentionItems.length?"À traiter":"Aucun détecté"},
              {title:"Fiabilité des indicateurs",detail:diagnosticVerify,tone:verificationItems.length?"blue":"green",label:verificationItems.length?"À vérifier":"Conforme"},
              {title:"Point fort",detail:diagnosticStrength,tone:"green",label:strongItems.length?"Identifié":"Non confirmé"},
            ].map((item,index)=><div className="fa-diagnostic-row" key={item.title}>{index===0?<AlertTriangle style={{color:item.tone==="red"?"#E5484D":"#159947"}}/>:index===1?<Info style={{color:"#2E7DE0"}}/>:<CheckCircle2 style={{color:"#159947"}}/>}<div><strong>{item.title}</strong><p>{item.detail}</p></div><span className={"fa-risk-badge "+item.tone}>{item.label}</span></div>)}
          </div>
        </section>

        <section className="fa-section fa-reserved-indicators">
          <div className="fa-section-head">
            <h2 className="fa-section-title"><Info/>Indicateurs calculés avec réserve</h2>
            <button type="button" className="fa-filter-chip" aria-expanded={diagnosticsExpanded} onClick={() => setDiagnosticsExpanded((expanded) => !expanded)}>
              {diagnosticsExpanded ? "Masquer le détail" : `Voir les ${reservedIndicators.length} réserves`}
            </button>
          </div>
          <p className="fa-reserved-intro">{reservedIndicators.length === 0 ? "Aucun indicateur calculé avec réserve." : "Valeurs disponibles, à interpréter avec les limites méthodologiques indiquées. Elles ne sont pas assimilées aux calculs sans réserve."}</p>
          {diagnosticsExpanded && <div className="fa-reserved-list">
            {reservedIndicators.map((item) => <article key={item.id} className="fa-reserved-item">
              <div><strong>{item.id} · {item.name}</strong><span>{formatFinancialValue(item.value, item.unit, currencyLabel)}</span></div>
              <p>{item.explanation}</p>
            </article>)}
          </div>}
        </section>

        <section className="fa-section fa-indicator-status-section">
          <div className="fa-section-head">
            <h2 className="fa-section-title"><CheckCircle2/>Calculés sans réserve</h2>
            <button type="button" className="fa-filter-chip" aria-expanded={calculatedExpanded} onClick={() => setCalculatedExpanded((expanded) => !expanded)}>
              {calculatedExpanded ? "Masquer" : `Voir les ${calculatedWithoutReserve.length} indicateurs`}
            </button>
          </div>
          {calculatedExpanded && <div className="fa-reserved-list">
            {calculatedWithoutReserve.map((item) => <article key={item.id} className="fa-reserved-item">
              <div><strong>{item.id} · {item.name}</strong><span>{formatFinancialValue(item.value, item.unit, currencyLabel)}</span></div>
              <p>{item.explanation}</p>
            </article>)}
          </div>}
        </section>

        <section className="fa-section fa-indicator-status-section">
          <div className="fa-section-head">
            <h2 className="fa-section-title"><AlertTriangle/>Indicateurs non calculables</h2>
            <button type="button" className="fa-filter-chip" aria-expanded={unavailableExpanded} onClick={() => setUnavailableExpanded((expanded) => !expanded)}>
              {unavailableExpanded ? "Masquer" : `Voir les ${nonCalculableIndicators.length} explications`}
            </button>
          </div>
          {unavailableExpanded && <>
            <p className="fa-reserved-intro">Aucune valeur n’est inventée : chaque indicateur reste indisponible tant que ses données nécessaires ne sont pas réunies.</p>
            <div className="fa-reserved-list">
              {nonCalculableIndicators.map((item) => <article key={item.id} className="fa-reserved-item">
                <div><strong>{item.id} · {item.name}</strong><span>Non calculable</span></div>
                <p>{item.explanation}</p>
              </article>)}
            </div>
          </>}
        </section>

        <section className="fa-section fa-indicator-status-section fa-stock-dependency">
          <div className="fa-section-head">
            <h2 className="fa-section-title"><Database/>IND023 · Durée de stockage</h2>
            <button type="button" className="fa-filter-chip" aria-expanded={stockExpanded} onClick={() => setStockExpanded((expanded) => !expanded)}>{stockExpanded ? "Masquer" : "Voir le détail"}</button>
          </div>
          {stockExpanded && <>
            <span className="fa-status-pill">{statusLabel(stockDuration.status)}</span>
            <div className="fa-stock-dependency-value">{formatFinancialValue(stockDuration.value, stockDuration.unit, currencyLabel)}</div>
            <p>{stockDuration.explanation}</p>
            <p className="fa-stock-dependency-note">Cet indicateur est une composante du cycle d’exploitation (IND026) et du cycle de conversion de trésorerie (IND027). Son statut et ses limites doivent être pris en compte dans l’interprétation de ces deux ratios.</p>
          </>}
        </section>

        <section className="fa-section">
          <div className="fa-section-head">
            <h2 className="fa-section-title"><Rocket/>Recommandations</h2>
            <button type="button" className="fa-filter-chip" aria-expanded={recommendationsExpanded} onClick={() => setRecommendationsExpanded((expanded) => !expanded)}>{recommendationsExpanded ? "Masquer" : "Voir les recommandations"}</button>
          </div>
          {recommendationsExpanded && <div className="fa-recommendation-list">{recommendationItems.map((item,index)=><div key={item.title}><b>{index+1}</b><p><strong>{item.title}</strong><small>{item.detail}</small></p></div>)}</div>}
        </section>
      </div>

      </div>

      <div className="fa-reliability-wrap">
        <section className="fa-conclusion">
          <div className="fa-section-head">
            <h2 className="fa-section-title">Conclusion générale</h2>
            <button type="button" className="fa-filter-chip" aria-expanded={conclusionExpanded} onClick={() => setConclusionExpanded((expanded) => !expanded)}>{conclusionExpanded ? "Masquer" : "Voir la conclusion"}</button>
          </div>
          {conclusionExpanded && <div className="fa-conclusion-copy">
            <h3>{netResult===null?"Résultat net non déterminé.":netResult>=0?"Une performance à consolider dans la durée.":"Une performance à redresser en priorité."}</h3>
            <p>{ws.activeCompany.name} : {netResult===null?"le résultat net n’est pas calculable avec les données disponibles.":netResult>=0?"le résultat net est positif sur la période analysée.":"le résultat net est négatif sur la période analysée."} {frngValue===null||bfrValue===null?"L’équilibre financier reste à compléter.":frngValue-bfrValue<0?"Le BFR dépasse le FRNG et appelle une action sur le cycle d’exploitation.":"Le FRNG couvre le BFR sur la période."} {toVerifyCount>0?`${calculatedWithReservationsCount} indicateurs disposent d’une valeur avec réserve, ${reviewWithoutValueCount} restent à résoudre et ${unavailableCount} ne sont pas calculables. ${netResult !== null && netResult >= 0 ? "Le résultat net est positif sur la période, mais sa lecture complète demeure conditionnée par ces limites méthodologiques." : "La performance doit être interprétée avec prudence au regard des limites méthodologiques signalées."}`:"Les indicateurs calculés ne présentent pas de réserve signalée."}</p>
          </div>}
        </section>
        <section className="fa-section fa-methodology">
          <div className="fa-section-head">
            <h2 className="fa-section-title"><ShieldCheck/>Méthodologie &amp; Fiabilité</h2>
            <button type="button" className="fa-filter-chip" aria-expanded={methodologyExpanded} onClick={() => setMethodologyExpanded((expanded) => !expanded)}>{methodologyExpanded ? "Masquer" : "Voir la méthodologie"}</button>
          </div>
          {methodologyExpanded && <>
            <p>Source : balance mensuelle {analysis.isUnvalidatedPreview ? "en cours d’analyse" : "validée"}. Les indicateurs sont répartis entre calculs sans réserve, calculs assortis de réserves méthodologiques documentées, valeurs à résoudre et données non calculables. Une absence explicitement confirmée est traitée à zéro selon les règles du moteur ; elle n’est pas assimilée à une réserve par défaut.</p>
            <p>{calculatedCount} calculés sans réserve · {calculatedWithReservationsCount} calculés avec réserve · {reviewWithoutValueCount} à résoudre · {unavailableCount} non calculables sur {Object.keys(analysis.indicators).length} indicateurs.</p>
          </>}
          <span className={`fa-method-status ${toVerifyCount > 0 || anomalyCount > 0 || !analysis.ready ? "warning" : ""}`}>{toVerifyCount > 0 || anomalyCount > 0 || !analysis.ready ? "Fiabilité à confirmer" : "Fiabilité contrôlée"}</span>
        </section>
      </div>
    </main>
  );
}
