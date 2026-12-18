import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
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
import type { BalanceColumnMapping, BalanceLineDraft } from "@/lib/accounting/balance-workbook";

export const Route = createFileRoute("/_authenticated/analyse-financiere")({
  head: () => ({ meta: [{ title: "Analyse financière | FISFIN" }, { name: "description", content: "Indicateurs financiers, équilibre fonctionnel, diagnostics et contrôles issus de votre balance validée." }, { property: "og:title", content: "Analyse financière | FISFIN" }, { property: "og:description", content: "Analyse de votre balance validée dans FISFIN." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: FinancialAnalysisPage,
});

interface StoredFinancialSnapshot {
  engineVersion: string;
  durationMonths: number | null;
  variables: Record<string, number>;
  openingVariables?: Record<string, number>;
  openingBalancesComplete?: boolean;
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
  periodType: "annuelle" | "cumulee" | "periodique";
  periodStart: string;
  periodEnd: string;
  durationMonths: number;
  variables: Record<string, number>;
  indicators: FinancialIndicatorSet;
}

function readFinancialSnapshot(summary: unknown): StoredFinancialSnapshot | null {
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
  return snapshot;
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
}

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

function formatFinancialValue(value: number | string | null, unit: string): string {
  if (value === null) return "Non calculable";
  if (typeof value === "number") {
    const formatted = value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
    return unit === "FCFA" ? formatted + " FCFA" : formatted + (unit === "x" ? " x" : unit === "%" ? " %" : unit === "jours" ? " jours" : unit === "années" ? " ans" : "");
  }
  return value;
}

function resolvePeriodType(
  columnMapping: unknown,
  balanceType: unknown,
  amountBasis: unknown,
): "annuelle" | "cumulee" | "periodique" {
  const metadata = columnMapping && typeof columnMapping === "object"
    ? columnMapping as Record<string, unknown>
    : {};
  const configured = metadata["periodType"];
  if (configured === "cumulee" || configured === "periodique" || configured === "annuelle") return configured;
  if (balanceType === "annuelle") return "annuelle";
  if (amountBasis === "cumulee") return "cumulee";
  if (amountBasis === "periodique") return "periodique";
  return "annuelle";
}

function getPeriodDurationMonths(periodStart: string, periodEnd: string): number {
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

function findComparableHistoryPoint(
  history: AnalysisHistoryPoint[],
  current: Pick<SavedAnalysis, "periodStart" | "periodEnd" | "periodType">,
  yearsBack: number,
): AnalysisHistoryPoint | null {
  const expectedStart = shiftIsoDateByYears(current.periodStart, -yearsBack);
  const expectedEnd = shiftIsoDateByYears(current.periodEnd, -yearsBack);
  return history.find((point) =>
    point.periodStart === expectedStart &&
    point.periodEnd === expectedEnd &&
    point.periodType === current.periodType,
  ) ?? null;
}

function relativeChange(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (typeof current !== "number" || typeof previous !== "number" || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function formatPercentage(value: number | null): string {
  return value === null ? "Non calculable" : `${value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    calcule: "Calculé",
    non_calculable: "Non calculable",
    non_applicable: "Non applicable",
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

  async function exportFinancialWorkbook() {
    if (!analysis || !ws.activeCompany) return;
    const XLSX = await import("xlsx");
    const workbook = XLSX.utils.book_new();
    const generatedAt = new Date().toLocaleString("fr-FR");
    const overview = [
      ["Rapport financier FISFIN"],
      ["Entreprise", ws.activeCompany.name],
      ["Exercice", ws.activeFiscalYear?.label ?? ""],
      ["Fichier source", analysis.importName],
      ["Version de la balance", analysis.version],
      ["Période", analysis.periodStart + " au " + analysis.periodEnd],
      ["Type de balance", analysis.periodType === "periodique" ? "Mouvements du mois" : analysis.periodType === "cumulee" ? "Mouvements cumulés à date" : "Exercice annuel"],
      ["Validation", analysis.validatedAt ?? "Date indisponible"],
      ["Généré le", generatedAt],
      ["Version du moteur", FINANCIAL_ENGINE_VERSION],
      ["Réserve", "Les résultats sont limités aux données disponibles et aux contrôles documentés."],
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(overview), "Synthèse");

    const indicatorRows = [
      ["Indicateur financier", "Valeur", "Unité", "Statut", "Formule de calcul", "Explication"],
      ...Object.entries(analysis.indicators).map(([id, item]) => [
        getFinancialIndicatorName(id as IndicatorId),
        item.value,
        item.unit,
        item.status,
        getReadableFinancialFormula(id as IndicatorId),
        item.explanation,
      ]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(indicatorRows), "Indicateurs");

    const variableRows = [
      ["Poste financier", "Code de référence", "Valeur", "Référentiel"],
      ...Object.entries(analysis.variables)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, value]) => [getFinancialVariableName(id), id, value, "SYSCOHADA / FISFIN V1"]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(variableRows), "Variables");

    const horizontalSheetRows = [
      ["Poste financier", "Valeur N", "Valeur N-1", "Variation absolue", "Variation relative"],
      ...horizontalRows.map((row) => [row.label, row.currentValue, row.previousValue, row.absoluteChange, row.relativeChange]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(horizontalSheetRows), "Analyse horizontale");

    const verticalSheetRows = [
      ["Poste financier", "Valeur", "Base de référence", "Poids relatif (%)"],
      ...verticalRows.map((row) => [row.label, row.value, row.baseLabel, row.percentage]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(verticalSheetRows), "Analyse verticale");

    const dynamicSheetRows = [
      ["Poste financier", "Valeur N", "Valeur N-1", "Valeur N-2", "Variation N/N-1 (%)", "Variation N-1/N-2 (%)", "Tendance"],
      ...dynamicRows.map((row) => [row.label, row.currentValue, row.previousValue, row.previous2Value, row.changeN, row.changeN1, row.trend]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(dynamicSheetRows), "Analyse dynamique");

    const diagnosticRows = [
      ["Diagnostic", "Sévérité", "Message", "Recommandation"],
      ...analysis.diagnostics.map((item) => [item.name, item.severity, item.message, "recommendation" in item ? item.recommendation : ""]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(diagnosticRows), "Diagnostics");

    const alertRows = [
      ["Alerte", "Sévérité", "Message", "Recommandation"],
      ...analysis.alerts.map((item) => [item.name, item.severity, item.message, "recommendation" in item ? item.recommendation : ""]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(alertRows), "Alertes");

    const controlRows = [
      ["Contrôle de cohérence", "Statut", "Sévérité", "Message"],
      ...analysis.controls.map((item) => [item.name, item.status, item.severity, item.message]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(controlRows), "Contrôles");

    const historyRows = [
      ["Période", "Type de balance", "Fichier", "Version", "Chiffre d'affaires de la période", "Résultat net de la période", "Fonds de roulement net global", "Besoin en fonds de roulement global", "Trésorerie nette"],
      ...analysis.history.map((point) => [
        point.periodEnd,
        point.periodType === "periodique" ? "Mois isolé" : point.periodType === "cumulee" ? "Cumul à date" : "Exercice annuel",
        point.importName,
        point.version,
        point.variables["V310"] ?? null,
        point.variables["V342"] ?? null,
        point.indicators.IND013.value,
        point.indicators.IND016.value,
        point.indicators.IND017.value,
      ]),
    ];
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
      const selectFields = "id, file_name, version, period_start, period_end, validated_at, column_mapping, excluded_rows, balance_type, amount_basis, summary";
      const [currentImportsResult, historyImportsResult] = await Promise.all([
        supabase
          .from("balance_imports")
          .select(selectFields)
          .eq("company_id", ws.activeCompany.id)
          .eq("fiscal_year_id", ws.activeFiscalYear.id)
          .eq("status", "valide")
          .eq("is_reference", true)
          .order("period_end", { ascending: false })
          .limit(24),
        supabase
          .from("balance_imports")
          .select(selectFields)
          .eq("company_id", ws.activeCompany.id)
          .eq("status", "valide")
          .eq("is_reference", true)
          .order("period_end", { ascending: false })
          .limit(60),
      ]);

      if (currentImportsResult.error || historyImportsResult.error) {
        const message = currentImportsResult.error?.message ?? historyImportsResult.error?.message ?? "Lecture de l’historique impossible.";
        if (active) { setError(message); setLoading(false); }
        return;
      }
      const currentImports = [...(currentImportsResult.data ?? [])].reverse();
      const allHistoryImports = [...(historyImportsResult.data ?? [])].reverse();
      const imported = currentImports[currentImports.length - 1];
      if (!imported) {
        if (active) setLoading(false);
        return;
      }

      const historyUnavailableCount = allHistoryImports.filter((item) => {
        if (item.id === imported.id) return false;
        const snapshot = readFinancialSnapshot(item.summary);
        return !snapshot || !snapshot.ready;
      }).length;
      const history: AnalysisHistoryPoint[] = allHistoryImports.flatMap((item) => {
        const snapshot = readFinancialSnapshot(item.summary);
        if (!snapshot || !snapshot.ready) return [];
        const periodType = resolvePeriodType(item.column_mapping, item.balance_type, item.amount_basis);
        return [{
          importName: item.file_name,
          version: item.version,
          periodStart: item.period_start,
          periodEnd: item.period_end,
          durationMonths: snapshot.durationMonths ?? getPeriodDurationMonths(item.period_start, item.period_end),
          periodType,
          variables: snapshot.variables,
          assumedAbsentIds: snapshot.assumedAbsentIds ?? [],
          indicators: snapshot.indicators,
        }];
      });

      const latestSnapshot = readFinancialSnapshot(imported.summary);
      if (latestSnapshot?.ready) {
        const importedPeriodType = resolvePeriodType(imported.column_mapping, imported.balance_type, imported.amount_basis);
        const latestHistory = history.some((point) =>
          point.periodStart === imported.period_start &&
          point.periodEnd === imported.period_end &&
          point.periodType === importedPeriodType,
        )
          ? history
          : [...history, {
              importName: imported.file_name,
              version: imported.version,
              periodStart: imported.period_start,
              periodEnd: imported.period_end,
              durationMonths: latestSnapshot.durationMonths ?? getPeriodDurationMonths(imported.period_start, imported.period_end),
              periodType: importedPeriodType,
              variables: latestSnapshot.variables,
              assumedAbsentIds: latestSnapshot.assumedAbsentIds ?? [],
              indicators: latestSnapshot.indicators,
            }];
        if (active) {
          setAnalysis({
            importName: imported.file_name,
            version: imported.version,
            validatedAt: imported.validated_at,
            periodStart: imported.period_start,
            periodEnd: imported.period_end,
            periodType: resolvePeriodType(imported.column_mapping, imported.balance_type, imported.amount_basis),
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
      const structurallyAbsent = Array.isArray(metadata["structurallyAbsentVariables"])
        ? metadata["structurallyAbsentVariables"].filter((value): value is string => typeof value === "string")
        : [];
      const periodType = resolvePeriodType(imported.column_mapping, imported.balance_type, imported.amount_basis);
      const storedExclusions = Array.isArray(imported.excluded_rows) ? imported.excluded_rows as Array<{ source_row?: number; reason?: string }> : [];
      const excludedRows = storedExclusions.map((item) => Number(item.source_row)).filter(Number.isInteger);
      const exclusionReasons = Object.fromEntries(storedExclusions.map((item) => [Number(item.source_row), item.reason ?? ""]));
      const start = new Date(imported.period_start + "T00:00:00.000Z");
      const end = new Date(imported.period_end + "T00:00:00.000Z");
      const inferredMonths = Math.max(1, (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 1);
      const periodMonths = inferredMonths;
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
      const previousHistory = findComparableHistoryPoint(history, {
        periodStart: imported.period_start,
        periodEnd: imported.period_end,
        periodType,
      }, 1);
      const previousFinancialPeriod: FinancialPeriod | undefined = previousHistory ? {
        variables: previousHistory.variables,
        structurallyAbsentVariables: previousHistory.assumedAbsentIds,
        durationMonths: previousHistory.durationMonths,
        periodType: previousHistory.periodType,
      } : undefined;
      const indicators = calculateFinancialIndicators(financialPeriod, previousFinancialPeriod);
      const diagnostics = evaluateFinancialDiagnostics(financialPeriod, previousFinancialPeriod, indicators);
      const alerts = evaluateFinancialAlerts(financialPeriod, previousFinancialPeriod, indicators, diagnostics);
      const controls = evaluateFinancialControls(financialPeriod, indicators);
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
      const recalculatedReady = aggregation.readyToCalculate && blockingControls.length === 0 && missingDirectVariables.length === 0;
      const recalculatedIssues = [
        ...aggregation.issues,
        ...(completenessMessage ? [completenessMessage] : []),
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
          comparisonStatus: "aucune_periode_comparable",
          comparisonPeriodEnd: null,
          history: history.some((point) => point.periodEnd === imported.period_end)
            ? history
            : [...history, {
                importName: imported.file_name,
                version: imported.version,
                periodStart: imported.period_start,
                periodEnd: imported.period_end,
                durationMonths: aggregation.durationMonths ?? getPeriodDurationMonths(imported.period_start, imported.period_end),
                periodType,
                variables: derived.variables,
                assumedAbsentIds: derived.assumedAbsentIds,
                indicators,
              }],
          historyUnavailableCount,
          isRecalculatedPreview: true,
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
  const analysisVariableIds = ["V310", "V321", "V323", "V327", "V342", "V109", "V117", "V121", "V210", "V214", "V221", "V123"];
  const horizontalRows = analysisVariableIds.map((id) => {
    const currentValue = analysis.variables[id] ?? null;
    const previousValue = previousComparable?.variables[id] ?? null;
    const absoluteChange = typeof currentValue === "number" && typeof previousValue === "number"
      ? currentValue - previousValue
      : null;
    return { id, label: getFinancialVariableName(id), currentValue, previousValue, absoluteChange, relativeChange: relativeChange(currentValue, previousValue) };
  });
  const verticalSpecs = [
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
  ];
  const verticalRows = verticalSpecs.map((spec) => {
    const value = analysis.variables[spec.id] ?? null;
    const base = analysis.variables[spec.baseId] ?? null;
    return {
      label: getFinancialVariableName(spec.id),
      value,
      base,
      baseLabel: spec.baseLabel,
      percentage: typeof value === "number" && typeof base === "number" && base !== 0 ? (value / base) * 100 : null,
    };
  });
  const dynamicRows = analysisVariableIds.map((id) => {
    const currentValue = analysis.variables[id] ?? null;
    const previousValue = previousComparable?.variables[id] ?? null;
    const previous2Value = previous2Comparable?.variables[id] ?? null;
    const changeN = relativeChange(currentValue, previousValue);
    const changeN1 = relativeChange(previousValue, previous2Value);
    let trend = "Données insuffisantes";
    if (changeN !== null && changeN1 !== null) {
      if (changeN === 0 && changeN1 === 0) trend = "Stabilité";
      else if (Math.sign(changeN) !== Math.sign(changeN1)) trend = "Inversion de tendance";
      else if (changeN === 0 || changeN1 === 0) trend = "Stabilisation";
      else if (changeN > 0) trend = Math.abs(changeN) > Math.abs(changeN1) ? "Accélération de la hausse" : "Ralentissement de la hausse";
      else trend = Math.abs(changeN) > Math.abs(changeN1) ? "Accélération de la baisse" : "Ralentissement de la baisse";
    }
    return { label: getFinancialVariableName(id), currentValue, previousValue, previous2Value, changeN, changeN1, trend };
  });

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
          <p className="mt-1 text-xs text-muted-foreground">Période {analysis.periodStart} → {analysis.periodEnd} · {analysis.periodType === "periodique" ? "Mouvements du mois" : analysis.periodType === "cumulee" ? "Mouvements cumulés à date" : "Exercice annuel"} · Validée le {analysis.validatedAt ? new Date(analysis.validatedAt).toLocaleString("fr-FR") : "date indisponible"}</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => setReload((value) => value + 1)}><RefreshCw className="mr-2 h-4 w-4" />Actualiser</Button>
      </div>

      {analysis.isRecalculatedPreview && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
          Cette analyse a été recalculée localement avec le moteur financier {FINANCIAL_ENGINE_VERSION} à partir de la balance enregistrée. Elle n'est pas encore enregistrée : réimportez et remplacez cette balance pour actualiser les résultats conservés et le tableau de bord.
        </p>
      )}

      {!analysis.ready && <Panel title="Analyse incomplète" icon={<AlertTriangle className="h-5 w-5 text-amber-600" />}>
        <p className="text-sm text-muted-foreground">L'analyse présente des réserves bloquantes ou des postes qui ne sont pas confirmés comme absents. Les indicateurs ci-dessous conservent leurs statuts et leurs limites, sans compléter artificiellement les données.</p>
        {analysis.issues.map((issue, index) => <p key={index} className="mt-2 text-xs text-amber-700">{issue}</p>)}
        <Button asChild variant="outline" className="mt-4"><Link to="/imports">Revoir l’import</Link></Button>
      </Panel>}

      <div className="fisfin-kpi-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {indicatorCards.map((card) => {
          const value = analysis.indicators[card.id];
          return <Panel key={card.id} className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{card.label}</p>
            <p className="text-2xl font-bold tabular-nums text-navy">{formatFinancialValue(value.value, value.unit)}</p>
            <p className="text-xs text-muted-foreground">{card.description}</p>
            <p className="text-[11px] text-muted-foreground">Statut : {statusLabel(value.status)}</p>
          </Panel>;
        })}
      </div>

      <Panel title="Analyses complémentaires" icon={<BarChart3 className="h-5 w-5 text-primary" />}>
        <p className="mb-4 text-xs text-muted-foreground">Trois méthodes de lecture financière : évolution entre périodes comparables, structure des états financiers et trajectoire sur trois exercices. Les comparaisons utilisent les mêmes dates et le même type de balance d’une année à l’autre.</p>
        <div className="space-y-4">
          <details className="rounded-lg border p-3" open>
            <summary className="cursor-pointer text-sm font-semibold">Analyse horizontale — variation absolue et relative N/N-1</summary>
            {!previousComparable ? <p className="mt-3 text-xs text-muted-foreground">Aucune période N-1 comparable n’est disponible. Importez la même période de l’exercice précédent pour activer cette analyse.</p> : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-muted/50"><tr><th className="px-3 py-2">Poste financier</th><th className="px-3 py-2 text-right">N</th><th className="px-3 py-2 text-right">N-1</th><th className="px-3 py-2 text-right">Variation absolue</th><th className="px-3 py-2 text-right">Variation relative</th></tr></thead>
                  <tbody>{horizontalRows.map((row) => <tr key={row.id} className="border-t"><td className="px-3 py-2 font-medium">{row.label}</td><td className="px-3 py-2 text-right tabular-nums">{formatFinancialValue(row.currentValue, "FCFA")}</td><td className="px-3 py-2 text-right tabular-nums">{formatFinancialValue(row.previousValue, "FCFA")}</td><td className="px-3 py-2 text-right tabular-nums">{formatFinancialValue(row.absoluteChange, "FCFA")}</td><td className="px-3 py-2 text-right tabular-nums">{formatPercentage(row.relativeChange)}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </details>
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-semibold">Analyse verticale — poids des postes dans leur agrégat de référence</summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="bg-muted/50"><tr><th className="px-3 py-2">Poste financier</th><th className="px-3 py-2 text-right">Valeur</th><th className="px-3 py-2">Base de référence</th><th className="px-3 py-2 text-right">Poids</th></tr></thead>
                <tbody>{verticalRows.map((row) => <tr key={row.label} className="border-t"><td className="px-3 py-2 font-medium">{row.label}</td><td className="px-3 py-2 text-right tabular-nums">{formatFinancialValue(row.value, "FCFA")}</td><td className="px-3 py-2">{row.baseLabel}</td><td className="px-3 py-2 text-right tabular-nums">{formatPercentage(row.percentage)}</td></tr>)}</tbody>
              </table>
            </div>
          </details>
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-semibold">Analyse dynamique — évolution et rythme N/N-1/N-2</summary>
            {!previousComparable || !previous2Comparable ? <p className="mt-3 text-xs text-muted-foreground">Deux périodes antérieures comparables sont nécessaires. Les variations ne sont pas extrapolées lorsque N-1 ou N-2 manque.</p> : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="bg-muted/50"><tr><th className="px-3 py-2">Poste financier</th><th className="px-3 py-2 text-right">N</th><th className="px-3 py-2 text-right">N-1</th><th className="px-3 py-2 text-right">N-2</th><th className="px-3 py-2 text-right">Variation N/N-1</th><th className="px-3 py-2 text-right">Variation N-1/N-2</th><th className="px-3 py-2">Tendance</th></tr></thead>
                  <tbody>{dynamicRows.map((row) => <tr key={row.label} className="border-t"><td className="px-3 py-2 font-medium">{row.label}</td><td className="px-3 py-2 text-right tabular-nums">{formatFinancialValue(row.currentValue, "FCFA")}</td><td className="px-3 py-2 text-right tabular-nums">{formatFinancialValue(row.previousValue, "FCFA")}</td><td className="px-3 py-2 text-right tabular-nums">{formatFinancialValue(row.previous2Value, "FCFA")}</td><td className="px-3 py-2 text-right tabular-nums">{formatPercentage(row.changeN)}</td><td className="px-3 py-2 text-right tabular-nums">{formatPercentage(row.changeN1)}</td><td className="px-3 py-2">{row.trend}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </details>
        </div>
      </Panel>

      <Panel title="Historique des périodes validées" icon={<CalendarClock className="h-5 w-5 text-primary" />}>
        <p className="mb-4 text-xs leading-relaxed text-muted-foreground">
          Les mouvements du compte de résultat sont lus selon le type de balance : exercice annuel, cumul à date ou mois isolé. Les postes du bilan correspondent à la situation de clôture de chaque période ; les soldes de clôture ne sont jamais additionnés entre les mois.
        </p>
        {analysis.historyUnavailableCount > 0 && (
          <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
            {analysis.historyUnavailableCount} période(s) antérieure(s) ne sont pas incluses dans cet historique : leur analyse utilise une ancienne version du moteur ou comporte des réserves bloquantes. Réimportez et remplacez ces balances avec le moteur actuel pour les rendre comparables.
          </p>
        )}
        {analysis.history.length === 0 ? (
          <p className="rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">L’historique apparaîtra à mesure que les balances validées seront analysées avec le moteur financier actuel.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-3 py-3">Période</th>
                  <th className="px-3 py-3 text-right">Chiffre d'affaires de la période</th>
                  <th className="px-3 py-3 text-right">Résultat net de la période</th>
                  <th className="px-3 py-3 text-right">Fonds de roulement net global</th>
                  <th className="px-3 py-3 text-right">Besoin en fonds de roulement global</th>
                  <th className="px-3 py-3 text-right">Trésorerie nette</th>
                </tr>
              </thead>
              <tbody>
                {analysis.history.map((point) => (
                  <tr key={point.periodEnd + "-" + point.version} className="border-t">
                    <td className="whitespace-nowrap px-3 py-3 font-medium">
                      {new Date(point.periodEnd + "T00:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}
                      <span className="mt-1 block text-[10px] font-normal text-muted-foreground">{point.importName} · v{point.version}</span>
                      <span className="mt-1 block text-[10px] font-normal text-muted-foreground">{point.periodType === "periodique" ? "Mois isolé" : point.periodType === "cumulee" ? "Cumul à date" : "Exercice annuel"}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.variables["V310"] ?? null, "FCFA")}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.variables["V342"] ?? null, "FCFA")}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.indicators.IND013.value, point.indicators.IND013.unit)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.indicators.IND016.value, point.indicators.IND016.unit)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatFinancialValue(point.indicators.IND017.value, point.indicators.IND017.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Indicateurs de rentabilité et d’activité" icon={<BarChart3 className="h-5 w-5 text-primary" />}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(["IND001", "IND002", "IND003", "IND004", "IND005", "IND006", "IND007", "IND009", "IND022", "IND023", "IND024", "IND025", "IND026", "IND027", "IND028", "IND029", "IND030"] as Array<keyof FinancialIndicatorSet>).map((id) => {
            const value = analysis.indicators[id];
            return <div key={id} className="rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{getFinancialIndicatorName(id as IndicatorId)}</span><span className="text-[10px] text-muted-foreground">{statusLabel(value.status)}</span></div>
              <p className="mt-1 text-lg font-semibold">{formatFinancialValue(value.value, value.unit)}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{getReadableFinancialFormula(id as IndicatorId)}</p>
              <p className="mt-2 text-xs text-muted-foreground">{value.explanation}</p>
            </div>;
          })}
        </div>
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
              {[...analysis.diagnostics, ...analysis.alerts].map((item) => <div key={item.id} className="rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{item.id} · {item.name}</p><span className="text-xs text-muted-foreground">{item.severity}</span></div>
                <p className="mt-1 text-xs text-muted-foreground">{item.message}</p>
                {"recommendation" in item && <p className="mt-2 text-xs">Recommandation : {item.recommendation}</p>}
              </div>)}
            </div>}
        </Panel>
        <Panel title="Contrôles de cohérence" icon={<CheckCircle2 className="h-5 w-5 text-primary" />}>
          <div className="space-y-2">
            {analysis.controls.filter((item) => item.status !== "ok").map((item) => <div key={item.id} className="flex gap-2 rounded-lg border p-3">
              <AlertTriangle className={item.severity === "critique" ? "mt-0.5 h-4 w-4 shrink-0 text-destructive" : "mt-0.5 h-4 w-4 shrink-0 text-amber-600"} />
              <div><p className="text-xs font-semibold">{item.id} · {item.name}</p><p className="mt-1 text-xs text-muted-foreground">{item.message}</p><p className="mt-1 text-[10px] text-muted-foreground">{item.status} · {item.severity}</p></div>
            </div>)}
            {analysis.controls.every((item) => item.status === "ok") && <p className="text-sm text-muted-foreground">Tous les contrôles exécutables sont cohérents.</p>}
          </div>
        </Panel>
      </div>

      <Panel title="Périmètre et limites de cette analyse" icon={<CalendarClock className="h-5 w-5 text-primary" />}>
        <ul className="list-disc space-y-2 pl-5 text-xs text-muted-foreground">
          <li>La source est la dernière balance validée et marquée comme référence pour cet exercice.</li>
          <li>Les comparatifs N-1/N-2 restent non calculables tant que les exercices antérieurs ne sont pas importés.</li>
          <li>Les indicateurs de trésorerie issus du TFT restent non calculables : aucun flux de trésorerie n’est inventé à partir de la balance.</li>
          <li>Les seuils indicatifs du référentiel ne sont pas présentés comme des normes légales ou bancaires.</li>
        </ul>
      </Panel>
    </div>
  );
}
