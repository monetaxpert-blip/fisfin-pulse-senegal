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
        <div className="print:hidden">
          <Panel><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600" /><div><h2 className="font-semibold text-navy">{selectedImport.status === "analyse" ? "Aperçu non officiel" : "Rapport définitif indisponible"}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{selectedImport.status === "analyse" ? "Cette balance est encore au statut analyse. Le document peut servir à vérifier les résultats, mais il ne constitue pas un rapport officiel." : "La balance validée ne satisfait pas encore tous les contrôles de complétude. Le document restera un aperçu tant que les points signalés ne sont pas résolus."}</p><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{snapshot.issues.slice(0, 5).map((issue, index) => <li key={index}>{issue}</li>)}</ul><Button asChild variant="outline" className="mt-3"><Link to="/analyse-financiere">Consulter l’analyse</Link></Button></div></div></Panel>
        </div>
      )}

      {canExport && selectedImport && snapshot && (
        <article id="fisfin-report" className="fisfin-print-report">
          <div className="fisfin-report-pages">
            <section className="fisfin-report-page">
              <div className="report-main">
                <header className="report-topline"><div className="report-brand"><Logo className="h-9 w-auto"/><div><b>FISFIN</b><small>FINANCE & SUIVI FINANCIER</small></div></div><span className="report-confidential">RAPPORT FINANCIER · CONFIDENTIEL</span></header>
                <div className="report-title-block"><p className="report-eyebrow">01 / SYNTHÈSE EXÉCUTIVE</p><h1>La performance financière<br/>en un regard</h1><p>{monthLabel(selectedImport.period_end)} · Montants en {currency}</p></div>
                <div className="report-story-grid">
                  <div className="report-story"><span className="story-icon">↗</span><b>Activité du mois</b><p>{typeof revenue==="number"?`Le chiffre d’affaires atteint ${money(revenue,currency)}.`:"Le chiffre d’affaires n’est pas disponible dans la balance."}</p></div>
                  <div className="report-story"><span className="story-icon story-warning">!</span><b>Rentabilité</b><p>{profitabilityCommentary}</p></div>
                  <div className="report-story"><span className="story-icon">✓</span><b>Équilibre financier</b><p>{structureCommentary}</p></div>
                </div>
                <div className="report-kpi-strip">
                  {keyMetrics.map(metric=><div className="report-kpi-inline" key={metric.label}><span>{metric.label}</span><strong>{money(metric.value,currency)}</strong><small>{metric.description}</small></div>)}
                </div>
                <div className="report-bottom-note"><span>01 / 05</span></div>
              </div>
              <aside className="report-side"><span className="report-side-number">01</span><h2>Synthèse<br/>exécutive</h2><p>Les résultats clés, la rentabilité et les équilibres financiers du mois.</p><div className="report-side-meta"><small>PÉRIODE</small><b className="capitalize">{monthLabel(selectedImport.period_end)}</b><small>RÉFÉRENTIEL</small><b>SYSCOHADA</b></div></aside>
            </section>

            <section className="fisfin-report-page">
              <div className="report-main">
                <header className="report-topline"><div className="report-brand"><Logo className="h-8 w-auto"/><div><b>FISFIN</b><small>ANALYSE FINANCIÈRE</small></div></div><span className="report-confidential">ACTIVITÉ & RENTABILITÉ</span></header>
                <div className="report-title-block"><p className="report-eyebrow">02 / FORMATION DU RÉSULTAT</p><h1>Du chiffre d’affaires<br/>au résultat net</h1><p>Les principaux agrégats du compte de résultat mensuel · {currency}</p></div>
                <div className="report-chart-heading"><b>Repères de performance</b><span>Montants réellement calculés pour le mois</span></div>
                <div className="report-large-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={[{name:"Chiffre d’affaires",value:snapshot.variables.V310??null,fill:"#102F50"},{name:"Valeur ajoutée",value:snapshot.variables.V321??null,fill:"#477FA9"},{name:"EBE",value:snapshot.variables.V323??null,fill:"#B68A42"},{name:"Résultat net",value:snapshot.variables.V342??null,fill:"#34756B"}].filter(d=>typeof d.value==="number")} layout="vertical" margin={{top:6,right:28,left:12,bottom:4}}><CartesianGrid stroke="#E7EDF3" strokeDasharray="3 4" horizontal={false}/><XAxis type="number" tickFormatter={compactMoney} tick={{fontSize:10,fill:"#64748B"}} axisLine={false} tickLine={false}/><YAxis type="category" dataKey="name" width={122} tick={{fontSize:10,fill:"#33485E"}} axisLine={false} tickLine={false}/><Tooltip formatter={(v)=>money(typeof v==="number"?v:Number(v),currency)}/><Bar dataKey="value" name="Montant" radius={[0,4,4,0]} barSize={24}>{[{fill:"#102F50"},{fill:"#477FA9"},{fill:"#B68A42"},{fill:"#34756B"}].map((x,i)=><Cell key={i} fill={x.fill}/>)}</Bar></BarChart></ResponsiveContainer></div>
                <div className="report-two-columns">
                  <div><div className="report-chart-heading"><b>Marges réalisées</b><span>En % du chiffre d’affaires</span></div>{profitabilityChartData.length?<div className="report-margin-list">{profitabilityChartData.map(item=><div className="report-margin-row" key={item.label}><span>{item.label}</span><div className="report-margin-track"><i style={{width:`${Math.max(0,Math.min(100,item.value))}%`,background:item.fill}}/></div><b>{item.value.toLocaleString("fr-FR",{maximumFractionDigits:1})} %</b></div>)}</div>:<p className="report-empty">Aucune marge n’est calculable avec les données disponibles.</p>}</div>
                  <div className="report-explainer"><b>Ce qu’il faut retenir</b><p>{executiveCommentary}</p><p>{profitabilityCommentary}</p></div>
                </div>
                <div className="report-chart-heading"><b>Évolution de l’activité et du résultat</b><span>Comparaison relative · base 100 au premier mois disponible</span></div>
                {performanceChartData.length>=2?<div className="report-trend-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={performanceChartData} margin={{top:12,right:18,left:0,bottom:2}}><CartesianGrid stroke="#E7EDF3" strokeDasharray="3 4" vertical={false}/><XAxis dataKey="period" tick={{fontSize:9,fill:"#64748B"}} axisLine={false} tickLine={false}/><YAxis tick={{fontSize:9,fill:"#64748B"}} axisLine={false} tickLine={false}/><Tooltip/><Legend wrapperStyle={{fontSize:9}}/><Line type="monotone" dataKey="revenue" name="Chiffre d’affaires" stroke="#102F50" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/><Line type="monotone" dataKey="ebitda" name="EBE" stroke="#477FA9" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/><Line type="monotone" dataKey="netIncome" name="Résultat net" stroke="#B68A42" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/></LineChart></ResponsiveContainer></div>:<p className="report-empty">La courbe historique sera disponible dès qu’au moins deux mois comparables auront été validés. Aucun mois fictif n’est ajouté.</p>}
                <p className="report-chart-caption">Lecture : les barres comparent les agrégats en valeur. Les marges mesurent la part du chiffre d’affaires conservée à chaque étape. La courbe, lorsqu’elle existe, compare les évolutions relatives d’un mois à l’autre.</p>
                <div className="report-bottom-note"><span>02 / 05</span></div>
              </div>
              <aside className="report-side"><span className="report-side-number">02</span><h2>Activité<br/>& rentabilité</h2><p>Comprendre la formation du résultat et la capacité de l’activité à générer des bénéfices.</p><div className="report-side-meta"><small>CHIFFRE D’AFFAIRES</small><b>{money(revenue,currency)}</b><small>RÉSULTAT NET</small><b>{money(netIncome,currency)}</b><small>MARGE NETTE</small><b>{indicatorValue(netMargin?.value??null,netMargin?.unit??"%",currency)}</b></div></aside>
            </section>

            <section className="fisfin-report-page">
              <div className="report-main">
                <header className="report-topline"><div className="report-brand"><Logo className="h-8 w-auto"/><div><b>FISFIN</b><small>ANALYSE FINANCIÈRE</small></div></div><span className="report-confidential">STRUCTURE FINANCIÈRE</span></header>
                <div className="report-title-block"><p className="report-eyebrow">03 / ÉQUILIBRES FINANCIERS</p><h1>Comment l’entreprise<br/>finance son activité</h1><p>Lecture des soldes de clôture · {monthLabel(selectedImport.period_end)}</p></div>
                <div className="report-chart-heading"><b>Le circuit de financement</b><span>Relation entre fonds de roulement, besoin et trésorerie</span></div>
                {(["IND013","IND016","IND017"] as IndicatorId[]).every(id=>snapshot.indicators[id].status==="calcule"&&typeof snapshot.indicators[id].value==="number")?<div className="report-finance-equation"><div><small>FRNG</small><b>{indicatorValue(snapshot.indicators.IND013.value,snapshot.indicators.IND013.unit,currency)}</b><span>Ressources stables disponibles</span></div><em>−</em><div><small>BFR</small><b>{indicatorValue(snapshot.indicators.IND016.value,snapshot.indicators.IND016.unit,currency)}</b><span>Besoin du cycle d’exploitation</span></div><em>=</em><div className="report-equation-result"><small>TRÉSORERIE NETTE</small><b>{indicatorValue(snapshot.indicators.IND017.value,snapshot.indicators.IND017.unit,currency)}</b><span>Solde après financement du BFR</span></div></div>:<div className="report-unavailable-grid">{(["IND013","IND016","IND017"] as IndicatorId[]).map(id=>{const v=snapshot.indicators[id];return <div key={id}><small>{getFinancialIndicatorName(id)}</small><b>{indicatorValue(v.value,v.unit,currency)}</b><span>{financialStatusLabel(v.status)}</span></div>})}</div>}
                <div className="report-explainer report-explainer-wide"><b>Interprétation simple</b><p>{structureCommentary}</p><p>Un FRNG positif signifie que les ressources durables couvrent les immobilisations et dégagent une marge pour financer le cycle. Le BFR représente les ressources absorbées par les décalages entre encaissements et décaissements. La trésorerie nette traduit le solde final de cet équilibre.</p></div>
                <div className="report-two-columns report-structure-lower">
                  <div><div className="report-chart-heading"><b>Principaux postes du bilan</b><span>Soldes de clôture</span></div><table className="report-data-table"><thead><tr><th>Poste</th><th>Montant</th></tr></thead><tbody>{[["Actif immobilisé net","V109"],["Ressources stables","V215"],["Actif circulant","V117"],["Passif circulant","V221"],["Trésorerie-actif","V121"],["Trésorerie-passif","V224"]].map(([label,id])=><tr key={id}><td>{label}</td><td>{money(snapshot.variables[id],currency)}</td></tr>)}</tbody></table></div>
                  <div><div className="report-chart-heading"><b>Indicateurs de structure</b><span>Ratios disponibles</span></div><div className="report-structure-ratios">{(["IND018","IND019","IND020","IND021"] as IndicatorId[]).map(id=>{const v=snapshot.indicators[id];return <div key={id}><span>{getFinancialIndicatorName(id)}</span><b>{indicatorValue(v.value,v.unit,currency)}</b></div>})}</div></div>
                </div>
                <p className="report-chart-caption">Les postes 1 à 5 sont analysés à partir des soldes de clôture du mois. Les montants non calculables sont signalés comme indisponibles et ne sont jamais remplacés par zéro.</p>
                <div className="report-bottom-note"><span>03 / 05</span></div>
              </div>
              <aside className="report-side"><span className="report-side-number">03</span><h2>Structure<br/>financière</h2><p>Évaluer les ressources durables, le besoin d’exploitation et l’équilibre de trésorerie.</p><div className="report-side-meta"><small>FRNG</small><b>{indicatorValue(snapshot.indicators.IND013.value,snapshot.indicators.IND013.unit,currency)}</b><small>BFR</small><b>{indicatorValue(snapshot.indicators.IND016.value,snapshot.indicators.IND016.unit,currency)}</b><small>TRÉSORERIE NETTE</small><b>{indicatorValue(snapshot.indicators.IND017.value,snapshot.indicators.IND017.unit,currency)}</b></div></aside>
            </section>

            <section className="fisfin-report-page">
              <div className="report-main">
                <header className="report-topline"><div className="report-brand"><Logo className="h-8 w-auto"/><div><b>FISFIN</b><small>ANALYSE FINANCIÈRE</small></div></div><span className="report-confidential">LIQUIDITÉ & FINANCEMENT</span></header>
                <div className="report-title-block"><p className="report-eyebrow">04 / CAPACITÉ FINANCIÈRE</p><h1>Liquidité et ressources<br/>de financement</h1><p>Les moyens disponibles pour faire face aux engagements à court terme</p></div>
                <div className="report-four-kpis">{(["IND018","IND019","IND020","IND021"] as IndicatorId[]).map(id=>{const v=snapshot.indicators[id];return <div key={id}><small>{getFinancialIndicatorName(id)}</small><b>{indicatorValue(v.value,v.unit,currency)}</b><span>{financialStatusLabel(v.status)}</span></div>})}</div>
                <div className="report-two-columns report-liquidity-content">
                  <div><div className="report-chart-heading"><b>Trésorerie disponible au bilan</b><span>Actif et passif de trésorerie</span></div><div className="report-liquidity-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={[{name:"Trésorerie-actif",value:typeof snapshot.variables.V121==="number"?snapshot.variables.V121:null,fill:"#477FA9"},{name:"Trésorerie-passif",value:typeof snapshot.variables.V224==="number"?snapshot.variables.V224:null,fill:"#B68A42"}].filter(d=>typeof d.value==="number")} margin={{top:12,right:16,left:4,bottom:4}}><CartesianGrid stroke="#E7EDF3" strokeDasharray="3 4" vertical={false}/><XAxis dataKey="name" tick={{fontSize:9,fill:"#64748B"}} axisLine={false} tickLine={false}/><YAxis tickFormatter={compactMoney} tick={{fontSize:9,fill:"#64748B"}} axisLine={false} tickLine={false}/><Tooltip formatter={(v)=>money(typeof v==="number"?v:Number(v),currency)}/><Bar dataKey="value" name="Montant" radius={[4,4,0,0]}>{[{fill:"#477FA9"},{fill:"#B68A42"}].map((x,i)=><Cell key={i} fill={x.fill}/>)}</Bar></BarChart></ResponsiveContainer></div><p className="report-chart-caption">Comparaison des postes de trésorerie figurant au bilan de clôture. Elle ne constitue pas un tableau des flux de trésorerie.</p></div>
                  <div><div className="report-chart-heading"><b>Capacité interne</b><span>Indicateurs de financement</span></div><div className="report-capacity-card"><small>CAPACITÉ D’AUTOFINANCEMENT</small><strong>{money(snapshot.variables.V401,currency)}</strong><p>La CAF estime les ressources internes potentielles générées par l’activité. Elle ne correspond pas nécessairement à la trésorerie effectivement encaissée.</p></div><div className="report-capacity-card"><small>LIQUIDITÉ GÉNÉRALE</small><strong>{indicatorValue(snapshot.indicators.IND018.value,snapshot.indicators.IND018.unit,currency)}</strong><p>{snapshot.indicators.IND018.status==="calcule"&&typeof snapshot.indicators.IND018.value==="number"?(snapshot.indicators.IND018.value>=1?"Le ratio est supérieur ou égal à 1 : l’actif circulant couvre théoriquement les dettes à court terme.":"Le ratio est inférieur à 1 : une vigilance est nécessaire sur la couverture des dettes à court terme."):"Le ratio n’est pas calculable avec les données disponibles."}</p></div></div>
                </div>
                <div className="report-explainer report-explainer-wide"><b>À retenir</b><p>{structureCommentary}</p></div>
                <div className="report-unavailable-note"><b>Limite des données :</b> aucun tableau de flux de trésorerie (TFT) n’est fourni dans cette balance. FISFIN ne reconstitue donc pas de flux opérationnels, d’investissement ou de financement fictifs.</div>
                <div className="report-bottom-note"><span>04 / 05</span></div>
              </div>
              <aside className="report-side"><span className="report-side-number">04</span><h2>Liquidité<br/>& financement</h2><p>Mesurer la couverture des engagements et les ressources générées en interne.</p><div className="report-side-meta"><small>CAF</small><b>{money(snapshot.variables.V401,currency)}</b><small>LIQUIDITÉ GÉNÉRALE</small><b>{indicatorValue(snapshot.indicators.IND018.value,snapshot.indicators.IND018.unit,currency)}</b><small>BASE</small><b>Soldes de clôture</b></div></aside>
            </section>

            <section className="fisfin-report-page">
              <div className="report-main">
                <header className="report-topline"><div className="report-brand"><Logo className="h-8 w-auto"/><div><b>FISFIN</b><small>ANALYSE FINANCIÈRE</small></div></div><span className="report-confidential">RISQUES & PLAN D’ACTION</span></header>
                <div className="report-title-block"><p className="report-eyebrow">05 / CONCLUSION DE L’ANALYSE</p><h1>Les points de vigilance<br/>et les actions à mener</h1><p>Constats issus des règles de diagnostic et des contrôles FISFIN</p></div>
                <div className="report-four-kpis report-risk-kpis"><div><small>ALERTES & DIAGNOSTICS</small><b>{alerts.length}</b><span>Signaux détectés</span></div><div><small>CONTRÔLES EXÉCUTÉS</small><b>{snapshot.controls.length}</b><span>Tests de cohérence</span></div><div><small>CONTRÔLES EN ÉCART</small><b>{snapshot.controls.filter(x=>x.status==="ecart").length}</b><span>À examiner</span></div><div><small>STATUT DU RAPPORT</small><b>{officialReport?"Validé":"Provisoire"}</b><span>{officialReport?"Référence mensuelle":"Non définitif"}</span></div></div>
                <div className="report-chart-heading"><b>Constats prioritaires</b><span>Classés selon leur niveau de gravité</span></div>
                {alerts.length>0?<table className="report-data-table report-risk-table"><thead><tr><th>Constat</th><th>Priorité</th><th>Explication</th></tr></thead><tbody>{alerts.slice(0,5).map(item=><tr key={item.id}><td><b>{item.name}</b></td><td><span className="report-risk-tag">{severityLabel(item.severity)}</span></td><td>{item.message}</td></tr>)}</tbody></table>:<p className="report-empty">Aucun signal prioritaire n’a été généré par les règles actuellement exécutées. Cela ne remplace pas l’examen des pièces justificatives.</p>}
                <div className="report-two-columns report-action-columns">
                  <div><div className="report-chart-heading"><b>Contrôles de cohérence</b><span>État des vérifications</span></div><table className="report-data-table"><thead><tr><th>Contrôle</th><th>Résultat</th></tr></thead><tbody>{snapshot.controls.slice(0,7).map(item=><tr key={item.id}><td>{item.name}<small className="block text-slate-500">{item.message}</small></td><td><b>{financialStatusLabel(item.status)}</b></td></tr>)}</tbody></table></div>
                  <div className="report-action-box"><small>PLAN D’ACTION PROPOSÉ</small><h3>Les prochaines priorités</h3>{alerts.length>0?<ol>{alerts.slice(0,4).map(item=><li key={item.id}><b>{item.name}.</b> {item.recommendation||item.message}</li>)}</ol>:<p>Maintenir le suivi mensuel des marges, de la trésorerie et des équilibres financiers. Documenter les écarts significatifs et rapprocher les agrégats des justificatifs comptables.</p>}</div>
                </div>
                <div className="report-method"><b>Base et limites de l’analyse.</b> {selectedImport.file_name} · Version V{selectedImport.version} · {monthLabel(selectedImport.period_end)} · SYSCOHADA · moteur FISFIN {snapshot.engineVersion}. Les mouvements des classes 6 et 7 sont ceux du mois ; les classes 1 à 5 sont lues à la clôture. Les indicateurs indisponibles ne sont pas estimés. Ce document est une aide à la décision et ne constitue ni un audit ni une certification des comptes.</div>
                <div className="report-bottom-note"><span>05 / 05</span></div>
              </div>
              <aside className="report-side"><span className="report-side-number">05</span><h2>Risques<br/>& conclusion</h2><p>Transformer les constats financiers en actions de gestion concrètes.</p><div className="report-side-meta"><small>ALERTES</small><b>{alerts.length}</b><small>CONTRÔLES</small><b>{snapshot.controls.length}</b><small>STATUT</small><b>{officialReport?"Validé":"Provisoire"}</b></div></aside>
            </section>
          </div>
        </article>
      )}

      <style>{`
        .fisfin-print-report{padding:24px 0;background:#edf2f7}
        .fisfin-report-pages{display:flex;flex-direction:column;align-items:center;gap:22px}
        .fisfin-report-page{display:grid;grid-template-columns:minmax(0,1fr) 24%;width:min(1280px,calc(100vw - 48px));min-height:720px;background:#fff;box-shadow:0 9px 28px rgba(15,39,66,.12);font-family:Inter,ui-sans-serif,system-ui,sans-serif;color:#23364b;overflow:visible}
        .report-main{display:flex;flex-direction:column;min-width:0;padding:34px 38px 22px}
        .report-side{display:flex;flex-direction:column;padding:38px 28px;background:#102f50;color:#fff}
        .report-side-number{font-family:Georgia,serif;font-size:58px;line-height:1;font-weight:700;color:#c69a57}
        .report-side h2{margin-top:24px;font-family:Georgia,serif;font-size:27px;line-height:1.1;font-weight:700;color:#fff}
        .report-side>p{margin-top:15px;font-size:14px;line-height:1.7;color:#d4dfeb}
        .report-side-meta{display:grid;gap:7px;margin-top:auto;padding-top:24px}
        .report-side-meta small{margin-top:9px;font-size:10px;font-weight:800;letter-spacing:.13em;color:#9db2c8}
        .report-side-meta b{font-size:14px;line-height:1.45;color:#fff;overflow-wrap:anywhere}
        .report-topline{display:flex;align-items:center;justify-content:space-between;gap:14px;padding-bottom:13px;border-bottom:1px solid #dce4ec}
        .report-brand{display:flex;align-items:center;gap:10px}
        .report-brand b{display:block;font-size:15px;font-weight:850;letter-spacing:.1em;color:#102f50}
        .report-brand small{display:block;margin-top:3px;font-size:9px;font-weight:800;letter-spacing:.16em;color:#8291a2}
        .report-confidential{font-size:10px;font-weight:800;letter-spacing:.14em;color:#57718d;text-align:right}
        .report-title-block{margin:26px 0 22px}
        .report-eyebrow{font-size:10px;font-weight:850;letter-spacing:.18em;color:#b68a42}
        .report-title-block h1{margin-top:9px;font-family:Georgia,serif;font-size:38px;line-height:1.08;letter-spacing:-.025em;font-weight:700;color:#102f50}
        .report-title-block>p:last-child{margin-top:10px;font-size:12px;color:#718096}
        .report-story-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
        .report-story{min-height:132px;padding:16px 17px;background:#f0f4f7;border-top:2px solid #d7e0e9}
        .story-icon{display:flex;width:23px;height:23px;align-items:center;justify-content:center;border-radius:50%;background:#102f50;color:#fff;font-size:13px;font-weight:800}
        .story-warning{background:#a94337}
        .report-story b{display:block;margin-top:12px;font-size:13px;font-weight:850;color:#183b5d}
        .report-story p{margin-top:7px;font-size:11px;line-height:1.55;color:#596b7d}
        .report-kpi-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:14px}
        .report-kpi-inline{min-height:104px;padding:15px 13px;background:#f6f8fa;border:1px solid #e2e8ef}
        .report-kpi-inline span{display:block;font-size:10px;color:#718096}
        .report-kpi-inline strong{display:block;margin-top:10px;font-family:Georgia,serif;font-size:22px;line-height:1.15;color:#102f50;font-variant-numeric:tabular-nums}
        .report-kpi-inline small{display:block;margin-top:7px;font-size:9px;line-height:1.35;color:#8291a2}
        .report-bottom-note{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:auto;padding-top:12px;border-top:1px solid #e1e7ee;font-size:9px;color:#8a97a6}
        .report-chart-heading{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:11px 0 7px}
        .report-chart-heading b{font-size:13px;font-weight:850;color:#173a5b}
        .report-chart-heading span{font-size:10px;color:#8794a3;text-align:right}
        .report-large-chart{height:245px;padding:7px 5px 3px;border:1px solid #e1e7ed;background:#fff}
        .report-two-columns{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:18px;margin-top:12px}
        .report-margin-list{display:grid;gap:16px;padding:16px 0}
        .report-margin-row{display:grid;grid-template-columns:125px minmax(0,1fr) 58px;align-items:center;gap:10px;font-size:10px;color:#53657a}
        .report-margin-row>b{text-align:right;color:#173a5b;font-size:11px}
        .report-margin-track{height:9px;background:#edf1f5;border-radius:2px;overflow:hidden}
        .report-margin-track i{display:block;height:100%;border-radius:2px}
        .report-explainer{padding:13px 14px;background:#eef3f7;border-left:3px solid #b68a42}
        .report-explainer>b{font-size:12px;font-weight:850;color:#173a5b}
        .report-explainer p{margin-top:8px;font-size:11px;line-height:1.65;color:#586b7f}
        .report-explainer-wide{margin-top:12px}
        .report-trend-chart{height:160px;padding:6px;border:1px solid #e1e7ed}
        .report-chart-caption{margin-top:9px;padding:11px 13px;background:#f6f8fa;border-left:3px solid #b68a42;font-size:10px;line-height:1.6;color:#617185}
        .report-finance-equation{display:grid;grid-template-columns:minmax(0,1fr) 22px minmax(0,1fr) 22px minmax(0,1fr);align-items:stretch;gap:7px;margin-top:9px}
        .report-finance-equation>div,.report-unavailable-grid>div{display:flex;flex-direction:column;justify-content:center;min-height:112px;padding:12px;border:1px solid #dce4ec;border-top:4px solid #173b5d;background:#f7f9fb}
        .report-finance-equation>div:nth-of-type(2){border-top-color:#4b83a8}
        .report-finance-equation>div.report-equation-result{border-top-color:#b68a42;background:#fbfaf6}
        .report-finance-equation small,.report-unavailable-grid small{font-size:8px;font-weight:850;letter-spacing:.12em;color:#718096}
        .report-finance-equation b,.report-unavailable-grid b{margin-top:8px;font-family:Georgia,serif;font-size:17px;line-height:1.2;color:#102f50}
        .report-finance-equation span,.report-unavailable-grid span{margin-top:7px;font-size:8px;line-height:1.4;color:#718096}
        .report-finance-equation em{display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;font-style:normal;color:#b68a42}
        .report-unavailable-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:9px}
        .report-two-columns.report-structure-lower{grid-template-columns:1.1fr .9fr;margin-top:12px}
        .report-data-table{width:100%;border-collapse:collapse;font-size:10px}
        .report-data-table th{padding:9px 10px;background:#edf2f6;text-align:left;font-size:9px;font-weight:850;letter-spacing:.1em;text-transform:uppercase;color:#718096}
        .report-data-table td{padding:9px 10px;border-bottom:1px solid #e7ecf1;line-height:1.35;color:#465a70;vertical-align:top}
        .report-data-table tbody tr:nth-child(even){background:#fafbfd}
        .report-structure-ratios{border-top:1px solid #e2e8ef}
        .report-structure-ratios>div{display:flex;justify-content:space-between;gap:10px;padding:10px 2px;border-bottom:1px solid #e7ecf1;font-size:8px;color:#617185}
        .report-structure-ratios b{color:#173a5b}
        .report-four-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:4px}
        .report-four-kpis>div{min-height:98px;padding:14px;background:#f2f5f8;border:1px solid #e1e7ed}
        .report-four-kpis small{display:block;font-size:9px;font-weight:850;letter-spacing:.09em;color:#718096}
        .report-four-kpis b{display:block;margin-top:10px;font-family:Georgia,serif;font-size:21px;color:#102f50}
        .report-four-kpis span{display:block;margin-top:6px;font-size:9px;color:#8291a2}
        .report-liquidity-content{grid-template-columns:1.05fr .95fr;margin-top:16px}
        .report-liquidity-chart{height:225px;padding:7px;border:1px solid #e1e7ed}
        .report-capacity-card{padding:13px;margin-bottom:10px;border:1px solid #e1e7ed}
        .report-capacity-card small{font-size:9px;font-weight:850;letter-spacing:.1em;color:#718096}
        .report-capacity-card strong{display:block;margin-top:9px;font-family:Georgia,serif;font-size:24px;color:#102f50}
        .report-capacity-card p{margin-top:8px;font-size:10px;line-height:1.6;color:#65758a}
        .report-unavailable-note{margin-top:10px;padding:9px 11px;background:#f7f4ec;border-left:2px solid #b68a42;font-size:8px;line-height:1.5;color:#6d675a}
        .report-risk-kpis{margin-bottom:14px}
        .report-risk-table td{padding:9px 8px}
        .report-risk-tag{display:inline-block;padding:3px 6px;background:#f1f3f6;font-size:7px;font-weight:850;color:#53657a}
        .report-action-columns{grid-template-columns:1fr 1fr;margin-top:14px}
        .report-action-box{padding:14px;background:#eef3f7;border-top:3px solid #173b5d}
        .report-action-box>small{font-size:9px;font-weight:850;letter-spacing:.14em;color:#b1843d}
        .report-action-box h3{margin-top:7px;font-family:Georgia,serif;font-size:17px;color:#102f50}
        .report-action-box ol{margin-top:9px;padding-left:17px;list-style:decimal}
        .report-action-box li,.report-action-box p{margin-top:8px;font-size:10px;line-height:1.6;color:#53657a}
        .report-method{margin-top:12px;padding:12px 14px;background:#f6f8fa;font-size:9px;line-height:1.6;color:#758396}
        .report-method b{color:#173a5b}
        .report-empty{padding:12px;background:#f7f5ef;border-left:2px solid #b68a42;font-size:8px;line-height:1.5;color:#6b7280}
        /* Sous-textes renforcés pour une lecture confortable à l’écran et à l’impression. */
        .report-side>p{font-size:16px;line-height:1.7}
        .report-side-meta small{font-size:11px}
        .report-side-meta b{font-size:15px}
        .report-confidential{font-size:11px}
        .report-brand small{font-size:10px}
        .report-title-block>p:last-child{font-size:14px;line-height:1.55}
        .report-story p{font-size:13px;line-height:1.65}
        .report-kpi-inline span{font-size:12px}
        .report-kpi-inline small{font-size:11px;line-height:1.5}
        .report-chart-heading span{font-size:12px}
        .report-margin-row{font-size:12px}
        .report-explainer p{font-size:13px;line-height:1.7}
        .report-chart-caption{font-size:12px;line-height:1.7}
        .report-finance-equation small,.report-unavailable-grid small{font-size:10px}
        .report-finance-equation span,.report-unavailable-grid span{font-size:10px;line-height:1.5}
        .report-data-table{font-size:12px}
        .report-data-table th{font-size:10px}
        .report-data-table td{line-height:1.5}
        .report-structure-ratios>div{font-size:11px}
        .report-four-kpis small{font-size:10px}
        .report-four-kpis span{font-size:11px}
        .report-capacity-card small{font-size:10px}
        .report-capacity-card p{font-size:12px;line-height:1.7}
        .report-unavailable-note{font-size:11px;line-height:1.6}
        .report-risk-tag{font-size:9px}
        .report-action-box>small{font-size:10px}
        .report-action-box li,.report-action-box p{font-size:12px;line-height:1.7}
        .report-method{font-size:11px;line-height:1.7}
        .report-empty{font-size:11px;line-height:1.6}
        /* Impression : une vraie page A4 paysage par section, sans zoom ni transformation. */
        @page{size:A4 landscape;margin:0}
        @media print{
          html,body{width:297mm!important;height:auto!important;margin:0!important;padding:0!important;background:#fff!important}
          body *{visibility:hidden!important}
          #fisfin-report,#fisfin-report *{visibility:visible!important}
          #fisfin-report{position:static!important;display:block!important;width:297mm!important;margin:0!important;padding:0!important;background:#fff!important}
          .fisfin-print-report{width:297mm!important;margin:0!important;padding:0!important;background:#fff!important}
          .fisfin-report-pages{display:block!important;width:297mm!important;margin:0!important;padding:0!important}
          .fisfin-report-page{display:grid!important;grid-template-columns:minmax(0,1fr) 24%!important;gap:0!important;width:297mm!important;height:210mm!important;min-height:210mm!important;max-height:210mm!important;margin:0!important;padding:0!important;box-shadow:none!important;overflow:visible!important;page-break-after:always!important;break-after:page!important;break-inside:avoid!important}
          .fisfin-report-page:last-child{page-break-after:auto!important;break-after:auto!important}
          .report-main{display:flex!important;flex-direction:column!important;min-width:0!important;min-height:0!important;padding:7mm 8mm 5mm!important;overflow:visible!important}
          .report-side{min-width:0!important;padding:8mm 6mm!important;overflow-wrap:anywhere!important}
          .report-side-number{font-size:42px!important}
          .report-side h2{margin-top:12px!important;font-size:21px!important}
          .report-side>p{margin-top:8px!important;font-size:10px!important;line-height:1.45!important}
          .report-side-meta{gap:3px!important;padding-top:12px!important}
          .report-side-meta small{margin-top:5px!important;font-size:8px!important}
          .report-side-meta b{font-size:10px!important;line-height:1.3!important}
          .report-topline{gap:8px!important;padding-bottom:7px!important}
          .report-brand b{font-size:12px!important}
          .report-brand small,.report-confidential{font-size:8px!important;letter-spacing:.08em!important}
          .report-title-block{margin:3mm 0 3mm!important}
          .report-title-block h1{font-size:25px!important;line-height:1.05!important}
          .report-title-block>p:last-child{margin-top:5px!important;font-size:9px!important;line-height:1.35!important}
          .report-eyebrow{font-size:8px!important}
          .report-story-grid{gap:6px!important}
          .report-story{min-height:0!important;padding:8px 9px!important}
          .report-story b{margin-top:6px!important;font-size:9px!important}
          .report-story p{margin-top:4px!important;font-size:8px!important;line-height:1.35!important}
          .report-kpi-strip{gap:5px!important;margin-top:7px!important}
          .report-kpi-inline{min-height:0!important;padding:8px!important}
          .report-kpi-inline span{font-size:8px!important}
          .report-kpi-inline strong{margin-top:5px!important;font-size:15px!important;overflow-wrap:anywhere!important}
          .report-kpi-inline small{margin-top:4px!important;font-size:7px!important;line-height:1.25!important}
          .report-chart-heading{gap:6px!important;margin:5px 0 4px!important}
          .report-chart-heading b{font-size:9px!important}
          .report-chart-heading span{font-size:7px!important}
          .report-large-chart{height:112px!important;padding:3px!important}
          .report-two-columns{gap:9px!important;margin-top:6px!important}
          .report-margin-list{gap:8px!important;padding:7px 0!important}
          .report-margin-row{grid-template-columns:90px minmax(0,1fr) 42px!important;gap:5px!important;font-size:8px!important}
          .report-margin-row>b{font-size:8px!important}
          .report-explainer{padding:7px 8px!important}
          .report-explainer>b{font-size:9px!important}
          .report-explainer p{margin-top:4px!important;font-size:8px!important;line-height:1.35!important}
          .report-trend-chart{height:76px!important;padding:3px!important}
          .report-chart-caption{margin-top:5px!important;padding:6px 8px!important;font-size:7px!important;line-height:1.35!important}
          .report-finance-equation{gap:4px!important;margin-top:5px!important}
          .report-finance-equation>div,.report-unavailable-grid>div{min-height:65px!important;padding:7px!important}
          .report-finance-equation small,.report-unavailable-grid small{font-size:7px!important}
          .report-finance-equation b,.report-unavailable-grid b{margin-top:4px!important;font-size:12px!important;overflow-wrap:anywhere!important}
          .report-finance-equation span,.report-unavailable-grid span{margin-top:3px!important;font-size:7px!important;line-height:1.25!important}
          .report-finance-equation em{font-size:14px!important}
          .report-unavailable-grid{gap:5px!important;margin-top:5px!important}
          .report-two-columns.report-structure-lower{gap:8px!important;margin-top:6px!important}
          .report-data-table{width:100%!important;table-layout:fixed!important;font-size:8px!important}
          .report-data-table th{padding:5px 6px!important;font-size:7px!important}
          .report-data-table td{padding:5px 6px!important;font-size:8px!important;line-height:1.25!important;overflow-wrap:anywhere!important}
          .report-structure-ratios>div{gap:5px!important;padding:6px 1px!important;font-size:8px!important}
          .report-four-kpis{gap:5px!important}
          .report-four-kpis>div{min-height:0!important;padding:8px!important}
          .report-four-kpis small{font-size:7px!important;line-height:1.2!important}
          .report-four-kpis b{margin-top:5px!important;font-size:15px!important;overflow-wrap:anywhere!important}
          .report-four-kpis span{margin-top:3px!important;font-size:7px!important}
          .report-liquidity-content{gap:8px!important;margin-top:7px!important}
          .report-liquidity-chart{height:130px!important;padding:4px!important}
          .report-capacity-card{padding:7px!important;margin-bottom:5px!important}
          .report-capacity-card small{font-size:7px!important}
          .report-capacity-card strong{margin-top:4px!important;font-size:16px!important;overflow-wrap:anywhere!important}
          .report-capacity-card p{margin-top:4px!important;font-size:8px!important;line-height:1.3!important}
          .report-unavailable-note{margin-top:5px!important;padding:6px 8px!important;font-size:7px!important;line-height:1.3!important}
          .report-risk-kpis{margin-bottom:6px!important}
          .report-risk-table td{padding:5px!important}
          .report-risk-tag{font-size:7px!important}
          .report-action-columns{gap:8px!important;margin-top:7px!important}
          .report-action-box{padding:8px!important}
          .report-action-box>small{font-size:7px!important}
          .report-action-box h3{margin-top:4px!important;font-size:12px!important}
          .report-action-box ol{margin-top:5px!important;padding-left:13px!important}
          .report-action-box li,.report-action-box p{margin-top:4px!important;font-size:8px!important;line-height:1.3!important;overflow-wrap:anywhere!important}
          .report-method{margin-top:6px!important;padding:6px 8px!important;font-size:7px!important;line-height:1.3!important;overflow-wrap:anywhere!important}
          .report-empty{padding:7px!important;font-size:8px!important;line-height:1.3!important}
          .report-bottom-note{margin-top:auto!important;padding-top:5px!important;font-size:7px!important}
          .report-main,.report-side,.report-story,.report-kpi-inline,.report-explainer,.report-action-box,.report-method{min-width:0!important;overflow-wrap:anywhere!important;word-break:normal!important;hyphens:auto!important}
          body{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
        }
        @media(max-width:900px){
          .fisfin-report-page{width:100%;min-height:0}
          .report-main{padding:26px 24px 18px}
          .report-side{padding:28px 20px}
        }
        @media(max-width:640px){
          .fisfin-report-page{grid-template-columns:minmax(0,1fr) 28%}
          .report-main{padding:18px 14px 14px}
          .report-side{padding:22px 12px}
          .report-side-number{font-size:40px}
          .report-side h2{font-size:19px}
          .report-side>p{font-size:9px}
          .report-story-grid{grid-template-columns:1fr}
          .report-kpi-strip,.report-four-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
          .report-title-block h1{font-size:24px}
          .report-two-columns,.report-two-columns.report-structure-lower,.report-liquidity-content,.report-action-columns{grid-template-columns:1fr}
          .report-finance-equation{grid-template-columns:1fr}
          .report-finance-equation em{min-height:15px}
        }
      `}</style>
    </div>
  );
}
