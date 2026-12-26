import { describe, expect, it } from "vitest";
import { FINANCIAL_ENGINE_VERSION, calculateFinancialIndicators, type FinancialPeriod } from "./financial-engine";
import {
  INDICATOR_CATEGORIES,
  buildDashboardSummary,
  formatCompactCurrency,
  formatDashboardMetric,
  formatShortPeriodLabel,
  severityLabel,
  type DashboardImportRow,
} from "./dashboard-metrics";
import { formatDate } from "../format";
import { authErrorMessage, dbErrorMessage, monthsBetween, sanitizeSpreadsheetCell } from "../validation";

function makePeriod(revenue: number, netIncome: number, frngTarget: { v215: number; v109: number }, cash: { v121: number; v224: number }): FinancialPeriod {
  return {
    durationMonths: 1,
    periodType: "periodique",
    tftProvided: false,
    variables: {
      V301: revenue * 0.5,
      V302: revenue * 0.2,
      V303: 0,
      V316: 0,
      V317: 0,
      V303: 0,
      V304: revenue * 0.3,
      V310: revenue,
      V312: 0,
      V313: 0,
      V314: 0,
      V315: 0,
      V321: revenue * 0.6,
      V322: revenue * 0.2,
      V323: revenue * 0.15,
      V401: revenue * 0.1,
      V327: revenue * 0.12,
      V339: 0,
      V342: netIncome,
      V109: frngTarget.v109,
      V110: 0,
      V111: 100_000,
      V112: 0,
      V113: 0,
      V114: 0,
      V115: 200_000,
      V116: 0,
      V117: 300_000,
      V121: cash.v121,
      V123: 2_000_000,
      V210: 900_000,
      V214: 300_000,
      V215: frngTarget.v215,
      V216: 0,
      V217: 0,
      V218: 150_000,
      V219: 0,
      V220: 0,
      V221: 150_000,
      V224: cash.v224,
      V226: 2_000_000,
    },
  };
}

function makeImportRow(
  id: string,
  periodStart: string,
  periodEnd: string,
  period: FinancialPeriod,
  options?: {
    status?: string;
    isReference?: boolean;
    engineVersion?: string;
    ready?: boolean;
    previous?: FinancialPeriod;
    comparisonStatus?: "compare" | "indisponible" | "version_precedente_incompatible" | "aucune_periode_comparable";
    comparisonPeriodEnd?: string | null;
    alerts?: unknown[];
    diagnostics?: unknown[];
    controls?: unknown[];
  },
): DashboardImportRow {
  const indicators = calculateFinancialIndicators(period, options?.previous);
  return {
    id,
    file_name: `balance_${periodEnd}.xlsx`,
    status: options?.status ?? "valide",
    version: 1,
    is_reference: options?.isReference ?? true,
    period_start: periodStart,
    period_end: periodEnd,
    validated_at: "2026-02-01T10:00:00.000Z",
    summary: {
      financialSnapshot: {
        engineVersion: options?.engineVersion ?? FINANCIAL_ENGINE_VERSION,
        durationMonths: 1,
        variables: period.variables,
        indicators,
        alerts: options?.alerts ?? [],
        diagnostics: options?.diagnostics ?? [],
        controls: options?.controls ?? [],
        ready: options?.ready ?? true,
        issues: [],
        comparisonStatus: options?.comparisonStatus ?? (options?.previous ? "compare" : "aucune_periode_comparable"),
        comparisonPeriodEnd: options?.comparisonPeriodEnd ?? null,
      },
    },
  };
}

