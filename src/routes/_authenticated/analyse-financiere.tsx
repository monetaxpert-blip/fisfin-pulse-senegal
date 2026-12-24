import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, BarChart3, Download, RefreshCw, Upload, TrendingUp, Wallet, ShieldCheck, Gem, Trophy, Database, Scale, Lightbulb, CheckCircle2, Info, CircleDollarSign, Gauge } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
  const availableCount = Object.values(analysis.indicators).filter((item) => item.value !== null && item.status !== "non_calculable").length;
  const toVerifyCount = Object.values(analysis.indicators).filter((item) => item.status === "a_verifier").length;
  const unavailableCount = Object.values(analysis.indicators).filter((item) => item.status === "non_calculable").length;
  const anomalyCount = analysis.controls.filter((item) => item.status === "ecart").length;
  const financialStatus = (id: string, value: number | null) => value === null ? "Non disponible" : id === "IND016" ? (value > 0 ? "À surveiller" : "Favorable") : id === "IND013" ? (value > 0 ? "Équilibré" : "À surveiller") : id === "IND017" ? (value > 0 ? "Confortable" : "À surveiller") : value >= 0 ? "Favorable" : "À surveiller";
  const priorityItems = [
    ...analysis.diagnostics.map((item) => ({ ...item, kind: "Diagnostic" })),
    ...analysis.alerts.map((item) => ({ ...item, kind: "Alerte", recommendation: "" })),
  ].sort((a, b) => ({ info: 1, attention: 2, critique: 3 }[b.severity] - { info: 1, attention: 2, critique: 3 }[a.severity]));
  const strongItems = priorityItems.filter((item) => item.severity === "info").slice(0, 2);
  const attentionItems = priorityItems.filter((item) => item.severity === "attention" || item.severity === "critique").slice(0, 2);
  const recommendation = priorityItems.find((item) => item.recommendation)?.recommendation;
  const marginNet = analysis.indicators.IND008;
  const balanceIds: IndicatorId[] = ["IND013", "IND016", "IND017"];
  const reliabilityText = anomalyCount === 0 && analysis.ready
    ? "Données globalement fiables pour une analyse pertinente."
    : "Certaines données doivent être vérifiées avant de conclure.";
  const updatedAt = analysis.validatedAt
    ? new Date(analysis.validatedAt).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : formatDate(analysis.periodEnd);

  return (
    <div className="fisfin-analysis space-y-3">
      <style>{String.raw`
        .fisfin-analysis { color:#102746; width:100%; max-width:none; }
        .fa-top-header { position:relative; display:flex; flex-direction:column; gap:18px; overflow:hidden; border:1px solid #183d79; border-radius:18px; padding:20px 22px 16px; color:#fff; background:radial-gradient(ellipse at 92% 0%,rgba(105,158,231,.34),transparent 36%),linear-gradient(118deg,#0c2450 0%,#123b7d 55%,#1b56a2 100%); box-shadow:0 12px 30px rgba(16,43,96,.14); }
        .fa-top-header:after { content:""; position:absolute; width:260px; height:260px; right:-100px; bottom:-190px; border:1px solid rgba(255,255,255,.12); border-radius:50%; box-shadow:0 0 0 28px rgba(255,255,255,.035),0 0 0 58px rgba(255,255,255,.025); pointer-events:none; }
        .fa-heading { position:relative; z-index:1; display:flex; min-width:0; align-items:center; gap:14px; }
        .fa-heading > div:first-child { width:48px;height:48px;border:1px solid rgba(255,255,255,.24);border-radius:14px;background:rgba(255,255,255,.13)!important;backdrop-filter:blur(8px); }
        .fa-heading h1 { color:#fff!important;font-size:26px!important;letter-spacing:-.045em; }
        .fa-heading p { color:rgba(255,255,255,.76)!important;font-size:12px!important; }
        .fa-header-actions { position:relative;z-index:1;display:flex;min-width:0;flex-direction:column;gap:12px; }
        .fa-meta { display:grid;grid-template-columns:1.25fr 1fr 1fr;gap:9px; }
        .fa-meta-item { display:flex;min-width:0;flex-direction:column;justify-content:center;gap:4px;padding:2px 12px 2px 0;color:#fff; }
        .fa-meta-item + .fa-meta-item { border-left:1px solid rgba(255,255,255,.22);padding-left:14px; }
        .fa-meta-label { color:rgba(255,255,255,.68);font-size:9px;font-weight:800;letter-spacing:.09em;text-transform:uppercase; }
        .fa-meta-item strong { overflow-wrap:anywhere;color:#fff;font-size:13px;line-height:1.25; }
        .fa-meta-item > span:last-child { color:rgba(255,255,255,.72);font-size:10px; }
        .fa-meta-plain { align-items:stretch;gap:0; }
        .fa-header-buttons { display:flex;align-items:center;justify-content:space-between;gap:10px; }
        .fa-header-buttons > div { display:flex;align-items:center;gap:8px; }
        .fa-status { border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:7px 11px;font-size:10px;font-weight:800; }
        .fa-status-preview { background:#fff0c2;color:#805000; }
        .fa-status-valid { background:#d8f5e7;color:#126747; }
        .fa-comparison-banner { display:flex;align-items:center;gap:10px;min-width:0;border-top:1px solid rgba(255,255,255,.16);padding-top:12px;color:rgba(255,255,255,.84);font-size:11px; }
        .fa-comparison-banner strong { color:#fff;font-weight:800; }
        .fa-comparison-dot { width:7px;height:7px;flex:none;border-radius:50%;background:#75dfb2;box-shadow:0 0 0 4px rgba(117,223,178,.13); }
        .fa-comparison-empty .fa-comparison-dot { background:#f4c66a;box-shadow:0 0 0 4px rgba(244,198,106,.13); } 
        .fa-analysis-grid { align-items:stretch; }
        .fa-analysis-grid > .fa-section { height:100%; }
        .fa-balance-content { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:13px;background:linear-gradient(180deg,#f7faff 0%,#fff 100%); }
        .fa-balance-item { position:relative;display:flex;min-width:0;min-height:164px;flex-direction:column;align-items:flex-start;gap:7px;overflow:hidden;border:1px solid #e0e9f5;border-radius:13px;background:#fff;padding:13px;box-shadow:0 2px 7px rgba(16,43,96,.035);transition:transform .22s ease,border-color .22s ease,box-shadow .22s ease;animation:fa-enter .55s cubic-bezier(.2,.7,.2,1) both; }
        .fa-balance-item:nth-child(2){animation-delay:80ms}.fa-balance-item:nth-child(3){animation-delay:160ms}
        .fa-balance-item:hover{transform:translateY(-3px);border-color:#b7cbea;box-shadow:0 10px 22px rgba(16,43,96,.09)}
        .fa-balance-item:before{content:"";position:absolute;top:0;left:0;width:100%;height:3px;background:linear-gradient(90deg,#174b9b,#8bb0e2)}
        .fa-balance-item p:first-child{font-size:11px!important;color:#52627a!important;letter-spacing:.04em;text-transform:uppercase}
        .fa-balance-value{color:#102b60!important;font-size:clamp(18px,1.6vw,23px);font-weight:850;letter-spacing:-.04em;line-height:1.2}
        .fa-balance-item .mb-1{min-height:15px}
        .fa-balance-item .inline-flex{font-size:9px;padding:5px 9px;border-radius:999px}
        .fa-balance-track{width:100%;height:5px;margin-top:auto;overflow:hidden;border-radius:99px;background:#edf2f8}
        .fa-balance-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#174b9b,#6e9edb);animation:fa-bar-grow .9s ease-out both}
        @keyframes fa-bar-grow{from{width:0;opacity:.5}to{opacity:1}}
        .fa-balance-aside{grid-column:1/-1;display:flex;align-items:center;gap:12px;margin:0!important;border:1px solid #dce8f7;border-radius:12px;background:linear-gradient(105deg,#edf5ff,#f8fbff);padding:11px 14px;color:#24466f}
        .fa-balance-aside p:first-child{flex:none;color:#174b9b!important;margin:0!important}
        .fa-balance-aside p:last-child{margin:0!important;font-size:11px;line-height:1.5;color:#526783}
        .fa-diagnostic{display:flex;flex-direction:column;gap:9px;padding:13px;background:linear-gradient(180deg,#f7faff 0%,#fff 100%)}
        .fa-diagnostic-row{display:grid;grid-template-columns:28px minmax(94px,auto) minmax(0,1fr);align-items:start;gap:9px;border:1px solid #e4ebf4;border-radius:11px;background:#fff;padding:12px;box-shadow:0 2px 6px rgba(16,43,96,.025);animation:fa-enter .5s ease both}
        .fa-diagnostic-row:nth-child(2){animation-delay:80ms}.fa-diagnostic-row:nth-child(3){animation-delay:160ms}
        .fa-diagnostic-row>svg{width:28px;height:28px;padding:6px;border-radius:9px;background:#eef8f2}
        .fa-diagnostic-row:nth-child(2)>svg{background:#fff6e5}.fa-diagnostic-row:nth-child(3)>svg{background:#edf4ff}
        .fa-diagnostic-row strong{padding-top:5px;font-size:11px;white-space:nowrap}
        .fa-diagnostic-row p{padding-top:4px;font-size:10px;line-height:1.55;color:#64748b!important}
        .fa-diagnostic>p{border:1px solid #d9e7f8;border-radius:10px}
        @media(max-width:900px){.fa-balance-content{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-balance-aside{grid-column:1/-1}}
        @media(max-width:640px){.fa-balance-content{grid-template-columns:1fr;padding:10px}.fa-balance-item{min-height:140px}.fa-diagnostic-row{grid-template-columns:28px minmax(0,1fr);gap:7px}.fa-diagnostic-row p{grid-column:2;padding-top:0}.fa-diagnostic-row strong{white-space:normal}.fa-balance-aside{align-items:flex-start;flex-direction:column;gap:6px}}

        .fa-status-preview { background:#FFF4D6; color:#8A5A00; }
        .fa-status-valid { background:#E5F5EF; color:#176B4B; }
        .fa-animate-in { opacity:0; animation:fa-enter .55s cubic-bezier(.2,.7,.2,1) forwards; }\n        .fa-kpi { transition:transform .22s ease, box-shadow .22s ease, border-color .22s ease; }\n        .fa-kpi:hover { transform:translateY(-3px); border-color:#b9cce6; box-shadow:0 8px 20px rgba(16,43,96,.09); }\n        @keyframes fa-enter { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }\n        .fa-section { overflow:hidden; border:1px solid #dce6f3; border-radius:12px; background:#fff; box-shadow:0 2px 8px rgba(16,39,70,.045); }
        .fa-section-head { min-height:42px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 12px; padding:9px 14px; background:linear-gradient(105deg,#102B60 0%,#174b9b 64%,#8bb0e2 100%); }
        .fa-section-title { min-width:0; color:#fff; font-size:15px; font-weight:750; display:flex; align-items:center; gap:9px; }
        .fa-section-head > span { max-width:100%; color:#fff!important; font-size:10px; line-height:1.35; font-weight:600; text-align:right; opacity:.92; }
        .fa-kpi-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:0; padding:4px 6px; }
        .fa-kpi { min-width:0; min-height:144px; padding:8px 10px 7px; border-right:1px solid #e5ebf4; background:#fff!important; color:#102746!important; opacity:1!important; }
        .fa-kpi *, .fa-kpi-label, .fa-kpi-value, .fa-kpi-description { color:#102746!important; }
        .fa-kpi-status { color:inherit!important; }
        .fa-kpi-status.bg-amber-100 { color:#854d0e!important; }
        .fa-kpi-status.bg-slate-100 { color:#475569!important; }
        .fa-kpi-status.bg-emerald-100 { color:#166534!important; }
        .fa-reliability-cell { background:#fff!important; color:#102746!important; opacity:1!important; }
        .fa-reliability-cell p:first-child { color:#52627a!important; }
        .fa-reliability-cell p:last-child { color:#102746; }
        .fa-reliability-cell:nth-child(1) p:nth-child(2) { color:#047857!important; }
        .fa-reliability-cell:nth-child(2) p:nth-child(2) { color:#b45309!important; }
        .fa-reliability-cell:nth-child(3) p:nth-child(2) { color:#334155!important; }
        .fa-reliability-cell:nth-child(4) p:nth-child(2) { color:#b91c1c!important; }
        .fa-reliability-cell:nth-child(5) p:nth-child(2) { color:#102746!important; }
        .fa-reliability-cell:nth-child(6) p { color:#102746!important; }
        .fa-reliability-cell.fa-animate-in { animation:fa-enter .55s cubic-bezier(.2,.7,.2,1) forwards; }
        .fa-kpi:nth-child(4n) { border-right:0; }
        .fa-kpi-icon { width:25px; height:25px; color:#174B9B; margin-bottom:4px; }
        .fa-kpi-label { min-height:23px; font-size:12px; line-height:1.25; font-weight:700; color:#102746; }
        .fa-kpi-value { margin-top:3px; font-size:16px; line-height:1.2; font-weight:850; letter-spacing:-.035em; color:#102746; overflow-wrap:anywhere; }
        .fa-kpi-status { display:inline-flex; margin-top:5px; border-radius:999px; padding:4px 9px; font-size:10px; line-height:1; font-weight:700; }
        .fa-kpi-description { margin-top:5px; font-size:10px; line-height:1.35; color:#5b6b82; }
        .fa-analysis-grid { display:grid; grid-template-columns:minmax(0,1.35fr) minmax(360px,1fr); gap:12px; }
        .fa-activity-content { display:grid; grid-template-columns:minmax(0,1fr) 138px; gap:8px; padding:9px; }
        .fa-insight { display:flex; flex-direction:column; justify-content:center; border-radius:9px; padding:12px; background:#e8f2ff; color:#123d7a; font-size:11px; line-height:1.5; }
        .fa-profit-content { display:grid; grid-template-columns:104px minmax(0,1fr); align-items:center; gap:9px; padding:9px; }
        .fa-profit-donut { transform:scale(.82) rotate(-18deg); opacity:.65; transform-origin:center; animation:fa-donut-reveal .95s cubic-bezier(.2,.7,.2,1) .12s forwards; }
        @keyframes fa-donut-reveal { to { transform:scale(1) rotate(0); opacity:1; } }
        .fa-activity-content .recharts-line path { transition:filter .2s ease; }
        .fa-activity-content .recharts-line:hover path { filter:drop-shadow(0 2px 3px rgba(23,75,155,.22)); }
        .fa-profit-rows { display:grid; gap:0; }
        .fa-profit-row { display:flex; justify-content:space-between; gap:10px; border-bottom:1px solid #edf1f7; padding:7px 0; font-size:11px; }
        .fa-appreciation { grid-column:1/-1; align-self:stretch; display:flex; flex-direction:column; justify-content:center; border-radius:9px; padding:12px; background:#e1f8ee; color:#126747; font-size:11px; line-height:1.5; }
        .fa-balance-content { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:0; padding:8px; }
        .fa-balance-aside { grid-column:1/-1; margin-top:7px; }
        .fa-balance-item { min-width:0; padding:4px 12px; border-right:1px solid #e5ebf4; }
        .fa-balance-value { margin:7px 0; font-size:17px; font-weight:850; color:#102746; }
        .fa-balance-track { height:9px; margin-top:9px; overflow:hidden; border-radius:99px; background:#e6edf7; }
        .fa-balance-fill { height:100%; border-radius:99px; background:#174B9B; }
        .fa-diagnostic { display:grid; gap:0; padding:7px 14px 12px; }
        .fa-diagnostic-row { display:grid; grid-template-columns:18px 145px minmax(0,1fr); gap:8px; align-items:start; padding:8px 0; border-bottom:1px solid #edf1f7; font-size:11px; line-height:1.4; }
        .fa-reliability-row { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)) minmax(180px,1.25fr); align-items:center; }
        .fa-reliability-cell { min-width:0; min-height:58px; padding:9px 10px; border-right:1px solid #e5ebf4; }
        .fa-reliability-cell.fa-animate-in { opacity:1; }
        .fa-bottom-grid { display:grid; grid-template-columns:minmax(0,1fr); align-items:center; gap:0; }
        @media(min-width:1200px){.fa-kpi-grid{grid-template-columns:repeat(8,minmax(0,1fr))}.fa-kpi:nth-child(4n){border-right:1px solid #e5ebf4}.fa-kpi:nth-child(8n){border-right:0}}
        @media(max-width:1439px){.fa-profit-content{grid-template-columns:112px minmax(0,1fr)}.fa-appreciation{grid-column:1/-1}.fa-balance-content{grid-template-columns:repeat(3,minmax(0,1fr))}.fa-balance-aside{grid-column:1/-1;margin-top:10px}}
        @media(max-width:1100px){.fa-top-header{align-items:stretch;flex-direction:column}.fa-header-actions{align-items:stretch}.fa-meta{width:100%;grid-template-columns:repeat(3,minmax(0,1fr))}.fa-header-buttons{justify-content:space-between}.fa-analysis-grid{grid-template-columns:1fr}.fa-bottom-grid{grid-template-columns:1fr}.fa-kpi-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
        @media(max-width:640px){.fa-top-header{padding:17px 14px;border-radius:14px}.fa-meta{grid-template-columns:1fr}.fa-header-buttons{justify-content:space-between;flex-wrap:wrap}.fa-comparison-banner{align-items:flex-start;flex-wrap:wrap;line-height:1.5}.fa-header-buttons>div{width:100%;justify-content:flex-end}.fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-kpi:nth-child(2n){border-right:0}.fa-activity-content{grid-template-columns:1fr}.fa-insight{min-height:90px}.fa-profit-content{grid-template-columns:96px minmax(0,1fr)}.fa-appreciation{grid-column:1/-1}.fa-balance-content{grid-template-columns:1fr}.fa-balance-item{border-right:0;border-bottom:1px solid #e5ebf4;padding:10px 4px}.fa-balance-aside{grid-column:auto}.fa-diagnostic-row{grid-template-columns:18px minmax(0,1fr)}.fa-diagnostic-row p{grid-column:2}.fa-reliability-row{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-reliability-cell{border-bottom:1px solid #e5ebf4}.fa-bottom-grid{gap:10px}}
        @media (max-width: 720px) {
          .fa-section-head { align-items:flex-start; flex-direction:column; }
          .fa-section-head > span { text-align:left; }
          .fa-kpi-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
          .fa-kpi:nth-child(2n) { border-right:0; }
          .fa-kpi:nth-child(4n) { border-right:0; }
          .fa-analysis-grid { grid-template-columns:minmax(0,1fr); }
          .fa-activity-content { grid-template-columns:minmax(0,1fr); }
          .fa-insight { min-height:72px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .fa-animate-in,.fa-profit-donut { animation:none!important; opacity:1!important; transform:none!important; }
        }

        /* Refonte premium ciblée : activité, rentabilité, équilibre et diagnostic */
        .fa-section-activity,.fa-section-profitability,.fa-section-balance,.fa-section-diagnostic{
          border:1px solid #d5dfed;border-radius:16px;background:#fff;
          box-shadow:0 8px 24px rgba(8,31,73,.07),0 1px 2px rgba(8,31,73,.04);
        }
        .fa-section-activity .fa-section-head,.fa-section-profitability .fa-section-head,
        .fa-section-balance .fa-section-head,.fa-section-diagnostic .fa-section-head{
          min-height:58px;padding:13px 18px;background:#0b2452;
          border-bottom:1px solid rgba(255,255,255,.12);
        }
        .fa-section-activity .fa-section-title,.fa-section-profitability .fa-section-title,
        .fa-section-balance .fa-section-title,.fa-section-diagnostic .fa-section-title{
          gap:11px;font-size:15px;letter-spacing:-.015em;
        }
        .fa-section-activity .fa-section-title svg,.fa-section-profitability .fa-section-title svg,
        .fa-section-balance .fa-section-title svg,.fa-section-diagnostic .fa-section-title svg{
          width:19px;height:19px;color:#b9d2f5;
        }
        .fa-section-activity .fa-section-head>span,.fa-section-profitability .fa-section-head>span,
        .fa-section-balance .fa-section-head>span,.fa-section-diagnostic .fa-section-head>span{
          display:inline-flex;align-items:center;min-height:25px;padding:5px 9px;
          border:1px solid rgba(255,255,255,.2);border-radius:999px;
          background:rgba(255,255,255,.09);font-size:9px;letter-spacing:.04em;
        }
        .fa-section-activity .fa-activity-content{
          grid-template-columns:minmax(0,1fr) 190px;gap:13px;padding:17px;
          background:linear-gradient(180deg,#f7f9fd 0%,#fff 100%);
        }
        .fa-section-activity .fa-activity-content>div:first-child{
          min-height:230px;padding:12px;border:1px solid #e2e9f3;border-radius:13px;background:#fff;
        }
        .fa-section-activity .fa-activity-content>div:first-child>div{
          border-radius:10px!important;background:#f2f6fc!important;
        }
        .fa-section-activity .fa-activity-content>div:first-child>div svg{
          color:#123b78;
        }
        .fa-section-activity .fa-activity-content>div:first-child>div p:first-of-type{
          margin-top:13px;font-size:14px;font-weight:800;letter-spacing:-.02em;color:#101828;
        }
        .fa-section-activity .fa-activity-content>div:first-child>div p:last-of-type{
          max-width:260px;font-size:11px;line-height:1.65;color:#59677d;
        }
        .fa-section-activity .fa-insight{
          position:relative;overflow:hidden;justify-content:flex-start;min-height:230px;
          border:1px solid #0b2452;border-radius:13px;padding:16px;
          background:linear-gradient(150deg,#102f68 0%,#091d43 100%);
          color:#fff;box-shadow:0 8px 18px rgba(9,29,67,.16);
        }
        .fa-section-activity .fa-insight:after{
          content:"";position:absolute;width:130px;height:130px;right:-55px;bottom:-65px;
          border:1px solid rgba(255,255,255,.16);border-radius:50%;
          box-shadow:0 0 0 17px rgba(255,255,255,.035),0 0 0 35px rgba(255,255,255,.025);
          pointer-events:none;
        }
        .fa-section-activity .fa-insight p:first-child{
          position:relative;z-index:1;display:flex;align-items:center;gap:8px;
          color:#fff!important;font-size:12px!important;font-weight:800;
        }
        .fa-section-activity .fa-insight p:first-child svg{
          width:29px;height:29px;padding:7px;border-radius:9px;
          background:rgba(255,255,255,.13);color:#d7e7ff;
        }
        .fa-section-activity .fa-insight p:last-child{
          position:relative;z-index:1;margin-top:17px!important;
          color:#e4edfb!important;font-size:11px;line-height:1.75;
        }
        .fa-section-profitability .fa-profit-content{
          grid-template-columns:142px minmax(0,1fr);align-items:stretch;gap:15px;
          padding:17px;background:linear-gradient(180deg,#f7f9fd 0%,#fff 100%);
        }
        .fa-section-profitability .fa-profit-donut{
          align-self:center;justify-self:center;width:132px;height:132px;
          filter:drop-shadow(0 5px 9px rgba(10,35,79,.12));
        }
        .fa-section-profitability .fa-profit-donut>div{
          width:94px;height:94px;border:1px solid #e2e9f3;
          box-shadow:0 2px 8px rgba(10,35,79,.06);
        }
        .fa-section-profitability .fa-profit-donut strong{
          font-size:20px!important;color:#0b2452!important;
        }
        .fa-section-profitability .fa-profit-donut span{
          color:#5d6b80!important;font-size:10px;font-weight:650;
        }
        .fa-section-profitability .fa-profit-rows{
          align-self:center;overflow:hidden;border:1px solid #e1e8f2;
          border-radius:12px;background:#fff;padding:3px 13px;
        }
        .fa-section-profitability .fa-profit-row{
          min-height:44px;align-items:center;padding:8px 2px;
          border-bottom:1px solid #edf1f7;font-size:11px;
        }
        .fa-section-profitability .fa-profit-row:last-child{border-bottom:0}
        .fa-section-profitability .fa-profit-row>span{
          color:#3e4b60!important;font-weight:650;
        }
        .fa-section-profitability .fa-profit-row strong{
          color:#111827!important;font-size:13px;font-weight:850;
        }
        .fa-section-profitability .fa-profit-row>div>span{
          font-size:9px;font-weight:650;color:#64748b;
        }
        .fa-section-profitability .fa-appreciation{
          position:relative;overflow:hidden;min-height:76px;gap:6px;
          border:1px solid #0b2452;border-radius:12px;padding:13px 16px;
          background:linear-gradient(110deg,#102f68,#091d43);color:#fff;
          box-shadow:0 5px 14px rgba(9,29,67,.12);
        }
        .fa-section-profitability .fa-appreciation p:first-child{
          color:#fff!important;font-size:11px!important;font-weight:800;
        }
        .fa-section-profitability .fa-appreciation p:first-child svg{color:#c8dcfa}
        .fa-section-profitability .fa-appreciation p:last-child{
          margin:0!important;color:#e5edfa!important;font-size:10px;line-height:1.65;
        }
        .fa-section-balance .fa-balance-content{
          gap:11px;padding:16px;background:linear-gradient(180deg,#f6f8fc,#fff);
        }
        .fa-section-balance .fa-balance-item{
          min-height:180px;gap:9px;padding:15px;border:1px solid #dce5f1;
          border-radius:13px;background:#fff;
          box-shadow:0 3px 10px rgba(9,29,67,.045);
        }
        .fa-section-balance .fa-balance-item:before{
          height:4px;background:linear-gradient(90deg,#0b2452 0%,#2761a9 72%,#9dbce6 100%);
        }
        .fa-section-balance .fa-balance-item p:first-child{
          margin-top:3px;font-size:10px!important;font-weight:800;
          letter-spacing:.09em;color:#53627a!important;
        }
        .fa-section-balance .fa-balance-value{
          margin:4px 0 0;font-size:clamp(19px,1.8vw,25px);
          line-height:1.15;font-weight:900;letter-spacing:-.045em;color:#101828!important;
        }
        .fa-section-balance .fa-balance-item .mb-1{min-height:16px}
        .fa-section-balance .fa-balance-item .inline-flex{
          padding:5px 9px;border:1px solid #e2e8f0;background:#f5f7fa;
          color:#344054;font-size:9px;font-weight:750;
        }
        .fa-section-balance .fa-balance-track{
          height:6px;margin-top:auto;background:#e8edf5;
        }
        .fa-section-balance .fa-balance-fill{
          background:linear-gradient(90deg,#0b2452,#3977c5);
        }
        .fa-section-balance .fa-balance-aside{
          position:relative;overflow:hidden;gap:14px;margin:0!important;
          border:1px solid #d3deed;border-radius:12px;padding:14px 16px;
          background:#edf3fb;color:#182b49;
        }
        .fa-section-balance .fa-balance-aside p:first-child{
          display:flex;align-items:center;gap:8px;color:#0b2452!important;
          font-size:11px!important;font-weight:850;
        }
        .fa-section-balance .fa-balance-aside p:first-child svg{
          width:28px;height:28px;padding:6px;border-radius:8px;
          background:#d9e6f7;color:#0b2452;
        }
        .fa-section-balance .fa-balance-aside p:last-child{
          color:#34445c!important;font-size:10px;line-height:1.7;
        }
        .fa-section-diagnostic .fa-diagnostic{
          gap:10px;padding:16px;background:linear-gradient(180deg,#f6f8fc,#fff);
        }
        .fa-section-diagnostic .fa-diagnostic-row{
          grid-template-columns:38px minmax(110px,145px) minmax(0,1fr);
          align-items:center;gap:12px;min-height:75px;padding:13px;
          border:1px solid #dfe6f0;border-radius:12px;background:#fff;
          box-shadow:0 3px 9px rgba(9,29,67,.035);
        }
        .fa-section-diagnostic .fa-diagnostic-row>svg{
          width:38px;height:38px;padding:10px;border-radius:10px;
          background:#eaf0f8;color:#0b2452!important;
        }
        .fa-section-diagnostic .fa-diagnostic-row:nth-child(2)>svg{
          background:#eaf0f8;color:#0b2452!important;
        }
        .fa-section-diagnostic .fa-diagnostic-row:nth-child(3)>svg{
          background:#eaf0f8;color:#0b2452!important;
        }
        .fa-section-diagnostic .fa-diagnostic-row strong{
          padding:0;color:#111827!important;font-size:11px;font-weight:850;
        }
        .fa-section-diagnostic .fa-diagnostic-row p{
          padding:0;color:#475467!important;font-size:10px;line-height:1.65;
        }
        .fa-section-diagnostic .fa-diagnostic-row strong span{
          display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:19px;
          border:1px solid #c9d8eb;border-radius:999px;background:#edf3fb;
          color:#0b2452;font-size:9px;font-weight:850;
        }
        .fa-section-diagnostic .fa-diagnostic>p{
          border:1px solid #d4dfed;border-radius:11px;background:#edf3fb;
          padding:12px 14px;color:#263a58!important;font-size:10px;line-height:1.65;
        }
        @media(max-width:1100px){
          .fa-section-activity .fa-activity-content{grid-template-columns:minmax(0,1fr) 170px}
          .fa-section-profitability .fa-profit-content{grid-template-columns:120px minmax(0,1fr)}
        }
        @media(max-width:640px){
          .fa-section-activity .fa-activity-content{grid-template-columns:1fr;padding:12px}
          .fa-section-activity .fa-insight{min-height:135px}
          .fa-section-profitability .fa-profit-content{grid-template-columns:1fr;padding:12px}
          .fa-section-profitability .fa-profit-donut{margin:5px auto}
          .fa-section-profitability .fa-profit-rows{width:100%}
          .fa-section-balance .fa-balance-content{grid-template-columns:1fr;padding:12px}
          .fa-section-balance .fa-balance-item{min-height:155px;border:1px solid #dce5f1;padding:14px}
          .fa-section-balance .fa-balance-aside{grid-column:auto;align-items:flex-start;flex-direction:column;gap:8px}
          .fa-section-diagnostic .fa-diagnostic{padding:12px}
          .fa-section-diagnostic .fa-diagnostic-row{grid-template-columns:36px minmax(0,1fr);gap:8px;min-height:0;padding:12px}
          .fa-section-diagnostic .fa-diagnostic-row strong{align-self:center}
          .fa-section-diagnostic .fa-diagnostic-row p{grid-column:2}
        }
        @media print{
          @page{size:A4 landscape;margin:9mm}
          html,body,#root{background:#fff!important}
          body{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
          .fisfin-sidebar-rail,.fisfin-mobile-sheet,.fisfin-topbar,.fisfin-menu-trigger{display:none!important}
          .fisfin-app,.fisfin-app>div{display:block!important;width:100%!important;min-height:0!important;background:#fff!important}
          .fisfin-analysis{width:100%!important;max-width:none!important;color:#102B60!important;font-size:9pt!important}
          .fisfin-analysis .print-hidden{display:none!important}
          .fa-top-header{display:flex!important;flex-direction:row!important;align-items:center!important;gap:12px!important;padding:0 0 7mm!important;break-after:avoid}
          .fa-heading{min-width:220px!important}
          .fa-header-actions{align-items:flex-end!important}
          .fa-meta{grid-template-columns:repeat(3,minmax(0,1fr))!important}
          .fa-meta-item{box-shadow:none!important}
          .fa-section{break-inside:avoid!important;box-shadow:none!important;border-color:#cbd5e1!important}
          .fa-section-head{background:#102B60!important}
          .fa-kpi-grid{grid-template-columns:repeat(8,minmax(0,1fr))!important}
          .fa-kpi{min-height:105px!important;padding:6px!important}
          .fa-kpi-value{font-size:12px!important}
          .fa-analysis-grid{grid-template-columns:1.2fr 1fr!important;gap:8px!important}
          .fa-activity-content,.fa-profit-content,.fa-balance-content,.fa-diagnostic{break-inside:avoid!important}
          .fa-bottom-grid{grid-template-columns:1fr!important}
          .fa-reliability-row{grid-template-columns:repeat(5,minmax(0,1fr)) minmax(150px,1.3fr)!important}
          .fa-appreciation{background:#E5F5EF!important;color:#176B4B!important}
          .fa-insight{background:#EAF1FA!important;color:#102B60!important}
          .fa-section,.fa-kpi,.fa-meta-card{page-break-inside:avoid!important}
        }

        .fisfin-analysis{display:flex;flex-direction:column;gap:15px!important;background:#f4f7fb;color:#172033;padding-bottom:16px}
        .fa-top-header{display:grid;grid-template-columns:1fr 1.4fr;gap:18px;padding:19px 22px;border-radius:13px;background:linear-gradient(112deg,#081d43,#103a78 68%,#174b91)}
        .fa-heading h1{font-size:25px!important}.fa-heading p{font-size:11px!important}
        .fa-meta{grid-template-columns:repeat(3,minmax(0,1fr));gap:0}.fa-meta-item{padding-right:10px}.fa-meta-item strong{font-size:11px}
        .fa-comparison-banner{flex-wrap:wrap;font-size:10px;padding-top:8px}.fa-header-buttons{justify-content:space-between}
        .fa-section{border:1px solid #e2e8f0;border-radius:11px;background:#fff;box-shadow:0 2px 7px rgba(15,35,70,.035)}
        .fa-section-head{min-height:47px;padding:11px 15px;background:#fff;border-bottom:1px solid #e9eef5}
        .fa-section-title{gap:8px;color:#102b60;font-size:13px;font-weight:800}.fa-section-title svg{color:#174b9b}
        .fa-section-head>span{color:#7b8798!important;font-size:9px!important}
        .fa-kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;padding:11px}
        .fa-kpi{position:relative;min-height:112px;padding:12px 13px 10px 15px;border:1px solid #e7edf5;border-radius:9px;background:#fff!important;box-shadow:none}
        .fa-kpi:before{content:"";position:absolute;left:0;top:0;width:3px;height:100%;background:#174b9b;border-radius:9px 0 0 9px}
        .fa-kpi-icon{width:16px;height:16px;color:#174b9b;margin-bottom:6px}.fa-kpi-label{font-size:10px!important;color:#64748b!important;font-weight:700}
        .fa-kpi-value{font-size:clamp(16px,1.5vw,22px)!important;color:#102b60!important;line-height:1.2;letter-spacing:-.035em}
        .fa-kpi-description{display:none}.fa-kpi-status{font-size:8px;padding:3px 7px;margin-top:5px}
        .fa-pbi-grid{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(290px,1fr);gap:13px;align-items:stretch}
        .fa-pbi-side{display:grid;grid-template-rows:1fr 1fr;gap:13px;min-width:0}
        .fa-pbi-body{padding:13px 14px}.fa-pbi-subtitle{display:flex;justify-content:space-between;gap:10px;margin-bottom:7px}
        .fa-pbi-subtitle strong{font-size:11px;color:#24344d}.fa-pbi-subtitle span{font-size:9px;color:#8793a5}
        .fa-pbi-chart{height:235px;min-width:0}.fa-pbi-mini{height:175px;min-width:0}
        .fa-pbi-legend{display:flex;gap:13px;flex-wrap:wrap;margin:0 0 8px}.fa-pbi-legend span{display:flex;align-items:center;gap:5px;font-size:9px;color:#64748b}
        .fa-pbi-dot{width:7px;height:7px;border-radius:50%}
        .fa-pbi-empty{height:100%;min-height:160px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:7px;border:1px dashed #d8e2ef;border-radius:8px;background:#f8fafd;text-align:center;padding:16px}
        .fa-pbi-empty strong{font-size:11px;color:#334155}.fa-pbi-empty p{font-size:9px;line-height:1.6;color:#7b8798;max-width:260px}
        .fa-pbi-lower{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:13px}
        .fa-pbi-balance{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:11px 12px 0}
        .fa-pbi-balance article{min-width:0;padding:9px;border:1px solid #e8edf4;border-radius:8px;background:#fbfcfe}
        .fa-pbi-balance span{display:block;font-size:9px;color:#748197;font-weight:700}.fa-pbi-balance strong{display:block;margin-top:4px;font-size:14px;color:#102b60;overflow-wrap:anywhere}
        .fa-pbi-balance small{font-size:8px;color:#8290a3}
        .fa-pbi-insight{margin:12px;padding:13px 14px;border-radius:9px;background:#0c2857;color:white}
        .fa-pbi-insight strong{font-size:11px}.fa-pbi-insight p{margin-top:5px;font-size:9px;line-height:1.6;color:#dbe7f8}
        .fa-diagnostic{gap:7px;padding:11px}.fa-diagnostic-row{grid-template-columns:23px minmax(88px,auto) minmax(0,1fr);gap:7px;padding:9px;border:1px solid #edf1f6;border-radius:8px;box-shadow:none}
        .fa-diagnostic-row strong{font-size:9px}.fa-diagnostic-row p{font-size:9px}
        .fa-reliability-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:8px 11px}
        .fa-reliability-cell{padding:6px 8px;border-right:1px solid #edf1f5}.fa-reliability-cell:nth-child(3n){border-right:0}
        .fa-pbi-tooltip{padding:8px 10px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;box-shadow:0 5px 18px #0f23401c;font-size:9px}
        @media(max-width:980px){.fa-pbi-grid{grid-template-columns:1fr}.fa-pbi-side{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto}}
        @media(max-width:720px){.fa-top-header{grid-template-columns:1fr;padding:16px}.fa-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-pbi-lower{grid-template-columns:1fr}.fa-pbi-side{grid-template-columns:1fr}.fa-pbi-chart{height:220px}}
        @media(max-width:540px){.fa-meta{grid-template-columns:1fr;gap:7px}.fa-meta-item{padding:0!important;border:0!important}.fa-comparison-banner{align-items:flex-start}.fa-pbi-balance{grid-template-columns:1fr}.fa-diagnostic-row{grid-template-columns:23px minmax(0,1fr)}.fa-diagnostic-row p{grid-column:2}.fa-reliability-row{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-reliability-cell:nth-child(odd){border-right:1px solid #edf1f5}.fa-reliability-cell:nth-child(even){border-right:0}}
        @media(prefers-reduced-motion:reduce){.fa-animate-in{animation:none!important;opacity:1!important}}


        .fa-executive-panel{overflow:hidden;background:#fff}
        .fa-executive-head{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:62px;padding:12px 18px;background:#fff!important;border-bottom:1px solid #e8edf4}
        .fa-executive-head .fa-section-title{color:#102b60;font-size:14px}
        .fa-executive-head .fa-section-title svg{color:#174b9b}
        .fa-executive-caption{margin:4px 0 0 24px;color:#748197;font-size:10px;line-height:1.4}
        .fa-executive-count{padding:5px 9px;border:1px solid #dce5f1;border-radius:5px;background:#f7f9fc;color:#31527e;font-size:9px;font-weight:800;letter-spacing:.08em;white-space:nowrap}
        .fa-executive-group{padding:13px 15px 15px}
        .fa-executive-group-title{display:flex;align-items:center;gap:10px;margin:0 0 11px}
        .fa-executive-group-title>span{display:grid;place-items:center;width:25px;height:25px;border-radius:6px;background:#edf3fb;color:#174b9b;font-size:10px;font-weight:850}
        .fa-executive-group-title strong{display:block;color:#20344f;font-size:11px;font-weight:800}
        .fa-executive-group-title small{display:block;margin-top:2px;color:#8995a6;font-size:9px;line-height:1.4}
        .fa-executive-grid{display:grid;gap:9px}
        .fa-executive-grid-5{grid-template-columns:repeat(5,minmax(0,1fr))}
        .fa-executive-grid-3{grid-template-columns:repeat(3,minmax(0,1fr))}
        .fa-executive-card{position:relative;display:flex;min-width:0;min-height:142px;flex-direction:column;padding:11px 12px 9px;border:1px solid #e4eaf2;border-radius:7px;background:linear-gradient(180deg,#fff 0%,#fbfcfe 100%);transition:border-color .2s ease,box-shadow .2s ease,transform .2s ease}
        .fa-executive-card:hover{transform:translateY(-2px);border-color:#b9cbe3;box-shadow:0 7px 18px rgba(16,43,96,.07)}
        .fa-executive-card-top{display:flex;align-items:center;justify-content:space-between;gap:5px;min-height:24px}
        .fa-executive-icon{display:grid;place-items:center;width:25px;height:25px;border-radius:6px;background:#edf3fb;color:#174b9b}
        .fa-executive-icon svg{width:14px;height:14px;stroke-width:2}
        .fa-executive-status{display:inline-flex;align-items:center;gap:5px;max-width:calc(100% - 31px);padding:3px 6px;border-radius:4px;font-size:8px;font-weight:750;line-height:1.2;white-space:nowrap}
        .fa-executive-status i{width:5px;height:5px;border-radius:50%;background:currentColor}
        .fa-executive-status.is-positive{background:#edf7f1;color:#28734d}
        .fa-executive-status.is-warning{background:#fff5e7;color:#9a6418}
        .fa-executive-status.is-muted{background:#f0f2f5;color:#687588}
        .fa-executive-label{margin-top:11px;color:#65748a;font-size:10px;font-weight:750;line-height:1.3}
        .fa-executive-value{margin-top:5px;color:#102b60;font-size:clamp(15px,1.3vw,19px);font-weight:850;line-height:1.2;letter-spacing:-.035em;overflow-wrap:anywhere}
        .fa-executive-description{margin-top:5px;color:#8995a6;font-size:9px;line-height:1.35}
        .fa-executive-card-foot{margin-top:auto;padding-top:9px}
        .fa-executive-change{display:inline-flex;align-items:baseline;gap:4px;color:#315b91;font-size:9px;font-weight:800}
        .fa-executive-change small{color:#8a96a7;font-size:8px;font-weight:500}
        .fa-executive-change-empty{color:#9aa4b2;font-size:8px}
        .fa-executive-divider{height:1px;margin:0 15px;background:#edf1f6}
        @media(max-width:1100px){.fa-executive-grid-5{grid-template-columns:repeat(3,minmax(0,1fr))}}
        @media(max-width:720px){.fa-executive-grid-5{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-executive-grid-3{grid-template-columns:repeat(2,minmax(0,1fr))}.fa-executive-head{padding:11px 13px}}
        @media(max-width:480px){.fa-executive-grid-5,.fa-executive-grid-3{grid-template-columns:1fr 1fr;gap:7px}.fa-executive-group{padding:11px 9px}.fa-executive-card{min-height:140px;padding:9px}.fa-executive-value{font-size:15px}.fa-executive-status{font-size:7px;padding:3px 4px}.fa-executive-caption{margin-left:0}}

      `}</style>

      <header className="fa-top-header">
        <div className="fa-heading"><div className="grid shrink-0 place-items-center text-white"><BarChart3 className="h-6 w-6"/></div><div className="min-w-0"><p className="mb-1 text-[9px] font-extrabold uppercase tracking-[.18em] text-blue-100">FISFIN / ANALYSE &amp; PERFORMANCE</p><h1 className="text-[22px] font-extrabold leading-tight tracking-[-.04em] text-white">Analyse financière</h1><p className="mt-1 text-[11px] text-blue-100/80">Performance, rentabilité et équilibre financier</p></div></div>
        <div className="fa-header-actions">
          <div className="fa-meta fa-meta-plain">
            <div className="fa-meta-item"><span className="fa-meta-label">Entreprise</span><strong>{ws.activeCompany.name}</strong><span>Exercice {ws.activeFiscalYear.label}</span></div>
            <div className="fa-meta-item"><span className="fa-meta-label">Période analysée</span><strong>{formatDate(analysis.periodEnd)}</strong><span>Balance mensuelle · {analysis.durationMonths ?? 1} mois</span></div>
            <div className="fa-meta-item"><span className="fa-meta-label">Mise à jour</span><strong>{updatedAt}</strong><span>{analysis.validatedAt ? "Dernière validation" : "Fin de période analysée"}</span></div>
          </div>
          <div className={"fa-comparison-banner "+(previousPoint?"":"fa-comparison-empty")}><span className="fa-comparison-dot"/>{previousPoint?<><span>Comparaison :</span><strong>{formatDate(previousPoint.periodEnd)}</strong><span>à</span><strong>{formatDate(analysis.periodEnd)}</strong><span className="text-blue-100/70">Périodes comparables</span></>:<><strong>Historique comparatif indisponible.</strong><span>Importez une période mensuelle antérieure pour mesurer les évolutions.</span></>}</div>
          <div className="fa-header-buttons"><span className={analysis.isUnvalidatedPreview?"fa-status fa-status-preview":"fa-status fa-status-valid"}>{analysis.isUnvalidatedPreview?"Analyse provisoire":"Données validées"}</span><div><Button type="button" variant="outline" onClick={()=>setReload(v=>v+1)} className="print-hidden h-[36px] rounded-lg border-white/25 bg-white/10 px-3 text-[11px] font-semibold text-white hover:bg-white/20"><RefreshCw className="mr-1.5 h-4 w-4"/>Actualiser</Button><Button type="button" onClick={exportFinancialPdf} className="print-hidden h-[36px] rounded-lg bg-white px-3 text-[11px] font-bold text-[#123b7d] hover:bg-blue-50"><Download className="mr-1.5 h-4 w-4"/>Exporter</Button></div></div>
        </div>
      </header>

      <section className="fa-section fa-executive-panel">
        <div className="fa-section-head fa-executive-head">
          <div><h2 className="fa-section-title"><Gauge className="h-4 w-4"/>Synthèse des indicateurs clés</h2><p className="fa-executive-caption">Lecture dirigeant · activité, création de valeur et situation financière</p></div>
          <span className="fa-executive-count">08 INDICATEURS</span>
        </div>
        <div className="fa-executive-group">
          <div className="fa-executive-group-title"><span>01</span><div><strong>Performance de l’activité</strong><small>Mesure du volume d’affaires et de la rentabilité opérationnelle</small></div></div>
          <div className="fa-executive-grid fa-executive-grid-5">{executiveCards.slice(0,5).map((card,index)=>{const Icon=card.icon;const previous=previousValue(card.id);const change=previous!==null&&previous!==0&&card.value!==null?((card.value-previous)/Math.abs(previous))*100:null;const status=financialStatus(card.id,card.value);return <article key={card.id} className="fa-executive-card fa-animate-in" style={{animationDelay:index*45+"ms"}}><div className="fa-executive-card-top"><span className="fa-executive-icon"><Icon/></span><span className={"fa-executive-status "+(status==="À surveiller"?"is-warning":status==="Non disponible"?"is-muted":"is-positive")}><i/>{status}</span></div><p className="fa-executive-label">{card.label}</p><p className="fa-executive-value tabular-nums"><AnimatedFinancialValue value={card.value} unit={card.unit} currencyLabel={currencyLabel}/></p><p className="fa-executive-description">{card.description}</p><div className="fa-executive-card-foot">{change!==null?<span className="fa-executive-change">{change>0?"↑":change<0?"↓":"→"} {change>0?"+":""}{change.toLocaleString("fr-FR",{maximumFractionDigits:1})} % <small>vs période précédente</small></span>:<span className="fa-executive-change-empty">Comparaison non disponible</span>}</div></article>})}</div>
        </div>
        <div className="fa-executive-divider"/>
        <div className="fa-executive-group">
          <div className="fa-executive-group-title"><span>02</span><div><strong>Structure financière</strong><small>Capacité à financer le cycle d’exploitation et à préserver la trésorerie</small></div></div>
          <div className="fa-executive-grid fa-executive-grid-3">{executiveCards.slice(5).map((card,index)=>{const Icon=card.icon;const previous=previousValue(card.id);const change=previous!==null&&previous!==0&&card.value!==null?((card.value-previous)/Math.abs(previous))*100:null;const status=financialStatus(card.id,card.value);return <article key={card.id} className="fa-executive-card fa-animate-in" style={{animationDelay:(index+5)*45+"ms"}}><div className="fa-executive-card-top"><span className="fa-executive-icon"><Icon/></span><span className={"fa-executive-status "+(status==="À surveiller"?"is-warning":status==="Non disponible"?"is-muted":"is-positive")}><i/>{status}</span></div><p className="fa-executive-label">{card.label}</p><p className="fa-executive-value tabular-nums"><AnimatedFinancialValue value={card.value} unit={card.unit} currencyLabel={currencyLabel}/></p><p className="fa-executive-description">{card.description}</p><div className="fa-executive-card-foot">{change!==null?<span className="fa-executive-change">{change>0?"↑":change<0?"↓":"→"} {change>0?"+":""}{change.toLocaleString("fr-FR",{maximumFractionDigits:1})} % <small>vs période précédente</small></span>:<span className="fa-executive-change-empty">Comparaison non disponible</span>}</div></article>})}</div>
        </div>
      </section>

      <div className="fa-pbi-grid">
        <section className="fa-section"><div className="fa-section-head"><h2 className="fa-section-title"><TrendingUp className="h-4 w-4"/>Activité &amp; performance</h2><span>Évolution mensuelle · 12 mois maximum</span></div><div className="fa-pbi-body"><div className="fa-pbi-subtitle"><strong>Chiffre d’affaires, EBE et résultat net</strong><span>Montants en {currencyLabel}</span></div><div className="fa-pbi-legend"><span><i className="fa-pbi-dot" style={{background:"#174b9b"}}/>CA</span><span><i className="fa-pbi-dot" style={{background:"#15966c"}}/>EBE</span><span><i className="fa-pbi-dot" style={{background:"#e29b36"}}/>Résultat net</span></div><div className="fa-pbi-chart">{activityHistory.length>1?<ResponsiveContainer width="100%" height="100%"><AreaChart data={activityHistory} margin={{top:10,right:10,left:0,bottom:0}}><defs><linearGradient id="faCaFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#174b9b" stopOpacity={.2}/><stop offset="95%" stopColor="#174b9b" stopOpacity={.01}/></linearGradient></defs><CartesianGrid stroke="#edf1f6" vertical={false}/><XAxis dataKey="period" tick={{fontSize:9,fill:"#8793a5"}} tickLine={false} axisLine={false}/><YAxis tick={{fontSize:9,fill:"#8793a5"}} tickFormatter={(v:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:1}).format(v)} tickLine={false} axisLine={false} width={42}/><Tooltip formatter={(v)=>typeof v==="number"?formatFinancialValue(v,"FCFA",currencyLabel):"Non disponible"}/><Area type="monotone" dataKey="ca" name="Chiffre d’affaires" stroke="#174b9b" strokeWidth={2.6} fill="url(#faCaFill)" connectNulls={false} isAnimationActive animationDuration={1000}/><Line type="monotone" dataKey="ebe" name="EBE" stroke="#15966c" strokeWidth={2.2} dot={{r:2.5}} connectNulls={false} isAnimationActive animationDuration={1150}/><Line type="monotone" dataKey="result" name="Résultat net" stroke="#e29b36" strokeWidth={2.2} dot={{r:2.5}} connectNulls={false} isAnimationActive animationDuration={1300}/></AreaChart></ResponsiveContainer>:<div className="fa-pbi-empty"><BarChart3 className="h-7 w-7 text-[#174b9b]"/><strong>Historique mensuel insuffisant</strong><p>Deux périodes mensuelles comparables sont nécessaires. Aucune donnée fictive n’est affichée.</p></div>}</div></div></section>
        <div className="fa-pbi-side">
          <section className="fa-section"><div className="fa-section-head"><h2 className="fa-section-title"><CircleDollarSign className="h-4 w-4"/>Rentabilité</h2><span>Ratios calculés</span></div><div className="fa-pbi-body"><div className="fa-pbi-subtitle"><strong>Marges et rendement</strong><span>En %</span></div><div className="fa-pbi-mini">{profitabilityChartRows.length?<ResponsiveContainer width="100%" height="100%"><BarChart data={profitabilityChartRows} layout="vertical" margin={{top:2,right:14,left:3,bottom:2}}><CartesianGrid stroke="#edf1f6" horizontal={false}/><XAxis type="number" tick={{fontSize:8,fill:"#8793a5"}} tickFormatter={(v:number)=>v+"%"} tickLine={false} axisLine={false}/><YAxis type="category" dataKey="name" width={105} tick={{fontSize:8,fill:"#536278"}} tickLine={false} axisLine={false}/><Tooltip formatter={(v)=>typeof v==="number"?v.toLocaleString("fr-FR",{maximumFractionDigits:2})+" %":"Non disponible"}/><ReferenceLine x={0} stroke="#9aa8ba"/><Bar dataKey="value" name="Taux" fill="#174b9b" radius={[0,4,4,0]} isAnimationActive animationDuration={900}/></BarChart></ResponsiveContainer>:<div className="fa-pbi-empty"><strong>Ratios non calculables</strong><p>Les données nécessaires ne sont pas disponibles.</p></div>}</div></div></section>
          <section className="fa-section"><div className="fa-section-head"><h2 className="fa-section-title"><Lightbulb className="h-4 w-4"/>Lecture rapide</h2><span>Signal de gestion</span></div><div className="fa-pbi-body"><div className="fa-pbi-insight"><strong>{marginNet.value===null?"Rentabilité à documenter":marginNet.value>=0?"Marge nette positive":"Marge nette négative"}</strong><p>{marginNet.value===null?"La marge nette ne peut pas être évaluée avec les données disponibles.":"La marge nette ressort à "+formatFinancialValue(marginNet.value,marginNet.unit,currencyLabel)+". Interprétez-la avec le niveau d’activité et les périodes comparables."}</p><p>{previousPoint?"Une période comparable est disponible pour suivre les variations.":"La comparaison temporelle sera activée après un nouvel import mensuel comparable."}</p></div></div></section>
        </div>
      </div>

      <div className="fa-pbi-lower">
        <section className="fa-section"><div className="fa-section-head"><h2 className="fa-section-title"><Scale className="h-4 w-4"/>Équilibre financier</h2><span>FRNG · BFR · Trésorerie nette</span></div><div className="fa-pbi-balance">{balanceIds.map(id=>{const item=analysis.indicators[id];const label=id==="IND013"?"FRNG":id==="IND016"?"BFR":"Trésorerie nette";return <article key={id}><span>{label}</span><strong><AnimatedFinancialValue value={item.value} unit={item.unit} currencyLabel={currencyLabel}/></strong><small>{financialStatus(id,typeof item.value==="number"?item.value:null)}</small></article>})}</div><div className="fa-pbi-body"><div className="fa-pbi-subtitle"><strong>Évolution de la structure financière</strong><span>Montants en {currencyLabel}</span></div><div className="fa-pbi-legend"><span><i className="fa-pbi-dot" style={{background:"#174b9b"}}/>FRNG</span><span><i className="fa-pbi-dot" style={{background:"#d99a37"}}/>BFR</span><span><i className="fa-pbi-dot" style={{background:"#15966c"}}/>Trésorerie nette</span></div><div className="fa-pbi-chart">{structureHistory.length>1?<ResponsiveContainer width="100%" height="100%"><LineChart data={structureHistory} margin={{top:10,right:10,left:0,bottom:0}}><CartesianGrid stroke="#edf1f6" vertical={false}/><XAxis dataKey="period" tick={{fontSize:9,fill:"#8793a5"}} tickLine={false} axisLine={false}/><YAxis tick={{fontSize:9,fill:"#8793a5"}} tickFormatter={(v:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:1}).format(v)} tickLine={false} axisLine={false} width={42}/><Tooltip formatter={(v)=>typeof v==="number"?formatFinancialValue(v,"FCFA",currencyLabel):"Non disponible"}/><ReferenceLine y={0} stroke="#aeb9c8" strokeDasharray="3 3"/><Line type="monotone" dataKey="frng" name="FRNG" stroke="#174b9b" strokeWidth={2.4} dot={{r:2.5}} connectNulls={false}/><Line type="monotone" dataKey="bfr" name="BFR" stroke="#d99a37" strokeWidth={2.4} dot={{r:2.5}} connectNulls={false}/><Line type="monotone" dataKey="treasury" name="Trésorerie nette" stroke="#15966c" strokeWidth={2.4} dot={{r:2.5}} connectNulls={false}/></LineChart></ResponsiveContainer>:<div className="fa-pbi-empty"><strong>Historique insuffisant</strong><p>Au moins deux périodes avec les indicateurs calculés sont nécessaires pour afficher cette évolution.</p></div>}</div></div></section>
        <section className="fa-section"><div className="fa-section-head"><h2 className="fa-section-title"><ShieldCheck className="h-4 w-4"/>Diagnostic &amp; fiabilité</h2><span>Contrôles de cohérence</span></div><div className="fa-diagnostic"><div className="fa-diagnostic-row"><CheckCircle2 className="h-4 w-4 text-emerald-600"/><strong>Points forts</strong><p>{strongItems.length?strongItems.map(item=>item.message).join(" "):"Aucun point fort particulier n’a été identifié."}</p></div><div className="fa-diagnostic-row"><AlertTriangle className="h-4 w-4 text-amber-500"/><strong>Points d’attention</strong><p>{attentionItems.length?attentionItems.map(item=>item.message).join(" "):"Aucun point d’attention prioritaire n’a été détecté."}</p></div><div className="fa-diagnostic-row"><Info className="h-4 w-4 text-blue-600"/><strong>À vérifier ({toVerifyCount})</strong><p>{toVerifyCount>0?toVerifyCount+" indicateur(s) demandent une vérification.":"Aucun indicateur n’est signalé à vérifier."}</p></div>{recommendation&&<p className="rounded-lg bg-blue-50 px-3 py-2 text-[10px] leading-4 text-[#123d7a]"><strong>Recommandation :</strong> {recommendation}</p>}</div><div className="fa-reliability-row"><div className="fa-reliability-cell"><p className="text-[9px] text-slate-500">Calculés</p><p className="mt-1 text-[17px] font-extrabold text-emerald-700"><AnimatedCount value={availableCount}/><span className="text-[9px] text-slate-500"> / 30</span></p></div><div className="fa-reliability-cell"><p className="text-[9px] text-slate-500">À vérifier</p><p className="mt-1 text-[17px] font-extrabold text-amber-700"><AnimatedCount value={toVerifyCount}/></p></div><div className="fa-reliability-cell"><p className="text-[9px] text-slate-500">Indisponibles</p><p className="mt-1 text-[17px] font-extrabold text-slate-700"><AnimatedCount value={unavailableCount}/></p></div><div className="fa-reliability-cell"><p className="text-[9px] text-slate-500">Anomalies</p><p className="mt-1 text-[17px] font-extrabold text-red-700"><AnimatedCount value={anomalyCount}/></p></div><div className="fa-reliability-cell"><p className="text-[9px] text-slate-500">Balance</p><p className="mt-1 text-[10px] font-bold text-[#102746]">{analysis.isUnvalidatedPreview?"Analysée":"Validée"}</p></div><div className="fa-reliability-cell flex items-center gap-2 border-r-0"><CheckCircle2 className={analysis.ready&&anomalyCount===0?"h-5 w-5 shrink-0 text-emerald-600":"h-5 w-5 shrink-0 text-amber-600"}/><p className="text-[9px] font-semibold leading-4 text-[#102746]">{reliabilityText}</p></div></div></section>
      </div>    </div>
  );
}
