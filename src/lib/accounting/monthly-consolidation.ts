import { deriveFinancialVariables, OPTIONAL_SYSCOHADA_VARIABLE_IDS, SYSCOHADA_VARIABLES } from "@/lib/accounting/syscohada-mapping";
import { DERIVED_FINANCIAL_VARIABLE_IDS } from "@/lib/accounting/financial-engine";

export interface MonthlyFinancialSource {
  periodStart: string;
  periodEnd: string;
  variables: Record<string, number>;
  openingVariables: Record<string, number>;
  openingBalancesComplete?: boolean;
  assumedAbsentIds?: string[];
  ready?: boolean;
  sourceIssues?: string[];
}

export interface MonthlyConsolidationResult {
  variables: Record<string, number>;
  openingVariables: Record<string, number>;
  openingBalancesComplete: boolean;
  derivedIds: string[];
  assumedAbsentIds: string[];
  durationMonths: number;
  complete: boolean;
  issues: string[];
  warnings: string[];
}

/**
 * Consolide des balances qui contiennent uniquement les mouvements de leur mois.
 * Les comptes de bilan sont repris à leur dernier solde de clôture ; les postes du
 * compte de résultat sont additionnés mois par mois avant de recalculer les SIG.
 */
export function consolidateMonthlyFinancialSources(
  sources: MonthlyFinancialSource[],
  fiscalYearStart: string,
  selectedPeriodEnd: string,
): MonthlyConsolidationResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const sorted = [...sources].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  if (sorted.length === 0) {
    return { variables: {}, openingVariables: {}, openingBalancesComplete: false, derivedIds: [], assumedAbsentIds: [], durationMonths: 0, complete: false, issues: ["Aucune balance mensuelle validée n'est disponible."], warnings: [] };
  }

  const parseCalendarDate = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1) return null;
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() + 1 !== month || parsed.getUTCDate() !== day) return null;
    return { year, month, day, daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate() };
  };
  const monthIndex = (date: string) => {
    const parsed = parseCalendarDate(date);
    return parsed ? parsed.year * 12 + parsed.month - 1 : Number.NaN;
  };
  const fiscalStart = parseCalendarDate(fiscalYearStart);
  const selectedEnd = parseCalendarDate(selectedPeriodEnd);
  if (!fiscalStart || fiscalStart.day !== 1) {
    issues.push("La date de début d'exercice doit correspondre au premier jour d'un mois civil.");
  }
  if (!selectedEnd || selectedEnd.day !== selectedEnd.daysInMonth) {
    issues.push("La date de fin sélectionnée doit correspondre au dernier jour d'un mois civil.");
  }
  const startIndex = monthIndex(fiscalYearStart);
  const endIndex = monthIndex(selectedPeriodEnd);
  const expectedCount = endIndex - startIndex + 1;
  if (!Number.isInteger(expectedCount) || expectedCount < 1 || expectedCount > 12) {
    issues.push("La période cumulée dépasse les limites de l'exercice comptable.");
  }

  const selectedIndex = monthIndex(selectedPeriodEnd);
  // Une analyse arrêtée à un mois donné ne doit pas être bloquée par des imports
  // ultérieurs (brouillons, doublons ou périodes encore en contrôle).
  const relevantSources = sorted.filter((source) => {
    const index = monthIndex(source.periodEnd);
    return Number.isFinite(index) && index >= startIndex && index <= selectedIndex;
  });
  const byMonth = new Map<number, MonthlyFinancialSource>();
  for (const source of relevantSources) {
    if (source.ready === false) {
      issues.push("La balance du " + source.periodEnd.slice(0, 7) + " n'a pas passé les contrôles de recalcul et ne peut pas être utilisée pour une analyse fiable.");
    }
    if (source.ready === false) {
      for (const sourceIssue of source.sourceIssues ?? []) {
        issues.push(source.periodEnd.slice(0, 7) + " : " + sourceIssue);
      }
    }
    const index = monthIndex(source.periodEnd);
    if (byMonth.has(index)) issues.push("Plusieurs balances de référence couvrent le même mois : " + source.periodEnd.slice(0, 7) + ".");
    else byMonth.set(index, source);
    const sourceStart = parseCalendarDate(source.periodStart);
    const sourceEnd = parseCalendarDate(source.periodEnd);
    if (!sourceStart || !sourceEnd || sourceStart.day !== 1 || sourceEnd.day !== sourceEnd.daysInMonth
      || monthIndex(source.periodStart) !== index) {
      issues.push("La balance du " + source.periodEnd.slice(0, 7) + " ne couvre pas exactement un mois civil complet, du premier au dernier jour.");
    }
  }

  const selected = byMonth.get(selectedIndex);
  if (!selected) issues.push("Aucune balance validée ne couvre le mois sélectionné.");
  const expectedSources: MonthlyFinancialSource[] = [];
  for (let index = startIndex; index <= selectedIndex; index += 1) {
    const source = byMonth.get(index);
    if (!source) {
      const year = Math.floor(index / 12);
      const month = (index % 12) + 1;
      issues.push("Balance mensuelle manquante : " + String(year) + "-" + String(month).padStart(2, "0") + ".");
    } else expectedSources.push(source);
  }

  const incomeIds = SYSCOHADA_VARIABLES
    .filter((item) => item.statement === "Compte de résultat")
    .map((item) => item.id);
  const balanceIds = SYSCOHADA_VARIABLES
    .filter((item) => item.statement === "Bilan actif" || item.statement === "Bilan passif")
    .map((item) => item.id);
  const derivedIds = DERIVED_FINANCIAL_VARIABLE_IDS;
  const directBalanceIds = balanceIds.filter((id) => !derivedIds.has(id));
  const knownBalanceValue = (
    values: Record<string, number>,
    id: string,
    assumedAbsentIds: string[] = [],
  ): number | null => {
    const value = values[id];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    return assumedAbsentIds.includes(id) ? 0 : null;
  };

  // Vérifie la continuité entre la clôture du mois précédent et l'ouverture du mois courant.
  // Le contrôle est effectué uniquement lorsque les colonnes d'ouverture sont complètes.
  for (let index = 1; index < expectedSources.length; index += 1) {
    const previous = expectedSources[index - 1]!;
    const current = expectedSources[index]!;
    if (monthIndex(current.periodEnd) !== monthIndex(previous.periodEnd) + 1) continue;
    if (previous.ready === false || current.ready === false) continue;
    if (current.openingBalancesComplete !== true) {
      warnings.push("Continuité du bilan non vérifiable pour " + current.periodEnd.slice(0, 7) + " : les soldes d'ouverture sont incomplets.");
      continue;
    }

    for (const id of directBalanceIds) {
      const previousClosing = knownBalanceValue(previous.variables, id, previous.assumedAbsentIds);
      const currentOpening = knownBalanceValue(current.openingVariables, id, current.assumedAbsentIds);
      if (previousClosing === null || currentOpening === null) continue;
      if (Math.abs(previousClosing - currentOpening) >= 1) {
        issues.push(
          "Rupture de continuité du bilan : " + id + " — clôture " + previous.periodEnd.slice(0, 7) +
          " (" + previousClosing + ") différente de l'ouverture " + current.periodEnd.slice(0, 7) +
          " (" + currentOpening + "). Vérifiez les soldes d'ouverture et de clôture.",
        );
      }
    }
  }

  const cumulative: Record<string, number> = {};
  for (const id of incomeIds) {
    if (derivedIds.has(id)) continue;
    let found = false;
    let total = 0;
    for (const source of expectedSources) {
      const value = source.variables[id];
      if (typeof value === "number" && Number.isFinite(value)) {
        total += value;
        found = true;
      } else if (!(source.assumedAbsentIds ?? []).includes(id) && !OPTIONAL_SYSCOHADA_VARIABLE_IDS.has(id)) {
        issues.push(id + " est absent de la balance du " + source.periodEnd.slice(0, 7) + " sans confirmation d'absence structurelle.");
      }
    }
    if (found) cumulative[id] = total;
  }

  const closing = selected?.variables ?? {};
  const combined: Record<string, number> = {};
  for (const id of balanceIds) {
    if (derivedIds.has(id)) continue;
    const value = closing[id];
    if (typeof value === "number" && Number.isFinite(value)) combined[id] = value;
  }
  Object.assign(combined, cumulative);

  const absentSets = expectedSources.map((source) => new Set(source.assumedAbsentIds ?? []));
  const assumedAbsentIds = absentSets.length
    ? [...absentSets[0]!].filter((id) => absentSets.every((set) => set.has(id)))
    : [];
  // Le résultat de l'exercice est toujours recalculé depuis les mouvements 6/7 cumulés.
  // Un éventuel solde 12 de la balance de clôture ne doit pas écraser ce résultat intermédiaire.
  delete combined.V207;
  const derived = deriveFinancialVariables(combined, assumedAbsentIds, "cumulee");
  const openingVariables: Record<string, number> = {};
  const firstSource = expectedSources[0];
  if (firstSource) {
    for (const id of balanceIds) {
      if (derivedIds.has(id)) continue;
      const value = firstSource.openingVariables[id];
      if (typeof value === "number" && Number.isFinite(value)) openingVariables[id] = value;
    }
  }

  if (!firstSource) {
    issues.push("Les soldes d'ouverture du premier mois ne sont pas disponibles.");
  } else if (firstSource.openingBalancesComplete !== true || Object.keys(openingVariables).length === 0) {
    warnings.push("Soldes d'ouverture du premier mois incomplets : les ratios utilisant des moyennes d'actifs ou de passifs seront provisoires et marqués à vérifier.");
  }
  const durationMonths = Number.isInteger(expectedCount) ? Math.max(0, Math.min(12, expectedCount)) : 0;
  const complete = issues.length === 0 && expectedSources.length === expectedCount && derived.missingIds.length === 0;
  return {
    variables: derived.variables,
    openingVariables,
    openingBalancesComplete: Boolean(firstSource?.openingBalancesComplete),
    derivedIds: derived.derivedIds,
    assumedAbsentIds: derived.assumedAbsentIds,
    durationMonths,
    complete,
    issues: [...issues, ...(derived.missingIds.length ? ["Sous-totaux non reconstituables : " + derived.missingIds.join(", ") + "."] : [])],
    warnings,
  };
}