describe("cockpit tableau de bord — métriques réelles", () => {
  it("n'invente aucun indicateur lorsqu'il n'existe aucun import", () => {
    const summary = buildDashboardSummary([]);
    expect(summary.totalImports).toBe(0);
    expect(summary.validatedCount).toBe(0);
    expect(summary.pendingCount).toBe(0);
    expect(summary.latestSnapshot).toBeNull();
    expect(summary.highlights).toEqual([]);
    expect(summary.evolution).toEqual([]);
    expect(summary.equilibriumBars).toEqual([]);
    expect(summary.sigBars).toEqual([]);
    expect(summary.cycleBars).toEqual([]);
    expect(summary.liquidityBars).toEqual([]);
    expect(summary.indicatorsList).toEqual([]);
    expect(summary.indicatorCoverage).toEqual({ calculable: 0, aVerifier: 0, indisponible: 0, total: 30 });
    expect(summary.signals).toEqual([]);
    expect(summary.signalCounts).toEqual({ total: 0, critique: 0, attention: 0, info: 0, diagnostic: 0, alerte: 0 });
  });

  it("répartit les 30 indicateurs (IND001 à IND030) sans doublon ni omission dans les 5 familles", () => {
    const allIds = INDICATOR_CATEGORIES.flatMap((c) => c.ids);
    expect(allIds).toHaveLength(30);
    expect(new Set(allIds).size).toBe(30);
    const expected = Array.from({ length: 30 }, (_, i) => `IND${String(i + 1).padStart(3, "0")}`);
    expect(allIds).toEqual(expected);

    const p1 = makePeriod(1_000_000, 120_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([makeImportRow("val-1", "2026-01-01", "2026-01-31", p1)]);
    expect(summary.indicatorsList).toHaveLength(30);
    expect(summary.indicatorsList.map((i) => i.id)).toEqual(expected);
    expect(summary.indicatorCoverage.total).toBe(30);
    expect(
      summary.indicatorCoverage.calculable +
        summary.indicatorCoverage.aVerifier +
        summary.indicatorCoverage.indisponible,
    ).toBe(30);
    expect(summary.indicatorCoverage.calculable).toBeGreaterThan(15);
  });

  it("présente les soldes SIG comme des valeurs distinctes et calcule le cycle de conversion de trésorerie", () => {
    const p1 = makePeriod(1_000_000, 120_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([makeImportRow("val-1", "2026-01-01", "2026-01-31", p1)]);
    expect(summary.sigBars.map((b) => b.key)).toEqual(["V310", "V321", "V323", "V327", "V342"]);
    expect(summary.sigBars.find((b) => b.key === "V310")?.value).toBe(1_000_000);
    expect(summary.sigBars.find((b) => b.key === "V323")?.value).toBe(150_000);
    expect(summary.sigBars.find((b) => b.key === "V342")?.value).toBe(120_000);
    expect(summary.latestSnapshot?.indicators.IND023.explanation).toContain("Stock de clôture");
    expect(summary.latestSnapshot?.indicators.IND024.explanation).toContain("créances clients de clôture");
    expect(summary.latestSnapshot?.indicators.IND025.explanation).toContain("dettes fournisseurs de clôture");

    expect(summary.cycleBars.map((b) => b.key)).toEqual(["IND023", "IND024", "IND025", "IND027"]);
    expect(summary.cycleBars.find((b) => b.key === "IND025")?.kind).toBe("fournisseurs");
    expect(summary.cycleBars.find((b) => b.key === "IND027")?.kind).toBe("net");
  });

  it("calcule les compteurs en attente sans exposer les brouillons dans les graphiques", () => {
    const p1 = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const rows: DashboardImportRow[] = [
      makeImportRow("draft-1", "2026-01-01", "2026-01-31", p1, { status: "brouillon", isReference: false }),
      makeImportRow("analyse-1", "2026-02-01", "2026-02-28", p1, { status: "analyse", isReference: false }),
      makeImportRow("val-1", "2026-01-01", "2026-01-31", p1, { status: "valide", isReference: true }),
    ];
    const summary = buildDashboardSummary(rows);
    expect(summary.totalImports).toBe(3);
    expect(summary.validatedCount).toBe(1);
    expect(summary.pendingDraftCount).toBe(1);
    expect(summary.pendingAnalysisCount).toBe(1);
    expect(summary.pendingCount).toBe(2);
    expect(summary.latestFinancialImport?.id).toBe("analyse-1");
    expect(summary.latestSnapshot?.ready).toBe(true);
    expect(summary.evolution).toHaveLength(2);
    expect(summary.highlights).toHaveLength(8);
    expect(summary.highlights.find((h) => h.key === "V310")?.value).toBe(1_000_000);
    expect(summary.highlights.find((h) => h.key === "V323")?.value).toBe(150_000);
    expect(summary.highlights.find((h) => h.key === "V401")?.value).toBe(100_000);
    expect(summary.highlights.find((h) => h.key === "IND017")?.value).toBe(250_000);
  });

  it("affiche une balance analysée comme prévisualisation même sans balance mensuelle validée", () => {
    const p1 = makePeriod(6_450_000, 1_775_000, { v215: 24_000_000, v109: 9_125_000 }, { v121: 7_500_000, v224: 475_000 });
    const analyzed = makeImportRow("analyse-mars", "2026-03-01", "2026-03-31", p1, {
      status: "analyse",
      isReference: false,
      ready: true,
    });
    const summary = buildDashboardSummary([analyzed]);
    expect(summary.latestValidated).toBeNull();
    expect(summary.latestFinancialImport?.id).toBe("analyse-mars");
    expect(summary.latestFinancialImport?.status).toBe("analyse");
    expect(summary.latestSnapshot?.ready).toBe(true);
    expect(summary.highlights.find((item) => item.key === "V310")?.value).toBe(6_450_000);
    expect(summary.highlights.find((item) => item.key === "V342")?.value).toBe(1_775_000);
    expect(summary.evolution).toHaveLength(1);
  });

  it("conserve les indicateurs sûrs d'une ancienne synthèse et masque les ratios devenus trompeurs", () => {
    const p1 = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([
      makeImportRow("legacy-analysis", "2026-03-01", "2026-03-31", p1, {
        status: "analyse",
        isReference: false,
        engineVersion: "1.3.1",
      }),
    ]);
    expect(summary.latestSnapshot).not.toBeNull();
    expect(summary.latestSnapshot?.ready).toBe(false);
    expect(summary.highlights.find((item) => item.key === "V310")?.value).toBe(1_000_000);
    expect(summary.highlights.find((item) => item.key === "V342")?.value).toBe(100_000);
    expect(summary.highlights.find((item) => item.key === "IND016")?.value).not.toBeNull();
    expect(summary.highlights.find((item) => item.key === "IND013")?.value).toBeNull();
    expect(summary.highlights.find((item) => item.key === "V310")?.variation).toBeNull();
    expect(summary.cycleBars).toEqual([]);
  });

  it("construit la série d'évolution chronologiquement sans additionner les soldes de clôture", () => {
    const jan = makePeriod(500_000, 50_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 20_000 });
    const feb = makePeriod(1_200_000, 140_000, { v215: 1_250_000, v109: 800_000 }, { v121: 310_000, v224: 10_000 });
    const summary = buildDashboardSummary([
      makeImportRow("feb", "2026-02-01", "2026-02-28", feb),
      makeImportRow("jan", "2026-01-01", "2026-01-31", jan),
    ]);
    expect(summary.evolution.map((p) => p.periodEnd)).toEqual(["2026-01-31", "2026-02-28"]);
    expect(summary.evolution[0]?.netCash).toBe(180_000);
    expect(summary.evolution[1]?.netCash).toBe(300_000);
    expect(summary.highlights.find((h) => h.key === "IND017")?.value).toBe(300_000);
  });

  it("matérialise les mois manquants d'une série mensuelle périodique sans inventer de valeurs", () => {
    const jan = makePeriod(500_000, 50_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 20_000 });
    const mar = makePeriod(1_500_000, 160_000, { v215: 1_300_000, v109: 800_000 }, { v121: 320_000, v224: 10_000 });
    const summary = buildDashboardSummary([
      makeImportRow("mar", "2026-03-01", "2026-03-31", mar),
      makeImportRow("jan", "2026-01-01", "2026-01-31", jan),
    ]);
    expect(summary.evolution.map((point) => point.periodEnd)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(summary.evolution[1]?.isMissingPeriod).toBe(true);
    expect(summary.evolution[1]?.revenue).toBeNull();
    expect(summary.evolution[1]?.netCash).toBeNull();
    expect(summary.evolution[2]?.revenue).toBe(1_500_000);
  });

  it("complète plusieurs mois absents lorsque la cadence mensuelle est établie", () => {
    const jan = makePeriod(500_000, 50_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 20_000 });
    const feb = makePeriod(800_000, 80_000, { v215: 1_220_000, v109: 800_000 }, { v121: 220_000, v224: 20_000 });
    const jun = makePeriod(2_000_000, 200_000, { v215: 1_400_000, v109: 800_000 }, { v121: 400_000, v224: 10_000 });
    const summary = buildDashboardSummary([
      makeImportRow("jun", "2026-06-01", "2026-06-30", jun),
      makeImportRow("feb", "2026-02-01", "2026-02-28", feb),
      makeImportRow("jan", "2026-01-01", "2026-01-31", jan),
    ]);
    expect(summary.evolution.map((point) => point.periodEnd)).toEqual([
      "2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30",
    ]);
    expect(summary.evolution.slice(2, 5).every((point) => point.isMissingPeriod && point.revenue === null)).toBe(true);
  });

  it("ne crée pas de mois manquants entre deux périodes mensuelles consécutives", () => {
    const q1 = makePeriod(500_000, 50_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 20_000 });
    const q2 = makePeriod(1_500_000, 160_000, { v215: 1_300_000, v109: 800_000 }, { v121: 320_000, v224: 10_000 });
    const summary = buildDashboardSummary([
      makeImportRow("feb", "2026-02-01", "2026-02-28", q2),
      makeImportRow("jan", "2026-01-01", "2026-01-31", q1),
    ]);
    expect(summary.evolution).toHaveLength(2);
    expect(summary.evolution.map((point) => point.periodEnd)).toEqual(["2026-01-31", "2026-02-28"]);
    expect(summary.evolution.every((point) => !point.isMissingPeriod)).toBe(true);
  });

  it("conserve tous les imports reçus sans plafond artificiel de 100 lignes", () => {
    const period = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const rows = Array.from({ length: 125 }, (_, index) =>
      makeImportRow(`val-${index}`, "2026-01-01", "2026-01-31", period),
    );
    const summary = buildDashboardSummary(rows);
    expect(summary.totalImports).toBe(125);
    expect(summary.validatedCount).toBe(125);
    expect(summary.evolution).toHaveLength(125);
  });

  it("expose les variations N-1 uniquement lorsqu'elles sont réellement calculées", () => {
    const prev = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 0 });
    const curr = makePeriod(1_250_000, 150_000, { v215: 1_300_000, v109: 800_000 }, { v121: 260_000, v224: 0 });
    const withPrev = buildDashboardSummary([
      makeImportRow("curr", "2026-02-01", "2026-02-28", curr, {
        previous: prev,
        comparisonStatus: "compare",
        comparisonPeriodEnd: "2026-01-31",
      }),
    ]);
    expect(withPrev.highlights.find((h) => h.key === "V310")?.variation).toBeNull();
    expect(withPrev.highlights.find((h) => h.key === "V342")?.variation).toBeNull();
    expect(withPrev.evolution[0]?.ebitda).toBeCloseTo(1_250_000 * 0.15, 2);
    expect(withPrev.comparisonSummary).toContain("31/01/2026");

    const withoutPrev = buildDashboardSummary([makeImportRow("curr", "2026-02-01", "2026-02-28", curr)]);
    expect(withoutPrev.highlights.find((h) => h.key === "V310")?.variation).toBeNull();
    expect(withoutPrev.highlights.find((h) => h.key === "V342")?.variation).toBeNull();
  });

  it("n'affiche la croissance annuelle que pour le même mois de l'exercice précédent", () => {
    const previous = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 0 });
    const current = makePeriod(1_250_000, 150_000, { v215: 1_300_000, v109: 800_000 }, { v121: 260_000, v224: 0 });
    const summary = buildDashboardSummary([
      makeImportRow("march-2026", "2026-03-01", "2026-03-31", current, {
        previous,
        comparisonStatus: "compare",
        comparisonPeriodEnd: "2025-03-31",
      }),
    ]);
    expect(summary.highlights.find((item) => item.key === "V310")?.variation).toBeCloseTo(25, 6);
  });

  it("ignore les instantanés produits par une ancienne version du moteur", () => {
    const p1 = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([
      makeImportRow("old", "2026-01-01", "2026-01-31", p1, { engineVersion: "0.0.1-legacy" }),
      makeImportRow("new", "2026-02-01", "2026-02-28", p1),
    ]);
    expect(summary.incompatibleHistoryCount).toBe(1);
    expect(summary.evolution).toHaveLength(2);
    expect(summary.evolution[0]?.periodEnd).toBe("2026-01-31");
    expect(summary.evolution[0]?.revenue).toBeNull();
    expect(summary.evolution[1]?.periodEnd).toBe("2026-02-28");
    expect(summary.evolution[1]?.revenue).toBe(1_000_000);
  });

  it("trie les diagnostics et alertes par sévérité (critique > attention > info) et compte les origines", () => {
    const p1 = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([
      makeImportRow("v1", "2026-01-01", "2026-01-31", p1, {
        alerts: [
          { id: "AL1", name: "Info", severity: "info", message: "Message info" },
          { id: "AL2", name: "Critique", severity: "critique", message: "Message critique" },
        ],
        diagnostics: [
          { id: "DR1", name: "Attention", severity: "attention", message: "Message attention", recommendation: "Suivre" },
        ],
        controls: [
          { id: "C1", name: "OK", status: "ok", severity: "info", message: "RAS" },
          { id: "C2", name: "Écart", status: "ecart", severity: "critique", message: "Écart" },
          { id: "C3", name: "NC", status: "non_calculable", severity: "info", message: "Absent" },
        ],
      }),
    ]);
    expect(summary.signals.map((s) => s.severity)).toEqual(["critique", "attention", "info"]);
    expect(summary.signalCounts).toEqual({
      total: 3,
      critique: 1,
      attention: 1,
      info: 1,
      diagnostic: 1,
      alerte: 2,
    });
    expect(summary.controlsSummary).toEqual({ ok: 1, ecart: 1, nonCalculable: 1, critiqueEcart: 1 });
  });

  it("formate correctement les dates UTC et les montants compacts", () => {
    expect(formatShortPeriodLabel("2026-01-01")).toMatch(/janv/i);
    expect(formatDate("2030-01-01")).toBe("1 janvier 2030");
    expect(formatDate("not-a-date")).toBe("Date invalide");
    expect(formatCompactCurrency(2_500_000_000)).toContain("Md");
    expect(formatCompactCurrency(4_200_000)).toContain("M");
    expect(formatCompactCurrency(12_000)).toContain("k");
    expect(formatDashboardMetric(null, "FCFA")).toBe("—");
    expect(formatDashboardMetric(125_000, "FCFA")).toContain("FCFA");
    expect(severityLabel("a_verifier")).toBe("À vérifier");
  });
});

