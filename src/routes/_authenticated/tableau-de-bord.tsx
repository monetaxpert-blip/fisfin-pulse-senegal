import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  CircleDollarSign,
  Coins,
  Droplets,
  FileSpreadsheet,
  Landmark,
  PieChart as PieIcon,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useWorkspace } from "@/lib/workspace";
import { supabase } from "@/integrations/supabase/client";
import {
  buildDashboardSummary,
  formatCompactCurrency,
  formatDashboardMetric,
  type DashboardImportRow,
} from "@/lib/accounting/dashboard-metrics";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({
    meta: [
      { title: "Tableau de bord | FISFIN" },
      { name: "description", content: "Vue d'ensemble financière de votre entreprise." },
    ],
  }),
  component: Dashboard,
});

const DONUT_COLORS = ["#123fc4", "#78a2ff", "#aab7cc", "#d9e2f1"];

function money(value: number | null | undefined, currency: string) {
  return typeof value === "number" && Number.isFinite(value)
    ? formatDashboardMetric(value, "FCFA", currency)
    : "Indisponible";
}

function Dashboard() {
  const ws = useWorkspace();
  const [imports, setImports] = useState<DashboardImportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      const companyId = ws.activeCompany?.id;
      const fiscalYearId = ws.activeFiscalYear?.id;
      if (!companyId || !fiscalYearId) {
        setImports([]);
        setLoadError(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(null);
      const all: DashboardImportRow[] = [];
      let offset = 0;
      const pageSize = 500;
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
          setImports([]);
          setLoadError("Les données financières de cette entreprise n'ont pas pu être chargées.");
          setLoading(false);
          return;
        }
        const page = (data ?? []) as DashboardImportRow[];
        all.push(...page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }
      if (!active) return;
      setImports(all);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id]);

  const summary = useMemo(() => buildDashboardSummary(imports), [imports]);
  const snapshot = summary.latestSnapshot;
  const variables = snapshot?.variables ?? {};
  const indicators = snapshot?.indicators;
  const currency = ws.activeCompany?.currency === "XOF" ? "FCFA" : (ws.activeCompany?.currency ?? "FCFA");
  const fullName = ws.profile?.full_name || "Dirigeant";
  const latest = summary.latestFinancialImport;
  const isPreview = latest?.status === "analyse";
  const sourceLabel = latest?.status === "valide" ? "Balance validée" : isPreview ? "Analyse non validée" : "Aucune balance disponible";
  const periodLabel = latest
    ? new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(latest.period_end + "T00:00:00Z"))
    : ws.activeFiscalYear ? "Exercice " + ws.activeFiscalYear.label : "Aucun exercice actif";

  const kpis = [
    { key: "assets", label: "Total actif", value: typeof variables.V123 === "number" ? variables.V123 : null, unit: "FCFA", icon: Coins, note: "Total des emplois à la date de clôture." },
    { key: "net", label: "Résultat net", value: typeof variables.V342 === "number" ? variables.V342 : null, unit: "FCFA", icon: CircleDollarSign, note: "Résultat net de la période analysée." },
    { key: "liquidity", label: "Ratio de liquidité", value: indicators?.IND018?.status === "calcule" ? indicators.IND018.value : null, unit: "x", icon: Droplets, note: "Actifs courants et trésorerie rapportés aux dettes à court terme." },
    { key: "debt", label: "Taux d'endettement", value: indicators?.IND021?.status === "calcule" ? indicators.IND021.value : null, unit: "%", icon: ShieldCheck, note: "Dettes financières rapportées aux capitaux propres." },
  ];

  const trend = summary.evolution
    .filter((p) => p.revenue !== null || p.ebitda !== null || p.netIncome !== null)
    .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const trendReady = trend.length >= 2 && trend.some((p) => p.revenue !== null) && trend.some((p) => p.netIncome !== null);

  const assetParts = (() => {
    const total = typeof variables.V123 === "number" ? variables.V123 : null;
    const fixed = typeof variables.V109 === "number" ? variables.V109 : null;
    const current = typeof variables.V117 === "number" ? variables.V117 : null;
    const cash = typeof variables.V121 === "number" ? variables.V121 : null;
    if (total === null || fixed === null || current === null || cash === null || total <= 0) return [];
    const other = total - fixed - current - cash;
    if (fixed < 0 || current < 0 || cash < 0 || other < 0) return [];
    return [
      { name: "Immobilisations", value: fixed },
      { name: "Stocks et créances", value: current },
      { name: "Trésorerie", value: cash },
      ...(other > 0 ? [{ name: "Autres actifs", value: other }] : []),
    ].filter((part) => part.value > 0);
  })();

  const recentImports = imports
    .filter((row) => row.status === "valide" ? row.is_reference : row.status === "analyse")
    .sort((a, b) => b.period_end.localeCompare(a.period_end))
    .slice(0, 4);

  if (ws.loading) {
    return <div className="mx-auto max-w-6xl py-16 text-sm text-[#71809a]">Préparation de votre espace financier…</div>;
  }

  if (!ws.activeCompany) {
    return (
      <div className="mx-auto max-w-5xl rounded-2xl border border-[#e1e8f2] bg-white p-8 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-[.18em] text-[#2448bd]">FISFIN · Espace financier</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#102746]">Bienvenue dans FISFIN</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[#64748b]">Enregistrez votre entreprise et son exercice comptable pour commencer à suivre sa situation financière.</p>
        <Button asChild className="mt-6"><Link to="/entreprises">Créer mon entreprise <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
      </div>
    );
  }

  const statusText = isPreview
    ? "Les chiffres proviennent d'une analyse en attente de validation comptable."
    : latest?.status === "valide"
      ? "Les chiffres proviennent de la dernière balance mensuelle validée."
      : "Importez une balance mensuelle pour afficher les indicateurs calculés par FISFIN.";

  return (
    <>
      <style>{`
        .fisfin-reference-dashboard { color: #102746; }
        .fisfin-reference-card { border: 1px solid #e4eaf3; border-radius: 14px; background: #fff; box-shadow: 0 2px 12px rgba(16,39,70,.035); }
        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          body { background: #fff !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          body * { visibility: hidden !important; }
          .fisfin-sidebar-rail, .fisfin-topbar, .print-hidden { display: none !important; }
          .fisfin-reference-dashboard, .fisfin-reference-dashboard * { visibility: visible !important; }
          .fisfin-reference-dashboard { position: absolute; inset: 0; width: 100%; background: #f4f7fb !important; }
          .fisfin-reference-card { break-inside: avoid; box-shadow: none !important; }
        }
      `}</style>

      <div className="fisfin-reference-dashboard mx-auto w-full max-w-[1440px] space-y-5">
        <header className="flex flex-col gap-4 px-1 pb-1 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[.2em] text-[#3156b9]">FISFIN · PILOTAGE FINANCIER</p>
            <h1 className="break-words text-[1.8rem] font-bold leading-tight tracking-[-.045em] text-[#102746] sm:text-[2.15rem]">Bonjour, {fullName}</h1>
            <p className="mt-2 text-sm text-[#64748b]">Voici un aperçu de la situation financière de {ws.activeCompany.name}.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:justify-end">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#31496f]"><CalendarDays className="h-4 w-4 text-[#2448bd]" /><span className="capitalize">{new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span></div>
            <div className="rounded-xl border border-[#dce5f0] bg-white px-4 py-3 text-xs shadow-sm">
              <span className="block text-[9px] font-bold uppercase tracking-[.14em] text-[#8491a4]">Entreprise active</span>
              <span className="mt-1 block max-w-[220px] truncate font-bold text-[#17345f]">{ws.activeCompany.name}</span>
            </div>
          </div>
        </header>

        {isPreview && (
          <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
            <Activity className="mt-0.5 h-4 w-4 shrink-0" /><span>{statusText}</span>
          </div>
        )}

        {loading ? (
          <div className="fisfin-reference-card p-8 text-sm text-[#64748b]">Lecture de vos données financières…</div>
        ) : loadError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">{loadError}</div>
        ) : (
          <>
            <section aria-label="Indicateurs financiers essentiels" className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
              {kpis.map((kpi) => {
                const Icon = kpi.icon;
                const isRatio = kpi.unit === "x" || kpi.unit === "%";
                const display = kpi.value === null || !Number.isFinite(kpi.value)
                  ? "—"
                  : isRatio
                    ? kpi.value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + (kpi.unit === "%" ? " %" : "")
                    : money(kpi.value, currency);
                return (
                  <article key={kpi.key} className="fisfin-reference-card min-w-0 p-5 sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#edf2ff] text-[#123fc4]"><Icon className="h-6 w-6" strokeWidth={1.9} /></span>
                      <span className="text-[#8fa0bb]"><ArrowUpRight className="h-4 w-4" /></span>
                    </div>
                    <p className="mt-3 text-[13px] font-medium text-[#526b91]">{kpi.label}</p>
                    <p className="mt-1 break-words text-[clamp(1.35rem,2vw,1.75rem)] font-extrabold leading-tight tracking-[-.04em] tabular-nums text-[#0b1f43]">{display}</p>
                    <p className="mt-2 min-h-[30px] text-[10px] leading-4 text-[#8190a6]">{kpi.value === null ? "Non calculable avec les données disponibles." : kpi.note}</p>
                  </article>
                );
              })}
            </section>

            <section className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(330px,1fr)]">
              <article className="fisfin-reference-card min-w-0 p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3"><ChartNoAxesCombined className="h-5 w-5 text-[#123fc4]" /><div><h2 className="text-[15px] font-bold text-[#102746]">Évolution de la performance financière</h2><p className="mt-1 text-[10px] text-[#8190a6]">Périodes mensuelles disponibles · {periodLabel}</p></div></div>
                  <span className="rounded-lg border border-[#e2e9f2] bg-[#fbfcfe] px-3 py-2 text-[10px] font-semibold text-[#31517f]">Historique réel</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[10px] text-[#627696]">
                  <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-[#123fc4]" />Chiffre d'affaires</span>
                  <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-[#78a2ff]" />EBE</span>
                  <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-[#aab7cc]" />Résultat net</span>
                </div>
                {trendReady ? (
                  <div className="mt-3 h-[260px] min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={trend} margin={{ top: 12, right: 8, left: -16, bottom: 0 }}>
                        <defs>
                          <linearGradient id="fisfinRevenueFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#123fc4" stopOpacity={0.16} /><stop offset="100%" stopColor="#123fc4" stopOpacity={0.015} /></linearGradient>
                        </defs>
                        <CartesianGrid stroke="#edf1f6" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: "#718096", fontSize: 10 }} axisLine={{ stroke: "#dce4ee" }} tickLine={false} />
                        <YAxis tickFormatter={formatCompactCurrency} tick={{ fill: "#8794a8", fontSize: 9 }} axisLine={false} tickLine={false} width={48} />
                        <Tooltip formatter={(value: number, name: string) => [money(value, currency), name === "revenue" ? "Chiffre d'affaires" : name === "ebitda" ? "EBE" : "Résultat net"]} contentStyle={{ borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 11 }} />
                        <Area type="monotone" dataKey="revenue" name="revenue" stroke="#123fc4" strokeWidth={2.5} fill="url(#fisfinRevenueFill)" connectNulls={false} dot={{ r: 3, fill: "#123fc4", strokeWidth: 0 }} activeDot={{ r: 5 }} />
                        <Area type="monotone" dataKey="ebitda" name="ebitda" stroke="#78a2ff" strokeWidth={2} fill="transparent" connectNulls={false} dot={{ r: 2.5, fill: "#78a2ff", strokeWidth: 0 }} />
                        <Area type="monotone" dataKey="netIncome" name="netIncome" stroke="#aab7cc" strokeWidth={2} fill="transparent" connectNulls={false} dot={{ r: 2.5, fill: "#aab7cc", strokeWidth: 0 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="mt-4 flex h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-[#dce5f0] bg-[#fafcff] px-6 text-center">
                    <ChartNoAxesCombined className="h-8 w-8 text-[#9aabc4]" />
                    <p className="mt-3 text-sm font-semibold text-[#30496e]">Historique insuffisant</p>
                    <p className="mt-1 max-w-sm text-xs leading-5 text-[#8290a5]">Au moins deux périodes mensuelles avec des données calculables sont nécessaires. FISFIN n'invente ni ne complète les valeurs manquantes.</p>
                  </div>
                )}
              </article>

              <article className="fisfin-reference-card min-w-0 p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5"><CalendarDays className="h-5 w-5 text-[#123fc4]" /><h2 className="text-[15px] font-bold text-[#102746]">Dernières périodes</h2></div>
                  <Link to="/imports" className="flex items-center gap-1 text-[10px] font-semibold text-[#123fc4] hover:underline">Voir tout <ArrowRight className="h-3 w-3" /></Link>
                </div>
                {recentImports.length ? (
                  <div className="mt-4 divide-y divide-[#edf1f6]">
                    {recentImports.map((row) => (
                      <Link key={row.id} to="/imports" className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                        <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-[#edf2ff] text-[#123fc4]"><span className="text-[14px] font-extrabold leading-none">{new Date(row.period_end + "T00:00:00Z").getUTCDate()}</span><span className="mt-1 text-[8px] font-bold uppercase">{new Date(row.period_end + "T00:00:00Z").toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" }).replace(".", "")}</span></span>
                        <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-semibold text-[#17345f]">{row.file_name}</span><span className="mt-1 block text-[9px] text-[#8794a8]">Période : {formatDate(row.period_start)} au {formatDate(row.period_end)}</span></span>
                        <span className={"shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold " + (row.status === "valide" ? "bg-[#eaf7ef] text-[#168653]" : "bg-[#fff4df] text-[#a36c16]")}>{row.status === "valide" ? "Validée" : "À valider"}</span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="mt-5 flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-[#dce5f0] bg-[#fafcff] px-5 text-center">
                    <FileSpreadsheet className="h-8 w-8 text-[#9aabc4]" />
                    <p className="mt-3 text-sm font-semibold text-[#30496e]">Aucune période importée</p>
                    <p className="mt-1 text-xs leading-5 text-[#8290a5]">Les balances mensuelles de l'entreprise apparaîtront ici.</p>
                    <Button asChild size="sm" className="mt-4"><Link to="/imports">Importer une balance</Link></Button>
                  </div>
                )}
              </article>
            </section>

            <section className="grid min-w-0 gap-4 lg:grid-cols-3">
              <article className="fisfin-reference-card min-w-0 p-5">
                <div className="flex items-center gap-2"><PieIcon className="h-4 w-4 text-[#123fc4]" /><h2 className="text-sm font-bold text-[#102746]">Répartition de l'actif</h2></div>
                {assetParts.length ? (
                  <div className="mt-2 flex min-w-0 flex-col items-center gap-3 sm:flex-row">
                    <div className="h-[165px] w-full max-w-[190px] shrink-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart><Pie data={assetParts} dataKey="value" nameKey="name" innerRadius={53} outerRadius={76} paddingAngle={2} stroke="none">{assetParts.map((part, index) => <Cell key={part.name} fill={DONUT_COLORS[index % DONUT_COLORS.length]} />)}</Pie><Tooltip formatter={(value: number) => [money(value, currency), "Montant"]} /></PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="min-w-0 flex-1 space-y-3">
                      {assetParts.map((part, index) => {
                        const total = assetParts.reduce((sum, item) => sum + item.value, 0);
                        return <div key={part.name} className="flex items-center gap-2 text-[10px]"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: DONUT_COLORS[index % DONUT_COLORS.length] }} /><span className="min-w-0 flex-1 text-[#536987]">{part.name}</span><span className="font-semibold tabular-nums text-[#17345f]">{(part.value / total * 100).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} %</span></div>;
                      })}
                    </div>
                  </div>
                ) : <div className="flex min-h-[165px] items-center justify-center px-3 text-center text-xs leading-5 text-[#8290a5]">La répartition nécessite le total actif et les composantes du bilan disponibles dans la balance.</div>}
              </article>

              <article className="fisfin-reference-card min-w-0 p-5">
                <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><Activity className="h-4 w-4 text-[#123fc4]" /><h2 className="text-sm font-bold text-[#102746]">Activité récente</h2></div><Link to="/imports" className="text-[10px] font-semibold text-[#123fc4] hover:underline">Voir tout <ArrowRight className="ml-1 inline h-3 w-3" /></Link></div>
                <div className="mt-3 space-y-4">
                  {recentImports.slice(0, 3).map((row, index) => (
                    <div key={row.id} className="flex items-start gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#edf7f1] text-[#15965f]">{index === 0 ? <FileSpreadsheet className="h-4 w-4" /> : <Building2 className="h-4 w-4 text-[#3156b9]" />}</span>
                      <div className="min-w-0 flex-1"><p className="truncate text-[10px] font-semibold text-[#243b5b]">{row.status === "valide" ? "Balance mensuelle validée" : "Balance mensuelle analysée"}</p><p className="mt-1 truncate text-[9px] text-[#8794a8]">{row.file_name}</p></div>
                      <span className="shrink-0 text-[9px] text-[#8190a6]">{formatDate(row.period_end)}</span>
                    </div>
                  ))}
                  {!recentImports.length && <p className="py-8 text-center text-xs text-[#8290a5]">Aucune activité comptable disponible.</p>}
                </div>
              </article>

              <article className="relative isolate flex min-w-0 flex-col justify-between overflow-hidden rounded-[14px] border border-[#e2e9f4] bg-gradient-to-br from-white via-[#f8faff] to-[#eaf0ff] p-5 shadow-[0_2px_12px_rgba(16,39,70,.035)]">
                <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 h-44 w-44 rounded-full border-[22px] border-[#dce6ff]/60" />
                <div className="relative">
                  <p className="text-[11px] font-extrabold tracking-[.16em] text-[#173b8a]">FISFIN</p>
                  <h2 className="mt-5 max-w-[270px] text-[18px] font-extrabold leading-tight tracking-[-.035em] text-[#102746]">Un pilotage financier clair pour accompagner la croissance de votre PME.</h2>
                  <p className="mt-2 text-[11px] leading-5 text-[#647895]">Suivez vos indicateurs, comprenez les évolutions et préparez vos décisions à partir de vos données comptables.</p>
                </div>
                <Button asChild className="relative mt-5 w-fit rounded-full bg-[#123fc4] px-5 text-[10px] font-bold hover:bg-[#0d319d]"><Link to="/analyse-financiere">Consulter l'analyse financière <ArrowRight className="ml-2 h-3.5 w-3.5" /></Link></Button>
              </article>
            </section>

            <footer className="flex flex-col gap-2 border-t border-[#e1e8f2] px-1 pt-4 text-[10px] text-[#8794a8] sm:flex-row sm:items-center sm:justify-between">
              <span>{ws.activeCompany.name} · {ws.activeFiscalYear ? "Exercice " + ws.activeFiscalYear.label : "Exercice non défini"}</span>
              <span>Source : {sourceLabel} · {latest ? "Période au " + formatDate(latest.period_end) : "Aucune période analysée"}</span>
            </footer>
          </>
        )}
      </div>
    </>
  );
}
