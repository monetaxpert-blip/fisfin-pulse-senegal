const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const dateOnlyUtcFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const formatDate = (v: string | Date | null | undefined) => {
  if (!v) return "Non renseignée";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const parsed = new Date(`${v}T00:00:00.000Z`);
    return Number.isNaN(parsed.getTime()) ? v : dateOnlyUtcFmt.format(parsed);
  }
  const parsed = new Date(v);
  return Number.isNaN(parsed.getTime()) ? "Date invalide" : dateFmt.format(parsed);
};
export const formatDateTime = (v: string | Date | null | undefined) => {
  if (!v) return "Non renseignée";
  const parsed = new Date(v);
  return Number.isNaN(parsed.getTime()) ? "Date invalide" : dateTimeFmt.format(parsed);
};

export const MONTHS_FR = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

export function initials(name: string | null | undefined, fallback = "?") {
  if (!name) return fallback;
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || fallback;
}