describe("sécurité et cohérence de validation", () => {
  it("calcule monthsBetween en UTC sans décalage de fuseau horaire", () => {
    expect(monthsBetween("2026-01-01", "2026-12-31")).toBe(12);
    expect(monthsBetween("2026-01-01", "2026-01-31")).toBe(1);
    expect(monthsBetween("2025-07-01", "2026-06-30")).toBe(12);
  });

  it("traduit les codes FS010 à FS023 de la base de données", () => {
    expect(dbErrorMessage({ code: "FS010", message: "x" })).toContain("clôturé");
    expect(dbErrorMessage({ code: "FS014", message: "x" })).toContain("remplacement");
    expect(dbErrorMessage({ code: "FS017", message: "x" })).toContain("déjà été importé");
    expect(dbErrorMessage({ code: "FS019", message: "x" })).toContain("Clôture impossible");
    expect(dbErrorMessage({ code: "FS020", message: "x" })).toContain("dates");
    expect(dbErrorMessage({ code: "FS022", message: "x" })).toContain("jamais être supprimé");
    expect(dbErrorMessage({ code: "FS023", message: "x" })).toContain("fichier source");
  });

  it("traduit les erreurs courantes d'authentification Supabase en français", () => {
    expect(authErrorMessage({ message: "Invalid login credentials" })).toContain("incorrect");
    expect(authErrorMessage({ message: "Token has expired" })).toContain("expiré");
    expect(authErrorMessage({ message: "New password should be different from the old password" })).toContain("différent");
  });

  it("neutralise les formules Excel dangereuses (CWE-1236) tout en préservant les nombres", () => {
    expect(sanitizeSpreadsheetCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeSpreadsheetCell("+1+2")).toBe("'+1+2");
    expect(sanitizeSpreadsheetCell("-SUM(A1)")).toBe("'-SUM(A1)");
    expect(sanitizeSpreadsheetCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeSpreadsheetCell("Entreprise Sénégal")).toBe("Entreprise Sénégal");
    expect(sanitizeSpreadsheetCell(-15000)).toBe(-15000);
    expect(sanitizeSpreadsheetCell(null)).toBeNull();
    expect(sanitizeSpreadsheetCell(Number.NaN)).toBeNull();
  });
});
import { describe, expect, it } from "vitest";
import { FINANCIAL_ENGINE_VERSION, calculateFinancialIndicators, type FinancialPeriod } from "./financial-engine";
import {
  INDICATOR_CATEGORIES,
  buildDashboardSummary,
  formatCompactCurrency,
  formatDashboardMetric,
  formatShortPeriodLabel,
  severityLabel,
  type DashboardImportRow,
} from "./dashboard-metrics";
import { formatDate } from "../format";
import { authErrorMessage, dbErrorMessage, monthsBetween, sanitizeSpreadsheetCell } from "../validation";

