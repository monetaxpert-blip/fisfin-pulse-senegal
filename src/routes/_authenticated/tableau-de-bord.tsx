import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Building2, CalendarRange, Database, Droplet, History, Landmark, LineChart,
  ShieldCheck, Upload, BarChart3, ArrowUpRight, FileSpreadsheet, CircleCheck,
} from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { ActivityList } from "@/components/ActivityList";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({ meta: [
    { title: "Tableau de bord | FISFIN" },
    { name: "description", content: "Vue d'ensemble financière de votre entreprise." },
    { property: "og:title", content: "Tableau de bord | FISFIN" },
    { property: "og:description", content: "Vue d'ensemble financière." },
  ] }),
  component: Dashboard,
});

const kpis = [
  { label: "Total actif", icon: Database, tone: "dark" as const, hint: "À partir du bilan" },
  { label: "Résultat net", icon: BarChart3, tone: "brand" as const, hint: "À partir du compte de résultat" },
  { label: "Ratio de liquidité", icon: Droplet, tone: "default" as const, hint: "Équilibre à court terme" },
  { label: "Taux d'endettement", icon: ShieldCheck, tone: "default" as const, hint: "Structure financière" },
];

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hour12: false, timeZone: "Africa/Dakar" }).format(new Date()));
  return hour < 18 ? "Bonjour" : "Bonsoir";
}

function MetricCard({ label, icon: Icon, tone, hint, index }: {
  label: string;
  icon: typeof Database;
  tone: "dark" | "brand" | "default";
  hint: string;
  index: number;
}) {
  return (
    <section className={cn(
      "fisfin-card fisfin-kpi rounded-2xl border p-5 shadow-card",
      tone === "dark" && "border-transparent bg-sidebar text-sidebar-foreground",
      tone === "brand" && "border-transparent bg-primary text-primary-foreground",
      tone === "default" && "border-border bg-card text-card-foreground",
    )} style={{ animationDelay: `${index * 75}ms` }}>
      <div className="flex items-center justify-between gap-3">
        <p className={cn("text-[0.82rem] font-medium", tone === "default" ? "text-muted-foreground" : "opacity-80")}>{label}</p>
        <span className={cn("flex size-9 items-center justify-center rounded-xl", tone === "default" ? "bg-muted text-primary" : "bg-white/10")}>
          <Icon className="size-[18px]" />
        </span>
      </div>
      <p className="mt-5 font-display text-[1.45rem] font-semibold leading-tight tracking-tight">Non calculable</p>
      <p className={cn("mt-2 text-[11px] leading-relaxed", tone === "default" ? "text-muted-foreground" : "opacity-75")}>{hint}</p>
    </section>
  );
}

