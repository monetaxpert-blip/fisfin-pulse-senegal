import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Archive, CalendarDays, CheckCircle2, Clock3, Pencil, Plus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useWorkspace } from "@/lib/workspace";
import { PageHeader, Panel } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/echeances-fiscales")({
  head: () => ({ meta: [{ title: "Calendrier fiscal | FISFIN" }, { name: "description", content: "Organisez les obligations et échéances fiscales de votre entreprise." }] }),
  component: FiscalObligationsPage,
});

type Obligation = Database["public"]["Tables"]["fiscal_obligations"]["Row"];
type StatusFilter = "toutes" | "a_faire" | "effectuee" | "reportee" | "en_retard";

const emptyForm = {
  title: "",
  category: "TVA",
  periodLabel: "",
  dueDate: "",
  notes: "",
  sourceReference: "",
};

function formatDate(value: string) {
  return new Date(value + "T00:00:00").toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
}

function FiscalObligationsPage() {
  const ws = useWorkspace();
  const [items, setItems] = useState<Obligation[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState<StatusFilter>("toutes");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!ws.activeCompany?.id || !ws.activeFiscalYear?.id) {
        setItems([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      const { data, error } = await supabase.from("fiscal_obligations")
        .select("*")
        .eq("company_id", ws.activeCompany.id)
        .eq("fiscal_year_id", ws.activeFiscalYear.id)
        .is("archived_at", null)
        .order("due_date", { ascending: true });
      if (!active) return;
      if (error) toast.error("Impossible de charger les échéances : " + error.message);
      setItems(data ?? []);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [ws.activeCompany?.id, ws.activeFiscalYear?.id, refresh]);

  const today = new Date().toISOString().slice(0, 10);
  const lateCount = items.filter((item) => item.status === "a_faire" && item.due_date < today).length;
  const openCount = items.filter((item) => item.status === "a_faire" && item.due_date >= today).length;
  const doneCount = items.filter((item) => item.status === "effectuee").length;

  const filteredItems = useMemo(() => items.filter((item) => {
    if (filter === "en_retard") return item.status === "a_faire" && item.due_date < today;
    if (filter === "toutes") return true;
    return item.status === filter;
  }), [items, filter, today]);

  function resetForm() {
    setForm(emptyForm);
    setEditingId(null);
  }

  function startEdit(item: Obligation) {
    setEditingId(item.id);
    setForm({
      title: item.title,
      category: item.category,
      periodLabel: item.period_label ?? "",
      dueDate: item.due_date,
      notes: item.notes ?? "",
      sourceReference: item.source_reference ?? "",
    });
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ws.activeCompany || !ws.activeFiscalYear) return;
    if (form.title.trim().length < 3 || form.title.trim().length > 140) return toast.error("Le libellé doit contenir entre 3 et 140 caractères.");
    if (form.category.trim().length < 2 || form.category.trim().length > 60) return toast.error("La catégorie doit contenir entre 2 et 60 caractères.");
    if (!form.dueDate) return toast.error("Indiquez une date d’échéance.");
    setSaving(true);
    const payload = {
      title: form.title.trim(),
      category: form.category.trim(),
      period_label: form.periodLabel.trim() || null,
      due_date: form.dueDate,
      notes: form.notes.trim() || null,
      source_reference: form.sourceReference.trim() || null,
    };
    const result = editingId
      ? await supabase.from("fiscal_obligations").update(payload).eq("id", editingId).eq("company_id", ws.activeCompany.id)
      : await supabase.from("fiscal_obligations").insert({
          ...payload,
          company_id: ws.activeCompany.id,
          fiscal_year_id: ws.activeFiscalYear.id,
        });
    setSaving(false);
    if (result.error) return toast.error("Enregistrement impossible : " + result.error.message);
    toast.success(editingId ? "Échéance mise à jour." : "Échéance ajoutée au calendrier.");
    resetForm();
    setRefresh((value) => value + 1);
  }

  async function updateStatus(item: Obligation, status: "a_faire" | "effectuee" | "reportee") {
    const { error } = await supabase.from("fiscal_obligations").update({ status }).eq("id", item.id).eq("company_id", item.company_id);
    if (error) return toast.error("Mise à jour impossible : " + error.message);
    toast.success(status === "effectuee" ? "Échéance marquée comme effectuée." : "Statut de l’échéance mis à jour.");
    setRefresh((value) => value + 1);
  }

  async function archive(item: Obligation) {
    const { error } = await supabase.from("fiscal_obligations").update({ archived_at: new Date().toISOString() }).eq("id", item.id).eq("company_id", item.company_id);
    if (error) return toast.error("Archivage impossible : " + error.message);
    toast.success("Échéance archivée.");
    if (editingId === item.id) resetForm();
    setRefresh((value) => value + 1);
  }

  if (ws.loading) return <p className="text-sm text-muted-foreground">Chargement de votre espace…</p>;
  if (!ws.activeCompany || !ws.activeFiscalYear) {
    return <div className="space-y-4"><PageHeader title="Calendrier fiscal" subtitle="Entreprise ou exercice non sélectionné." /><Panel><p className="text-sm text-muted-foreground">Sélectionnez une entreprise et un exercice comptable pour gérer vos échéances.</p></Panel></div>;
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Calendrier fiscal" subtitle={ws.activeCompany.name + " · Exercice " + ws.activeFiscalYear.label} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">À venir</p><p className="mt-1 text-2xl font-bold tabular-nums">{openCount}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">En retard</p><p className="mt-1 text-2xl font-bold tabular-nums">{lateCount}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Effectuées</p><p className="mt-1 text-2xl font-bold tabular-nums">{doneCount}</p></div>
      </div>

      <Panel title={editingId ? "Modifier une échéance" : "Ajouter une échéance"} icon={<CalendarDays className="h-5 w-5 text-primary" />}>
        <form className="space-y-4" onSubmit={save}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm"><span className="font-medium">Obligation ou formalité *</span><input required minLength={3} maxLength={140} className="h-10 w-full rounded-md border bg-background px-3" placeholder="Ex. Déclaration de TVA" value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} /></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Catégorie *</span><input required minLength={2} maxLength={60} className="h-10 w-full rounded-md border bg-background px-3" placeholder="TVA, IS, IR, CSS…" value={form.category} onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))} /></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Date limite *</span><input required type="date" className="h-10 w-full rounded-md border bg-background px-3" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} /></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Période concernée</span><input maxLength={80} className="h-10 w-full rounded-md border bg-background px-3" placeholder="Ex. Novembre 2026" value={form.periodLabel} onChange={(event) => setForm((current) => ({ ...current, periodLabel: event.target.value }))} /></label>
          </div>
          <label className="block space-y-1 text-sm"><span className="font-medium">Référence ou source de la date</span><input maxLength={500} className="h-10 w-full rounded-md border bg-background px-3" placeholder="Ex. Avis DGID, calendrier transmis par le cabinet…" value={form.sourceReference} onChange={(event) => setForm((current) => ({ ...current, sourceReference: event.target.value }))} /></label>
          <label className="block space-y-1 text-sm"><span className="font-medium">Notes</span><textarea maxLength={2000} rows={3} className="w-full rounded-md border bg-background p-3" placeholder="Informations utiles pour préparer cette échéance…" value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} /></label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="brand" disabled={saving}>{saving ? "Enregistrement…" : editingId ? "Enregistrer les modifications" : <><Plus className="mr-2 h-4 w-4" />Ajouter au calendrier</>}</Button>
            {editingId && <Button type="button" variant="outline" onClick={resetForm}><X className="mr-2 h-4 w-4" />Annuler</Button>}
          </div>
        </form>
      </Panel>

      <Panel title="Échéances enregistrées" icon={<Clock3 className="h-5 w-5 text-primary" />}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm"><span className="font-medium">Afficher</span><select className="h-9 rounded-md border bg-background px-2" value={filter} onChange={(event) => setFilter(event.target.value as StatusFilter)}><option value="toutes">Toutes</option><option value="a_faire">À faire</option><option value="en_retard">En retard</option><option value="effectuee">Effectuées</option><option value="reportee">Reportées</option></select></label>
          <Button type="button" size="sm" variant="outline" onClick={() => setRefresh((value) => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Actualiser</Button>
        </div>
        {loading ? <p className="mt-4 text-sm text-muted-foreground">Chargement des échéances…</p> : filteredItems.length === 0
          ? <p className="mt-4 rounded-lg bg-muted/30 p-5 text-sm text-muted-foreground">Aucune échéance dans ce filtre. Ajoutez les dates validées par votre source fiscale ou votre conseil.</p>
          : <div className="mt-4 divide-y rounded-lg border">
            {filteredItems.map((item) => {
              const isLate = item.status === "a_faire" && item.due_date < today;
              return <div key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{item.title}</p><span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{item.category}</span>{isLate && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">En retard</span>}</div>
                  <p className="mt-1 text-sm text-muted-foreground">Date limite : {formatDate(item.due_date)}{item.period_label ? " · Période : " + item.period_label : ""}</p>
                  {item.source_reference && <p className="mt-1 text-xs text-muted-foreground">Source : {item.source_reference}</p>}
                  {item.notes && <p className="mt-1 text-xs text-muted-foreground">{item.notes}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">Statut : {item.status === "effectuee" ? "Effectuée" : item.status === "reportee" ? "Reportée" : "À faire"}{item.completed_at ? " · terminée le " + formatDate(item.completed_at.slice(0, 10)) : ""}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => startEdit(item)}><Pencil className="mr-1 h-3.5 w-3.5" />Modifier</Button>
                  {item.status !== "effectuee" && <Button type="button" size="sm" variant="outline" onClick={() => void updateStatus(item, "effectuee")}><CheckCircle2 className="mr-1 h-3.5 w-3.5" />Effectuée</Button>}
                  {item.status === "effectuee" && <Button type="button" size="sm" variant="outline" onClick={() => void updateStatus(item, "a_faire")}>Réouvrir</Button>}
                  {item.status !== "reportee" && <Button type="button" size="sm" variant="outline" onClick={() => void updateStatus(item, "reportee")}>Reporter</Button>}
                  <Button type="button" size="sm" variant="ghost" onClick={() => void archive(item)} aria-label="Archiver cette échéance"><Archive className="h-4 w-4" /></Button>
                </div>
              </div>;
            })}
          </div>}
      </Panel>

      <p className="text-xs text-muted-foreground">Les dates sont saisies et vérifiées par votre équipe. FISFIN ne génère pas automatiquement de dates légales, de montants dus ou de règles fiscales ; ajoutez une référence fiable pour chaque échéance.</p>
    </div>
  );
}
