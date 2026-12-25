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

  return (
    <main className="fisfin-analysis">
      <style>{String.raw`
        .fisfin-analysis{display:flex;flex-direction:column;gap:18px;width:100%;max-width:none;padding:2px 0 28px;color:#172b4d;background:#f5f7fa;font-family:inherit}
        .fisfin-analysis *{box-sizing:border-box}
        .fa-page-head{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;padding:4px 2px 14px;border-bottom:1px solid #dce3ec}
        .fa-page-title{margin:0;color:#102b60;font-size:25px;font-weight:750;letter-spacing:-.035em;line-height:1.2}
        .fa-page-subtitle{margin:6px 0 0;color:#68778d;font-size:12px;line-height:1.5}
        .fa-page-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
        .fa-page-actions button{height:36px;border-radius:6px;font-size:11px;font-weight:650}
        .fa-period-strip{display:grid;grid-template-columns:1.3fr 1fr 1fr 1fr;gap:0;border:1px solid #dce3ec;border-radius:8px;background:#fff}
        .fa-period-cell{min-width:0;padding:12px 15px;border-right:1px solid #e7ecf2}
        .fa-period-cell:last-child{border-right:0}
        .fa-period-label{display:block;margin-bottom:5px;color:#78869a;font-size:9px;font-weight:750;letter-spacing:.07em;text-transform:uppercase}
        .fa-period-value{display:block;overflow-wrap:anywhere;color:#1b2d49;font-size:12px;font-weight:700;line-height:1.35}
        .fa-period-note{display:block;margin-top:3px;color:#8793a4;font-size:9px;line-height:1.35}
        .fa-status{display:inline-flex;align-items:center;gap:6px;width:max-content;padding:5px 8px;border:1px solid #d9e2ec;border-radius:4px;background:#f6f8fb;color:#40536e;font-size:9px;font-weight:700}
        .fa-status:before{width:6px;height:6px;border-radius:50%;background:#26845c;content:""}
        .fa-status-preview{border-color:#f0d9a9;background:#fff8e8;color:#865b12}
        .fa-status-preview:before{background:#c58b25}
        .fa-comparison-line{display:flex;flex-wrap:wrap;align-items:center;gap:6px;color:#68778d;font-size:10px}
        .fa-comparison-line strong{color:#243b5c;font-weight:700}
        .fa-section{overflow:hidden;border:1px solid #dce3ec;border-radius:8px;background:#fff;box-shadow:0 1px 2px rgba(16,39,70,.025)}
        .fa-section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:46px;padding:11px 15px;border-bottom:1px solid #e6ebf1;background:#fff}
        .fa-section-title{display:flex;align-items:center;gap:8px;margin:0;color:#18365f;font-size:12px;font-weight:750}
        .fa-section-title svg{width:15px;height:15px;color:#28558f}
        .fa-section-head>span{color:#7b8798;font-size:9px;font-weight:550;text-align:right}
        .fa-kpi-groups{display:flex;flex-direction:column}
        .fa-kpi-group{padding:13px 14px 14px}
        .fa-kpi-group+.fa-kpi-group{border-top:1px solid #e9edf2}
        .fa-kpi-group-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px}
        .fa-kpi-group-heading strong{color:#40536e;font-size:10px;font-weight:750}
        .fa-kpi-group-heading span{color:#8793a4;font-size:9px}
        .fa-kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}
        .fa-kpi-card{display:flex;min-width:0;min-height:118px;flex-direction:column;padding:12px;border:1px solid #e2e8ef;border-radius:6px;background:#fff}
        .fa-kpi-card-top{display:flex;align-items:center;justify-content:space-between;gap:7px}
        .fa-kpi-card-label{color:#68778d;font-size:10px;font-weight:650}
        .fa-kpi-card-icon{display:flex;width:24px;height:24px;align-items:center;justify-content:center;border-radius:5px;background:#f0f4f9;color:#315a8e}
        .fa-kpi-card-icon svg{width:13px;height:13px}
        .fa-kpi-card-value{margin-top:10px;color:#122e57;font-size:clamp(16px,1.5vw,21px);font-weight:780;letter-spacing:-.035em;line-height:1.25;overflow-wrap:anywhere}
        .fa-kpi-card-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;margin-top:auto;padding-top:9px}
        .fa-kpi-card-description{color:#8a95a4;font-size:9px;line-height:1.35}
        .fa-kpi-badge{display:inline-flex;align-items:center;padding:3px 6px;border-radius:3px;background:#eef5f0;color:#32704f;font-size:8px;font-weight:700;white-space:nowrap}
        .fa-kpi-badge.warning{background:#fff5e5;color:#946719}
        .fa-kpi-badge.muted{background:#f0f2f5;color:#687588}
        .fa-kpi-comparison{color:#536b8a;font-size:9px;font-weight:700}
        .fa-analysis-columns{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(290px,1fr);gap:14px;align-items:stretch}
        .fa-analysis-side{display:grid;grid-template-rows:1fr 1fr;gap:14px;min-width:0}
        .fa-chart-body{padding:13px 14px}
        .fa-chart-subhead{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
        .fa-chart-subhead strong{color:#344863;font-size:10px;font-weight:700}
        .fa-chart-subhead span{color:#8a95a4;font-size:9px}
        .fa-chart-legend{display:flex;flex-wrap:wrap;gap:13px;margin:0 0 8px}
        .fa-chart-legend span{display:inline-flex;align-items:center;gap:5px;color:#69788d;font-size:9px}
        .fa-chart-dot{width:7px;height:7px;border-radius:50%}
        .fa-chart-area{height:235px;min-width:0}
        .fa-chart-area.compact{height:175px}
        .fa-empty{display:flex;min-height:155px;height:100%;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:18px;border:1px dashed #d7e0ea;border-radius:6px;background:#fafbfd;text-align:center}
        .fa-empty strong{color:#40536e;font-size:11px}
        .fa-empty p{max-width:290px;margin:0;color:#8290a2;font-size:9px;line-height:1.55}
        .fa-reading{height:100%;padding:14px;border-left:3px solid #315a8e;background:#f6f8fb}
        .fa-reading-label{color:#718096;font-size:9px;font-weight:750;letter-spacing:.06em;text-transform:uppercase}
        .fa-reading strong{display:block;margin-top:8px;color:#1b365d;font-size:12px;font-weight:750}
        .fa-reading p{margin:6px 0 0;color:#5e6e83;font-size:10px;line-height:1.65}
        .fa-balance-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;padding:13px}
        .fa-balance-card{min-width:0;padding:12px;border:1px solid #e2e8ef;border-radius:6px;background:#fbfcfd}
        .fa-balance-card span{display:block;color:#68778d;font-size:9px;font-weight:700}
        .fa-balance-card strong{display:block;margin-top:7px;color:#17365f;font-size:16px;font-weight:780;line-height:1.25;overflow-wrap:anywhere}
        .fa-balance-card small{display:block;margin-top:6px;color:#8290a2;font-size:9px}
        .fa-diagnostic-list{display:flex;flex-direction:column;padding:0 14px}
        .fa-diagnostic-row{display:grid;grid-template-columns:22px 112px minmax(0,1fr);align-items:start;gap:9px;padding:12px 0;border-bottom:1px solid #edf0f4}
        .fa-diagnostic-row:last-child{border-bottom:0}
        .fa-diagnostic-row>svg{width:16px;height:16px;margin-top:1px}
        .fa-diagnostic-row strong{color:#344863;font-size:10px;font-weight:750}
        .fa-diagnostic-row p{margin:0;color:#66768b;font-size:10px;line-height:1.55}
        .fa-recommendation{margin:0 14px 13px;padding:10px 12px;border-left:3px solid #315a8e;background:#f4f7fb;color:#465a75;font-size:10px;line-height:1.55}
        .fa-reliability{display:grid;grid-template-columns:repeat(5,minmax(0,1fr)) 1.5fr;border-top:1px solid #e7ecf2;background:#fbfcfd}
        .fa-reliability-cell{min-width:0;padding:11px 12px;border-right:1px solid #e7ecf2}
        .fa-reliability-cell:last-child{display:flex;align-items:center;gap:8px;border-right:0}
        .fa-reliability-cell span{display:block;color:#78869a;font-size:9px}
        .fa-reliability-cell strong{display:block;margin-top:4px;color:#1d385e;font-size:15px;font-weight:750}
        .fa-reliability-cell p{margin:0;color:#536780;font-size:9px;line-height:1.45}
        .fa-no-data{padding:28px;border:1px solid #dce3ec;border-radius:8px;background:#fff;text-align:center}
        .fa-no-data h2{margin:10px 0 5px;color:#1b365d;font-size:15px;font-weight:750}
        .fa-no-data p{max-width:470px;margin:0 auto;color:#68778d;font-size:11px;line-height:1.6}
        .fa-error-box{padding:14px;border:1px solid #efcaca;border-radius:6px;background:#fff8f8;color:#923d3d;font-size:11px}
        @media(max-width:1050px){.fa-analysis-columns{grid-template-columns:1fr}.fa-analysis-side{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto}}
        @media(max-width:760px){.fa-page-head{flex-direction:column}.fa-page-actions{width:100%;justify-content:flex-end}.fa-period-strip{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-period-cell:nth-child(2){border-right:0}.fa-period-cell:nth-child(-n+2){border-bottom:1px solid #e7ecf2}.fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-analysis-side{grid-template-columns:1fr}.fa-reliability{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-reliability-cell{border-bottom:1px solid #e7ecf2}.fa-reliability-cell:last-child{grid-column:1/-1}}
        @media(max-width:480px){.fisfin-analysis{gap:12px}.fa-page-title{font-size:21px}.fa-period-cell{padding:10px}.fa-kpi-group{padding:11px 9px}.fa-kpi-grid{gap:7px}.fa-kpi-card{min-height:116px;padding:9px}.fa-kpi-card-value{font-size:15px}.fa-section-head{align-items:flex-start;flex-direction:column}.fa-section-head>span{text-align:left}.fa-chart-area{height:205px}.fa-balance-grid{grid-template-columns:1fr;padding:10px}.fa-diagnostic-row{grid-template-columns:20px minmax(0,1fr);gap:7px}.fa-diagnostic-row p{grid-column:2}.fa-reliability-cell{padding:9px}.fa-reliability-cell strong{font-size:13px}}
        @media(prefers-reduced-motion:reduce){.fisfin-analysis *{scroll-behavior:auto!important;transition:none!important;animation:none!important}}
        @media print{.fisfin-analysis{background:#fff!important;gap:9px;padding:0}.fa-page-actions{display:none!important}.fa-page-head{padding-bottom:8px}.fa-section,.fa-period-strip{break-inside:avoid;box-shadow:none}.fa-analysis-columns{grid-template-columns:1.3fr 1fr}.fa-chart-area{height:175px}.fa-kpi-card{min-height:95px}}

        /* Executive finance report visual system */
        .fisfin-analysis{gap:22px;padding:10px 4px 36px;background:#f2f5fa;color:#172b49}
        .fa-page-head{align-items:center;padding:12px 4px 20px;border-bottom:1px solid #d9e2ee}
        .fa-page-title{font-size:30px;letter-spacing:-.045em;color:#102c55}
        .fa-page-subtitle{font-size:13px;color:#687b94}
        .fa-page-actions button{height:40px;padding-inline:15px;border-radius:7px;font-size:12px}
        .fa-period-strip{border:1px solid #dce4ef;border-radius:10px;box-shadow:0 3px 12px rgba(23,48,82,.035)}
        .fa-period-cell{padding:16px 18px}
        .fa-period-label{font-size:10px;letter-spacing:.08em;color:#7889a0}
        .fa-period-value{font-size:14px;color:#1b3559}
        .fa-period-note{font-size:10px;color:#8391a5}
        .fa-status{font-size:10px;padding:6px 9px;border-radius:5px}
        .fa-comparison-line{padding:0 3px;font-size:11px}
        .fa-section{border:1px solid #dce4ef;border-radius:10px;box-shadow:0 4px 16px rgba(22,45,76,.045)}
        .fa-section-head{min-height:56px;padding:15px 19px;background:linear-gradient(180deg,#fff 0%,#fbfcfe 100%)}
        .fa-section-title{font-size:14px;gap:10px;color:#18385f}
        .fa-section-title svg{width:17px;height:17px}
        .fa-section-head>span{font-size:10px;color:#78899f}
        .fa-kpi-group{padding:17px 18px 19px}
        .fa-kpi-group-heading{margin-bottom:13px}
        .fa-kpi-group-heading strong{font-size:12px;color:#29466b}
        .fa-kpi-group-heading span{font-size:10px;color:#8997a9}
        .fa-kpi-group:first-child .fa-kpi-grid{grid-template-columns:repeat(5,minmax(0,1fr))}
        .fa-kpi-group:last-child .fa-kpi-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
        .fa-kpi-grid{gap:11px}
        .fa-kpi-card{min-height:146px;padding:15px 15px 13px;border:1px solid #e0e7f0;border-radius:8px;background:#fff;box-shadow:0 2px 7px rgba(21,47,79,.025);transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}
        .fa-kpi-card:hover{transform:translateY(-2px);border-color:#b8c9df;box-shadow:0 8px 18px rgba(21,47,79,.075)}
        .fa-kpi-card-label{font-size:11px;color:#596f8b;font-weight:700}
        .fa-kpi-card-icon{width:30px;height:30px;border-radius:7px;background:#edf3fa;color:#244f83}
        .fa-kpi-card-icon svg{width:15px;height:15px}
        .fa-kpi-card-value{margin-top:15px;font-size:clamp(17px,1.65vw,23px);font-weight:800;color:#122f58;letter-spacing:-.04em}
        .fa-kpi-card-foot{padding-top:12px;gap:8px}
        .fa-kpi-card-description{font-size:10px;color:#8492a5}
        .fa-kpi-badge{padding:4px 7px;border-radius:4px;font-size:9px;letter-spacing:.01em}
        .fa-kpi-comparison{font-size:10px}
        .fa-analysis-columns{grid-template-columns:minmax(0,1.55fr) minmax(340px,1fr);gap:18px}
        .fa-analysis-side{gap:18px}
        .fa-chart-body{padding:18px 19px}
        .fa-chart-subhead{margin-bottom:12px}
        .fa-chart-subhead strong{font-size:12px;color:#304d70}
        .fa-chart-subhead span{font-size:10px;color:#8190a4}
        .fa-chart-legend{gap:17px;margin-bottom:12px}
        .fa-chart-legend span{font-size:10px;color:#60748e}
        .fa-chart-dot{width:8px;height:8px}
        .fa-chart-area{height:285px}
        .fa-chart-area.compact{height:205px}
        .fa-empty{min-height:190px;border-radius:8px;background:#f8fafd}
        .fa-empty strong{font-size:12px;color:#344f73}
        .fa-empty p{font-size:10px;color:#788ba3}
        .fa-reading{padding:18px;border-left-width:4px;border-radius:0 7px 7px 0;background:#f3f7fc}
        .fa-reading-label{font-size:10px}
        .fa-reading strong{font-size:16px;color:#1b3e68}
        .fa-reading p{font-size:11px;line-height:1.7}
        .fa-balance-grid{gap:12px;padding:17px 19px}
        .fa-balance-card{padding:16px;border:1px solid #e1e8f0;border-radius:8px;background:#f9fbfd}
        .fa-balance-card span{font-size:10px}
        .fa-balance-card strong{font-size:20px}
        .fa-balance-card small{font-size:10px}
        .fa-diagnostic-list{padding:2px 19px}
        .fa-diagnostic-row{grid-template-columns:24px 126px minmax(0,1fr);gap:11px;padding:16px 0}
        .fa-diagnostic-row strong{font-size:11px}
        .fa-diagnostic-row p{font-size:11px;line-height:1.65}
        .fa-recommendation{margin:0 19px 17px;padding:13px 15px;border-radius:0 6px 6px 0;font-size:11px}
        .fa-reliability{grid-template-columns:repeat(5,minmax(0,1fr)) 1.7fr}
        .fa-reliability-cell{padding:14px}
        .fa-reliability-cell span{font-size:10px}
        .fa-reliability-cell strong{font-size:17px}
        .fa-reliability-cell p{font-size:10px;line-height:1.55}
        @media(max-width:1180px){
          .fa-kpi-group:first-child .fa-kpi-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
          .fa-analysis-columns{grid-template-columns:1fr}
          .fa-analysis-side{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto}
        }
        @media(max-width:760px){
          .fisfin-analysis{gap:15px;padding:4px 0 24px}
          .fa-page-title{font-size:25px}
          .fa-period-strip{grid-template-columns:repeat(2,minmax(0,1fr))}
          .fa-period-cell{padding:12px}
          .fa-kpi-group:first-child .fa-kpi-grid,.fa-kpi-group:last-child .fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
          .fa-analysis-side{grid-template-columns:1fr}
          .fa-reliability{grid-template-columns:repeat(2,minmax(0,1fr))}
          .fa-reliability-cell:last-child{grid-column:1/-1}
          .fa-chart-area{height:245px}
        }
        @media(max-width:480px){
          .fa-page-title{font-size:22px}
          .fa-page-actions{justify-content:flex-start}
          .fa-kpi-card{min-height:132px;padding:11px}
          .fa-kpi-card-value{font-size:16px}
          .fa-kpi-card-description{font-size:9px}
          .fa-section-head{padding:12px 13px}
          .fa-section-head>span{text-align:left}
          .fa-chart-body{padding:13px}
          .fa-balance-grid{grid-template-columns:1fr;padding:12px}
          .fa-diagnostic-row{grid-template-columns:22px minmax(0,1fr);gap:8px}
          .fa-diagnostic-row p{grid-column:2}
        }
        @media print{
          .fisfin-analysis{gap:12px;background:#fff!important;padding:0}
          .fa-kpi-card,.fa-section,.fa-period-strip{box-shadow:none!important}
          .fa-kpi-card{min-height:110px}
          .fa-chart-area{height:190px}
        }
        .fisfin-analysis{gap:20px;width:100%;max-width:100%;min-width:0;padding:5px 0 32px;background:#f3f6fa;overflow-x:clip}
        .fisfin-analysis *{box-sizing:border-box;min-width:0}
        .fa-page-head{align-items:flex-end;padding:8px 3px 18px;border-bottom:1px solid #dce5ef}
        .fa-page-title{font-size:30px;font-weight:800;letter-spacing:-.045em;color:#102e54}
        .fa-page-subtitle{font-size:13px;color:#6d7f96}
        .fa-page-actions button{height:40px;padding:0 15px;border-radius:7px;font-size:11px;font-weight:700}
        .fa-period-strip{grid-template-columns:1.25fr 1fr 1fr 1.25fr;border:1px solid #dfe7f0;border-radius:10px;box-shadow:0 3px 12px #17385c08}
        .fa-period-cell{padding:15px 17px;border-color:#edf1f5}
        .fa-period-label{font-size:9px;font-weight:800;letter-spacing:.09em;color:#8391a4}
        .fa-period-value{font-size:12px;font-weight:750;color:#1b385d;overflow-wrap:anywhere}
        .fa-period-note{font-size:9px;overflow-wrap:anywhere}
        .fa-comparison-line{padding:10px 13px;border:1px solid #e2eaf2;border-radius:7px;background:#fafbfd;font-size:10px;line-height:1.5}
        .fa-section{border:1px solid #dfe7ef;border-radius:10px;box-shadow:0 3px 14px #17385c08}
        .fa-section-head{min-height:54px;padding:14px 18px;border-bottom:1px solid #e9eef3}
        .fa-section-title{font-size:13px;font-weight:800;color:#1a3b64}
        .fa-section-title svg{width:17px;height:17px;color:#315f93}
        .fa-section-head>span{font-size:9px;color:#8290a2}
        .fa-kpi-group{padding:16px 17px 18px}
        .fa-kpi-group-heading{margin-bottom:12px}
        .fa-kpi-group-heading strong{font-size:11px;font-weight:800;color:#3b5677}
        .fa-kpi-group-heading span{font-size:9px;color:#8b98a8}
        .fa-kpi-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
        .fa-kpi-card{min-height:132px;padding:13px;border:1px solid #e4ebf2;border-radius:8px;background:#fff;transition:border-color .16s,box-shadow .16s}
        .fa-kpi-card:hover{border-color:#c4d4e5;box-shadow:0 5px 14px #17385c0d}
        .fa-kpi-card-label{font-size:10px;font-weight:750;color:#687d96}
        .fa-kpi-card-icon{width:28px;height:28px;border-radius:6px;background:#eef4fa;color:#315e91}
        .fa-kpi-card-value{margin-top:13px;font-size:clamp(16px,1.45vw,22px);font-weight:800;letter-spacing:-.04em;color:#153456;overflow-wrap:anywhere}
        .fa-kpi-card-description{font-size:9px;color:#8a98a9;line-height:1.4}
        .fa-kpi-badge{padding:4px 7px;border-radius:4px;font-size:8px;font-weight:800}
        .fa-analysis-columns{grid-template-columns:minmax(0,1.45fr) minmax(290px,1fr);gap:16px}
        .fa-analysis-side{gap:16px}
        .fa-chart-body{padding:16px 18px}
        .fa-chart-subhead strong{font-size:11px;font-weight:750;color:#3a5576}
        .fa-chart-subhead span{font-size:9px;color:#8795a6}
        .fa-chart-legend{gap:14px;margin-bottom:11px}
        .fa-chart-legend span{font-size:9px;color:#71839a}
        .fa-chart-area{height:270px;width:100%;min-width:0}
        .fa-chart-area.compact{height:195px}
        .fa-empty{min-height:170px;border:1px dashed #dce5ee;border-radius:7px;background:#fafbfd}
        .fa-empty strong{font-size:11px;color:#405b7c}
        .fa-empty p{font-size:9px;color:#8593a5;line-height:1.6}
        .fa-reading{padding:16px;border-left:3px solid #37699f;border-radius:0 7px 7px 0;background:#f4f8fc}
        .fa-reading-label{font-size:9px;font-weight:800;letter-spacing:.08em}
        .fa-reading strong{font-size:22px;font-weight:800;color:#193c66}
        .fa-reading p{font-size:10px;line-height:1.65;color:#647890}
        .fa-balance-grid{gap:10px;padding:15px 17px}
        .fa-balance-card{padding:13px;border:1px solid #e5ebf2;border-radius:7px;background:#fafbfd}
        .fa-balance-card span{font-size:9px;font-weight:750;color:#74869d}
        .fa-balance-card strong{font-size:18px;font-weight:800;color:#18385e;overflow-wrap:anywhere}
        .fa-diagnostic-list{padding:2px 17px}
        .fa-diagnostic-row{grid-template-columns:22px 112px minmax(0,1fr);gap:9px;padding:13px 0}
        .fa-diagnostic-row strong{font-size:10px;font-weight:800;color:#405a79}
        .fa-diagnostic-row p{font-size:9px;line-height:1.6;overflow-wrap:anywhere}
        .fa-recommendation{margin:0 17px 15px;padding:12px 14px;border-radius:0 6px 6px 0;background:#f4f8fc;font-size:10px;line-height:1.6}
        .fa-reliability{grid-template-columns:repeat(5,minmax(0,1fr)) 1.6fr;background:#fafbfd}
        .fa-reliability-cell{padding:12px;border-color:#e8edf2}
        .fa-reliability-cell span{font-size:9px}
        .fa-reliability-cell strong{font-size:16px;font-weight:800;overflow-wrap:anywhere}
        .fa-reliability-cell p{font-size:9px;line-height:1.5}
        @media(max-width:1050px){.fa-analysis-columns{grid-template-columns:1fr}.fa-analysis-side{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto}}
        @media(max-width:760px){.fa-page-head{align-items:flex-start;flex-direction:column}.fa-page-actions{width:100%}.fa-period-strip{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-period-cell:nth-child(2){border-right:0}.fa-period-cell:nth-child(-n+2){border-bottom:1px solid #edf1f5}.fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-analysis-side{grid-template-columns:1fr}.fa-reliability{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-reliability-cell:last-child{grid-column:1/-1}}
        @media(max-width:480px){.fisfin-analysis{gap:12px;padding:0 0 22px}.fa-page-title{font-size:23px}.fa-page-actions button{flex:1;padding:0 8px}.fa-period-cell{padding:11px}.fa-kpi-group{padding:12px 10px}.fa-kpi-grid{gap:7px}.fa-kpi-card{min-height:120px;padding:10px}.fa-kpi-card-value{font-size:15px}.fa-kpi-card-description{font-size:8px}.fa-section-head{align-items:flex-start;flex-direction:column;padding:12px 13px}.fa-section-head>span{text-align:left}.fa-chart-body{padding:12px}.fa-chart-area{height:225px}.fa-chart-area.compact{height:185px}.fa-balance-grid{grid-template-columns:1fr;padding:11px}.fa-diagnostic-row{grid-template-columns:20px minmax(0,1fr);gap:7px}.fa-diagnostic-row p{grid-column:2}.fa-reliability-cell{padding:9px}.fa-reliability-cell strong{font-size:14px}}
        @media(prefers-reduced-motion:reduce){.fisfin-analysis *{transition:none!important;animation:none!important}}
        @media print{.fisfin-analysis{gap:10px;background:#fff!important;padding:0}.fa-page-actions{display:none!important}.fa-section,.fa-period-strip{break-inside:avoid;box-shadow:none}.fa-chart-area{height:185px}.fa-kpi-card{min-height:100px}}

        /* Final refinements: compact layout, bespoke charts and functional filters */
        .fisfin-analysis{gap:16px;padding:4px 0 24px}
        .fa-page-head{align-items:center;gap:24px;padding:12px 2px 18px}
        .fa-heading-copy{min-width:0}
        .fa-eyebrow{display:flex;align-items:center;gap:7px;margin-bottom:9px;color:#8190a3;font-size:9px;font-weight:850;letter-spacing:.13em}
        .fa-eyebrow>span:not(.fa-eyebrow-mark){color:#bdc7d3}
        .fa-eyebrow-mark{width:7px;height:7px;border-radius:2px;background:#2f6197;box-shadow:0 0 0 3px #2f619714}
        .fa-heading-title-row{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
        .fa-page-title{font-size:29px;line-height:1.15}
        .fa-heading-status{display:inline-flex;align-items:center;gap:7px;padding:5px 9px;border:1px solid #dce9e1;border-radius:5px;background:#f3f8f5;color:#347353;font-size:9px;font-weight:800}
        .fa-heading-status:before{width:6px;height:6px;border-radius:50%;background:#3b936b;content:""}
        .fa-heading-status.provisional{border-color:#f0dfbd;background:#fff9ed;color:#986b20}
        .fa-heading-status.provisional:before{background:#c58b32}
        .fa-page-subtitle{margin-top:7px;font-size:12px}
        .fa-heading-context{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px;color:#7c8da2;font-size:10px}
        .fa-heading-context strong{color:#2c4668;font-size:11px;font-weight:800}
        .fa-context-separator{color:#c1cad5}
        .fa-page-actions{align-self:center;gap:9px}
        .fa-page-actions button{height:39px;padding:0 14px;border-radius:7px;font-size:10px;font-weight:750;white-space:nowrap}
        .fa-action-refresh{border-color:#d9e3ee!important;background:#fff!important;color:#3c587a!important}
        .fa-action-export{background:#173f70!important;color:#fff!important;box-shadow:0 3px 8px #173f7020}
        .fa-period-strip{grid-template-columns:1fr 1fr 1.5fr;border-radius:9px;box-shadow:none}
        .fa-period-cell{padding:12px 16px}
        .fa-period-value{font-size:11px}
        .fa-source-cell .fa-period-value{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .fa-comparison-line{padding:9px 12px;border:1px solid #e5ebf2;border-radius:7px;background:#fafbfd}
        .fa-analysis-columns{align-items:start;gap:15px}
        .fa-performance-layout{grid-template-columns:minmax(0,1.5fr) minmax(320px,1fr)}
        .fa-analysis-side{grid-template-rows:auto auto;align-content:start;gap:15px}
        .fa-section{min-width:0;border-radius:9px;box-shadow:0 2px 9px #19385b08}
        .fa-filterable-head{align-items:center;gap:12px;min-height:66px;padding:13px 17px}
        .fa-filterable-head>div:first-child{min-width:0}
        .fa-filterable-head .fa-section-title{font-size:13px}
        .fa-section-kicker{margin:5px 0 0 26px;color:#8a98aa;font-size:9px;line-height:1.4}
        .fa-head-tools{display:flex;flex-direction:column;align-items:flex-end;gap:7px}
        .fa-period-hint{color:#8996a7;font-size:9px}
        .fa-filter-group{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:3px;border:1px solid #e6ecf3;border-radius:7px;background:#f7f9fc}
        .fa-filter-chip{min-height:25px;padding:0 9px;border:0;border-radius:5px;background:transparent;color:#75859a;font-size:9px;font-weight:750;cursor:pointer;transition:background .15s,color .15s,box-shadow .15s}
        .fa-filter-chip:hover{background:#edf2f8;color:#294b73}
        .fa-filter-chip.active{background:#fff;color:#1e4778;box-shadow:0 1px 4px #18385b18}
        .fa-chart-body{padding:13px 17px 12px}
        .fa-performance-body{padding-top:14px;padding-bottom:10px}
        .fa-performance-legend{margin:0 0 3px;padding:0 3px;gap:19px}
        .fa-performance-legend span{font-size:9px}
        .fa-chart-dot{width:8px;height:8px}
        .fa-activity-chart{height:272px}
        .fa-chart-footnote{margin-top:1px;padding:0 3px;color:#94a0ae;font-size:9px;line-height:1.4}
        .fa-profitability-section{height:auto}
        .fa-profitability-body{padding:16px 18px 14px}
        .fa-profit-scale{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:17px;color:#8291a4;font-size:9px}
        .fa-profit-scale>div{display:flex;gap:12px;color:#9aa6b4;font-variant-numeric:tabular-nums}
        .fa-profit-rows{display:flex;flex-direction:column;gap:17px}
        .fa-profit-row{min-width:0}
        .fa-profit-row-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:7px}
        .fa-profit-row-top strong{color:#536a85;font-size:10px;font-weight:700}
        .fa-profit-row-top b{color:#1c3d65;font-size:12px;font-weight:850;font-variant-numeric:tabular-nums;white-space:nowrap}
        .fa-profit-track{position:relative;height:9px;overflow:hidden;border-radius:99px;background:#edf1f6}
        .fa-profit-fill{display:block;height:100%;min-width:2px;border-radius:99px;transition:width .45s ease}
        .fa-profit-fill.commercial{background:linear-gradient(90deg,#7a9cc3,#416f9f)}
        .fa-profit-fill.ebe{background:linear-gradient(90deg,#8bc3a8,#398665)}
        .fa-profit-fill.net{background:linear-gradient(90deg,#b6a0d5,#8060a9)}
        .fa-profit-fill.return{background:linear-gradient(90deg,#e0c18a,#b8873d)}
        .fa-profit-scale-labels{display:flex;justify-content:space-between;margin-top:12px;padding-top:8px;border-top:1px solid #edf1f5;color:#a0aab7;font-size:8px;font-variant-numeric:tabular-nums}
        .fa-profit-empty{min-height:120px}
        .fa-reading{min-height:0;padding:15px 16px}
        .fa-reading strong{font-size:20px}
        .fa-reading p{margin-top:7px;font-size:10px;line-height:1.55}
        .fa-balance-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:15px 16px}
        .fa-balance-card{position:relative;min-height:150px;padding:14px 14px 13px;border-radius:8px;background:#fff}
        .fa-balance-card:before{position:absolute;top:0;left:14px;width:28px;height:3px;border-radius:0 0 3px 3px;background:#8ba0b9;content:""}
        .fa-balance-card.warning:before{background:#c18a37}
        .fa-balance-card.positive:before{background:#398665}
        .fa-balance-card.muted:before{background:#aab5c2}
        .fa-balance-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
        .fa-balance-card-head span{color:#637891;font-size:10px;font-weight:800;letter-spacing:.04em}
        .fa-balance-card-head i{color:#b2bdca;font-size:9px;font-style:normal;font-weight:800}
        .fa-balance-card strong{margin-top:17px;font-size:clamp(16px,1.5vw,20px);letter-spacing:-.035em}
        .fa-balance-card small{display:inline-flex;margin-top:8px;padding:4px 7px;border-radius:4px;background:#f0f4f8;color:#63768d;font-size:9px;font-weight:800}
        .fa-balance-card.warning small{background:#fff5e6;color:#946b25}
        .fa-balance-card.positive small{background:#edf7f1;color:#347652}
        .fa-balance-card p{margin:9px 0 0;color:#8a98a9;font-size:9px;line-height:1.4}
        .fa-structure-insight{display:grid;grid-template-columns:minmax(190px,.8fr) minmax(0,1.2fr);align-items:center;gap:14px;margin:0 16px 15px;padding:13px 15px;border:1px solid #e6edf4;border-radius:7px;background:#f8fafc}
        .fa-structure-equation{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;color:#60758f;font-size:10px;font-weight:800}
        .fa-structure-equation span{padding:6px 8px;border:1px solid #e1e8f0;border-radius:5px;background:#fff}
        .fa-structure-equation b{color:#a1adbb}
        .fa-structure-equation strong{color:#1f4c7c}
        .fa-structure-insight p{margin:0;color:#7a899c;font-size:9px;line-height:1.55}
        .fa-structure-history{padding:0 16px 15px}
        .fa-structure-history .fa-chart-subhead{margin:0 0 9px}
        .fa-structure-history .fa-chart-legend{margin-bottom:5px}
        .fa-structure-chart{height:210px}
        .fa-structure-note{display:flex;align-items:flex-start;gap:9px;margin:0 16px 15px;padding:11px 13px;border:1px solid #e5ebf2;border-radius:7px;background:#f8fafc;color:#78899e;font-size:9px;line-height:1.55}
        .fa-structure-note-mark{width:7px;height:7px;flex:none;margin-top:3px;border-radius:50%;background:#5e83ad;box-shadow:0 0 0 3px #5e83ad18}
        .fa-diagnostic-content{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:14px 16px}
        .fa-diagnostic-block{min-width:0;padding:13px 14px;border:1px solid #e7edf3;border-radius:7px;background:#fff}
        .fa-diagnostic-block.verify{grid-column:1/-1}
        .fa-diagnostic-block-title{display:flex;align-items:center;gap:8px;margin-bottom:9px}
        .fa-diagnostic-block-title svg{width:15px;height:15px;flex:none}
        .fa-diagnostic-block.strengths .fa-diagnostic-block-title svg{color:#398665}
        .fa-diagnostic-block.attention .fa-diagnostic-block-title svg{color:#bd8737}
        .fa-diagnostic-block.verify .fa-diagnostic-block-title svg{color:#4778a9}
        .fa-diagnostic-block-title strong{color:#405976;font-size:10px;font-weight:850}
        .fa-diagnostic-block-title>span{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;margin-left:auto;padding:0 6px;border-radius:5px;background:#f0f4f8;color:#6d8198;font-size:9px;font-weight:800}
        .fa-diagnostic-block ul{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
        .fa-diagnostic-block li{position:relative;padding-left:12px;color:#657990;font-size:9px;line-height:1.55;overflow-wrap:anywhere}
        .fa-diagnostic-block li:before{position:absolute;top:6px;left:0;width:4px;height:4px;border-radius:50%;background:#9aabc0;content:""}
        .fa-diagnostic-block.verify li{display:flex;flex-direction:column;gap:2px}
        .fa-diagnostic-block.verify li strong{color:#3c5879;font-size:9px}
        .fa-diagnostic-block.verify li span{color:#8492a3;font-size:9px}
        .fa-diagnostic-empty{margin:0;color:#8a98a8;font-size:9px;line-height:1.5}
        .fa-diagnostic-more{margin:8px 0 0;color:#71849a;font-size:9px;font-weight:750}
        .fa-recommendation{display:flex;flex-direction:column;gap:4px;margin:0 16px 14px;padding:11px 13px;border:1px solid #e4ebf3;border-left:3px solid #315f96;border-radius:0 6px 6px 0;background:#f7f9fc}
        .fa-recommendation strong{color:#405a78;font-size:9px}
        .fa-recommendation span{color:#697d94;font-size:9px;line-height:1.5}
        .fa-reliability{grid-template-columns:repeat(5,minmax(0,1fr));gap:0;background:#fafbfd}
        .fa-reliability-cell{padding:11px 12px;border-right:1px solid #e8edf3}
        .fa-reliability-cell strong{font-size:16px}
        .fa-reliability-cell strong small{color:#a0acba;font-size:9px;font-weight:700}
        .fa-reliability-cell.reliability-summary{grid-column:1/-1;display:flex;align-items:center;gap:9px;padding:11px 15px;border-top:1px solid #e8edf3;background:#f7f9fc}
        .fa-reliability-cell.reliability-summary svg{width:17px;height:17px;flex:none}
        .fa-reliability-cell.reliability-summary p{font-size:9px}
        @media(max-width:1180px){.fa-performance-layout{grid-template-columns:minmax(0,1.25fr) minmax(300px,1fr)}.fa-structure-layout{grid-template-columns:1fr}.fa-structure-section{width:100%}}
        @media(max-width:960px){.fa-performance-layout{grid-template-columns:1fr}.fa-analysis-side{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto}.fa-structure-layout{grid-template-columns:1fr}}
        @media(max-width:760px){
          .fisfin-analysis{gap:13px;padding:2px 0 20px}
          .fa-page-head{align-items:flex-start;flex-direction:column;gap:14px;padding:8px 2px 15px}
          .fa-page-title{font-size:25px}
          .fa-page-actions{width:100%;align-self:stretch}
          .fa-page-actions button{flex:1;justify-content:center}
          .fa-period-strip{grid-template-columns:repeat(2,minmax(0,1fr))}
          .fa-period-cell:nth-child(2){border-right:0}
          .fa-period-cell:nth-child(-n+2){border-bottom:1px solid #edf1f5}
          .fa-source-cell{grid-column:1/-1;border-right:0}
          .fa-filterable-head{align-items:flex-start;flex-direction:column}
          .fa-head-tools{align-items:flex-start}
          .fa-analysis-side{grid-template-columns:1fr}
          .fa-balance-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
          .fa-structure-insight{grid-template-columns:1fr}
          .fa-diagnostic-content{grid-template-columns:1fr}
          .fa-diagnostic-block.verify{grid-column:auto}
          .fa-reliability{grid-template-columns:repeat(2,minmax(0,1fr))}
          .fa-reliability-cell.reliability-summary{grid-column:1/-1}
          .fa-activity-chart{height:245px}
        }
        @media(max-width:520px){
          .fa-heading-context{gap:6px;font-size:9px}
          .fa-page-title{font-size:23px}
          .fa-page-actions button{padding:0 8px;font-size:9px}
          .fa-period-cell{padding:10px}
          .fa-filter-group{max-width:100%}
          .fa-filter-chip{padding:0 7px;font-size:8px}
          .fa-balance-grid{grid-template-columns:1fr;padding:12px}
          .fa-balance-card{min-height:130px}
          .fa-diagnostic-filters{width:100%}
          .fa-diagnostic-filters .fa-filter-chip{flex:1}
          .fa-reliability-cell{padding:9px}
          .fa-activity-chart{height:220px}
          .fa-structure-chart{height:190px}
        }
        @media(prefers-reduced-motion:reduce){.fisfin-analysis *{transition:none!important}}
        @media print{.fisfin-analysis{gap:10px;padding:0;background:#fff!important}.fa-page-actions,.fa-filter-group{display:none!important}.fa-section,.fa-period-strip{break-inside:avoid;box-shadow:none!important}.fa-performance-layout,.fa-structure-layout{grid-template-columns:1fr}.fa-activity-chart{height:210px}}

        /* Premium visual finish */
        .fisfin-analysis{gap:18px;background:linear-gradient(180deg,#f3f6fa 0%,#f7f9fc 42%,#f3f6fa 100%);color:#172f50}
        .fa-page-head{position:relative;isolation:isolate;overflow:hidden;align-items:center;padding:22px 24px 20px;border:1px solid #e0e8f1;border-radius:13px;background:radial-gradient(ellipse at 88% 12%,#e2edf9 0%,#f5f8fc 36%,#fff 76%);box-shadow:0 8px 28px #17385b0a}
        .fa-page-head:after{position:absolute;z-index:-1;right:8%;bottom:-58px;width:210px;height:120px;border:1px solid #dce7f3;border-radius:50%;background:linear-gradient(135deg,#ffffff00,#dce9f71c);content:"";transform:rotate(-18deg)}
        .fa-eyebrow{margin-bottom:11px;color:#72849b;font-size:9px;letter-spacing:.17em}
        .fa-eyebrow-mark{width:8px;height:8px;border-radius:3px;background:#24568b;box-shadow:0 0 0 4px #2e669b13}
        .fa-page-title{color:#142f55;font-size:30px;font-weight:780;letter-spacing:-.045em}
        .fa-heading-status{padding:6px 10px;border-radius:20px;box-shadow:0 2px 5px #244a7010}
        .fa-page-subtitle{max-width:560px;color:#72839a;font-size:11px;line-height:1.6}
        .fa-heading-context{gap:9px;margin-top:14px}
        .fa-heading-context strong{color:#244b77}
        .fa-page-actions{position:relative;z-index:1}
        .fa-page-actions button{height:40px;border-radius:8px;transition:transform .18s ease,box-shadow .18s ease,background .18s ease}
        .fa-page-actions button:hover{transform:translateY(-1px);box-shadow:0 6px 15px #183d681c}
        .fa-action-refresh{background:#ffffffd9!important}
        .fa-action-export{background:linear-gradient(135deg,#214f83,#163b6b)!important;box-shadow:0 5px 13px #173f7026!important}
        .fa-period-strip{overflow:hidden;border:1px solid #e1e8f0;border-radius:10px;background:linear-gradient(110deg,#fff,#fbfcfe);box-shadow:0 4px 16px #17385b08}
        .fa-period-cell{position:relative;padding:14px 17px}
        .fa-period-cell:not(:last-child):after{position:absolute;top:17px;right:0;bottom:17px;width:1px;background:#e8edf3;content:""}
        .fa-period-label{margin-bottom:6px;color:#91a0b2;font-size:8px;font-weight:850;letter-spacing:.1em;text-transform:uppercase}
        .fa-period-value{color:#294768;font-size:11px;font-weight:800}
        .fa-period-note{margin-top:4px;color:#9aa6b5;font-size:9px}
        .fa-section{overflow:hidden;border:1px solid #e2e9f1;border-radius:11px;background:#fff;box-shadow:0 5px 20px #19385b09;transition:box-shadow .2s ease,border-color .2s ease}
        .fa-section:hover{border-color:#d7e2ee;box-shadow:0 8px 24px #19385b10}
        .fa-section-head{min-height:61px;padding:15px 18px;border-bottom:1px solid #edf1f5;background:linear-gradient(110deg,#fff 0%,#fbfcfe 100%)}
        .fa-section-title{gap:10px;color:#213f63;font-size:13px;font-weight:850;letter-spacing:-.015em}
        .fa-section-title svg{width:17px;height:17px;padding:3px;box-sizing:content-box;border:1px solid #e3ebf4;border-radius:7px;background:#f2f6fb;color:#356493;stroke-width:2.1}
        .fa-section-head>span{color:#92a0b1;font-size:9px}
        .fa-section-kicker{margin-left:29px;color:#8b9aae;font-size:9px}
        .fa-kpi-groups{gap:15px;padding:16px}
        .fa-kpi-group{padding:13px;border:1px solid #e8edf3;border-radius:9px;background:linear-gradient(145deg,#fff,#fbfcfe)}
        .fa-kpi-group-heading{margin-bottom:12px}
        .fa-kpi-group-heading strong{color:#3a5676;font-size:10px;font-weight:850}
        .fa-kpi-group-heading span{color:#9aa7b6;font-size:9px}
        .fa-kpi-card{position:relative;min-width:0;overflow:hidden;padding:14px 14px 12px;border:1px solid #e7edf4;border-radius:9px;background:#fff;box-shadow:0 2px 7px #17385b06;transition:transform .2s ease,border-color .2s ease,box-shadow .2s ease}
        .fa-kpi-card:before{position:absolute;top:0;left:0;width:100%;height:2px;background:linear-gradient(90deg,#315f96,#88a9cc 65%,#dbe6f1);content:"";opacity:.7}
        .fa-kpi-card:hover{transform:translateY(-2px);border-color:#d2dfec;box-shadow:0 8px 18px #17385b10}
        .fa-kpi-card-label{color:#71839a;font-size:9px;font-weight:750}
        .fa-kpi-card-icon{display:grid;width:29px;height:29px;place-items:center;border:1px solid #e5edf5;border-radius:8px;background:#f4f8fc;color:#3d6c9c}
        .fa-kpi-card-icon svg{width:14px;height:14px}
        .fa-kpi-card-value{margin:12px 0 11px;color:#183c66;font-size:clamp(18px,1.6vw,23px);font-weight:850;letter-spacing:-.045em;line-height:1.15;overflow-wrap:anywhere}
        .fa-kpi-card-description{color:#93a0af;font-size:8px}
        .fa-kpi-badge{padding:4px 7px;border:1px solid #e5eee8;border-radius:20px;background:#f3f8f5;color:#3d805e;font-size:8px;font-weight:800}
        .fa-kpi-badge.warning{border-color:#f2e6d1;background:#fff8ed;color:#a77931}
        .fa-kpi-badge.muted{border-color:#e8edf2;background:#f7f9fb;color:#8291a3}
        .fa-kpi-comparison{color:#6685a7;font-size:8px}
        .fa-filter-group{border-color:#e2e9f1;background:#f4f7fa}
        .fa-filter-chip{min-height:27px;padding:0 10px;border-radius:5px}
        .fa-filter-chip.active{background:#fff;color:#204e7d;box-shadow:0 1px 4px #17385b16,0 0 0 1px #e3eaf2}
        .fa-filter-chip:focus-visible,.fa-page-actions button:focus-visible{outline:2px solid #6b96c1;outline-offset:2px}
        .fa-chart-body{padding:15px 18px}
        .fa-performance-body{background:linear-gradient(180deg,#fff 0%,#fcfdff 100%)}
        .fa-performance-legend{gap:18px}
        .fa-performance-legend span{color:#75879d;font-weight:700}
        .fa-chart-area{border-radius:8px}
        .fa-activity-chart{height:285px;margin-top:3px}
        .fa-chart-footnote{padding-top:6px;color:#9aa7b5}
        .fa-profitability-body{padding:18px 19px 15px}
        .fa-profit-row-top strong{color:#536b86;font-size:10px}
        .fa-profit-row-top b{color:#1d416b;font-size:13px}
        .fa-profit-track{height:10px;background:linear-gradient(90deg,#f0f3f7,#eaf0f6)}
        .fa-profit-fill{box-shadow:inset 0 1px 1px #ffffff50}
        .fa-profit-scale{margin-bottom:20px}
        .fa-reading{border:1px solid #e7edf4;border-radius:9px;background:linear-gradient(135deg,#f8fbfe,#f2f6fb)}
        .fa-reading-label{color:#8294a9;font-size:9px;font-weight:800;letter-spacing:.07em;text-transform:uppercase}
        .fa-reading strong{color:#214d7c;font-size:24px;letter-spacing:-.04em}
        .fa-reading p{color:#7c8da2}
        .fa-balance-grid{gap:12px}
        .fa-balance-card{overflow:hidden;border:1px solid #e5ebf2;border-radius:9px;background:linear-gradient(155deg,#fff 0%,#fbfcfe 100%);box-shadow:0 2px 7px #17385b07;transition:transform .18s ease,box-shadow .18s ease}
        .fa-balance-card:hover{transform:translateY(-2px);box-shadow:0 7px 17px #17385b10}
        .fa-balance-card:before{left:0;width:100%;height:3px;border-radius:0;background:linear-gradient(90deg,#7895b6,#c5d4e4)}
        .fa-balance-card.warning:before{background:linear-gradient(90deg,#c18a37,#e6c58f)}
        .fa-balance-card.positive:before{background:linear-gradient(90deg,#398665,#a4d0b9)}
        .fa-balance-card.muted:before{background:linear-gradient(90deg,#aab5c2,#dce2e9)}
        .fa-balance-card strong{color:#1d416b;font-size:clamp(16px,1.55vw,21px)}
        .fa-balance-card p{color:#8b9bad}
        .fa-structure-insight{border-color:#e1eaf3;background:linear-gradient(110deg,#f7fafd,#f2f6fb)}
        .fa-structure-equation span{border-color:#dfe8f1;color:#426486}
        .fa-structure-equation strong{color:#214e7d}
        .fa-structure-history{padding-top:5px}
        .fa-diagnostic-block{border-color:#e5ebf2;background:linear-gradient(145deg,#fff,#fcfdfe);transition:border-color .18s ease,box-shadow .18s ease}
        .fa-diagnostic-block:hover{border-color:#d7e2ee;box-shadow:0 4px 12px #17385b08}
        .fa-diagnostic-block-title strong{color:#3b5878;font-size:10px}
        .fa-diagnostic-block-title>span{border:1px solid #e5ebf2;background:#f5f8fb}
        .fa-diagnostic-block.strengths{border-top:2px solid #75ad91}
        .fa-diagnostic-block.attention{border-top:2px solid #d6ae6b}
        .fa-diagnostic-block.verify{border-top:2px solid #82a4c8}
        .fa-recommendation{border-color:#e0e9f2;border-left-color:#315f96;background:linear-gradient(110deg,#f5f9fd,#fbfcfe)}
        .fa-reliability{border-top:1px solid #e7edf3;background:#fbfcfe}
        .fa-reliability-cell strong{color:#23496f}
        .fa-reliability-cell.reliability-summary{background:#f4f7fb}
        @media(max-width:760px){
          .fa-page-head{padding:18px 16px;border-radius:10px}
          .fa-page-title{font-size:25px}
          .fa-period-cell:not(:last-child):after{display:none}
          .fa-kpi-groups{padding:11px}
          .fa-kpi-group{padding:10px}
          .fa-kpi-card{padding:12px}
          .fa-activity-chart{height:250px}
        }
        @media(max-width:520px){
          .fa-page-head{padding:16px 13px}
          .fa-page-title{font-size:23px}
          .fa-section-head{padding:13px 14px}
          .fa-chart-body{padding:12px 13px}
          .fa-activity-chart{height:225px}
        }
        @media(prefers-reduced-motion:reduce){.fa-section,.fa-kpi-card,.fa-balance-card,.fa-diagnostic-block,.fa-page-actions button{transition:none!important}}
        .fa-reading-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:14px}
        .fa-reading-card{min-width:0;padding:13px 14px;border:1px solid #e4eaf1;border-left:3px solid #7890ad;border-radius:7px;background:#fff}
        .fa-reading-card.positive{border-left-color:#398665}
        .fa-reading-card.warning{border-left-color:#c28a37}
        .fa-reading-card.muted{border-left-color:#9aa8b8}
        .fa-reading-card-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
        .fa-reading-card-top span{color:#526982;font-size:10px;font-weight:750}
        .fa-reading-card-top strong{color:#19365f;font-size:12px;font-weight:800;text-align:right;overflow-wrap:anywhere}
        .fa-reading-card p{margin:9px 0 10px;color:#62748a;font-size:10px;line-height:1.6}
        .fa-reading-action{display:flex;flex-direction:column;gap:3px;padding-top:8px;border-top:1px solid #edf1f5}
        .fa-reading-action b{color:#315b8d;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:.04em}
        .fa-reading-action span{color:#65778c;font-size:9px;line-height:1.55}
        .fa-reading-period-note{padding:0 14px 13px;color:#8290a2;font-size:9px;line-height:1.5}
        @media(max-width:620px){.fa-reading-grid{grid-template-columns:1fr}}

        /* FISFIN executive Power BI-inspired report */
        .fisfin-analysis{gap:15px;padding:6px 0 28px;background:#f0f3f8;color:#172b45}
        .fa-page-head{position:relative;align-items:center;padding:18px 20px;border:1px solid #dce4ef;border-radius:12px;background:linear-gradient(112deg,#fff 0%,#f8fafd 72%,#eef3f9 100%);box-shadow:0 4px 18px rgba(20,48,82,.045)}
        .fa-page-head:after{position:absolute;right:0;top:0;width:5px;height:100%;border-radius:0 12px 12px 0;background:#1d4778;content:""}
        .fa-page-title{font-size:28px;letter-spacing:-.05em;color:#102d50}
        .fa-eyebrow{color:#71849b}
        .fa-heading-context{margin-top:10px}
        .fa-page-actions{padding-right:5px}
        .fa-period-strip{grid-template-columns:1fr 1fr 1.5fr;border:1px solid #dce4ed;border-radius:10px;background:#fff;box-shadow:0 2px 10px rgba(20,48,82,.025)}
        .fa-period-cell{padding:13px 16px}
        .fa-period-cell:last-child{border-right:0}
        .fa-period-label{font-size:9px;color:#8291a4;letter-spacing:.1em}
        .fa-period-value{font-size:12px;color:#1a385d}
        .fa-comparison-line{border:1px solid #dce6f0;border-left:3px solid #315f96;border-radius:7px;background:#f8fafd;padding:10px 13px;color:#667a93}
        .fa-section{border:1px solid #dce4ed;border-radius:10px;background:#fff;box-shadow:0 3px 13px rgba(20,48,82,.035)}
        .fa-section-head{min-height:53px;padding:13px 17px;background:#fff;border-bottom:1px solid #e8edf3}
        .fa-section-title{font-size:13px;font-weight:800;letter-spacing:-.015em;color:#17395f}
        .fa-section-title svg{color:#315f96}
        .fa-section-head>span{font-size:9px;color:#8795a7}
        .fa-kpi-group{padding:15px 16px 17px}
        .fa-kpi-group+.fa-kpi-group{border-top:1px solid #e9eef4}
        .fa-kpi-group-heading{margin-bottom:11px}
        .fa-kpi-group-heading strong{font-size:10px;letter-spacing:.055em;text-transform:uppercase;color:#54708f}
        .fa-kpi-group-heading span{font-size:9px}
        .fa-kpi-grid{gap:9px}
        .fa-kpi-card{position:relative;min-height:126px;padding:13px 14px 12px;border:1px solid #e3eaf2;border-radius:8px;background:linear-gradient(180deg,#fff 0%,#fcfdff 100%);box-shadow:0 1px 3px rgba(20,48,82,.025);transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease}
        .fa-kpi-card:before{position:absolute;top:0;left:13px;right:13px;height:2px;border-radius:0 0 3px 3px;background:#d5e2f0;content:""}
        .fa-kpi-card:hover{transform:translateY(-2px);border-color:#c4d4e5;box-shadow:0 7px 16px rgba(20,48,82,.07)}
        .fa-kpi-card-label{font-size:10px;color:#617790}
        .fa-kpi-card-icon{width:27px;height:27px;background:#edf3f9;color:#285788}
        .fa-kpi-card-value{margin-top:13px;font-size:clamp(16px,1.45vw,21px);color:#102f55;font-variant-numeric:tabular-nums}
        .fa-kpi-card-description{font-size:9px}
        .fa-kpi-badge{border-radius:4px}
        .fa-analysis-columns{gap:14px}
        .fa-performance-layout{grid-template-columns:minmax(0,1.42fr) minmax(310px,1fr)}
        .fa-analysis-side{gap:14px;align-content:start}
        .fa-filterable-head{min-height:60px;padding:12px 15px}
        .fa-section-kicker{margin-top:4px;color:#8a99aa;font-size:9px}
        .fa-head-tools{gap:6px}
        .fa-filter-group{background:#f4f7fb;border-color:#e2e9f1}
        .fa-filter-chip{font-size:9px}
        .fa-filter-chip.active{color:#173f70;background:#fff;box-shadow:0 1px 4px rgba(24,55,91,.14)}
        .fa-chart-body{padding:12px 15px 11px}
        .fa-activity-chart{height:255px}
        .fa-chart-legend span{font-size:9px}
        .fa-chart-footnote{padding-top:4px;font-size:8px;color:#8c9aaa}
        .fa-profitability-body{padding:15px 16px}
        .fa-profit-rows{gap:15px}
        .fa-profit-row-top strong{font-size:10px;color:#5b718b}
        .fa-profit-row-top b{font-size:12px;color:#193c65;font-variant-numeric:tabular-nums}
        .fa-profit-track{height:9px;border-radius:99px;background:#edf2f7;overflow:hidden}
        .fa-profit-fill{height:100%;border-radius:99px}
        .fa-profit-fill.commercial{background:linear-gradient(90deg,#8da9ca,#4779ad)}
        .fa-profit-fill.ebe{background:linear-gradient(90deg,#83b7a2,#328567)}
        .fa-profit-fill.net{background:linear-gradient(90deg,#6c91bd,#244f80)}
        .fa-profit-fill.return{background:linear-gradient(90deg,#d6b477,#b17d32)}
        .fa-interpretation-section .fa-reading-grid{padding:12px 14px;gap:9px}
        .fa-reading-card{border:1px solid #e5ebf2;border-radius:7px;background:#fbfcfe;padding:12px}
        .fa-reading-card-top span{font-size:9px;color:#73869d;font-weight:750}
        .fa-reading-card-top strong{font-size:11px;color:#193c65}
        .fa-reading-card p{font-size:9px;line-height:1.55;color:#61758d}
        .fa-reading-action{border-top:1px solid #e8edf3;padding-top:8px}
        .fa-reading-action b{font-size:8px;color:#315f96;text-transform:uppercase;letter-spacing:.06em}
        .fa-reading-action span{font-size:9px;color:#667b94}
        .fa-balance-grid{padding:14px 15px;gap:10px}
        .fa-balance-card{position:relative;padding:14px;border:1px solid #e1e8f0;border-radius:8px;background:#fbfcfe}
        .fa-balance-card:before{position:absolute;top:0;left:13px;right:13px;height:2px;border-radius:0 0 3px 3px;background:#d6e2ef;content:""}
        .fa-balance-card.positive:before{background:#4a9476}
        .fa-balance-card.warning:before{background:#c28a37}
        .fa-balance-card strong{font-size:19px;color:#17395f;font-variant-numeric:tabular-nums}
        .fa-balance-card p{margin:8px 0 0;color:#7d8da1;font-size:9px;line-height:1.5}
        .fa-structure-insight{margin:0 15px 14px;padding:12px 14px;border:1px solid #dce6f0;border-radius:7px;background:#f5f8fc}
        .fa-structure-equation{display:flex;align-items:center;flex-wrap:wrap;gap:9px;color:#46617f;font-size:10px}
        .fa-structure-equation strong{color:#173f70}
        .fa-structure-insight p{margin:8px 0 0;color:#687c94;font-size:9px;line-height:1.55}
        .fa-structure-history{padding:13px 15px;border-top:1px solid #e8edf3}
        .fa-structure-note{margin:0 15px 14px;padding:11px 13px;border:1px dashed #d8e2ed;border-radius:7px;background:#fafbfd;color:#71839a;font-size:9px;line-height:1.55}
        .fa-diagnostic-list{padding:3px 16px}
        .fa-diagnostic-row{grid-template-columns:22px 105px minmax(0,1fr);padding:12px 0}
        .fa-diagnostic-row strong{font-size:9px;color:#3c5878}
        .fa-diagnostic-row p{font-size:9px;color:#657991}
        .fa-recommendation{margin:0 16px 14px;padding:12px 14px;border-left:3px solid #315f96;border-radius:0 7px 7px 0;background:#f2f6fb;color:#536a85;font-size:9px}
        .fa-reliability{grid-template-columns:repeat(5,minmax(0,1fr)) 1.55fr;background:#f8fafd}
        .fa-reliability-cell{padding:11px 12px}
        .fa-reliability-cell span{font-size:8px;text-transform:uppercase;letter-spacing:.04em}
        .fa-reliability-cell strong{font-size:15px}
        .fa-reliability-cell p{font-size:8px}
        @media(max-width:1050px){.fa-performance-layout{grid-template-columns:1fr}.fa-analysis-side{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto}.fa-interpretation-section{grid-column:1/-1}}
        @media(max-width:760px){.fa-page-head{align-items:flex-start;padding:15px 14px;flex-direction:column}.fa-page-actions{width:100%;justify-content:flex-start}.fa-period-strip{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-period-cell:nth-child(2){border-right:0}.fa-period-cell:nth-child(-n+2){border-bottom:1px solid #edf1f5}.fa-kpi-group:first-child .fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-analysis-side{grid-template-columns:1fr}.fa-interpretation-section{grid-column:auto}.fa-reliability{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-reliability-cell:last-child{grid-column:1/-1}}
        @media(max-width:480px){.fisfin-analysis{gap:11px}.fa-page-title{font-size:22px}.fa-page-actions button{flex:1;min-width:0;padding:0 8px}.fa-period-cell{padding:10px}.fa-kpi-card{min-height:118px;padding:10px}.fa-kpi-card-value{font-size:15px}.fa-filterable-head{align-items:flex-start;flex-direction:column}.fa-head-tools{align-items:flex-start;width:100%}.fa-profitability-body{padding:12px}.fa-diagnostic-row{grid-template-columns:20px minmax(0,1fr);gap:7px}.fa-diagnostic-row p{grid-column:2}.fa-balance-grid{grid-template-columns:1fr}}
        @media(prefers-reduced-motion:reduce){.fisfin-analysis *{transition:none!important;animation:none!important}}
        @media print{.fisfin-analysis{background:#fff!important}.fa-page-head,.fa-section,.fa-period-strip{box-shadow:none!important}.fa-page-actions{display:none!important}}

      `}
</style>

      <header className="fa-page-head">
        <div className="fa-heading-copy">
          <div className="fa-eyebrow"><span className="fa-eyebrow-mark"/>FISFIN <span>/</span> ESPACE FINANCIER</div>
          <div className="fa-heading-title-row"><h1 className="fa-page-title">Analyse financière</h1><span className={analysis.isUnvalidatedPreview ? "fa-heading-status provisional" : "fa-heading-status"}>{analysis.isUnvalidatedPreview ? "Analyse provisoire" : "Données validées"}</span></div>
          <p className="fa-page-subtitle">Une lecture structurée de la performance, de la rentabilité et de l’équilibre financier.</p>
          <div className="fa-heading-context"><strong>{ws.activeCompany.name}</strong><span className="fa-context-separator">·</span><span>Exercice {ws.activeFiscalYear.label}</span><span className="fa-context-separator">·</span><span>Arrêté au {formatDate(analysis.periodEnd)}</span></div>
        </div>
        <div className="fa-page-actions">
          <Button type="button" variant="outline" onClick={() => setReload(value => value + 1)} className="fa-action-refresh"><RefreshCw className="mr-1.5 h-3.5 w-3.5"/>Actualiser</Button>
          <Button type="button" onClick={exportFinancialPdf} className="fa-action-export"><Download className="mr-1.5 h-3.5 w-3.5"/>Exporter le rapport</Button>
        </div>
      </header>

      <section className="fa-period-strip" aria-label="Périmètre et source des données">
        <div className="fa-period-cell"><span className="fa-period-label">Période analysée</span><strong className="fa-period-value">{formatDate(analysis.periodEnd)}</strong><span className="fa-period-note">Balance mensuelle · {analysis.durationMonths ?? 1} mois</span></div>
        <div className="fa-period-cell"><span className="fa-period-label">Dernière mise à jour</span><strong className="fa-period-value">{updatedAt}</strong><span className="fa-period-note">{analysis.validatedAt ? "Date de validation" : "Date de clôture de la période"}</span></div>
        <div className="fa-period-cell fa-source-cell"><span className="fa-period-label">Document source</span><strong className="fa-period-value" title={analysis.importName}>{analysis.importName}</strong><span className="fa-period-note">Version {analysis.version}</span></div>
      </section>

      <div className="fa-comparison-line">
        {previousPoint ? <><span>Comparaison avec la période précédente :</span><strong>{comparisonPeriodLabel}</strong><span>· périodes comparables</span></> : <><strong>Historique comparatif indisponible.</strong><span>Importez une période mensuelle antérieure pour mesurer les évolutions.</span></>}
      </div>

      <section className="fa-section">
        <div className="fa-section-head"><h2 className="fa-section-title"><Gauge/>Indicateurs clés</h2><span>Valeurs calculées à partir de la balance analysée</span></div>
        <div className="fa-kpi-groups">
          <div className="fa-kpi-group">
            <div className="fa-kpi-group-heading"><strong>Performance de l’activité</strong><span>Activité et création de valeur</span></div>
            <div className="fa-kpi-grid">
              {executiveCards.slice(0,5).map((card)=>{const Icon=card.icon;const previous=previousValue(card.id);const change=previous!==null&&previous!==0&&card.value!==null?((card.value-previous)/Math.abs(previous))*100:null;const status=financialStatus(card.id,card.value);return <article key={card.id} className="fa-kpi-card"><div className="fa-kpi-card-top"><span className="fa-kpi-card-label">{card.label}</span><span className="fa-kpi-card-icon"><Icon/></span></div><p className="fa-kpi-card-value tabular-nums">{formatFinancialValue(card.value,card.unit,currencyLabel)}</p><div className="fa-kpi-card-foot"><span className="fa-kpi-card-description">{card.description}</span><span className={"fa-kpi-badge "+(status==="À surveiller"?"warning":status==="Non disponible"?"muted":"")}>{status}</span></div>{change!==null&&<p className="fa-kpi-comparison mt-2">{change>0?"↑ +":change<0?"↓ ":"→ "}{Math.abs(change).toLocaleString("fr-FR",{maximumFractionDigits:1})} % vs période comparable</p>}</article>})}
            </div>
          </div>
          <div className="fa-kpi-group">
            <div className="fa-kpi-group-heading"><strong>Structure financière</strong><span>Financement du cycle d’exploitation et trésorerie</span></div>
            <div className="fa-kpi-grid">
              {executiveCards.slice(5).map((card)=>{const Icon=card.icon;const previous=previousValue(card.id);const change=previous!==null&&previous!==0&&card.value!==null?((card.value-previous)/Math.abs(previous))*100:null;const status=financialStatus(card.id,card.value);return <article key={card.id} className="fa-kpi-card"><div className="fa-kpi-card-top"><span className="fa-kpi-card-label">{card.label}</span><span className="fa-kpi-card-icon"><Icon/></span></div><p className="fa-kpi-card-value tabular-nums">{formatFinancialValue(card.value,card.unit,currencyLabel)}</p><div className="fa-kpi-card-foot"><span className="fa-kpi-card-description">{card.description}</span><span className={"fa-kpi-badge "+(status==="À surveiller"?"warning":status==="Non disponible"?"muted":"")}>{status}</span></div>{change!==null&&<p className="fa-kpi-comparison mt-2">{change>0?"↑ +":change<0?"↓ ":"→ "}{Math.abs(change).toLocaleString("fr-FR",{maximumFractionDigits:1})} % vs période comparable</p>}</article>})}
            </div>
          </div>
        </div>
      </section>

      <div className="fa-analysis-columns fa-performance-layout">
        <section className="fa-section fa-performance-section">
          <div className="fa-section-head fa-filterable-head">
            <div><h2 className="fa-section-title"><TrendingUp/>Activité et performance</h2><p className="fa-section-kicker">Chiffre d’affaires, EBE et résultat net</p></div>
            <div className="fa-head-tools"><span className="fa-period-hint">Montants en {currencyLabel}</span><div className="fa-filter-group" aria-label="Période du graphique">
              {[3,6,12].map((range)=><button type="button" key={range} aria-pressed={activityRange===range} className={activityRange===range?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setActivityRange(range as 3|6|12)}>{range} mois</button>)}
            </div></div>
          </div>
          <div className="fa-chart-body fa-performance-body">
            <div className="fa-chart-legend fa-performance-legend"><span><i className="fa-chart-dot" style={{background:"#315f96"}}/>Chiffre d’affaires</span><span><i className="fa-chart-dot" style={{background:"#2f8a68"}}/>EBE</span><span><i className="fa-chart-dot" style={{background:"#c28a37"}}/>Résultat net</span></div>
            <div className="fa-chart-area fa-activity-chart">{activityChartData.length>0?<ResponsiveContainer width="100%" height="100%"><ComposedChart data={activityChartData} margin={{top:16,right:18,left:2,bottom:4}}><defs><linearGradient id="faRevenueWash" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#315f96" stopOpacity={.2}/><stop offset="95%" stopColor="#315f96" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#e9eff5" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="period" tick={{fontSize:10,fill:"#7c8ba0"}} tickLine={false} axisLine={{stroke:"#e0e7ef"}} tickMargin={10}/><YAxis tick={{fontSize:10,fill:"#8290a2"}} tickFormatter={(v:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:1}).format(v)} tickLine={false} axisLine={false} width={48} tickMargin={8}/><Tooltip contentStyle={{border:"1px solid #e1e8f0",borderRadius:9,boxShadow:"0 8px 24px #1b365d14",fontSize:11}} formatter={(v)=>typeof v==="number"?formatFinancialValue(v,"FCFA",currencyLabel):"Non disponible"}/><Area type="monotone" dataKey="ca" name="Chiffre d’affaires" stroke="#315f96" strokeWidth={2.8} fill="url(#faRevenueWash)" activeDot={{r:5,strokeWidth:2,stroke:"#fff"}}/><Line type="monotone" dataKey="ebe" name="EBE" stroke="#2f8a68" strokeWidth={2.5} dot={{r:3,strokeWidth:2,fill:"#fff"}} activeDot={{r:5}}/><Line type="monotone" dataKey="result" name="Résultat net" stroke="#c28a37" strokeWidth={2.5} dot={{r:3,strokeWidth:2,fill:"#fff"}} activeDot={{r:5}}/></ComposedChart></ResponsiveContainer>:<div className="fa-empty"><strong>Aucune période mensuelle exploitable</strong><p>Les graphiques apparaîtront dès qu’une balance mensuelle validée sera disponible.</p></div>}</div>
            <div className="fa-chart-footnote">{activityChartData.length===1?"Point de situation : une seule période est disponible. L’évolution sera lisible après les prochains imports.":activityChartData.length>1?activityChartData.length+" périodes comparables affichées.":"Aucune donnée à représenter."}</div>
          </div>
        </section>

        <div className="fa-analysis-side">
          <section className="fa-section fa-profitability-section">
            <div className="fa-section-head fa-filterable-head">
              <div><h2 className="fa-section-title"><CircleDollarSign/>Rentabilité</h2><p className="fa-section-kicker">Ratios calculés sur la période</p></div>
              <div className="fa-filter-group" aria-label="Type de ratio">
                <button type="button" aria-pressed={profitabilityScope==="all"} className={profitabilityScope==="all"?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setProfitabilityScope("all")}>Tous</button>
                <button type="button" aria-pressed={profitabilityScope==="margins"} className={profitabilityScope==="margins"?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setProfitabilityScope("margins")}>Marges</button>
                <button type="button" aria-pressed={profitabilityScope==="returns"} className={profitabilityScope==="returns"?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setProfitabilityScope("returns")}>Rendement</button>
              </div>
            </div>
            <div className="fa-profitability-body">
              <div className="fa-profit-scale"><span>En pourcentage</span><div>{[0,15,30,45,profitabilityScale].map((tick)=><span key={tick}>{tick}%</span>)}</div></div>
              {visibleProfitabilityRows.length ? <div className="fa-profit-rows">{visibleProfitabilityRows.map((item)=>{const width=Math.min(100,Math.abs(item.value)/profitabilityScale*100);const tone=item.name==="Marge nette"?"net":item.name==="Marge d’EBE"?"ebe":item.name==="ROE"||item.name==="ROA"?"return":"commercial";return <div className="fa-profit-row" key={item.name}><div className="fa-profit-row-top"><strong>{item.name}</strong><b>{item.value.toLocaleString("fr-FR",{maximumFractionDigits:2})} %</b></div><div className="fa-profit-track"><span className={"fa-profit-fill "+tone} style={{width:width+"%"}}/></div></div>})}</div>:<div className="fa-empty fa-profit-empty"><strong>{profitabilityChartRows.length?"Aucun ratio dans ce filtre":"Ratios non calculables"}</strong><p>{profitabilityChartRows.length?"Choisissez une autre catégorie pour afficher les ratios disponibles.":"Les données nécessaires ne sont pas disponibles sur cette période."}</p></div>}
              <div className="fa-profit-scale-labels"><span>0 %</span><span>{Math.round(profitabilityScale/2)} %</span><span>{profitabilityScale} %</span></div>
            </div>
          </section>
          <section className="fa-section fa-interpretation-section">
            <div className="fa-section-head"><div><h2 className="fa-section-title"><Lightbulb/>Interprétation et pistes d’action</h2><p className="fa-section-kicker">Lecture automatique des indicateurs calculés, sans seuil sectoriel inventé</p></div><span>{readingItems.length} axes de lecture</span></div>
            <div className="fa-reading-grid">
              {readingItems.map((item) => <article className={"fa-reading-card "+item.tone} key={item.label}>
                <div className="fa-reading-card-top"><span>{item.label}</span><strong>{item.value}</strong></div>
                <p>{item.interpretation}</p>
                <div className="fa-reading-action"><b>Piste d’action</b><span>{item.action}</span></div>
              </article>)}
            </div>
            {previousPoint&&<div className="fa-reading-period-note">Une période comparable ({comparisonPeriodLabel}) est disponible. Les variations chiffrées sont présentées dans les indicateurs et graphiques ci-dessus.</div>}
            {!previousPoint&&<div className="fa-reading-period-note">Une seule période exploitable est disponible. Les conclusions décrivent la situation observée et ne prétendent pas mesurer une évolution.</div>}
          </section>
        </div>
      </div>

      <div className="fa-analysis-columns fa-structure-layout">
        <section className="fa-section fa-structure-section">
          <div className="fa-section-head fa-filterable-head">
            <div><h2 className="fa-section-title"><Scale/>Équilibre financier</h2><p className="fa-section-kicker">Lecture du financement du cycle d’exploitation</p></div>
            {structureHistory.length>1&&<div className="fa-filter-group" aria-label="Période de la structure financière">{[3,6,12].map((range)=><button type="button" key={range} aria-pressed={structureRange===range} className={structureRange===range?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setStructureRange(range as 3|6|12)}>{range} mois</button>)}</div>}
          </div>
          <div className="fa-balance-grid">{balanceIds.map(id=>{const item=analysis.indicators[id];const label=id==="IND013"?"FRNG":id==="IND016"?"BFR":"Trésorerie nette";const descriptor=id==="IND013"?"Ressources stables disponibles":id==="IND016"?"Financement du cycle d’exploitation":"Liquidités nettes après financement";const status=financialStatus(id,typeof item.value==="number"?item.value:null);const tone=item.value===null?"muted":id==="IND016"&&item.value>0?"warning":item.value!==null&&item.value>0?"positive":"neutral";return <article className={"fa-balance-card "+tone} key={id}><div className="fa-balance-card-head"><span>{label}</span><i>{id==="IND013"?"01":id==="IND016"?"02":"03"}</i></div><strong>{formatFinancialValue(item.value,item.unit,currencyLabel)}</strong><small>{status}</small><p>{descriptor}</p></article>})}</div>
          <div className="fa-structure-insight"><div className="fa-structure-equation"><span>FRNG</span><b>−</b><span>BFR</span><b>=</b><strong>Trésorerie nette</strong></div><p>La trésorerie nette résulte de la différence entre le fonds de roulement et le besoin en fonds de roulement. Le FRNG n’étant pas disponible, cette relation ne peut pas être contrôlée sur la période.</p></div>
          {structureChartData.length>1&&<div className="fa-structure-history"><div className="fa-chart-subhead"><strong>Historique de l’équilibre financier</strong><span>{structureChartData.length} périodes · {currencyLabel}</span></div><div className="fa-chart-legend"><span><i className="fa-chart-dot" style={{background:"#315f96"}}/>FRNG</span><span><i className="fa-chart-dot" style={{background:"#c28a37"}}/>BFR</span><span><i className="fa-chart-dot" style={{background:"#2f8a68"}}/>Trésorerie nette</span></div><div className="fa-chart-area fa-structure-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={structureChartData} margin={{top:12,right:16,left:2,bottom:4}}><CartesianGrid stroke="#e9eff5" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="period" tick={{fontSize:10,fill:"#7c8ba0"}} tickLine={false} axisLine={{stroke:"#e0e7ef"}} tickMargin={9}/><YAxis tick={{fontSize:10,fill:"#8290a2"}} tickFormatter={(v:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:1}).format(v)} tickLine={false} axisLine={false} width={48}/><Tooltip contentStyle={{border:"1px solid #e1e8f0",borderRadius:9,fontSize:11}} formatter={(v)=>typeof v==="number"?formatFinancialValue(v,"FCFA",currencyLabel):"Non disponible"}/><ReferenceLine y={0} stroke="#b9c5d2" strokeDasharray="4 5"/><Line type="monotone" dataKey="frng" name="FRNG" stroke="#315f96" strokeWidth={2.6} dot={{r:3,fill:"#fff",strokeWidth:2}} connectNulls={false}/><Line type="monotone" dataKey="bfr" name="BFR" stroke="#c28a37" strokeWidth={2.6} dot={{r:3,fill:"#fff",strokeWidth:2}} connectNulls={false}/><Line type="monotone" dataKey="treasury" name="Trésorerie nette" stroke="#2f8a68" strokeWidth={2.6} dot={{r:3,fill:"#fff",strokeWidth:2}} connectNulls={false}/></LineChart></ResponsiveContainer></div></div>}
          {structureChartData.length===1&&<div className="fa-structure-note"><span className="fa-structure-note-mark"/>Un seul mois est disponible. Les trois indicateurs ci-dessus présentent la situation au {formatDate(analysis.periodEnd)}. L’historique apparaîtra au fil des imports mensuels.</div>}
          {structureChartData.length===0&&<div className="fa-structure-note">Aucun historique financier exploitable pour cette période.</div>}
        </section>

        <section className="fa-section fa-diagnostic-section">
          <div className="fa-section-head fa-filterable-head">
            <div><h2 className="fa-section-title"><ShieldCheck/>Diagnostic et fiabilité</h2><p className="fa-section-kicker">Contrôles de cohérence et qualité des données</p></div>
            <div className="fa-filter-group fa-diagnostic-filters" aria-label="Filtrer les diagnostics">
              <button type="button" aria-pressed={diagnosticScope==="all"} className={diagnosticScope==="all"?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setDiagnosticScope("all")}>Tout</button>
              <button type="button" aria-pressed={diagnosticScope==="strengths"} className={diagnosticScope==="strengths"?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setDiagnosticScope("strengths")}>Points forts</button>
              <button type="button" aria-pressed={diagnosticScope==="attention"} className={diagnosticScope==="attention"?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setDiagnosticScope("attention")}>Attention</button>
              <button type="button" aria-pressed={diagnosticScope==="verify"} className={diagnosticScope==="verify"?"fa-filter-chip active":"fa-filter-chip"} onClick={()=>setDiagnosticScope("verify")}>À vérifier</button>
            </div>
          </div>
          <div className="fa-diagnostic-content">
            {(diagnosticScope==="all"||diagnosticScope==="strengths")&&<div className="fa-diagnostic-block strengths"><div className="fa-diagnostic-block-title"><CheckCircle2/><strong>Points forts</strong><span>{strongItems.length}</span></div>{strongItems.length?<ul>{strongItems.map((item,index)=><li key={"strength-"+index}>{item.message}</li>)}</ul>:<p className="fa-diagnostic-empty">Aucun point fort particulier n’a été identifié sur la période.</p>}</div>}
            {(diagnosticScope==="all"||diagnosticScope==="attention")&&<div className="fa-diagnostic-block attention"><div className="fa-diagnostic-block-title"><AlertTriangle/><strong>Points d’attention</strong><span>{attentionItems.length}</span></div>{attentionItems.length?<ul>{attentionItems.map((item,index)=><li key={"attention-"+index}>{item.message}</li>)}</ul>:<p className="fa-diagnostic-empty">Aucun point d’attention prioritaire n’a été détecté.</p>}</div>}
            {(diagnosticScope==="all"||diagnosticScope==="verify")&&<div className="fa-diagnostic-block verify"><div className="fa-diagnostic-block-title"><Info/><strong>Indicateurs à vérifier</strong><span>{toVerifyCount}</span></div>{verificationItems.length?<ul>{verificationItems.slice(0,6).map((item)=><li key={item.id}><strong>{item.name}</strong><span>{item.explanation || "Les données associées à cet indicateur nécessitent une vérification."}</span></li>)}</ul>:<p className="fa-diagnostic-empty">Aucun indicateur n’est signalé à vérifier.</p>}{verificationItems.length>6&&<p className="fa-diagnostic-more">+ {verificationItems.length-6} autres indicateurs à vérifier.</p>}</div>}
          </div>
          {recommendation&&<p className="fa-recommendation"><strong>Recommandation prioritaire</strong><span>{recommendation}</span></p>}
          <div className="fa-reliability">
            <div className="fa-reliability-cell"><span>Indicateurs calculés</span><strong>{availableCount} <small>/ 30</small></strong></div>
            <div className="fa-reliability-cell"><span>À vérifier</span><strong>{toVerifyCount}</strong></div>
            <div className="fa-reliability-cell"><span>Indisponibles</span><strong>{unavailableCount}</strong></div>
            <div className="fa-reliability-cell"><span>Anomalies</span><strong>{anomalyCount}</strong></div>
            <div className="fa-reliability-cell"><span>Balance</span><strong>{analysis.isUnvalidatedPreview?"Analysée":"Validée"}</strong></div>
            <div className="fa-reliability-cell reliability-summary"><ShieldCheck className={analysis.ready&&anomalyCount===0?"text-[#398264]":"text-[#b27a24]"}/><p>{reliabilityText}</p></div>
          </div>
        </section>
      </div>
    </main>
  );
}
