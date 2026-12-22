import { useQuery } from "@tanstack/react-query";
import { Building2, CalendarRange, FileSpreadsheet, History } from "lucide-react";
import { activityQuery, type Activity } from "@/lib/data/queries";
import { formatDateTime } from "@/lib/format";

const ACTION: Record<string, string> = {
  creation: "Création",
  modification: "Modification",
  suppression: "Suppression",
  archivage: "Archivage",
  restauration: "Restauration",
  cloture: "Clôture",
  reouverture: "Réouverture",
  analyse: "Analyse",
  reprise: "Reprise en brouillon",
  validation: "Validation",
  remplacement: "Remplacement",
  retrait: "Retrait",
  abandon: "Abandon",
  reference: "Définition en référence",
  confirmation_anomalie: "Confirmation d’anomalie",
};

function describe(a: Activity) {
  const d = (a.details ?? {}) as Record<string, unknown>;
  const label = ACTION[a.action] ?? a.action.replaceAll("_", " ");
  if (a.entity === "entreprise") {
    const name = typeof d["nom"] === "string" ? d["nom"] : "";
    return `${label} de l’entreprise ${name}`.trim();
  }
  if (a.entity === "import") {
    const fileName = typeof d["fichier"] === "string" ? d["fichier"] : "";
    const version = typeof d["version"] === "number" ? ` (v${d["version"]})` : "";
    if (a.action === "confirmation_anomalie" && typeof d["code"] === "string") {
      const lineInfo = d["ligne"] !== null && d["ligne"] !== undefined ? ` · ligne ${String(d["ligne"])}` : "";
      return `${label} (${d["code"]}${lineInfo})`;
    }
    return `${label} de la balance ${fileName}${version}`.trim();
  }
  const libelle = typeof d["libelle"] === "string" ? d["libelle"] : "";
  return `${label} de l’exercice ${libelle}`.trim();
}

function note(a: Activity): string | null {
  const d = (a.details ?? {}) as Record<string, unknown>;
  if (typeof d["motif"] === "string" && d["motif"].trim()) return `Motif : ${d["motif"]}`;
  if (a.action === "confirmation_anomalie" && typeof d["commentaire"] === "string" && d["commentaire"].trim()) {
    return `Note : ${d["commentaire"]}`;
  }
  return null;
}

export function ActivityList({ companyId, limit = 8 }: { companyId: string | null | undefined; limit?: number }) {
  const q = useQuery(activityQuery(companyId, limit));
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Chargement…</p>;
  if (q.error) return <p className="text-sm text-destructive">{(q.error as Error).message}</p>;
  if (!q.data?.length)
    return (
      <div className="flex flex-col items-center py-6 text-center text-sm text-muted-foreground">
        <History className="mb-2 h-6 w-6" />Aucune activité enregistrée pour le moment.
      </div>
    );
  return (
    <ul className="divide-y">
      {q.data.map((a) => {
        const Icon = a.entity === "entreprise" ? Building2 : a.entity === "import" ? FileSpreadsheet : CalendarRange;
        const detailNote = note(a);
        return (
          <li key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 py-3 sm:flex sm:items-start">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-primary"><Icon className="h-4 w-4" /></span>
            <span className="min-w-0 flex-1 text-sm">
              <span className="block break-words font-medium">{describe(a)}</span>
              {detailNote && <span className="mt-0.5 block break-words text-xs text-muted-foreground">{detailNote}</span>}
            </span>
            <span className="col-start-2 shrink-0 text-xs tabular-nums text-muted-foreground">{formatDateTime(a.created_at)}</span>
          </li>
        );
      })}
    </ul>
  );
}
