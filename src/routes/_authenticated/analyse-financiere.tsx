import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, BarChart3, Download, RefreshCw, Upload, TrendingUp, Wallet, ShieldCheck } from "lucide-react";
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
  if (value === null) return "—";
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

  const priorityItems = [
    ...analysis.diagnostics.map((item) => ({ ...item, kind: "Diagnostic" })),
    ...analysis.alerts.map((item) => ({ ...item, kind: "Alerte", recommendation: "" })),
  ].sort((a, b) => ({ info: 1, attention: 2, critique: 3 }[b.severity] - { info: 1, attention: 2, critique: 3 }[a.severity])).slice(0, 5);

  const executiveCards = [
    { id: "V310", label: "Chiffre d’affaires", description: "Activité réalisée sur la période.", value: analysis.variables.V310 ?? null, unit: "FCFA", status: typeof analysis.variables.V310 === "number" ? "calcule" : "non_calculable" },
    { id: "V321", label: "Valeur ajoutée", description: "Richesse créée par l’entreprise.", value: analysis.variables.V321 ?? null, unit: "FCFA", status: typeof analysis.variables.V321 === "number" ? "calcule" : "non_calculable" },
    { id: "V323", label: "EBE", description: "Performance opérationnelle avant amortissements.", value: analysis.variables.V323 ?? null, unit: "FCFA", status: typeof analysis.variables.V323 === "number" ? "calcule" : "non_calculable" },
    { id: "V342", label: "Résultat net", description: "Bénéfice ou perte de la période.", value: analysis.variables.V342 ?? null, unit: "FCFA", status: typeof analysis.variables.V342 === "number" ? "calcule" : "non_calculable" },
    { id: "V401", label: "CAF", description: "Ressources internes générées.", value: analysis.variables.V401 ?? null, unit: "FCFA", status: typeof analysis.variables.V401 === "number" ? "calcule" : "non_calculable" },
    { id: "IND013", label: "FRNG", description: "Marge de financement stable.", value: analysis.indicators.IND013.value, unit: analysis.indicators.IND013.unit, status: analysis.indicators.IND013.status },
    { id: "IND016", label: "BFR global", description: "Besoin de financement du cycle.", value: analysis.indicators.IND016.value, unit: analysis.indicators.IND016.unit, status: analysis.indicators.IND016.status },
    { id: "IND017", label: "Trésorerie nette", description: "Position nette à la clôture.", value: analysis.indicators.IND017.value, unit: analysis.indicators.IND017.unit, status: analysis.indicators.IND017.status },
  ];

  const profitabilityIndicators: IndicatorId[] = ["IND003", "IND004", "IND005", "IND006", "IND008", "IND010", "IND011"];
  const structureIndicators: IndicatorId[] = ["IND013", "IND014", "IND015", "IND016", "IND017", "IND018", "IND019", "IND020", "IND021", "IND022"];
  const activityHistory = analysis.history.slice(-6).map((point) => ({
    period: formatDate(point.periodEnd),
    ca: point.variables.V310 ?? null,
    ebe: point.variables.V323 ?? null,
    result: point.variables.V342 ?? null,
    status: point.status === "analyse" ? "Prévisualisation" : "Validée",
  }));
  const calculatedCount = Object.values(analysis.indicators).filter((item) => item.value !== null && item.status === "calcule").length;
  const toVerifyCount = Object.values(analysis.indicators).filter((item) => item.status === "a_verifier").length;
  const unavailableCount = Object.values(analysis.indicators).filter((item) => item.status === "non_calculable").length;
  const controlIssues = analysis.controls.filter((item) => item.status !== "ok" && item.status !== "non_applicable");
  const statusTone = (status: string) => status === "calcule" || status === "ok"
    ? "border-emerald-500/25 bg-emerald-500/5 text-emerald-700"
    : status === "a_verifier" || status === "ecart"
      ? "border-amber-500/30 bg-amber-500/5 text-amber-700"
      : "border-muted bg-muted/40 text-muted-foreground";
  const statusText = (status: string) => status === "calcule" ? "Calculé" : status === "a_verifier" ? "À vérifier" : status === "non_calculable" ? "Donnée manquante" : statusLabel(status);
  const renderIndicatorCards = (ids: IndicatorId[]) => ids.map((id) => {
    const item = analysis.indicators[id];
    return (
      <article key={id} className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-sm font-semibold text-navy">{getFinancialIndicatorName(id)}</p>
          <span className={`rounded-full border px-2 py-1 text-[10px] font-medium ${statusTone(item.status)}`}>{statusText(item.status)}</span>
        </div>
        <p className="mt-3 text-xl font-bold tabular-nums text-navy">{formatFinancialValue(item.value, item.unit, currencyLabel)}</p>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{item.explanation}</p>
      </article>
    );
  });



  const marginNet = analysis.indicators.IND008;
  const marginNetValue = typeof marginNet.value === "number" ? Math.max(0, Math.min(100, marginNet.value)) : null;
  const balanceCards: IndicatorId[] = ["IND013", "IND016", "IND017"];
  const availableCount = calculatedCount;
  const anomalyCount = analysis.controls.filter((item) => item.status === "ecart").length;
  const profitabilityRows: IndicatorId[] = ["IND003", "IND004", "IND005", "IND008", "IND010"];
  const strongItems = priorityItems.filter((item) => item.severity === "info").slice(0, 2);
  const attentionItems = priorityItems.filter((item) => item.severity === "attention" || item.severity === "critique").slice(0, 3);
  const headlineInsight = activityHistory.length > 1
    ? "L’évolution est calculée à partir des périodes mensuelles réellement disponibles."
    : "Une deuxième période mensuelle comparable est nécessaire pour mesurer l’évolution. Aucun chiffre n’est extrapolé.";
  const donutStyle = marginNetValue === null
    ? { background: "conic-gradient(#dbeafe 0 100%)" }
    : { background: "conic-gradient(#1769d2 " + marginNetValue + "%, #dbeafe " + marginNetValue + "% 100%)" };

  return (
    <div className="fisfin-analysis space-y-4">
      <style>{'@media print{@page{size:A4 landscape;margin:8mm}html,body{background:#fff!important}.fisfin-analysis{color:#102b59!important;font-size:9pt!important}.fisfin-analysis .print-hidden{display:none!important}.fisfin-analysis .analysis-card{break-inside:avoid;box-shadow:none!important}.fisfin-analysis details:not([open])>*:not(summary){display:block!important}.fisfin-analysis .analysis-grid{grid-template-columns:1.35fr 1fr!important}.fisfin-analysis .kpi-grid{grid-template-columns:repeat(8,minmax(0,1fr))!important}.fisfin-analysis .reliability-grid{grid-template-columns:repeat(6,minmax(0,1fr))!important}.fisfin-analysis section{break-inside:avoid}.fisfin-analysis table{font-size:8pt!important}}'}</style>
      <header className="flex flex-col gap-3 rounded-xl border border-blue-100 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3"><div className="rounded-xl bg-[#0b3479] p-3 text-white"><BarChart3 className="h-7 w-7"/></div><div><h1 className="text-2xl font-extrabold tracking-tight text-[#102b59]">Analyse financière</h1><p className="mt-1 max-w-xl text-sm text-slate-600">Comprendre les chiffres, identifier les enjeux et prendre les bonnes décisions.</p></div></div>
        <div className="flex flex-wrap items-center gap-2 text-xs"><div className="rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2"><p className="font-bold text-[#102b59]">{ws.activeCompany.name}</p><p className="text-slate-500">Exercice {ws.activeFiscalYear.label}</p></div><div className="rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2"><p className="font-semibold text-[#102b59]">{formatDate(analysis.periodEnd)}</p><p className="text-slate-500">Période analysée</p></div><span className={analysis.isUnvalidatedPreview ? "rounded-full bg-amber-100 px-3 py-2 font-semibold text-amber-800" : "rounded-full bg-emerald-100 px-3 py-2 font-semibold text-emerald-800"}>{analysis.isUnvalidatedPreview ? "Prévisualisation non validée" : "Analyse validée"}</span></div>
      </header>
      <div className="print-hidden flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}><RefreshCw className="mr-2 h-4 w-4"/>Actualiser les données</Button><Button type="button" onClick={exportFinancialPdf} className="bg-blue-700 text-white hover:bg-blue-800"><Download className="mr-2 h-4 w-4"/>Exporter en PDF</Button></div>
      {analysis.isUnvalidatedPreview && <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs leading-5 text-amber-950"><strong>Prévisualisation non validée.</strong> Les montants proviennent d’une balance analysée et ne remplacent pas la référence comptable officielle.</div>}
      {!analysis.ready && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"/><div><h2 className="font-bold text-[#102b59]">Analyse partielle</h2><p className="mt-1 text-sm text-slate-700">Certaines données ou confirmations sont nécessaires. Les indicateurs concernés restent indisponibles plutôt que d’être estimés.</p>{analysis.issues.slice(0,3).map((issue,index)=><p key={index} className="mt-1 text-xs text-slate-600">{issue}</p>)}<Button asChild variant="outline" size="sm" className="print-hidden mt-3"><Link to="/imports">Vérifier la balance</Link></Button></div></div></div>}
      <section className="analysis-card overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 bg-gradient-to-r from-[#0b3479] to-[#dceaff] px-4 py-2.5"><h2 className="flex items-center gap-2 font-bold text-white"><ShieldCheck className="h-5 w-5"/>Synthèse financière</h2><span className="text-xs font-medium text-[#102b59]">8 indicateurs clés pour évaluer la santé financière</span></div>
        <div className="kpi-grid grid grid-cols-2 gap-2 p-2 sm:grid-cols-4 2xl:grid-cols-8">{executiveCards.map((card)=><article key={card.id} className="min-w-0 border-r border-blue-100 px-2 py-2 last:border-0"><div className="flex min-h-8 items-start justify-between gap-1"><p className="text-xs font-semibold text-slate-600">{card.label}</p><span className={"shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold "+statusTone(card.status)}>{statusText(card.status)}</span></div><p className="mt-2 break-words text-base font-extrabold tracking-tight text-[#102b59]">{formatFinancialValue(card.value,card.unit,currencyLabel)}</p><p className="mt-1 text-[10px] leading-4 text-slate-500">{card.description}</p></article>)}</div>
      </section>
      <div className="analysis-grid grid gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,1fr)]">
        <section className="analysis-card overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm"><div className="flex items-center justify-between gap-2 bg-gradient-to-r from-[#0b3479] to-[#8db5eb] px-4 py-2.5 text-white"><h2 className="flex items-center gap-2 font-bold"><TrendingUp className="h-5 w-5"/>Analyse de l’activité</h2><span className="text-xs">Historique disponible</span></div><div className="grid gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_155px]"><div className="min-h-[220px]">{activityHistory.length>1?<div className="h-[220px]"><ResponsiveContainer width="100%" height="100%"><LineChart data={activityHistory} margin={{top:8,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" stroke="#e5edf8"/><XAxis dataKey="period" tick={{fontSize:10}} tickLine={false} axisLine={false}/><YAxis tick={{fontSize:10}} tickLine={false} axisLine={false} tickFormatter={(value:number)=>new Intl.NumberFormat("fr-FR",{notation:"compact",maximumFractionDigits:1}).format(value)} width={38}/><Tooltip formatter={(value)=>typeof value==="number"?formatFinancialValue(value,"FCFA",currencyLabel):"—"}/><Legend/><Line type="monotone" dataKey="ca" name="Chiffre d’affaires" stroke="#1769d2" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/><Line type="monotone" dataKey="ebe" name="EBE" stroke="#15966c" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/><Line type="monotone" dataKey="result" name="Résultat net" stroke="#163d91" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/></LineChart></ResponsiveContainer></div>:<div className="flex h-[220px] flex-col items-center justify-center rounded-lg bg-blue-50/70 px-4 text-center"><BarChart3 className="h-8 w-8 text-blue-700"/><p className="mt-2 font-bold text-[#102b59]">Historique insuffisant</p><p className="mt-1 max-w-sm text-xs leading-5 text-slate-600">Deux périodes mensuelles comparables sont nécessaires pour afficher une évolution. Aucun historique fictif n’est ajouté.</p></div>}</div><aside className="flex flex-col justify-center rounded-lg bg-blue-50 p-3"><p className="flex items-center gap-2 text-sm font-bold text-[#16478d]"><span className="text-lg">✦</span>À retenir</p><p className="mt-2 text-xs leading-5 text-slate-700">{headlineInsight}</p>{analysis.comparisonPeriodEnd&&<p className="mt-2 text-[10px] text-slate-500">Comparaison avec le {formatDate(analysis.comparisonPeriodEnd)}.</p>}</aside></div></section>
        <section className="analysis-card overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm"><div className="bg-gradient-to-r from-[#0b3479] to-[#8db5eb] px-4 py-2.5 text-white"><h2 className="flex items-center gap-2 font-bold"><Wallet className="h-5 w-5"/>Analyse de la rentabilité</h2></div><div className="grid gap-3 p-3 sm:grid-cols-[118px_minmax(0,1fr)]"><div className="flex items-center justify-center"><div className="grid h-[112px] w-[112px] place-items-center rounded-full" style={donutStyle}><div className="grid h-[82px] w-[82px] place-items-center rounded-full bg-white text-center"><strong className="text-lg text-[#102b59]">{marginNetValue===null?"—":formatFinancialValue(marginNet.value,marginNet.unit,currencyLabel)}</strong><span className="text-[10px] text-slate-500">Marge nette</span></div></div></div><div className="space-y-1.5">{profitabilityRows.map((id)=>{const item=analysis.indicators[id];return <div key={id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 text-xs last:border-0"><span className="text-slate-600">{getFinancialIndicatorName(id)}</span><strong className="text-[#102b59]">{formatFinancialValue(item.value,item.unit,currencyLabel)}</strong></div>})}</div></div><div className="mx-3 mb-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900"><strong className="flex items-center gap-1"><ShieldCheck className="h-4 w-4"/>Appréciation</strong><p className="mt-1 leading-5">{marginNet.value===null?"La marge nette ne peut pas être appréciée avec les données actuellement disponibles.":"La marge nette calculée est de "+formatFinancialValue(marginNet.value,marginNet.unit,currencyLabel)+". Son appréciation doit tenir compte du secteur et des périodes comparables."}</p></div></section>
      </div>
      <div className="analysis-grid grid gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,1fr)]">
        <section className="analysis-card overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm"><div className="bg-gradient-to-r from-[#0b3479] to-[#8db5eb] px-4 py-2.5 text-white"><h2 className="flex items-center gap-2 font-bold"><Wallet className="h-5 w-5"/>Équilibre financier</h2></div><div className="grid gap-2 p-3 sm:grid-cols-3">{balanceCards.map((id)=>{const item=analysis.indicators[id];return <article key={id} className="border-r border-blue-100 px-2 py-2 last:border-0"><p className="text-xs font-bold text-[#102b59]">{getFinancialIndicatorName(id)}</p><p className="mt-2 text-lg font-extrabold text-[#102b59]">{formatFinancialValue(item.value,item.unit,currencyLabel)}</p><span className={"mt-1 inline-flex rounded-full px-2 py-0.5 text-[9px] font-semibold "+statusTone(item.status)}>{statusText(item.status)}</span><p className="mt-2 text-[10px] leading-4 text-slate-500">{item.explanation}</p></article>})}</div><div className="mx-3 mb-3 rounded-lg bg-blue-50 p-3 text-xs leading-5 text-[#173d75]">Lecture : le FRNG, le BFR et la trésorerie nette doivent être interprétés ensemble. Les indicateurs indisponibles ne sont pas estimés.</div></section>
        <section className="analysis-card overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm"><div className="flex items-center justify-between gap-2 bg-gradient-to-r from-[#0b3479] to-[#8db5eb] px-4 py-2.5 text-white"><h2 className="flex items-center gap-2 font-bold"><AlertTriangle className="h-5 w-5"/>Diagnostic financier</h2><a href="#indicateurs-detail" className="print-hidden text-xs font-semibold underline underline-offset-2">Voir les détails ↓</a></div><div className="space-y-2 p-3"><div className="flex items-start gap-2 text-xs"><span className="font-bold text-emerald-600">●</span><div><strong className="text-[#102b59]">Points forts</strong><p className="text-slate-600">{strongItems.length?strongItems.map((item)=>item.message).join(" "):"Aucun point fort particulier n’a été identifié par les contrôles disponibles."}</p></div></div><div className="flex items-start gap-2 text-xs"><span className="font-bold text-amber-600">●</span><div><strong className="text-[#102b59]">Points d’attention</strong><p className="text-slate-600">{attentionItems.length?attentionItems.map((item)=>item.message).join(" "):"Aucun point d’attention prioritaire n’a été détecté."}</p></div></div><div className="flex items-start gap-2 text-xs"><span className="font-bold text-blue-600">●</span><div><strong className="text-[#102b59]">À vérifier</strong><p className="text-slate-600">{toVerifyCount>0?toVerifyCount+" indicateur(s) demandent une vérification avant toute conclusion.":"Aucun indicateur n’est actuellement signalé à vérifier."}</p></div></div>{priorityItems.find((item)=>item.recommendation)&&<p className="rounded-lg bg-blue-50 p-2.5 text-xs leading-5 text-[#173d75]"><strong>Recommandation :</strong> {priorityItems.find((item)=>item.recommendation)?.recommendation}</p>}</div></section>
      </div>
      <section className="analysis-card overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm"><div className="bg-gradient-to-r from-[#0b3479] to-[#dceaff] px-4 py-2.5"><h2 className="flex items-center gap-2 font-bold text-[#102b59]"><ShieldCheck className="h-5 w-5"/>Fiabilité des données</h2></div><div className="reliability-grid grid grid-cols-2 divide-x divide-blue-100 p-2 sm:grid-cols-3 xl:grid-cols-6"><div className="px-3 py-2"><p className="text-[10px] text-slate-500">Indicateurs calculés</p><p className="mt-1 text-xl font-extrabold text-emerald-700">{availableCount}<span className="text-xs text-slate-500"> / 30</span></p></div><div className="px-3 py-2"><p className="text-[10px] text-slate-500">À vérifier</p><p className="mt-1 text-xl font-extrabold text-amber-700">{toVerifyCount}</p></div><div className="px-3 py-2"><p className="text-[10px] text-slate-500">Non calculables</p><p className="mt-1 text-xl font-extrabold text-slate-700">{unavailableCount}</p></div><div className="px-3 py-2"><p className="text-[10px] text-slate-500">Anomalies</p><p className="mt-1 text-xl font-extrabold text-red-700">{anomalyCount}</p></div><div className="px-3 py-2"><p className="text-[10px] text-slate-500">Statut de la balance</p><p className="mt-1 text-xs font-bold text-[#102b59]">{analysis.isUnvalidatedPreview?"Analysée":"Validée"}</p><p className="text-[10px] text-slate-500">Version {analysis.version}</p></div><div className="px-3 py-2"><p className="text-[10px] text-slate-500">Source</p><p className="mt-1 break-words text-[10px] font-semibold text-[#102b59]">{analysis.importName}</p><p className="text-[10px] text-slate-500">{analysis.ready?"Données exploitables":"Analyse partielle"}</p></div></div><div className="border-t border-blue-100 p-3"><h3 className="text-xs font-bold text-[#102b59]">Contrôles de cohérence et réserves</h3>{controlIssues.length>0?<ul className="mt-2 grid gap-2 sm:grid-cols-2">{controlIssues.slice(0,6).map((control)=><li key={control.id} className="rounded-lg bg-slate-50 p-2.5 text-[10px] leading-4"><strong className="text-[#102b59]">{control.name} :</strong> <span className="text-slate-600">{control.message}</span></li>)}</ul>:<p className="mt-1 text-[10px] text-slate-600">Aucun écart signalé par les contrôles exécutés.</p>}{analysis.issues.length>0&&<ul className="mt-2 list-disc space-y-1 pl-4 text-[10px] leading-4 text-slate-600">{analysis.issues.slice(0,4).map((issue,index)=><li key={index}>{issue}</li>)}</ul>}</div></section>
      <section id="indicateurs-detail" className="space-y-2"><div><h2 className="text-base font-bold text-[#102b59]">Indicateurs détaillés</h2><p className="text-xs text-slate-500">Les indicateurs du moteur FISFIN, regroupés par thème. Développez un groupe pour consulter valeur, statut et explication.</p></div><div className="space-y-2">{[{title:"Croissance",ids:["IND001","IND002"] as IndicatorId[]},{title:"Rentabilité et marges",ids:profitabilityIndicators},{title:"Structure et liquidité",ids:structureIndicators},{title:"Cycle d’exploitation",ids:["IND023","IND024","IND025","IND026","IND027","IND028","IND029","IND030"] as IndicatorId[]}].map((group)=>{const count=group.ids.filter((id)=>analysis.indicators[id]?.value!==null&&analysis.indicators[id]?.status==="calcule").length;return <details key={group.title} className="analysis-card rounded-lg border border-blue-100 bg-white shadow-sm"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-3"><span className="text-xs font-bold text-[#102b59]">{group.title}</span><span className="text-[10px] font-semibold text-blue-700">{count}/{group.ids.length} calculés</span></summary><div className="overflow-x-auto border-t border-blue-100"><table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-blue-50 text-[10px] text-slate-600"><tr><th className="p-2.5">Indicateur</th><th className="p-2.5">Valeur</th><th className="p-2.5">Statut</th><th className="p-2.5">Explication</th></tr></thead><tbody>{group.ids.map((id)=>{const item=analysis.indicators[id];return <tr key={id} className="border-t align-top"><td className="p-2.5 font-medium text-[#102b59]">{getFinancialIndicatorName(id)}</td><td className="p-2.5">{formatFinancialValue(item?.value??null,item?.unit??"FCFA",currencyLabel)}</td><td className="p-2.5">{statusText(item?.status??"non_calculable")}</td><td className="max-w-sm p-2.5 text-[10px] leading-4 text-slate-600">{item?.explanation??"Donnée indisponible."}</td></tr>})}</tbody></table></div></details>})}</div></section>
      {analysis.history.length>0&&<section className="analysis-card overflow-hidden rounded-lg border border-blue-100 bg-white shadow-sm"><div className="border-b border-blue-100 p-3"><h2 className="text-sm font-bold text-[#102b59]">Historique des périodes analysées</h2><p className="mt-1 text-[10px] text-slate-500">Balances mensuelles disponibles pour comparaison.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-blue-50 text-[10px] text-slate-600"><tr><th className="p-2.5">Période</th><th className="p-2.5">Statut</th><th className="p-2.5">CA</th><th className="p-2.5">Résultat net</th><th className="p-2.5">FRNG</th><th className="p-2.5">BFR</th><th className="p-2.5">Trésorerie nette</th></tr></thead><tbody>{analysis.history.slice(-6).reverse().map((point)=><tr key={point.periodEnd} className="border-t"><td className="p-2.5">{formatDate(point.periodEnd)}</td><td className="p-2.5">{point.status==="analyse"?"Prévisualisation":"Validée"}</td><td className="p-2.5">{formatFinancialValue(point.variables.V310??null,"FCFA",currencyLabel)}</td><td className="p-2.5">{formatFinancialValue(point.variables.V342??null,"FCFA",currencyLabel)}</td><td className="p-2.5">{formatFinancialValue(point.indicators.IND013.value,"FCFA",currencyLabel)}</td><td className="p-2.5">{formatFinancialValue(point.indicators.IND016.value,"FCFA",currencyLabel)}</td><td className="p-2.5">{formatFinancialValue(point.indicators.IND017.value,"FCFA",currencyLabel)}</td></tr>)}</tbody></table></div></section>}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 pt-3 text-[10px] text-slate-500"><p>Source : {analysis.importName} · Version {analysis.version} · {analysis.periodStart} au {analysis.periodEnd}. Les données absentes ne sont jamais estimées artificiellement.</p><Button asChild variant="outline" size="sm" className="print-hidden"><Link to="/tableau-de-bord">Retour au tableau de bord</Link></Button></footer>
    </div>
  );
}