function makePeriod(revenue: number, netIncome: number, frngTarget: { v215: number; v109: number }, cash: { v121: number; v224: number }): FinancialPeriod {
  return {
    durationMonths: 1,
    periodType: "periodique",
    tftProvided: false,
    variables: {
      V301: revenue * 0.5,
      V302: revenue * 0.2,
      V303: 0,
      V316: 0,
      V317: 0,
      V303: 0,
      V304: revenue * 0.3,
      V310: revenue,
      V312: 0,
      V313: 0,
      V314: 0,
      V315: 0,
      V321: revenue * 0.6,
      V322: revenue * 0.2,
      V323: revenue * 0.15,
      V401: revenue * 0.1,
      V327: revenue * 0.12,
      V339: 0,
      V342: netIncome,
      V109: frngTarget.v109,
      V110: 0,
      V111: 100_000,
      V112: 0,
      V113: 0,
      V114: 0,
      V115: 200_000,
      V116: 0,
      V117: 300_000,
      V121: cash.v121,
      V123: 2_000_000,
      V210: 900_000,
      V214: 300_000,
      V215: frngTarget.v215,
      V216: 0,
      V217: 0,
      V218: 150_000,
      V219: 0,
      V220: 0,
      V221: 150_000,
      V224: cash.v224,
      V226: 2_000_000,
    },
  };
}

