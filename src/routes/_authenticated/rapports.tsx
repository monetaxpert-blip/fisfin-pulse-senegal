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
  return <footer className="fisfin-page-footer flex items-center justify-between border-t border-slate-200 pt-3 text-[9px] font-semibold text-slate-500"><span>FISFIN · Finance et suivi financier</span><span>Page {page} / 8</span></footer>;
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
            <div className="relative z-10 grid flex-1 items-center gap-8 py-12 lg:grid-cols-[1.08fr_.92fr]">
              <div className="max-w-xl">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.28em] text-[#A9D2F4]">Rapport de performance · {ws.activeFiscalYear.label}</p>
                <h1 className="mt-6 text-5xl font-black leading-[1.02] tracking-[-0.045em] sm:text-6xl">Rapport<br/><span className="text-[#8CC8F4]">d’analyse</span><br/>financière</h1>
                <p className="mt-6 max-w-md text-lg leading-8 text-blue-50">Une lecture structurée de la performance, de l’équilibre financier et des priorités de gestion.</p>
                <div className="mt-8 flex items-center gap-3"><span className="h-1 w-14 rounded-full bg-[#D9A441]"/><span className="text-[10px] font-bold uppercase tracking-[0.22em] text-blue-200">Édition FISFIN</span></div>
              </div>
              <div className="fisfin-cover-visual relative mx-auto w-full max-w-[430px]">
                <svg viewBox="0 0 440 420" role="img" aria-label="Illustration de la performance financière" className="w-full overflow-visible">
                  <defs><linearGradient id="fisfin-cover-panel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2D75B9" stopOpacity=".72"/><stop offset="1" stopColor="#0B2448" stopOpacity=".2"/></linearGradient><linearGradient id="fisfin-cover-line" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#80C7F5"/><stop offset="1" stopColor="#E5B95F"/></linearGradient></defs>
                  <rect x="35" y="28" width="370" height="350" rx="28" fill="url(#fisfin-cover-panel)" stroke="#B9D9F5" strokeOpacity=".28"/>
                  {[0,1,2,3].map(i=><line key={i} x1="70" x2="370" y1={105+i*62} y2={105+i*62} stroke="#D7E9F8" strokeOpacity=".16" strokeDasharray="4 7"/>)}
                  <path d="M70 292 L132 250 L192 264 L250 183 L310 198 L370 112" fill="none" stroke="url(#fisfin-cover-line)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/>
                  {[["70","292"],["132","250"],["192","264"],["250","183"],["310","198"],["370","112"]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="7" fill="#F1C66F" stroke="#fff" strokeWidth="3"/>)}
                  <rect x="78" y="62" width="116" height="50" rx="12" fill="#fff" fillOpacity=".12" stroke="#fff" strokeOpacity=".18"/><text x="94" y="82" fontSize="9" fill="#B9D9F5" letterSpacing="1.2">PERFORMANCE</text><text x="94" y="101" fontSize="16" fontWeight="700" fill="#fff">FISFIN</text>
                  <rect x="255" y="290" width="110" height="55" rx="12" fill="#D9A441"/><text x="270" y="311" fontSize="9" fontWeight="700" fill="#082B59">PILOTAGE</text><text x="270" y="330" fontSize="14" fontWeight="800" fill="#082B59">FINANCIER</text>
                </svg>
              </div>
            </div>
            <div className="relative z-10 grid gap-3 rounded-2xl border border-white/15 bg-[#061D3C]/65 p-5 backdrop-blur-sm sm:grid-cols-2">
              <div><p className="fisfin-cover-label">Entreprise</p><p className="mt-1 text-base font-extrabold">{ws.activeCompany.name}</p></div>
              <div><p className="fisfin-cover-label">Exercice</p><p className="mt-1 text-base font-extrabold">{ws.activeFiscalYear.label}</p></div>
              <div><p className="fisfin-cover-label">Période analysée</p><p className="mt-1 text-sm font-semibold">{dateLabel(selectedImport.period_start)} au {dateLabel(selectedImport.period_end)}</p></div>
              <div><p className="fisfin-cover-label">Responsable du rapport</p><p className="mt-1 text-sm font-semibold">Mamadou Demba Samb</p></div>
              <div className="sm:col-span-2"><p className="fisfin-cover-label">Source de données</p><p className="mt-1 break-all text-xs font-medium text-blue-50">{selectedImport.file_name} · Version V{selectedImport.version}</p></div>
            </div>
            <footer className="relative z-10 mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-[10px] font-semibold text-blue-200"><span>FISFIN · Votre gestion, simplifiée.</span><span>{officialReport ? "Référence validée" : "Prévisualisation non officielle"} · Page 1 / 8</span></footer>
          </section>
          <div className="fisfin-report-pages">
            <section className="fisfin-report-page">
              <ReportPageHeader page="1" title="Synthèse exécutive" />
              <p className="mt-4 text-sm leading-7 text-slate-700">{ws.activeCompany.name} présente sur la période {snapshot.variables.V310 === undefined ? "un niveau d’activité non déterminé par les données disponibles" : "un chiffre d’affaires de "+money(snapshot.variables.V310,currency)}, {snapshot.variables.V323 === undefined ? "une performance opérationnelle qui ne peut pas être chiffrée ici" : "un excédent brut d’exploitation de "+money(snapshot.variables.V323,currency)} et {snapshot.variables.V342 === undefined ? "un résultat net non déterminable" : "un résultat net de "+money(snapshot.variables.V342,currency)}. Les montants sont recalculés par le moteur financier FISFIN {snapshot.engineVersion} ; aucune valeur manquante n’est estimée.</p>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">{keyMetrics.map((metric,index)=><div key={metric.label} className="fisfin-summary-kpi rounded-xl border border-slate-200 bg-[#F8FAFD] p-5"><div className="flex items-center justify-between"><span className="text-[10px] font-extrabold tracking-[0.18em] text-slate-400">0{index+1}</span><span className="text-xl text-[#0B3A75]">{["▥","⚙","◆","◉"][index]}</span></div><p className="mt-3 text-xs font-bold uppercase leading-5 text-slate-600">{metric.label}</p><p className="mt-2 break-words text-2xl font-extrabold leading-tight tabular-nums text-[#082B59]">{money(metric.value,currency)}</p><p className="mt-2 text-xs leading-5 text-slate-500">{metric.description}</p></div>)}</div>
              <div className="mt-6 rounded-xl border border-[#C8DDF4] bg-[#EAF3FF] p-5"><h3 className="text-base font-extrabold text-[#082B59]">En résumé</h3><p className="mt-2 text-sm leading-6 text-slate-700">{alerts.length===0?"Les contrôles exécutés n’ont pas remonté de point prioritaire. La lecture reste limitée aux données et aux contrôles effectivement disponibles.":alerts.length+" point(s) de vigilance ressort(ent) des diagnostics et contrôles. La direction doit examiner en priorité les éléments détaillés dans les pages suivantes."}</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="2" /></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="2" title="Activité et performance" />
              <div className="mt-5"><h3 className="flex items-center gap-2 text-base font-extrabold"><span className="text-xl text-[#0B3A75]">▥</span> 2.1 Évolution du chiffre d’affaires</h3><div className="mt-3 rounded-xl border border-slate-200 p-4">
                {performanceHistory.length>1 ? <svg viewBox="0 0 760 280" className="h-auto w-full" role="img" aria-label="Évolution mensuelle du chiffre d'affaires, de l'EBE et du résultat net">
                  {[0,1,2,3,4].map(i=><g key={i}><line x1="65" y1={30+i*48} x2="720" y2={30+i*48} stroke="#DCE5EF"/><text x="54" y={34+i*48} textAnchor="end" fontSize="11" fill="#64748B">{Math.round(performanceMax*(4-i)/4/1000000)}M</text></g>)}
                  {performanceSeries.map(s=><polyline key={s.key} fill="none" stroke={s.color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" points={performanceHistory.map((p,i)=>p[s.key]===null?null:String(65+i*655/(performanceHistory.length-1))+","+String(222-Math.max(0,p[s.key]??0)/performanceMax*190)).filter(Boolean).join(" ")}/>)}
                  {performanceHistory.map((p,i)=><text key={p.periodEnd} x={65+i*655/(performanceHistory.length-1)} y="252" textAnchor="middle" fontSize="11" fill="#64748B">{new Date(p.periodEnd+"T00:00:00Z").toLocaleDateString("fr-FR",{month:"short",timeZone:"UTC"})}</text>)}
                </svg> : <div className="py-3"><p className="text-xs leading-5 text-slate-500">Une seule période mensuelle est disponible. Le graphique compare les montants constatés sans simuler une tendance historique.</p><div className="mt-5 space-y-4">{[{label:"Chiffre d’affaires",value:snapshot.variables.V310,color:"#082B59"},{label:"EBE",value:snapshot.variables.V323,color:"#1768B5"},{label:"Résultat net",value:snapshot.variables.V342,color:"#72BCEB"}].filter(x=>typeof x.value==="number").map(x=><div key={x.label}><div className="mb-1 flex justify-between gap-3 text-xs"><span>{x.label}</span><b>{money(x.value,currency)}</b></div><div className="h-4 rounded bg-slate-100"><div className="h-4 rounded" style={{width:(Math.abs(x.value??0)/Math.max(1,...[snapshot.variables.V310,snapshot.variables.V323,snapshot.variables.V342].filter((v):v is number=>typeof v==="number").map(Math.abs))*100)+"%",background:x.color}}/></div></div>)}</div></div>}
                <div className="mt-3 flex flex-wrap gap-5 text-xs text-slate-600">{performanceSeries.map(s=><span key={s.key} className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full" style={{background:s.color}}/>{s.label}</span>)}</div>
              </div></div>
              <div className="mt-6"><h3 className="flex items-center gap-2 text-base font-extrabold"><span className="text-xl text-[#0B3A75]">▥</span> 2.2 Rentabilité</h3><div className="mt-3 grid grid-cols-3 gap-3">{profitabilitySeries.filter(x=>["Marge commerciale","Marge EBE","Marge nette"].includes(x.label)).map((x,i)=><div key={x.label} className="rounded-lg border border-slate-200 p-3 text-center"><p className="text-lg font-extrabold text-[#082B59]">{x.value.toLocaleString("fr-FR",{maximumFractionDigits:2})} %</p><div className="mx-auto mt-2 h-24 max-w-16 rounded-t-md" style={{height:Math.max(8,Math.min(96,Math.abs(x.value)/100*96))+"px",background:["#082B59","#1768B5","#72BCEB"][i]}}/><p className="mt-2 text-[11px] font-semibold leading-4 text-slate-600">{x.label}</p></div>)}</div></div>
              <div className="mt-5 rounded-xl border border-[#C8DDF4] bg-[#EAF3FF] p-4"><p className="font-bold text-[#082B59]">À retenir</p><p className="mt-1 text-sm leading-6 text-slate-700">La marge nette représente {snapshot.indicators.IND008.value===null?"une donnée non disponible":snapshot.indicators.IND008.value.toLocaleString("fr-FR",{maximumFractionDigits:2})+" %"} du chiffre d’affaires. Les taux de ROE et ROA mensuels sont périodiques et non annualisés.</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="3" /></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="3" title="Équilibre financier" />
              <h3 className="mt-5 flex items-center gap-2 text-base font-extrabold">⚖ 3.1 Fonds de roulement et BFR</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">{(["IND013","IND016","IND017"] as const).map((id,i)=>{const v=snapshot.indicators[id];return <div key={id} className="rounded-xl border border-slate-200 bg-[#F8FAFD] p-4 text-center"><p className="text-xs font-bold text-slate-500">{["FRNG","BFR","Trésorerie nette"][i]}</p><p className="mt-4 text-xl font-extrabold text-[#082B59]">{indicatorValue(v?.value??null,v?.unit??"FCFA",currency)}</p><p className="mt-3 text-[11px] text-slate-500">{financialStatusLabel(v?.status)}</p></div>})}</div>
              {(["IND013","IND016","IND017"] as const).every(id=>typeof snapshot.indicators[id]?.value==="number")&&<div className="mt-5 rounded-xl border border-slate-200 p-4"><h3 className="font-bold">3.2 Lecture de l’équilibre financier</h3><p className="mt-1 text-xs text-slate-500">Comparaison des ressources stables, du besoin du cycle d’exploitation et de la trésorerie qui en résulte.</p><div className="mt-4 space-y-4">{(["IND013","IND016","IND017"] as const).map((id,i)=>{const v=Number(snapshot.indicators[id].value);const max=Math.max(1,...(["IND013","IND016","IND017"] as const).map(k=>Math.abs(Number(snapshot.indicators[k].value))));return <div key={id}><div className="mb-1 flex justify-between text-xs"><span>{["Ressources stables (FRNG)","Besoin d’exploitation (BFR)","Trésorerie nette"][i]}</span><b>{money(v,currency)}</b></div><div className="h-4 rounded bg-slate-100"><div className="h-4 rounded" style={{width:Math.abs(v)/max*100+"%",background:["#082B59","#78B9E7","#1768B5"][i]}}/></div></div>})}</div><p className="mt-3 text-xs text-slate-500">La cohérence attendue est FRNG − BFR = trésorerie nette. Les montants affichés proviennent des indicateurs calculés par le moteur.</p></div>}
              <h3 className="mt-6 flex items-center gap-2 text-base font-extrabold">3.3 Liquidité</h3><div className="mt-3 rounded-xl border border-slate-200 p-5"><p className="text-3xl font-extrabold text-[#082B59]">{indicatorValue(snapshot.indicators.IND018.value,snapshot.indicators.IND018.unit,currency)}</p><p className="mt-1 text-sm font-semibold text-slate-600">Liquidité générale</p><p className="mt-3 text-xs leading-5 text-slate-500">Ce ratio compare les actifs à court terme aux dettes à court terme. Son interprétation doit tenir compte de la qualité et de la disponibilité des actifs circulants.</p></div>
              <h3 className="mt-6 flex items-center gap-2 text-base font-extrabold">3.4 Structure financière</h3><div className="mt-3 grid grid-cols-2 gap-3">{(["IND012","IND021"] as const).map(id=>{const v=snapshot.indicators[id];return <div key={id} className="rounded-lg bg-[#F3F7FC] p-4"><p className="text-xs text-slate-500">{getFinancialIndicatorName(id)}</p><p className="mt-2 text-xl font-extrabold text-[#082B59]">{indicatorValue(v?.value??null,v?.unit??"%",currency)}</p></div>})}</div>
              <div className="mt-auto pt-8"><ReportPageFooter page="4" /></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="4" title="Analyse des risques" />
              <h3 className="mt-5 text-base font-extrabold">4.1 Signaux issus des contrôles financiers</h3><div className="mt-4 rounded-xl border border-slate-200 p-5"><div className="grid grid-cols-3 gap-2 text-center text-[10px] font-bold uppercase tracking-wide"><span className="rounded bg-emerald-100 p-2 text-emerald-800">Information</span><span className="rounded bg-amber-100 p-2 text-amber-800">Vigilance</span><span className="rounded bg-rose-100 p-2 text-rose-800">Critique</span></div><div className="mt-5 grid items-center gap-4 sm:grid-cols-[1fr_1fr]">
                  <div className="mx-auto w-full max-w-[300px]">
                    <svg viewBox="0 0 320 190" role="img" aria-label="Niveau des signaux remontés par les contrôles" className="w-full">
                      <path d="M45 150 A115 115 0 0 1 90 55" fill="none" stroke="#16A36A" strokeWidth="24" strokeLinecap="butt"/>
                      <path d="M90 55 A115 115 0 0 1 230 55" fill="none" stroke="#F3B62F" strokeWidth="24" strokeLinecap="butt"/>
                      <path d="M230 55 A115 115 0 0 1 275 150" fill="none" stroke="#D94A4A" strokeWidth="24" strokeLinecap="butt"/>
                      <line x1="160" y1="150" x2="160" y2="62" stroke="#082B59" strokeWidth="6" strokeLinecap="round" transform={alerts.some(a=>a.severity==="critique")?"rotate(48 160 150)":alerts.some(a=>a.severity==="attention")?"rotate(0 160 150)":"rotate(-48 160 150)"}/>
                      <circle cx="160" cy="150" r="10" fill="#082B59"/>
                    </svg>
                    <p className="text-center text-sm font-extrabold text-[#082B59]">{alerts.some(a=>a.severity==="critique")?"Signaux critiques":alerts.some(a=>a.severity==="attention")?"Vigilance requise":"Aucun signal prioritaire"}</p>
                    <p className="text-center text-[10px] text-slate-500">Lecture des contrôles exécutés uniquement</p>
                  </div>
                  <div className="text-center sm:text-left"><div className="text-4xl font-extrabold text-[#082B59]">{alerts.length}</div><p className="font-bold">Signal(aux) remonté(s)</p><p className="text-xs text-slate-500">Par les diagnostics et contrôles disponibles</p></div>
                </div><p className="mt-3 text-xs leading-5 text-slate-500">Ce tableau ne constitue pas une notation exhaustive du risque de l’entreprise. Il présente uniquement les alertes détectées à partir des données disponibles.</p></div>
              <h3 className="mt-6 text-base font-extrabold">4.2 Points d’attention</h3>
              {alerts.length?<div className="mt-3 space-y-3">{alerts.slice(0,8).map(a=><div key={a.kind+a.id} className="rounded-xl border border-amber-200 bg-[#FFFBF0] p-4"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{a.name}</b><span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-900">{severityLabel(a.severity)}</span></div><p className="mt-2 text-sm leading-6 text-slate-700">{a.message}</p>{a.recommendation&&<p className="mt-2 text-xs leading-5 text-[#082B59]"><b>Action proposée :</b> {a.recommendation}</p>}</div>)}</div>:<div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-5"><p className="font-bold text-emerald-900">Aucun point prioritaire détecté</p><p className="mt-1 text-sm leading-6 text-emerald-900">Aucun signal prioritaire n’a été remonté par les règles exécutées. Cette absence ne signifie pas une absence générale de risque.</p></div>}
              <div className="mt-6 rounded-xl border-l-4 border-[#D9A441] bg-[#FFF8E9] p-4"><p className="font-bold text-[#72541C]">Vigilance sur le besoin en fonds de roulement</p><p className="mt-1 text-sm leading-6 text-slate-700">{snapshot.indicators.IND016.value===null?"Le BFR n’est pas calculable avec les éléments disponibles.":"Le BFR calculé s’établit à "+money(snapshot.indicators.IND016.value,currency)+". Son pilotage nécessite de suivre les stocks, les créances clients et les dettes fournisseurs."}</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="5" /></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="5" title="Diagnostic global" />
              <div className="mt-5 space-y-5">
                <div className="overflow-hidden rounded-xl border border-slate-200"><div className="bg-[#082B59] px-5 py-3 text-white"><h3 className="font-extrabold">✓ Points forts</h3></div><div className="space-y-3 p-5">{[
                  {positive:snapshot.indicators.IND008.value!==null&&snapshot.indicators.IND008.value>0,title:"Rentabilité nette",description:snapshot.indicators.IND008.value!==null?"Marge nette positive de "+snapshot.indicators.IND008.value.toLocaleString("fr-FR",{maximumFractionDigits:2})+" %.":"Marge nette non disponible."},
                  {positive:snapshot.indicators.IND018.value!==null&&snapshot.indicators.IND018.value>=1,title:"Liquidité générale",description:snapshot.indicators.IND018.value!==null?"Ratio de "+snapshot.indicators.IND018.value.toLocaleString("fr-FR",{maximumFractionDigits:2})+" x.":"Ratio de liquidité générale non disponible."},
                  {positive:snapshot.variables.V401!==undefined&&snapshot.variables.V401>0,title:"Autofinancement",description:snapshot.variables.V401!==undefined?"CAF positive de "+money(snapshot.variables.V401,currency)+".":"Capacité d’autofinancement non disponible."},
                ].filter(item=>item.positive).map(item=><div key={item.title} className="flex gap-3 text-sm"><span className="font-bold text-emerald-600">●</span><p><b>{item.title}</b><br/><span className="text-slate-600">{item.description}</span></p></div>)}
                {!(snapshot.indicators.IND008.value!==null&&snapshot.indicators.IND008.value>0)&&!(snapshot.indicators.IND018.value!==null&&snapshot.indicators.IND018.value>=1)&&!(snapshot.variables.V401!==undefined&&snapshot.variables.V401>0)&&<p className="text-sm text-slate-600">Aucun point fort financier n’est confirmé par les indicateurs disponibles sur cette période.</p>}</div></div>
                <div className="overflow-hidden rounded-xl border border-slate-200"><div className="bg-[#EAF1FA] px-5 py-3"><h3 className="font-extrabold text-[#082B59]">Points de vigilance</h3></div><div className="space-y-3 p-5">{alerts.length?alerts.slice(0,5).map(a=><div key={a.id} className="flex gap-3 text-sm"><span className="font-bold text-amber-600">!</span><p><b>{a.name}</b><br/><span className="text-slate-600">{a.message}</span></p></div>):<p className="text-sm text-slate-600">Aucun point prioritaire détecté par les contrôles exécutés, sous réserve de leur périmètre.</p>}</div></div>
                <div className="rounded-xl bg-[#F3F7FC] p-5"><h3 className="font-extrabold text-[#082B59]">Perspectives</h3><p className="mt-2 text-sm leading-6 text-slate-700">La poursuite du suivi mensuel des marges, du besoin en fonds de roulement et de la liquidité permettra d’identifier les évolutions et d’orienter les décisions de gestion. Une tendance ne pourra être commentée qu’à partir de plusieurs périodes comparables.</p></div>
              </div>
              <div className="mt-auto pt-8"><ReportPageFooter page="6" /></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="6" title="Nos recommandations" />
              <p className="mt-4 text-sm leading-7 text-slate-600">Les recommandations sont établies à partir des indicateurs calculés et des alertes remontées. Elles sont destinées à faciliter les arbitrages de la direction.</p>
              <div className="mt-6 space-y-4">{(alerts.length?alerts.slice(0,4).map(a=>({title:a.name,body:a.recommendation||a.message})): [{title:"Piloter le besoin en fonds de roulement",body:"Suivre les stocks, accélérer le recouvrement des créances clients et négocier des délais fournisseurs cohérents avec le cycle d’exploitation."},{title:"Renforcer la visibilité sur la trésorerie",body:"Mettre à jour un plan de trésorerie glissant et rapprocher les encaissements attendus des décaissements à venir."},{title:"Poursuivre le suivi de la performance",body:"Suivre chaque mois le chiffre d’affaires, les marges et le résultat net sur des périodes comparables."}]).map((a,i)=><div key={a.title} className="flex gap-4 rounded-xl border border-slate-200 bg-[#F8FAFD] p-5"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#082B59] text-lg font-extrabold text-white">{i+1}</span><div><h3 className="font-extrabold text-[#082B59]">{a.title}</h3><p className="mt-2 text-sm leading-6 text-slate-700">{a.body}</p></div></div>)}</div>
              <div className="mt-7 rounded-xl bg-[#082B59] p-6 text-white"><p className="text-xs font-bold uppercase tracking-widest text-blue-200">Décision proposée à la direction</p><p className="mt-2 text-lg font-bold leading-7">Instaurer une revue mensuelle des indicateurs de performance, du cycle d’exploitation et de la trésorerie, avec un suivi des actions décidées en comité.</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="7" /></div>
            </section>

            <section className="fisfin-report-page">
              <ReportPageHeader page="7" title="Annexes" />
              <h3 className="mt-5 text-base font-extrabold">7.1 Traçabilité des données</h3>
              <div className="mt-3 overflow-hidden rounded-xl border border-slate-200"><table className="w-full text-left text-xs"><tbody>{[["Entreprise",ws.activeCompany.name],["Exercice",ws.activeFiscalYear.label],["Période",dateLabel(selectedImport.period_start)+" au "+dateLabel(selectedImport.period_end)],["Fichier source",selectedImport.file_name],["Version de balance","V"+selectedImport.version],["Statut",officialReport?"Référence validée":"Prévisualisation non officielle"],["Validation",selectedImport.status==="valide"?dateLabel(selectedImport.validated_at):"Non validée"],["Moteur financier",snapshot.engineVersion]].map(([k,v])=><tr key={k} className="border-b border-slate-100 last:border-0"><th className="w-2/5 bg-[#F4F7FB] px-3 py-3 font-semibold text-slate-600">{k}</th><td className="break-words px-3 py-3 font-medium text-[#082B59]">{v}</td></tr>)}</tbody></table></div>
              <h3 className="mt-6 text-base font-extrabold">7.2 Définitions clés</h3><div className="mt-3 grid gap-3 sm:grid-cols-2">{[["FRNG","Ressources financières durables disponibles après financement des emplois stables."],["BFR","Ressources mobilisées pour financer le décalage entre stocks, créances clients et dettes d’exploitation."],["CAF","Capacité de l’entreprise à générer des ressources internes au cours de la période."],["EBE","Indicateur de performance de l’exploitation avant amortissements et charges financières."],["Trésorerie nette","Position résultant de la différence entre FRNG et BFR, sous réserve de cohérence des données."],["Liquidité générale","Capacité théorique des actifs à court terme à couvrir les dettes à court terme."]].map(([k,v])=><div key={k} className="rounded-lg border border-slate-200 p-3"><b className="text-sm text-[#082B59]">{k}</b><p className="mt-1 text-xs leading-5 text-slate-600">{v}</p></div>)}</div>
              <div className="mt-6 border-t-2 border-[#082B59] pt-4"><p className="text-xs font-extrabold uppercase tracking-widest text-[#1768B5]">FISFIN · Finance et suivi financier</p><p className="mt-2 text-xs leading-5 text-slate-500">Document généré à partir d’une balance mensuelle. Il constitue un support de pilotage et ne remplace pas les états financiers officiels. Les conclusions sont limitées aux données disponibles et aux contrôles documentés.</p><p className="mt-3 text-[10px] font-semibold uppercase tracking-widest text-slate-400">Document confidentiel · {ws.activeCompany.name}</p></div>
              <div className="mt-auto pt-8"><ReportPageFooter page="8" /></div>
            </section>
          </div>
        </article>
      )}

      <style>{`
        .fisfin-print-report{background:#edf2f8}
        .fisfin-report-pages{display:flex;flex-direction:column;align-items:center;gap:28px;padding:28px;background:#edf2f8}
        .fisfin-report-page{box-sizing:border-box;position:relative;width:min(100%,840px);min-height:1188px;margin:0 auto;padding:48px 54px 42px;display:flex;flex-direction:column;overflow:hidden;background:#fff;border:1px solid #dce5ef;border-radius:14px;box-shadow:0 18px 46px rgba(8,43,89,.10);color:#172b45}
        .fisfin-cover{min-height:1188px;border:0;border-radius:14px;background:#082B59!important;color:#fff}
        .fisfin-cover-glow{position:absolute;right:-130px;top:80px;width:620px;height:620px;border-radius:50%;background:radial-gradient(circle,rgba(92,169,228,.28),rgba(92,169,228,0) 68%);pointer-events:none}
        .fisfin-cover-grid{position:absolute;inset:0;opacity:.12;background-image:linear-gradient(rgba(255,255,255,.18) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.18) 1px,transparent 1px);background-size:44px 44px;mask-image:linear-gradient(120deg,transparent 15%,#000 100%);pointer-events:none}
        .fisfin-cover-label{font-size:9px;font-weight:800;letter-spacing:.17em;text-transform:uppercase;color:#9EC8EC}
        .fisfin-cover-visual{filter:drop-shadow(0 24px 30px rgba(0,0,0,.18))}
        .fisfin-section-kicker{font-size:9px;font-weight:900;letter-spacing:.2em;text-transform:uppercase;color:#6683a3}
        .fisfin-page-header{margin-bottom:18px;padding-bottom:16px;border-color:#D7E2EF}
        .fisfin-page-header h2{font-size:20px;letter-spacing:-.02em}
        .fisfin-page-header p{letter-spacing:.08em}
        .fisfin-page-footer{margin-top:auto;padding-top:12px;border-color:#DCE5EF;font-size:9px;letter-spacing:.04em}
        .fisfin-report-page h3{color:#082B59;letter-spacing:-.015em}
        .fisfin-report-page .rounded-xl.border,.fisfin-report-page .rounded-lg.border{border-color:#DCE5EF;box-shadow:0 4px 14px rgba(8,43,89,.035)}
        .fisfin-summary-kpi{position:relative;overflow:hidden;border-color:#E0E7F0;background:linear-gradient(145deg,#fff 0%,#F7FAFE 100%);box-shadow:0 8px 20px rgba(8,43,89,.045)}
        .fisfin-summary-kpi:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:#D9A441}
        .fisfin-summary-kpi p:nth-of-type(2){font-size:clamp(19px,2.2vw,27px);letter-spacing:-.04em}
        .fisfin-report-page .bg-\\[\\#EAF3FF\\]{background:#EAF3FF}
        .fisfin-report-page svg{max-width:100%}
        .fisfin-report-page table{border-collapse:collapse}
        .fisfin-report-page th,.fisfin-report-page td{padding-top:11px;padding-bottom:11px}
        .fisfin-report-page .text-2xl{letter-spacing:-.035em}
        @page{size:A4;margin:0}
        @media print{
          html,body{background:#fff!important;margin:0!important;padding:0!important}
          .fisfin-report-pages{display:block;padding:0;background:#fff}
          .fisfin-report-page{width:210mm;height:297mm;min-height:297mm;max-height:297mm;margin:0;padding:14mm 15mm 12mm;border:0;border-radius:0;box-shadow:none;overflow:hidden;page-break-after:always;break-after:page}
          .fisfin-report-page:last-child{page-break-after:auto;break-after:auto}
          .fisfin-cover{width:210mm;height:297mm;min-height:297mm;max-height:297mm;padding:16mm;page-break-after:always;break-after:page;background:#082B59!important}
          body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
          .fisfin-main{padding:0!important}
          .fisfin-print-report{width:210mm;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important}
          .fisfin-page-header,.fisfin-page-footer{break-inside:avoid}
          .fisfin-report-page section,.fisfin-report-page table,.fisfin-report-page svg{break-inside:avoid}
          .fisfin-cover-glow,.fisfin-cover-grid{print-color-adjust:exact;-webkit-print-color-adjust:exact}
        }
        @media(max-width:900px){
          .fisfin-report-pages{padding:14px;gap:16px}
          .fisfin-report-page{width:100%;min-height:0;padding:28px 24px 26px;border-radius:10px}
          .fisfin-cover{min-height:760px}
          .fisfin-cover-visual{max-width:330px}
        }
        @media(max-width:600px){
          .fisfin-report-page{padding:22px 18px}
          .fisfin-cover{min-height:900px}
          .fisfin-page-header{align-items:flex-start;gap:10px}
          .fisfin-page-header h2{font-size:15px}
          .fisfin-summary-kpi p:nth-of-type(2){font-size:20px}
        }
      `}</style>
    </div>
  );
}
