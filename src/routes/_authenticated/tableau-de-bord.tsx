import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, CalendarRange, History, Landmark, LineChart, Upload } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/layout/PageHeader";
import { ActivityList } from "@/components/ActivityList";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => ({ meta: [{ title: "Tableau de bord | FISFIN" }, { name: "description", content: "Vue d'ensemble financière de votre entreprise." }, { property: "og:title", content: "Tableau de bord | FISFIN" }, { property: "og:description", content: "Vue d'ensemble financière." }] }),
  component: Dashboard,
});

function Dashboard() {
  const ws = useWorkspace();
  const first = (ws.profile?.full_name || "").split(" ")[0];

  if (ws.loading) return <p className="text-muted-foreground">Chargement…</p>;

  if (!ws.activeCompany)
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border bg-card p-10 text-center shadow-card">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent text-primary"><Building2 className="h-7 w-7" /></span>
        <h1 className="mt-5 text-2xl font-bold text-navy">Bienvenue{first ? `, ${first}` : ""} sur FISFIN</h1>
        <p className="mt-2 text-muted-foreground">Commencez par créer votre entreprise, puis son exercice comptable. Vous pourrez ensuite importer votre première balance.</p>
        <Button asChild variant="brand" className="mt-6"><Link to="/entreprises">Créer mon entreprise</Link></Button>
      </div>
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy md:text-3xl">Bonjour{first ? `, ${first}` : ""}</h1>
        <p className="mt-1 text-muted-foreground">Suivi financier de {ws.activeCompany.name}{ws.activeFiscalYear ? `, exercice ${ws.activeFiscalYear.label}` : ""}.</p>
      </div>

      <Link to="/analyse-financiere" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5 shadow-card transition-colors hover:border-primary/50">
        <div>
          <p className="font-semibold text-navy">Votre suivi financier mensuel</p>
          <p className="mt-1 text-sm text-muted-foreground">Importez une balance chaque mois pour actualiser vos indicateurs et suivre les évolutions de votre entreprise.</p>
        </div>
        <span className="text-sm font-semibold text-primary">Consulter l’analyse financière →</span>
      </Link>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Importer une balance mensuelle" icon={<Upload className="h-5 w-5 text-primary" />} className="lg:col-span-2">
          {!ws.activeFiscalYear ? (
            <div className="space-y-3">
              <p className="text-muted-foreground">Créez un exercice comptable pour cette entreprise avant d'importer une balance.</p>
              <Button asChild variant="brand"><Link to="/exercices"><CalendarRange />Créer un exercice</Link></Button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Exercice {ws.activeFiscalYear.label} : du {formatDate(ws.activeFiscalYear.start_date)} au {formatDate(ws.activeFiscalYear.end_date)}.
              </p>
              <p className="text-sm text-muted-foreground">Importez la balance du mois. FISFIN contrôle les données, reconstitue une situation intermédiaire et prépare le calcul de vos indicateurs.</p>
              <Button asChild variant="brand"><Link to="/imports"><Upload />Importer la balance du mois</Link></Button>
            </div>
          )}
        </Panel>
        <Panel title="Dernières activités" icon={<History className="h-5 w-5 text-primary" />}>
          <ActivityList companyId={ws.activeCompany.id} limit={6} />
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Link to="/analyse-financiere" className="flex items-start gap-4 rounded-2xl border bg-card p-5 shadow-card transition-colors hover:border-primary/50">
          <LineChart className="h-6 w-6 shrink-0 text-primary" />
          <div><p className="font-semibold text-navy">Analyse financière</p><p className="text-sm text-muted-foreground">Consulter les indicateurs de rentabilité, liquidité, solvabilité, FRNG, BFR et trésorerie nette calculés à partir de vos balances mensuelles validées.</p></div>
        </Link>
        <Link to="/analyse-financiere" className="flex items-start gap-4 rounded-2xl border bg-card p-5 shadow-card transition-colors hover:border-primary/50">
          <Landmark className="h-6 w-6 shrink-0 text-primary" />
          <div><p className="font-semibold text-navy">Diagnostics et alertes</p><p className="text-sm text-muted-foreground">Retrouver les alertes disponibles, les contrôles de cohérence et les limites liées aux données manquantes.</p></div>
        </Link>
        <Link to="/echeances-fiscales" className="flex items-start gap-4 rounded-2xl border bg-card p-5 shadow-card transition-colors hover:border-primary/50">
          <CalendarRange className="h-6 w-6 shrink-0 text-primary" />
          <div><p className="font-semibold text-navy">Calendrier fiscal</p><p className="text-sm text-muted-foreground">Planifier les obligations et suivre les dates limites renseignées par votre équipe, avec leur source de référence.</p></div>
        </Link>
      </div>
    </div>
  );
}