function makeImportRow(
  id: string,
  periodStart: string,
  periodEnd: string,
  period: FinancialPeriod,
  options?: {
    status?: string;
    isReference?: boolean;
    engineVersion?: string;
    ready?: boolean;
    previous?: FinancialPeriod;
    comparisonStatus?: "compare" | "indisponible" | "version_precedente_incompatible" | "aucune_periode_comparable";
    comparisonPeriodEnd?: string | null;
    alerts?: unknown[];
    diagnostics?: unknown[];
    controls?: unknown[];
  },
): DashboardImportRow {
  const indicators = calculateFinancialIndicators(period, options?.previous);
  return {
    id,
    file_name: `balance_${periodEnd}.xlsx`,
    status: options?.status ?? "valide",
    version: 1,
    is_reference: options?.isReference ?? true,
    period_start: periodStart,
    period_end: periodEnd,
    validated_at: "2026-02-01T10:00:00.000Z",
    summary: {
      financialSnapshot: {
        engineVersion: options?.engineVersion ?? FINANCIAL_ENGINE_VERSION,
        durationMonths: 1,
        variables: period.variables,
        indicators,
        alerts: options?.alerts ?? [],
        diagnostics: options?.diagnostics ?? [],
        controls: options?.controls ?? [],
        ready: options?.ready ?? true,
        issues: [],
        comparisonStatus: options?.comparisonStatus ?? (options?.previous ? "compare" : "aucune_periode_comparable"),
        comparisonPeriodEnd: options?.comparisonPeriodEnd ?? null,
      },
    },
  };
}

