import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, BarChart3, Download, RefreshCw, Upload } from "lucide-react";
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

const performanceCards: Array<{ id: "V310" | "V321" | "V323" | "V327" | "V342" | "V401"; label: string; description: string }> = [
  { id: "V310", label: "Chiffre d’affaires", description: "Activité commerciale et production vendue sur le mois." },
  { id: "V321", label: "Valeur ajoutée", description: "Richesse créée par l’entreprise." },
  { id: "V323", label: "Excédent brut d’exploitation", description: "Performance opérationnelle avant amortissements." },
  { id: "V327", label: "Résultat d’exploitation", description: "Résultat issu de l’activité opérationnelle." },
  { id: "V342", label: "Résultat net", description: "Résultat de la période après les charges et produits." },
  { id: "V401", label: "Capacité d’autofinancement", description: "Ressource interne générée par l’activité." },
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
    ...analysis.alerts.map((item) => ({ ...item, kind: "Alerte" })),
  ].slice(0, 4);
  const performanceCardsToShow = performanceCards.filter((card) => ["V310", "V323", "V342", "V401"].includes(card.id));
  const structureCardsToShow = [
    { id: "IND013", label: "FRNG", description: "Ressources stables après financement des emplois durables." },
    { id: "IND016", label: "BFR", description: "Besoin de financement lié au cycle d’exploitation et hors activité ordinaire." },
    { id: "IND017", label: "Trésorerie nette", description: "Position nette de trésorerie à la clôture." },
    { id: "IND018", label: "Liquidité générale", description: "Capacité à couvrir les dettes à court terme avec les actifs circulants." },
  ] as const;

  const indicatorGroups: Array<{ title: string; description: string; ids: IndicatorId[] }> = [
    { title: "Croissance", description: "Évolution de l’activité par rapport à une période comparable.", ids: ["IND001", "IND002"] },
    { title: "Rentabilité et marges", description: "Création de valeur, rentabilité opérationnelle et résultat.", ids: ["IND003", "IND004", "IND005", "IND006", "IND007", "IND008", "IND009", "IND010", "IND011", "IND030"] },
    { title: "Structure et liquidité", description: "Financement durable, endettement et capacité à honorer les échéances.", ids: ["IND012", "IND013", "IND014", "IND015", "IND016", "IND017", "IND018", "IND019", "IND020", "IND021", "IND022"] },
    { title: "Cycle d’exploitation", description: "Stocks, créances clients, dettes fournisseurs et conversion en trésorerie.", ids: ["IND023", "IND024", "IND025", "IND026", "IND027", "IND028", "IND029"] },
  ];
  const validatedHistory = analysis.history.filter((point) => point.status === "valide").slice(-6).reverse();

  return (
    <div className="space-y-5">
      <PageHeader
        title="Analyse financière"
        subtitle="Comprenez les principaux résultats de votre entreprise, sans vous perdre dans les détails comptables."
      />

      <section className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-navy">{ws.activeCompany.name} · Exercice {ws.activeFiscalYear.label}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {analysis.periodStart} au {analysis.periodEnd} · {analysis.isUnvalidatedPreview ? "Prévisualisation non validée" : "Balance validée" + (analysis.validatedAt ? " le " + new Date(analysis.validatedAt).toLocaleDateString("fr-FR") : "")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Source : {analysis.importName} · Version {analysis.version}</p>
        </div>
        <div className="print-hidden flex shrink-0 flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={exportFinancialWorkbook}><Download className="mr-2 h-4 w-4" />Exporter Excel</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setReload((value) => value + 1)}><RefreshCw className="mr-2 h-4 w-4" />Actualiser</Button>
        </div>
      </section>

      {analysis.isUnvalidatedPreview && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm leading-6 text-muted-foreground">
          Les montants affichés proviennent d’une balance analysée mais non validée. Ils permettent une première lecture et ne remplacent pas la référence comptable officielle.
        </div>
      )}

      {!analysis.ready && (
        <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <h2 className="text-sm font-semibold text-navy">Analyse partielle</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Certaines données ou confirmations sont encore nécessaires. Les indicateurs concernés restent indisponibles plutôt que d’être estimés.
              </p>
              {analysis.issues.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                  {analysis.issues.slice(0, 3).map((issue, index) => <li key={index}>{issue}</li>)}
                </ul>
              )}
              <Button asChild variant="outline" size="sm" className="mt-3"><Link to="/imports">Vérifier la balance</Link></Button>
            </div>
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-navy">Résultats de la période</h2>
          <p className="text-sm text-muted-foreground">Les quatre chiffres qui résument l’activité et sa rentabilité.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {performanceCardsToShow.map((card) => {
            const value = analysis.variables[card.id];
            const available = typeof value === "number" && Number.isFinite(value);
            return (
              <article key={card.id} className="rounded-xl border bg-card p-4">
                <p className="text-xs font-semibold text-muted-foreground">{card.label}</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-navy">{available ? formatFinancialValue(value, "FCFA", currencyLabel) : "Non disponible"}</p>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">{card.description}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-navy">Situation financière</h2>
          <p className="text-sm text-muted-foreground">Les ressources, les besoins et la capacité à faire face aux échéances.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {structureCardsToShow.map((card) => {
            const item = analysis.indicators[card.id];
            return (
              <article key={card.id} className="rounded-xl border bg-card p-4">
                <p className="text-xs font-semibold text-muted-foreground">{card.label}</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-navy">{formatFinancialValue(item?.value ?? null, item?.unit ?? "FCFA", currencyLabel)}</p>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">{card.description}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-navy">Indicateurs détaillés</h2>
          <p className="text-sm text-muted-foreground">Les 30 indicateurs du moteur FISFIN, regroupés par thème. Ouvrez un groupe pour consulter les valeurs, leur statut et leur explication.</p>
        </div>
        <div className="space-y-2">
          {indicatorGroups.map((group) => {
            const availableCount = group.ids.filter((id) => analysis.indicators[id]?.status === "calcule").length;
            return (
              <details key={group.title} className="rounded-xl border bg-card">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-4">
                  <div><p className="text-sm font-semibold text-navy">{group.title}</p><p className="mt-1 text-xs text-muted-foreground">{group.description}</p></div>
                  <span className="text-xs text-muted-foreground">{availableCount}/{group.ids.length} calculés</span>
                </summary>
                <div className="overflow-x-auto border-t">
                  <table className="w-full min-w-[620px] text-left text-sm">
                    <thead className="bg-muted/30 text-xs text-muted-foreground"><tr><th className="px-4 py-3 font-medium">Indicateur</th><th className="px-4 py-3 font-medium">Valeur</th><th className="px-4 py-3 font-medium">Statut</th><th className="px-4 py-3 font-medium">Lecture</th></tr></thead>
                    <tbody>
                      {group.ids.map((id) => {
                        const item = analysis.indicators[id];
                        return <tr key={id} className="border-t border-border/60 align-top"><td className="px-4 py-3 font-medium text-navy">{getFinancialIndicatorName(id)}</td><td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">{formatFinancialValue(item?.value ?? null, item?.unit ?? "FCFA", currencyLabel)}</td><td className="px-4 py-3 text-xs text-muted-foreground">{statusLabel(item?.status ?? "non_calculable")}</td><td className="max-w-sm px-4 py-3 text-xs leading-5 text-muted-foreground">{item?.explanation ?? "Donnée indisponible."}</td></tr>;
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            );
          })}
        </div>
      </section>

      {validatedHistory.length > 1 && (
        <section className="space-y-3">
          <div><h2 className="text-base font-semibold text-navy">Évolution des dernières périodes validées</h2><p className="text-sm text-muted-foreground">Comparaison des six dernières balances mensuelles disponibles dans l’exercice.</p></div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[650px] text-left text-sm">
              <thead className="bg-muted/30 text-xs text-muted-foreground"><tr><th className="px-4 py-3 font-medium">Période</th><th className="px-4 py-3 font-medium">Chiffre d’affaires</th><th className="px-4 py-3 font-medium">Résultat net</th><th className="px-4 py-3 font-medium">FRNG</th><th className="px-4 py-3 font-medium">BFR</th><th className="px-4 py-3 font-medium">Trésorerie nette</th></tr></thead>
              <tbody>{validatedHistory.map((point) => <tr key={point.periodEnd} className="border-t border-border/60"><td className="whitespace-nowrap px-4 py-3 font-medium">{formatDate(point.periodEnd)}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatFinancialValue(point.variables.V310 ?? null, "FCFA", currencyLabel)}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatFinancialValue(point.variables.V342 ?? null, "FCFA", currencyLabel)}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatFinancialValue(point.indicators.IND013.value, "FCFA", currencyLabel)}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatFinancialValue(point.indicators.IND016.value, "FCFA", currencyLabel)}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatFinancialValue(point.indicators.IND017.value, "FCFA", currencyLabel)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <div>
          <h2 className="font-semibold text-navy">Points à retenir</h2>
          <p className="mt-1 text-sm text-muted-foreground">Les alertes et diagnostics les plus importants détectés sur la période.</p>
        </div>
        {priorityItems.length > 0 ? (
          <div className="mt-4 space-y-3">
            {priorityItems.map((item) => (
              <article key={item.kind + "-" + item.id} className="border-t border-border/70 pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-navy">{item.name}</p>
                  <span className="text-xs font-medium text-muted-foreground">{severityLabel(item.severity)}</span>
                </div>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.message}</p>
                {"recommendation" in item && item.recommendation && (
                  <p className="mt-2 text-sm"><span className="font-semibold">À envisager :</span> {item.recommendation}</p>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">Aucun point d’attention prioritaire n’a été remonté par les règles disponibles sur cette période.</p>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/30 p-4">
        <p className="max-w-2xl text-xs leading-5 text-muted-foreground">
          Les résultats dépendent des postes présents et confirmés dans la balance. Les données absentes, les comparaisons indisponibles et les flux non fournis ne sont jamais reconstitués artificiellement.
        </p>
        <Button asChild variant="outline" size="sm"><Link to="/tableau-de-bord">Retour au tableau de bord</Link></Button>
      </div>
    </div>
  );
}
