import {
  FINANCIAL_ENGINE_VERSION,
  getFinancialIndicatorName,
  getReadableFinancialFormula,
  type FinancialIndicatorSet,
  type FinancialValue,
  type IndicatorId,
} from "./financial-engine";
import type { FinancialAlert, FinancialDiagnostic } from "./financial-insights";
import type { FinancialControl } from "./financial-controls";

export type IndicatorCategoryKey = "rentabilite" | "equilibre" | "liquidite" | "cycle" | "flux";

export interface IndicatorCategoryMeta {
  key: IndicatorCategoryKey;
  label: string;
  shortLabel: string;
  description: string;
  ids: IndicatorId[];
}

export const INDICATOR_CATEGORIES: IndicatorCategoryMeta[] = [
  {
    key: "rentabilite",
    label: "Rentabilité & marges",
    shortLabel: "Rentabilité",
    description: "Croissance, marges d’exploitation, poids des charges et rentabilité des capitaux.",
    ids: [
      "IND001", "IND002", "IND003", "IND004", "IND005", "IND006",
      "IND007", "IND008", "IND009", "IND010", "IND011",
    ],
  },
  {
    key: "equilibre",
    label: "Équilibre & trésorerie",
    shortLabel: "Équilibre",
    description: "Autonomie financière, fonds de roulement (FRNG), besoin en fonds de roulement et trésorerie nette.",
    ids: ["IND012", "IND013", "IND014", "IND015", "IND016", "IND017"],
  },
  {
    key: "liquidite",
    label: "Liquidité & solvabilité",
    shortLabel: "Liquidité",
    description: "Couverture des dettes à court terme, endettement financier et capacité de remboursement.",
    ids: ["IND018", "IND019", "IND020", "IND021", "IND022"],
  },
  {
    key: "cycle",
    label: "Cycle d’exploitation",
    shortLabel: "Cycle",
    description: "Délais moyens de rotation des stocks, clients, fournisseurs et cycle de trésorerie.",
    ids: ["IND023", "IND024", "IND025", "IND026", "IND027"],
  },
  {
    key: "flux",
    label: "Flux & autofinancement",
    shortLabel: "Flux",
    description: "Conversion du résultat en trésorerie, flux disponible et capacité d’autofinancement.",
    ids: ["IND028", "IND029", "IND030"],
  },
];

export interface DashboardIndicatorItem {
  id: IndicatorId;
  category: IndicatorCategoryKey;
  name: string;
  value: number | null;
  unit: string;
  status: string;
  formula: string;
  explanation: string;
}

export interface DashboardSigBar {
  key: string;
  name: string;
  value: number;
}

export interface DashboardCycleBar {
  key: IndicatorId;
  name: string;
  days: number;
  kind: "actif" | "fournisseurs" | "net";
}

export interface DashboardImportRow {
  id: string;
  file_name: string;
  status: string;
  version: number;
  is_reference: boolean;
  period_start: string;
  period_end: string;
  validated_at: string | null;
  summary: unknown;
}

export interface StoredDashboardSnapshot {
  engineVersion: string;
  durationMonths: number | null;
  variables: Record<string, number>;
  indicators: FinancialIndicatorSet;
  alerts: FinancialAlert[];
  diagnostics: FinancialDiagnostic[];
  controls: FinancialControl[];
  ready: boolean;
  issues: string[];
  comparisonStatus?: "compare" | "indisponible" | "version_precedente_incompatible" | "aucune_periode_comparable";
  comparisonPeriodEnd?: string | null;
}

export interface DashboardEvolutionPoint {
  periodEnd: string;
  label: string;
  fileName: string;
  version: number;
  revenue: number | null;
  ebitda: number | null;
  netIncome: number | null;
  frng: number | null;
  bfr: number | null;
  netCash: number | null;
  /** True only when no validated balance exists for this expected month. */
  isMissingPeriod?: boolean;
}

export interface DashboardSignalItem {
  id: string;
  kind: "diagnostic" | "alerte";
  name: string;
  severity: "critique" | "attention" | "info";
  message: string;
  recommendation?: string;
}