describe("cockpit tableau de bord — métriques réelles", () => {
  it("n'invente aucun indicateur lorsqu'il n'existe aucun import", () => {
    const summary = buildDashboardSummary([]);
    expect(summary.totalImports).toBe(0);
    expect(summary.validatedCount).toBe(0);
    expect(summary.pendingCount).toBe(0);
    expect(summary.latestSnapshot).toBeNull();
    expect(summary.highlights).toEqual([]);
    expect(summary.evolution).toEqual([]);
    expect(summary.equilibriumBars).toEqual([]);
    expect(summary.sigBars).toEqual([]);
    expect(summary.cycleBars).toEqual([]);
    expect(summary.liquidityBars).toEqual([]);
    expect(summary.indicatorsList).toEqual([]);
    expect(summary.indicatorCoverage).toEqual({ calculable: 0, aVerifier: 0, indisponible: 0, total: 30 });
    expect(summary.signals).toEqual([]);
    expect(summary.signalCounts).toEqual({ total: 0, critique: 0, attention: 0, info: 0, diagnostic: 0, alerte: 0 });
  });

  it("répartit les 30 indicateurs (IND001 à IND030) sans doublon ni omission dans les 5 familles", () => {
    const allIds = INDICATOR_CATEGORIES.flatMap((c) => c.ids);
    expect(allIds).toHaveLength(30);
    expect(new Set(allIds).size).toBe(30);
    const expected = Array.from({ length: 30 }, (_, i) => `IND${String(i + 1).padStart(3, "0")}`);
    expect(allIds).toEqual(expected);

    const p1 = makePeriod(1_000_000, 120_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([makeImportRow("val-1", "2026-01-01", "2026-01-31", p1)]);
    expect(summary.indicatorsList).toHaveLength(30);
    expect(summary.indicatorsList.map((i) => i.id)).toEqual(expected);
    expect(summary.indicatorCoverage.total).toBe(30);
    expect(
      summary.indicatorCoverage.calculable +
        summary.indicatorCoverage.aVerifier +
        summary.indicatorCoverage.indisponible,
    ).toBe(30);
    expect(summary.indicatorCoverage.calculable).toBeGreaterThan(15);
  });

  it("présente les soldes SIG comme des valeurs distinctes et calcule le cycle de conversion de trésorerie", () => {
    const p1 = makePeriod(1_000_000, 120_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([makeImportRow("val-1", "2026-01-01", "2026-01-31", p1)]);
    expect(summary.sigBars.map((b) => b.key)).toEqual(["V310", "V321", "V323", "V327", "V342"]);
    expect(summary.sigBars.find((b) => b.key === "V310")?.value).toBe(1_000_000);
    expect(summary.sigBars.find((b) => b.key === "V323")?.value).toBe(150_000);
    expect(summary.sigBars.find((b) => b.key === "V342")?.value).toBe(120_000);
    expect(summary.latestSnapshot?.indicators.IND023.explanation).toContain("Stock de clôture");
    expect(summary.latestSnapshot?.indicators.IND024.explanation).toContain("créances clients de clôture");
    expect(summary.latestSnapshot?.indicators.IND025.explanation).toContain("dettes fournisseurs de clôture");

    expect(summary.cycleBars.map((b) => b.key)).toEqual(["IND023", "IND024", "IND025", "IND027"]);
    expect(summary.cycleBars.find((b) => b.key === "IND025")?.kind).toBe("fournisseurs");
    expect(summary.cycleBars.find((b) => b.key === "IND027")?.kind).toBe("net");
  });

  it("calcule les compteurs en attente sans exposer les brouillons dans les graphiques", () => {
    const p1 = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const rows: DashboardImportRow[] = [
      makeImportRow("draft-1", "2026-01-01", "2026-01-31", p1, { status: "brouillon", isReference: false }),
      makeImportRow("analyse-1", "2026-02-01", "2026-02-28", p1, { status: "analyse", isReference: false }),
      makeImportRow("val-1", "2026-01-01", "2026-01-31", p1, { status: "valide", isReference: true }),
    ];
    const summary = buildDashboardSummary(rows);
    expect(summary.totalImports).toBe(3);
    expect(summary.validatedCount).toBe(1);
    expect(summary.pendingDraftCount).toBe(1);
    expect(summary.pendingAnalysisCount).toBe(1);
    expect(summary.pendingCount).toBe(2);
    expect(summary.latestFinancialImport?.id).toBe("analyse-1");
    expect(summary.latestSnapshot?.ready).toBe(true);
    expect(summary.evolution).toHaveLength(2);
    expect(summary.highlights).toHaveLength(8);
    expect(summary.highlights.find((h) => h.key === "V310")?.value).toBe(1_000_000);
    expect(summary.highlights.find((h) => h.key === "V323")?.value).toBe(150_000);
    expect(summary.highlights.find((h) => h.key === "V401")?.value).toBe(100_000);
    expect(summary.highlights.find((h) => h.key === "IND017")?.value).toBe(250_000);
  });

  it("affiche une balance analysée comme prévisualisation même sans balance mensuelle validée", () => {
    const p1 = makePeriod(6_450_000, 1_775_000, { v215: 24_000_000, v109: 9_125_000 }, { v121: 7_500_000, v224: 475_000 });
    const analyzed = makeImportRow("analyse-mars", "2026-03-01", "2026-03-31", p1, {
      status: "analyse",
      isReference: false,
      ready: true,
    });
    const summary = buildDashboardSummary([analyzed]);
    expect(summary.latestValidated).toBeNull();
    expect(summary.latestFinancialImport?.id).toBe("analyse-mars");
    expect(summary.latestFinancialImport?.status).toBe("analyse");
    expect(summary.latestSnapshot?.ready).toBe(true);
    expect(summary.highlights.find((item) => item.key === "V310")?.value).toBe(6_450_000);
    expect(summary.highlights.find((item) => item.key === "V342")?.value).toBe(1_775_000);
    expect(summary.evolution).toHaveLength(1);
  });

  it("conserve les indicateurs sûrs d'une ancienne synthèse et masque les ratios devenus trompeurs", () => {
    const p1 = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([
      makeImportRow("legacy-analysis", "2026-03-01", "2026-03-31", p1, {
        status: "analyse",
        isReference: false,
        engineVersion: "1.3.1",
      }),
    ]);
    expect(summary.latestSnapshot).not.toBeNull();
    expect(summary.latestSnapshot?.ready).toBe(false);
    expect(summary.highlights.find((item) => item.key === "V310")?.value).toBe(1_000_000);
    expect(summary.highlights.find((item) => item.key === "V342")?.value).toBe(100_000);
    expect(summary.highlights.find((item) => item.key === "IND016")?.value).not.toBeNull();
    expect(summary.highlights.find((item) => item.key === "IND013")?.value).toBeNull();
    expect(summary.highlights.find((item) => item.key === "V310")?.variation).toBeNull();
    expect(summary.cycleBars).toEqual([]);
  });

  it("construit la série d'évolution chronologiquement sans additionner les soldes de clôture", () => {
    const jan = makePeriod(500_000, 50_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 20_000 });
    const feb = makePeriod(1_200_000, 140_000, { v215: 1_250_000, v109: 800_000 }, { v121: 310_000, v224: 10_000 });
    const summary = buildDashboardSummary([
      makeImportRow("feb", "2026-02-01", "2026-02-28", feb),
      makeImportRow("jan", "2026-01-01", "2026-01-31", jan),
    ]);
    expect(summary.evolution.map((p) => p.periodEnd)).toEqual(["2026-01-31", "2026-02-28"]);
    expect(summary.evolution[0]?.netCash).toBe(180_000);
    expect(summary.evolution[1]?.netCash).toBe(300_000);
    expect(summary.highlights.find((h) => h.key === "IND017")?.value).toBe(300_000);
  });

  it("matérialise les mois manquants d'une série mensuelle périodique sans inventer de valeurs", () => {
    const jan = makePeriod(500_000, 50_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 20_000 });
    const mar = makePeriod(1_500_000, 160_000, { v215: 1_300_000, v109: 800_000 }, { v121: 320_000, v224: 10_000 });
    const summary = buildDashboardSummary([
      makeImportRow("mar", "2026-03-01", "2026-03-31", mar),
      makeImportRow("jan", "2026-01-01", "2026-01-31", jan),
    ]);
    expect(summary.evolution.map((point) => point.periodEnd)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(summary.evolution[1]?.isMissingPeriod).toBe(true);
    expect(summary.evolution[1]?.revenue).toBeNull();
    expect(summary.evolution[1]?.netCash).toBeNull();
    expect(summary.evolution[2]?.revenue).toBe(1_500_000);
  });

  it("complète plusieurs mois absents lorsque la cadence mensuelle est établie", () => {
    const jan = makePeriod(500_000, 50_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 20_000 });
    const feb = makePeriod(800_000, 80_000, { v215: 1_220_000, v109: 800_000 }, { v121: 220_000, v224: 20_000 });
    const jun = makePeriod(2_000_000, 200_000, { v215: 1_400_000, v109: 800_000 }, { v121: 400_000, v224: 10_000 });
    const summary = buildDashboardSummary([
      makeImportRow("jun", "2026-06-01", "2026-06-30", jun),
      makeImportRow("feb", "2026-02-01", "2026-02-28", feb),
      makeImportRow("jan", "2026-01-01", "2026-01-31", jan),
    ]);
    expect(summary.evolution.map((point) => point.periodEnd)).toEqual([
      "2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30",
    ]);
    expect(summary.evolution.slice(2, 5).every((point) => point.isMissingPeriod && point.revenue === null)).toBe(true);
  });

  it("ne crée pas de mois manquants entre deux périodes mensuelles consécutives", () => {
    const q1 = makePeriod(500_000, 50_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 20_000 });
    const q2 = makePeriod(1_500_000, 160_000, { v215: 1_300_000, v109: 800_000 }, { v121: 320_000, v224: 10_000 });
    const summary = buildDashboardSummary([
      makeImportRow("feb", "2026-02-01", "2026-02-28", q2),
      makeImportRow("jan", "2026-01-01", "2026-01-31", q1),
    ]);
    expect(summary.evolution).toHaveLength(2);
    expect(summary.evolution.map((point) => point.periodEnd)).toEqual(["2026-01-31", "2026-02-28"]);
    expect(summary.evolution.every((point) => !point.isMissingPeriod)).toBe(true);
  });

  it("conserve tous les imports reçus sans plafond artificiel de 100 lignes", () => {
    const period = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const rows = Array.from({ length: 125 }, (_, index) =>
      makeImportRow(`val-${index}`, "2026-01-01", "2026-01-31", period),
    );
    const summary = buildDashboardSummary(rows);
    expect(summary.totalImports).toBe(125);
    expect(summary.validatedCount).toBe(125);
    expect(summary.evolution).toHaveLength(125);
  });

  it("expose les variations N-1 uniquement lorsqu'elles sont réellement calculées", () => {
    const prev = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 0 });
    const curr = makePeriod(1_250_000, 150_000, { v215: 1_300_000, v109: 800_000 }, { v121: 260_000, v224: 0 });
    const withPrev = buildDashboardSummary([
      makeImportRow("curr", "2026-02-01", "2026-02-28", curr, {
        previous: prev,
        comparisonStatus: "compare",
        comparisonPeriodEnd: "2026-01-31",
      }),
    ]);
    expect(withPrev.highlights.find((h) => h.key === "V310")?.variation).toBeNull();
    expect(withPrev.highlights.find((h) => h.key === "V342")?.variation).toBeNull();
    expect(withPrev.evolution[0]?.ebitda).toBeCloseTo(1_250_000 * 0.15, 2);
    expect(withPrev.comparisonSummary).toContain("31/01/2026");

    const withoutPrev = buildDashboardSummary([makeImportRow("curr", "2026-02-01", "2026-02-28", curr)]);
    expect(withoutPrev.highlights.find((h) => h.key === "V310")?.variation).toBeNull();
    expect(withoutPrev.highlights.find((h) => h.key === "V342")?.variation).toBeNull();
  });

  it("n'affiche la croissance annuelle que pour le même mois de l'exercice précédent", () => {
    const previous = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 200_000, v224: 0 });
    const current = makePeriod(1_250_000, 150_000, { v215: 1_300_000, v109: 800_000 }, { v121: 260_000, v224: 0 });
    const summary = buildDashboardSummary([
      makeImportRow("march-2026", "2026-03-01", "2026-03-31", current, {
        previous,
        comparisonStatus: "compare",
        comparisonPeriodEnd: "2025-03-31",
      }),
    ]);
    expect(summary.highlights.find((item) => item.key === "V310")?.variation).toBeCloseTo(25, 6);
  });

  it("ignore les instantanés produits par une ancienne version du moteur", () => {
    const p1 = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([
      makeImportRow("old", "2026-01-01", "2026-01-31", p1, { engineVersion: "0.0.1-legacy" }),
      makeImportRow("new", "2026-02-01", "2026-02-28", p1),
    ]);
    expect(summary.incompatibleHistoryCount).toBe(1);
    expect(summary.evolution).toHaveLength(2);
    expect(summary.evolution[0]?.periodEnd).toBe("2026-01-31");
    expect(summary.evolution[0]?.revenue).toBeNull();
    expect(summary.evolution[1]?.periodEnd).toBe("2026-02-28");
    expect(summary.evolution[1]?.revenue).toBe(1_000_000);
  });

  it("trie les diagnostics et alertes par sévérité (critique > attention > info) et compte les origines", () => {
    const p1 = makePeriod(1_000_000, 100_000, { v215: 1_200_000, v109: 800_000 }, { v121: 300_000, v224: 50_000 });
    const summary = buildDashboardSummary([
      makeImportRow("v1", "2026-01-01", "2026-01-31", p1, {
        alerts: [
          { id: "AL1", name: "Info", severity: "info", message: "Message info" },
          { id: "AL2", name: "Critique", severity: "critique", message: "Message critique" },
        ],
        diagnostics: [
          { id: "DR1", name: "Attention", severity: "attention", message: "Message attention", recommendation: "Suivre" },
        ],
        controls: [
          { id: "C1", name: "OK", status: "ok", severity: "info", message: "RAS" },
          { id: "C2", name: "Écart", status: "ecart", severity: "critique", message: "Écart" },
          { id: "C3", name: "NC", status: "non_calculable", severity: "info", message: "Absent" },
        ],
      }),
    ]);
    expect(summary.signals.map((s) => s.severity)).toEqual(["critique", "attention", "info"]);
    expect(summary.signalCounts).toEqual({
      total: 3,
      critique: 1,
      attention: 1,
      info: 1,
      diagnostic: 1,
      alerte: 2,
    });
    expect(summary.controlsSummary).toEqual({ ok: 1, ecart: 1, nonCalculable: 1, critiqueEcart: 1 });
  });

  it("formate correctement les dates UTC et les montants compacts", () => {
    expect(formatShortPeriodLabel("2026-01-01")).toMatch(/janv/i);
    expect(formatDate("2030-01-01")).toBe("1 janvier 2030");
    expect(formatDate("not-a-date")).toBe("Date invalide");
    expect(formatCompactCurrency(2_500_000_000)).toContain("Md");
    expect(formatCompactCurrency(4_200_000)).toContain("M");
    expect(formatCompactCurrency(12_000)).toContain("k");
    expect(formatDashboardMetric(null, "FCFA")).toBe("—");
    expect(formatDashboardMetric(125_000, "FCFA")).toContain("FCFA");
    expect(severityLabel("a_verifier")).toBe("À vérifier");
  });
});

