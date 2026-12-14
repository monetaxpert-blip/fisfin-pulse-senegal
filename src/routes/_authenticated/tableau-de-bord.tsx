import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Activity, AlertCircle, ArrowUpRight, CalendarDays, CheckCircle2, FileSpreadsheet, LineChart, Upload } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "@/lib/workspace";
import { Button } from "@/components/ui/button";
import { ActivityList } from "@/components/ActivityList";
import { formatDate } from "@/lib/format";
import { FINANCIAL_ENGINE_VERSION } from "@/lib/accounting/financial-engine";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({
    meta: [
      { title: "Tableau de bord | FISFIN" },
      { name: "description", content: "Synthèse de la situation financière de votre entreprise." },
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

type HistoryPoint = { periodEnd: string; fileName: string; version: number; ca: number | null };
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
    !Array.isArray(snapshot.diagnostics) ||
    !Array.isArray((snapshot as Record<string, unknown>).controls) ||
    !Array.isArray(snapshot.issues)
  ) return null;
  return snapshot;
}

function money(value: number | string | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " FCFA";
}

function compactMoney(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(value) + " FCFA";
}

function monthLabel(value: string): string {
  return new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit" }).format(new Date(value + "T00:00:00"));
}

function Dashboard() {
  const ws = useWorkspace();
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

      const validRows = (rows ?? []).map((row) => ({ row, snapshot: readSnapshot(row.summary) }))
        .filter((item) => item.snapshot?.ready && item.snapshot.variables && item.snapshot.indicators);

      if (active && validRows.length > 0) {
        const latest = validRows[0];
        const history = [...validRows].reverse().map(({ row, snapshot }) => ({
          periodEnd: row.period_end,
          fileName: row.file_name,
          version: row.version,
          ca: snapshot?.variables?.V310 ?? null,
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

  const chartData = useMemo(() => data?.history.map((point) => ({ ...point, label: monthLabel(point.periodEnd) })) ?? [], [data]);

  if (ws.loading || loading) {
    return <div className="mx-auto max-w-[1440px] space-y-6"><div className="h-8 w-56 animate-pulse bg-slate-200" /><div className="grid gap-px border border-slate-200 bg-slate-200 sm:grid-cols-2 xl:grid-cols-4">{[1,2,3,4].map((item) => <div key={item} className="h-32 animate-pulse bg-white" />)}</div><div className="h-80 animate-pulse bg-white" /></div>;
  }

  if (!ws.activeCompany) {
    return <section className="mx-auto max-w-4xl border border-slate-200 bg-white p-8 md:p-10"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-800">Configuration de l'espace</p><h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">Enregistrez votre entreprise</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">Créez votre espace entreprise pour ouvrir un exercice comptable et commencer le suivi de votre situation financière.</p><Button asChild className="mt-6 rounded-sm"><Link to="/entreprises">Créer une entreprise</Link></Button></section>;
  }

  const variables = data?.snapshot.variables ?? {};
  const indicators = data?.snapshot.indicators ?? {};
  const alerts = data?.snapshot.alerts ?? [];
  const metrics = [
    { label: "Chiffre d'affaires", value: compactMoney(variables.V310), note: "Activité" },
    { label: "Résultat net", value: compactMoney(variables.V342), note: "Rentabilité" },
    { label: "Marge nette", value: typeof indicators.IND008?.value === "number" ? new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(indicators.IND008.value) + " %" : "—", note: "Résultat net / chiffre d'affaires" },
    { label: "Trésorerie nette", value: money(indicators.IND017?.value), note: "Trésorerie actif − passif" },
  ];
  const priorityAlerts = alerts.filter((alert) => alert.severity === "attention" || alert.severity === "critique");

  return (
    <div className="mx-auto max-w-[1440px] space-y-7 text-slate-900">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-end">
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-[0.13em] text-slate-500">Pilotage financier</div>
          <h1 className="text-[26px] font-semibold tracking-tight text-slate-950">Tableau de bord</h1>
          <p className="mt-1 text-sm text-slate-500">Vue synthétique de la performance financière de {ws.activeCompany.name}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex h-9 items-center gap-2 border border-slate-200 bg-white px-3 text-sm text-slate-700"><CalendarDays className="h-4 w-4 text-slate-500" />{ws.activeFiscalYear ? "Exercice " + ws.activeFiscalYear.label : "Aucun exercice actif"}</div>
          <Button asChild className="h-9 rounded-sm bg-[#17365d] px-4 text-sm hover:bg-[#102945]"><Link to="/imports"><Upload className="mr-2 h-4 w-4" />Importer une balance</Link></Button>
        </div>
      </header>

      {error && <div role="alert" className="border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}

      {!ws.activeFiscalYear ? (
        <section className="border border-slate-200 bg-white p-6"><h2 className="font-semibold">Aucun exercice ouvert</h2><p className="mt-2 text-sm text-slate-600">Créez un exercice comptable pour commencer le suivi mensuel de cette entreprise.</p><Button asChild className="mt-4 rounded-sm"><Link to="/exercices">Créer un exercice</Link></Button></section>
      ) : !data ? (
        <section className="border border-slate-200 bg-white p-8 md:p-10">
          <div className="flex max-w-3xl items-start gap-4"><div className="flex h-10 w-10 shrink-0 items-center justify-center border border-slate-200 bg-slate-50"><FileSpreadsheet className="h-5 w-5 text-slate-600" /></div><div><h2 className="text-lg font-semibold">Aucune balance de référence disponible</h2><p className="mt-2 text-sm leading-6 text-slate-600">Les indicateurs seront affichés après l'importation, le contrôle et la validation d'une balance pour cet exercice. FISFIN ne génère aucune valeur de démonstration.</p><Button asChild className="mt-5 rounded-sm bg-[#17365d] hover:bg-[#102945]"><Link to="/imports">Accéder aux imports <ArrowUpRight className="ml-2 h-4 w-4" /></Link></Button></div></div>
        </section>
      ) : (
        <>
          <section className="border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3"><h2 className="text-sm font-semibold text-slate-800">Indicateurs clés</h2><span className="text-xs text-slate-500">Dernière période validée : {formatDate(data.periodEnd)}</span></div>
            <div className="grid divide-y divide-slate-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
              {metrics.map((metric) => <article key={metric.label} className="min-w-0 px-5 py-5"><p className="text-[13px] font-medium text-slate-500">{metric.label}</p><p className="mt-3 break-words text-[25px] font-semibold leading-tight tracking-tight text-slate-950 tabular-nums">{metric.value}</p><p className="mt-2 text-xs text-slate-400">{metric.note}</p></article>)}
            </div>
          </section>

          <section className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,.85fr)]">
            <article className="min-w-0 border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4"><div><h2 className="text-sm font-semibold text-slate-900">Évolution du chiffre d'affaires</h2><p className="mt-1 text-xs text-slate-500">Historique des balances de référence validées</p></div><LineChart className="h-4 w-4 text-slate-400" /></div>
              {chartData.length > 1 ? <div className="h-[310px] px-3 pb-3 pt-5"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}><defs><linearGradient id="fisfin-revenue-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#315f91" stopOpacity={0.14} /><stop offset="100%" stopColor="#315f91" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="#e8edf2" vertical={false} /><XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "#dce3ea" }} tick={{ fill: "#64748b", fontSize: 11 }} /><YAxis tickLine={false} axisLine={false} width={65} tick={{ fill: "#64748b", fontSize: 11 }} tickFormatter={(value: number) => new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 0 }).format(value)} /><Tooltip formatter={(value) => [money(Number(value)), "Chiffre d'affaires"]} contentStyle={{ border: "1px solid #dce3ea", borderRadius: 2, boxShadow: "none", fontSize: 12 }} /><Area type="monotone" dataKey="ca" stroke="#315f91" strokeWidth={2} fill="url(#fisfin-revenue-fill)" connectNulls={false} /></AreaChart></ResponsiveContainer></div> : <div className="flex min-h-[270px] flex-col items-center justify-center px-6 text-center"><p className="text-sm font-medium text-slate-700">Historique insuffisant</p><p className="mt-2 max-w-sm text-xs leading-5 text-slate-500">Une deuxième période validée sera nécessaire pour afficher une évolution fiable du chiffre d'affaires.</p></div>}
              <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-500"><span>{data.history.length} période(s) disponible(s)</span><Link to="/analyse-financiere" className="font-medium text-[#244d78] hover:underline">Analyse détaillée <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" /></Link></div>
            </article>

            <article className="border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-4"><h2 className="text-sm font-semibold text-slate-900">Points de vigilance</h2><p className="mt-1 text-xs text-slate-500">Signaux issus de l'analyse de la balance</p></div>
              <div className="divide-y divide-slate-100">
                {priorityAlerts.length > 0 ? priorityAlerts.slice(0, 5).map((alert) => <div key={alert.id} className="flex gap-3 px-5 py-4"><AlertCircle className={"mt-0.5 h-4 w-4 shrink-0 " + (alert.severity === "critique" ? "text-red-700" : "text-amber-600")} /><div><p className="text-sm font-medium text-slate-800">{alert.name}</p><p className="mt-1 text-xs leading-5 text-slate-500">{alert.message}</p></div></div>) : <div className="px-5 py-8"><div className="flex items-center gap-2 text-sm font-medium text-slate-700"><CheckCircle2 className="h-4 w-4 text-emerald-700" />Aucun point prioritaire remonté</div><p className="mt-2 text-xs leading-5 text-slate-500">Cette synthèse reflète uniquement les alertes présentes dans l'analyse enregistrée. Consultez les diagnostics pour le détail des contrôles.</p></div>}
              </div>
              <div className="border-t border-slate-200 px-5 py-3"><Link to="/analyse-financiere" className="text-xs font-medium text-[#244d78] hover:underline">Consulter les diagnostics <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" /></Link></div>
            </article>
          </section>

          <section className="grid gap-5 xl:grid-cols-2">
            <article className="border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4"><div><h2 className="text-sm font-semibold text-slate-900">Dernière balance validée</h2><p className="mt-1 text-xs text-slate-500">Document de référence utilisé pour les indicateurs</p></div><CheckCircle2 className="h-4 w-4 text-emerald-700" /></div>
              <div className="grid gap-4 px-5 py-4 sm:grid-cols-2"><div><p className="text-xs text-slate-500">Période</p><p className="mt-1 text-sm font-medium text-slate-800">{formatDate(data.periodEnd)}</p></div><div><p className="text-xs text-slate-500">Fichier</p><p className="mt-1 truncate text-sm font-medium text-slate-800" title={data.fileName}>{data.fileName}</p></div><div><p className="text-xs text-slate-500">Version de référence</p><p className="mt-1 text-sm font-medium text-slate-800">Version {data.version}</p></div><div><p className="text-xs text-slate-500">Validation</p><p className="mt-1 text-sm font-medium text-slate-800">{data.validatedAt ? formatDate(data.validatedAt) : "Date non disponible"}</p></div></div>
            </article>
            <article className="border border-slate-200 bg-white"><div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4"><Activity className="h-4 w-4 text-slate-500" /><h2 className="text-sm font-semibold text-slate-900">Activité récente</h2></div><div className="px-5 py-3"><ActivityList companyId={ws.activeCompany.id} limit={5} /></div></article>
          </section>
        </>
      )}
    </div>
  );
}
