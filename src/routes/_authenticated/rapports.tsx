import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, CalendarDays, Download, FileText, RefreshCw, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/lib/workspace";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { calculateFinancialIndicators, FINANCIAL_ENGINE_VERSION, getFinancialIndicatorName, type FinancialIndicatorSet, type FinancialPeriod, type IndicatorId } from "@/lib/accounting/financial-engine";
import { evaluateFinancialAlerts, evaluateFinancialDiagnostics } from "@/lib/accounting/financial-insights";
import { evaluateFinancialControls } from "@/lib/accounting/financial-controls";
import { consolidateMonthlyFinancialSources } from "@/lib/accounting/monthly-consolidation";
import { Logo } from "@/components/brand/Logo";
import { severityLabel, financialStatusLabel } from "@/lib/accounting/dashboard-metrics";
import { recalculateFinancialImport } from "@/lib/accounting/financial-import-recalculation";
import { CartesianGrid, Cell, Line, LineChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const Route = createFileRoute("/_authenticated/rapports")({
  head: () => ({ meta: [{ title: "Rapports financiers | FISFIN" }, { name: "description", content: "Générez un rapport financier professionnel à partir de votre dernière balance mensuelle validée." }] }),
  component: FinancialReportsPage,
});

interface ReportSnapshot {
  engineVersion: string;
  ready: boolean;
  variables: Record<string, number>;
  indicators: FinancialIndicatorSet;
  alerts: Array<{ id: string; name: string; severity: string; message: string; recommendation?: string }>;
  diagnostics: Array<{ id: string; name: string; severity: string; message: string; recommendation?: string }>;
  controls: Array<{ id: string; name: string; severity: string; status: string; message: string }>;
  issues: string[];
  history: Array<{ periodEnd: string; revenue: number | null; ebitda: number | null; netIncome: number | null }>;
}

interface ReportImport {
  id: string;
  file_name: string;
  version: number;
  period_start: string;
  period_end: string;
  validated_at: string | null;
  status: "valide" | "analyse";
  is_reference: boolean;
  summary: Record<string, unknown> | null;
  column_mapping: Record<string, unknown> | null;
  excluded_rows: unknown;
}

function money(value: number | null | undefined, currency: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Non disponible";
  return value.toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " " + currency;
}

function indicatorValue(value: number | string | null, unit: string, currency: string) {
  if (value === null || value === undefined) return "Non disponible";
  if (typeof value !== "number") return value;
  const formatted = value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  if (unit === "FCFA") return formatted + " " + currency;
  if (unit === "%") return formatted + " %";
  if (unit === "x") return formatted + " x";
  if (unit === "jours") return formatted + " jours";
  if (unit === "années") return formatted + " ans";
  return formatted;
}

function dateLabel(value: string | null | undefined) {
  if (!value) return "Date non disponible";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("fr-FR");
}

function ReportPageHeader({ page, title }: { page: string; title: string }) {
  return (
    <header className="fisfin-page-header flex items-center justify-between gap-4 border-b-2 border-[#0B3A75] pb-4">
      <div className="flex items-center gap-3">
        <div className="rounded-lg bg-white p-1"><Logo className="h-10 w-auto" /></div>
        <div><p className="text-lg font-extrabold tracking-wide text-[#082B59]">FISFIN</p><p className="text-[9px] text-slate-500">Votre gestion, simplifiée.</p></div>
      </div>
      <div className="text-right"><p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#1768B5]">Rapport d’analyse financière</p><h2 className="mt-1 text-lg font-extrabold text-[#082B59]">{title}</h2></div>
    </header>
  );
}

function ReportPageFooter({ page }: { page: string }) {
  return <footer className="fisfin-page-footer flex items-center justify-between border-t border-slate-200 pt-3 text-[9px] font-semibold text-slate-500"><span>FISFIN · Finance et suivi financier</span><span>Page {page} / 5</span></footer>;
}

function FinancialReportsPage() {
  const ws = useWorkspace();
  const [imports, setImports] = useState<ReportImport[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ReportSnapshot | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const currency = ws.activeCompany?.currency === "XOF" ? "FCFA" : ws.activeCompany?.currency ?? "FCFA";

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      setImports([]);
      setSelectedId("");
      if (!ws.activeCompany?.id || !ws.activeFiscalYear?.id) {
        setLoading(false);
        return;
      }
      const { data, error: queryError } = await supabase
        .from("balance_imports")
        .select("id, file_name, version, period_start, period_end, validated_at, status, is_reference, summary, column_mapping, excluded_rows")
        .eq("company_id", ws.activeCompany.id)
        .eq("balance_type", "mensuelle")
        .eq("amount_basis", "periodique")
        .in("status", ["valide", "analyse"])
        .gte("period_start", ws.activeFiscalYear.start_date)
        .lte("period_end", ws.activeFiscalYear.end_date)
        .order("period_end", { ascending: false })
        .limit(24);
      if (!active) return;
      if (queryError) {
        setError(queryError.message);
        setLoading(false);
        return;
      }
      // Les versions en analyse sont proposées uniquement comme prévisualisations.
      const rows = ((data ?? []) as unknown as ReportImport[])
        .filter((item) => item.status === "analyse" || item.is_reference)
        .sort((a, b) => b.period_end.localeCompare(a.period_end));
      setImports(rows);
      setSelectedId(rows[0]?.id ?? "");
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id, reload]);

  const selectedImport = useMemo(() => imports.find((item) => item.id === selectedId) ?? null, [imports, selectedId]);

  useEffect(() => {
    let active = true;
    setSnapshot(null);
    setError(null);
    if (!selectedImport) {
      setSnapshotLoading(false);
      return () => { active = false; };
    }
    setSnapshotLoading(true);
    void (async () => {
      // Reprendre exactement le périmètre de consolidation du Tableau de bord :
      // mouvements du compte de résultat du mois sélectionné, résultat cumulé
      // reconstitué depuis janvier et soldes de bilan à la clôture sélectionnée.
      const sources = imports
        .filter((item) => item.period_end <= selectedImport.period_end
          && ((item.status === "valide" && item.is_reference) || item.id === selectedImport.id))
        .sort((a, b) => a.period_end.localeCompare(b.period_end));
      const recalculated = await Promise.all(sources.map(async (item) => ({
        item,
        snapshot: await recalculateFinancialImport(item),
      })));
      const monthlySources = recalculated.map(({ item, snapshot }) => ({
        periodStart: item.period_start,
        periodEnd: item.period_end,
        variables: snapshot.variables,
        openingVariables: snapshot.openingVariables,
        openingBalancesComplete: snapshot.openingBalancesComplete,
        assumedAbsentIds: snapshot.assumedAbsentIds,
        ready: snapshot.ready,
        sourceIssues: snapshot.ready ? [] : snapshot.issues,
      }));
      const consolidated = consolidateMonthlyFinancialSources(
        monthlySources,
        ws.activeFiscalYear!.start_date,
        selectedImport.period_end,
      );
      const financialPeriod: FinancialPeriod = {
        variables: consolidated.variables,
        openingVariables: consolidated.openingVariables,
        openingBalancesComplete: consolidated.openingBalancesComplete,
        durationMonths: consolidated.durationMonths,
        tftProvided: false,
        structurallyAbsentVariables: consolidated.assumedAbsentIds,
        derivedVariableIds: consolidated.derivedIds,
        periodType: "periodique",
        yearToDateNetIncome: consolidated.yearToDateNetIncome,
      };
      const selectedDate = new Date(selectedImport.period_end + "T00:00:00.000Z");
      const previousMonthEnd = new Date(Date.UTC(selectedDate.getUTCFullYear(), selectedDate.getUTCMonth(), 0)).toISOString().slice(0, 10);
      const previous = recalculated.find(({ item }) => item.period_end === previousMonthEnd);
      const previousPeriod: FinancialPeriod | undefined = previous ? {
        variables: previous.snapshot.variables,
        openingVariables: previous.snapshot.openingVariables,
        openingBalancesComplete: previous.snapshot.openingBalancesComplete,
        durationMonths: 1,
        tftProvided: false,
        structurallyAbsentVariables: previous.snapshot.assumedAbsentIds,
        derivedVariableIds: previous.snapshot.derivedIds,
        periodType: "periodique",
      } : undefined;
      const previousIndicators = previousPeriod ? calculateFinancialIndicators(previousPeriod) : undefined;
      const indicators = calculateFinancialIndicators(financialPeriod, previousPeriod);
      const diagnostics = evaluateFinancialDiagnostics(financialPeriod, previousPeriod, indicators, previousIndicators);
      const alerts = evaluateFinancialAlerts(financialPeriod, previousPeriod, indicators, diagnostics);
      const controls = evaluateFinancialControls(financialPeriod, indicators, previousPeriod);
      const blockingControls = controls.filter((item) => item.severity === "critique" && (item.status === "ecart" || (item.id === "CTRL001" && item.status === "non_calculable")));
      const history = recalculated.map(({ item, snapshot }) => ({
        periodEnd: item.period_end,
        revenue: snapshot.variables.V310 ?? null,
        ebitda: snapshot.variables.V323 ?? null,
        netIncome: snapshot.variables.V342 ?? null,
      }));
      const result: ReportSnapshot = {
        engineVersion: FINANCIAL_ENGINE_VERSION,
        ready: consolidated.complete && blockingControls.length === 0,
        variables: consolidated.variables,
        indicators,
        alerts,
        diagnostics,
        controls,
        issues: [...consolidated.issues, ...consolidated.warnings, ...blockingControls.map((item) => item.message)],
        history,
      };
      if (active) setSnapshot(result);
    })().catch((calculationError: unknown) => {
      if (active) setError(calculationError instanceof Error ? calculationError.message : "Le recalcul financier a échoué.");
    }).finally(() => {
      if (active) setSnapshotLoading(false);
    });
    return () => { active = false; };
  }, [selectedImport, imports, ws.activeFiscalYear?.start_date]);
  const alerts = useMemo(() => {
    const ruleAlerts = [
      ...(snapshot?.diagnostics ?? []).map((item) => ({ ...item, kind: "Diagnostic" })),
      ...(snapshot?.alerts ?? []).map((item) => ({ ...item, kind: "Alerte" })),
    ];
    const indicatorWarnings = (["IND013", "IND016", "IND017", "IND018"] as const).flatMap((id) => {
      const indicator = snapshot?.indicators[id];
      if (!indicator || indicator.status !== "a_verifier") return [];
      return [{
        id,
        name: getFinancialIndicatorName(id),
        severity: "attention",
        message: indicator.explanation || "Cet indicateur nécessite une vérification des données comptables.",
        kind: "Indicateur à vérifier",
      }];
    });
    return [...ruleAlerts, ...indicatorWarnings].sort((a, b) =>
      ({ critique: 0, attention: 1, info: 2 }[a.severity as "critique" | "attention" | "info"] ?? 3) -
      ({ critique: 0, attention: 1, info: 2 }[b.severity as "critique" | "attention" | "info"] ?? 3));
  }, [snapshot]);

  const keyMetrics = [
    { label: "Chiffre d’affaires", value: snapshot?.variables.V310, description: "Volume d’activité de la période." },
    { label: "Excédent brut d’exploitation", value: snapshot?.variables.V323, description: "Performance opérationnelle." },
    { label: "Résultat net", value: snapshot?.variables.V342, description: "Résultat après charges et produits." },
    { label: "Capacité d’autofinancement", value: snapshot?.variables.V401, description: "Ressources internes générées." },
  ];
  const canExport = !!snapshot && !!selectedImport && Object.keys(snapshot.variables ?? {}).length > 0;
  const officialReport = !!snapshot?.ready && selectedImport?.status === "valide" && selectedImport.is_reference;
  const performanceHistory = snapshot?.history ?? [];
  const firstPositive = (key: "revenue" | "ebitda" | "netIncome") =>
    performanceHistory.find((point) => typeof point[key] === "number" && point[key]! > 0)?.[key] ?? null;
  const trendBases = {
    revenue: firstPositive("revenue"),
    ebitda: firstPositive("ebitda"),
    netIncome: firstPositive("netIncome"),
  };
  const performanceChartData = performanceHistory.map((point) => ({
    period: new Date(point.periodEnd + "T00:00:00").toLocaleDateString("fr-FR", { month: "short", year: "2-digit" }),
    revenue: trendBases.revenue && typeof point.revenue === "number" ? point.revenue / trendBases.revenue * 100 : null,
    ebitda: trendBases.ebitda && typeof point.ebitda === "number" ? point.ebitda / trendBases.ebitda * 100 : null,
    netIncome: trendBases.netIncome && typeof point.netIncome === "number" ? point.netIncome / trendBases.netIncome * 100 : null,
  }));
  const profitabilityChartData = [
    { label: "Marge commerciale", value: snapshot?.indicators.IND003.status === "calcule" && typeof snapshot.indicators.IND003.value === "number" ? snapshot.indicators.IND003.value : null, fill: "#173E70" },
    { label: "Marge EBE", value: snapshot?.indicators.IND005.status === "calcule" && typeof snapshot.indicators.IND005.value === "number" ? snapshot.indicators.IND005.value : null, fill: "#4B83B8" },
    { label: "Marge nette", value: snapshot?.indicators.IND008.status === "calcule" && typeof snapshot.indicators.IND008.value === "number" ? snapshot.indicators.IND008.value : null, fill: "#B68A36" },
  ].filter((item): item is { label: string; value: number; fill: string } => typeof item.value === "number" && Number.isFinite(item.value));
  const balanceChartData = [
    { label: "FRNG", value: snapshot?.indicators.IND013.status === "calcule" && typeof snapshot.indicators.IND013.value === "number" ? snapshot.indicators.IND013.value : null, fill: "#123B70" },
    { label: "BFR", value: snapshot?.indicators.IND016.status === "calcule" && typeof snapshot.indicators.IND016.value === "number" ? snapshot.indicators.IND016.value : null, fill: "#4B83B8" },
    { label: "Trésorerie nette", value: snapshot?.indicators.IND017.status === "calcule" && typeof snapshot.indicators.IND017.value === "number" ? snapshot.indicators.IND017.value : null, fill: "#B68A36" },
  ].filter((item): item is { label: string; value: number; fill: string } => typeof item.value === "number" && Number.isFinite(item.value));
  const compactMoney = (value: number) => new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(value);

  if (ws.loading || loading) return <div className="space-y-4"><PageHeader title="Rapports" subtitle="Préparation de votre rapport financier…" /><Panel><p className="text-sm text-muted-foreground">Lecture des balances mensuelles et recalcul avec le moteur financier actuel.</p></Panel></div>;
  if (!ws.activeCompany || !ws.activeFiscalYear) return <div className="space-y-4"><PageHeader title="Rapports" subtitle="Entreprise ou exercice non sélectionné." /><Panel><p className="text-sm text-muted-foreground">Sélectionnez une entreprise et un exercice pour générer un rapport.</p></Panel></div>;

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <PageHeader title="Rapports financiers" subtitle="Présentez la situation financière de votre entreprise avec un document clair, prêt à être partagé." />
      </div>

      <section className="print:hidden flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1">
          <label htmlFor="report-period" className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy"><CalendarDays className="h-4 w-4" />Période du rapport</label>
          <select id="report-period" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm sm:max-w-xl" disabled={imports.length === 0}>
            {imports.map((item) => <option key={item.id} value={item.id}>{dateLabel(item.period_start)} au {dateLabel(item.period_end)} · {item.file_name} · V{item.version}{item.status === "analyse" ? " · Prévisualisation" : ""}</option>)}
          </select>
          <p className="mt-2 text-xs text-muted-foreground">Les versions validées sont officielles. Les balances au statut « analyse » sont affichées uniquement comme prévisualisations non définitives.</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}><RefreshCw className="mr-2 h-4 w-4" />Actualiser</Button>
          <Button type="button" variant="brand" disabled={!canExport || snapshotLoading} onClick={() => window.print()}><Download className="mr-2 h-4 w-4" />{officialReport ? "Exporter en PDF" : "Exporter l’aperçu PDF"}</Button>
        </div>
      </section>

      {error && <Panel><p className="text-sm text-destructive">{error}</p></Panel>}

      {imports.length === 0 && !error && (
        <Panel>
          <div className="mx-auto max-w-xl py-8 text-center">
            <FileText className="mx-auto h-10 w-10 text-muted-foreground" />
            <h2 className="mt-4 text-lg font-semibold text-navy">Aucune balance mensuelle disponible</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Aucune balance mensuelle n’a été trouvée pour cet exercice. Importez une balance, contrôlez-la puis validez-la. Une balance au statut « analyse » apparaîtra ici comme prévisualisation, sans être présentée comme une référence officielle.</p>
            <Button asChild variant="brand" className="mt-5"><Link to="/imports"><Upload className="mr-2 h-4 w-4" />Importer une balance</Link></Button>
          </div>
        </Panel>
      )}

      {snapshotLoading && selectedImport && <Panel><p className="text-sm text-muted-foreground">Recalcul des indicateurs avec le moteur financier FISFIN {FINANCIAL_ENGINE_VERSION} à partir des lignes enregistrées…</p></Panel>}

      {selectedImport && !snapshot && !snapshotLoading && (
        <Panel><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600" /><div><h2 className="font-semibold text-navy">Rapport indisponible pour cette version</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">La synthèse financière enregistrée n’est pas compatible avec la version actuelle du moteur. Actualisez l’analyse de la balance dans la page Analyse avant de générer le rapport.</p><Button asChild variant="outline" className="mt-3"><Link to="/analyse-financiere">Ouvrir l’analyse</Link></Button></div></div></Panel>
      )}

      {selectedImport && snapshot && !officialReport && (
        <Panel><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600" /><div><h2 className="font-semibold text-navy">{selectedImport.status === "analyse" ? "Aperçu non officiel" : "Rapport définitif indisponible"}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{selectedImport.status === "analyse" ? "Cette balance est encore au statut analyse. Le document peut servir à vérifier les résultats, mais il ne constitue pas un rapport officiel." : "La balance validée ne satisfait pas encore tous les contrôles de complétude. Le document restera un aperçu tant que les points signalés ne sont pas résolus."}</p><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{snapshot.issues.slice(0, 5).map((issue, index) => <li key={index}>{issue}</li>)}</ul><Button asChild variant="outline" className="mt-3"><Link to="/analyse-financiere">Consulter l’analyse</Link></Button></div></div></Panel>
      )}

      {canExport && selectedImport && snapshot && (
        <article id="fisfin-report" className="fisfin-print-report overflow-hidden rounded-xl border border-slate-200 bg-white text-[#10233F] shadow-xl">
          <section className="fisfin-report-page fisfin-cover relative flex min-h-[900px] flex-col overflow-hidden bg-[#082B59] px-8 py-10 text-white sm:px-12">
            <div className="fisfin-cover-glow" aria-hidden="true" />
            <div className="fisfin-cover-grid" aria-hidden="true" />
            <header className="relative z-10 flex items-center justify-between gap-5 border-b border-white/15 pb-6">
              <div className="flex items-center gap-4">
                <div className="rounded-2xl bg-white p-2.5 shadow-lg"><Logo className="h-14 w-auto" /></div>
                <div><p className="text-2xl font-black tracking-[0.08em]">FISFIN</p><p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-200">Finance et suivi financier</p></div>
              </div>
              <div className="hidden rounded-full border border-white/20 bg-white/10 px-4 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-100 sm:block">Document confidentiel</div>
            </header>
            <div className="relative z-10 flex flex-1 flex-col justify-center py-16">
              <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#A9D2F4]">Rapport de performance · {ws.activeFiscalYear.label}</p>
              <h1 className="mt-8 max-w-2xl text-5xl font-bold leading-[1.08] tracking-tight sm:text-6xl">Rapport d’analyse<br/>financière</h1>
              <div className="mt-8 h-px w-24 bg-[#D9A441]" />
              <p className="mt-6 max-w-xl text-base leading-7 text-blue-100">Analyse de l’activité, de la rentabilité, de la structure financière et des principaux points de vigilance.</p>
              <div className="mt-14 grid max-w-xl grid-cols-2 gap-x-10 gap-y-5 border-t border-white/20 pt-6 text-xs">
                <div><p className="uppercase tracking-wider text-blue-200">Entreprise</p><p className="mt-2 text-base font-semibold text-white">{ws.activeCompany.name}</p></div>
                <div><p className="uppercase tracking-wider text-blue-200">Période</p><p className="mt-2 text-sm font-semibold text-white">{dateLabel(selectedImport.period_start)} au {dateLabel(selectedImport.period_end)}</p></div>
                <div><p className="uppercase tracking-wider text-blue-200">Référentiel</p><p className="mt-2 font-semibold text-white">SYSCOHADA</p></div>
                <div><p className="uppercase tracking-wider text-blue-200">Diffusion</p><p className="mt-2 font-semibold text-white">Confidentielle</p></div>
              </div>
            </div>

            <footer className="relative z-10 mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-[10px] font-semibold text-blue-200"><span>FISFIN · Votre gestion, simplifiée.</span><span>{officialReport ? "Référence validée" : "Prévisualisation non officielle"} · Page 1 / 5</span></footer>
          </section>

          <div className="fisfin-report-pages">
            <section className="fisfin-report-page">
              <ReportPageHeader page="2" title="Synthèse de direction" />
              <div className="mt-8 border-b-2 border-[#0B3A75] pb-5">
                <p className="text-[10px] font-bold uppercase tracking-[.2em] text-slate-500">Note d’analyse financière · Confidentiel</p>
                <h1 className="mt-3 max-w-2xl text-3xl font-bold leading-tight tracking-tight text-[#082B59]">Situation financière et performance</h1>
                <p className="mt-3 text-sm text-slate-600">Analyse de la période {dateLabel(selectedImport.period_start)} au {dateLabel(selectedImport.period_end)} · Référentiel SYSCOHADA</p>
              </div>
              <div className="mt-6 grid grid-cols-1 gap-3 border-b border-slate-300 pb-5 sm:grid-cols-3">
                <div><p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Périmètre</p><p className="mt-1 text-xs font-semibold text-slate-700">{dateLabel(selectedImport.period_start)} au {dateLabel(selectedImport.period_end)}</p></div>
                <div><p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Source</p><p className="mt-1 text-xs font-semibold text-slate-700">Balance mensuelle · V{selectedImport.version}</p></div>
                <div><p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Statut</p><p className="mt-1 text-xs font-semibold text-slate-700">{officialReport ? "Référence validée" : "Prévisualisation non officielle"}</p></div>
              </div>
              <h3 className="mt-7 text-xs font-bold uppercase tracking-[.14em] text-[#082B59]">Résumé de la situation</h3>
              <p className="mt-3 text-sm leading-7 text-slate-700">{ws.activeCompany.name} clôture la période avec un chiffre d’affaires de <strong>{money(snapshot.variables.V310,currency)}</strong>, un excédent brut d’exploitation de <strong>{money(snapshot.variables.V323,currency)}</strong> et un résultat net de <strong>{money(snapshot.variables.V342,currency)}</strong>. La capacité d’autofinancement ressort à <strong>{money(snapshot.variables.V401,currency)}</strong>. Ces agrégats décrivent la performance de la période ; leur interprétation doit être rapprochée de la structure financière et des éléments de vigilance détaillés dans les pages suivantes.</p>
              <table className="mt-6 w-full text-xs"><thead><tr className="border-y border-slate-400 text-left uppercase tracking-wider text-slate-500"><th className="py-3">Indicateur de synthèse</th><th className="py-3 text-right">Valeur</th><th className="py-3 pl-5">Lecture</th></tr></thead>
                <tbody>{keyMetrics.map(metric=><tr key={metric.label} className="border-b border-slate-200"><td className="py-3 font-semibold text-slate-700">{metric.label}</td><td className="py-3 text-right font-bold tabular-nums text-[#082B59]">{money(metric.value,currency)}</td><td className="py-3 pl-5 text-slate-600">{metric.description}</td></tr>)}</tbody></table>
              <div className="mt-6 border-l-[3px] border-[#B68A36] pl-4"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Portée de l’analyse</p><p className="mt-2 text-xs leading-5 text-slate-600">Le présent document constitue une analyse de gestion établie à partir de la balance mensuelle sélectionnée et des périodes de référence disponibles. Il ne constitue ni une certification des comptes, ni une opinion d’audit, ni une attestation de solvabilité.</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="2" /></div>
            </section>
            <section className="fisfin-report-page">
              <ReportPageHeader page="3" title="Activité et rentabilité" />
              <p className="mt-4 text-sm leading-6 text-slate-700">Les soldes intermédiaires de gestion permettent d’examiner la formation du résultat et la contribution des principales étapes de l’activité. Les montants ci-dessous sont ceux reconstitués par le moteur financier FISFIN à partir des mouvements de la période.</p>
              <div className="mt-6"><div className="flex items-end justify-between border-b-2 border-[#0B3A75] pb-2"><h3 className="text-sm font-bold text-[#082B59]">Soldes intermédiaires de gestion</h3><span className="text-[10px] text-slate-500">En {currency}</span></div>
                <table className="mt-1 w-full text-xs"><thead><tr className="border-b border-slate-300 text-left uppercase tracking-wider text-slate-500"><th className="py-3">Agrégat</th><th className="py-3 text-right">Montant</th><th className="py-3 pl-5">Commentaire</th></tr></thead>
                <tbody>{[
                  ["Marge commerciale",snapshot.variables.V304,"Marge dégagée sur les ventes de marchandises."],
                  ["Chiffre d’affaires",snapshot.variables.V310,"Volume des ventes et prestations de la période."],
                  ["Valeur ajoutée",snapshot.variables.V321,"Richesse créée après consommations intermédiaires."],
                  ["Excédent brut d’exploitation",snapshot.variables.V323,"Ressource générée par l’exploitation avant amortissements et éléments financiers."],
                  ["Résultat d’exploitation",snapshot.variables.V327,"Performance de l’activité après charges et dotations d’exploitation."],
                  ["Résultat net",snapshot.variables.V342,"Solde final après éléments HAO, participation et impôt."],
                  ["Capacité d’autofinancement",snapshot.variables.V401,"Ressource potentielle interne générée sur la période."],
                ].map(([label,value,note])=><tr key={String(label)} className="border-b border-slate-200"><td className="py-3 font-semibold text-slate-700">{label}</td><td className="py-3 text-right font-bold tabular-nums text-[#082B59]">{money(typeof value==="number"?value:null,currency)}</td><td className="py-3 pl-5 text-slate-600">{note}</td></tr>)}</tbody></table>
              </div>
              <div className="mt-6 border-y border-slate-200 py-4">
                <div className="flex items-end justify-between gap-3"><div><h3 className="text-sm font-bold text-[#082B59]">Évolution de la performance</h3><p className="mt-1 text-[10px] text-slate-500">Mouvements mensuels issus des balances de référence disponibles</p></div><span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">En {currency}</span></div>
                {performanceChartData.length >= 2 ? <div className="mt-3 h-[172px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={performanceChartData} margin={{ top: 8, right: 12, left: 2, bottom: 0 }}>
                      <CartesianGrid stroke="#E5EAF1" strokeDasharray="3 4" vertical={false} />
                      <XAxis dataKey="period" tick={{ fill: "#64748B", fontSize: 9 }} axisLine={{ stroke: "#CBD5E1" }} tickLine={false} />
                      <YAxis tickFormatter={(value) => String(Math.round(Number(value)))} tick={{ fill: "#64748B", fontSize: 9 }} axisLine={false} tickLine={false} width={34} domain={["auto", "auto"]} />
                      <Tooltip formatter={(value) => typeof value === "number" ? `Indice ${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} (base 100)` : "Non disponible"} contentStyle={{ border: "1px solid #DCE4EF", borderRadius: 8, fontSize: 11 }} />
                      <Line type="monotone" dataKey="revenue" name="Chiffre d’affaires" stroke="#102B5A" strokeWidth={2.5} dot={{ r: 3, fill: "#102B5A" }} connectNulls={false} />
                      <Line type="monotone" dataKey="ebitda" name="EBE" stroke="#3979B9" strokeWidth={2.3} dot={{ r: 3, fill: "#3979B9" }} connectNulls={false} />
                      <Line type="monotone" dataKey="netIncome" name="Résultat net" stroke="#B68A36" strokeWidth={2.3} dot={{ r: 3, fill: "#B68A36" }} connectNulls={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div> : <p className="mt-3 border-l-2 border-slate-300 pl-3 text-xs leading-5 text-slate-600">La comparaison graphique nécessite au moins deux balances mensuelles exploitables. Aucun historique fictif n’est ajouté.</p>}
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[9px] font-semibold text-slate-600"><span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#102B5A]" />Chiffre d’affaires</span><span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#3979B9]" />EBE</span><span><i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B68A36]" />Résultat net</span><span className="ml-auto text-slate-500">Base 100 · première valeur positive disponible</span></div>
              </div>
              <div className="mt-5 border-y border-slate-200 py-4">
                <div className="flex items-end justify-between gap-3"><div><h3 className="text-sm font-bold text-[#082B59]">Comparaison des marges</h3><p className="mt-1 text-[10px] text-slate-500">Ratios calculés sur les agrégats disponibles · en %</p></div></div>
                {profitabilityChartData.length >= 2 ? <div className="mt-2 h-[116px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={profitabilityChartData} layout="vertical" margin={{ top: 2, right: 20, left: 8, bottom: 2 }}>
                      <CartesianGrid stroke="#E5EAF1" strokeDasharray="3 4" horizontal={false} />
                      <XAxis type="number" tickFormatter={(value) => `${value}%`} tick={{ fill: "#64748B", fontSize: 9 }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="label" width={116} tick={{ fill: "#52647F", fontSize: 9 }} axisLine={false} tickLine={false} />
                      <Tooltip formatter={(value) => `${Number(value).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`} contentStyle={{ border: "1px solid #DCE4EF", borderRadius: 8, fontSize: 11 }} />
                      <Bar dataKey="value" name="Marge" radius={[0, 3, 3, 0]}>{profitabilityChartData.map((entry) => <Cell key={entry.label} fill={entry.fill} />)}</Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div> : <p className="mt-2 text-xs text-slate-600">Les marges ne sont pas suffisamment documentées pour établir une comparaison graphique fiable.</p>}
              </div>
              <div className="mt-5"><h3 className="border-b-2 border-[#0B3A75] pb-2 text-sm font-bold text-[#082B59]">Ratios de rentabilité</h3>
                <table className="mt-1 w-full text-xs"><thead><tr className="border-b border-slate-300 text-left uppercase tracking-wider text-slate-500"><th className="py-3">Ratio</th><th className="py-3 text-right">Résultat</th><th className="py-3 pl-5">Base de calcul</th></tr></thead>
                <tbody>{[
                  ["Taux de marge commerciale","IND003","Marge commerciale / ventes de marchandises"],
                  ["Taux de valeur ajoutée","IND004","Valeur ajoutée / chiffre d’affaires"],
                  ["Marge d’EBE","IND005","EBE / chiffre d’affaires"],
                  ["Marge nette","IND008","Résultat net / chiffre d’affaires"],
                  ["Rentabilité financière","IND010","Résultat net / capitaux propres selon référentiel"],
                  ["Rentabilité économique","IND011","Résultat d’exploitation / total actif"],
                ].map(([label,id,formula])=>{const v=snapshot.indicators[id as IndicatorId];return <tr key={id} className="border-b border-slate-200"><td className="py-2.5 font-semibold text-slate-700">{label}</td><td className="py-2.5 text-right font-bold tabular-nums text-[#082B59]">{indicatorValue(v.value,v.unit,currency)}</td><td className="py-2.5 pl-5 text-slate-600">{formula}</td></tr>})}</tbody></table>
              </div>
              <div className="mt-5 bg-[#F3F6FA] px-4 py-3"><p className="text-[10px] font-bold uppercase tracking-wider text-[#082B59]">Lecture du résultat</p><p className="mt-1 text-xs leading-5 text-slate-700">{snapshot.indicators.IND008.value===null?"La marge nette ne peut pas être déterminée avec les données disponibles.":"La marge nette s’établit à "+snapshot.indicators.IND008.value.toLocaleString("fr-FR",{maximumFractionDigits:2})+" %. Elle mesure la part du chiffre d’affaires conservée sous forme de résultat net ; elle doit être appréciée conjointement avec les marges intermédiaires et la structure des charges."}</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="3" /></div>
            </section>
            <section className="fisfin-report-page">
              <ReportPageHeader page="4" title="Structure financière" />
              <p className="mt-4 text-sm leading-6 text-slate-700">L’analyse fonctionnelle met en relation les ressources stables, les emplois durables et les besoins de financement du cycle d’exploitation. Elle permet d’apprécier les équilibres à la clôture, sous réserve de la disponibilité des postes comptables nécessaires.</p>
              <div className="mt-6"><h3 className="border-b-2 border-[#0B3A75] pb-2 text-sm font-bold text-[#082B59]">Principaux agrégats d’équilibre</h3>
                <table className="mt-1 w-full text-xs"><thead><tr className="border-b border-slate-300 text-left uppercase tracking-wider text-slate-500"><th className="py-3">Indicateur</th><th className="py-3 text-right">Montant / ratio</th><th className="py-3 pl-5">Statut</th></tr></thead>
                <tbody>{(["IND013","IND014","IND016","IND017","IND018"] as IndicatorId[]).map(id=>{const v=snapshot.indicators[id];return <tr key={id} className="border-b border-slate-200"><td className="py-3 font-semibold text-slate-700">{getFinancialIndicatorName(id)}</td><td className="py-3 text-right font-bold tabular-nums text-[#082B59]">{indicatorValue(v.value,v.unit,currency)}</td><td className="py-3 pl-5 text-slate-600">{financialStatusLabel(v.status)}</td></tr>})}</tbody></table>
              </div>
              <div className="mt-6 border-y border-slate-200 py-4">
                <div className="flex items-end justify-between gap-3"><div><h3 className="text-sm font-bold text-[#082B59]">Lecture des équilibres financiers</h3><p className="mt-1 text-[10px] text-slate-500">Montants calculables à la clôture · {currency}</p></div></div>
                {balanceChartData.length === 3 ? <div className="mt-3 h-[150px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={balanceChartData} margin={{ top: 8, right: 12, left: 2, bottom: 0 }}>
                      <CartesianGrid stroke="#E5EAF1" strokeDasharray="3 4" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: "#52647F", fontSize: 9 }} axisLine={{ stroke: "#CBD5E1" }} tickLine={false} />
                      <YAxis tickFormatter={compactMoney} tick={{ fill: "#64748B", fontSize: 9 }} axisLine={false} tickLine={false} width={48} />
                      <Tooltip formatter={(value) => money(typeof value === "number" ? value : Number(value), currency)} contentStyle={{ border: "1px solid #DCE4EF", borderRadius: 8, fontSize: 11 }} />
                      <Bar dataKey="value" name="Montant" radius={[3, 3, 0, 0]}>{balanceChartData.map((entry) => <Cell key={entry.label} fill={entry.fill} />)}</Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div> : <p className="mt-3 border-l-2 border-slate-300 pl-3 text-xs leading-5 text-slate-600">Le diagramme est volontairement suspendu : FRNG, BFR global et trésorerie nette ne sont pas tous calculables avec les postes actuellement disponibles.</p>}
              </div>
              <div className="mt-6"><h3 className="border-b-2 border-[#0B3A75] pb-2 text-sm font-bold text-[#082B59]">Structure du financement</h3>
                <table className="mt-1 w-full text-xs"><thead><tr className="border-b border-slate-300 text-left uppercase tracking-wider text-slate-500"><th className="py-3">Poste de bilan</th><th className="py-3 text-right">Montant</th><th className="py-3 pl-5">Lecture</th></tr></thead>
                <tbody>{[
                  ["Actif immobilisé net","V109","Emplois durables."],
                  ["Ressources stables","V215","Capitaux propres et ressources financières stables."],
                  ["Actif circulant","V117","Actifs liés au cycle d’exploitation."],
                  ["Passif circulant","V221","Dettes liées au cycle d’exploitation et autres dettes à court terme."],
                  ["Trésorerie-actif","V121","Disponibilités et assimilés à l’actif."],
                  ["Trésorerie-passif","V224","Concours bancaires et trésorerie-passif."],
                ].map(([label,id,note])=><tr key={id} className="border-b border-slate-200"><td className="py-2.5 font-semibold text-slate-700">{label}</td><td className="py-2.5 text-right font-bold tabular-nums text-[#082B59]">{money(snapshot.variables[id],currency)}</td><td className="py-2.5 pl-5 text-slate-600">{note}</td></tr>)}</tbody></table>
              </div>
              <div className="mt-5 border-l-[3px] border-[#B68A36] pl-4"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Principe de cohérence</p><p className="mt-1 text-xs leading-5 text-slate-700">Lorsque les trois agrégats sont calculables, la trésorerie nette doit être cohérente avec la différence entre FRNG et BFR global. Les indicateurs indisponibles ne sont ni assimilés à zéro ni remplacés par une estimation.</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="4" /></div>
            </section>
            <section className="fisfin-report-page">
              <ReportPageHeader page="5" title="Risques et conclusion" />
              <p className="mt-4 text-sm leading-6 text-slate-700">La conclusion ci-dessous reprend les alertes et contrôles issus du moteur FISFIN. Elle ne dépasse pas le périmètre des informations disponibles et ne vaut pas certification des comptes.</p>
              <div className="mt-6"><h3 className="border-b-2 border-[#0B3A75] pb-2 text-sm font-bold text-[#082B59]">Constats et points de vigilance</h3>
                {alerts.length>0?<table className="mt-1 w-full text-xs"><thead><tr className="border-b border-slate-300 text-left uppercase tracking-wider text-slate-500"><th className="py-3">Constat</th><th className="py-3">Niveau</th><th className="py-3 pl-4">Analyse / incidence</th></tr></thead><tbody>{alerts.slice(0,5).map(item=><tr key={item.id} className="border-b border-slate-200 align-top"><td className="py-3 pr-3 font-semibold text-slate-700">{item.name}</td><td className="py-3 pr-3 font-bold text-slate-700">{severityLabel(item.severity)}</td><td className="py-3 pl-4 leading-5 text-slate-600">{item.message}</td></tr>)}</tbody></table>:<p className="mt-3 text-xs leading-6 text-slate-700">Aucune alerte prioritaire n’a été produite par les diagnostics et contrôles exécutés. Cette absence de signal doit être comprise dans les limites des postes effectivement exploitables.</p>}
              </div>
              <div className="mt-6"><h3 className="border-b-2 border-[#0B3A75] pb-2 text-sm font-bold text-[#082B59]">Contrôles financiers</h3>
                <table className="mt-1 w-full text-xs"><thead><tr className="border-b border-slate-300 text-left uppercase tracking-wider text-slate-500"><th className="py-2.5">Contrôle</th><th className="py-2.5">Résultat</th><th className="py-2.5 pl-4">Observation</th></tr></thead><tbody>{snapshot.controls.slice(0,4).map(item=><tr key={item.id} className="border-b border-slate-200"><td className="py-2.5 font-semibold text-slate-700">{item.name}</td><td className="py-2.5 font-bold text-slate-700">{severityLabel(item.severity)} · {financialStatusLabel(item.status)}</td><td className="py-2.5 pl-4 text-slate-600">{item.message}</td></tr>)}</tbody></table>
              </div>
              <div className="mt-6"><h3 className="border-b-2 border-[#0B3A75] pb-2 text-sm font-bold text-[#082B59]">Actions de gestion à prioriser</h3>
                {alerts.length>0?<ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-5 text-slate-700">{alerts.slice(0,3).map(item=><li key={item.id}><strong>{item.name}.</strong> {item.recommendation||item.message}</li>)}</ol>:<p className="mt-3 text-xs leading-5 text-slate-700">Maintenir le suivi mensuel des marges, du cycle d’exploitation et de la trésorerie ; documenter les écarts significatifs et rapprocher les agrégats des pièces comptables justificatives.</p>}
              </div>
              <div className="mt-6 border-t border-slate-300 pt-3 text-[10px] leading-5 text-slate-500"><p><strong className="text-slate-700">Sources et méthode :</strong> {selectedImport.file_name}, version V{selectedImport.version} · période {dateLabel(selectedImport.period_start)} au {dateLabel(selectedImport.period_end)} · balance {selectedImport.status==="valide"?"validée":"en analyse"} · moteur financier FISFIN {snapshot.engineVersion} · référentiel SYSCOHADA.</p><p><strong className="text-slate-700">Limite :</strong> les ratios non calculables ou à vérifier sont présentés comme tels. L’analyse dépend de l’exhaustivité et de la qualité de la balance importée.</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="5" /></div>
            </section>
          </div>
        </article>
      )}

      <style>{`
        .fisfin-print-report{background:#e9eef4}
        .fisfin-report-pages{display:flex;flex-direction:column;align-items:center;gap:26px;padding:26px;background:#e9eef4}
        .fisfin-report-page{box-sizing:border-box;position:relative;width:min(100%,794px);min-height:1123px;margin:0 auto;padding:42px 48px 34px;display:flex;flex-direction:column;overflow:visible;background:#fff;color:#24364b;border:1px solid #d5dde7;border-radius:1px;box-shadow:0 12px 34px rgba(8,43,89,.09)}
        .fisfin-cover{width:min(100%,794px);min-height:1123px;border:0;border-radius:1px;background:#082B59!important;color:#fff}
        .fisfin-cover-glow,.fisfin-cover-grid{display:none}
        .fisfin-cover-label{font-size:9px;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:#a9c4df}
        .fisfin-page-header{margin-bottom:16px;padding-bottom:12px;border-color:#cbd5e1;border-bottom-width:1px}
        .fisfin-page-header h2{font-size:17px;letter-spacing:-.02em}
        .fisfin-page-header p{letter-spacing:.08em}
        .fisfin-page-footer{margin-top:auto;padding-top:9px;border-color:#cbd5e1;font-size:8px;letter-spacing:.04em}
        .fisfin-report-page h3{color:#092b53;letter-spacing:-.01em}
        .fisfin-report-page table{border-collapse:collapse;font-variant-numeric:tabular-nums}
        .fisfin-report-page th{font-size:8px;font-weight:800;letter-spacing:.08em}
        .fisfin-report-page th,.fisfin-report-page td{padding-top:7px;padding-bottom:7px}
        .fisfin-report-page tbody tr:nth-child(even){background:#f7f9fc}
        .fisfin-report-page td{line-height:1.45}
        .fisfin-report-page > p{max-width:100%}
        .fisfin-report-page h3{padding-bottom:7px}
        .fisfin-report-page svg{overflow:visible}
        @page{size:A4;margin:0}
        @media print{
          html,body{width:210mm!important;background:#fff!important;margin:0!important;padding:0!important}
          .fisfin-report-pages{display:block;padding:0;background:#fff}
          .fisfin-report-page{width:210mm;height:297mm;min-height:297mm;max-height:297mm;margin:0;padding:12mm 14mm 10mm;border:0;border-radius:0;box-shadow:none;overflow:hidden;page-break-after:always;break-after:page}
          .fisfin-report-page:last-child{page-break-after:auto;break-after:auto}
          .fisfin-cover{width:210mm;height:297mm;min-height:297mm;max-height:297mm;padding:15mm;page-break-after:always;break-after:page;background:#082B59!important}
          body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
          .fisfin-main{padding:0!important}
          .fisfin-print-report{width:210mm;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important}
          .fisfin-page-header,.fisfin-page-footer,.fisfin-report-page table,.fisfin-report-page svg{break-inside:avoid}
          .fisfin-report-page{font-size:10pt}
          .fisfin-report-page .text-sm{font-size:9pt;line-height:1.45}
          .fisfin-report-page .text-xs{font-size:8pt;line-height:1.4}
          .fisfin-report-page .mt-6{margin-top:12px}
          .fisfin-report-page .mt-5{margin-top:10px}
          .fisfin-report-page .mt-4{margin-top:9px}
          .fisfin-report-page .mt-3{margin-top:7px}
          .fisfin-report-page .py-3{padding-top:6px;padding-bottom:6px}
          .fisfin-report-page .py-2\\.5{padding-top:5px;padding-bottom:5px}
          .fisfin-cover-glow,.fisfin-cover-grid{print-color-adjust:exact;-webkit-print-color-adjust:exact}
        }
        @media(max-width:900px){
          .fisfin-report-pages{padding:14px;gap:16px}
          .fisfin-report-page,.fisfin-cover{width:100%;min-height:0;padding:28px 24px 26px;border-radius:8px}
          .fisfin-cover{min-height:760px}
          .fisfin-cover-visual{max-width:330px}
        }
        @media(max-width:600px){
          .fisfin-report-page,.fisfin-cover{padding:22px 18px}
          .fisfin-cover{min-height:900px}
          .fisfin-page-header{align-items:flex-start;gap:10px}
          .fisfin-page-header h2{font-size:15px}
          .fisfin-summary-kpi p:nth-of-type(2){font-size:20px}
        }
      `}</style>
    </div>
  );
}
