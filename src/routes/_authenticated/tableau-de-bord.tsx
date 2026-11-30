import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, CalendarRange, Database, Droplet, History, Landmark, LineChart, ShieldCheck, Upload, BarChart3, ArrowUpRight } from "lucide-react";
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
  { label: "Total actif", icon: Database, tone: "dark" as const },
  { label: "Résultat net", icon: BarChart3, tone: "brand" as const },
  { label: "Ratio de liquidité", icon: Droplet, tone: "default" as const },
  { label: "Taux d'endettement", icon: ShieldCheck, tone: "default" as const },
];

function MetricCard({ label, icon: Icon, tone }: { label: string; icon: typeof Database; tone: "dark" | "brand" | "default" }) {
  return (
    <section className={cn(
      "fisfin-card fisfin-kpi rounded-2xl border p-5 shadow-card transition-shadow hover:shadow-elevated",
      tone === "dark" && "border-transparent bg-sidebar text-sidebar-foreground",
      tone === "brand" && "border-transparent bg-primary text-primary-foreground",
      tone === "default" && "border-border bg-card text-card-foreground",
    )}>
      <div className="flex items-center justify-between gap-3">
        <p className={cn("text-sm font-medium", tone === "default" ? "text-muted-foreground" : "opacity-80")}>{label}</p>
        <Icon className={cn("size-[18px]", tone === "default" ? "text-muted-foreground" : "opacity-75")} />
      </div>
      <p className="mt-4 text-[1.55rem] font-semibold leading-tight tracking-tight">Non calculable</p>
      <p className={cn("mt-2 text-xs leading-relaxed", tone === "default" ? "text-muted-foreground" : "opacity-75")}>Aucune balance comptable importée</p>
    </section>
  );
}

function Dashboard() {
  const ws = useWorkspace();
  const first = (ws.profile?.full_name || "").split(" ")[0];

  if (ws.loading) return (
    <div className="space-y-5" aria-busy="true">
      <div className="h-8 w-56 animate-pulse rounded-lg bg-muted" />
      <div className="h-4 w-72 max-w-full animate-pulse rounded bg-muted" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-36 animate-pulse rounded-2xl bg-card shadow-card" />)}
      </div>
    </div>
  );

  if (!ws.activeCompany) return (
    <div className="mx-auto max-w-2xl pt-4">
      <Panel>
        <div className="flex flex-col items-center px-3 py-8 text-center sm:px-8">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-accent text-primary"><Building2 className="size-7" /></span>
          <p className="mt-5 text-xs font-semibold uppercase tracking-[0.15em] text-primary">Bienvenue sur FISFIN</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-navy">Commençons{first ? ", " + first : ""}</h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            Créez votre entreprise et son exercice comptable pour préparer votre premier import de balance et commencer votre pilotage financier.
          </p>
          <Button asChild variant="brand" className="mt-6"><Link to="/entreprises"><Building2 /> Créer mon entreprise</Link></Button>
        </div>
      </Panel>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={first ? "Bonjour, " + first : "Votre tableau de bord"}
        subtitle={"Vue d'ensemble de " + ws.activeCompany.name + (ws.activeFiscalYear ? ", exercice " + ws.activeFiscalYear.label : "") + ". Les indicateurs seront calculés après import des données comptables."}
        actions={<Button asChild variant="outline"><Link to={ws.activeFiscalYear ? "/exercices" : "/entreprises"}>{ws.activeFiscalYear ? <CalendarRange /> : <Building2 />}{ws.activeFiscalYear ? "Voir l'exercice" : "Gérer l'entreprise"}</Link></Button>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => <MetricCard key={k.label} {...k} />)}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <Panel title="Préparer votre première analyse" icon={<Upload className="size-[18px] text-primary" />} action={<span className="rounded-full bg-secondary px-2.5 py-1 text-[10px] font-semibold text-secondary-foreground">ÉTAPE 1</span>}>
          {!ws.activeFiscalYear ? (
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-muted-foreground">Créez d'abord un exercice comptable pour définir la période de votre analyse financière.</p>
              <Button asChild variant="brand"><Link to="/exercices"><CalendarRange /> Créer un exercice</Link></Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-background p-4">
                <p className="text-xs font-medium text-muted-foreground">Exercice sélectionné</p>
                <p className="mt-1 font-semibold text-navy">{ws.activeFiscalYear.label}</p>
                <p className="mt-1 text-xs text-muted-foreground">Du {formatDate(ws.activeFiscalYear.start_date)} au {formatDate(ws.activeFiscalYear.end_date)}</p>
              </div>
              <div className="flex items-start gap-3 rounded-xl bg-accent/60 p-4">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Database className="size-4" /></span>
                <div>
                  <p className="text-sm font-semibold text-navy">Import de balance non encore activé</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">L'import Excel, les contrôles SYSCOHADA et le calcul des indicateurs seront disponibles après activation de la phase correspondante. Aucun chiffre fictif n'est affiché.</p>
                </div>
              </div>
              <Button disabled title="Fonctionnalité en cours de préparation"><Upload /> Importer une balance</Button>
            </div>
          )}
        </Panel>

        <Panel title="Dernières activités" icon={<History className="size-[18px] text-primary" />}>
          <ActivityList companyId={ws.activeCompany.id} limit={6} />
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {[
          { icon: LineChart, title: "Analyse financière", description: "Rentabilité, liquidité, solvabilité et évolution des indicateurs sur plusieurs exercices." },
          { icon: Landmark, title: "Diagnostics et alertes", description: "Des signaux de gestion fondés sur les contrôles et les règles documentés du référentiel FISFIN." },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <section key={item.title} className="fisfin-card fisfin-action-tile group flex items-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-card">
              <span className="fisfin-icon-tile flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"><Icon className="size-[18px]" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold text-navy">{item.title}</h2>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-secondary-foreground">PROCHAINE PHASE</span>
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
