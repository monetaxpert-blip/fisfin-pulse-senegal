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
  const structureMetrics: IndicatorId[] = ["IND013", "IND016", "IND017", "IND018"];
  const canExport = !!snapshot && !!selectedImport && Object.keys(snapshot.variables ?? {}).length > 0;
  const officialReport = !!snapshot?.ready && selectedImport?.status === "valide" && selectedImport.is_reference;
  const performanceHistory = snapshot?.history ?? [];
  const performanceMax = Math.max(1, ...performanceHistory.flatMap((point) => [point.revenue ?? 0, point.ebitda ?? 0, point.netIncome ?? 0]));
  const performanceX = (index: number) => performanceHistory.length <= 1 ? 50 : 50 + index * (700 / (performanceHistory.length - 1));
  const performanceY = (value: number | null) => value === null ? 220 : 220 - (Math.max(0, value) / performanceMax) * 190;
  const performanceSeries = [
    { key: "revenue", label: "Chiffre d’affaires", color: "#102B5A" },
    { key: "ebitda", label: "EBE", color: "#2767B1" },
    { key: "netIncome", label: "Résultat net", color: "#7CB6E8" },
  ] as const;
  const profitabilitySeries = [
    { label: "Marge commerciale", value: snapshot?.indicators.IND003.value ?? null },
    { label: "Marge EBE", value: snapshot?.indicators.IND005.value ?? null },
    { label: "Marge nette", value: snapshot?.indicators.IND008.value ?? null },
    { label: "ROE", value: snapshot?.indicators.IND010.value ?? null },
    { label: "ROA", value: snapshot?.indicators.IND011.value ?? null },
  ].filter((item): item is { label: string; value: number } => typeof item.value === "number" && Number.isFinite(item.value));
  const profitabilityMax = Math.max(1, ...profitabilitySeries.map((item) => Math.abs(item.value)));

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
        <article id="fisfin-report" className="fisfin-print-report overflow-hidden rounded-2xl border border-slate-200 bg-white text-[#10233F] shadow-[0_18px_55px_rgba(16,35,63,0.09)]">
          <header className="fisfin-report-page fisfin-report-cover relative flex min-h-[680px] flex-col justify-between overflow-hidden bg-[#10233F] px-7 py-9 text-white sm:px-12 sm:py-12">
            <div className="fisfin-cover-orb" aria-hidden="true" />
            <div className="relative z-10 flex flex-col justify-between gap-8 sm:flex-row sm:items-start">
              <div>
                <div className="inline-flex rounded-xl bg-white px-3 py-2"><Logo className="h-12 w-auto" /></div><p className="mt-4 text-[11px] font-bold uppercase tracking-[0.24em] text-[#A9C8E8]">FISFIN / ESPACE FINANCIER</p>
                <div className="mt-8 h-px w-14 bg-[#D8A64B]" />
                <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-[#A9C8E8]">Rapport de performance</p>
                <h1 className="mt-3 max-w-2xl text-3xl font-semibold leading-tight tracking-tight sm:text-[42px]">Rapport financier</h1>
                <p className="mt-3 text-base text-slate-200">{ws.activeCompany.name}</p>
                <p className="mt-1 text-sm text-slate-300">Exercice {ws.activeFiscalYear.label}</p>
              </div>
              <div className="fisfin-cover-period rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm sm:min-w-[230px]">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#A9C8E8]">Période analysée</p>
                <p className="mt-2 text-lg font-semibold">{dateLabel(selectedImport.period_start)}</p>
                <p className="text-sm text-slate-300">au {dateLabel(selectedImport.period_end)}</p>
                <div className="mt-4 border-t border-white/15 pt-3 text-xs text-slate-300">
                  <p>Édité le {new Date().toLocaleDateString("fr-FR")}</p>
                  <p className="mt-1">Version de balance V{selectedImport.version}</p>
                </div>
              </div>
            </div>
            <div className="relative z-10 mt-9 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-300">
              <span>Finance et suivi financier</span>
              <span>{officialReport ? "Rapport de référence validé" : "Aperçu non officiel"}</span>
            </div>
          </header>

          <div className="fisfin-report-pages">
            <section className="fisfin-report-page">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="fisfin-section-kicker">01 / Vue d’ensemble</p>
                  <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Synthèse exécutive</h2>
                </div>
                <p className="text-xs text-slate-500">Indicateurs clés de la période</p>
              </div>
              <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-600">Cette synthèse présente les principaux agrégats recalculés à partir des lignes de la balance avec le moteur financier FISFIN {snapshot.engineVersion}. Les données indisponibles restent signalées comme telles : aucune valeur n’est estimée ni remplacée par zéro.</p>
              <div className="mt-4 rounded-xl border-l-4 border-[#2767B1] bg-[#F2F6FC] px-4 py-3"><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#2767B1]">Lecture de la période</p><p className="mt-1 text-sm leading-6 text-[#233B59]">Les indicateurs d’activité et de résultat sont consolidés depuis le début de l’exercice jusqu’à la période sélectionnée. Les indicateurs de structure financière reposent sur les soldes de clôture de cette période. Cette distinction permet de lire ensemble la performance cumulée et la situation financière à date.</p></div>
              <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {keyMetrics.map((metric, index) => <div key={metric.label} className="fisfin-kpi-card relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 sm:p-5"><span className="text-[10px] font-bold tracking-[0.16em] text-slate-400">0{index + 1}</span><p className="mt-3 min-h-9 text-xs font-semibold uppercase leading-5 tracking-wide text-slate-500">{metric.label}</p><p className="mt-2 break-words text-[clamp(1.25rem,2vw,1.75rem)] font-bold leading-tight tracking-tight tabular-nums text-[#10233F]">{money(metric.value, currency)}</p><p className="mt-3 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">{metric.description}</p></div>)}
              </div>
            </section>

            <section className="fisfin-report-page">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><p className="fisfin-section-kicker">02 / Activité et rentabilité</p><h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Lecture des performances</h2></div>
                <p className="text-xs text-slate-500">Montants en FCFA · ratios en pourcentage</p>
              </div>
              <div className="mt-5 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
                <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                  <h3 className="text-sm font-bold text-[#10233F]">Évolution de l’activité et du résultat</h3>
                  <p className="mt-1 text-xs text-slate-500">Chiffre d’affaires, EBE et résultat net par mois disponible.</p>
                  {performanceHistory.length > 1 ? <div className="mt-4">
                    <svg viewBox="0 0 800 260" role="img" aria-label="Courbes mensuelles du chiffre d'affaires, de l'EBE et du résultat net" className="h-auto w-full overflow-visible">
                      {[30,80,130,180,230].map((y)=><line key={y} x1="45" y1={y} x2="760" y2={y} stroke="#E8EEF6" strokeWidth="1"/>)}
                      {performanceSeries.map((series)=><g key={series.key}>
                        <polyline fill="none" stroke={series.color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" points={performanceHistory.map((point,index)=>{const value=point[series.key];return value===null?null:(performanceX(index)+","+performanceY(value));}).filter(Boolean).join(" ")}/>
                        {performanceHistory.map((point,index)=>{const value=point[series.key];return value===null?null:<circle key={point.periodEnd+series.key} cx={performanceX(index)} cy={performanceY(value)} r="4.5" fill={series.color}/>;})}
                      </g>)}
                      {performanceHistory.map((point,index)=><text key={point.periodEnd} x={performanceX(index)} y="252" textAnchor="middle" fontSize="12" fill="#64748B">{new Date(point.periodEnd+"T00:00:00Z").toLocaleDateString("fr-FR",{month:"short",timeZone:"UTC"})}</text>)}
                    </svg>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">{performanceSeries.map((series)=><span key={series.key} className="inline-flex items-center gap-2 text-xs text-slate-600"><i className="h-2.5 w-2.5 rounded-full" style={{background:series.color}}/>{series.label}</span>)}</div>
                  </div> : <div className="mt-5 rounded-xl bg-[#F7F9FC] p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-3"><p className="text-sm font-bold text-[#10233F]">Structure des résultats sur la période</p><span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Janvier 2026</span></div>
                    <p className="mt-1 text-xs leading-5 text-slate-500">Une seule période est disponible : le graphique compare les montants constatés, sans simuler une évolution dans le temps.</p>
                    <div className="mt-5 space-y-4">
                      {[
                        {label:"Chiffre d’affaires",value:snapshot.variables.V310,color:"#102B5A"},
                        {label:"Excédent brut d’exploitation",value:snapshot.variables.V323,color:"#2767B1"},
                        {label:"Résultat net",value:snapshot.variables.V342,color:"#7CB6E8"},
                        {label:"Capacité d’autofinancement",value:snapshot.variables.V401,color:"#D8A64B"},
                      ].filter((item)=>typeof item.value==="number").map((item)=>{
                        const max=Math.max(1,...[snapshot.variables.V310,snapshot.variables.V323,snapshot.variables.V342,snapshot.variables.V401].filter((value):value is number=>typeof value==="number").map(Math.abs));
                        return <div key={item.label}>
                          <div className="mb-1.5 flex items-center justify-between gap-3"><span className="text-xs font-semibold text-slate-600">{item.label}</span><strong className="text-xs tabular-nums text-[#10233F]">{money(item.value,currency)}</strong></div>
                          <div className="h-4 overflow-hidden rounded-sm bg-white"><div className="h-full rounded-sm" style={{width:(Math.abs(item.value)/max*100)+"%",background:item.color}}/></div>
                        </div>;
                      })}
                    </div>
                    <p className="mt-4 border-t border-slate-200 pt-3 text-[11px] leading-5 text-slate-500">La comparaison porte sur les agrégats de la période. Elle ne constitue ni une comparaison avec un exercice antérieur ni une tendance mensuelle.</p>
                  </div>}
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                  <h3 className="text-sm font-bold text-[#10233F]">Comparaison des marges et rendements</h3>
                  <p className="mt-1 text-xs text-slate-500">Ratios réellement calculés par le moteur financier.</p>
                  <div className="mt-5 space-y-4">
                    {profitabilitySeries.map((item,index)=><div key={item.label}>
                      <div className="mb-1.5 flex items-center justify-between gap-3"><span className="text-xs font-medium text-slate-600">{item.label}</span><strong className="text-sm tabular-nums text-[#10233F]">{item.value.toLocaleString("fr-FR",{maximumFractionDigits:2})} %</strong></div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{width:(Math.max(0,Math.min(100,Math.abs(item.value)/profitabilityMax*100)))+"%",background:["#102B5A","#2767B1","#7CB6E8","#6A8DB8","#A6BDD8"][index%5]}}/></div>
                    </div>)}
                    {profitabilitySeries.length===0 && <p className="rounded-lg bg-slate-50 p-4 text-xs text-slate-500">Aucun ratio de rentabilité calculable pour cette période.</p>}
                  </div>
                  <p className="mt-5 border-t border-slate-100 pt-3 text-[11px] leading-5 text-slate-500">Les ROE et ROA calculés sur une période mensuelle sont des taux périodiques non annualisés. Ils ne doivent pas être comparés directement à des ratios annuels.</p>
                </div>
              </div>
            </section>

            <section className="fisfin-report-page">
              <div className="fisfin-section-heading">
                <div><p className="fisfin-section-kicker">03 / Structure financière</p><h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Équilibre financier</h2></div>
                <p className="max-w-sm text-xs leading-5 text-slate-500">Lecture des ressources, des besoins d’exploitation et de la liquidité à partir des données disponibles.</p>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {structureMetrics.map((id) => {
                  const item = snapshot.indicators[id];
                  const available = item?.value !== null && item?.value !== undefined;
                  return <div key={id} className={`fisfin-structure-card rounded-xl border p-4 ${available ? "border-slate-200 bg-[#F8FAFC]" : "border-dashed border-slate-300 bg-slate-50"}`}><p className="text-xs font-semibold leading-5 text-slate-500">{getFinancialIndicatorName(id)}</p><p className={`mt-3 break-words text-xl font-bold tracking-tight tabular-nums ${available ? "text-[#10233F]" : "text-slate-400"}`}>{indicatorValue(item?.value ?? null, item?.unit ?? "FCFA", currency)}</p><div className="mt-3 flex items-center gap-2 border-t border-slate-200/80 pt-3"><span className={`h-1.5 w-1.5 rounded-full ${available ? "bg-emerald-500" : "bg-slate-400"}`} /><p className="text-[11px] font-medium text-slate-500">{financialStatusLabel(item?.status)}</p></div></div>;
                })}
              </div>
              {(["IND013", "IND016", "IND017"] as const).every((id) => typeof snapshot.indicators[id]?.value === "number") && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                  <h3 className="text-sm font-bold text-[#10233F]">Lecture de l’équilibre financier</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Comparaison des ressources stables, du besoin de financement du cycle d’exploitation et de la trésorerie qui en résulte.</p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-3">
                    {(["IND013", "IND016", "IND017"] as const).map((id, index) => {
                      const value = Number(snapshot.indicators[id].value);
                      const max = Math.max(1, ...(["IND013", "IND016", "IND017"] as const).map((key) => Math.abs(Number(snapshot.indicators[key].value))));
                      const labels = ["Ressources stables (FRNG)", "Besoin d’exploitation (BFR)", "Trésorerie nette"];
                      const colors = ["#102B5A", "#7CB6E8", "#2767B1"];
                      return <div key={id}><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-slate-600">{labels[index]}</p><strong className="text-xs tabular-nums text-[#10233F]">{money(value, currency)}</strong></div><div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{width: (Math.abs(value) / max * 100) + "%", background: colors[index]}} /></div></div>;
                    })}
                  </div>
                  <p className="mt-3 text-[11px] leading-5 text-slate-500">La trésorerie nette traduit l’écart entre FRNG et BFR. La lecture reste soumise aux contrôles de cohérence du moteur financier.</p>
                </div>
              )}
            </section>

            <section className="fisfin-report-page">
              <div>
                <p className="fisfin-section-kicker">05 / Décisions et plan d’action</p>
                <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Recommandations à la direction</h2>
                <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">Les actions ci-dessous sont formulées à partir des indicateurs et des contrôles disponibles. Elles visent à faciliter les décisions de gestion et ne remplacent pas l’analyse détaillée des pièces comptables.</p>
              </div>
              <div className="mt-6 space-y-3">
                {(alerts.length ? alerts.slice(0,5).map((item,index)=>({title:item.name,body:item.recommendation || item.message,priority:item.severity,index})) : [
                  {title:"Préserver la rentabilité opérationnelle",body:"Suivre chaque mois l’évolution du chiffre d’affaires, de la marge commerciale et de l’EBE afin d’identifier rapidement toute dégradation de la performance.",priority:"info",index:0},
                  {title:"Piloter le besoin en fonds de roulement",body:"Organiser un suivi régulier des délais clients, des niveaux de stocks et des délais fournisseurs pour maîtriser les ressources mobilisées par le cycle d’exploitation.",priority:"info",index:1},
                  {title:"Sécuriser la trésorerie prévisionnelle",body:"Actualiser un plan de trésorerie glissant et rapprocher les encaissements attendus des échéances fournisseurs, sociales et financières.",priority:"info",index:2},
                ]).map((item,index)=><div key={item.title} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-[54px_1fr] sm:p-5">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#EEF3F9] text-sm font-extrabold text-[#2767B1]">0{index+1}</div>
                  <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-[#10233F]">{item.title}</h3><span className="rounded-full bg-[#F2F6FC] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#476A91]">{item.priority==="critique"?"Priorité élevée":item.priority==="attention"?"À surveiller":"Pilotage"}</span></div><p className="mt-2 text-sm leading-6 text-slate-600">{item.body}</p></div>
                </div>)}
              </div>
              <div className="mt-6 rounded-xl bg-[#10233F] p-5 text-white sm:p-6">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#A9C8E8]">Décision attendue</p>
                <p className="mt-2 text-base font-semibold leading-7">Valider le suivi mensuel des indicateurs de performance, du cycle d’exploitation et de la trésorerie, avec une revue des écarts à chaque réunion de direction.</p>
              </div>
            </section>

            <section className="fisfin-report-page">
              <div>
                <p className="fisfin-section-kicker">06 / Comprendre les indicateurs</p>
                <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Repères de lecture pour les décideurs</h2>
                <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">Cette page traduit les principaux indicateurs financiers en questions concrètes de gestion.</p>
              </div>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {[
                  ["Chiffre d’affaires","Quel volume de ventes l’entreprise a-t-elle réalisé sur la période ?"],
                  ["EBE","L’activité courante génère-t-elle des ressources avant amortissements et financement ?"],
                  ["Résultat net","Après l’ensemble des charges et produits, l’entreprise dégage-t-elle un bénéfice ou une perte ?"],
                  ["CAF","Quelles ressources internes l’activité peut-elle potentiellement consacrer à l’investissement, au remboursement ou au développement ?"],
                  ["FRNG","Les ressources stables financent-elles suffisamment les emplois durables et laissent-elles une marge pour l’exploitation ?"],
                  ["BFR","Combien de ressources l’entreprise doit-elle mobiliser pour financer le décalage entre stocks, clients et fournisseurs ?"],
                  ["Trésorerie nette","Après financement du cycle d’exploitation, quelle position de trésorerie ressort de l’équilibre FRNG-BFR ?"],
                  ["Liquidité générale","Les actifs à court terme couvrent-ils les dettes à court terme selon le ratio calculé ?"],
                ].map(([label,description],index)=><div key={label} className="rounded-xl border border-slate-200 p-4"><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#4776A8]">Repère 0{index+1}</p><h3 className="mt-2 text-sm font-bold text-[#10233F]">{label}</h3><p className="mt-1.5 text-xs leading-5 text-slate-600">{description}</p></div>)}
              </div>
              <p className="mt-5 rounded-lg border-l-4 border-[#D8A64B] bg-[#FBF8F0] px-4 py-3 text-xs leading-5 text-[#6C5730]">Les ratios de rentabilité calculés sur un mois sont des taux périodiques non annualisés. Leur comparaison doit se faire sur des périodes de même durée et selon un périmètre comptable homogène.</p>
            </section>

            <section className="fisfin-report-page">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className="fisfin-section-kicker">04 / Gouvernance et vigilance</p><h2 className="mt-1 text-xl font-bold tracking-tight">Points d’attention</h2></div>
                <span className={\`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider \${alerts.length ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}\`}>{alerts.length ? \`\${alerts.length} point(s) à examiner\` : "Aucun point prioritaire"}</span>
              </div>
              {alerts.length > 0 ? <div className="mt-5 divide-y divide-slate-200">{alerts.slice(0, 8).map((item) => <div key={item.kind + item.id} className="py-4 first:pt-0 last:pb-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-bold text-[#10233F]">{item.name}</p><span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">{item.kind}</span><span className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">{severityLabel(item.severity)}</span></div><p className="mt-2 text-sm leading-6 text-slate-600">{item.message}</p>{item.recommendation && <p className="mt-2 text-sm leading-6 text-[#10233F]"><strong>Action proposée :</strong> {item.recommendation}</p>}</div>)}</div> : <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-600">Aucun point d’attention prioritaire n’a été remonté par les règles de contrôle disponibles sur cette période. Cette conclusion reste limitée au périmètre des contrôles exécutés et des données reçues.</p>}
              <div className="mt-6 rounded-xl border border-slate-200 bg-[#F8FAFC] p-5">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#4776A8]">Périmètre de vigilance</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">L’absence d’alerte prioritaire ne signifie pas l’absence de risque. Elle signifie uniquement qu’aucune règle exécutée sur les données disponibles n’a déclenché de signal prioritaire.</p>
              </div>
            </section>

            <section className="fisfin-report-page">
              <div>
                <p className="fisfin-section-kicker">05 / Décisions et plan d’action</p>
                <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Recommandations à la direction</h2>
                <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">Les actions ci-dessous sont formulées à partir des indicateurs et des contrôles disponibles. Elles visent à faciliter les décisions de gestion et ne remplacent pas l’analyse détaillée des pièces comptables.</p>
              </div>
              <div className="mt-6 space-y-3">
                {(alerts.length ? alerts.slice(0,5).map((item,index)=>({title:item.name,body:item.recommendation || item.message,priority:item.severity,index})) : [
                  {title:"Préserver la rentabilité opérationnelle",body:"Suivre chaque mois l’évolution du chiffre d’affaires, de la marge commerciale et de l’EBE afin d’identifier rapidement toute dégradation de la performance.",priority:"info",index:0},
                  {title:"Piloter le besoin en fonds de roulement",body:"Organiser un suivi régulier des délais clients, des niveaux de stocks et des délais fournisseurs pour maîtriser les ressources mobilisées par le cycle d’exploitation.",priority:"info",index:1},
                  {title:"Sécuriser la trésorerie prévisionnelle",body:"Actualiser un plan de trésorerie glissant et rapprocher les encaissements attendus des échéances fournisseurs, sociales et financières.",priority:"info",index:2},
                ]).map((item,index)=><div key={item.title} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-[54px_1fr] sm:p-5">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#EEF3F9] text-sm font-extrabold text-[#2767B1]">0{index+1}</div>
                  <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-[#10233F]">{item.title}</h3><span className="rounded-full bg-[#F2F6FC] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#476A91]">{item.priority==="critique"?"Priorité élevée":item.priority==="attention"?"À surveiller":"Pilotage"}</span></div><p className="mt-2 text-sm leading-6 text-slate-600">{item.body}</p></div>
                </div>)}
              </div>
              <div className="mt-6 rounded-xl bg-[#10233F] p-5 text-white sm:p-6">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#A9C8E8]">Décision attendue</p>
                <p className="mt-2 text-base font-semibold leading-7">Valider le suivi mensuel des indicateurs de performance, du cycle d’exploitation et de la trésorerie, avec une revue des écarts à chaque réunion de direction.</p>
              </div>
            </section>

            <section className="fisfin-report-page">
              <div>
                <p className="fisfin-section-kicker">06 / Comprendre les indicateurs</p>
                <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Repères de lecture pour les décideurs</h2>
                <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">Cette page traduit les principaux indicateurs financiers en questions concrètes de gestion.</p>
              </div>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {[
                  ["Chiffre d’affaires","Quel volume de ventes l’entreprise a-t-elle réalisé sur la période ?"],
                  ["EBE","L’activité courante génère-t-elle des ressources avant amortissements et financement ?"],
                  ["Résultat net","Après l’ensemble des charges et produits, l’entreprise dégage-t-elle un bénéfice ou une perte ?"],
                  ["CAF","Quelles ressources internes l’activité peut-elle potentiellement consacrer à l’investissement, au remboursement ou au développement ?"],
                  ["FRNG","Les ressources stables financent-elles suffisamment les emplois durables et laissent-elles une marge pour l’exploitation ?"],
                  ["BFR","Combien de ressources l’entreprise doit-elle mobiliser pour financer le décalage entre stocks, clients et fournisseurs ?"],
                  ["Trésorerie nette","Après financement du cycle d’exploitation, quelle position de trésorerie ressort de l’équilibre FRNG-BFR ?"],
                  ["Liquidité générale","Les actifs à court terme couvrent-ils les dettes à court terme selon le ratio calculé ?"],
                ].map(([label,description],index)=><div key={label} className="rounded-xl border border-slate-200 p-4"><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#4776A8]">Repère 0{index+1}</p><h3 className="mt-2 text-sm font-bold text-[#10233F]">{label}</h3><p className="mt-1.5 text-xs leading-5 text-slate-600">{description}</p></div>)}
              </div>
              <p className="mt-5 rounded-lg border-l-4 border-[#D8A64B] bg-[#FBF8F0] px-4 py-3 text-xs leading-5 text-[#6C5730]">Les ratios de rentabilité calculés sur un mois sont des taux périodiques non annualisés. Leur comparaison doit se faire sur des périodes de même durée et selon un périmètre comptable homogène.</p>
            </section>

            <section className="fisfin-report-page">
              <div><p className="fisfin-section-kicker">07 / Piste d’audit</p><h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Traçabilité et référentiel</h2></div>
              <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
                <div className="grid gap-0 sm:grid-cols-2">
                  {[
                    ["Entreprise", ws.activeCompany.name],
                    ["Exercice", ws.activeFiscalYear.label],
                    ["Fichier source", selectedImport.file_name],
                    ["Version de balance", `V${selectedImport.version}`],
                    ["Statut du document", officialReport ? "Référence validée" : "Prévisualisation non officielle"],
                    ["Date de validation", selectedImport.status === "valide" ? dateLabel(selectedImport.validated_at) : "Non validée"],
                    ["Moteur financier", snapshot.engineVersion],
                    ["Période couverte", `${dateLabel(selectedImport.period_start)} au ${dateLabel(selectedImport.period_end)}`],
                  ].map(([label, value], index) => <div key={label} className={`min-w-0 border-b border-slate-100 p-4 ${index % 2 === 0 ? "sm:border-r" : ""}`}><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</p><p className="mt-1.5 break-words text-sm font-semibold leading-6 text-[#10233F]">{value}</p></div>)}
                </div>
              </div>
            </section>

            <footer className="fisfin-report-footer border-t-2 border-[#10233F] pt-5">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div className="max-w-3xl">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#4776A8]">FISFIN · Finance et suivi financier</p>
                  <p className="mt-2 text-xs leading-6 text-slate-500">{officialReport ? "Document généré à partir d’une balance mensuelle de référence validée." : "APERÇU NON OFFICIEL : cette balance n’est pas validée ou son analyse est incomplète."} Ce rapport constitue un support de pilotage et ne remplace pas les états financiers officiels. Les conclusions sont limitées aux données disponibles et aux contrôles documentés.</p>
                </div>
                <p className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Document confidentiel · {ws.activeCompany.name}</p>
              </div>
            </footer>
          </div>
        </article>
      )}

      <style>{`
        .fisfin-report-pages{display:flex;flex-direction:column;gap:28px;padding:28px}
        .fisfin-report-page{min-height:760px;padding:18px 0 24px;display:flex;flex-direction:column;justify-content:flex-start}
        .fisfin-report-page:not(:first-child){border-top:1px solid #e7edf4;padding-top:30px}
        .fisfin-section-kicker{font-size:10px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#6483a6}
        .fisfin-section-heading{display:flex;align-items:end;justify-content:space-between;gap:16px;flex-wrap:wrap}
        .fisfin-kpi-card:before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:#d8a64b}
        .fisfin-cover-orb{position:absolute;width:380px;height:380px;border:1px solid rgba(255,255,255,.08);border-radius:50%;right:-110px;top:-190px;box-shadow:0 0 0 38px rgba(255,255,255,.025),0 0 0 78px rgba(255,255,255,.02)}
        @page{size:A4;margin:12mm}
        @media print{
          html,body{background:#fff!important}
          .fisfin-report-pages{display:block;padding:0}
          .fisfin-report-page{min-height:0;page-break-after:always;break-after:page;padding:12mm 0}
          .fisfin-report-page:last-of-type{page-break-after:auto;break-after:auto}
          .fisfin-report-cover{min-height:270mm;page-break-after:always;break-after:page}
          .fisfin-report-pages>section{page-break-after:always;break-after:page}
          body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
          .fisfin-main{padding:0!important}
          .fisfin-print-report{border:0!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important}
          .fisfin-report-cover{break-inside:avoid}
          .fisfin-print-report section,.fisfin-report-footer{break-inside:avoid}
          .fisfin-print-report .fisfin-kpi-card,.fisfin-structure-card{break-inside:avoid}
          .fisfin-print-report{font-size:10pt}
        }
        @media(max-width:640px){.fisfin-section-heading{align-items:start}.fisfin-report-pages{padding:18px}.fisfin-report-page{min-height:0}}
      `}</style>
    </div>
  );
}