export interface DashboardDataSummary {
  totalImports: number;
  validatedCount: number;
  pendingCount: number;
  pendingDraftCount: number;
  pendingAnalysisCount: number;
  incompatibleHistoryCount: number;
  latestValidated: DashboardImportRow | null;
  /** Latest usable financial source; may be an explicitly unvalidated analysis preview. */
  latestFinancialImport: DashboardImportRow | null;
  latestSnapshot: StoredDashboardSnapshot | null;
  evolution: DashboardEvolutionPoint[];
  equilibriumBars: Array<{ name: string; value: number }>;
  sigBars: DashboardSigBar[];
  cycleBars: DashboardCycleBar[];
  liquidityBars: Array<{ name: string; value: number; unit: string; status: string }>;
  indicatorsList: DashboardIndicatorItem[];
  indicatorCoverage: {
    calculable: number;
    aVerifier: number;
    indisponible: number;
    total: number;
  };
  signals: DashboardSignalItem[];
  signalCounts: {
    total: number;
    critique: number;
    attention: number;
    info: number;
    diagnostic: number;
    alerte: number;
  };
  controlsSummary: {
    ok: number;
    ecart: number;
    nonCalculable: number;
    critiqueEcart: number;
  };
  comparisonSummary: string;
  highlights: Array<{
    key: string;
    label: string;
    value: number | null;
    unit: string;
    status: string;
    explanation: string;
    variation: number | null;
    variationUnit: "%" | null;
  }>;
}

const SEVERITY_RANK: Record<string, number> = {
  critique: 0,
  attention: 1,
  info: 2,
};

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function shiftIsoDateByYears(value: string, years: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() + years);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

