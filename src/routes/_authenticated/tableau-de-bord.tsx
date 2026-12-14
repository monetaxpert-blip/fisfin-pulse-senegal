import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity, AlertTriangle, ArrowRight, BarChart3, CalendarRange, CheckCircle2,
  Clock3, FileSpreadsheet, Landmark,
  LineChart, ShieldCheck, Upload,
} from "lucide-react";
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/lib/workspace";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/layout/PageHeader";
import { ActivityList } from "@/components/ActivityList";
import { formatDate } from "@/lib/format";
import { FINANCIAL_ENGINE_VERSION } from "@/lib/accounting/financial-engine";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({
    meta: [
      { title: "Tableau de bord | FISFIN" },
      { name: "description", content: "Vue de pilotage financier de votre entreprise, fondée sur vos balances validées." },
    ],
  }),
  component: Dashboard,
});

type Snapshot = {
  ready?: boolean;
  variables?: Record<string, number | null>;
  indicators?: Record<string, { value: number | string | null; unit: string; status: string }>;
  engineVersion?: string;
  alerts?: Array<{ id: string; name: string; severity: "info" | "attention" | "critique"; message: string }>;
  diagnostics?: unknown[];
  issues?: string[];
};

type HistoryPoint = {
  periodEnd: string;
  fileName: string;
  version: number;
  ca: number | null;
  ebe: number | null;
  result: number | null;
  cash: number | null;
};

type DashboardData = {
  snapshot: Snapshot;
  periodEnd: string;
  fileName: string;
  version: number;
  validatedAt: string | null;
  history: HistoryPoint[];
};

function readSnapshot(summary: unknown): Snapshot | null {
  if (!summary || typeof summary !== "object") return null;
  const value = (summary as Record<string, unknown>).financialSnapshot;
  if (!value || typeof value !== "object") return null;
  const snapshot = value as Snapshot;
  if (
    snapshot.engineVersion !== FINANCIAL_ENGINE_VERSION ||
    !snapshot.variables ||
    !snapshot.indicators ||
    !Array.isArray(snapshot.alerts) ||
    !Array.isArray((snapshot as Record<string, unknown>).diagnostics) ||
    !Array.isArray((snapshot as Record<string, unknown>).controls) ||
    !Array.isArray(snapshot.issues)
  ) return null;
  return snapshot;
}

function amount(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(value) + " FCFA";
}

function exactAmount(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Non calculable";
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " FCFA";
}

function monthLabel(value: string): string {
  const date = new Date(value + "T00:00:00");
  return new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit" }).format(date);
}

