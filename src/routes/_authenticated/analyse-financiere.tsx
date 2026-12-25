import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, BarChart3, Download, RefreshCw, Upload, TrendingUp, Wallet, ShieldCheck, Gem, Trophy, Database, Scale, Lightbulb, CheckCircle2, Info, CircleDollarSign, Gauge } from "lucide-react";
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/lib/workspace";
import { formatDate } from "@/lib/format";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { aggregateMappedBalanceLines, deriveFinancialVariables, SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { calculateFinancialIndicators, DERIVED_FINANCIAL_VARIABLE_IDS, FINANCIAL_ENGINE_VERSION, getFinancialIndicatorName, getFinancialVariableName, getReadableFinancialFormula, type FinancialIndicatorSet, type FinancialPeriod, type IndicatorId } from "@/lib/accounting/financial-engine";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics, type FinancialAlert, type FinancialDiagnostic } from "@/lib/accounting/financial-insights";
import { evaluateFinancialControls, type FinancialControl } from "@/lib/accounting/financial-controls";
import { severityLabel } from "@/lib/accounting/dashboard-metrics";
import { findComparableHistoryPoint, getPeriodDurationMonths } from "@/lib/accounting/financial-analysis-methods";
import { countInclusiveMonths, type BalanceColumnMapping, type BalanceLineDraft } from "@/lib/accounting/balance-workbook";
import { sanitizeSpreadsheetCell } from "@/lib/validation";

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
  const [activityRange, setActivityRange] = useState<3 | 6 | 12>(12);
  const [profitabilityScope, setProfitabilityScope] = useState<"all" | "margins" | "returns">("all");
  const [structureRange, setStructureRange] = useState<3 | 6 | 12>(12);
  const [diagnosticScope, setDiagnosticScope] = useState<"all" | "strengths" | "attention" | "verify">("all");
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false);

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
      // A newer analysis, including a proposed replacement for the same month,
      // is shown as a preview. It never changes the validated reference.
      const imported = latestAnalyzed && (!latestValidated || latestAnalyzed.period_end >= latestValidated.period_end)
        ? latestAnalyzed
        : latestValidated;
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
      // for dictionary additions such as V343; never infer it from an empty list.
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
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id, reload]);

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
    .map(([id, item]) => ({ id, name: getFinancialIndicatorName(id as IndicatorId), explanation: item.explanation }));
  const availableCount = Object.values(analysis.indicators).filter((item) => item.value !== null && item.status !== "non_calculable").length;
  const toVerifyCount = Object.values(analysis.indicators).filter((item) => item.status === "a_verifier").length;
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
  const recommendation = priorityItems.find((item) => item.recommendation)?.recommendation
    ?? (analysis.variables.V342 < 0
      ? "Analyser les principales charges et les produits de la période, puis identifier les leviers de retour à l’équilibre. Vérifier également si le déficit est ponctuel ou récurrent."
      : analysis.indicators.IND017.value !== null && Number(analysis.indicators.IND017.value) < 0
        ? "Prioriser le suivi des encaissements clients, des stocks et des échéances fournisseurs. Évaluer un financement adapté au besoin de trésorerie."
        : analysis.indicators.IND013.value !== null && Number(analysis.indicators.IND013.value) < 0
          ? "Examiner le financement des immobilisations et renforcer les ressources stables afin de réduire le recours aux financements de court terme."
          : analysis.indicators.IND018.value !== null && Number(analysis.indicators.IND018.value) < 1
            ? "Surveiller le calendrier des règlements et accélérer le recouvrement des créances pour améliorer la couverture des dettes à court terme."
            : null);
  const marginNet = analysis.indicators.IND008;
  const netMarginValue = typeof marginNet.value === "number" ? marginNet.value : null;
  const ebeMarginValue = typeof analysis.indicators.IND005.value === "number" ? analysis.indicators.IND005.value : null;
  const frngValue = typeof analysis.indicators.IND013.value === "number" ? analysis.indicators.IND013.value : null;
  const bfrValue = typeof analysis.indicators.IND016.value === "number" ? analysis.indicators.IND016.value : null;
  const treasuryValue = typeof analysis.indicators.IND017.value === "number" ? analysis.indicators.IND017.value : null;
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
  const diagnosticAttention = attentionItems[0]?.message ?? "Aucun point d’attention prioritaire n’a été détecté.";
  const diagnosticVerify = verificationItems[0] ? verificationItems[0].name + " : " + (verificationItems[0].explanation || "données à vérifier.") : "Aucun indicateur n’est actuellement signalé à vérifier.";
  return (
    <main className="fisfin-analysis">
      <style>{String.raw`
        .fisfin-analysis{display:flex;flex-direction:column;gap:14px;width:100%;max-width:100%;min-width:0;padding:0 0 22px;color:#102b52;background:#f4f7fc;font-family:inherit;overflow-x:clip}
        .fisfin-analysis *{box-sizing:border-box;min-width:0}
        .fa-exec-head{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:4px 0 12px}
        .fa-exec-title-wrap{display:flex;align-items:flex-start;gap:13px;min-width:270px}
        .fa-exec-title-icon{display:flex;width:43px;height:43px;align-items:center;justify-content:center;color:#0754c9}
        .fa-exec-title-icon svg{width:38px;height:38px;stroke-width:2.7}
        .fa-page-title{margin:0;color:#102c59;font-size:29px;font-weight:850;letter-spacing:-.045em;line-height:1.08}
        .fa-page-subtitle{margin:6px 0 0;color:#536987;font-size:12px;line-height:1.4}
        .fa-exec-meta{display:flex;align-items:stretch;gap:0;min-width:0;border-radius:10px;background:#eaf1fc;padding:8px 10px}
        .fa-meta-item{display:flex;align-items:center;gap:9px;padding:0 12px;border-right:1px solid #b9cce8;min-width:0}
        .fa-meta-item:first-child{padding-left:5px}.fa-meta-item:last-child{border:0;padding-right:5px}
        .fa-meta-item>svg{width:19px;height:19px;flex:none;color:#123e80}
        .fa-meta-item span{display:block;color:#18345d;font-size:10px;line-height:1.35;white-space:nowrap}
        .fa-meta-item strong{display:block;font-size:11px;font-weight:800}
        .fa-status{display:inline-flex;align-items:center;justify-content:center;gap:7px;align-self:center;flex:none;padding:10px 13px;border-radius:9px;background:#d9f5e9;color:#08794e;font-size:10px;font-weight:800;white-space:nowrap}
        .fa-status svg{width:16px;height:16px}
        .fa-section{overflow:hidden;border:1px solid #d5e1f2;border-radius:10px;background:#fff;box-shadow:0 2px 8px rgba(23,60,110,.055)}
        .fa-section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:40px;padding:9px 14px;background:linear-gradient(105deg,#062e78 0%,#1556ad 56%,#e9f2ff 100%);color:#fff}
        .fa-section-title{display:flex;align-items:center;gap:9px;margin:0;color:#fff;font-size:14px;font-weight:850;letter-spacing:-.02em}
        .fa-section-title svg{width:19px;height:19px;color:inherit;flex:none}
        .fa-section-head>span{color:#163866;font-size:10px;font-weight:750;text-align:right}
        .fa-kpi-section .fa-section-head:after{content:"8 indicateurs clés pour évaluer la santé financière de votre entreprise";margin-left:auto;color:#12345f;font-size:10px;font-weight:750}
        .fa-kpi-section .fa-section-head>span{display:none}
        .fa-kpi-groups{display:block;padding:6px}.fa-kpi-group{padding:0}.fa-kpi-group-heading{display:none}
        .fa-kpi-grid{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px}
        .fa-kpi-card{display:flex;min-height:158px;flex-direction:column;padding:10px 9px;border:1px solid #dbe6f5;border-radius:8px;background:linear-gradient(180deg,#fff,#fbfdff);box-shadow:0 1px 3px rgba(21,61,113,.035)}
        .fa-kpi-card-top{display:flex;flex-direction:column;align-items:flex-start;gap:5px}
        .fa-kpi-card-icon{display:flex;width:29px;height:29px;align-items:center;justify-content:center;border-radius:7px;background:#edf4ff;color:#0754c9}
        .fa-kpi-card-icon svg{width:23px;height:23px;stroke-width:2.2}
        .fa-kpi-card-label{color:#102d59;font-size:11px;font-weight:850;line-height:1.15}
        .fa-kpi-card-value{margin:10px 0 0;color:#10284f;font-size:clamp(14px,1.15vw,19px);font-weight:900;letter-spacing:-.04em;line-height:1.2;overflow-wrap:anywhere}
        .fa-kpi-card-foot{display:flex;flex-direction:column;align-items:flex-start;gap:5px;margin-top:auto;padding-top:7px}
        .fa-kpi-card-description{color:#18375f;font-size:9px;line-height:1.25}
        .fa-kpi-badge{display:inline-flex;padding:4px 8px;border-radius:999px;background:#d8f5e5;color:#086b43;font-size:9px;font-weight:850;white-space:nowrap}
        .fa-kpi-badge.warning{background:#ffeb9c;color:#805300}.fa-kpi-badge.muted{background:#e9eef5;color:#53657c}
        .fa-kpi-comparison{margin:0;color:#07814f;font-size:10px;font-weight:850}
        .fa-exec-grid,.fa-balance-diagnostic{display:grid;grid-template-columns:minmax(0,1.08fr) minmax(0,.92fr);gap:10px;align-items:stretch}
        .fa-activity-section,.fa-profitability-section,.fa-balance-section,.fa-diagnostic-section{height:100%}
        .fa-filterable-head{min-height:40px}.fa-head-tools{display:flex;align-items:center;gap:8px}
        .fa-filter-group{display:flex;align-items:center;gap:3px}
        .fa-filter-chip{border:1px solid #d4e0f0;border-radius:6px;background:#f7faff;padding:5px 8px;color:#173d70;font-size:9px;font-weight:800;cursor:pointer}
        .fa-filter-chip.active{border-color:#0b54bc;background:#0b54bc;color:#fff}
        .fa-chart-body{padding:13px 14px}
        .fa-performance-body{display:grid;grid-template-columns:minmax(0,1fr) 156px;gap:12px;align-items:stretch}
        .fa-performance-legend{grid-column:1/-1;display:flex;justify-content:center;gap:22px;margin:0}
        .fa-chart-legend{display:flex;flex-wrap:wrap;align-items:center;gap:13px;margin:0}
        .fa-chart-legend span{display:inline-flex;align-items:center;gap:6px;color:#122e5a;font-size:10px;font-weight:750}
        .fa-chart-dot{width:9px;height:9px;border-radius:50%;flex:none}
        .fa-chart-area{height:185px;min-width:0}.fa-activity-chart{grid-column:1;grid-row:2}
        .fa-chart-footnote{grid-column:1/-1;color:#788aa4;font-size:9px}
        .fa-reading{grid-column:2;grid-row:2;display:flex;flex-direction:column;justify-content:center;padding:12px;border-radius:8px;background:#eaf3ff;border:1px solid #d7e7fb}
        .fa-reading-label{color:#0754c9;font-size:12px;font-weight:900}
        .fa-reading strong{display:block;margin-top:7px;color:#10366e;font-size:11px;font-weight:850}
        .fa-reading p{margin:6px 0 0;color:#193b69;font-size:10px;line-height:1.55}
        .fa-profitability-body{display:grid;grid-template-columns:132px minmax(0,1fr) 155px;align-items:center;gap:12px;padding:14px}
        .fa-donut{display:flex;width:128px;height:128px;align-items:center;justify-content:center;border-radius:50%;position:relative}
        .fa-donut:before{position:absolute;inset:12px;border-radius:50%;background:#fff;content:""}
        .fa-donut-content{position:relative;z-index:1;text-align:center}
        .fa-donut-content strong{display:block;color:#0d2e63;font-size:24px;font-weight:900;letter-spacing:-.05em}
        .fa-donut-content span{display:block;margin-top:2px;color:#193c70;font-size:10px;font-weight:800}
        .fa-profit-ratios{display:flex;flex-direction:column;gap:0}
        .fa-profit-ratio{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid #e5edf7;color:#122d57;font-size:10px}
        .fa-profit-ratio strong{font-size:11px;font-weight:900;white-space:nowrap}
        .fa-profit-appraisal{align-self:stretch;display:flex;flex-direction:column;justify-content:center;padding:12px;border:1px solid #c7eedb;border-radius:9px;background:#def8ec;color:#075c3c}
        .fa-profit-appraisal strong{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:900}
        .fa-profit-appraisal strong svg{width:18px;height:18px}
        .fa-profit-appraisal p{margin:8px 0 0;color:#075c3c;font-size:10px;line-height:1.55}
        .fa-balance-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;padding:12px 10px 9px}
        .fa-balance-card{min-width:0;padding:4px 12px 7px;border:0;border-right:1px solid #dce7f5;border-radius:0;background:#fff}
        .fa-balance-card:last-child{border-right:0}
        .fa-balance-card span{display:block;color:#102e5d;font-size:11px;font-weight:900}
        .fa-balance-card strong{display:block;margin-top:7px;color:#102a55;font-size:16px;font-weight:900;line-height:1.2;overflow-wrap:anywhere}
        .fa-balance-card small{display:inline-flex;margin-top:7px;padding:4px 8px;border-radius:999px;background:#d9f4e7;color:#087448;font-size:9px;font-weight:850}
        .fa-balance-card.warning small{background:#ffedb0;color:#835500}.fa-balance-card.muted small{background:#edf1f6;color:#68788c}
        .fa-balance-card p{margin:7px 0 0;color:#61758f;font-size:9px;line-height:1.35}
        .fa-balance-meter{height:9px;margin-top:10px;overflow:hidden;border-radius:99px;background:#e4edf8}
        .fa-balance-meter span{display:block;height:100%;border-radius:99px;background:#1763c9}
        .fa-balance-card.warning .fa-balance-meter span{background:#eea126}.fa-balance-card.positive .fa-balance-meter span{background:#16986b}
        .fa-balance-insight{margin:0 10px 10px;padding:9px 11px;border-radius:7px;background:#eaf3ff;color:#163b6d;font-size:10px;line-height:1.45}
        .fa-diagnostic-content{display:flex;flex-direction:column;padding:5px 14px 2px}
        .fa-diagnostic-expanded{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:10px 0 12px;border-top:1px solid #e7eef7}.fa-diagnostic-expanded>div{font-size:9px;color:#526985}.fa-diagnostic-expanded strong{color:#102d58;font-size:10px}.fa-diagnostic-expanded ul{margin:6px 0 0;padding-left:14px;line-height:1.45}.fa-diagnostic-expanded li{margin:3px 0}
        @media(max-width:650px){.fa-diagnostic-expanded{grid-template-columns:1fr}}
        .fa-diagnostic-row{display:grid;grid-template-columns:18px 120px minmax(0,1fr);align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid #e7eef7}
        .fa-diagnostic-row:last-child{border-bottom:0}.fa-diagnostic-row svg{width:16px;height:16px}
        .fa-diagnostic-row strong{color:#102d58;font-size:10px;font-weight:900}
        .fa-diagnostic-row p{margin:0;color:#263f64;font-size:10px;line-height:1.4}
        .fa-recommendation{display:flex;align-items:center;gap:8px;margin:4px 10px 10px;padding:9px 10px;border-radius:7px;background:#e8f1ff;color:#073f9b;font-size:10px;line-height:1.35}
        .fa-recommendation strong{font-weight:900;white-space:nowrap}
        .fa-reliability-wrap{display:grid;grid-template-columns:minmax(0,1fr) 230px;gap:12px;align-items:center}
        .fa-reliability{display:grid;grid-template-columns:repeat(5,minmax(0,1fr)) 1.5fr;align-items:stretch;border:1px solid #d5e1f2;border-radius:9px;background:#fff;overflow:hidden}
        .fa-reliability-cell{min-width:0;padding:9px 10px;border-right:1px solid #e1eaf5}
        .fa-reliability-cell:last-child{display:flex;align-items:center;gap:8px;border-right:0}
        .fa-reliability-cell span{display:block;color:#526985;font-size:9px;font-weight:750;white-space:nowrap}
        .fa-reliability-cell strong{display:block;margin-top:5px;color:#102d58;font-size:15px;font-weight:900}
        .fa-reliability-cell strong small{font-size:10px}.fa-reliability-cell p{margin:0;color:#1d416d;font-size:9px;font-weight:700;line-height:1.4}
        .fa-export{display:flex;min-height:58px;align-items:center;justify-content:center;gap:9px;border:0;border-radius:9px;background:#0754c9;color:#fff;font-size:11px;font-weight:900;cursor:pointer;box-shadow:0 3px 8px #0754c928}
        .fa-export svg{width:18px;height:18px}.fa-export:hover{background:#0645a8}
        .fa-empty{display:flex;min-height:140px;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:18px;border:1px dashed #d7e0ea;border-radius:8px;background:#fafbfd;text-align:center}
        .fa-empty strong{color:#40536e;font-size:11px}.fa-empty p{max-width:290px;margin:0;color:#8290a2;font-size:9px;line-height:1.55}
        .fa-no-data{padding:28px;border:1px solid #dce3ec;border-radius:8px;background:#fff;text-align:center}
        .fa-no-data h2{margin:10px 0 5px;color:#1b365d;font-size:15px;font-weight:750}
        .fa-no-data p{max-width:470px;margin:0 auto;color:#68778d;font-size:11px;line-height:1.6}
        .fa-error-box{padding:14px;border:1px solid #efcaca;border-radius:6px;background:#fff8f8;color:#923d3d;font-size:11px}
        @media(max-width:1320px){.fa-kpi-grid{grid-template-columns:repeat(4,minmax(0,1fr))}.fa-exec-meta{flex-wrap:wrap}.fa-exec-grid,.fa-balance-diagnostic{grid-template-columns:1fr}}
        @media(max-width:900px){.fa-exec-head{align-items:flex-start;flex-direction:column}.fa-exec-meta{width:100%;flex-wrap:wrap}.fa-profitability-body{grid-template-columns:120px minmax(0,1fr) 140px}.fa-reliability-wrap{grid-template-columns:1fr}.fa-export{min-height:46px}}
        @media(max-width:650px){.fisfin-analysis{gap:11px}.fa-exec-title-wrap{min-width:0}.fa-page-title{font-size:23px}.fa-page-subtitle{font-size:10px}.fa-exec-meta{display:grid;grid-template-columns:1fr 1fr;gap:8px}.fa-meta-item{padding:4px 7px;border:0}.fa-meta-item span{white-space:normal}.fa-status{justify-content:flex-start}.fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-kpi-card{min-height:140px}.fa-performance-body{grid-template-columns:1fr}.fa-performance-legend,.fa-activity-chart,.fa-reading,.fa-chart-footnote{grid-column:1;grid-row:auto}.fa-reading{min-height:110px}.fa-profitability-body{grid-template-columns:100px minmax(0,1fr);gap:9px;padding:10px}.fa-donut{width:96px;height:96px}.fa-donut:before{inset:10px}.fa-donut-content strong{font-size:19px}.fa-profit-appraisal{grid-column:1/-1}.fa-balance-grid{grid-template-columns:1fr;padding:8px}.fa-balance-card{padding:9px 6px;border-right:0;border-bottom:1px solid #dce7f5}.fa-balance-card:last-child{border-bottom:0}.fa-diagnostic-row{grid-template-columns:18px minmax(0,1fr);gap:6px}.fa-diagnostic-row p{grid-column:2}.fa-reliability{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-reliability-cell:last-child{grid-column:1/-1}.fa-export{min-height:48px}}
        @media print{.fisfin-analysis{gap:8px;padding:0;background:#fff!important}.fa-export,.fa-head-tools{display:none!important}.fa-section,.fa-reliability{break-inside:avoid;box-shadow:none!important}.fa-exec-grid,.fa-balance-diagnostic{grid-template-columns:1.08fr .92fr}.fa-kpi-grid{grid-template-columns:repeat(8,minmax(0,1fr))}.fa-kpi-card{min-height:120px;padding:7px}.fa-chart-area{height:145px}.fa-profitability-body{grid-template-columns:110px minmax(0,1fr) 130px;padding:8px}.fa-donut{width:105px;height:105px}.fa-reliability-wrap{grid-template-columns:1fr}}
        /* Nouvelle maquette validée : 4 KPI par rangée, rentabilité en matrice 2 × 2. */
        .fa-kpi-section .fa-section-head{display:none}
        .fa-kpi-groups{padding:0}
        .fa-kpi-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
        .fa-kpi-card{min-height:145px;padding:14px 15px;border-radius:10px;box-shadow:0 2px 9px rgba(19,55,105,.06)}
        .fa-kpi-card-top{flex-direction:row;align-items:center;gap:10px}
        .fa-kpi-card-icon{width:38px;height:38px;border-radius:50%}
        .fa-kpi-card-label{font-size:13px}
        .fa-kpi-card-value{margin-top:10px;font-size:clamp(17px,1.35vw,22px)}
        .fa-kpi-card-foot{display:grid;grid-template-columns:auto 1fr;align-items:center;column-gap:8px;row-gap:5px;padding-top:8px}
        .fa-kpi-card-description{grid-column:1/-1;font-size:10px}
        .fa-kpi-badge{justify-self:start}
        .fa-exec-grid{grid-template-columns:minmax(0,1.08fr) minmax(0,.92fr);gap:12px}
        .fa-chart-area{height:190px}
        .fa-profitability-body{display:block;padding:16px 18px}
        .fa-profit-ratios{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:18px;row-gap:0}
        .fa-profit-ratio{min-height:76px;padding:13px 4px;border-bottom:1px solid #dfe8f4;font-size:12px}
        .fa-profit-ratio:nth-last-child(-n+2){border-bottom:0}
        .fa-profit-ratio strong{font-size:22px;color:#102b58;letter-spacing:-.035em}
        .fa-balance-diagnostic{grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr);gap:12px}
        .fa-balance-grid{padding:14px 12px 12px}
        .fa-balance-card strong{font-size:18px}
        .fa-diagnostic-row{grid-template-columns:18px minmax(0,1fr);align-items:start;padding:11px 0}
        .fa-diagnostic-row p{grid-column:2}
        .fa-reliability-wrap{grid-template-columns:minmax(0,1fr)}
        .fa-reliability-section .fa-section-head{min-height:40px}
        .fa-export{justify-self:end;width:220px;min-height:44px}
        @media(max-width:1200px){
          .fa-kpi-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
          .fa-exec-grid,.fa-balance-diagnostic{grid-template-columns:1fr}
        }
        @media(max-width:760px){
          .fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
          .fa-profit-ratios{grid-template-columns:1fr}
          .fa-profit-ratio:nth-last-child(-n+2){border-bottom:1px solid #dfe8f4}
          .fa-profit-ratio:last-child{border-bottom:0}
          .fa-profit-ratio strong{font-size:18px}
        }
        @media print{
          .fa-kpi-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
          .fa-profitability-body{display:block}
          .fa-profit-ratios{grid-template-columns:repeat(2,minmax(0,1fr))}
          .fa-reliability-wrap{grid-template-columns:1fr}
        }
      `}
      </style>

      <header className="fa-exec-head">
        <div className="fa-exec-title-wrap">
          <div className="fa-exec-title-icon"><BarChart3 /></div>
          <div><h1 className="fa-page-title">Analyse financière</h1><p className="fa-page-subtitle">Comprendre, diagnostiquer et piloter la santé financière de votre entreprise</p></div>
        </div>
        <div className="fa-exec-meta">
          <div className="fa-meta-item"><BarChart3/><span><strong>{ws.activeCompany.name}</strong>Exercice {ws.activeFiscalYear.label}</span></div>
          <div className="fa-meta-item"><Info/><span><strong>Période : {periodLabel}</strong>(balance mensuelle)</span></div>
          <div className="fa-meta-item"><RefreshCw/><span><strong>Dernière mise à jour</strong>le {updatedLabel}</span></div>
          <div className="fa-status"><CheckCircle2/>{analysis.isUnvalidatedPreview ? "Analyse à confirmer" : "Analyse validée"}</div>
        </div>
      </header>

      <section className="fa-section fa-kpi-section">
        <div className="fa-section-head"><h2 className="fa-section-title"><Gauge/>Synthèse financière</h2></div>
        <div className="fa-kpi-groups"><div className="fa-kpi-group"><div className="fa-kpi-grid">
          {executiveCards.map((card)=>{const Icon=card.icon;const previous=previousValue(card.id);const change=previous!==null&&previous!==0&&card.value!==null?((card.value-previous)/Math.abs(previous))*100:null;const status=financialStatus(card.id,card.value);return <article key={card.id} className="fa-kpi-card"><div className="fa-kpi-card-top"><span className="fa-kpi-card-icon"><Icon/></span><span className="fa-kpi-card-label">{card.label}</span></div><p className="fa-kpi-card-value tabular-nums">{formatFinancialValue(card.value,card.unit,currencyLabel)}</p><div className="fa-kpi-card-foot">{change!==null&&<p className="fa-kpi-comparison">{change>0?"↑ +":change<0?"↓ ":"→ "}{Math.abs(change).toLocaleString("fr-FR",{maximumFractionDigits:1})}%</p>}<span className={"fa-kpi-badge "+(status==="À surveiller"?"warning":status==="Non disponible"?"muted":"")}>{status}</span><span className="fa-kpi-card-description">{card.description}</span></div></article>})}
        </div></div></div>
      </section>

      <div className="fa-exec-grid">
        <section className="fa-section fa-activity-section">
          <div className="fa-section-head fa-filterable-head"><h2 className="fa-section-title"><TrendingUp/>Analyse de l’activité</h2><div className="fa-head-tools"><div className="fa-filter-group" aria-label="Période du graphique">{[3,6,12].map((range)=><button type="button" key={range} aria-pressed={activityRange===range} className={activityRange===range?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setActivityRange(range as 3|6|12)}>{range} mois</button>)}</div></div></div>
          <div className="fa-chart-body fa-performance-body">
            <div className="fa-chart-legend fa-performance-legend"><span><i className="fa-chart-dot" style={{background:"#1764d2"}}/>Chiffre d’affaires</span><span><i className="fa-chart-dot" style={{background:"#15976a"}}/>EBE</span><span><i className="fa-chart-dot" style={{background:"#173d9a"}}/>Résultat net</span></div>
            <div className="fa-chart-area fa-activity-chart">{activityChartData.length>0?<ResponsiveContainer width="100%" height="100%"><ComposedChart data={activityChartData} margin={{top:12,right:12,left:0,bottom:2}}><defs><linearGradient id="faRevenueWash" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1764d2" stopOpacity={.18}/><stop offset="95%" stopColor="#1764d2" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#e7eef8" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="period" tick={{fontSize:10,fill:"#526985"}} tickLine={false} axisLine={{stroke:"#d7e2f0"}} tickMargin={8}/><YAxis tick={{fontSize:9,fill:"#61758f"}} tickFormatter={(v:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:1}).format(v)} tickLine={false} axisLine={false} width={42}/><Tooltip contentStyle={{border:"1px solid #dce7f5",borderRadius:8,boxShadow:"0 8px 24px #17385c18",fontSize:10}} formatter={(v)=>typeof v==="number"?formatFinancialValue(v,"FCFA",currencyLabel):"Non disponible"}/><Area type="monotone" dataKey="ca" name="Chiffre d’affaires" stroke="#1764d2" strokeWidth={2.6} fill="url(#faRevenueWash)" activeDot={{r:5}}/><Line type="monotone" dataKey="ebe" name="EBE" stroke="#15976a" strokeWidth={2.5} dot={{r:3,strokeWidth:2,fill:"#fff"}} activeDot={{r:5}}/><Line type="monotone" dataKey="result" name="Résultat net" stroke="#173d9a" strokeWidth={2.5} dot={{r:3,strokeWidth:2,fill:"#fff"}} activeDot={{r:5}}/></ComposedChart></ResponsiveContainer>:<div className="fa-empty"><strong>Aucune période mensuelle exploitable</strong><p>Les graphiques apparaîtront dès qu’une balance mensuelle validée sera disponible.</p></div>}</div>
            <aside className="fa-reading"><span className="fa-reading-label">À retenir</span><strong>{activityChartData.length>1?activityChartData.length+" périodes comparables":"Point de situation · "+periodLabel}</strong><p>{activityTakeaway}</p></aside>
            <div className="fa-chart-footnote">{activityChartData.length===1?"Un seul mois disponible : aucune tendance n’est extrapolée.":activityChartData.length>1?activityChartData.length+" périodes mensuelles réelles affichées.":"Aucune donnée à représenter."}</div>
          </div>
        </section>

        <section className="fa-section fa-profitability-section">
          <div className="fa-section-head fa-filterable-head"><h2 className="fa-section-title"><CircleDollarSign/>Analyse de la rentabilité</h2><div className="fa-head-tools"><select aria-label="Filtrer les ratios de rentabilité" className="fa-filter-chip" value={profitabilityScope} onChange={(event)=>setProfitabilityScope(event.target.value as "all"|"margins"|"returns")}><option value="all">Détails</option><option value="margins">Marges</option><option value="returns">Rendement</option></select></div></div>
          <div className="fa-profitability-body">
            <div className="fa-profit-ratios">{visibleProfitabilityRows.map((item)=><article className="fa-profit-ratio" key={item.name}><span>{item.name}</span><strong>{item.value.toLocaleString("fr-FR",{maximumFractionDigits:2})} %</strong></article>)}{!visibleProfitabilityRows.length&&<div className="fa-empty"><strong>Ratios non calculables</strong><p>Les données nécessaires ne sont pas disponibles sur cette période.</p></div>}</div>
          </div>
        </section>
      </div>

      <div className="fa-balance-diagnostic">
        <section className="fa-section fa-balance-section">
          <div className="fa-section-head"><h2 className="fa-section-title"><Scale/>Équilibre financier</h2></div>
          <div className="fa-balance-grid">{balanceIds.map((id)=>{const item=analysis.indicators[id];const label=id==="IND013"?"FRNG":id==="IND016"?"BFR":"Trésorerie nette";const descriptor=id==="IND013"?"Ressources stables":id==="IND016"?"Besoin du cycle d’exploitation":"Position nette";const value=typeof item.value==="number"?item.value:null;const width=value===null?0:Math.max(0,Math.min(100,Math.abs(value)/balanceMax*100));const tone=value===null?"muted":id==="IND016"&&value>0?"warning":value>0?"positive":"warning";return <article className={"fa-balance-card "+tone} key={id}><span>{label}</span><strong>{formatFinancialValue(value,item.unit,currencyLabel)}</strong><small>{financialStatus(id,value)}</small><p>{descriptor}</p><div className="fa-balance-meter"><span style={{width:width+"%"}}/></div></article>})}</div>
          <div className="fa-balance-insight">{frngValue===null?"Le FRNG n’est pas calculable avec les postes disponibles.":bfrValue!==null&&frngValue<bfrValue?"Le BFR dépasse le FRNG et mobilise une part importante des ressources financières.":"Le financement du cycle d’exploitation doit être suivi au regard du FRNG et de la trésorerie nette."}</div>
        </section>

        <section className="fa-section fa-diagnostic-section">
          <div className="fa-section-head"><h2 className="fa-section-title"><AlertTriangle/>Diagnostic financier</h2><button type="button" className="fa-filter-chip" onClick={()=>setDiagnosticsExpanded(value=>!value)}>{diagnosticsExpanded?"Réduire les détails":"Voir tous les détails"} ›</button></div>
          <div className="fa-diagnostic-content">
            <div className="fa-diagnostic-row"><CheckCircle2 style={{color:"#139568"}}/><strong>Points forts</strong><p>{diagnosticStrength}</p></div>
            <div className="fa-diagnostic-row"><AlertTriangle style={{color:"#e99b18"}}/><strong>Points d’attention</strong><p>{diagnosticAttention}</p></div>
            <div className="fa-diagnostic-row"><Info style={{color:"#2875d5"}}/><strong>À vérifier</strong><p>{diagnosticVerify}</p></div>
            {diagnosticsExpanded&&<div className="fa-diagnostic-expanded"><div><strong>Points forts détaillés</strong><ul>{strongItems.map((item,index)=><li key={"s-"+index}>{item.message}</li>)}</ul></div><div><strong>Points d’attention détaillés</strong><ul>{attentionItems.map((item,index)=><li key={"a-"+index}>{item.message}</li>)}</ul></div><div><strong>Indicateurs à vérifier</strong><ul>{verificationItems.map((item)=><li key={item.id}><b>{item.name} :</b> {item.explanation || "Données à vérifier."}</li>)}</ul></div></div>}
          </div>
          {recommendation&&<p className="fa-recommendation"><strong>Recommandation :</strong><span>{recommendation}</span></p>}
        </section>
      </div>

      <div className="fa-reliability-wrap">
        <section className="fa-section fa-reliability-section">
          <div className="fa-section-head"><h2 className="fa-section-title"><ShieldCheck/>Fiabilité des données</h2></div>
          <div className="fa-reliability">
            <div className="fa-reliability-cell"><span>Indicateurs calculés</span><strong>{availableCount} <small>/ 30</small></strong></div>
            <div className="fa-reliability-cell"><span>À vérifier</span><strong>{toVerifyCount}</strong></div>
            <div className="fa-reliability-cell"><span>Non calculables</span><strong>{unavailableCount}</strong></div>
            <div className="fa-reliability-cell"><span>Anomalies</span><strong>{anomalyCount}</strong></div>
            <div className="fa-reliability-cell"><span>Statut de la balance</span><strong>{analysis.isUnvalidatedPreview?"Analysée":"Validée"}</strong></div>
            <div className="fa-reliability-cell"><CheckCircle2 style={{color:analysis.ready&&anomalyCount===0?"#119568":"#d18a1a",width:21,height:21,flex:"none"}}/><p>{reliabilityText}</p></div>
          </div>
        </section>
        <button type="button" className="fa-export" onClick={exportFinancialPdf}><Download/>Exporter l’analyse (PDF)</button>
      </div>
    </main>
  );
}