function Dashboard() {
  const ws = useWorkspace();
  const first = (ws.profile?.full_name || "").split(" ")[0];

  if (ws.loading) return (
    <div className="space-y-5" aria-busy="true">
      <div className="h-3 w-32 animate-pulse rounded bg-muted" />
      <div className="h-9 w-64 max-w-full animate-pulse rounded-lg bg-muted" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-36 rounded-2xl bg-card shadow-card animate-pulse" />)}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]"><div className="h-64 rounded-2xl bg-card shadow-card animate-pulse" /><div className="h-64 rounded-2xl bg-card shadow-card animate-pulse" /></div>
    </div>
  );

  if (!ws.activeCompany) return (
    <div className="mx-auto max-w-2xl pt-4 fade-up">
      <Panel>
        <div className="flex flex-col items-center px-3 py-9 text-center sm:px-8">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-accent text-primary"><Building2 className="size-7" /></span>
          <p className="mt-5 text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Votre espace FISFIN</p>
          <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-navy">Bienvenue{first ? ", " + first : ""}</h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            Créez votre entreprise et son exercice comptable pour préparer votre première analyse financière.
          </p>
          <Button asChild variant="brand" className="mt-6"><Link to="/entreprises"><Building2 /> Créer mon entreprise</Link></Button>
        </div>
      </Panel>
    </div>
  );

  return (
    <div className="space-y-6 fade-up">
      <PageHeader
        eyebrow={formatDate(new Date())}
        title={`${greeting()}${first ? ", " + first : ""}, bienvenue sur FISFIN`}
        subtitle={`Vue d'ensemble de ${ws.activeCompany.name}${ws.activeFiscalYear ? " · Exercice " + ws.activeFiscalYear.label : ""}. Retrouvez ici les repères essentiels de votre pilotage financier.`}
        actions={<Button asChild variant="outline"><Link to={ws.activeFiscalYear ? "/exercices" : "/entreprises"}>{ws.activeFiscalYear ? <CalendarRange /> : <Building2 />}{ws.activeFiscalYear ? "Voir l'exercice" : "Gérer l'entreprise"}</Link></Button>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, index) => <MetricCard key={k.label} {...k} index={index} />)}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <Panel title="Préparer votre première analyse" icon={<FileSpreadsheet className="size-[18px] text-primary" />} action={<span className="rounded-full bg-secondary px-2.5 py-1 text-[10px] font-bold tracking-wide text-secondary-foreground">ÉTAPE 1 / 3</span>}>
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-border bg-background p-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success"><CircleCheck className="size-[18px]" /></span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-navy">Entreprise configurée</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{ws.activeCompany.name} est votre espace de travail actif.</p>
              </div>
            </div>
            {ws.activeFiscalYear ? (
              <div className="flex items-start gap-3 rounded-xl border border-border bg-background p-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success"><CalendarRange className="size-[18px]" /></span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-navy">Exercice comptable sélectionné</p>
                  <p className="mt-1 text-xs text-muted-foreground">Exercice {ws.activeFiscalYear.label} · du {formatDate(ws.activeFiscalYear.start_date)} au {formatDate(ws.activeFiscalYear.end_date)}</p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-xl border border-border bg-background p-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><CalendarRange className="size-[18px]" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-navy">Créer un exercice comptable</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Définissez la période comptable avant de préparer l'import de votre balance.</p>
                  <Button asChild size="sm" variant="outline" className="mt-3"><Link to="/exercices">Créer un exercice <ArrowUpRight /></Link></Button>
                </div>
              </div>
            )}
            <div className="flex items-start gap-3 rounded-xl bg-accent/60 p-4">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Database className="size-[18px]" /></span>
              <div>
                <p className="text-sm font-semibold text-navy">Import comptable en préparation</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">L'import Excel, les contrôles SYSCOHADA et le calcul des indicateurs seront activés dans la prochaine phase. Aucun chiffre fictif n'est affiché.</p>
                <Button disabled size="sm" className="mt-3" title="Fonctionnalité en cours de préparation"><Upload /> Importer une balance</Button>
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="Activité récente" icon={<History className="size-[18px] text-primary" />}>
          <ActivityList companyId={ws.activeCompany.id} limit={6} />
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {[
          { icon: LineChart, title: "Analyse financière", description: "Rentabilité, liquidité, solvabilité et évolution des indicateurs sur plusieurs exercices.", tag: "PROCHAINE PHASE" },
          { icon: Landmark, title: "Diagnostics et alertes", description: "Des signaux de gestion fondés sur les contrôles et les règles documentés du référentiel FISFIN.", tag: "PROCHAINE PHASE" },
        ].map((item, index) => {
          const Icon = item.icon;
          return (
            <section key={item.title} className="fisfin-card fisfin-action-tile group flex items-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-card" style={{ animationDelay: `${index * 100 + 180}ms` }}>
              <span className="fisfin-icon-tile flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"><Icon className="size-[18px]" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold text-navy">{item.title}</h2>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold tracking-wide text-secondary-foreground">{item.tag}</span>
                </div>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.description}</p>
              </div>
              <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </section>
          );
        })}
      </div>
    </div>
  );
}