function Dashboard() {
  const ws = useWorkspace();
  const first = (ws.profile?.full_name || "").trim().split(/\s+/)[0];
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      setData(null);
      if (!ws.activeCompany?.id || !ws.activeFiscalYear?.id) {
        setLoading(false);
        return;
      }
      const { data: rows, error: queryError } = await supabase
        .from("balance_imports")
        .select("id, file_name, version, period_end, validated_at, summary")
        .eq("company_id", ws.activeCompany.id)
        .eq("fiscal_year_id", ws.activeFiscalYear.id)
        .eq("status", "valide")
        .eq("is_reference", true)
        .order("period_end", { ascending: false })
        .limit(12);

      if (queryError) {
        if (active) {
          setError("Impossible de charger les données financières : " + queryError.message);
          setLoading(false);
        }
        return;
      }

      const validRows = (rows ?? []).map((row) => ({
        row,
        snapshot: readSnapshot(row.summary),
      })).filter((item) => item.snapshot?.ready && item.snapshot.variables && item.snapshot.indicators);

      if (active && validRows.length > 0) {
        const latest = validRows[0];
        const history = [...validRows].reverse().map(({ row, snapshot }) => ({
          periodEnd: row.period_end,
          fileName: row.file_name,
          version: row.version,
          ca: snapshot?.variables?.V310 ?? null,
          ebe: snapshot?.variables?.V323 ?? null,
          result: snapshot?.variables?.V342 ?? null,
          cash: typeof snapshot?.indicators?.IND017?.value === "number" ? snapshot.indicators.IND017.value : null,
        }));
        setData({
          snapshot: latest.snapshot!,
          periodEnd: latest.row.period_end,
          fileName: latest.row.file_name,
          version: latest.row.version,
          validatedAt: latest.row.validated_at,
          history,
        });
      }
      if (active) setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id]);

  const chartData = useMemo(() => data?.history.map((point) => ({
    ...point,
    label: monthLabel(point.periodEnd),
  })) ?? [], [data]);

  if (ws.loading || loading) {
    return <div className="space-y-5"><div className="h-8 w-64 animate-pulse rounded bg-muted" /><div className="h-24 animate-pulse rounded-2xl bg-muted" /><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-32 animate-pulse rounded-2xl bg-muted" />)}</div></div>;
  }

  if (!ws.activeCompany) {
    return (
      <div className="relative overflow-hidden rounded-3xl border bg-card p-8 shadow-card md:p-12">
        <div className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-primary/5 blur-3xl" />
        <div className="relative max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Votre espace financier</p>
          <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-navy md:text-4xl">Bienvenue{first ? ", " + first : ""} sur FISFIN.</h1>
          <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">Commencez par enregistrer votre entreprise. Vous pourrez ensuite ouvrir un exercice et suivre sa situation financière à partir de vos balances mensuelles.</p>
          <Button asChild variant="brand" className="mt-7"><Link to="/entreprises">Créer mon entreprise <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
        </div>
      </div>
    );
  }

  const variables = data?.snapshot.variables ?? {};
  const indicators = data?.snapshot.indicators ?? {};
  const alerts = data?.snapshot.alerts ?? [];
  const metrics = [
    { label: "Chiffre d'affaires", value: amount(variables.V310), detail: "Activité sur la période importée", icon: BarChart3, tone: "text-primary" },
    { label: "Excédent brut d'exploitation", value: amount(variables.V323), detail: "Performance opérationnelle", icon: Activity, tone: "text-sky-700" },
    { label: "Résultat net", value: amount(variables.V342), detail: "Résultat de la période", icon: Landmark, tone: "text-indigo-700" },
    { label: "Trésorerie nette", value: exactAmount(typeof indicators.IND017?.value === "number" ? indicators.IND017.value : null), detail: "Trésorerie actif moins passif", icon: ShieldCheck, tone: "text-emerald-700" },
  ];
  const calculatedCount = Object.values(indicators).filter((item) => item.status === "calcule").length;
  const attentionCount = alerts.filter((item) => item.severity === "attention" || item.severity === "critique").length;

  return (
    <div className="space-y-7">
      <section className="relative overflow-hidden rounded-3xl bg-hero px-6 py-7 text-sidebar-foreground shadow-elevated md:px-9 md:py-9">
        <div className="pointer-events-none absolute -right-10 -top-24 h-72 w-72 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-1 top-0 h-56 w-56 rounded-full border border-white/10" />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sidebar-muted">Espace de pilotage · FISFIN</p>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight md:text-4xl">Bonjour{first ? ", " + first : ""}.</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-sidebar-muted md:text-base">Voici la situation financière de <strong className="font-semibold text-sidebar-foreground">{ws.activeCompany.name}</strong>{ws.activeFiscalYear ? <> · Exercice {ws.activeFiscalYear.label}</> : null}.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="nav"><Link to="/analyse-financiere"><LineChart className="mr-2 h-4 w-4" />Voir l'analyse</Link></Button>
            <Button asChild variant="brand"><Link to="/imports"><Upload className="mr-2 h-4 w-4" />Importer une balance</Link></Button>
          </div>
        </div>
        {data && <div className="relative mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/15 pt-4 text-xs text-sidebar-muted">
          <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-300" />Dernière balance de référence</span>
          <span>{formatDate(data.periodEnd)}</span>
          <span>Version {data.version}</span>
          {data.validatedAt && <span>Validée le {formatDate(data.validatedAt)}</span>}
        </div>}
      </section>

      {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</div>}

      {!ws.activeFiscalYear ? (
        <Panel title="Votre prochain jalon" icon={<CalendarRange className="h-5 w-5 text-primary" />}>
          <p className="text-sm text-muted-foreground">Aucun exercice comptable n'est encore ouvert pour cette entreprise. Créez un exercice pour commencer le suivi mensuel.</p>
          <Button asChild variant="brand" className="mt-4"><Link to="/exercices">Créer un exercice <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
        </Panel>
      ) : !data ? (
        <div className="grid gap-5 xl:grid-cols-[1.35fr_.65fr]">
          <Panel title="Votre première lecture financière" icon={<FileSpreadsheet className="h-5 w-5 text-primary" />}>
            <div className="max-w-xl py-3">
              <p className="text-lg font-semibold text-navy">Votre tableau de bord prend forme à partir de vos données.</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Aucune balance de référence exploitable n'a encore été trouvée pour cet exercice. Importez votre balance mensuelle, vérifiez les contrôles puis validez-la. Les indicateurs apparaîtront ici à partir des données enregistrées.</p>
              <Button asChild variant="brand" className="mt-5"><Link to="/imports"><Upload className="mr-2 h-4 w-4" />Commencer un import</Link></Button>
            </div>
          </Panel>
          <Panel title="Les repères suivis par FISFIN" icon={<ShieldCheck className="h-5 w-5 text-primary" />}>
            <ul className="space-y-3 text-sm text-muted-foreground">
              <li className="flex gap-3"><CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />Activité et rentabilité</li>
              <li className="flex gap-3"><CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />Équilibre financier et BFR</li>
              <li className="flex gap-3"><CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />Liquidité et trésorerie</li>
              <li className="flex gap-3"><CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />Solvabilité et endettement</li>
            </ul>
          </Panel>
        </div>
      ) : (
        <>
          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Indicateurs de synthèse</p><h2 className="mt-1 text-xl font-bold text-navy">Les chiffres à suivre</h2></div>
              <p className="text-xs text-muted-foreground">Source : {data.fileName}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {metrics.map((metric) => (
                <article key={metric.label} className="group rounded-2xl border bg-card p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated">
                  <div className="flex items-center justify-between gap-3"><span className="text-sm font-medium text-muted-foreground">{metric.label}</span><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted"><metric.icon className={"h-5 w-5 " + metric.tone} /></span></div>
                  <p className="mt-5 break-words font-display text-2xl font-bold tracking-tight text-navy tabular-nums">{metric.value}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{metric.detail}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="grid gap-5 xl:grid-cols-[1.5fr_.8fr]">
            <Panel title="Évolution de l'activité" icon={<LineChart className="h-5 w-5 text-primary" />} >
              {chartData.length > 1 ? (
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
                      <defs><linearGradient id="fisfin-ca-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.22} /><stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.01} /></linearGradient></defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                      <YAxis tickLine={false} axisLine={false} width={62} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} tickFormatter={(value: number) => new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 0 }).format(value)} />
                      <Tooltip formatter={(value) => [amount(Number(value)), "Chiffre d'affaires"]} labelFormatter={(label) => "Période : " + label} contentStyle={{ borderRadius: 12, border: "1px solid hsl(var(--border))", background: "hsl(var(--card))" }} />
                      <Area type="monotone" dataKey="ca" name="Chiffre d'affaires" stroke="hsl(var(--primary))" strokeWidth={2.5} fill="url(#fisfin-ca-fill)" connectNulls={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-5 text-center">
                  <Clock3 className="h-7 w-7 text-muted-foreground" />
                  <p className="mt-3 text-sm font-semibold text-navy">Historique en construction</p>
                  <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">Une seule période validée est disponible. Importez les balances des mois suivants pour visualiser l'évolution de votre activité.</p>
                </div>
              )}
              <div className="mt-3 flex items-center justify-between border-t pt-3 text-xs text-muted-foreground"><span>{data.history.length} période(s) de référence</span><Link to="/analyse-financiere" className="inline-flex items-center gap-1 font-semibold text-primary">Analyse détaillée <ArrowRight className="h-3.5 w-3.5" /></Link></div>
            </Panel>

            <Panel title="Qualité de l'analyse" icon={<ShieldCheck className="h-5 w-5 text-primary" />}>
              <div className="rounded-xl bg-muted/35 p-4">
                <p className="text-3xl font-bold text-navy tabular-nums">{calculatedCount}<span className="ml-1 text-sm font-medium text-muted-foreground">/ {Object.keys(indicators).length}</span></p>
                <p className="mt-1 text-xs text-muted-foreground">Indicateurs calculés avec les données disponibles</p>
              </div>
              <div className="mt-4 flex items-start gap-3 text-sm">
                {attentionCount > 0 ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />}
                <div><p className="font-semibold text-navy">{attentionCount > 0 ? attentionCount + " point(s) d'attention prioritaire(s)" : "Aucun signal prioritaire détecté"}</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Les alertes dépendent des postes renseignés et des contrôles applicables. Consultez les diagnostics avant toute décision.</p></div>
              </div>
              <Button asChild variant="outline" className="mt-5 w-full"><Link to="/analyse-financiere">Consulter les diagnostics <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
            </Panel>
          </section>

          <section className="grid gap-5 xl:grid-cols-[1.1fr_.9fr]">
            <Panel title="Dernière période validée" icon={<CheckCircle2 className="h-5 w-5 text-primary" />}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div><p className="font-semibold text-navy">{monthLabel(data.periodEnd)}</p><p className="mt-1 text-xs text-muted-foreground">{data.fileName} · Version {data.version}</p></div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" />Référence validée</span>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">FRNG</p><p className="mt-1 font-semibold tabular-nums text-navy">{exactAmount(typeof indicators.IND013?.value === "number" ? indicators.IND013.value : null)}</p></div>
                <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">BFR global</p><p className="mt-1 font-semibold tabular-nums text-navy">{exactAmount(typeof indicators.IND016?.value === "number" ? indicators.IND016.value : null)}</p></div>
              </div>
            </Panel>
            <Panel title="Dernières activités" icon={<Activity className="h-5 w-5 text-primary" />}>
              <ActivityList companyId={ws.activeCompany.id} limit={5} />
            </Panel>
          </section>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-5 py-4">
        <div><p className="font-semibold text-navy">Gardez vos données à jour</p><p className="mt-1 text-xs text-muted-foreground">Chaque nouvelle balance validée enrichit votre historique financier.</p></div>
        <Button asChild variant="outline"><Link to="/imports"><FileSpreadsheet className="mr-2 h-4 w-4" />Accéder aux imports</Link></Button>
      </div>
    </div>
  );
}
