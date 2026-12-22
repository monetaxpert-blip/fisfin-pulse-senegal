import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, BarChart3, CalendarClock, CheckCircle2, Download, Printer, RefreshCw, ShieldAlert, Upload } from "lucide-react";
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
import { buildDynamicAnalysis, buildHorizontalAnalysis, buildVerticalAnalysis, findComparableHistoryPoint, getPeriodDurationMonths } from "@/lib/accounting/financial-analysis-methods";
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

const performanceCards: Array<{ id: "V310" | "V321" | "V323" | "V327" | "V342" | "V401"; label: string; description: string }> = [
  { id: "V310", label: "Chiffre d’affaires", description: "Activité commerciale et production vendue sur le mois." },
  { id: "V321", label: "Valeur ajoutée", description: "Richesse créée par l’entreprise." },
  { id: "V323", label: "Excédent brut d’exploitation", description: "Performance opérationnelle avant amortissements." },
  { id: "V327", label: "Résultat d’exploitation", description: "Résultat issu de l’activité opérationnelle." },
  { id: "V342", label: "Résultat net", description: "Résultat de la période après les charges et produits." },
  { id: "V401", label: "Capacité d’autofinancement", description: "Ressource interne générée par l’activité." },
];

const indicatorCards: Array<{ id: keyof FinancialIndicatorSet; label: string; description: string }> = [
  { id: "IND008", label: "Taux de marge nette", description: "Résultat net rapporté au chiffre d’affaires" },
  { id: "IND010", label: "Taux de rentabilité financière", description: "Résultat net / capitaux propres" },
  { id: "IND012", label: "Autonomie financière", description: "Capitaux propres / total passif" },
  { id: "IND013", label: "Fonds de roulement net global", description: "Ressources stables − emplois stables" },
  { id: "IND016", label: "Besoin en fonds de roulement global", description: "Besoin en fonds de roulement d'exploitation + besoin en fonds de roulement hors activités ordinaires" },
  { id: "IND017", label: "Trésorerie nette", description: "Trésorerie-actif − trésorerie-passif" },
  { id: "IND018", label: "Liquidité générale", description: "(Actif circulant + trésorerie-actif) / (passif circulant + trésorerie-passif)" },
  { id: "IND021", label: "Ratio d'endettement financier", description: "Dettes financières / capitaux propres" },
];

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
  const monthlyChartData = useMemo(() => {
    const history = (analysis?.history ?? []).slice().sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
    const points: Array<{ period: string; revenue: number | null; ebitda: number | null; netIncome: number | null; frng: number | null; bfr: number | null; netCash: number | null }> = [];
    for (let index = 0; index < history.length; index += 1) {
      const point = history[index]!;
      if (index > 0) {
        const previous = new Date(history[index - 1]!.periodEnd + "T00:00:00.000Z");
        const current = new Date(point.periodEnd + "T00:00:00.000Z");
        let cursor = Date.UTC(previous.getUTCFullYear(), previous.getUTCMonth() + 1, 1);
        const end = Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), 1);
        while (cursor < end) {
          const missingMonth = new Date(cursor);
          points.push({
            period: missingMonth.toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" }),
            revenue: null, ebitda: null, netIncome: null, frng: null, bfr: null, netCash: null,
          });
          cursor = Date.UTC(missingMonth.getUTCFullYear(), missingMonth.getUTCMonth() + 1, 1);
        }
      }
      points.push({
        period: new Date(point.periodEnd + "T00:00:00.000Z").toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" }),
        revenue: point.variables["V310"] ?? null,
        ebitda: point.variables["V323"] ?? null,
        netIncome: point.variables["V342"] ?? null,
        frng: point.indicators.IND013.value,
        bfr: point.indicators.IND016.value,
        netCash: point.indicators.IND017.value,
      });
    }
    return points;
  }, [analysis?.history]);

  async function exportFinancialWorkbook() {
    if (!analysis || !ws.activeCompany) return;
    const XLSX = await import("xlsx");
    const workbook = XLSX.utils.book_new();
    const generatedAt = new Date().toLocaleString("fr-FR");
    const safeRows = (rows: unknown[][]) => rows.map((row) => row.map(sanitizeSpreadsheetCell));
    const overview = safeRows([
      ["Rapport financier FISFIN"],
      ["Entreprise", ws.activeCompany.name],
      ["Devise", currencyLabel],
      ["Exercice", ws.activeFiscalYear?.label ?? ""],
      ["Fichier source", analysis.importName],
      ["Version de la balance", analysis.version],
      ["Période", analysis.periodStart + " au " + analysis.periodEnd],
      ["Statut de la source", analysis.isUnvalidatedPreview ? "Analyse enregistrée, non validée (prévisualisation)" : "Balance validée le " + (analysis.validatedAt ? new Date(analysis.validatedAt).toLocaleString("fr-FR") : "date indisponible")],
      ["Généré le", generatedAt],
      ["Version du moteur", FINANCIAL_ENGINE_VERSION],
      ["Réserve", "Les résultats sont limités aux données disponibles et aux contrôles documentés."],
    ]);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(overview), "Synthèse");

    const indicatorRows = safeRows([
      ["Code", "Indicateur financier", "Valeur", "Unité", "Statut", "Formule de calcul", "Explication"],
      ...Object.entries(analysis.indicators).map(([id, item]) => [
        id,
        getFinancialIndicatorName(id as IndicatorId),
        item.value,
        item.unit === "FCFA" ? currencyLabel : item.unit,
        statusLabel(item.status),
        getReadableFinancialFormula(id as IndicatorId),
        item.explanation,
      ]),
    ]);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(indicatorRows), "Indicateurs");

    const variableRows = safeRows([
      ["Poste financier", "Code de référence", `Valeur (${currencyLabel})`, "Référentiel"],
      ...Object.entries(analysis.variables)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, value]) => [getFinancialVariableName(id), id, value, "SYSCOHADA / FISFIN V1"]),
    ]);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(variableRows), "Variables");

    const diagnosticRows = safeRows([
      ["Diagnostic", "Sévérité", "Message", "Recommandation"],
      ...analysis.diagnostics.map((item) => [item.name, severityLabel(item.severity), item.message, "recommendation" in item ? item.recommendation : ""]),
    ]);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(diagnosticRows), "Diagnostics");

    const alertRows = safeRows([
      ["Alerte", "Sévérité", "Message", "Recommandation"],
      ...analysis.alerts.map((item) => [item.name, severityLabel(item.severity), item.message, "recommendation" in item ? item.recommendation : ""]),
    ]);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(alertRows), "Alertes");

    const controlRows = safeRows([
      ["Contrôle de cohérence", "Statut", "Sévérité", "Message"],
      ...analysis.controls.map((item) => [item.name, statusLabel(item.status), severityLabel(item.severity), item.message]),
    ]);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(controlRows), "Contrôles");

    const historyRows = safeRows([
      [
        "Période",
        "Fichier",
        "Version",
        "Statut",
        `Chiffre d'affaires (${currencyLabel})`,
        `Résultat net (${currencyLabel})`,
        `Fonds de roulement net global (${currencyLabel})`,
        `Besoin en fonds de roulement global (${currencyLabel})`,
        `Trésorerie nette (${currencyLabel})`,
      ],
      ...analysis.history.map((point) => [
        point.periodEnd,
        point.importName,
        point.version,
        point.status === "analyse" ? "Prévisualisation non validée" : "Validée",
        point.variables["V310"] ?? null,
        point.variables["V342"] ?? null,
        point.indicators.IND013.value,
        point.indicators.IND016.value,
        point.indicators.IND017.value,
      ]),
    ]);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(historyRows), "Historique");

    const safeCompany = ws.activeCompany.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "entreprise";
    XLSX.writeFile(workbook, `FISFIN_${safeCompany}_${analysis.periodEnd}.xlsx`);
  }

  function printFinancialReport() {
    window.print();
  }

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
    void loadAnalysis();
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

  const previousComparable = findComparableHistoryPoint(analysis.history, analysis, 1);
  const previous2Comparable = findComparableHistoryPoint(analysis.history, analysis, 2);
  const horizontalRows = buildHorizontalAnalysis(analysis, previousComparable);
  const verticalRows = buildVerticalAnalysis(analysis);
  const dynamicRows = buildDynamicAnalysis(analysis, previousComparable, previous2Comparable);

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          body { background: #fff !important; }
          .fisfin-sidebar-rail, .fisfin-topbar, .print-hidden { display: none !important; }
          .fisfin-main { padding: 0 !important; }
          .rounded-xl, .rounded-lg { break-inside: avoid; }
        }
      `}</style>
      <PageHeader title="Analyse financière" subtitle={ws.activeCompany.name + " · Exercice " + ws.activeFiscalYear.label} />
      <div className="print-hidden flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={exportFinancialWorkbook}><Download className="mr-2 h-4 w-4" />Exporter Excel</Button>
        <Button type="button" variant="outline" onClick={printFinancialReport}><Printer className="mr-2 h-4 w-4" />Imprimer / PDF</Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Source : {analysis.importName} · Version {analysis.version}</p>
          <p className="mt-1 text-xs text-muted-foreground">Période {analysis.periodStart} → {analysis.periodEnd} · {analysis.isUnvalidatedPreview ? "Statut : analyse non validée" : `Validée le ${analysis.validatedAt ? new Date(analysis.validatedAt).toLocaleString("fr-FR") : "date indisponible"}`}</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => setReload((value) => value + 1)}><RefreshCw className="mr-2 h-4 w-4" />Actualiser</Button>
      </div>

      {analysis.isUnvalidatedPreview && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
          Prévisualisation financière de la balance analysée, non encore validée. {analysis.isRecalculatedPreview ? `Les calculs ont été recalculés avec le moteur ${FINANCIAL_ENGINE_VERSION} à partir des lignes enregistrées.` : "Les calculs proviennent de l’analyse enregistrée."} Cette prévisualisation ne remplace pas la référence comptable officielle et n’effectue aucune validation.
        </p>
      )}
      {analysis.isRecalculatedPreview && !analysis.isUnvalidatedPreview && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
          Cette analyse a été recalculée localement avec le moteur financier {FINANCIAL_ENGINE_VERSION} à partir de la balance enregistrée. Les résultats ne sont pas enregistrés dans l’import de référence.
        </p>
      )}

      {!analysis.ready && <Panel title="Analyse incomplète" icon={<AlertTriangle className="h-5 w-5 text-amber-600" />}>
        <p className="text-sm text-muted-foreground">L'analyse présente des réserves bloquantes ou des postes qui ne sont pas confirmés comme absents. Les indicateurs ci-dessous conservent leurs statuts et leurs limites, sans compléter artificiellement les données.</p>
        {analysis.issues.map((issue, index) => <p key={index} className="mt-2 text-xs text-amber-700">{issue}</p>)}
        <Button asChild variant="outline" className="mt-4"><Link to="/imports">Revoir l’import</Link></Button>
      </Panel>}

      <section aria-labelledby="financial-performance-title" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="financial-performance-title" className="text-base font-semibold text-navy">Performance de la période</h2>
            <p className="mt-1 text-sm text-muted-foreground">Les principaux résultats issus des mouvements comptables du mois.</p>
          </div>
        </div>
        <div className="fisfin-kpi-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {performanceCards.filter((card) => typeof analysis.variables[card.id] === "number" && Number.isFinite(analysis.variables[card.id])).map((card) => (
            <Panel key={card.id} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{card.label}</p>
              <p className="text-2xl font-bold tabular-nums text-navy">{formatFinancialValue(analysis.variables[card.id], "FCFA", currencyLabel)}</p>
              <p className="text-xs leading-5 text-muted-foreground">{card.description}</p>
            </Panel>
          ))}
        </div>
      </section>

      <section aria-labelledby="horizontal-analysis-title" className="space-y-3">
        <div>
          <h2 id="horizontal-analysis-title" className="text-base font-semibold text-navy">Évolution par rapport à l’exercice précédent</h2>
          <p className="mt-1 text-sm text-muted-foreground">Comparaison avec le même mois de l’exercice précédent, jamais avec le mois immédiatement précédent.</p>
        </div>
        {previousComparable ? (
          <Panel>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2 pr-3">Poste</th><th className="py-2 pr-3 text-right">Période actuelle</th><th className="py-2 pr-3 text-right">Période N-1</th><th className="py-2 pr-3 text-right">Variation</th><th className="py-2 text-right">Évolution</th></tr></thead>
                <tbody>
                  {horizontalRows.filter((row) => row.currentValue !== null || row.previousValue !== null).map((row) => (
                    <tr key={row.id} className="border-b last:border-0">
                      <td className="py-2 pr-3 font-medium">{row.label}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatFinancialValue(row.currentValue, "FCFA")}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatFinancialValue(row.previousValue, "FCFA")}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatFinancialValue(row.absoluteChange, "FCFA")}</td>
                      <td className="py-2 text-right tabular-nums">{row.relativeChange === null ? "—" : row.relativeChange.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " %"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        ) : (
          <Panel><p className="text-sm text-muted-foreground">La comparaison annuelle apparaîtra dès qu’une période de référence comparable du même mois de l’exercice précédent sera disponible.</p></Panel>
        )}
      </section>

      <section aria-labelledby="vertical-analysis-title" className="space-y-3">
        <div>
          <h2 id="vertical-analysis-title" className="text-base font-semibold text-navy">Structure financière</h2>
          <p className="mt-1 text-sm text-muted-foreground">Poids des principaux postes par rapport au chiffre d’affaires ou au total de l’actif/passif.</p>
        </div>
        <Panel>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2 pr-3">Poste</th><th className="py-2 pr-3 text-right">Montant</th><th className="py-2 pr-3">Base</th><th className="py-2 text-right">Poids</th></tr></thead>
              <tbody>
                {verticalRows.filter((row) => row.value !== null && row.percentage !== null).map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 font-medium">{row.label}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatFinancialValue(row.value, "FCFA")}</td>
                    <td className="py-2 pr-3 text-xs text-muted-foreground">{row.baseLabel}</td>
                    <td className="py-2 text-right tabular-nums">{row.percentage?.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {verticalRows.every((row) => row.value === null || row.percentage === null) && <p className="py-3 text-sm text-muted-foreground">Les postes nécessaires à l’analyse de structure ne sont pas encore tous disponibles.</p>}
          </div>
        </Panel>
      </section>

      <section aria-labelledby="dynamic-analysis-title" className="space-y-3">
        <div>
          <h2 id="dynamic-analysis-title" className="text-base font-semibold text-navy">Tendance sur trois exercices comparables</h2>
          <p className="mt-1 text-sm text-muted-foreground">Lecture de l’accélération ou du ralentissement de l’activité sur trois périodes équivalentes.</p>
        </div>
        {previous2Comparable ? (
          <Panel>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2 pr-3">Poste</th><th className="py-2 pr-3 text-right">N</th><th className="py-2 pr-3 text-right">N-1</th><th className="py-2 pr-3 text-right">N-2</th><th className="py-2 text-right">Tendance</th></tr></thead>
                <tbody>
                  {dynamicRows.map((row) => (
                    <tr key={row.id} className="border-b last:border-0">
                      <td className="py-2 pr-3 font-medium">{row.label}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatFinancialValue(row.currentValue, "FCFA")}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatFinancialValue(row.previousValue, "FCFA")}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatFinancialValue(row.previous2Value, "FCFA")}</td>
                      <td className="py-2 text-right">{row.trend}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        ) : (
          <Panel><p className="text-sm text-muted-foreground">L’analyse dynamique sera disponible après l’enregistrement de trois périodes mensuelles comparables sur des exercices successifs.</p></Panel>
        )}
      </section>

      <section aria-labelledby="financial-snapshot-title" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="financial-snapshot-title" className="text-base font-semibold text-navy">Indicateurs clés</h2>
            <p className="mt-1 text-xs text-muted-foreground">Les valeurs disponibles sont présentées en priorité. Les données absentes ne sont ni estimées ni remplacées par zéro.</p>
          </div>
          <span className="text-xs text-muted-foreground">{indicatorCards.filter((card) => analysis.indicators[card.id].value !== null).length} indicateurs disponibles sur {indicatorCards.length}</span>
        </div>
        {indicatorCards.some((card) => analysis.indicators[card.id].value !== null) ? (
          <div className="fisfin-kpi-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {indicatorCards.filter((card) => analysis.indicators[card.id].value !== null).map((card) => {
              const value = analysis.indicators[card.id];
              return <Panel key={card.id} className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{card.label}</p>
                <p className="text-2xl font-bold tabular-nums text-navy">{formatFinancialValue(value.value, value.unit, currencyLabel)}</p>
                <p className="text-xs text-muted-foreground">{card.description}</p>
              </Panel>;
            })}
          </div>
        ) : (
          <Panel><p className="text-sm text-muted-foreground">Les indicateurs clés seront affichés dès que les données comptables nécessaires seront disponibles dans la balance de référence.</p></Panel>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Performance mensuelle" icon={<BarChart3 className="h-5 w-5 text-primary" />} action={<span className="text-[11px] text-muted-foreground">{currencyLabel}</span>}>
          {monthlyChartData.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">Aucune période mensuelle exploitable.</p> : <>
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyChartData} margin={{ top: 12, right: 12, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5ebf3" />
                  <XAxis dataKey="period" tick={{ fill: "#657796", fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={(value: number) => new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(value)} tick={{ fill: "#657796", fontSize: 10 }} axisLine={false} tickLine={false} width={54} />
                  <Tooltip formatter={(value) => formatFinancialValue(typeof value === "number" ? value : null, "FCFA", currencyLabel)} contentStyle={{ borderRadius: 10, border: "1px solid #e1e8f2", fontSize: 12 }} />
                  <Legend />
                  <Line type="monotone" dataKey="revenue" name="Chiffre d'affaires" stroke="#123fc4" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
                  <Line type="monotone" dataKey="ebitda" name="EBE" stroke="#16a765" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
                  <Line type="monotone" dataKey="netIncome" name="Résultat net" stroke="#d97706" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">Les courbes représentent les montants du mois sélectionné, et non un cumul annuel. Les mois non validés ne sont pas inventés.</p>
          </>}
        </Panel>
        <Panel title="Équilibre financier mensuel" icon={<CalendarClock className="h-5 w-5 text-primary" />} action={<span className="text-[11px] text-muted-foreground">{currencyLabel}</span>}>
          {monthlyChartData.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">Aucune période mensuelle exploitable.</p> : <>
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyChartData} margin={{ top: 12, right: 12, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5ebf3" />
                  <XAxis dataKey="period" tick={{ fill: "#657796", fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={(value: number) => new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(value)} tick={{ fill: "#657796", fontSize: 10 }} axisLine={false} tickLine={false} width={54} />
                  <Tooltip formatter={(value) => formatFinancialValue(typeof value === "number" ? value : null, "FCFA", currencyLabel)} contentStyle={{ borderRadius: 10, border: "1px solid #e1e8f2", fontSize: 12 }} />
                  <Legend />
                  <Line type="monotone" dataKey="frng" name="FRNG" stroke="#123fc4" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
                  <Line type="monotone" dataKey="bfr" name="BFR" stroke="#d97706" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
                  <Line type="monotone" dataKey="netCash" name="Trésorerie nette" stroke="#16a765" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">Les soldes FRNG, BFR et trésorerie nette sont des positions à la clôture de chaque mois.</p>
          </>}
        </Panel>
      </div>

      <Panel title="Historique des périodes et prévisualisation" icon={<CalendarClock className="h-5 w-5 text-primary" />}>
        <p className="mb-4 text-xs leading-relaxed text-muted-foreground">
          Les périodes validées constituent l’historique de référence. Une période en cours d’analyse peut aussi apparaître comme prévisualisation, clairement signalée. Les mouvements du mois alimentent le compte de résultat et les soldes de clôture alimentent le bilan ; les soldes de bilan ne sont jamais additionnés entre les mois.
        </p>
        {analysis.historyUnavailableCount > 0 && (
          <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
            {analysis.historyUnavailableCount} période(s) antérieure(s) ne sont pas incluses dans cet historique : leur analyse utilise une ancienne version du moteur ou comporte des réserves bloquantes. Réimportez et remplacez ces balances avec le moteur actuel pour les rendre comparables.
          </p>
        )}
        {analysis.history.length === 0 ? (
          <p className="rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">L’historique des références validées et les prévisualisations apparaîtront à mesure que les périodes seront analysées avec le moteur financier actuel.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-3 py-3">Période</th>
                  <th className="px-3 py-3 text-right">Chiffre d'affaires du mois</th>
                  <th className="px-3 py-3 text-right">Résultat net du mois</th>
                  <th className="px-3 py-3 text-right">Fonds de roulement net global</th>
                  <th className="px-3 py-3 text-right">Besoin en fonds de roulement global</th>
                  <th className="px-3 py-3 text-right">Trésorerie nette</th>
                </tr>
              </thead>
              <tbody>
                {analysis.history.map((point) => (
                  <tr key={point.periodEnd + "-" + point.version} className="border-t">
                    <td className="whitespace-nowrap px-3 py-3 font-medium">
                      {new Date(point.periodEnd + "T00:00:00.000Z").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })}
                      <span className="mt-1 block text-[10px] font-normal text-muted-foreground">{point.importName} · v{point.version}</span>
                      <span className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${point.status === "analyse" ? "bg-amber-500/10 text-amber-700" : "bg-emerald-500/10 text-emerald-700"}`}>{point.status === "analyse" ? "Prévisualisation non validée" : "Validée"}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.variables["V310"] ?? null, "FCFA", currencyLabel)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.variables["V342"] ?? null, "FCFA", currencyLabel)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.indicators.IND013.value, point.indicators.IND013.unit, currencyLabel)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.indicators.IND016.value, point.indicators.IND016.unit, currencyLabel)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.indicators.IND017.value, point.indicators.IND017.unit, currencyLabel)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Diagnostics et alertes" icon={<ShieldAlert className="h-5 w-5 text-primary" />}>
          {analysis.alerts.length === 0 && analysis.diagnostics.length === 0
            ? <p className="text-sm text-muted-foreground">
                {analysis.comparisonStatus === "compare"
                  ? `Aucun signal n’a été déclenché par les règles de diagnostic sur la période comparée (arrêtée au ${analysis.comparisonPeriodEnd ? formatDate(analysis.comparisonPeriodEnd) : "N-1"}).`
                  : analysis.comparisonStatus === "indisponible"
                    ? "La période précédente n’a pas pu être consultée. Les indicateurs et diagnostics comparatifs restent indisponibles."
                    : analysis.comparisonStatus === "version_precedente_incompatible"
                      ? "Une période antérieure existe, mais son instantané n’est pas compatible avec la version actuelle du moteur."
                      : "Aucune période antérieure comparable n’est disponible. Les indicateurs et diagnostics nécessitant N-1 restent non calculables."}
              </p>
            : <div className="space-y-3">
              {[
                ...analysis.diagnostics.map((item) => ({ key: `diag-${item.id}`, item })),
                ...analysis.alerts.map((item) => ({ key: `alert-${item.id}`, item })),
              ].map(({ key, item }) => <div key={key} className="rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{item.id} · {item.name}</p><span className="text-xs text-muted-foreground">{severityLabel(item.severity)}</span></div>
                <p className="mt-1 text-xs text-muted-foreground">{item.message}</p>
                {"recommendation" in item && <p className="mt-2 text-xs">Recommandation : {item.recommendation}</p>}
              </div>)}
            </div>}
        </Panel>
        <Panel title="Contrôles de cohérence" icon={<CheckCircle2 className="h-5 w-5 text-primary" />}>
          <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span><strong className="tabular-nums text-success">{analysis.controls.filter((c) => c.status === "ok").length}</strong> conforme(s)</span>
            <span><strong className="tabular-nums text-destructive">{analysis.controls.filter((c) => c.status === "ecart").length}</strong> écart(s)</span>
            <span><strong className="tabular-nums text-navy">{analysis.controls.filter((c) => c.status === "non_calculable" || c.status === "non_applicable").length}</strong> indisponible(s) / non applicable(s)</span>
          </div>
          <div className="space-y-2">
            {analysis.controls.filter((item) => item.status !== "ok").map((item) => <div key={item.id} className="flex gap-2 rounded-lg border p-3">
              <AlertTriangle className={item.severity === "critique" ? "mt-0.5 h-4 w-4 shrink-0 text-destructive" : "mt-0.5 h-4 w-4 shrink-0 text-amber-600"} />
              <div><p className="text-xs font-semibold">{item.id} · {item.name}</p><p className="mt-1 text-xs text-muted-foreground">{item.message}</p><p className="mt-1 text-[10px] text-muted-foreground">{statusLabel(item.status)} · {severityLabel(item.severity)}</p></div>
            </div>)}
            {analysis.controls.every((item) => item.status === "ok") && <p className="text-sm text-muted-foreground">Tous les contrôles exécutables sont cohérents.</p>}
          </div>
        </Panel>
      </div>

      <Panel title="Périmètre et limites de cette analyse" icon={<CalendarClock className="h-5 w-5 text-primary" />}>
        <ul className="list-disc space-y-2 pl-5 text-xs text-muted-foreground">
          <li>{analysis.isUnvalidatedPreview ? "La source affichée est une prévisualisation issue de la dernière balance analysée de cet exercice ; elle ne remplace pas la balance validée de référence." : "La source affichée est la dernière balance validée et marquée comme référence pour cet exercice."}</li>
          <li>Les comparatifs N-1/N-2 restent non calculables tant qu’aucune période comparable des exercices antérieurs n’est disponible.</li>
          <li>Les indicateurs de trésorerie issus du TFT restent non calculables : aucun flux de trésorerie n’est inventé à partir de la balance.</li>
          <li>Les seuils indicatifs du référentiel ne sont pas présentés comme des normes légales ou bancaires.</li>
        </ul>
      </Panel>
    </div>
  );
}