export function formatShortPeriodLabel(periodEnd: string): string {
  const parsed = new Date(`${periodEnd}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return periodEnd;
  return parsed.toLocaleDateString("fr-FR", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

/**
 * Inserts explicit null points between validated monthly periodic balances.
 * The dashboard query is scoped to one-month imports, so every missing calendar
 * month must remain a visible gap instead of being silently bridged by a curve.
 */
function insertMissingMonthlyPeriods(
  points: DashboardEvolutionPoint[],
  _rows: DashboardImportRow[],
): DashboardEvolutionPoint[] {
  if (points.length < 2) return points;
  const ordered = [...points].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const byMonth = new Map(ordered.map((point) => [point.periodEnd.slice(0, 7), point]));
  const complete: DashboardEvolutionPoint[] = [];
  for (let index = 0; index < ordered.length; index += 1) {
    const current = ordered[index]!;
    if (index > 0) {
      const previousDate = new Date(`${ordered[index - 1]!.periodEnd}T00:00:00.000Z`);
      const currentDate = new Date(`${current.periodEnd}T00:00:00.000Z`);
      let cursor = Date.UTC(previousDate.getUTCFullYear(), previousDate.getUTCMonth() + 1, 1);
      const end = Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth(), 1);
      while (cursor < end) {
        const date = new Date(cursor);
        const monthKey = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
        if (!byMonth.has(monthKey)) {
          const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
          complete.push({
            periodEnd: monthEnd,
            label: formatShortPeriodLabel(monthEnd),
            fileName: "",
            version: 0,
            revenue: null,
            ebitda: null,
            netIncome: null,
            frng: null,
            bfr: null,
            netCash: null,
            isMissingPeriod: true,
          });
        }
        cursor = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
      }
    }
    complete.push(current);
  }
  return complete;
}

export function readDashboardSnapshot(summary: unknown): StoredDashboardSnapshot | null {
  if (!summary || typeof summary !== "object") return null;
  const candidate = (summary as Record<string, unknown>)["financialSnapshot"];
  if (!candidate || typeof candidate !== "object") return null;
  const snap = candidate as Partial<StoredDashboardSnapshot>;
  if (
    (snap.engineVersion !== FINANCIAL_ENGINE_VERSION && snap.engineVersion !== "1.3.1") ||
    !snap.variables ||
    !snap.indicators ||
    typeof snap.ready !== "boolean"
  ) {
    return null;
  }
  const isLegacyEngine = snap.engineVersion === "1.3.1";
  const indicators = { ...snap.indicators };
  if (isLegacyEngine) {
    // 1.3.1 treated a single month's result as the cumulative equity balance
    // and used 360-day annual formulas for monthly flows. Keep safe P&L and
    // working-capital figures visible, but suppress affected legacy ratios.
    const unsafeLegacyIndicators: IndicatorId[] = [
      "IND001", "IND002", "IND010", "IND012", "IND013", "IND021", "IND022",
      "IND023", "IND024", "IND025", "IND026", "IND027",
    ];
    for (const id of unsafeLegacyIndicators) {
      const previous = indicators[id];
      if (previous) indicators[id] = {
        ...previous,
        value: null,
        status: "non_calculable",
        explanation: "En attente du recalcul avec le moteur financier actualisé.",
      };
    }
  }
  return {
    engineVersion: snap.engineVersion,
    durationMonths: finiteOrNull(snap.durationMonths),
    variables: snap.variables,
    indicators,
    alerts: Array.isArray(snap.alerts) ? snap.alerts : [],
    diagnostics: Array.isArray(snap.diagnostics) ? snap.diagnostics : [],
    controls: isLegacyEngine
      ? [{
          id: "LEGACY_RECALC",
          name: "Actualisation des contrôles de bilan",
          severity: "attention" as const,
          status: "non_calculable" as const,
          message: "Les contrôles dépendant du résultat cumulé seront actualisés après recalcul de la balance avec le moteur courant.",
        }]
      : Array.isArray(snap.controls) ? snap.controls : [],
    ready: isLegacyEngine ? false : snap.ready,
    issues: [
      ...(Array.isArray(snap.issues) ? snap.issues : []),
      ...(isLegacyEngine ? ["Synthèse historique recalculée partiellement : les ratios dépendant du résultat cumulé et les délais d'activité sont masqués jusqu'au recalcul complet de la balance."] : []),
    ],
    ...(snap.comparisonStatus ? { comparisonStatus: snap.comparisonStatus } : {}),
    comparisonPeriodEnd: snap.comparisonPeriodEnd ?? null,
  };
}

export function financialStatusLabel(status: string | undefined): string {
  const labels: Record<string, string> = {
    calcule: "Calculé",
    a_verifier: "À vérifier",
    non_calculable: "Données indisponibles",
    non_applicable: "Non applicable",
    non_pertinent: "Non pertinent",
    ok: "Conforme",
    ecart: "Écart détecté",
  };
  return status ? labels[status] ?? status.replaceAll("_", " ") : "Indisponible";
}

export function severityLabel(severity: string | undefined): string {
  const labels: Record<string, string> = {
    critique: "Critique",
    bloquant: "Bloquant",
    attention: "Attention",
    a_verifier: "À vérifier",
    info: "Information",
  };
  return severity ? labels[severity] ?? severity.replaceAll("_", " ") : "Information";
}

export function formatDashboardMetric(value: number | null, unit: string, currencyLabel = "FCFA"): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const formatted = value.toLocaleString("fr-FR", { maximumFractionDigits: unit === "FCFA" ? 0 : 2 });
  if (unit === "FCFA") return `${formatted} ${currencyLabel}`;
  if (unit === "%") return `${formatted} %`;
  if (unit === "x") return `${formatted} x`;
  if (unit === "jours") return `${formatted} jours`;
  if (unit === "années") return `${formatted} ans`;
  return formatted;
}

export function formatCompactCurrency(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Md`;
  }
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M`;
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} k`;
  }
  return value.toLocaleString("fr-FR", { maximumFractionDigits: 0 });
}

function variationValue(indicator: FinancialValue | undefined): number | null {
  if (!indicator || indicator.status !== "calcule") return null;
  return finiteOrNull(indicator.value);
}

/**
 * Construit toutes les métriques du cockpit à partir des imports réels de la base.
 * Ne génère jamais de chiffre fictif : toute donnée absente ou incompatible reste null.
 */
