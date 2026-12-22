import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarRange,
  CheckCircle2,
  History,
  Landmark,
  LineChart as LineChartIcon,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Upload,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { supabase } from "@/integrations/supabase/client";
import {
  buildDashboardSummary,
  financialStatusLabel,
  formatCompactCurrency,
  formatDashboardMetric,
  severityLabel,
  type DashboardImportRow,
} from "@/lib/accounting/dashboard-metrics";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { ActivityList } from "@/components/ActivityList";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({
    meta: [
      { title: "Tableau de bord | FISFIN" },
      { name: "description", content: "Tableau de bord financier SYSCOHADA de votre entreprise." },
      { property: "og:title", content: "Tableau de bord | FISFIN" },
      { property: "og:description", content: "Vue d'ensemble financière." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

type SignalFilterTab = "tous" | "critique" | "attention" | "info";

function statusTextClass(status: string): string {
  if (status === "calcule") return "text-success";
  if (status === "a_verifier") return "text-warning";
  return "text-muted-foreground";
}

function severityTextClass(severity: string): string {
  if (severity === "critique") return "text-destructive";
  if (severity === "attention") return "text-warning";
  return "text-primary";
}

function Dashboard() {
  const ws = useWorkspace();
  const first = (ws.profile?.full_name || "").split(" ")[0];
  const [importRows, setImportRows] = useState<DashboardImportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [signalTab, setSignalTab] = useState<SignalFilterTab>("tous");
  const [showAllSignals, setShowAllSignals] = useState(false);

  useEffect(() => {
    let active = true;
    setShowAllSignals(false);
    setSignalTab("tous");
    async function loadDashboardData() {
      const companyId = ws.activeCompany?.id;
      const fiscalYearId = ws.activeFiscalYear?.id;
      if (!companyId || !fiscalYearId) {
        setImportRows([]);
        setLoadError(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(null);
      const pageSize = 500;
      const allRows: DashboardImportRow[] = [];
      let offset = 0;
      while (active) {
        const { data, error } = await supabase
          .from("balance_imports")
          .select("id, file_name, status, version, is_reference, period_start, period_end, validated_at, summary")
          .eq("company_id", companyId)
          .eq("fiscal_year_id", fiscalYearId)
          .eq("balance_type", "mensuelle")
          .eq("amount_basis", "periodique")
          .in("status", ["brouillon", "analyse", "valide"])
          .order("period_end", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (!active) return;
        if (error) {
          setImportRows([]);
          setLoadError("La synthèse financière n’a pas pu être chargée.");
          setLoading(false);
          return;
        }
        const page = (data ?? []) as DashboardImportRow[];
        allRows.push(...page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }
      if (!active) return;
      setImportRows(allRows);
      setLoading(false);
    }
    void loadDashboardData();
    return () => {
      active = false;
    };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id]);

  const summary = useMemo(() => buildDashboardSummary(importRows), [importRows]);
  // Keep all eight executive KPIs visible; missing inputs are shown explicitly, never hidden or replaced with zero.
  const readySnapshot = summary.latestSnapshot;
  const profitabilityMargins = useMemo(() => {
    const variables = readySnapshot?.variables;
    if (!variables) return [];
    const revenue = variables.V310;
    const ebitda = variables.V323;
    const netIncome = variables.V342;
    if (![revenue, ebitda, netIncome].every((value) => typeof value === "number" && Number.isFinite(value)) || revenue <= 0) return [];
    return [
      { name: "Marge EBE", value: (ebitda / revenue) * 100 },
      { name: "Marge nette", value: (netIncome / revenue) * 100 },
    ];
  }, [readySnapshot]);
  const chargeComposition = useMemo(() => {
    const variables = readySnapshot?.variables;
    if (!variables) return null;
    const groups = [
      { name: "Achats marchandises", keys: ["V302", "V303"] },
      { name: "Matières & approvisionnements", keys: ["V312", "V313", "V314", "V315"] },
      { name: "Transports & services", keys: ["V316", "V317"] },
      { name: "Impôts & taxes", keys: ["V318"] },
      { name: "Autres charges", keys: ["V319"] },
      { name: "Personnel", keys: ["V322"] },
      { name: "Dotations exploitation", keys: ["V326"] },
      { name: "Charges financières", keys: ["V331", "V332"] },
      { name: "Charges HAO & impôt résultat", keys: ["V337", "V338", "V340", "V341"] },
    ];
    const requiredKeys = groups.flatMap((group) => group.keys);
    if (!requiredKeys.every((key) => typeof variables[key] === "number" && Number.isFinite(variables[key]))) return null;
    return groups
      .map((group) => ({ name: group.name, value: group.keys.reduce((total, key) => total + variables[key]!, 0) }))
      .filter((item) => item.value !== 0);
  }, [readySnapshot]);
  const currencyLabel = ws.activeCompany?.currency === "XOF" ? "FCFA" : ws.activeCompany?.currency ?? "FCFA";

  const filteredSignals = useMemo(() => {
    if (signalTab === "tous") return summary.signals;
    return summary.signals.filter((s) => s.severity === signalTab);
  }, [summary.signals, signalTab]);

  const visibleSignals = showAllSignals ? filteredSignals : filteredSignals.slice(0, 8);

  if (ws.loading) {
    return (
      <div className="mx-auto max-w-6xl py-16">
        <div className="h-2 w-20 animate-pulse rounded bg-primary/20" />
        <p className="mt-4 text-sm text-muted-foreground">Préparation de votre espace financier…</p>
      </div>
    );
  }

  if (!ws.activeCompany) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader
          eyebrow="FISFIN / CONFIGURATION"
          title={`Bienvenue${first ? `, ${first}` : ""}.`}
          subtitle="Votre espace de pilotage financier est prêt. Commencez par enregistrer une entreprise pour organiser ses exercices et ses données comptables."
        />
        <section data-scroll-reveal className="relative overflow-hidden rounded-xl bg-[#0b2041] p-7 text-white md:p-10">
          <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full border border-white/10" />
          <div className="pointer-events-none absolute -right-8 -top-12 h-48 w-48 rounded-full border border-white/10" />
          <div className="relative max-w-2xl">
            <p className="text-[10px] font-semibold uppercase tracking-[.22em] text-white/55">Première étape</p>
            <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight md:text-3xl">
              Centralisez le suivi de votre entreprise.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-7 text-white/70">
              Créez votre fiche entreprise, définissez son exercice comptable, puis importez vos balances mensuelles pour commencer l’analyse.
            </p>
            <Button asChild variant="brand" className="mt-7">
              <Link to="/entreprises">
                Créer mon entreprise <ArrowUpRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border bg-card p-5">
            <Building2 className="h-5 w-5 text-primary" />
            <h3 className="mt-4 font-semibold text-navy">Une entreprise, un espace dédié</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Retrouvez les informations et les périodes comptables dans un environnement organisé.
            </p>
          </div>
          <div className="rounded-xl border bg-card p-5">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <h3 className="mt-4 font-semibold text-navy">Des données maîtrisées</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Les données importées sont contrôlées avant validation et restent rattachées à leur période.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-5">
      <PageHeader
        eyebrow="FISFIN / PILOTAGE"
        title="Tableau de bord"
        subtitle={`Bonjour${first ? `, ${first}` : ""}. Suivi financier de ${ws.activeCompany.name}${ws.activeFiscalYear ? ` · Exercice ${ws.activeFiscalYear.label}` : ""}.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {readySnapshot && (
              <Button asChild variant="outline">
                <Link to="/analyse-financiere">
                  Analyse & exports <ArrowUpRight className="ml-1 h-4 w-4" />
                </Link>
              </Button>
            )}
            <Button asChild variant="brand">
              <Link to="/imports">
                <Upload className="mr-2 h-4 w-4" />
                Importer une balance
              </Link>
            </Button>
          </div>
        }
      />

      {/* Executive Navy Hero */}
      <section className="fisfin-dashboard-hero relative overflow-hidden rounded-2xl bg-[#0b2041] px-6 py-7 text-white md:px-8 md:py-8">
        <div
          className="pointer-events-none absolute right-0 top-0 h-full w-[42%] opacity-30"
          style={{
            backgroundImage:
              "linear-gradient(135deg, transparent 45%, rgba(255,255,255,.12) 45.2%, transparent 45.6%), linear-gradient(45deg, transparent 60%, rgba(255,255,255,.1) 60.2%, transparent 60.6%)",
          }}
        />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[.22em] text-white/55">Entreprise sélectionnée</p>
            <h2 className="mt-2.5 break-words font-display text-2xl font-semibold tracking-tight md:text-[2rem]">
              {ws.activeCompany.name}
            </h2>
            <p className="mt-1.5 text-sm text-white/70">
              {ws.activeFiscalYear
                ? `Exercice ${ws.activeFiscalYear.label} · Du ${formatDate(ws.activeFiscalYear.start_date)} au ${formatDate(ws.activeFiscalYear.end_date)}`
                : "Aucun exercice comptable actif"}
            </p>
            {ws.activeFiscalYear && !loading && !loadError && (
              <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-white/10 pt-4 sm:flex sm:flex-wrap sm:items-center">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-[.14em] text-white/50">Balances validées</p>
                  <p className="mt-0.5 text-base font-semibold tabular-nums text-white">{summary.validatedCount}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-[.14em] text-white/50">Imports en cours</p>
                  <p className="mt-0.5 text-base font-semibold tabular-nums text-white">{summary.pendingCount}</p>
                </div>
                {readySnapshot && (
                  <>
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-[.14em] text-white/50">
                        {summary.latestFinancialImport?.status === "analyse" ? "Prévisualisation" : "Arrêté de référence"}
                      </p>
                      <p className="mt-0.5 break-words text-base font-semibold tabular-nums text-white">
                        {summary.latestFinancialImport ? formatDate(summary.latestFinancialImport.period_end) : "—"}
                      </p>
                    </div>
                    {summary.signalCounts.critique > 0 && (
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase tracking-[.14em] text-rose-300/90">Signaux critiques</p>
                        <p className="mt-0.5 text-base font-semibold tabular-nums text-rose-200">
                          {summary.signalCounts.critique}
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="nav" className="border-white/20 bg-white/10 text-white hover:bg-white/15">
              <Link to="/entreprises">
                Gérer l’entreprise <ArrowUpRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
            {ws.activeFiscalYear ? (
              <Button asChild variant="brand">
                <Link to="/imports">
                  <Upload className="mr-2 h-4 w-4" />
                  Nouvel import
                </Link>
              </Button>
            ) : (
              <Button asChild variant="brand">
                <Link to="/exercices">
                  <CalendarRange className="mr-2 h-4 w-4" />
                  Créer un exercice
                </Link>
              </Button>
            )}
          </div>
        </div>
      </section>

      {ws.activeFiscalYear && (
        <>
          {/* 8 KPI essentiels pour le dirigeant */}
          <Panel
            title="Les indicateurs essentiels"
            icon={<Activity className="h-[18px] w-[18px]" />}
          >
            {loading ? (
              <p className="text-sm text-muted-foreground" aria-live="polite">
                Lecture de vos dernières données financières…
              </p>
            ) : loadError ? (
              <p className="text-sm text-destructive" role="status">
                {loadError}
              </p>
            ) : readySnapshot ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3 text-xs text-muted-foreground">
                  <p>
                    {summary.latestFinancialImport?.status === "analyse" ? "Prévisualisation de l’analyse" : "Dernière période validée"}
                    {summary.latestFinancialImport ? ` · période arrêtée au ${formatDate(summary.latestFinancialImport.period_end)}` : ""}
                    {summary.latestFinancialImport ? ` · ${summary.latestFinancialImport.file_name} (v${summary.latestFinancialImport.version})` : ""}
                  </p>
                  <p>{summary.comparisonSummary}</p>
                </div>
                {summary.latestFinancialImport?.status === "analyse" && (
                  <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-5 text-navy">
                    Prévisualisation financière issue d’une balance analysée, non encore validée. Les montants sont informatifs et ne remplacent pas l’arrêté comptable officiel.
                  </div>
                )}
                {summary.latestSnapshot && !summary.latestSnapshot.ready && (
                  <div className="rounded-lg border border-border/80 bg-muted/30 px-3 py-2 text-xs leading-5 text-muted-foreground">
                    Les indicateurs de performance et les données de trésorerie disponibles sont affichés. Les ratios dépendant du résultat cumulé de l’exercice et les délais d’activité restent masqués jusqu’à ce que les données comptables nécessaires soient reconstituées.
                  </div>
                )}
                <div className="fisfin-kpi-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {summary.highlights.map((metric) => {
                    const calculable = metric.value !== null && Number.isFinite(metric.value);
                    const hasVariation = metric.variation !== null && Number.isFinite(metric.variation);
                    return (
                      <article
                        key={metric.key}
                        className="min-w-0 rounded-xl border border-border/80 bg-background/70 p-4 transition-colors hover:border-primary/25"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-muted-foreground">{metric.label}</p>
                          {hasVariation && (
                            <span
                              className={`inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
                                metric.variation! >= 0 ? "text-success" : "text-destructive"
                              }`}
                            >
                              {metric.variation! >= 0 ? (
                                <TrendingUp className="h-3 w-3" />
                              ) : (
                                <TrendingDown className="h-3 w-3" />
                              )}
                              {metric.variation! > 0 ? "+" : ""}
                              {metric.variation!.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %
                            </span>
                          )}
                        </div>
                        <p className="mt-2.5 break-words font-display text-xl font-bold tracking-tight text-navy tabular-nums">
                          {calculable ? formatDashboardMetric(metric.value, metric.unit, currencyLabel) : "—"}
                        </p>
                        <p className="mt-2 text-xs leading-5 text-muted-foreground">{metric.explanation}</p>
                        <div className="mt-3 flex items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              metric.status === "calcule"
                                ? "bg-success"
                                : metric.status === "a_verifier"
                                  ? "bg-warning"
                                  : "bg-muted-foreground/50"
                            }`}
                          />
                          <span className={`text-[10px] font-semibold uppercase tracking-wide ${statusTextClass(metric.status)}`}>
                            {financialStatusLabel(metric.status)}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-navy">
                    {summary.latestFinancialImport ? "Synthèse à actualiser" : "Aucune balance validée pour cet exercice"}
                  </p>
                  <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
                    {summary.latestFinancialImport
                      ? "La dernière balance analysée ne contient pas encore une synthèse exploitable. Consultez l’analyse pour connaître les contrôles à effectuer."
                      : "Importez une balance mensuelle, vérifiez les contrôles puis lancez son analyse. Les montants disponibles apparaîtront dans le tableau de bord, avec un statut clair tant que la balance n’est pas validée."}
                  </p>
                </div>
                <Button asChild variant="outline" className="shrink-0">
                  <Link to={summary.latestFinancialImport ? "/analyse-financiere" : "/imports"}>
                    {summary.latestFinancialImport ? "Consulter l’analyse" : "Importer une balance"}
                  </Link>
                </Button>
              </div>
            )}
          </Panel>

          {/* Les quatre vues de pilotage convenues */}
          {readySnapshot && (
            <div className="grid gap-5 xl:grid-cols-2">
              <Panel
                title="Évolution du chiffre d’affaires"
                icon={<LineChartIcon className="h-[18px] w-[18px]" />}
                action={
                  <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
                    {summary.evolution.filter((point) => !point.isMissingPeriod && point.revenue !== null).length} périodes observées
                  </span>
                }
              >
                {summary.evolution.filter((point) => point.revenue !== null).length >= 2 ? (
                  <div className="space-y-3">
                    {summary.evolution.some((point) => point.isMissingPeriod) && (
                      <p className="text-xs leading-5 text-warning">
                        Certains mois ne disposent pas de balance validée. Les interruptions signalent ces périodes sans inventer de valeurs.
                      </p>
                    )}
                    <div className="h-64 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={summary.evolution} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                          <defs>
                            <linearGradient id="fisfinRevenueFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#123fc4" stopOpacity={0.22} />
                              <stop offset="95%" stopColor="#123fc4" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                          <XAxis dataKey="label" tick={{ fill: "#52647f", fontSize: 12 }} axisLine={false} tickLine={false} />
                          <YAxis tickFormatter={formatCompactCurrency} tick={{ fill: "#657796", fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
                          <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="2 2" />
                          <Tooltip
                            formatter={(value: number) => [formatDashboardMetric(value, "FCFA", currencyLabel), "Chiffre d’affaires"]}
                            contentStyle={{ borderRadius: "10px", border: "1px solid #e1e8f2", fontSize: "12px" }}
                          />
                          <Area type="monotone" dataKey="revenue" name="Chiffre d’affaires" stroke="#123fc4" strokeWidth={2.5} fill="url(#fisfinRevenueFill)" connectNulls={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      Chiffre d’affaires issu des mouvements de la période. Les mois sans données restent visibles comme des interruptions.
                    </p>
                  </div>
                ) : (
                  <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/25 px-6 text-center">
                    <LineChartIcon className="h-8 w-8 text-primary/70" />
                    <p className="mt-3 text-sm font-semibold text-navy">Historique insuffisant</p>
                    <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
                      Deux périodes mensuelles exploitables sont nécessaires pour afficher une évolution réelle du chiffre d’affaires.
                    </p>
                    <Button asChild size="sm" variant="outline" className="mt-4">
                      <Link to="/imports">Importer une nouvelle période</Link>
                    </Button>
                  </div>
                )}
              </Panel>

              <Panel
                title="Rentabilité"
                icon={<TrendingUp className="h-[18px] w-[18px]" />}
                action={<span className="shrink-0 text-[11px] font-medium text-muted-foreground">Marges · % du CA</span>}
              >
                {profitabilityMargins.length === 0 ? (
                  <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/25 px-6 text-center">
                    <p className="text-sm font-semibold text-navy">Marges non calculables</p>
                    <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
                      Le chiffre d’affaires doit être strictement positif et les valeurs EBE et résultat net doivent être disponibles.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="h-64 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={profitabilityMargins} margin={{ top: 12, right: 18, left: 4, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                          <XAxis dataKey="name" tick={{ fill: "#52647f", fontSize: 12 }} axisLine={false} tickLine={false} />
                          <YAxis tickFormatter={(value: number) => `${value} %`} tick={{ fill: "#657796", fontSize: 11 }} axisLine={false} tickLine={false} width={54} />
                          <ReferenceLine y={0} stroke="#94a3b8" />
                          <Tooltip
                            formatter={(value: number) => [`${value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`, "Marge"]}
                            contentStyle={{ borderRadius: "10px", border: "1px solid #e1e8f2", fontSize: "12px" }}
                          />
                          <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={64}>
                            {profitabilityMargins.map((item) => (
                              <Cell key={item.name} fill={item.name === "Marge nette" ? "#16a765" : "#123fc4"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="grid grid-cols-2 gap-3 border-t border-border/60 pt-3">
                      {profitabilityMargins.map((item) => (
                        <div key={item.name}>
                          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{item.name}</p>
                          <p className={`mt-0.5 text-lg font-bold tabular-nums ${item.value < 0 ? "text-destructive" : "text-navy"}`}>
                            {item.value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %
                          </p>
                        </div>
                      ))}
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      Marge EBE = EBE / CA. Marge nette = résultat net / CA. Les ratios sont calculés sur la période analysée.
                    </p>
                  </div>
                )}
              </Panel>

              <Panel
                title="Équilibre financier"
                icon={<Landmark className="h-[18px] w-[18px]" />}
                action={<span className="shrink-0 text-[11px] font-medium text-muted-foreground">{currencyLabel}</span>}
              >
                {summary.equilibriumBars.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    FRNG, BFR et trésorerie nette ne sont pas calculables sur cette période.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="h-60 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={summary.equilibriumBars} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                          <XAxis dataKey="name" tick={{ fill: "#52647f", fontSize: 12 }} axisLine={false} tickLine={false} />
                          <YAxis tickFormatter={formatCompactCurrency} tick={{ fill: "#657796", fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
                          <ReferenceLine y={0} stroke="#94a3b8" strokeWidth={1} />
                          <Tooltip
                            formatter={(value: number) => [formatDashboardMetric(value, "FCFA", currencyLabel), "Montant"]}
                            contentStyle={{ borderRadius: "10px", border: "1px solid #e1e8f2", fontSize: "12px" }}
                          />
                          <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={72}>
                            {summary.equilibriumBars.map((item) => (
                              <Cell key={item.name} fill={item.name === "Trésorerie nette" ? (item.value >= 0 ? "#16a765" : "#d64545") : item.name === "FRNG" ? "#123fc4" : "#3023c8"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      Trésorerie nette = FRNG − BFR global. Une trésorerie négative signale un besoin de financement à court terme.
                    </p>
                  </div>
                )}
              </Panel>

              <Panel
                title="Composition des charges"
                icon={<BarChart3 className="h-[18px] w-[18px]" />}
                action={<span className="shrink-0 text-[11px] font-medium text-muted-foreground">{currencyLabel}</span>}
              >
                {!chargeComposition ? (
                  <div className="flex h-60 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/25 px-6 text-center">
                    <p className="text-sm font-semibold text-navy">Détail des charges incomplet</p>
                    <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
                      La répartition n’est présentée que lorsque tous les postes nécessaires sont disponibles. Vérifiez le détail du compte de résultat dans l’analyse financière.
                    </p>
                  </div>
                ) : chargeComposition.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">Aucune charge positive ou négative n’est enregistrée sur les postes retenus.</p>
                ) : (
                  <div className="space-y-3">
                    <div className="h-[340px] w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chargeComposition} layout="vertical" margin={{ top: 4, right: 18, left: 8, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" horizontal={false} />
                          <XAxis type="number" tickFormatter={formatCompactCurrency} tick={{ fill: "#657796", fontSize: 10 }} axisLine={false} tickLine={false} />
                          <YAxis type="category" dataKey="name" width={142} tick={{ fill: "#52647f", fontSize: 10 }} axisLine={false} tickLine={false} />
                          <ReferenceLine x={0} stroke="#94a3b8" />
                          <Tooltip
                            formatter={(value: number) => [formatDashboardMetric(value, "FCFA", currencyLabel), "Montant"]}
                            contentStyle={{ borderRadius: "10px", border: "1px solid #e1e8f2", fontSize: "12px" }}
                          />
                          <Bar dataKey="value" fill="#123fc4" radius={[0, 5, 5, 0]} maxBarSize={18} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      Montants SYSCOHADA par poste. Les variations de stocks conservent leur signe comptable et ne sont pas transformées artificiellement en charges positives.
                    </p>
                  </div>
                )}
              </Panel>
            </div>
          )}

          {/* Row 4: Alerts, Risks & Financial Diagnostics */}
          {readySnapshot && (
            <Panel
              title="Diagnostic financier, risques et actions prioritaires"
              icon={<ShieldAlert className="h-[18px] w-[18px]" />}
              action={
                <Link to="/analyse-financiere" className="shrink-0 text-xs font-semibold text-primary hover:underline">
                  Rapport détaillé
                </Link>
              }
            >
              {summary.signals.length === 0 ? (
                <div className="flex items-start gap-3 py-2">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-navy">Aucun signal critique détecté</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{summary.comparisonSummary}</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtrer par sévérité">
                    {(
                      [
                        { id: "tous", label: `Tous (${summary.signalCounts.total})` },
                        { id: "critique", label: `Critiques (${summary.signalCounts.critique})` },
                        { id: "attention", label: `À surveiller (${summary.signalCounts.attention})` },
                        { id: "info", label: `Information (${summary.signalCounts.info})` },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={signalTab === opt.id}
                        onClick={() => {
                          setSignalTab(opt.id);
                          setShowAllSignals(false);
                        }}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          signalTab === opt.id
                            ? "border-primary/40 bg-accent text-primary"
                            : "border-border/80 bg-background text-muted-foreground hover:text-navy"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {filteredSignals.length === 0 ? (
                    <p className="py-4 text-xs text-muted-foreground">Aucun signal pour ce niveau de sévérité.</p>
                  ) : (
                    <ul className="divide-y divide-border/70">
                      {visibleSignals.map((item) => (
                        <li key={`${item.kind}-${item.id}`} className="py-3.5 first:pt-1 last:pb-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                {item.kind === "diagnostic" ? "Diagnostic" : "Alerte"}
                              </p>
                              <p className="mt-0.5 text-sm font-semibold text-navy">{item.name}</p>
                            </div>
                            <span
                              className={`shrink-0 text-[11px] font-semibold uppercase tracking-wide ${severityTextClass(item.severity)}`}
                            >
                              {severityLabel(item.severity)}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{item.message}</p>
                          {item.recommendation && (
                            <p className="mt-1.5 text-xs leading-5 text-navy/85">
                              <span className="font-semibold">Action recommandée :</span> {item.recommendation}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {filteredSignals.length > 8 && (
                    <div className="pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowAllSignals((prev) => !prev)}
                      >
                        {showAllSignals
                          ? "Réduire la liste"
                          : `Afficher les ${filteredSignals.length - 8} autre(s) signal(aux)`}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          )}
        </>
      )}

      {/* Row 5: Imports tracking & Recent activity */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,.85fr)]">
        <Panel title="Suivi des imports comptables" icon={<Upload className="h-[18px] w-[18px]" />}>
          {ws.activeFiscalYear ? (
            <div className="space-y-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-xl">
                  <p className="text-sm font-semibold text-navy">Alimentez votre suivi financier</p>
                  <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                    Importez la balance mensuelle. FISFIN contrôle les équilibres, applique le référentiel SYSCOHADA et actualise automatiquement ce tableau de bord après validation.
                  </p>
                </div>
                <Button asChild variant="brand" className="shrink-0">
                  <Link to="/imports">
                    Accéder aux imports <ArrowUpRight className="ml-1 h-4 w-4" />
                  </Link>
                </Button>
              </div>
              {summary.pendingCount > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-navy">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                  <p>
                    <strong>{summary.pendingCount} import(s) en attente</strong> ({summary.pendingDraftCount} brouillon(s), {summary.pendingAnalysisCount} analysé(s)). Finalisez leur validation pour les intégrer au pilotage.
                  </p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 border-t border-border/60 pt-4 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] text-muted-foreground">Total suivis</p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums text-navy">{summary.totalImports}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Validées</p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums text-success">{summary.validatedCount}</p>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-[11px] text-muted-foreground">En attente</p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums text-primary">{summary.pendingCount}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm leading-6 text-muted-foreground">
                Définissez un exercice comptable pour cette entreprise avant d’enregistrer une balance mensuelle.
              </p>
              <Button asChild variant="brand">
                <Link to="/exercices">
                  <CalendarRange className="mr-2 h-4 w-4" />
                  Créer un exercice
                </Link>
              </Button>
            </div>
          )}
        </Panel>
        <Panel title="Activité récente" icon={<History className="h-[18px] w-[18px]" />}>
          <ActivityList companyId={ws.activeCompany.id} limit={6} />
        </Panel>
      </div>

      {/* Quick links */}
      <div className="grid gap-4 md:grid-cols-2">
        <Link
          data-scroll-reveal
          to="/analyse-financiere"
          className="group flex min-w-0 items-start gap-4 rounded-xl border border-border/80 bg-card p-5 transition-colors hover:border-primary/35"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
            <LineChartIcon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-navy">Analyse financière</span>
            <span className="mt-1 block text-sm leading-6 text-muted-foreground">
              Consultez les indicateurs complets, l’historique, les exports Excel et la version imprimable PDF.
            </span>
          </span>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </Link>
        <Link
          to="/exercices"
          className="group flex min-w-0 items-start gap-4 rounded-xl border border-border/80 bg-card p-5 transition-colors hover:border-primary/35"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
            <CalendarRange className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-navy">Exercices et clôtures</span>
            <span className="mt-1 block text-sm leading-6 text-muted-foreground">
              Gérez vos exercices ouverts, clôturez les périodes arrêtées et tracez toute réouverture justifiée.
            </span>
          </span>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  );
}
