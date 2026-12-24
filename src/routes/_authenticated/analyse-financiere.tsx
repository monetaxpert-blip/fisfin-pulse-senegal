import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, BarChart3, Download, RefreshCw, Upload, TrendingUp, Wallet, ShieldCheck, Gem, Trophy, Database, Scale, Lightbulb, CheckCircle2, Info, CircleDollarSign, Gauge, FileText } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
  const profitabilityRows: IndicatorId[] = ["IND003", "IND005", "IND008", "IND011", "IND010"];
  const activityHistory = analysis.history.slice(-12).map((point) => ({
    period: new Date(point.periodEnd + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" }),
    ca: point.variables.V310 ?? null,
    ebe: point.variables.V323 ?? null,
    result: point.variables.V342 ?? null,
  }));
  const availableCount = Object.values(analysis.indicators).filter((item) => item.value !== null && item.status !== "non_calculable").length;
  const toVerifyCount = Object.values(analysis.indicators).filter((item) => item.status === "a_verifier").length;
  const unavailableCount = Object.values(analysis.indicators).filter((item) => item.status === "non_calculable").length;
  const anomalyCount = analysis.controls.filter((item) => item.status === "ecart").length;
  const statusTone = (status: string) => status === "calcule" || status === "ok"
    ? "bg-emerald-100 text-emerald-800"
    : status === "a_verifier" || status === "ecart"
      ? "bg-amber-100 text-amber-900"
      : "bg-slate-100 text-slate-600";
  const statusText = (status: string) => status === "calcule" ? "Calculé" : status === "a_verifier" ? "À vérifier" : status === "non_calculable" ? "Non disponible" : statusLabel(status);
  const financialStatus = (id: string, value: number | null) => value === null ? "Non disponible" : id === "IND016" ? (value > 0 ? "À surveiller" : "Favorable") : id === "IND013" ? (value > 0 ? "Équilibré" : "À surveiller") : id === "IND017" ? (value > 0 ? "Confortable" : "À surveiller") : value >= 0 ? "Favorable" : "À surveiller";
  const priorityItems = [
    ...analysis.diagnostics.map((item) => ({ ...item, kind: "Diagnostic" })),
    ...analysis.alerts.map((item) => ({ ...item, kind: "Alerte", recommendation: "" })),
  ].sort((a, b) => ({ info: 1, attention: 2, critique: 3 }[b.severity] - { info: 1, attention: 2, critique: 3 }[a.severity]));
  const strongItems = priorityItems.filter((item) => item.severity === "info").slice(0, 2);
  const attentionItems = priorityItems.filter((item) => item.severity === "attention" || item.severity === "critique").slice(0, 2);
  const recommendation = priorityItems.find((item) => item.recommendation)?.recommendation;
  const marginNet = analysis.indicators.IND008;
  const marginNetValue = typeof marginNet.value === "number" ? Math.max(0, Math.min(100, marginNet.value)) : null;
  const balanceIds: IndicatorId[] = ["IND013", "IND016", "IND017"];
  const balanceValues = balanceIds.map((id) => analysis.indicators[id].value).filter((value): value is number => typeof value === "number");
  const balanceMax = Math.max(1, ...balanceValues.map((value) => Math.abs(value)));
  const reliabilityText = anomalyCount === 0 && analysis.ready
    ? "Données globalement fiables pour une analyse pertinente."
    : "Certaines données doivent être vérifiées avant de conclure.";
  const updatedAt = analysis.validatedAt
    ? new Date(analysis.validatedAt).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : formatDate(analysis.periodEnd);
  const donutStyle = marginNetValue === null
    ? { background: "conic-gradient(#dbeafe 0 100%)" }
    : { background: "conic-gradient(#174B9B " + marginNetValue + "%, #dbeafe " + marginNetValue + "% 100%)" };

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
      `}</style>
      <header className="fa-top-header">
        <div className="fa-heading">
          <div className="grid shrink-0 place-items-center text-white"><BarChart3 className="h-6 w-6"/></div>
          <div className="min-w-0">
            <p className="mb-1 text-[9px] font-extrabold uppercase tracking-[.18em] text-blue-100">FISFIN / PILOTAGE FINANCIER</p>
            <h1 className="text-[22px] font-extrabold leading-tight tracking-[-.04em] text-white">Analyse financière</h1>
            <p className="mt-1 text-[11px] text-blue-100/80">Comprendre les chiffres, identifier les enjeux et prendre les bonnes décisions</p>
          </div>
        </div>
        <div className="fa-header-actions">
          <div className="fa-meta fa-meta-plain">
            <div className="fa-meta-item"><span className="fa-meta-label">Entreprise · Exercice</span><strong>{ws.activeCompany.name}</strong><span>Exercice {ws.activeFiscalYear.label}</span></div>
            <div className="fa-meta-item"><span className="fa-meta-label">Période analysée</span><strong>{formatDate(analysis.periodEnd)}</strong><span>Balance mensuelle · {analysis.durationMonths ?? 1} mois</span></div>
            <div className="fa-meta-item"><span className="fa-meta-label">Dernière mise à jour</span><strong>{updatedAt}</strong><span>{analysis.validatedAt ? "Date de validation" : "Date de la période analysée"}</span></div>
          </div>
          <div className={"fa-comparison-banner " + (previousPoint ? "" : "fa-comparison-empty")}>
            <span className="fa-comparison-dot"/>
            {previousPoint ? <><span>Comparaison active :</span><strong>{formatDate(previousPoint.periodEnd)}</strong><span>→</span><strong>{formatDate(analysis.periodEnd)}</strong><span className="text-blue-100/70">Évolution calculée sur une période mensuelle comparable.</span></> : <><span>Comparaison en attente</span><strong>Pas encore de période mensuelle comparable.</strong><span className="text-blue-100/70">Importez et analysez le mois précédent pour afficher les évolutions.</span></>}
          </div>
          <div className="fa-header-buttons">
            <span className={analysis.isUnvalidatedPreview ? "fa-status fa-status-preview" : "fa-status fa-status-valid"}>{analysis.isUnvalidatedPreview ? "Prévisualisation" : "Analyse validée"}</span>
            <div>
              <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)} className="print-hidden h-[38px] rounded-lg border-white/25 bg-white/10 px-3 text-[11px] font-semibold text-white hover:bg-white/20"><RefreshCw className="mr-1.5 h-4 w-4"/>Actualiser</Button>
              <Button type="button" onClick={exportFinancialPdf} className="print-hidden h-[38px] rounded-lg bg-white px-3 text-[11px] font-bold text-[#123b7d] shadow-sm hover:bg-blue-50"><Download className="mr-1.5 h-4 w-4"/>Exporter PDF</Button>
            </div>
          </div>
        </div>
      </header>
      <section className="fa-section">
        <div className="fa-section-head"><h2 className="fa-section-title"><FileText className="h-5 w-5"/>Synthèse financière</h2><span className="text-[10px] font-semibold text-[#102746]">8 indicateurs clés pour évaluer la santé financière de votre entreprise</span></div>
        <div className="fa-kpi-grid">
          {executiveCards.map((card) => {
            const Icon = card.icon;
            const previous = previousValue(card.id);
            const change = previous !== null && previous !== 0 && card.value !== null ? ((card.value - previous) / Math.abs(previous)) * 100 : null;
            const status = financialStatus(card.id, card.value);
            return <article key={card.id} className="fa-kpi fa-animate-in" style={{ animationDelay: (executiveCards.indexOf(card) * 55) + "ms", color:"#102746", background:"#fff" }}>
              <Icon className="fa-kpi-icon"/>
              <p className="fa-kpi-label">{card.label}</p>
              <p className="fa-kpi-value tabular-nums"><AnimatedFinancialValue value={card.value} unit={card.unit} currencyLabel={currencyLabel}/></p>
              {change !== null && <p className={change >= 0 ? "mt-1 text-[11px] font-bold text-emerald-700" : "mt-1 text-[11px] font-bold text-red-700"}>{change >= 0 ? "↑ +" : "↓ "}{Math.abs(change).toLocaleString("fr-FR",{maximumFractionDigits:1})} % <span className="font-medium text-slate-500">vs {comparisonPeriodLabel ?? "période comparable"}</span></p>}
              <span className={"fa-kpi-status "+(status==="À surveiller"?"bg-amber-100 text-amber-900":status==="Non disponible"?"bg-slate-100 text-slate-600":"bg-emerald-100 text-emerald-800")}>{status}</span>
              <p className="fa-kpi-description">{card.description}</p>
            </article>;
          })}
        </div>
      </section>
      <div className="fa-analysis-grid">
        <section className="fa-section fa-section-activity">
          <div className="fa-section-head"><h2 className="fa-section-title"><TrendingUp className="h-5 w-5"/>Analyse de l’activité</h2><span className="text-[10px] font-semibold text-[#102746]">12 derniers mois</span></div>
          <div className="fa-activity-content">
            <div className="h-[205px] min-w-0">
              {activityHistory.length > 1 ? <ResponsiveContainer width="100%" height="100%"><LineChart data={activityHistory} margin={{top:8,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" stroke="#e5edf8"/><XAxis dataKey="period" tick={{fontSize:10}} tickLine={false} axisLine={false}/><YAxis tick={{fontSize:10}} tickLine={false} axisLine={false} tickFormatter={(value:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:1}).format(value)} width={38}/><Tooltip formatter={(value)=>typeof value==="number"?formatFinancialValue(value,"FCFA",currencyLabel):"Non disponible"}/><Legend/><Line type="monotone" dataKey="ca" name="Chiffre d’affaires" stroke="#174B9B" strokeWidth={2.5} dot={{r:3}} connectNulls={false} isAnimationActive animationDuration={1100} animationEasing="ease-out"/><Line type="monotone" dataKey="ebe" name="EBE" stroke="#15966c" strokeWidth={2.5} dot={{r:3}} connectNulls={false} isAnimationActive animationDuration={1250} animationEasing="ease-out"/><Line type="monotone" dataKey="result" name="Résultat net" stroke="#163d91" strokeWidth={2.5} dot={{r:3}} connectNulls={false} isAnimationActive animationDuration={1400} animationEasing="ease-out"/></LineChart></ResponsiveContainer> : <div className="flex h-full flex-col items-center justify-center rounded-lg bg-[#f1f7ff] text-center"><BarChart3 className="h-8 w-8 text-[#174B9B]"/><p className="mt-2 text-sm font-bold text-[#102746]">Historique insuffisant</p><p className="mt-1 max-w-xs px-3 text-[10px] leading-4 text-slate-600">Deux périodes mensuelles comparables sont nécessaires pour afficher une évolution.</p></div>}
            </div>
            <aside className="fa-insight"><p className="flex items-center gap-2 text-[13px] font-bold"><Lightbulb className="h-4 w-4"/>À retenir</p><p className="mt-2">{activityHistory.length > 1 ? "L’activité évolue selon les périodes mensuelles disponibles." : "Une deuxième période mensuelle comparable permettra de mesurer l’évolution de l’activité."}</p></aside>
          </div>
        </section>
        <section className="fa-section fa-section-profitability">
          <div className="fa-section-head"><h2 className="fa-section-title"><CircleDollarSign className="h-5 w-5"/>Analyse de la rentabilité</h2><span className="text-[10px] font-semibold text-[#102746]">Détails</span></div>
          <div className="fa-profit-content">
            <div className="fa-profit-donut grid h-[116px] w-[116px] place-items-center rounded-full" style={donutStyle}><div className="grid h-[84px] w-[84px] place-items-center rounded-full bg-white text-center"><strong className="text-[19px] font-extrabold text-[#102746] tabular-nums"><AnimatedFinancialValue value={marginNetValue} unit={marginNet.unit} currencyLabel={currencyLabel}/></strong><span className="text-[10px] text-slate-500">Marge nette</span></div></div>
            <div className="fa-profit-rows">{profitabilityRows.map((id)=>{const item=analysis.indicators[id];return <div key={id} className="fa-profit-row"><span className="text-slate-600">{id==="IND011"?"ROA":id==="IND010"?"ROE":id==="IND005"?"Marge d’EBE":id==="IND008"?"Marge nette":"Marge commerciale"}</span><div className="flex flex-col items-end gap-1"><strong className="text-[#102746] tabular-nums"><AnimatedFinancialValue value={item.value} unit={item.unit} currencyLabel={currencyLabel}/></strong>{comparisonMarkup(id, item.value, item.unit)}</div></div>})}</div>
            <aside className="fa-appreciation"><p className="flex items-center gap-2 text-[13px] font-bold"><CheckCircle2 className="h-4 w-4"/>Appréciation</p><p className="mt-2">{marginNet.value===null?"La marge nette n’est pas calculable avec les données disponibles.":"La marge nette calculée est de "+formatFinancialValue(marginNet.value,marginNet.unit,currencyLabel)+". Son appréciation dépend du secteur et des périodes comparables."}</p></aside>
          </div>
        </section>
      </div>
      <div className="fa-analysis-grid">
        <section className="fa-section fa-section-balance">
          <div className="fa-section-head"><h2 className="fa-section-title"><Scale className="h-5 w-5"/>Équilibre financier</h2><span className="text-[10px] font-semibold text-[#102746]">Vue d’ensemble</span></div>
          <div className="fa-balance-content">
            {balanceIds.map((id)=>{const item=analysis.indicators[id];const value=typeof item.value==="number"?item.value:null;const width=value===null?0:Math.max(4,Math.round(Math.abs(value)/balanceMax*100));const state=financialStatus(id,value);const stateClass=value===null?"bg-slate-100 text-slate-600":state==="À surveiller"?"bg-amber-100 text-amber-900":"bg-emerald-100 text-emerald-800";return <article key={id} className="fa-balance-item"><p className="text-[12px] font-bold text-[#102746]">{id==="IND013"?"FRNG":id==="IND016"?"BFR":"Trésorerie nette"}</p><p className="fa-balance-value tabular-nums"><AnimatedFinancialValue value={item.value} unit={item.unit} currencyLabel={currencyLabel}/></p><div className="mb-1">{comparisonMarkup(id, value, item.unit)}</div><span className={"inline-flex rounded-full px-2 py-1 text-[10px] font-bold "+stateClass}>{state}</span><div className="fa-balance-track"><div className="fa-balance-fill" style={{width:width+"%"}}/></div></article>})}
            <aside className="fa-insight fa-balance-aside"><p className="flex items-center gap-2 text-[12px] font-bold"><Info className="h-4 w-4"/>À retenir</p><p>Le FRNG, le BFR et la trésorerie nette doivent être interprétés ensemble. Une trésorerie positive ne suffit pas à elle seule : il faut vérifier que les ressources stables couvrent les besoins du cycle d’exploitation.</p></aside>
          </div>
        </section>
        <section className="fa-section fa-section-diagnostic">
          <div className="fa-section-head"><h2 className="fa-section-title"><AlertTriangle className="h-5 w-5 text-[#ff7373]"/>Diagnostic financier</h2><span className="text-[10px] font-semibold text-[#102746]">Points clés</span></div>
          <div className="fa-diagnostic">
            <div className="fa-diagnostic-row"><CheckCircle2 className="h-4 w-4 text-emerald-600"/><strong className="text-[#102746]">Points forts</strong><p className="text-slate-600">{strongItems.length?strongItems.map((item)=>item.message).join(" "):"Aucun point fort particulier n’a été identifié."}</p></div>
            <div className="fa-diagnostic-row"><AlertTriangle className="h-4 w-4 text-amber-500"/><strong className="text-[#102746]">Points d’attention</strong><p className="text-slate-600">{attentionItems.length?attentionItems.map((item)=>item.message).join(" "):"Aucun point d’attention prioritaire n’a été détecté."}</p></div>
            <div className="fa-diagnostic-row"><Info className="h-4 w-4 text-blue-600"/><strong className="text-[#102746]">À vérifier <span className="ml-1 rounded-full bg-blue-100 px-2 py-0.5 text-[9px] text-blue-800">{toVerifyCount}</span></strong><p className="text-slate-600">{toVerifyCount>0?toVerifyCount+" indicateur(s) demandent une vérification.":"Aucun indicateur n’est signalé à vérifier."}</p></div>
            {recommendation&&<p className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-[11px] leading-4 text-[#123d7a]"><strong>Recommandation :</strong> {recommendation}</p>}
          </div>
        </section>
      </div>
      <div className="fa-bottom-grid">
        <section className="fa-section">
          <div className="fa-section-head"><h2 className="fa-section-title"><ShieldCheck className="h-5 w-5"/>Fiabilité des données</h2></div>
          <div className="fa-reliability-row">
            <div className="fa-reliability-cell fa-animate-in" style={{animationDelay:"0ms"}}><p className="text-[10px] text-slate-500">Indicateurs calculés</p><p className="mt-1 text-[18px] font-extrabold text-emerald-700"><AnimatedCount value={availableCount}/><span className="text-[10px] text-slate-500"> / 30</span></p></div>
            <div className="fa-reliability-cell fa-animate-in" style={{animationDelay:"70ms"}}><p className="text-[10px] text-slate-500">À vérifier</p><p className="mt-1 text-[18px] font-extrabold text-amber-700"><AnimatedCount value={toVerifyCount}/></p></div>
            <div className="fa-reliability-cell fa-animate-in" style={{animationDelay:"140ms"}}><p className="text-[10px] text-slate-500">Non calculables</p><p className="mt-1 text-[18px] font-extrabold text-slate-700"><AnimatedCount value={unavailableCount}/></p></div>
            <div className="fa-reliability-cell fa-animate-in" style={{animationDelay:"210ms"}}><p className="text-[10px] text-slate-500">Anomalies</p><p className="mt-1 text-[18px] font-extrabold text-red-700"><AnimatedCount value={anomalyCount}/></p></div>
            <div className="fa-reliability-cell fa-animate-in" style={{animationDelay:"280ms"}}><p className="text-[10px] text-slate-500">Statut de la balance</p><p className="mt-1 text-[11px] font-bold text-[#102746]">{analysis.isUnvalidatedPreview?"Analysée":"Validée"}</p></div>
            <div className="fa-reliability-cell fa-animate-in flex items-center gap-2 border-r-0" style={{animationDelay:"350ms"}}><CheckCircle2 className={analysis.ready&&anomalyCount===0?"h-6 w-6 shrink-0 text-emerald-600":"h-6 w-6 shrink-0 text-amber-600"}/><p className="text-[11px] font-semibold leading-4 text-[#102746]">{reliabilityText}</p></div>
          </div>
        </section>
      </div>
    </div>
  );
}
