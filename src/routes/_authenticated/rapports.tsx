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
        <article id="fisfin-report" className="fisfin-print-report overflow-hidden rounded-xl border border-[#D9E1EA] bg-white text-[#14243A] shadow-[0_18px_55px_rgba(13,37,70,.12)]">
          <section className="fisfin-report-page fisfin-cover flex flex-col justify-between overflow-hidden bg-[#092B55] px-12 py-12 text-white">
            <header className="relative z-10 flex items-center justify-between border-b border-white/20 pb-7">
              <div className="flex items-center gap-4"><div className="rounded-xl bg-white p-2.5"><Logo className="h-12 w-auto" /></div><div><p className="text-[23px] font-extrabold tracking-[.13em]">FISFIN</p><p className="mt-1 text-[9px] font-semibold uppercase tracking-[.22em] text-[#B9CDE4]">Finance et suivi financier</p></div></div>
              <span className="border border-white/30 px-3 py-2 text-[9px] font-bold uppercase tracking-[.18em] text-[#D9E6F4]">Confidentiel</span>
            </header>
            <div className="relative z-10 max-w-[610px] py-14">
              <p className="text-[10px] font-bold uppercase tracking-[.24em] text-[#C8A45D]">Rapport financier mensuel</p>
              <h1 className="mt-7 text-[48px] font-semibold leading-[1.04] tracking-[-.045em]">Analyse<br/>financière</h1><div className="mt-8 h-[3px] w-20 bg-[#C8A45D]" />
              <p className="mt-7 max-w-[490px] text-[15px] leading-7 text-[#DCE7F2]">Activité, rentabilité, structure financière et points de vigilance du mois.</p>
              <div className="mt-14 grid grid-cols-2 gap-x-12 gap-y-7 border-t border-white/20 pt-7">
                <div><p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#AFC4DC]">Entreprise</p><p className="mt-2 text-[17px] font-semibold">{ws.activeCompany.name}</p></div>
                <div><p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#AFC4DC]">Mois analysé</p><p className="mt-2 text-[16px] font-semibold capitalize">{monthLabel(selectedImport.period_end)}</p></div>
                <div><p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#AFC4DC]">Référentiel</p><p className="mt-2 text-[13px] font-semibold">SYSCOHADA</p></div>
                <div><p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#AFC4DC]">Statut</p><p className="mt-2 text-[13px] font-semibold">{officialReport ? "Balance de référence validée" : "Prévisualisation non officielle"}</p></div>
              </div>
            </div>
            <footer className="relative z-10 flex items-center justify-between border-t border-white/20 pt-4 text-[9px] font-semibold text-[#B9CDE4]"><span>FISFIN · Votre gestion, simplifiée.</span><span>01 / 05</span></footer>
          </section>
          <div className="fisfin-report-pages">
            <section className="fisfin-report-page">
              <ReportPageHeader page="2" title="Synthèse exécutive" />
              <div className="mt-5 flex items-start justify-between gap-6 border-b border-[#D8E0EA] pb-5"><div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#9A793C]">01 · Vue d’ensemble</p><h1 className="mt-2 text-[27px] font-semibold leading-tight tracking-[-.035em] text-[#092B55]">Les chiffres clés du mois</h1><p className="mt-2 text-[11px] text-[#68778B]">{ws.activeCompany.name} · {monthLabel(selectedImport.period_end)}</p></div><div className="shrink-0 border-l-2 border-[#C8A45D] pl-3 text-right"><p className="text-[8px] font-bold uppercase tracking-wider text-[#738197]">Référence</p><p className="mt-1 text-[11px] font-bold text-[#173B66]">{selectedImport.status === "valide" ? "Version V" + selectedImport.version : "Analyse provisoire"}</p></div></div>
              <div className="mt-5 grid grid-cols-2 gap-3">{keyMetrics.map((metric)=><div key={metric.label} className="fisfin-summary-kpi border border-[#DCE4ED] bg-[#F8FAFC] px-4 py-3.5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#66778D]">{metric.label}</p><p className="mt-2 text-[22px] font-bold leading-tight tracking-[-.035em] text-[#0B2D57] tabular-nums">{money(metric.value,currency)}</p><p className="mt-1 text-[9px] text-[#7A8798]">{metric.description}</p></div>)}</div>
              <div className="mt-6 grid grid-cols-[1.2fr_.8fr] gap-5"><div><h3 className="border-b-2 border-[#173E70] pb-2 text-[11px] font-extrabold uppercase tracking-[.12em] text-[#12365F]">Lecture de la performance</h3><p className="mt-3 text-[11px] leading-[1.8] text-[#45566C]">{ws.activeCompany.name} présente un chiffre d’affaires de <strong className="text-[#183A63]">{money(snapshot.variables.V310,currency)}</strong>, pour un EBE de <strong className="text-[#183A63]">{money(snapshot.variables.V323,currency)}</strong> et un résultat net de <strong className="text-[#183A63]">{money(snapshot.variables.V342,currency)}</strong>. La CAF ressort à <strong className="text-[#183A63]">{money(snapshot.variables.V401,currency)}</strong>. {executiveCommentary}</p><div className="mt-4 border-l-[3px] border-[#C8A45D] bg-[#F8F6F1] px-3 py-2.5"><p className="text-[8px] font-extrabold uppercase tracking-[.14em] text-[#866B39]">Statut de l’analyse</p><p className="mt-1 text-[10px] leading-5 text-[#5B5B55]">{officialReport ? "Les données proviennent de la balance mensuelle validée et désignée comme référence." : "Prévisualisation non officielle : ce document ne constitue pas un rapport financier définitif."}</p></div></div><div className="border border-[#DCE4ED] p-3"><h3 className="text-[9px] font-extrabold uppercase tracking-[.13em] text-[#173E70]">Repères de lecture</h3><div className="mt-3 space-y-3 text-[9px] leading-[1.6] text-[#66758A]"><p><strong className="block text-[#243D5C]">Activité</strong>Volume généré sur la période.</p><p><strong className="block text-[#243D5C]">Rentabilité</strong>Capacité à dégager un résultat.</p><p><strong className="block text-[#243D5C]">Structure</strong>Ressources et besoins de financement.</p><p><strong className="block text-[#243D5C]">Vigilance</strong>Alertes et limites identifiées.</p></div></div></div>
              <div className="mt-6 grid grid-cols-[1fr_1fr] gap-4"><div className="border border-[#D9E2EC] bg-[#F7F9FC] p-4"><p className="text-[9px] font-extrabold uppercase tracking-[.16em] text-[#9A793C]">Appréciation de l’analyste</p><h3 className="mt-2 text-[14px] font-bold text-[#12365F]">Rentabilité du mois</h3><p className="mt-2 text-[10px] leading-[1.75] text-[#526278]">{profitabilityCommentary}</p><div className="mt-4 border-t border-[#D9E2EC] pt-3"><p className="text-[8px] font-bold uppercase tracking-[.12em] text-[#718096]">Marge EBE</p><p className="mt-1 text-[20px] font-bold tabular-nums text-[#12365F]">{indicatorValue(snapshot.indicators.IND005.value,snapshot.indicators.IND005.unit,currency)}</p></div></div><div className="border border-[#D9E2EC] bg-white p-4"><p className="text-[9px] font-extrabold uppercase tracking-[.16em] text-[#9A793C]">Lecture de la structure</p><h3 className="mt-2 text-[14px] font-bold text-[#12365F]">Financement et liquidité</h3><p className="mt-2 text-[10px] leading-[1.75] text-[#526278]">{structureCommentary}</p><div className="mt-4 border-t border-[#D9E2EC] pt-3"><p className="text-[8px] font-bold uppercase tracking-[.12em] text-[#718096]">Trésorerie nette</p><p className="mt-1 text-[20px] font-bold tabular-nums text-[#12365F]">{indicatorValue(snapshot.indicators.IND017.value,snapshot.indicators.IND017.unit,currency)}</p></div></div></div>
              <p className="mt-5 text-[8px] leading-[1.6] text-[#8591A0]">Source : {selectedImport.file_name}, version V{selectedImport.version}. Analyse de gestion fondée sur les données disponibles ; ce document ne constitue ni un audit ni une certification des comptes.</p><div className="mt-auto pt-5"><ReportPageFooter page="2" /></div>
            </section>
            <section className="fisfin-report-page">
              <ReportPageHeader page="3" title="Activité et rentabilité" />
              <div className="mb-4"><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#9A793C]">02 · Formation du résultat</p><h1 className="mt-1 text-[22px] font-semibold tracking-[-.03em] text-[#092B55]">Performance opérationnelle</h1><p className="mt-1 text-[10px] text-[#718096]">Montants en {currency} · mouvements du mois analysé</p></div>
              <div className="grid grid-cols-[1.12fr_.88fr] gap-5"><div><h3 className="border-b-2 border-[#173E70] pb-2 text-[10px] font-extrabold uppercase tracking-[.11em] text-[#12365F]">Soldes intermédiaires de gestion</h3><table className="mt-1 w-full text-[9px]"><thead><tr className="border-b border-[#CBD5E1] text-left text-[8px] font-bold uppercase tracking-wider text-[#748197]"><th className="py-2">Agrégat</th><th className="py-2 text-right">Montant</th></tr></thead><tbody>{[["Marge commerciale",snapshot.variables.V304],["Chiffre d’affaires",snapshot.variables.V310],["Valeur ajoutée",snapshot.variables.V321],["Excédent brut d’exploitation",snapshot.variables.V323],["Résultat d’exploitation",snapshot.variables.V327],["Résultat net",snapshot.variables.V342],["Capacité d’autofinancement",snapshot.variables.V401]].map(([label,value])=><tr key={String(label)} className="border-b border-[#E7ECF2]"><td className="py-2 font-semibold text-[#3D4E63]">{label}</td><td className="py-2 text-right font-bold tabular-nums text-[#12365F]">{money(typeof value==="number"?value:null,currency)}</td></tr>)}</tbody></table></div>
                <div className="space-y-4"><div className="border border-[#DCE4ED] p-3"><h3 className="text-[9px] font-extrabold uppercase tracking-[.12em] text-[#173E70]">Comparaison des marges</h3><p className="mt-1 text-[8px] text-[#7B8797]">Ratios calculés disponibles · %</p>{profitabilityChartData.length>=2?<div className="mt-2 h-[155px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={profitabilityChartData} layout="vertical" margin={{top:4,right:16,left:4,bottom:2}}><CartesianGrid stroke="#E7ECF2" strokeDasharray="2 3" horizontal={false}/><XAxis type="number" tickFormatter={(v)=>String(v)+"%"} tick={{fill:"#718096",fontSize:8}} axisLine={false} tickLine={false}/><YAxis type="category" dataKey="label" width={94} tick={{fill:"#52647A",fontSize:8}} axisLine={false} tickLine={false}/><Tooltip formatter={(v)=>String(Number(v).toLocaleString("fr-FR",{maximumFractionDigits:2}))+" %"}/><Bar dataKey="value" name="Marge" radius={[0,3,3,0]}>{profitabilityChartData.map(entry=><Cell key={entry.label} fill={entry.fill}/>)}</Bar></BarChart></ResponsiveContainer></div>:<p className="mt-3 text-[9px] leading-5 text-[#68778B]">Comparaison non établie : au moins deux marges doivent être calculables.</p>}</div>
                <div className="border border-[#DCE4ED] p-3"><h3 className="text-[9px] font-extrabold uppercase tracking-[.12em] text-[#173E70]">Ratios de rentabilité</h3><table className="mt-2 w-full text-[8px]"><tbody>{[["Marge commerciale","IND003"],["Marge EBE","IND005"],["Marge nette","IND008"],["Rentabilité financière","IND010"],["Rentabilité économique","IND011"]].map(([label,id])=>{const v=snapshot.indicators[id as IndicatorId];return <tr key={id} className="border-b border-[#E7ECF2]"><td className="py-1.5 text-[#56677C]">{label}</td><td className="py-1.5 text-right font-bold text-[#173E70]">{indicatorValue(v.value,v.unit,currency)}</td></tr>})}</tbody></table></div></div></div>
              <div className="mt-5 border border-[#DCE4ED] p-3"><div className="flex items-end justify-between gap-3"><div><h3 className="text-[10px] font-extrabold uppercase tracking-[.11em] text-[#12365F]">Évolution mensuelle de la performance</h3><p className="mt-1 text-[8px] text-[#7B8797]">Indice base 100 · comparaison des mois disponibles</p></div><span className="text-[8px] font-semibold uppercase tracking-wider text-[#8A96A5]">Historique réel</span></div>{performanceChartData.length>=2?<div className="mt-2 h-[170px]"><ResponsiveContainer width="100%" height="100%"><LineChart data={performanceChartData} margin={{top:8,right:12,left:0,bottom:0}}><CartesianGrid stroke="#E7ECF2" strokeDasharray="2 3" vertical={false}/><XAxis dataKey="period" tick={{fill:"#718096",fontSize:8}} axisLine={{stroke:"#CCD5E0"}} tickLine={false}/><YAxis tick={{fill:"#718096",fontSize:8}} axisLine={false} tickLine={false} width={28}/><Tooltip formatter={(v)=>typeof v==="number"?"Indice "+v.toLocaleString("fr-FR",{maximumFractionDigits:1}):"Non disponible"}/><Line type="monotone" dataKey="revenue" name="Chiffre d’affaires" stroke="#12365F" strokeWidth={2.3} dot={{r:2.5}} connectNulls={false}/><Line type="monotone" dataKey="ebitda" name="EBE" stroke="#4385B9" strokeWidth={2.1} dot={{r:2.5}} connectNulls={false}/><Line type="monotone" dataKey="netIncome" name="Résultat net" stroke="#C39A4B" strokeWidth={2.1} dot={{r:2.5}} connectNulls={false}/></LineChart></ResponsiveContainer></div>:<p className="mt-3 border-l-2 border-[#C8A45D] pl-3 text-[9px] leading-5 text-[#65748A]">La tendance n’est pas représentée : au moins deux observations mensuelles exploitables sont nécessaires. Aucune valeur historique n’est reconstituée artificiellement.</p>}<div className="mt-2 flex flex-wrap gap-x-4 text-[8px] font-semibold text-[#65748A]"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[#12365F]"/>Chiffre d’affaires</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[#4385B9]"/>EBE</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[#C39A4B]"/>Résultat net</span></div></div>
              <div className="mt-4 bg-[#F4F7FA] px-3 py-2.5"><p className="text-[8px] font-extrabold uppercase tracking-[.13em] text-[#173E70]">Lecture financière</p><p className="mt-1 text-[9px] leading-[1.6] text-[#56677C]">{profitabilityCommentary}</p></div><div className="mt-auto pt-4"><ReportPageFooter page="3" /></div>
            </section>
            <section className="fisfin-report-page">
              <ReportPageHeader page="4" title="Structure financière" />
              <div className="mb-4"><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#9A793C]">03 · Équilibres de financement</p><h1 className="mt-1 text-[22px] font-semibold tracking-[-.03em] text-[#092B55]">Structure et trésorerie</h1><p className="mt-1 text-[10px] text-[#718096]">Soldes de clôture · référentiel SYSCOHADA</p></div>
              <div className="grid grid-cols-2 gap-3">{(["IND013","IND016","IND017","IND018"] as IndicatorId[]).map(id=>{const v=snapshot.indicators[id];return <div key={id} className="border border-[#DCE4ED] bg-[#F8FAFC] px-3 py-3"><p className="text-[8px] font-bold uppercase tracking-[.1em] text-[#718096]">{getFinancialIndicatorName(id)}</p><p className="mt-2 text-[17px] font-bold tracking-[-.03em] text-[#0B2D57] tabular-nums">{indicatorValue(v.value,v.unit,currency)}</p><p className="mt-1 text-[8px] font-semibold text-[#758399]">{financialStatusLabel(v.status)}</p></div>})}</div>
              <div className="mt-5 grid grid-cols-2 gap-5"><div><h3 className="border-b-2 border-[#173E70] pb-2 text-[10px] font-extrabold uppercase tracking-[.11em] text-[#12365F]">Postes de bilan</h3><table className="mt-1 w-full text-[9px]"><thead><tr className="border-b border-[#CBD5E1] text-left text-[8px] font-bold uppercase tracking-wider text-[#748197]"><th className="py-2">Poste</th><th className="py-2 text-right">Montant</th></tr></thead><tbody>{[["Actif immobilisé net","V109"],["Ressources stables","V215"],["Actif circulant","V117"],["Passif circulant","V221"],["Trésorerie-actif","V121"],["Trésorerie-passif","V224"]].map(([label,id])=><tr key={id} className="border-b border-[#E7ECF2]"><td className="py-2 font-semibold text-[#3D4E63]">{label}</td><td className="py-2 text-right font-bold tabular-nums text-[#12365F]">{money(snapshot.variables[id],currency)}</td></tr>)}</tbody></table></div>
                <div className="border border-[#DCE4ED] p-3"><h3 className="text-[9px] font-extrabold uppercase tracking-[.12em] text-[#173E70]">Comparaison des équilibres</h3><p className="mt-1 text-[8px] text-[#7B8797]">FRNG, BFR et trésorerie nette · {currency}</p>{balanceChartData.length>=2?<div className="mt-3 h-[220px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={balanceChartData} margin={{top:8,right:4,left:0,bottom:4}}><CartesianGrid stroke="#E7ECF2" strokeDasharray="2 3" vertical={false}/><XAxis dataKey="label" tick={{fill:"#65748A",fontSize:8}} axisLine={{stroke:"#CCD5E0"}} tickLine={false}/><YAxis tickFormatter={compactMoney} tick={{fill:"#718096",fontSize:8}} axisLine={false} tickLine={false} width={38}/><Tooltip formatter={v=>money(typeof v==="number"?v:Number(v),currency)}/><Bar dataKey="value" name="Montant" radius={[3,3,0,0]}>{balanceChartData.map(entry=><Cell key={entry.label} fill={entry.fill}/>)}</Bar></BarChart></ResponsiveContainer></div>:<div className="mt-4 space-y-2"><p className="border-l-2 border-[#C8A45D] pl-3 text-[10px] leading-5 text-[#65748A]">La représentation compare uniquement les agrégats effectivement calculables. Les données absentes ne sont ni estimées ni assimilées à zéro.</p><div className="grid grid-cols-3 gap-2">{(["IND013","IND016","IND017"] as IndicatorId[]).map((id)=>{const item=snapshot.indicators[id];return <div key={id} className="border border-[#DCE4ED] bg-[#F8FAFC] p-2"><p className="text-[8px] font-bold uppercase text-[#718096]">{getFinancialIndicatorName(id)}</p><p className="mt-1 text-[11px] font-bold text-[#173E70]">{indicatorValue(item.value,item.unit,currency)}</p><p className="mt-1 text-[8px] text-[#718096]">{financialStatusLabel(item.status)}</p></div>})}</div></div>}</div></div>
              <div className="mt-5 border-l-[3px] border-[#C8A45D] bg-[#F8F6F1] px-3 py-3"><p className="text-[8px] font-extrabold uppercase tracking-[.13em] text-[#866B39]">Contrôle de cohérence</p><p className="mt-1 text-[9px] leading-[1.6] text-[#5B5B55]">{structureCommentary}</p></div><div className="mt-auto pt-5"><ReportPageFooter page="4" /></div>
            </section>
            <section className="fisfin-report-page">
              <ReportPageHeader page="5" title="Risques et conclusion" />
              <div className="mb-4"><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#9A793C]">04 · Diagnostic et suites à donner</p><h1 className="mt-1 text-[22px] font-semibold tracking-[-.03em] text-[#092B55]">Points de vigilance et recommandations</h1><p className="mt-1 text-[10px] text-[#718096]">Constats issus des diagnostics, alertes et contrôles FISFIN</p></div>
              <div className="grid grid-cols-3 gap-2"><div className="border border-[#DCE4ED] px-3 py-2.5"><p className="text-[8px] font-bold uppercase tracking-wider text-[#77869A]">Alertes identifiées</p><p className="mt-1 text-[20px] font-bold text-[#173E70]">{alerts.length}</p></div><div className="border border-[#DCE4ED] px-3 py-2.5"><p className="text-[8px] font-bold uppercase tracking-wider text-[#77869A]">Contrôles exécutés</p><p className="mt-1 text-[20px] font-bold text-[#173E70]">{snapshot.controls.length}</p></div><div className="border border-[#DCE4ED] px-3 py-2.5"><p className="text-[8px] font-bold uppercase tracking-wider text-[#77869A]">Moteur financier</p><p className="mt-1 text-[11px] font-bold text-[#173E70]">{snapshot.engineVersion}</p></div></div>
              <div className="mt-5"><h3 className="border-b-2 border-[#173E70] pb-2 text-[10px] font-extrabold uppercase tracking-[.11em] text-[#12365F]">Constats prioritaires</h3>{alerts.length>0?<table className="mt-1 w-full text-[9px]"><thead><tr className="border-b border-[#CBD5E1] text-left text-[8px] font-bold uppercase tracking-wider text-[#748197]"><th className="py-2">Constat</th><th className="py-2">Niveau</th><th className="py-2 pl-3">Incidence / observation</th></tr></thead><tbody>{alerts.slice(0,5).map(item=><tr key={item.id} className="border-b border-[#E7ECF2] align-top"><td className="py-2.5 pr-2 font-semibold text-[#34465D]">{item.name}</td><td className="py-2.5 pr-2 font-bold text-[#173E70]">{severityLabel(item.severity)}</td><td className="py-2.5 pl-3 leading-[1.55] text-[#65748A]">{item.message}</td></tr>)}</tbody></table>:<p className="mt-3 border-l-2 border-[#8AA99C] pl-3 text-[9px] leading-5 text-[#65748A]">Aucune alerte prioritaire n’a été générée par les règles actuellement exécutées. Cette absence de signal ne remplace pas l’examen des postes comptables et des pièces justificatives.</p>}</div>
              <div className="mt-5"><h3 className="border-b-2 border-[#173E70] pb-2 text-[10px] font-extrabold uppercase tracking-[.11em] text-[#12365F]">Contrôles de cohérence</h3><table className="mt-1 w-full text-[9px]"><thead><tr className="border-b border-[#CBD5E1] text-left text-[8px] font-bold uppercase tracking-wider text-[#748197]"><th className="py-2">Contrôle</th><th className="py-2">Résultat</th><th className="py-2 pl-3">Observation</th></tr></thead><tbody>{snapshot.controls.slice(0,5).map(item=><tr key={item.id} className="border-b border-[#E7ECF2] align-top"><td className="py-2 font-semibold text-[#34465D]">{item.name}</td><td className="py-2 font-bold text-[#173E70]">{financialStatusLabel(item.status)}</td><td className="py-2 pl-3 leading-[1.5] text-[#65748A]">{item.message}</td></tr>)}</tbody></table></div>
              <div className="mt-5 border border-[#DCE4ED] bg-[#F8FAFC] p-3"><h3 className="text-[9px] font-extrabold uppercase tracking-[.12em] text-[#173E70]">Actions de gestion proposées</h3>{alerts.length>0?<ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[9px] leading-[1.55] text-[#526278]">{alerts.slice(0,4).map(item=><li key={item.id}><strong className="text-[#243D5C]">{item.name}.</strong> {item.recommendation||item.message}</li>)}</ol>:<p className="mt-2 text-[9px] leading-[1.6] text-[#526278]">Maintenir le suivi mensuel des marges, des équilibres de financement et de la trésorerie ; documenter les écarts significatifs et rapprocher les agrégats des pièces comptables justificatives.</p>}</div>
              <div className="mt-4 border-t border-[#D8E0EA] pt-3 text-[8px] leading-[1.6] text-[#7B8797]"><p><strong className="text-[#42546A]">Sources :</strong> {selectedImport.file_name} · version V{selectedImport.version} · mois analysé : {monthLabel(selectedImport.period_end)} · balance {selectedImport.status==="valide"?"validée":"en analyse"} · moteur FISFIN {snapshot.engineVersion} · référentiel SYSCOHADA.</p><p className="mt-1"><strong className="text-[#42546A]">Limites :</strong> l’analyse dépend de l’exhaustivité de la balance et de la disponibilité des postes nécessaires. Les indicateurs indisponibles ne sont pas estimés.</p></div>
              <div className="mt-auto pt-4"><ReportPageFooter page="5" /></div>
            </section>
          </div>
        </article>

      )}

      <style>{`
        .fisfin-print-report{background:#e9eef4}
        .fisfin-report-pages{display:flex;flex-direction:column;align-items:center;gap:26px;padding:26px;background:#e9eef4}
        .fisfin-report-page{box-sizing:border-box;position:relative;width:min(100%,794px);min-height:1123px;margin:0 auto;padding:42px 48px 34px;display:flex;flex-direction:column;overflow:visible;background:#fff;color:#24364b;border:1px solid #d5dde7;border-radius:1px;box-shadow:0 12px 34px rgba(8,43,89,.09)}\n        .fisfin-report-page h1{font-family:Inter,ui-sans-serif,system-ui,sans-serif}\n        .fisfin-summary-kpi{position:relative;border-top:3px solid #173E70;box-shadow:0 2px 8px rgba(18,54,95,.04)}\n        .fisfin-report-page h3{font-family:Inter,ui-sans-serif,system-ui,sans-serif}\n        .fisfin-report-page table thead{background:#F1F4F8}\n        .fisfin-report-page .recharts-wrapper{font-family:Inter,ui-sans-serif,system-ui,sans-serif}\n        .fisfin-cover{background:linear-gradient(145deg,#071F42 0%,#0B376B 58%,#124B7E 100%)!important}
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
        .fisfin-report-page{font-family:Inter,ui-sans-serif,system-ui,sans-serif;letter-spacing:-.008em}
        .fisfin-report-page h1{font-weight:650}
        .fisfin-report-page p{orphans:3;widows:3}
        .fisfin-report-page table td{font-size:9.5px}
        .fisfin-report-page .recharts-cartesian-axis-tick-value{font-size:9px}
        .fisfin-report-page .recharts-tooltip-wrapper{font-size:10px}
        .fisfin-report-page .fisfin-summary-kpi{padding:18px 17px;border-top-width:4px}
        .fisfin-report-page .fisfin-summary-kpi p:nth-of-type(2){font-size:25px}
        .fisfin-report-page .fisfin-summary-kpi p:last-child{font-size:10px}
        .fisfin-report-page svg{overflow:visible}

        /* Refonte éditoriale : priorité à la lecture sur écran et à l'impression */
        .fisfin-report-page{padding:46px 52px 38px;line-height:1.55}
        .fisfin-report-page .text-\\[8px\\]{font-size:9.5px!important;line-height:1.5}
        .fisfin-report-page .text-\\[9px\\]{font-size:10.5px!important;line-height:1.55}
        .fisfin-report-page .text-\\[10px\\]{font-size:11px!important;line-height:1.6}
        .fisfin-report-page .text-\\[11px\\]{font-size:12px!important;line-height:1.5}
        .fisfin-report-page h1{font-size:26px;line-height:1.16}
        .fisfin-report-page h3{font-size:12px;line-height:1.35}
        .fisfin-report-page table td{font-size:10.5px;line-height:1.5;padding-top:9px;padding-bottom:9px}
        .fisfin-report-page table th{font-size:9px}
        .fisfin-report-page .fisfin-summary-kpi{min-height:112px;padding:19px}
        .fisfin-report-page .fisfin-summary-kpi p:nth-of-type(2){font-size:23px;line-height:1.2}
        .fisfin-report-page .recharts-wrapper{min-width:0}
        .fisfin-report-page .recharts-cartesian-axis-tick-value{font-size:10px}
        .fisfin-cover{background:#fff!important;color:#102f56!important;padding:58px 60px 42px!important}
        .fisfin-cover header{border-color:#cbd5e1!important}
        .fisfin-cover header .rounded-xl{background:#f1f5f9!important}
        .fisfin-cover header .text-white,.fisfin-cover header p{color:#12365f!important}
        .fisfin-cover header p.text-\\[9px\\]{color:#657b94!important}
        .fisfin-cover .fisfin-cover-label{color:#9a793c!important}
        .fisfin-cover h1{color:#0b2d57!important;font-size:58px!important;line-height:1.02!important;max-width:520px}
        .fisfin-cover .text-\\[15px\\]{color:#526780!important;font-size:17px!important;line-height:1.65!important}
        .fisfin-cover .border-white\\/20{border-color:#d7e0ea!important}
        .fisfin-cover .text-\\[9px\\]{color:#667b93!important}
        .fisfin-cover .text-\\[17px\\],.fisfin-cover .text-\\[16px\\],.fisfin-cover .text-\\[13px\\]{color:#173b66!important}
        .fisfin-cover footer{border-color:#cbd5e1!important;color:#657b94!important}
        .fisfin-cover footer span{color:#657b94!important}
        .fisfin-cover .h-\\[3px\\]{background:#b68a36!important}

        @page{size:A4;margin:0}
        @media print{
          html,body{width:210mm!important;background:#fff!important;margin:0!important;padding:0!important}
          .fisfin-report-pages{display:block;padding:0;background:#fff}
          .fisfin-report-page{width:210mm;height:auto;min-height:297mm;max-height:none;margin:0;padding:12mm 14mm 10mm;border:0;border-radius:0;box-shadow:none;overflow:visible;page-break-after:always;break-after:page}
          .fisfin-report-page:last-child{page-break-after:auto;break-after:auto}
          .fisfin-cover{width:210mm;height:auto;min-height:297mm;max-height:none;padding:15mm;page-break-after:always;break-after:page;background:#082B59!important;overflow:visible}
          body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
          .fisfin-main{padding:0!important}
          .fisfin-print-report{width:210mm;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important}
          .fisfin-page-header,.fisfin-page-footer,.fisfin-report-page table,.fisfin-report-page svg{break-inside:avoid}
          .fisfin-report-page{font-size:9pt;break-inside:avoid-page}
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