describe("sécurité et cohérence de validation", () => {
  it("calcule monthsBetween en UTC sans décalage de fuseau horaire", () => {
    expect(monthsBetween("2026-01-01", "2026-12-31")).toBe(12);
    expect(monthsBetween("2026-01-01", "2026-01-31")).toBe(1);
    expect(monthsBetween("2025-07-01", "2026-06-30")).toBe(12);
  });

  it("traduit les codes FS010 à FS023 de la base de données", () => {
    expect(dbErrorMessage({ code: "FS010", message: "x" })).toContain("clôturé");
    expect(dbErrorMessage({ code: "FS014", message: "x" })).toContain("remplacement");
    expect(dbErrorMessage({ code: "FS017", message: "x" })).toContain("déjà été importé");
    expect(dbErrorMessage({ code: "FS019", message: "x" })).toContain("Clôture impossible");
    expect(dbErrorMessage({ code: "FS020", message: "x" })).toContain("dates");
    expect(dbErrorMessage({ code: "FS022", message: "x" })).toContain("jamais être supprimé");
    expect(dbErrorMessage({ code: "FS023", message: "x" })).toContain("fichier source");
  });

  it("traduit les erreurs courantes d'authentification Supabase en français", () => {
    expect(authErrorMessage({ message: "Invalid login credentials" })).toContain("incorrect");
    expect(authErrorMessage({ message: "Token has expired" })).toContain("expiré");
    expect(authErrorMessage({ message: "New password should be different from the old password" })).toContain("différent");
  });

  it("neutralise les formules Excel dangereuses (CWE-1236) tout en préservant les nombres", () => {
    expect(sanitizeSpreadsheetCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeSpreadsheetCell("+1+2")).toBe("'+1+2");
    expect(sanitizeSpreadsheetCell("-SUM(A1)")).toBe("'-SUM(A1)");
    expect(sanitizeSpreadsheetCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeSpreadsheetCell("Entreprise Sénégal")).toBe("Entreprise Sénégal");
    expect(sanitizeSpreadsheetCell(-15000)).toBe(-15000);
    expect(sanitizeSpreadsheetCell(null)).toBeNull();
    expect(sanitizeSpreadsheetCell(Number.NaN)).toBeNull();
  });
});
