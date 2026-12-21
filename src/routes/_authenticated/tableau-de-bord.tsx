import { Fragment, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  History,
  Landmark,
  Layers,
  LineChart as LineChartIcon,
  Search,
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
  INDICATOR_CATEGORIES,
  buildDashboardSummary,
  financialStatusLabel,
  formatCompactCurrency,
  formatDashboardMetric,
  severityLabel,
  type DashboardImportRow,
  type IndicatorCategoryKey,
} from "@/lib/accounting/dashboard-metrics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { ActivityList } from "@/components/ActivityList";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({
    meta: [
      { title: "Tableau de bord | FISFIN" },
      { name: "description", content: "Cockpit de pilotage financier SYSCOHADA de votre entreprise." },
      { property: "og:title", content: "Tableau de bord | FISFIN" },
      { property: "og:description", content: "Vue d'ensemble financière." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

type EvolutionSeriesMode = "ca_tresorerie" | "ebe_resultat" | "equilibre";
type IndicatorFilterTab = "tous" | IndicatorCategoryKey;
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

  const [evolutionMode, setEvolutionMode] = useState<EvolutionSeriesMode>("ca_tresorerie");
  const [indicatorTab, setIndicatorTab] = useState<IndicatorFilterTab>("tous");
  const [indicatorQuery, setIndicatorQuery] = useState("");
  const [onlyCalculated, setOnlyCalculated] = useState(false);
  const [expandedIndicatorId, setExpandedIndicatorId] = useState<string | null>(null);
  const [signalTab, setSignalTab] = useState<SignalFilterTab>("tous");
  const [showAllSignals, setShowAllSignals] = useState(false);

  useEffect(() => {
    let active = true;
    setExpandedIndicatorId(null);
    setShowAllSignals(false);
    setIndicatorQuery("");
    setIndicatorTab("tous");
    setOnlyCalculated(false);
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
  const readySnapshot = summary.latestSnapshot?.ready ? summary.latestSnapshot : null;
  const currencyLabel = ws.activeCompany?.currency === "XOF" ? "FCFA" : ws.activeCompany?.currency ?? "FCFA";

  const categoryCounts = useMemo(() => {
    const counts: Record<IndicatorCategoryKey, number> = {
      rentabilite: 0,
      equilibre: 0,
      liquidite: 0,
      cycle: 0,
      flux: 0,
    };
    for (const item of summary.indicatorsList) {
      counts[item.category] += 1;
    }
    return counts;
  }, [summary.indicatorsList]);

  const filteredIndicators = useMemo(() => {
    const q = indicatorQuery.trim().toLowerCase();
    return summary.indicatorsList.filter((item) => {
      if (indicatorTab !== "tous" && item.category !== indicatorTab) return false;
      if (onlyCalculated && item.status !== "calcule") return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.formula.toLowerCase().includes(q)
      );
    });
  }, [summary.indicatorsList, indicatorTab, indicatorQuery, onlyCalculated]);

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
        subtitle={`Bonjour${first ? `, ${first}` : ""}. Cockpit de pilotage de ${ws.activeCompany.name}${ws.activeFiscalYear ? ` · Exercice ${ws.activeFiscalYear.label}` : ""}.`}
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
                      <p className="text-[10px] uppercase tracking-[.14em] text-white/50">Indicateurs calculés</p>
                      <p className="mt-0.5 text-base font-semibold tabular-nums text-white">
                        {summary.indicatorCoverage.calculable} / {summary.indicatorCoverage.total}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-[.14em] text-white/50">Arrêté de référence</p>
                      <p className="mt-0.5 break-words text-base font-semibold tabular-nums text-white">
                        {summary.latestValidated ? formatDate(summary.latestValidated.period_end) : "—"}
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
          {/* 12 Headline KPIs */}
          <Panel
            title="Synthèse financière"
            icon={<Activity className="h-[18px] w-[18px]" />}
            action={
              readySnapshot ? (
                <a href="#referentiel-indicateurs" className="shrink-0 text-xs font-semibold text-primary hover:underline">
                  Voir les 30 indicateurs
                </a>
              ) : undefined
            }
          >
            {loading ? (
              <p className="text-sm text-muted-foreground" aria-live="polite">
                Lecture des balances validées de l’exercice…
              </p>
            ) : loadError ? (
              <p className="text-sm text-destructive" role="status">
                {loadError}
              </p>
            ) : readySnapshot ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3 text-xs text-muted-foreground">
                  <p>
                    Dernière période de référence
                    {summary.latestValidated ? ` · arrêtée au ${formatDate(summary.latestValidated.period_end)}` : ""}
                    {summary.latestValidated ? ` · ${summary.latestValidated.file_name} (v${summary.latestValidated.version})` : ""}
                  </p>
                  <p>{summary.comparisonSummary}</p>
                </div>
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
                          {calculable ? formatDashboardMetric(metric.value, metric.unit, currencyLabel) : "Non calculable"}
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
                    {summary.latestValidated ? "Synthèse à actualiser" : "Aucune balance validée pour cet exercice"}
                  </p>
                  <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
                    {summary.latestValidated
                      ? "La dernière période enregistrée ne contient pas de synthèse exploitable avec la version actuelle du moteur. Consultez l’analyse pour connaître les contrôles à effectuer."
                      : "Importez une balance, vérifiez les contrôles puis validez la période. Les 30 indicateurs, graphiques et alertes apparaîtront ici uniquement à partir des données réelles validées."}
                  </p>
                </div>
                <Button asChild variant="outline" className="shrink-0">
                  <Link to={summary.latestValidated ? "/analyse-financiere" : "/imports"}>
                    {summary.latestValidated ? "Consulter l’analyse" : "Importer une balance"}
                  </Link>
                </Button>
              </div>
            )}
          </Panel>

          {/* Row 1: Evolution (interactive toggle) + SIG balances */}
          {readySnapshot && (
            <div className="grid gap-5 xl:grid-cols-2">
              <Panel
                title="Évolution multi-périodes"
                icon={<LineChartIcon className="h-[18px] w-[18px]" />}
                action={
                  summary.evolution.length >= 2 ? (
                    <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
                      {summary.evolution.filter((point) => !point.isMissingPeriod).length} périodes observées
                    </span>
                  ) : undefined
                }
              >
                {summary.evolution.length >= 2 ? (
                  <div className="space-y-4">
                    {summary.evolution.some((point) => point.isMissingPeriod) && (
                      <p className="text-xs leading-5 text-warning">
                        Certains mois ne disposent pas de balance validée. Les interruptions du graphique signalent ces périodes sans inventer de valeurs.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1.5 rounded-lg bg-muted/60 p-1" role="tablist" aria-label="Séries d’évolution">
                      {(
                        [
                          { id: "ca_tresorerie", label: "CA & Trésorerie" },
                          { id: "ebe_resultat", label: "EBE & Résultat net" },
                          { id: "equilibre", label: "FRNG / BFR / TN" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          role="tab"
                          aria-selected={evolutionMode === opt.id}
                          onClick={() => setEvolutionMode(opt.id)}
                          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            evolutionMode === opt.id
                              ? "bg-card text-navy shadow-xs"
                              : "text-muted-foreground hover:text-navy"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="h-64 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={summary.evolution} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                          <defs>
                            <linearGradient id="fisfinPrimaryFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#123fc4" stopOpacity={0.2} />
                              <stop offset="95%" stopColor="#123fc4" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="fisfinSuccessFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#16a765" stopOpacity={0.18} />
                              <stop offset="95%" stopColor="#16a765" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="fisfinIndigoFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#3023c8" stopOpacity={0.15} />
                              <stop offset="95%" stopColor="#3023c8" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                          <XAxis dataKey="label" tick={{ fill: "#52647f", fontSize: 12 }} axisLine={false} tickLine={false} />
                          <YAxis
                            tickFormatter={formatCompactCurrency}
                            tick={{ fill: "#657796", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={64}
                          />
                          <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="2 2" />
                          <Tooltip
                            formatter={(val: number, name: string) => [
                              formatDashboardMetric(val, "FCFA", currencyLabel),
                              name,
                            ]}
                            contentStyle={{ borderRadius: "10px", border: "1px solid #e1e8f2", fontSize: "12px" }}
                          />
                          {evolutionMode === "ca_tresorerie" && (
                            <>
                              <Area
                                type="monotone"
                                dataKey="revenue"
                                name="Chiffre d'affaires"
                                stroke="#123fc4"
                                strokeWidth={2}
                                fill="url(#fisfinPrimaryFill)"
                                connectNulls={false}
                              />
                              <Area
                                type="monotone"
                                dataKey="netCash"
                                name="Trésorerie nette"
                                stroke="#16a765"
                                strokeWidth={2}
                                fill="url(#fisfinSuccessFill)"
                                connectNulls={false}
                              />
                            </>
                          )}
                          {evolutionMode === "ebe_resultat" && (
                            <>
                              <Area
                                type="monotone"
                                dataKey="ebitda"
                                name="EBE"
                                stroke="#123fc4"
                                strokeWidth={2}
                                fill="url(#fisfinPrimaryFill)"
                                connectNulls={false}
                              />
                              <Area
                                type="monotone"
                                dataKey="netIncome"
                                name="Résultat net"
                                stroke="#16a765"
                                strokeWidth={2}
                                fill="url(#fisfinSuccessFill)"
                                connectNulls={false}
                              />
                            </>
                          )}
                          {evolutionMode === "equilibre" && (
                            <>
                              <Area
                                type="monotone"
                                dataKey="frng"
                                name="FRNG"
                                stroke="#123fc4"
                                strokeWidth={2}
                                fill="url(#fisfinPrimaryFill)"
                                connectNulls={false}
                              />
                              <Area
                                type="monotone"
                                dataKey="bfr"
                                name="BFR global"
                                stroke="#3023c8"
                                strokeWidth={2}
                                fill="url(#fisfinIndigoFill)"
                                connectNulls={false}
                              />
                              <Area
                                type="monotone"
                                dataKey="netCash"
                                name="Trésorerie nette"
                                stroke="#16a765"
                                strokeWidth={2}
                                fill="url(#fisfinSuccessFill)"
                                connectNulls={false}
                              />
                            </>
                          )}
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      Les flux de résultat représentent les mouvements du mois validé. Les soldes de bilan (FRNG, BFR, trésorerie) correspondent à la position de clôture de chaque mois.
                    </p>
                  </div>
                ) : (
                  <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/25 px-6 text-center">
                    <LineChartIcon className="h-8 w-8 text-primary/70" />
                    <p className="mt-3 text-sm font-semibold text-navy">Courbe d’évolution en attente</p>
                    <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
                      Une seule période validée est disponible pour cet exercice. Importez et validez une deuxième période mensuelle pour visualiser la tendance réelle.
                    </p>
                    {summary.incompatibleHistoryCount > 0 && (
                      <p className="mt-2 text-[11px] text-warning">
                        {summary.incompatibleHistoryCount} période(s) antérieure(s) utilisent une version antérieure du moteur.
                      </p>
                    )}
                    <Button asChild size="sm" variant="outline" className="mt-4">
                      <Link to="/imports">Importer une nouvelle période</Link>
                    </Button>
                  </div>
                )}
              </Panel>

              <Panel
                title="Soldes intermédiaires de gestion (SIG)"
                icon={<BarChart3 className="h-[18px] w-[18px]" />}
                action={<span className="shrink-0 text-[11px] font-medium text-muted-foreground">{currencyLabel}</span>}
              >
                {summary.sigBars.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    Les soldes intermédiaires de gestion ne sont pas calculables sur cette période.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs leading-5 text-muted-foreground">
                      Chaque barre présente un solde distinct du compte de résultat. Les soldes ne sont pas additionnés entre eux.
                    </p>
                    <div className="h-64 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={summary.sigBars} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                          <XAxis dataKey="name" tick={{ fill: "#52647f", fontSize: 12 }} axisLine={false} tickLine={false} />
                          <YAxis
                            tickFormatter={formatCompactCurrency}
                            tick={{ fill: "#657796", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={64}
                          />
                          <ReferenceLine y={0} stroke="#94a3b8" strokeWidth={1} />
                          <Tooltip
                            formatter={(val: number) => [formatDashboardMetric(val, "FCFA", currencyLabel), "Solde"]}
                            contentStyle={{ borderRadius: "10px", border: "1px solid #e1e8f2", fontSize: "12px" }}
                          />
                          <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={56}>
                            {summary.sigBars.map((entry) => (
                              <Cell
                                key={entry.key}
                                fill={
                                  entry.value < 0
                                    ? "#d64545"
                                    : entry.key === "V310"
                                      ? "#102746"
                                      : entry.key === "V342"
                                        ? "#16a765"
                                        : entry.key === "V323"
                                          ? "#123fc4"
                                          : "#3023c8"
                                }
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border/60 pt-3 sm:grid-cols-5">
                      {summary.sigBars.map((bar) => (
                        <div key={bar.key} className="min-w-0">
                          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{bar.name}</p>
                          <p
                            className={`mt-0.5 text-xs font-semibold tabular-nums ${
                              bar.value < 0 ? "text-destructive" : "text-navy"
                            }`}
                          >
                            {formatCompactCurrency(bar.value)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Panel>
            </div>
          )}

          {/* Row 2: Equilibrium + Liquidity & Cash Conversion Cycle & Controls */}
          {readySnapshot && (
            <div className="grid gap-5 xl:grid-cols-2">
              <Panel
                title="Équilibre fonctionnel (FRNG, BFR, Trésorerie)"
                icon={<Landmark className="h-[18px] w-[18px]" />}
                action={<span className="shrink-0 text-[11px] font-medium text-muted-foreground">{currencyLabel}</span>}
              >
                {summary.equilibriumBars.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    Les composantes de l’équilibre fonctionnel ne sont pas calculables sur cette période.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="h-60 w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={summary.equilibriumBars} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" vertical={false} />
                          <XAxis dataKey="name" tick={{ fill: "#52647f", fontSize: 12 }} axisLine={false} tickLine={false} />
                          <YAxis
                            tickFormatter={formatCompactCurrency}
                            tick={{ fill: "#657796", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={64}
                          />
                          <ReferenceLine y={0} stroke="#94a3b8" strokeWidth={1} />
                          <Tooltip
                            formatter={(val: number) => [formatDashboardMetric(val, "FCFA", currencyLabel), "Montant"]}
                            contentStyle={{ borderRadius: "10px", border: "1px solid #e1e8f2", fontSize: "12px" }}
                          />
                          <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={72}>
                            {summary.equilibriumBars.map((entry) => (
                              <Cell
                                key={entry.name}
                                fill={
                                  entry.name === "Trésorerie nette"
                                    ? entry.value >= 0
                                      ? "#16a765"
                                      : "#d64545"
                                    : entry.name === "FRNG"
                                      ? "#123fc4"
                                      : "#3023c8"
                                }
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      Règle d’équilibre SYSCOHADA : Trésorerie nette = FRNG − BFR global. Une trésorerie négative traduit un besoin de financement à court terme.
                    </p>
                  </div>
                )}
              </Panel>

              <Panel title="Liquidité, cycle et contrôles" icon={<ShieldCheck className="h-[18px] w-[18px]" />}>
                <div className="space-y-5">
                  {summary.liquidityBars.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-navy">Ratios de liquidité (seuil indicatif : 1,00 x)</p>
                      <div className="h-36 w-full min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={summary.liquidityBars}
                            layout="vertical"
                            margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf3" horizontal={false} />
                            <XAxis type="number" tick={{ fill: "#657796", fontSize: 11 }} axisLine={false} tickLine={false} />
                            <YAxis
                              type="category"
                              dataKey="name"
                              width={74}
                              tick={{ fill: "#52647f", fontSize: 12 }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <ReferenceLine x={1} stroke="#e99a26" strokeDasharray="4 4" />
                            <Tooltip
                              formatter={(val: number) => [
                                `${val.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} x`,
                                "Ratio",
                              ]}
                              contentStyle={{ borderRadius: "10px", border: "1px solid #e1e8f2", fontSize: "12px" }}
                            />
                            <Bar dataKey="value" fill="#123fc4" radius={[0, 6, 6, 0]} maxBarSize={20} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Les ratios de liquidité ne sont pas calculables sur cette balance.
                    </p>
                  )}

                  {summary.cycleBars.length > 0 && (
                    <div className="border-t border-border/60 pt-4">
                      <div className="mb-2.5 flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-primary" />
                        <p className="text-xs font-semibold text-navy">Cycle de conversion de trésorerie (en jours)</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {summary.cycleBars.map((item) => (
                          <div key={item.key} className="min-w-0">
                            <p className="text-[11px] text-muted-foreground">{item.name}</p>
                            <p
                              className={`mt-0.5 text-sm font-bold tabular-nums ${
                                item.kind === "fournisseurs"
                                  ? "text-success"
                                  : item.kind === "net"
                                    ? item.days > 60
                                      ? "text-warning"
                                      : "text-navy"
                                    : "text-navy"
                              }`}
                            >
                              {item.kind === "fournisseurs"
                                ? item.days >= 0
                                  ? `−${item.days.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}`
                                  : `+${Math.abs(item.days).toLocaleString("fr-FR", { maximumFractionDigits: 1 })}`
                                : item.days.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}{" "}
                              j
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-3 border-t border-border/60 pt-4">
                    <div className="min-w-0">
                      <p className="text-lg font-bold tabular-nums text-success">{summary.controlsSummary.ok}</p>
                      <p className="text-[11px] font-medium text-muted-foreground">Contrôles conformes</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-lg font-bold tabular-nums text-destructive">{summary.controlsSummary.ecart}</p>
                      <p className="text-[11px] font-medium text-muted-foreground">Écarts détectés</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-lg font-bold tabular-nums text-navy">{summary.controlsSummary.nonCalculable}</p>
                      <p className="text-[11px] font-medium text-muted-foreground">Indisponibles</p>
                    </div>
                  </div>
                </div>
              </Panel>
            </div>
          )}

          {/* Row 3: All 30 Indicators Reference Table */}
          {readySnapshot && (
            <div id="referentiel-indicateurs" className="scroll-mt-6">
              <Panel
                title="Référentiel complet des 30 indicateurs financiers"
                icon={<Layers className="h-[18px] w-[18px]" />}
                action={
                  <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
                    {summary.indicatorCoverage.calculable} calculé(s)
                    {summary.indicatorCoverage.aVerifier > 0 ? ` · ${summary.indicatorCoverage.aVerifier} à vérifier` : ""}
                  </span>
                }
              >
                <div className="space-y-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Familles d’indicateurs">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={indicatorTab === "tous"}
                        onClick={() => setIndicatorTab("tous")}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          indicatorTab === "tous"
                            ? "border-primary/40 bg-accent text-primary"
                            : "border-border/80 bg-background text-muted-foreground hover:text-navy"
                        }`}
                      >
                        Tous ({summary.indicatorsList.length})
                      </button>
                      {INDICATOR_CATEGORIES.map((cat) => (
                        <button
                          key={cat.key}
                          type="button"
                          role="tab"
                          aria-selected={indicatorTab === cat.key}
                          onClick={() => setIndicatorTab(cat.key)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            indicatorTab === cat.key
                              ? "border-primary/40 bg-accent text-primary"
                              : "border-border/80 bg-background text-muted-foreground hover:text-navy"
                          }`}
                        >
                          {cat.shortLabel} ({categoryCounts[cat.key]})
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={indicatorQuery}
                          onChange={(e) => setIndicatorQuery(e.target.value)}
                          placeholder="Rechercher (ex. IND017, marge…)"
                          aria-label="Rechercher un indicateur"
                          className="h-8 pl-8 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        aria-pressed={onlyCalculated}
                        onClick={() => setOnlyCalculated((prev) => !prev)}
                        className={`h-8 shrink-0 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                          onlyCalculated
                            ? "border-success/40 bg-success/10 text-success"
                            : "border-border/80 bg-background text-muted-foreground hover:text-navy"
                        }`}
                      >
                        Calculés uniquement
                      </button>
                    </div>
                  </div>

                  {indicatorTab !== "tous" && (
                    <p className="text-xs text-muted-foreground">
                      {INDICATOR_CATEGORIES.find((c) => c.key === indicatorTab)?.description}
                    </p>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-border/80 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          <th className="py-2.5 pr-3 font-semibold">Code</th>
                          <th className="py-2.5 pr-3 font-semibold">Indicateur</th>
                          <th className="py-2.5 pr-3 text-right font-semibold">Valeur</th>
                          <th className="py-2.5 pl-3 text-right font-semibold">Statut</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {filteredIndicators.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-xs text-muted-foreground">
                              Aucun indicateur ne correspond aux filtres sélectionnés.
                            </td>
                          </tr>
                        ) : (
                          filteredIndicators.map((ind) => {
                            const isOpen = expandedIndicatorId === ind.id;
                            const calculable = ind.value !== null && Number.isFinite(ind.value);
                            return (
                              <Fragment key={ind.id}>
                                <tr
                                  onClick={() => setExpandedIndicatorId(isOpen ? null : ind.id)}
                                  className="cursor-pointer transition-colors hover:bg-muted/35"
                                >
                                  <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs font-medium text-muted-foreground">
                                    <span className="inline-flex items-center gap-1.5">
                                      {isOpen ? (
                                        <ChevronDown className="h-3.5 w-3.5 text-primary" />
                                      ) : (
                                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/70" />
                                      )}
                                      {ind.id}
                                    </span>
                                  </td>
                                  <td className="py-2.5 pr-3 font-medium text-navy">{ind.name}</td>
                                  <td className="whitespace-nowrap py-2.5 pr-3 text-right font-semibold tabular-nums text-navy">
                                    {calculable ? formatDashboardMetric(ind.value, ind.unit, currencyLabel) : "—"}
                                  </td>
                                  <td className="whitespace-nowrap py-2.5 pl-3 text-right">
                                    <span className={`text-xs font-semibold ${statusTextClass(ind.status)}`}>
                                      {financialStatusLabel(ind.status)}
                                    </span>
                                  </td>
                                </tr>
                                {isOpen && (
                                  <tr className="bg-muted/25">
                                    <td colSpan={4} className="px-4 py-3 text-xs leading-5">
                                      <p className="text-navy/90">
                                        <span className="font-semibold">Formule SYSCOHADA :</span> {ind.formula}
                                      </p>
                                      <p className="mt-1 text-muted-foreground">{ind.explanation}</p>
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Cliquez sur un indicateur pour afficher sa formule lisible et son interprétation. Les indicateurs sans données sources restent vides (« — ») sans estimation fictive.
                  </p>
                </div>
              </Panel>
            </div>
          )}

          {/* Row 4: Alerts, Risks & Financial Diagnostics */}
          {readySnapshot && (
            <Panel
              title="Alertes, risques et diagnostics financiers"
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
