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
import { Logo } from "@/components/brand/Logo";
import { severityLabel, financialStatusLabel } from "@/lib/accounting/dashboard-metrics";
import { recalculateFinancialImport } from "@/lib/accounting/financial-import-recalculation";
import { CartesianGrid, Cell, Legend, Line, LineChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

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

function monthLabel(value: string | null | undefined) {
  if (!value) return "Mois non disponible";
  const date = new Date(value + (value.length === 10 ? "T00:00:00" : ""));
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(date);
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
      // Le rapport porte exclusivement sur le mois sélectionné.
      // Les mouvements des comptes 6–7 restent ceux du mois ; les postes 1–5
      // proviennent des soldes de clôture de la balance mensuelle.
      const sources = imports
        .filter((item) => item.period_end <= selectedImport.period_end
          && ((item.status === "valide" && item.is_reference) || item.id === selectedImport.id))
        .sort((a, b) => a.period_end.localeCompare(b.period_end));
      const recalculated = await Promise.all(sources.map(async (item) => ({
        item,
        snapshot: await recalculateFinancialImport(item),
      })));
      const selectedSource = recalculated.find(({ item }) => item.id === selectedImport.id);
      if (!selectedSource) throw new Error("La balance mensuelle sélectionnée est introuvable.");
      const selectedMonth = selectedSource.snapshot;
      const financialPeriod: FinancialPeriod = {
        variables: selectedMonth.variables,
        openingVariables: selectedMonth.openingVariables,
        openingBalancesComplete: selectedMonth.openingBalancesComplete,
        durationMonths: 1,
        tftProvided: false,
        structurallyAbsentVariables: selectedMonth.assumedAbsentIds,
        derivedVariableIds: selectedMonth.derivedIds,
        periodType: "periodique",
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
        ready: selectedMonth.ready && blockingControls.length === 0,
        variables: selectedMonth.variables,
        indicators,
        alerts,
        diagnostics,
        controls,
        issues: [...selectedMonth.issues, ...blockingControls.map((item) => item.message)],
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
    { label: "Chiffre d’affaires", value: snapshot?.variables.V310, description: "Volume d’activité du mois." },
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
  const revenue = snapshot?.variables.V310;
  const ebitda = snapshot?.variables.V323;
  const netIncome = snapshot?.variables.V342;
  const netMargin = snapshot?.indicators.IND008;
  const ebitdaMargin = snapshot?.indicators.IND005;
  const cashPosition = snapshot?.indicators.IND017;
  const workingCapital = snapshot?.indicators.IND016;
  const executiveCommentary = typeof revenue === "number" && typeof ebitda === "number" && typeof netIncome === "number"
    ? `Sur le mois de ${monthLabel(selectedImport?.period_end)}, l’activité atteint ${money(revenue, currency)}. L’EBE de ${money(ebitda, currency)} représente ${ebitdaMargin?.status === "calcule" && typeof ebitdaMargin.value === "number" ? ebitdaMargin.value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " % du chiffre d’affaires" : "un niveau dont la marge n’est pas calculable avec les données disponibles"}. Après prise en compte des autres produits et charges, le résultat net s’établit à ${money(netIncome, currency)}.`
    : "La lecture de la performance est limitée par l’indisponibilité d’un ou plusieurs agrégats essentiels. Les données manquantes ne sont pas estimées.";
  const profitabilityCommentary = netMargin?.status === "calcule" && typeof netMargin.value === "number"
    ? `La marge nette ressort à ${netMargin.value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %. ${netMargin.value >= 10 ? "Le niveau traduit une capacité bénéficiaire notable sur le mois, à confirmer par le suivi des périodes suivantes." : netMargin.value >= 0 ? "La marge reste positive mais sa solidité dépend de la maîtrise des charges et de la régularité de l’activité." : "La marge négative signale une perte sur le mois et appelle une analyse des charges et des produits exceptionnels."}`
    : "La marge nette ne peut pas être interprétée : le calcul n’est pas disponible pour cette balance.";
  const structureCommentary = cashPosition?.status === "calcule" && typeof cashPosition.value === "number" && workingCapital?.status === "calcule" && typeof workingCapital.value === "number"
    ? `Le BFR ressort à ${indicatorValue(workingCapital.value, workingCapital.unit, currency)} et la trésorerie nette à ${indicatorValue(cashPosition.value, cashPosition.unit, currency)}. ${cashPosition.value >= 0 ? "La trésorerie nette positive constitue un point d’appui à court terme." : "La trésorerie nette négative traduit une tension de financement à court terme."} L’appréciation doit être rapprochée du FRNG et de la composition des actifs et passifs circulants.`
    : "Les équilibres de financement ne peuvent pas être commentés intégralement, car certains agrégats nécessaires ne sont pas calculables.";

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
            {imports.map((item) => <option key={item.id} value={item.id}>{monthLabel(item.period_end)} · {item.file_name} · V{item.version}{item.status === "analyse" ? " · Prévisualisation" : ""}</option>)}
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
        <article id="fisfin-report" className="fisfin-print-report">
          <div className="fisfin-report-pages">
            <section className="fisfin-report-page fisfin-cover">
              <header className="flex items-center justify-between border-b border-[#D7E0EA] pb-7">
                <div className="flex items-center gap-4"><Logo className="h-12 w-auto"/><div><p className="text-[22px] font-extrabold tracking-[.14em] text-[#0B2D57]">FISFIN</p><p className="text-[9px] font-semibold uppercase tracking-[.18em] text-[#73849A]">Finance et suivi financier</p></div></div>
                <span className="border border-[#D7E0EA] px-3 py-2 text-[9px] font-bold uppercase tracking-[.16em] text-[#526780]">Confidentiel</span>
              </header>
              <div className="cover-main">
                <p className="text-[10px] font-bold uppercase tracking-[.22em] text-[#A17D3C]">Rapport mensuel · Analyse financière</p>
                <h1 className="mt-5 max-w-[580px] text-[48px] font-semibold leading-[1.04] tracking-[-.045em] text-[#0B2D57]">Diagnostic<br/>de performance<br/>financière</h1>
                <p className="mt-6 max-w-[510px] text-[15px] leading-7 text-[#526780]">Une lecture structurée de l’activité, de la rentabilité, des équilibres financiers et des principaux points de vigilance.</p>
                <div className="mt-12 grid grid-cols-2 gap-x-10 gap-y-7 border-t border-[#D7E0EA] pt-7">
                  <div><p className="report-label">Entreprise</p><p className="report-cover-value">{ws.activeCompany.name}</p></div>
                  <div><p className="report-label">Période étudiée</p><p className="report-cover-value capitalize">{monthLabel(selectedImport.period_end)}</p></div>
                  <div><p className="report-label">Référentiel</p><p className="report-cover-value">SYSCOHADA</p></div>
                  <div><p className="report-label">Base documentaire</p><p className="report-cover-value">{selectedImport.status==="valide" ? "Balance mensuelle validée" : "Analyse provisoire"}</p></div>
                </div>
              </div>
              <footer className="flex items-center justify-between border-t border-[#D7E0EA] pt-4 text-[9px] font-semibold text-[#73849A]"><span>FISFIN · Document de gestion financière</span><span>01 / 05</span></footer>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="2" title="Synthèse exécutive"/>
              <div className="report-heading"><p className="report-kicker">01 · Vue d’ensemble</p><h1>Les points essentiels du mois</h1><p>{ws.activeCompany.name} · {monthLabel(selectedImport.period_end)} · Montants en {currency}</p></div>
              <div className="report-kpi-grid">{keyMetrics.map((metric,index)=><div key={metric.label} className="report-kpi"><p>{metric.label}</p><strong>{money(metric.value,currency)}</strong><span>{metric.description}</span></div>)}</div>
              <div className="report-section-title"><h3>Appréciation générale</h3><span>Lecture de l’analyste</span></div>
              <p className="report-lead">{executiveCommentary}</p>
              <div className="grid grid-cols-2 gap-4 mt-5">
                <div className="report-insight"><p className="report-kicker">Rentabilité</p><h3>Marge nette</h3><strong>{indicatorValue(snapshot.indicators.IND008.value,snapshot.indicators.IND008.unit,currency)}</strong><p>{profitabilityCommentary}</p></div>
                <div className="report-insight"><p className="report-kicker">Équilibre financier</p><h3>Trésorerie nette</h3><strong>{indicatorValue(snapshot.indicators.IND017.value,snapshot.indicators.IND017.unit,currency)}</strong><p>{structureCommentary}</p></div>
              </div>
              <div className="report-note mt-5"><strong>Statut du document.</strong> {officialReport ? "Les données sont issues de la balance mensuelle validée et désignée comme référence." : "Ce document est une prévisualisation non officielle. Il ne doit pas être utilisé comme rapport définitif."}</div>
              <p className="report-source">Source : {selectedImport.file_name} · Version V{selectedImport.version}. Les constats dépendent de l’exhaustivité et de la qualité de la balance transmise.</p>
              <div className="mt-auto"><ReportPageFooter page="2"/></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="3" title="Activité et rentabilité"/>
              <div className="report-heading"><p className="report-kicker">02 · Formation de la performance</p><h1>Activité et rentabilité opérationnelle</h1><p>Lecture des mouvements du mois · Montants en {currency}</p></div>
              <div className="report-section-title"><h3>Soldes intermédiaires de gestion</h3><span>Compte de résultat mensuel</span></div>
              <table className="report-table"><thead><tr><th>Indicateur</th><th className="text-right">Montant</th></tr></thead><tbody>{[["Marge commerciale","V304"],["Chiffre d’affaires","V310"],["Valeur ajoutée","V321"],["Excédent brut d’exploitation","V323"],["Résultat d’exploitation","V327"],["Résultat net","V342"],["Capacité d’autofinancement","V401"]].map(([label,id])=><tr key={id}><td>{label}</td><td className="text-right font-semibold">{money(snapshot.variables[id],currency)}</td></tr>)}</tbody></table>
              <div className="grid grid-cols-2 gap-4 mt-5">
                <div className="report-chart-panel"><div className="report-section-title"><h3>Comparaison des marges</h3></div>{profitabilityChartData.length>=2?<div className="h-[190px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={profitabilityChartData} layout="vertical" margin={{top:4,right:16,left:5,bottom:4}}><CartesianGrid stroke="#E7ECF2" strokeDasharray="3 3" horizontal={false}/><XAxis type="number" tickFormatter={v=>v+"%"} tick={{fontSize:10,fill:"#718096"}} axisLine={false}/><YAxis type="category" dataKey="label" width={104} tick={{fontSize:9,fill:"#52647A"}} axisLine={false}/><Tooltip formatter={v=>String(v)+" %"}/><Bar dataKey="value" radius={[0,4,4,0]}>{profitabilityChartData.map(item=><Cell key={item.label} fill={item.fill}/>)}</Bar></BarChart></ResponsiveContainer></div>:<p className="report-unavailable">Comparaison indisponible : au moins deux marges doivent être calculables.</p>}</div>
                <div className="report-chart-panel"><div className="report-section-title"><h3>Ratios de rentabilité</h3></div><div className="space-y-3">{[["Marge commerciale","IND003"],["Marge EBE","IND005"],["Marge nette","IND008"],["Rentabilité financière","IND010"],["Rentabilité économique","IND011"]].map(([label,id])=>{const v=snapshot.indicators[id as IndicatorId];return <div key={id} className="report-ratio"><span>{label}</span><strong>{indicatorValue(v.value,v.unit,currency)}</strong></div>})}</div></div>
              </div>
              <div className="report-chart-panel mt-5"><div className="report-section-title"><h3>Trajectoire de la performance</h3><span>Indice 100 au premier mois observé</span></div>{performanceChartData.length>=2?<><div className="h-[235px]"><ResponsiveContainer width="100%" height="100%"><LineChart data={performanceChartData} margin={{top:16,right:22,left:0,bottom:8}}><CartesianGrid stroke="#E6ECF2" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="period" tick={{fontSize:10,fill:"#64748B"}} axisLine={{stroke:"#CBD5E1"}} tickLine={false}/><YAxis tick={{fontSize:10,fill:"#64748B"}} axisLine={false} tickLine={false}/><Tooltip contentStyle={{border:"1px solid #DCE4ED",borderRadius:4,fontSize:11}}/><Legend wrapperStyle={{fontSize:10,paddingTop:10}}/><Line type="monotone" dataKey="revenue" name="Chiffre d’affaires" stroke="#12365F" strokeWidth={3} dot={{r:4,fill:"#12365F"}} connectNulls={false}/><Line type="monotone" dataKey="ebitda" name="EBE" stroke="#4B83B8" strokeWidth={2.5} dot={{r:4,fill:"#4B83B8"}} connectNulls={false}/><Line type="monotone" dataKey="netIncome" name="Résultat net" stroke="#B68A36" strokeWidth={2.5} dot={{r:4,fill:"#B68A36"}} connectNulls={false}/></LineChart></ResponsiveContainer></div><p className="report-chart-caption"><strong>Comment lire ce graphique ?</strong> La base 100 permet de comparer les rythmes d’évolution du chiffre d’affaires, de l’EBE et du résultat net, même si leurs montants sont différents. Une courbe qui progresse plus vite traduit une amélioration relative de l’indicateur concerné.</p></>:<p className="report-unavailable">La tendance ne peut pas encore être établie. Il faut au moins deux mois avec des données comparables. Le rapport présente donc les résultats du mois sans inventer d’historique.</p>}</div>
              <div className="report-note mt-4">{profitabilityCommentary}</div>
              <div className="mt-auto"><ReportPageFooter page="3"/></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="4" title="Structure financière"/>
              <div className="report-heading"><p className="report-kicker">03 · Équilibres de financement</p><h1>Structure financière et trésorerie</h1><p>Soldes de clôture de la balance mensuelle · Référentiel SYSCOHADA</p></div>
              <div className="report-kpi-grid report-kpi-grid-4">{(["IND013","IND016","IND017","IND018"] as IndicatorId[]).map(id=>{const v=snapshot.indicators[id];return <div className="report-kpi" key={id}><p>{getFinancialIndicatorName(id)}</p><strong>{indicatorValue(v.value,v.unit,currency)}</strong><span>{financialStatusLabel(v.status)}</span></div>})}</div>
              <div className="report-chart-panel mt-5"><div className="report-section-title"><h3>Schéma des équilibres financiers</h3><span>Du financement à la trésorerie</span></div>{(["IND013","IND016","IND017"] as IndicatorId[]).every(id=>snapshot.indicators[id].status==="calcule"&&typeof snapshot.indicators[id].value==="number")?<><div className="report-balance-flow"><div className="report-flow-node"><span>Ressources stables nettes</span><strong>{indicatorValue(snapshot.indicators.IND013.value,snapshot.indicators.IND013.unit,currency)}</strong><small>FRNG · marge de sécurité financière</small></div><div className="report-flow-operator">−</div><div className="report-flow-node"><span>Besoin du cycle d’exploitation</span><strong>{indicatorValue(snapshot.indicators.IND016.value,snapshot.indicators.IND016.unit,currency)}</strong><small>BFR · financement nécessaire au cycle</small></div><div className="report-flow-operator">=</div><div className="report-flow-node report-flow-result"><span>Trésorerie nette</span><strong>{indicatorValue(snapshot.indicators.IND017.value,snapshot.indicators.IND017.unit,currency)}</strong><small>TN · solde après financement du BFR</small></div></div><p className="report-chart-caption"><strong>Lecture simple.</strong> Le FRNG représente les ressources durables disponibles pour financer le cycle d’exploitation. Le BFR mesure le besoin généré par ce cycle. Leur différence donne la trésorerie nette : un FRNG supérieur au BFR dégage une trésorerie positive ; dans le cas inverse, le cycle absorbe davantage de ressources.</p></>:<><p className="report-unavailable">Le schéma complet FRNG − BFR = trésorerie nette ne peut pas être établi avec les données disponibles. Les indicateurs calculables restent présentés individuellement ci-dessous.</p><div className="report-balance-flow">{(["IND013","IND016","IND017"] as IndicatorId[]).map(id=>{const v=snapshot.indicators[id];return <div className="report-flow-node" key={id}><span>{getFinancialIndicatorName(id)}</span><strong>{indicatorValue(v.value,v.unit,currency)}</strong><small>{financialStatusLabel(v.status)}</small></div>})}</div></>}</div>
              <div className="grid grid-cols-2 gap-5 mt-5">
                <div><div className="report-section-title"><h3>Postes de bilan</h3></div><table className="report-table"><thead><tr><th>Poste</th><th className="text-right">Montant</th></tr></thead><tbody>{[["Actif immobilisé net","V109"],["Ressources stables","V215"],["Actif circulant","V117"],["Passif circulant","V221"],["Trésorerie-actif","V121"],["Trésorerie-passif","V224"]].map(([label,id])=><tr key={id}><td>{label}</td><td className="text-right font-semibold">{money(snapshot.variables[id],currency)}</td></tr>)}</tbody></table></div>
                <div className="report-insight"><p className="report-kicker">Analyse de structure</p><h3>Financement du cycle d’exploitation</h3><p>{structureCommentary}</p><p className="mt-3 text-[10px] text-[#73849A]">Les postes détaillés sont présentés à titre de lecture et ne remplacent pas le contrôle d’équilibre de la balance.</p></div>
              </div>
              <div className="report-note mt-5"><strong>Point méthodologique.</strong> Les soldes des classes 1 à 5 sont lus à la clôture du mois. Les mouvements des classes 6 et 7 correspondent exclusivement à la période sélectionnée.</div>
              <div className="mt-auto"><ReportPageFooter page="4"/></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="5" title="Risques et conclusion"/>
              <div className="report-heading"><p className="report-kicker">04 · Diagnostic et plan d’action</p><h1>Risques, contrôles et recommandations</h1><p>Priorités de gestion issues des diagnostics et contrôles FISFIN</p></div>
              <div className="report-kpi-grid report-kpi-grid-3"><div className="report-kpi"><p>Alertes et diagnostics</p><strong>{alerts.length}</strong><span>Constats remontés par les règles actives</span></div><div className="report-kpi"><p>Contrôles exécutés</p><strong>{snapshot.controls.length}</strong><span>Contrôles de cohérence</span></div><div className="report-kpi"><p>État du rapport</p><strong className="!text-[17px]">{officialReport?"Validé":"Provisoire"}</strong><span>{officialReport?"Référence mensuelle":"À ne pas diffuser comme rapport définitif"}</span></div></div>
              <div className="report-section-title mt-6"><h3>Constats à traiter en priorité</h3><span>Classés par niveau de gravité</span></div>
              {alerts.length>0?<table className="report-table"><thead><tr><th>Constat</th><th>Niveau</th><th>Observation et incidence</th></tr></thead><tbody>{alerts.slice(0,6).map(item=><tr key={item.id}><td className="font-semibold">{item.name}</td><td><span className="report-severity">{severityLabel(item.severity)}</span></td><td>{item.message}</td></tr>)}</tbody></table>:<p className="report-unavailable">Aucun signal prioritaire n’a été généré par les règles actuellement exécutées. Cette absence ne remplace pas l’examen des comptes et des pièces justificatives.</p>}
              <div className="report-section-title mt-6"><h3>Résultats des contrôles</h3><span>Extrait des contrôles exécutés</span></div>
              <table className="report-table"><thead><tr><th>Contrôle</th><th>Résultat</th><th>Observation</th></tr></thead><tbody>{snapshot.controls.slice(0,6).map(item=><tr key={item.id}><td className="font-semibold">{item.name}</td><td>{financialStatusLabel(item.status)}</td><td>{item.message}</td></tr>)}</tbody></table>
              <div className="report-insight mt-5"><p className="report-kicker">Plan d’action recommandé</p><h3>Priorités de suivi</h3>{alerts.length>0?<ol className="mt-3 list-decimal space-y-2 pl-5 text-[11px] leading-[1.6] text-[#526278]">{alerts.slice(0,4).map(item=><li key={item.id}><strong>{item.name}.</strong> {item.recommendation||item.message}</li>)}</ol>:<p>Maintenir le suivi mensuel des marges, des équilibres de financement et de la trésorerie. Documenter les écarts significatifs et rapprocher les agrégats des justificatifs comptables.</p>}</div>
              <div className="report-source mt-5"><strong>Sources et limites :</strong> {selectedImport.file_name} · version V{selectedImport.version} · {monthLabel(selectedImport.period_end)} · moteur FISFIN {snapshot.engineVersion} · référentiel SYSCOHADA. Les indicateurs indisponibles ne sont pas estimés. Ce rapport constitue un outil d’aide à la décision et non un audit ou une certification des comptes.</div>
              <div className="mt-auto"><ReportPageFooter page="5"/></div>
            </section>
          </div>
        </article>
      )}

      <style>{`
        .fisfin-print-report{background:#eaf0f6;padding:24px 0}
        .fisfin-report-pages{display:flex;flex-direction:column;align-items:center;gap:24px}
        .fisfin-report-page{box-sizing:border-box;position:relative;display:flex;flex-direction:column;width:794px;min-height:1123px;padding:44px 54px 34px;background:#fff;color:#24364b;box-shadow:0 8px 30px rgba(13,37,70,.09);font-family:Inter,ui-sans-serif,system-ui,sans-serif}
        .fisfin-cover{justify-content:space-between;padding:58px 64px 38px;border-top:7px solid #0B2D57}
        .cover-main{margin:auto 0;max-width:650px;padding:64px 0}
        .report-label{font-size:9px;font-weight:800;letter-spacing:.13em;text-transform:uppercase;color:#8996a6}
        .report-cover-value{margin-top:8px;font-size:16px;font-weight:700;color:#173b66}
        .fisfin-page-header{margin-bottom:25px;padding-bottom:14px;border-bottom:1px solid #dbe3ec}
        .fisfin-page-header h2{font-size:15px;letter-spacing:-.02em}
        .fisfin-page-header p{font-size:8px}
        .fisfin-page-footer{margin-top:24px;padding-top:10px;border-top:1px solid #dbe3ec;font-size:8px;color:#8793a3}
        .report-heading{margin-bottom:24px;padding-bottom:17px;border-bottom:1px solid #dbe3ec}
        .report-kicker{font-size:9px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#a17d3c}
        .report-heading h1{margin-top:7px;font-size:27px;font-weight:700;letter-spacing:-.035em;line-height:1.15;color:#0b2d57}
        .report-heading>p:last-child{margin-top:8px;font-size:10px;color:#77869a}
        .report-kpi-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
        .report-kpi-grid-4{grid-template-columns:repeat(2,minmax(0,1fr))}
        .report-kpi-grid-3{grid-template-columns:repeat(3,minmax(0,1fr))}
        .report-kpi{min-height:105px;padding:15px 17px;border:1px solid #dce4ed;border-top:3px solid #173e70;background:#f8fafc}
        .report-kpi p{font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#718096}
        .report-kpi strong{display:block;margin-top:10px;font-size:22px;line-height:1.2;font-weight:750;letter-spacing:-.03em;color:#0b2d57;font-variant-numeric:tabular-nums}
        .report-kpi span{display:block;margin-top:7px;font-size:9px;line-height:1.45;color:#7b8797}
        .report-section-title{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:10px;padding-bottom:8px;border-bottom:2px solid #173e70}
        .report-section-title h3{font-size:11px;font-weight:850;letter-spacing:.07em;text-transform:uppercase;color:#12365f}
        .report-section-title span{font-size:8px;color:#8793a3}
        .report-lead{font-size:12px;line-height:1.8;color:#40536a}
        .report-insight{padding:16px;border:1px solid #dce4ed;background:#f8fafc}
        .report-insight h3{margin-top:7px;font-size:14px;font-weight:750;color:#12365f}
        .report-insight>strong{display:block;margin-top:13px;font-size:22px;font-weight:750;color:#0b2d57}
        .report-insight>p:last-child{margin-top:10px;font-size:10px;line-height:1.7;color:#596b80}
        .report-note{padding:12px 15px;border-left:3px solid #b68a36;background:#f7f5ef;font-size:10px;line-height:1.7;color:#5d625f}
        .report-source{font-size:8px;line-height:1.6;color:#8793a3}
        .report-table{width:100%;border-collapse:collapse;font-size:10px;font-variant-numeric:tabular-nums}
        .report-table thead{background:#f0f4f8}
        .report-table th{padding:10px 9px;text-align:left;font-size:8px;font-weight:850;letter-spacing:.09em;text-transform:uppercase;color:#6e7e92}
        .report-table td{padding:10px 9px;border-bottom:1px solid #e5ebf1;vertical-align:top;line-height:1.5;color:#40536a}
        .report-table tbody tr:nth-child(even){background:#fafbfd}
        .report-chart-panel{padding:15px;border:1px solid #dce4ed;background:#fff}
        .report-ratio{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid #e8edf2;font-size:10px;color:#596b80}
        .report-ratio strong{color:#173e70;font-variant-numeric:tabular-nums}
        .report-unavailable{padding:14px;border-left:3px solid #b68a36;background:#f8f6f1;font-size:10px;line-height:1.7;color:#65748a}
        .report-chart-caption{margin-top:12px;padding:12px 14px;border-left:3px solid #b68a36;background:#f7f9fb;font-size:10px;line-height:1.7;color:#53657b}
        .report-chart-caption strong{color:#173e70}
        .report-balance-flow{display:grid;grid-template-columns:minmax(0,1fr) 24px minmax(0,1fr) 24px minmax(0,1fr);align-items:stretch;gap:8px;padding:12px 0}
        .report-flow-node{display:flex;flex-direction:column;justify-content:center;min-height:120px;padding:14px 12px;border:1px solid #d8e2ec;border-top:4px solid #173e70;background:#f8fafc}
        .report-flow-node:nth-of-type(3){border-top-color:#4b83b8}
        .report-flow-node.report-flow-result{border-top-color:#b68a36;background:#fbfaf6}
        .report-flow-node span{font-size:9px;font-weight:800;line-height:1.4;text-transform:uppercase;letter-spacing:.06em;color:#65758a}
        .report-flow-node strong{margin-top:10px;font-size:17px;line-height:1.25;font-weight:800;color:#12365f;font-variant-numeric:tabular-nums}
        .report-flow-node small{margin-top:8px;font-size:8px;line-height:1.45;color:#7b8797}
        .report-flow-operator{display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;color:#9a793c}
        @media(max-width:600px){.report-balance-flow{grid-template-columns:1fr;gap:6px}.report-flow-operator{min-height:18px}}
        .report-severity{display:inline-block;padding:4px 7px;border-radius:2px;background:#f2f4f7;font-size:8px;font-weight:800;color:#53647a}
        @page{size:A4;margin:0}
        @media print{
          html,body{width:210mm!important;margin:0!important;padding:0!important;background:#fff!important}
          .fisfin-print-report{padding:0!important;background:#fff!important}
          .fisfin-report-pages{display:block;gap:0;padding:0}
          .fisfin-report-page{width:210mm;height:297mm;min-height:297mm;max-height:297mm;padding:12mm 14mm 10mm;box-shadow:none;overflow:hidden;page-break-after:always;break-after:page}
          .fisfin-report-page:last-child{page-break-after:auto;break-after:auto}
          .fisfin-cover{padding:16mm 17mm 12mm;border-top-width:7px}
          body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
          .fisfin-page-header,.fisfin-page-footer,.report-kpi,.report-table tr,.report-chart-panel{break-inside:avoid}
        }
        @media(max-width:850px){
          .fisfin-print-report{padding:12px 0}
          .fisfin-report-page{width:100%;min-height:0;padding:30px 26px}
          .fisfin-cover{min-height:850px;padding:34px 28px}
        }
        @media(max-width:600px){
          .fisfin-report-page{padding:24px 18px}
          .report-heading h1{font-size:23px}
          .report-kpi strong{font-size:18px}
          .report-kpi-grid-3{grid-template-columns:1fr}
        }
      `}</style>
    </div>
  );
}