export function buildDashboardSummary(rows: DashboardImportRow[]): DashboardDataSummary {
  const validatedRefs = rows
    .filter((row) => row.status === "valide" && row.is_reference)
    .sort((a, b) => a.period_end.localeCompare(b.period_end));

  const pendingDraftCount = rows.filter((row) => row.status === "brouillon").length;
  const pendingAnalysisCount = rows.filter((row) => row.status === "analyse").length;
  const validatedCount = rows.filter((row) => row.status === "valide").length;

  const latestValidated = validatedRefs[validatedRefs.length - 1] ?? null;
  const analyzedImports = rows
    .filter((row) => row.status === "analyse")
    .sort((a, b) => a.period_end.localeCompare(b.period_end));
  const latestAnalyzed = analyzedImports[analyzedImports.length - 1] ?? null;
  const validatedSnapshot = latestValidated ? readDashboardSnapshot(latestValidated.summary) : null;
  const analyzedSnapshot = latestAnalyzed ? readDashboardSnapshot(latestAnalyzed.summary) : null;
  // Show the newest analyzed period as a clearly identified preview when it is
  // at least as recent as the latest validated reference. Never promote it to
  // a validated reference or include it in validated counters.
  const useAnalysisPreview = Boolean(
    latestAnalyzed &&
    (!latestValidated || latestAnalyzed.period_end >= latestValidated.period_end),
  );
  const latestFinancialImport = useAnalysisPreview ? latestAnalyzed : latestValidated;
  const latestSnapshot = useAnalysisPreview ? analyzedSnapshot : validatedSnapshot;

  let incompatibleHistoryCount = 0;
  const evolution: DashboardEvolutionPoint[] = [];

  for (const row of validatedRefs) {
    const snap = readDashboardSnapshot(row.summary);
    if (!snap) {
      incompatibleHistoryCount += 1;
      evolution.push({
        periodEnd: row.period_end,
        label: formatShortPeriodLabel(row.period_end),
        fileName: row.file_name,
        version: row.version,
        revenue: null,
        ebitda: null,
        netIncome: null,
        frng: null,
        bfr: null,
        netCash: null,
      });
      continue;
    }
    evolution.push({
      periodEnd: row.period_end,
      label: formatShortPeriodLabel(row.period_end),
      fileName: row.file_name,
      version: row.version,
      revenue: finiteOrNull(snap.variables["V310"]),
      ebitda: finiteOrNull(snap.variables["V323"]),
      netIncome: finiteOrNull(snap.variables["V342"]),
      frng: finiteOrNull(snap.indicators.IND013?.value),
      bfr: finiteOrNull(snap.indicators.IND016?.value),
      netCash: finiteOrNull(snap.indicators.IND017?.value),
    });
  }

  // A partial snapshot still contains useful, verified P&L and working-capital values.
  // Render those values and hide only the indicators whose dependencies are missing.
  const readySnapshot = latestSnapshot;

  if (useAnalysisPreview && latestFinancialImport && readySnapshot) {
    const previewPoint: DashboardEvolutionPoint = {
      periodEnd: latestFinancialImport.period_end,
      label: formatShortPeriodLabel(latestFinancialImport.period_end),
      fileName: latestFinancialImport.file_name,
      version: latestFinancialImport.version,
      revenue: finiteOrNull(readySnapshot.variables["V310"]),
      ebitda: finiteOrNull(readySnapshot.variables["V323"]),
      netIncome: finiteOrNull(readySnapshot.variables["V342"]),
      frng: finiteOrNull(readySnapshot.indicators.IND013?.value),
      bfr: finiteOrNull(readySnapshot.indicators.IND016?.value),
      netCash: finiteOrNull(readySnapshot.indicators.IND017?.value),
    };
    const existingIndex = evolution.findIndex((point) => point.periodEnd === previewPoint.periodEnd);
    if (existingIndex >= 0) evolution[existingIndex] = previewPoint;
    else evolution.push(previewPoint);
  }

  const equilibriumBars: Array<{ name: string; value: number }> = [];
  if (readySnapshot) {
    const frng = finiteOrNull(readySnapshot.indicators.IND013?.value);
    const bfr = finiteOrNull(readySnapshot.indicators.IND016?.value);
    const tn = finiteOrNull(readySnapshot.indicators.IND017?.value);
    if (frng !== null) equilibriumBars.push({ name: "FRNG", value: frng });
    if (bfr !== null) equilibriumBars.push({ name: "BFR global", value: bfr });
    if (tn !== null) equilibriumBars.push({ name: "Trésorerie nette", value: tn });
  }

  const sigBars: DashboardSigBar[] = [];
  if (readySnapshot) {
    const sigDefs: Array<{ key: string; name: string }> = [
      { key: "V310", name: "CA" },
      { key: "V321", name: "VA" },
      { key: "V323", name: "EBE" },
      { key: "V327", name: "REX" },
      { key: "V342", name: "Résultat net" },
    ];
    for (const def of sigDefs) {
      const val = finiteOrNull(readySnapshot.variables[def.key]);
      if (val !== null) {
        sigBars.push({ key: def.key, name: def.name, value: val });
      }
    }
  }

  const cycleBars: DashboardCycleBar[] = [];
  if (readySnapshot && readySnapshot.engineVersion === FINANCIAL_ENGINE_VERSION) {
    const cycleDefs: Array<{ key: IndicatorId; name: string; kind: DashboardCycleBar["kind"] }> = [
      { key: "IND023", name: "Stocks", kind: "actif" },
      { key: "IND024", name: "Clients", kind: "actif" },
      { key: "IND025", name: "Fournisseurs", kind: "fournisseurs" },
      { key: "IND027", name: "Cycle net", kind: "net" },
    ];
    for (const def of cycleDefs) {
      const val = finiteOrNull(readySnapshot.indicators[def.key]?.value);
      if (val !== null) {
        cycleBars.push({ key: def.key, name: def.name, days: val, kind: def.kind });
      }
    }
  }

  const indicatorsList: DashboardIndicatorItem[] = [];
  const indicatorCoverage = { calculable: 0, aVerifier: 0, indisponible: 0, total: 30 };
  if (readySnapshot) {
    for (const category of INDICATOR_CATEGORIES) {
      for (const id of category.ids) {
        const ind = readySnapshot.indicators[id];
        const status = ind?.status ?? "non_calculable";
        if (status === "calcule") {
          indicatorCoverage.calculable += 1;
        } else if (status === "a_verifier") {
          indicatorCoverage.aVerifier += 1;
        } else {
          indicatorCoverage.indisponible += 1;
        }
        indicatorsList.push({
          id,
          category: category.key,
          name: getFinancialIndicatorName(id),
          value: finiteOrNull(ind?.value),
          unit: ind?.unit ?? "%",
          status,
          formula: getReadableFinancialFormula(id),
          explanation: ind?.explanation || "Indicateur calculé selon le référentiel SYSCOHADA.",
        });
      }
    }
  }

  const liquidityBars: Array<{ name: string; value: number; unit: string; status: string }> = [];
  if (readySnapshot) {
    const defs: Array<{ key: "IND018" | "IND019" | "IND020"; name: string }> = [
      { key: "IND018", name: "Générale" },
      { key: "IND019", name: "Réduite" },
      { key: "IND020", name: "Immédiate" },
    ];
    for (const def of defs) {
      const ind = readySnapshot.indicators[def.key];
      const val = finiteOrNull(ind?.value);
      if (val !== null) {
        liquidityBars.push({ name: def.name, value: val, unit: ind.unit, status: ind.status });
      }
    }
  }

  const signals: DashboardSignalItem[] = [];
  if (readySnapshot) {
    for (const diag of readySnapshot.diagnostics) {
      signals.push({
        id: diag.id,
        kind: "diagnostic",
        name: diag.name,
        severity: diag.severity,
        message: diag.message,
        recommendation: diag.recommendation,
      });
    }
    for (const alert of readySnapshot.alerts) {
      signals.push({
        id: alert.id,
        kind: "alerte",
        name: alert.name,
        severity: alert.severity,
        message: alert.message,
        ...("recommendation" in alert && typeof alert.recommendation === "string"
          ? { recommendation: alert.recommendation }
          : {}),
      });
    }
    signals.sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9));
  }

  const signalCounts = {
    total: signals.length,
    critique: signals.filter((s) => s.severity === "critique").length,
    attention: signals.filter((s) => s.severity === "attention").length,
    info: signals.filter((s) => s.severity === "info").length,
    diagnostic: signals.filter((s) => s.kind === "diagnostic").length,
    alerte: signals.filter((s) => s.kind === "alerte").length,
  };

  const controls = readySnapshot?.controls ?? [];
  const controlsSummary = {
    ok: controls.filter((c) => c.status === "ok").length,
    ecart: controls.filter((c) => c.status === "ecart").length,
    nonCalculable: controls.filter((c) => c.status === "non_calculable").length,
    critiqueEcart: controls.filter((c) => c.status === "ecart" && c.severity === "critique").length,
  };

  const expectedYearOverYearEnd = latestFinancialImport
    ? shiftIsoDateByYears(latestFinancialImport.period_end, -1)
    : null;
  const hasYearOverYearComparison = Boolean(
    readySnapshot?.comparisonStatus === "compare" &&
    readySnapshot.comparisonPeriodEnd &&
    readySnapshot.comparisonPeriodEnd === expectedYearOverYearEnd,
  );
  let comparisonSummary = "Aucune période équivalente de l’exercice précédent n’est disponible pour calculer la croissance annuelle.";
  if (readySnapshot?.comparisonStatus === "compare" && readySnapshot.comparisonPeriodEnd) {
    const compDate = new Date(`${readySnapshot.comparisonPeriodEnd}T00:00:00.000Z`).toLocaleDateString("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: "UTC",
    });
    comparisonSummary = hasYearOverYearComparison
      ? `Comparaison annuelle avec la période équivalente arrêtée au ${compDate}.`
      : `Une période antérieure existe au ${compDate}, mais elle ne correspond pas à la même période de l’exercice précédent. La croissance annuelle reste masquée.`;
  } else if (readySnapshot?.comparisonStatus === "version_precedente_incompatible") {
    comparisonSummary = "Une période antérieure existe, mais elle utilise une ancienne version du moteur financier.";
  } else if (readySnapshot?.comparisonStatus === "indisponible") {
    comparisonSummary = "La comparaison avec la période précédente est temporairement indisponible.";
  }

  const highlights: DashboardDataSummary["highlights"] = [];
  if (readySnapshot) {
    const revenue = finiteOrNull(readySnapshot.variables["V310"]);
    const valueAdded = finiteOrNull(readySnapshot.variables["V321"]);
    const ebitda = finiteOrNull(readySnapshot.variables["V323"]);
    const netIncome = finiteOrNull(readySnapshot.variables["V342"]);
    const caf = finiteOrNull(readySnapshot.variables["V401"]);
    const ind001 = hasYearOverYearComparison ? variationValue(readySnapshot.indicators.IND001) : null;
    const ind008 = readySnapshot.indicators.IND008;
    const ind012 = readySnapshot.indicators.IND012;
    const ind013 = readySnapshot.indicators.IND013;
    const ind016 = readySnapshot.indicators.IND016;
    const ind017 = readySnapshot.indicators.IND017;
    const ind018 = readySnapshot.indicators.IND018;
    const ind021 = readySnapshot.indicators.IND021;

    const cleanExplanation = (ind: FinancialValue | undefined, fallback: string) => {
      const text = ind?.explanation?.trim();
      if (!text || text === "Calcul effectué selon la formule du référentiel.") return fallback;
      return text;
    };

    highlights.push(
      {
        key: "V310",
        label: "Chiffre d'affaires",
        value: revenue,
        unit: "FCFA",
        status: revenue !== null ? "calcule" : "non_calculable",
        explanation: "Ventes de marchandises, production vendue, travaux et produits accessoires.",
        variation: ind001,
        variationUnit: ind001 !== null ? "%" : null,
      },
      {
        key: "V321",
        label: "Valeur ajoutée",
        value: valueAdded,
        unit: "FCFA",
        status: valueAdded !== null ? "calcule" : "non_calculable",
        explanation: "Richesse créée par l’activité après consommation des biens et services externes.",
        variation: null,
        variationUnit: null,
      },
      {
        key: "V323",
        label: "Excédent brut d’exploitation (EBE)",
        value: ebitda,
        unit: "FCFA",
        status: ebitda !== null ? "calcule" : "non_calculable",
        explanation: "Ressource dégagée par l’activité courante avant amortissements, résultat financier et impôts.",
        variation: null,
        variationUnit: null,
      },
      {
        key: "V342",
        label: "Résultat net",
        value: netIncome,
        unit: "FCFA",
        status: netIncome !== null ? "calcule" : "non_calculable",
        explanation: "Résultat final de la période après charges financières, HAO et impôts.",
        variation: null,
        variationUnit: null,
      },
      {
        key: "V401",
        label: "Capacité d’autofinancement (CAF)",
        value: caf,
        unit: "FCFA",
        status: caf !== null ? "calcule" : "non_calculable",
        explanation: "Ressource potentielle générée par l’activité pour financer les investissements et rembourser les emprunts.",
        variation: null,
        variationUnit: null,
      },
      {
        key: "IND008",
        label: "Taux de marge nette",
        value: finiteOrNull(ind008?.value),
        unit: ind008?.unit ?? "%",
        status: ind008?.status ?? "non_calculable",
        explanation: cleanExplanation(ind008, "Résultat net rapporté au chiffre d'affaires."),
        variation: null,
        variationUnit: null,
      },
      {
        key: "IND012",
        label: "Autonomie financière",
        value: finiteOrNull(ind012?.value),
        unit: ind012?.unit ?? "%",
        status: ind012?.status ?? "non_calculable",
        explanation: cleanExplanation(ind012, "Part des capitaux propres dans le total du passif."),
        variation: null,
        variationUnit: null,
      },
      {
        key: "IND013",
        label: "Fonds de roulement (FRNG)",
        value: finiteOrNull(ind013?.value),
        unit: ind013?.unit ?? "FCFA",
        status: ind013?.status ?? "non_calculable",
        explanation: "Ressources stables − emplois stables.",
        variation: null,
        variationUnit: null,
      },
      {
        key: "IND016",
        label: "Besoin en fonds de roulement",
        value: finiteOrNull(ind016?.value),
        unit: ind016?.unit ?? "FCFA",
        status: ind016?.status ?? "non_calculable",
        explanation: "BFR d'exploitation + BFR hors activités ordinaires.",
        variation: null,
        variationUnit: null,
      },
      {
        key: "IND017",
        label: "Trésorerie nette",
        value: finiteOrNull(ind017?.value),
        unit: ind017?.unit ?? "FCFA",
        status: ind017?.status ?? "non_calculable",
        explanation: "Trésorerie-actif − trésorerie-passif.",
        variation: null,
        variationUnit: null,
      },
      {
        key: "IND018",
        label: "Liquidité générale",
        value: finiteOrNull(ind018?.value),
        unit: ind018?.unit ?? "x",
        status: ind018?.status ?? "non_calculable",
        explanation: cleanExplanation(ind018, "Capacité des actifs courants à couvrir les dettes à court terme."),
        variation: null,
        variationUnit: null,
      },
      {
        key: "IND021",
        label: "Ratio d’endettement financier",
        value: finiteOrNull(ind021?.value),
        unit: ind021?.unit ?? "%",
        status: ind021?.status ?? "non_calculable",
        explanation: cleanExplanation(ind021, "Dettes financières rapportées aux capitaux propres."),
        variation: null,
        variationUnit: null,
      },
    );
  }

  return {
    totalImports: rows.length,
    validatedCount,
    pendingCount: pendingDraftCount + pendingAnalysisCount,
    pendingDraftCount,
    pendingAnalysisCount,
    incompatibleHistoryCount,
    latestValidated,
    latestFinancialImport,
    latestSnapshot,
    evolution: insertMissingMonthlyPeriods(evolution, validatedRefs),
    equilibriumBars,
    sigBars,
    cycleBars,
    liquidityBars,
    indicatorsList,
    indicatorCoverage,
    signals,
    signalCounts,
    controlsSummary,
    comparisonSummary,
    highlights,
  };
}
