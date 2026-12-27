/**
 * Moteur financier FISFIN V1 — formules du classeur maître.
 * Les valeurs absentes ne sont jamais remplacées par zéro, sauf si
 * l'utilisateur a explicitement déclaré un poste structurellement absent.
 */

export const FINANCIAL_ENGINE_VERSION = "1.15.0";
/** Variables reconstruites par FISFIN : elles ne doivent jamais être proposées comme postes absents à zéro. */
export const DERIVED_FINANCIAL_VARIABLE_IDS = new Set([
  "V107", "V109", "V117", "V121", "V123",
  "V304", "V310", "V311", "V321", "V323", "V327", "V333", "V334", "V339", "V342",
  "V207", "V210", "V214", "V215", "V221", "V224", "V226", "V401",
]);

export type FinancialStatus =
  | "calcule"
  | "non_calculable"
  | "non_applicable"
  | "a_verifier"
  | "non_pertinent";

export type FinancialUnit = "FCFA" | "%" | "x" | "jours" | "années" | "qualification";

export interface FinancialValue {
  value: number | string | null;
  status: FinancialStatus;
  unit: FinancialUnit;
  formula: string;
  dependencies: string[];
  explanation: string;
}

export type FinancialVariables = Record<string, number | null | undefined>;

export interface FinancialPeriod {
  variables: FinancialVariables;
  /** Soldes d'ouverture agrégés à partir des mêmes comptes que les soldes de clôture. */
  openingVariables?: FinancialVariables;
  /** Vrai uniquement si toutes les lignes de bilan incluses ont un solde d'ouverture exploitable. */
  openingBalancesComplete?: boolean;
  durationMonths?: number;
  tftProvided?: boolean;
  serviceBusinessWithoutStock?: boolean;
  structurallyAbsentVariables?: string[];
  /** Variables effectivement reconstituées par le moteur, pour propager précisément les réserves. */
  derivedVariableIds?: string[];
  periodType?: "annuelle" | "cumulee" | "periodique";
  /** Résultat net cumulé depuis l'ouverture de l'exercice, utilisé uniquement pour le bilan mensuel. */
  yearToDateNetIncome?: number | null;
}

export type IndicatorId =
  | "IND001" | "IND002" | "IND003" | "IND004" | "IND005" | "IND006"
  | "IND007" | "IND008" | "IND009" | "IND010" | "IND011" | "IND012"
  | "IND013" | "IND014" | "IND015" | "IND016" | "IND017" | "IND018"
  | "IND019" | "IND020" | "IND021" | "IND022" | "IND023" | "IND024"
  | "IND025" | "IND026" | "IND027" | "IND028" | "IND029" | "IND030";

export type FinancialIndicatorSet = Record<IndicatorId, FinancialValue>;

const DEFINITIONS: Record<IndicatorId, { name: string; formula: string; unit: FinancialUnit }> = {
  IND001: { name: "Taux de croissance du chiffre d'affaires", formula: "(V310_N − V310_N-1) / V310_N-1", unit: "%" },
  IND002: { name: "Taux de croissance de la valeur ajoutée", formula: "(V321_N − V321_N-1) / V321_N-1", unit: "%" },
  IND003: { name: "Taux de marge commerciale", formula: "V304 / V301", unit: "%" },
  IND004: { name: "Taux de valeur ajoutée", formula: "V321 / V310", unit: "%" },
  IND005: { name: "Taux de marge d'excédent brut d'exploitation", formula: "V323 / V310", unit: "%" },
  IND006: { name: "Taux de marge opérationnelle", formula: "V327 / V310", unit: "%" },
  IND007: { name: "Poids des charges de personnel dans la valeur ajoutée", formula: "V322 / V321", unit: "%" },
  IND008: { name: "Taux de marge nette", formula: "V342 / V310", unit: "%" },
  IND009: { name: "Part du résultat hors activités ordinaires dans le résultat net", formula: "ABS(V339) / ABS(V342)", unit: "%" },
  IND010: { name: "Taux de rentabilité financière", formula: "V342 / moyenne(V210_N, V210_N-1) si exercice annuel N-1 comparable, sinon V210 de clôture", unit: "%" },
  IND011: { name: "Taux de rentabilité économique", formula: "V327 / V123", unit: "%" },
  IND012: { name: "Autonomie financière", formula: "V210 / V226", unit: "%" },
  IND013: { name: "Fonds de roulement net global (FRNG)", formula: "V215 − V109", unit: "FCFA" },
  IND014: { name: "Besoin en fonds de roulement d'exploitation", formula: "(V111+V112+V113+V114+V115+V116) − (V217+V218+V219+V220+V228)", unit: "FCFA" },
  IND015: { name: "Besoin en fonds de roulement hors exploitation", formula: "V110 − V216 − V227", unit: "FCFA" },
  IND016: { name: "Besoin en fonds de roulement global", formula: "IND014 + IND015", unit: "FCFA" },
  IND017: { name: "Trésorerie nette", formula: "V121 − V224", unit: "FCFA" },
  IND018: { name: "Liquidité générale", formula: "(V117+V121) / (V221+V224)", unit: "x" },
  IND019: { name: "Liquidité réduite", formula: "(V117−V111−V112−V113+V121) / (V221+V224)", unit: "x" },
  IND020: { name: "Liquidité immédiate", formula: "V121 / (V221+V224)", unit: "x" },
  IND021: { name: "Ratio d'endettement financier", formula: "V214 / V210", unit: "%" },
  IND022: { name: "Capacité de remboursement des dettes financières", formula: "V214 / (V401 × 12 / nombre de mois)", unit: "années" },
  IND023: { name: "Durée de stockage des stocks", formula: "Stock moyen (ouverture et clôture) / coût des stocks consommés (V302 + V303 + V312 + V313 + V314 + V315) × (30 × nombre de mois)", unit: "jours" },
  IND024: { name: "Délai de recouvrement des créances clients", formula: "Créances clients nettes moyennes (clients − avances reçues) / chiffre d’affaires HT × (30 × nombre de mois)", unit: "jours" },
  IND025: { name: "Délai de règlement des dettes fournisseurs", formula: "Dettes fournisseurs nettes moyennes (fournisseurs − avances versées) / achats et services HT × (30 × nombre de mois)", unit: "jours" },
  IND026: { name: "Durée du cycle d'exploitation", formula: "IND023 + IND024", unit: "jours" },
  IND027: { name: "Cycle de conversion de trésorerie", formula: "IND026 − IND025", unit: "jours" },
  IND028: { name: "Taux de conversion du résultat net en trésorerie", formula: "V403 / V342", unit: "x" },
  IND029: { name: "Flux de trésorerie disponible", formula: "V403 + V406", unit: "FCFA" },
  IND030: { name: "Taux de capacité d'autofinancement", formula: "V401 / V310", unit: "%" },
};

const FINANCIAL_VARIABLE_LABELS: Record<string, string> = {
  V101: "Immobilisations incorporelles", V102: "Terrains", V103: "Bâtiments", V104: "Aménagements et installations",
  V105: "Matériel et mobilier", V106: "Matériel de transport", V107: "Immobilisations corporelles", V108: "Immobilisations financières", V124: "Avances et acomptes versés sur immobilisations",
  V109: "Actif immobilisé net", V110: "Actif circulant HAO", V111: "Stocks de marchandises", V112: "Stocks de matières premières",
  V113: "Stocks de produits et en-cours", V114: "Avances fournisseurs", V115: "Créances clients", V116: "Autres créances",
  V117: "Actif circulant", V120: "Banques et caisse", V121: "Trésorerie-actif", V123: "Total actif",
  V201: "Capital", V202: "Capital non appelé", V203: "Primes liées au capital", V204: "Écarts de réévaluation",
  V205: "Réserves", V206: "Report à nouveau", V207: "Résultat net au bilan", V208: "Subventions d'investissement",
  V209: "Provisions réglementées", V210: "Capitaux propres", V211: "Emprunts et dettes financières", V214: "Dettes financières",
  V215: "Ressources stables", V216: "Dettes circulantes HAO", V217: "Avances clients", V218: "Dettes fournisseurs",
  V219: "Dettes fiscales et sociales", V220: "Autres dettes", V221: "Passif circulant", V227: "Provisions financières à court terme (4997, 599)", V228: "Provisions pour risques à court terme d'exploitation", V224: "Trésorerie-passif", V226: "Total passif",
  V301: "Ventes de marchandises", V302: "Achats de marchandises", V303: "Variation des stocks de marchandises",
  V304: "Marge commerciale", V305: "Ventes de produits fabriqués", V306: "Travaux et services vendus",
  V307: "Production stockée", V308: "Production immobilisée", V309: "Produits accessoires", V310: "Chiffre d'affaires",
  V311: "Production de l'exercice", V312: "Achats de matières premières", V313: "Variation des stocks de matières premières",
  V314: "Autres achats", V315: "Variation des autres approvisionnements", V316: "Transports", V317: "Services extérieurs",
  V318: "Impôts et taxes", V319: "Autres charges", V320: "Subventions d’exploitation",
  V321: "Valeur ajoutée", V322: "Charges de personnel", V323: "Excédent brut d'exploitation", V324: "Reprises d'amortissements, provisions et dépréciations d'exploitation (791, 798)",
  V325: "Transferts de charges d'exploitation", V326: "Dotations d'exploitation", V327: "Résultat d'exploitation",
  V328: "Revenus financiers", V329: "Reprises financières (779, 797)", V330: "Transferts de charges financières", V331: "Frais financiers",
  V332: "Dotations financières", V333: "Résultat financier", V334: "Résultat des activités ordinaires",
  V335: "Produits des cessions d'immobilisations", V336: "Autres produits HAO (84)", V337: "Valeurs comptables des cessions d'immobilisations",
  V338: "Autres charges hors activités ordinaires", V339: "Résultat hors activités ordinaires", V340: "Participation des travailleurs", V341: "Impôts sur le résultat",
  V342: "Résultat net", V343: "Autres produits des activités ordinaires", V344: "Produits des cessions courantes d’immobilisations", V345: "Valeurs comptables des cessions courantes d’immobilisations", V346: "Reprises de provisions et dépréciations HAO (86, 849)", V347: "Dotations et charges provisionnées HAO (85, 839)", V348: "Transferts de charges HAO", V349: "Reprises de subventions d’investissement (799)", V350: "Reprises de charges provisionnées d'exploitation (7593, 7594)", V351: "Reprises de provisions pour risques à court terme d'exploitation (7591)", V352: "Reprises de provisions pour risques à court terme financières (7791)", V353: "Reprises de provisions pour risques à court terme HAO (8491)", V354: "Charges pour provisions pour risques à court terme d'exploitation (6591)", V355: "Charges pour provisions pour risques à court terme financières (6791)", V356: "Charges pour provisions pour risques à court terme HAO (8391)", V401: "Capacité d'autofinancement",
  V403: "Flux de trésorerie d'exploitation", V406: "Flux de trésorerie d'investissement",
};

const DERIVED_VARIABLE_DEPENDENCIES: Record<string, string[]> = {
  V107: ["V102", "V103", "V104", "V105", "V106"],
  V109: ["V101", "V107", "V108", "V124"],
  V117: ["V110", "V111", "V112", "V113", "V114", "V115", "V116"],
  V121: ["V118", "V119", "V120"],
  V123: ["V109", "V117", "V121", "V122"],
  V304: ["V301", "V302", "V303"],
  V310: ["V301", "V305", "V306", "V309"],
  V311: ["V305", "V306", "V307", "V308"],
  V321: ["V304", "V311", "V309", "V320", "V343", "V344", "V350", "V351", "V325", "V312", "V313", "V314", "V315", "V316", "V317", "V318", "V319", "V345"],
  V323: ["V321", "V322"],
  V327: ["V323", "V324", "V349", "V326", "V354"],
  V333: ["V328", "V329", "V330", "V352", "V331", "V332", "V355"],
  V334: ["V327", "V333"],
  V339: ["V335", "V336", "V346", "V348", "V353", "V337", "V338", "V347", "V356"],
  V342: ["V334", "V339", "V340", "V341"],
  V207: ["V342"],
  V210: ["V201", "V202", "V203", "V204", "V205", "V206", "V207", "V208", "V209"],
  V214: ["V211", "V212", "V213"],
  V215: ["V210", "V214"],
  V221: ["V216", "V217", "V218", "V219", "V220", "V227", "V228"],
  V224: ["V222", "V223"],
  V226: ["V215", "V221", "V224", "V225"],
  V401: ["V342", "V326", "V332", "V347", "V324", "V329", "V346", "V350", "V337", "V345", "V335", "V344", "V349"],
};

function dependsOnAssumedAbsent(
  reference: string,
  assumedAbsent: Set<string>,
  derivedVariableIds: Set<string>,
  visited = new Set<string>(),
): boolean {
  const normalized = reference.replace(/_N-1$|_N$/, "");
  if (visited.has(normalized)) return false;
  visited.add(normalized);

  if (normalized.startsWith("IND")) {
    const definition = DEFINITIONS[normalized as IndicatorId];
    if (!definition) return false;
    const dependencies = definition.formula.match(/\b(?:V\d{3}|IND\d{3})\b/g) ?? [];
    return dependencies.some((dependency) => dependsOnAssumedAbsent(dependency, assumedAbsent, derivedVariableIds, visited));
  }

  const derivedDependencies = derivedVariableIds.has(normalized) ? DERIVED_VARIABLE_DEPENDENCIES[normalized] : undefined;
  if (derivedDependencies) {
    return derivedDependencies.some((dependency) => dependsOnAssumedAbsent(dependency, assumedAbsent, derivedVariableIds, visited));
  }
  return assumedAbsent.has(normalized);
}

export function getFinancialIndicatorName(id: IndicatorId): string {
  return DEFINITIONS[id].name;
}

export function getFinancialVariableName(id: string): string {
  return FINANCIAL_VARIABLE_LABELS[id] ?? id;
}

export function isFinancialVariableAffectedByAssumptions(id: string, period: FinancialPeriod): boolean {
  return dependsOnAssumedAbsent(
    id,
    new Set(period.structurallyAbsentVariables ?? []),
    new Set(period.derivedVariableIds ?? []),
  );
}

export function getReadableFinancialFormula(id: IndicatorId): string {
  return DEFINITIONS[id].formula.replace(
    /\b(V\d{3})(_N-1|_N)?\b|\b(IND\d{3})\b/g,
    (_match, variableId: string | undefined, periodSuffix: string | undefined, indicatorId: string | undefined) => {
      if (indicatorId) return DEFINITIONS[indicatorId as IndicatorId]?.name ?? indicatorId;
      const label = FINANCIAL_VARIABLE_LABELS[variableId ?? ""] ?? variableId ?? _match;
      if (periodSuffix === "_N-1") return label + " (exercice précédent)";
      if (periodSuffix === "_N") return label + " (exercice courant)";
      return label;
    },
  );
}

function isNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function result(
  id: IndicatorId,
  value: number | null,
  status: FinancialStatus,
  dependencies: string[],
  explanation: string,
  unitOverride?: FinancialUnit,
): FinancialValue {
  return {
    value,
    status,
    unit: unitOverride ?? DEFINITIONS[id].unit,
    formula: DEFINITIONS[id].formula,
    dependencies,
    explanation,
  };
}

function unavailable(id: IndicatorId, dependencies: string[], explanation: string, status: FinancialStatus = "non_calculable"): FinancialValue {
  return result(id, null, status, dependencies, explanation);
}

function get(period: FinancialPeriod, key: string): number | null {
  const value = period.variables[key];
  return isNumber(value) ? value : null;
}

function ratio(
  id: IndicatorId,
  numerator: number | null,
  denominator: number | null,
  dependencies: string[],
  denominatorRule: string,
  options: { absoluteNumerator?: boolean; absoluteDenominator?: boolean } = {},
): FinancialValue {
  if (numerator === null || denominator === null) {
    return unavailable(id, dependencies, "Une ou plusieurs données requises sont absentes ou invalides.");
  }
  const top = options.absoluteNumerator ? Math.abs(numerator) : numerator;
  const bottom = options.absoluteDenominator ? Math.abs(denominator) : denominator;
  if (bottom === 0 || (denominatorRule === "positive" && bottom < 0)) {
    return unavailable(id, dependencies, denominatorRule === "positive"
      ? "Le dénominateur doit être strictement positif selon le référentiel."
      : "Le dénominateur est nul ; le ratio n'est pas calculable.", "non_applicable");
  }
  const value = top / bottom;
  if (!Number.isFinite(value)) return unavailable(id, dependencies, "Le résultat numérique n'est pas fini.");
  return result(id, value * (DEFINITIONS[id].unit === "%" ? 100 : 1), "calcule", dependencies, "Calcul effectué selon la formule du référentiel.");
}

function sumRequired(period: FinancialPeriod, keys: string[]): { value: number | null; assumed: string[] } {
  const absent = new Set(period.structurallyAbsentVariables ?? []);
  let total = 0;
  const assumed: string[] = [];
  for (const key of keys) {
    const value = get(period, key);
    if (absent.has(key)) {
      total += value ?? 0;
      assumed.push(key);
    } else if (value !== null) {
      total += value;
    } else {
      return { value: null, assumed };
    }
  }
  return { value: total, assumed };
}

function sumValues(period: FinancialPeriod, keys: string[]): number | null {
  const values = keys.map((key) => get(period, key));
  return values.every(isNumber) ? values.reduce((sum, value) => sum + value, 0) : null;
}

export function calculateFinancialIndicators(
  current: FinancialPeriod,
  previous?: FinancialPeriod,
): FinancialIndicatorSet {
  const v = current.variables;
  const p = previous?.variables ?? {};
  const ids = Object.keys(DEFINITIONS) as IndicatorId[];
  const out = {} as FinancialIndicatorSet;

  const prior = (key: string) => {
    const value = p[key];
    return isNumber(value) ? value : null;
  };

  const growth = (id: "IND001" | "IND002", key: "V310" | "V321") => {
    const now = get(current, key);
    const before = prior(key);
    if (!previous || before === null || now === null) return unavailable(id, [key + "_N", key + "_N-1"], "Historique N-1 absent ou donnée manquante.");
    if (before <= 0) return unavailable(id, [key + "_N", key + "_N-1"], "La valeur N-1 doit être strictement positive.", "non_applicable");
    const hasValidCurrentPeriod = current.periodType !== undefined && Number.isInteger(current.durationMonths)
      && current.durationMonths! > 0 && current.durationMonths! <= 12;
    const hasValidPreviousPeriod = previous.periodType !== undefined && Number.isInteger(previous.durationMonths)
      && previous.durationMonths! > 0 && previous.durationMonths! <= 12;
    if (!hasValidCurrentPeriod || !hasValidPreviousPeriod
      || current.periodType !== previous.periodType || current.durationMonths !== previous.durationMonths) {
      return unavailable(id, [key + "_N", key + "_N-1"], "Les périodes N et N-1 ne couvrent pas une durée et un type de balance comparables ; croissance désactivée.", "non_applicable");
    }
    return result(id, ((now - before) / before) * 100, "calcule", [key + "_N", key + "_N-1"], "Variation relative calculée entre deux périodes de même nature et de même durée.");
  };

  out.IND001 = growth("IND001", "V310");
  out.IND002 = growth("IND002", "V321");
  out.IND003 = ratio("IND003", get(current, "V304"), get(current, "V301"), ["V304", "V301"], "positive");
  out.IND004 = ratio("IND004", get(current, "V321"), get(current, "V310"), ["V321", "V310"], "positive");
  out.IND005 = ratio("IND005", get(current, "V323"), get(current, "V310"), ["V323", "V310"], "positive");
  out.IND006 = ratio("IND006", get(current, "V327"), get(current, "V310"), ["V327", "V310"], "positive");
  out.IND007 = ratio("IND007", get(current, "V322"), get(current, "V321"), ["V322", "V321"], "positive");
  out.IND008 = ratio("IND008", get(current, "V342"), get(current, "V310"), ["V342", "V310"], "positive");
  out.IND009 = ratio("IND009", get(current, "V339"), get(current, "V342"), ["V339", "V342"], "nonzero", { absoluteNumerator: true, absoluteDenominator: true });
  if (out.IND009.value !== null && Number(out.IND009.value) > 100) {
    out.IND009 = { ...out.IND009, explanation: "Ratio supérieur à 100 % : le résultat HAO dépasse le résultat net en valeur absolue. Il existe un effet de compensation entre le résultat des activités ordinaires et le résultat HAO ; ce ratio ne doit pas être lu comme une part ordinaire d’un tout." };
  }
  // ROE : capitaux propres moyens lorsque N-1 annuel comparable est disponible, sinon capitaux propres de clôture N (à vérifier). ROA : actif total de clôture.
  const currentEquity = get(current, "V210");
  const hasComparablePriorYear = !!previous && current.periodType === "annuelle" && previous.periodType === "annuelle"
    && current.durationMonths === 12 && previous.durationMonths === 12;
  const previousEquity = hasComparablePriorYear ? get(previous!, "V210") : null;
  const useAverageEquity = currentEquity !== null && previousEquity !== null;
  const roeEquityBase = useAverageEquity ? (currentEquity + previousEquity!) / 2 : currentEquity;
  out.IND010 = ratio(
    "IND010",
    get(current, "V342"),
    roeEquityBase,
    useAverageEquity ? ["V342", "V210", "V210_N-1"] : ["V342", "V210"],
    "positive",
  );
  if (hasComparablePriorYear && !useAverageEquity && out.IND010.value !== null) {
    out.IND010 = {
      ...out.IND010,
      status: "a_verifier",
      explanation: "Capitaux propres N-1 indisponibles : le ROE utilise provisoirement les capitaux propres de clôture N. Vérifiez la donnée comparative.",
    };
  }
  if (current.periodType === "periodique" && current.durationMonths !== 12 && out.IND010.value !== null) {
    out.IND010 = {
      ...out.IND010,
      status: "a_verifier",
      explanation: out.IND010.explanation + " Ratio calculé sur le résultat net de la période et les capitaux propres de clôture : taux périodique non annualisé, à ne pas comparer directement à un ROE annuel.",
    };
  }
  out.IND011 = ratio("IND011", get(current, "V327"), get(current, "V123"), ["V327", "V123"], "positive");
  if (current.periodType === "periodique" && current.durationMonths !== 12 && out.IND011.value !== null) {
    out.IND011 = {
      ...out.IND011,
      status: "a_verifier",
      explanation: out.IND011.explanation + " Ratio calculé sur le résultat d'exploitation de la période et l'actif de clôture : taux périodique non annualisé, à ne pas comparer directement à un ROA annuel.",
    };
  }
  out.IND012 = ratio("IND012", get(current, "V210"), get(current, "V226"), ["V210", "V226"], "positive");

  const frngDeps = ["V215", "V109"];
  const frng = get(current, "V215") !== null && get(current, "V109") !== null
    ? result("IND013", get(current, "V215")! - get(current, "V109")!, "calcule", frngDeps, "Ressources stables moins emplois stables.")
    : unavailable("IND013", frngDeps, "V215 ou V109 manquant.");
  out.IND013 = frng;

  const operatingAssets = sumRequired(current, ["V111", "V112", "V113", "V114", "V115", "V116"]);
  const operatingLiabilities = sumRequired(current, ["V217", "V218", "V219", "V220", "V228"]);
  if (operatingAssets.value === null || operatingLiabilities.value === null) {
    out.IND014 = unavailable("IND014", ["V111", "V112", "V113", "V114", "V115", "V116", "V217", "V218", "V219", "V220", "V228"], "Le BFR d'exploitation exige tous les postes détaillés ; un poste absent doit être déclaré structurellement absent pour être assimilé à zéro.");
  } else {
    const assumed = [...operatingAssets.assumed, ...operatingLiabilities.assumed];
    out.IND014 = result("IND014", operatingAssets.value - operatingLiabilities.value, assumed.length ? "a_verifier" : "calcule", ["V111", "V112", "V113", "V114", "V115", "V116", "V217", "V218", "V219", "V220"], assumed.length ? `Postes explicitement déclarés absents traités à zéro : ${assumed.join(", ")}.` : "BFR d'exploitation calculé à partir des postes détaillés.");
  }

  const nonOperatingLiabilities = sumRequired(current, ["V216", "V227"]);
  const bfrHao = get(current, "V110") !== null && nonOperatingLiabilities.value !== null
    ? result(
        "IND015",
        get(current, "V110")! - nonOperatingLiabilities.value,
        nonOperatingLiabilities.assumed.length ? "a_verifier" : "calcule",
        ["V110", "V216", "V227"],
        "Actif circulant HAO diminué des dettes circulantes HAO et des provisions financières à court terme." +
          (nonOperatingLiabilities.assumed.length ? " Postes explicitement déclarés absents traités à zéro : " + nonOperatingLiabilities.assumed.join(", ") + "." : ""),
      )
    : unavailable("IND015", ["V110", "V216", "V227"], "V110 ou les dettes circulantes hors exploitation sont manquants.");
  out.IND015 = bfrHao;

  out.IND016 = out.IND014.value !== null && out.IND015.value !== null
    ? result("IND016", Number(out.IND014.value) + Number(out.IND015.value), out.IND014.status === "a_verifier" || out.IND015.status === "a_verifier" ? "a_verifier" : "calcule", ["IND014", "IND015"], "BFR global calculé par addition indépendante du BFR d'exploitation et du BFR HAO.")
    : unavailable("IND016", ["IND014", "IND015"], "Les deux composantes indépendantes du BFR global doivent être calculables.");

  // La trésorerie nette doit être cohérente selon les deux lectures SYSCOHADA :
  // trésorerie-actif − trésorerie-passif = FRNG − BFR global.
  // Si une des composantes fonctionnelles manque, ne pas publier une TN isolée
  // qui pourrait contredire le FRNG/BFR affiché dans les autres écrans.
  const cashAssets = get(current, "V121");
  const cashLiabilities = get(current, "V224");
  const directTreasury = cashAssets !== null && cashLiabilities !== null
    ? cashAssets - cashLiabilities
    : null;
  const functionalTreasury = out.IND013.value !== null && out.IND016.value !== null
    ? Number(out.IND013.value) - Number(out.IND016.value)
    : null;
  if (directTreasury === null || functionalTreasury === null) {
    out.IND017 = unavailable(
      "IND017",
      ["V121", "V224", "IND013", "IND016"],
      "La trésorerie nette exige la trésorerie actif/passif ainsi qu'un FRNG et un BFR global calculables.",
    );
  } else {
    const reconciliationGap = directTreasury - functionalTreasury;
    const tolerance = Math.max(1, Math.max(Math.abs(directTreasury), Math.abs(functionalTreasury)) * 0.000001);
    out.IND017 = Math.abs(reconciliationGap) <= tolerance
      ? result("IND017", functionalTreasury, out.IND013.status === "a_verifier" || out.IND016.status === "a_verifier" ? "a_verifier" : "calcule",
          ["V121", "V224", "IND013", "IND016"],
          "Trésorerie nette réconciliée : trésorerie-actif − trésorerie-passif = FRNG − BFR global.")
      : {
          ...unavailable("IND017", ["V121", "V224", "IND013", "IND016"],
            "Écart de réconciliation entre trésorerie directe et équilibre fonctionnel : " +
            reconciliationGap.toLocaleString("fr-FR") + " FCFA. Vérifier les classements et soldes des postes de bilan."),
          status: "a_verifier",
        };
  }

  const shortLiabilities = get(current, "V221") !== null && get(current, "V224") !== null ? get(current, "V221")! + get(current, "V224")! : null;
  const currentAssets = get(current, "V117") !== null && get(current, "V121") !== null ? get(current, "V117")! + get(current, "V121")! : null;
  out.IND018 = ratio("IND018", currentAssets, shortLiabilities, ["V117", "V121", "V221", "V224"], "positive");
  const quickAssets = ["V117", "V111", "V112", "V113", "V121"].every((key) => get(current, key) !== null)
    ? get(current, "V117")! - get(current, "V111")! - get(current, "V112")! - get(current, "V113")! + get(current, "V121")!
    : null;
  out.IND019 = ratio("IND019", quickAssets, shortLiabilities, ["V117", "V111", "V112", "V113", "V121", "V221", "V224"], "positive");
  out.IND020 = ratio("IND020", get(current, "V121"), shortLiabilities, ["V121", "V221", "V224"], "positive");
  out.IND021 = ratio("IND021", get(current, "V214"), get(current, "V210"), ["V214", "V210"], "positive");
  const hasValidDuration = Number.isInteger(current.durationMonths)
    && current.durationMonths! > 0
    && current.durationMonths! <= 12;
  const annualizedCaf = hasValidDuration && get(current, "V401") !== null
    ? get(current, "V401")! * 12 / current.durationMonths!
    : null;
  out.IND022 = hasValidDuration
    ? ratio("IND022", get(current, "V214"), annualizedCaf, ["V214", "V401"], "positive")
    : unavailable("IND022", ["V214", "V401"], "La durée doit être un nombre entier de mois compris entre 1 et 12 pour annualiser la capacité d'autofinancement.");
  if (hasValidDuration && current.durationMonths! < 12 && out.IND022.value !== null) {
    out.IND022 = {
      ...out.IND022,
      status: "a_verifier",
      explanation: "Capacité de remboursement annualisée à partir de la CAF observée sur " + current.durationMonths + " mois. Cette extrapolation suppose un rythme de CAF stable ; elle ne constitue pas une CAF annuelle constatée.",
    };
  }

  const periodDays = hasValidDuration
    ? current.durationMonths! * 30
    : null;
  // Rotation des stocks : coût des stocks consommés, variations comprises.
  const consumedPurchases = sumRequired(current, ["V302", "V303", "V312", "V313", "V314", "V315"]);
  // Délai fournisseurs : achats et services facturés, hors variations de stocks.
  const supplierPurchases = sumRequired(current, ["V302", "V312", "V314", "V316", "V317"]);
  const stockVariableIds = ["V111", "V112", "V113"];
  const stocks = sumRequired(current, stockVariableIds);
  const openingPeriod: FinancialPeriod | null = current.openingBalancesComplete && current.openingVariables
    ? { variables: current.openingVariables, structurallyAbsentVariables: current.structurallyAbsentVariables }
    : null;
  const openingStocks = openingPeriod ? sumRequired(openingPeriod, stockVariableIds) : null;
  const hasAverageStocks = openingStocks !== null && openingStocks.value !== null;
  const stockBase = stocks.value !== null
    ? hasAverageStocks ? (stocks.value + openingStocks.value!) / 2 : stocks.value
    : null;
  const stockAssumptions = [...new Set([...stocks.assumed, ...(openingStocks?.assumed ?? [])])];
  const negativeStockCategories = stockVariableIds.filter((id) => {
    const closingValue = get(current, id);
    const openingValue = openingPeriod ? get(openingPeriod, id) : null;
    return (closingValue !== null && closingValue < 0) || (openingValue !== null && openingValue < 0);
  });
  if (negativeStockCategories.length > 0) {
    const labels = negativeStockCategories.map(getFinancialVariableName).join(", ");
    out.IND023 = unavailable("IND023", stockVariableIds.concat(["V302", "V303", "V312", "V313", "V314", "V315"]), "Solde créditeur anormal détecté à l'ouverture ou à la clôture sur : " + labels + ". La durée de stockage n’est pas calculable tant que le stock n’est pas corrigé.");
  } else if (current.serviceBusinessWithoutStock && stocks.value === 0) {
    out.IND023 = unavailable("IND023", stockVariableIds.concat(["V302", "V303", "V312", "V313", "V314", "V315"]), "Activité déclarée comme service sans stock significatif.", "non_pertinent");
  } else if (consumedPurchases.value === null || stockBase === null) {
    out.IND023 = unavailable("IND023", ["V111", "V112", "V113", "V302", "V303", "V312", "V313", "V314", "V315"], "Stocks ou achats consommés manquants.");
  } else if (periodDays === null) {
    out.IND023 = unavailable("IND023", ["V111", "V112", "V113", "V302", "V303", "V312", "V313", "V314", "V315"], "La durée couverte par les mouvements est nécessaire pour calculer le délai de stockage.");
  } else if (consumedPurchases.value <= 0) {
    out.IND023 = unavailable("IND023", ["V111", "V112", "V113", "V302", "V303", "V312", "V313", "V314", "V315"], "Achats consommés nuls ou négatifs.", "non_applicable");
  } else {
    const hasFinishedGoodsStock = (get(current, "V113") ?? 0) > 0;
    const stockNeedsReview = !hasAverageStocks || stockAssumptions.length > 0 || hasFinishedGoodsStock;
    out.IND023 = result(
      "IND023",
      (stockBase / consumedPurchases.value) * periodDays,
      stockNeedsReview ? "a_verifier" : "calcule",
      ["V111", "V112", "V113", "V302", "V303", "V312", "V313", "V314", "V315"],
      (hasAverageStocks
        ? "Stock moyen entre ouverture et clôture"
        : "Stock de clôture faute de soldes d'ouverture complets") +
        " rapporté aux achats consommés sur " + periodDays + " jours." +
        (hasFinishedGoodsStock
          ? " Des produits finis ou en-cours (V113) sont présents : leur coût de production n'est pas isolé dans les achats consommés de la balance. Le ratio global est indicatif et doit être vérifié."
          : "") +
        (stockAssumptions.length ? " Postes déclarés absents traités à zéro : " + stockAssumptions.join(", ") + "." : ""),
    );
  }
  const closingClients = get(current, "V115");
  const closingCustomerAdvances = get(current, "V217");
  const hasAbnormalClientBalance = closingClients !== null && closingClients < 0;
  const closingNetClients = closingClients !== null && closingCustomerAdvances !== null
    ? closingClients - closingCustomerAdvances
    : null;
  const openingClients = current.openingBalancesComplete ? current.openingVariables?.V115 : null;
  const openingCustomerAdvances = current.openingBalancesComplete ? current.openingVariables?.V217 : null;
  const hasOpeningClientNet = isNumber(openingClients) && isNumber(openingCustomerAdvances);
  const averageNetClients = closingNetClients === null
    ? null
    : isNumber(openingClients) && isNumber(openingCustomerAdvances)
      ? (openingClients - openingCustomerAdvances + closingNetClients) / 2
      : closingNetClients;
  const closingSuppliers = get(current, "V218");
  const closingSupplierAdvances = get(current, "V114");
  const hasAbnormalSupplierBalance = closingSuppliers !== null && closingSuppliers < 0;
  const closingNetSuppliers = closingSuppliers !== null && closingSupplierAdvances !== null
    ? closingSuppliers - closingSupplierAdvances
    : null;
  const openingSuppliers = current.openingBalancesComplete ? current.openingVariables?.V218 : null;
  const openingSupplierAdvances = current.openingBalancesComplete ? current.openingVariables?.V114 : null;
  const hasOpeningSupplierNet = isNumber(openingSuppliers) && isNumber(openingSupplierAdvances);
  const averageNetSuppliers = closingNetSuppliers === null
    ? null
    : isNumber(openingSuppliers) && isNumber(openingSupplierAdvances)
      ? (openingSuppliers - openingSupplierAdvances + closingNetSuppliers) / 2
      : closingNetSuppliers;
  const clientDependencies = ["V115", "V217", "V310"];
  const supplierDependencies = ["V218", "V114", "V302", "V312", "V314", "V316", "V317"];
  out.IND024 = periodDays === null
    ? unavailable("IND024", clientDependencies, "La durée couverte par le chiffre d'affaires est nécessaire pour calculer le délai clients.")
    : hasAbnormalClientBalance
      ? unavailable("IND024", clientDependencies, "Solde créditeur anormal sur les créances clients : reclasser le poste avant de calculer le délai.", "non_applicable")
      : closingNetClients === null || averageNetClients === null || get(current, "V310") === null
      ? unavailable("IND024", clientDependencies, "Créances clients, avances reçues ou chiffre d'affaires manquants.")
      : averageNetClients <= 0
        ? unavailable("IND024", clientDependencies, "L'encours client net moyen est nul ou négatif après déduction des avances reçues.", "non_applicable")
        : get(current, "V310")! <= 0
          ? unavailable("IND024", clientDependencies, "Chiffre d'affaires nul ou négatif.", "non_applicable")
          : result(
              "IND024",
              (averageNetClients / get(current, "V310")!) * periodDays,
              "a_verifier",
              clientDependencies,
              (hasOpeningClientNet
                ? "Délai calculé sur l'encours client net moyen (créances clients moins avances reçues), ouverture et clôture."
                : "Délai calculé sur l'encours client net de clôture faute de soldes d'ouverture complets.") +
                " Le chiffre d'affaires disponible est HT ; le ratio définitif exige un chiffre d'affaires TTC comparable.",
            );

  out.IND025 = periodDays === null
    ? unavailable("IND025", supplierDependencies, "La durée couverte par les achats est nécessaire pour calculer le délai fournisseurs.")
    : hasAbnormalSupplierBalance
      ? unavailable("IND025", supplierDependencies, "Solde débiteur anormal sur les dettes fournisseurs : reclasser le poste avant de calculer le délai.", "non_applicable")
      : closingNetSuppliers === null || averageNetSuppliers === null || supplierPurchases.value === null
      ? unavailable("IND025", supplierDependencies, "Dettes fournisseurs, avances versées ou achats et services manquants.")
      : averageNetSuppliers <= 0
        ? unavailable("IND025", supplierDependencies, "L'encours fournisseur net moyen est nul ou négatif après déduction des avances versées.", "non_applicable")
        : supplierPurchases.value <= 0
          ? unavailable("IND025", supplierDependencies, "Achats et services nuls ou négatifs.", "non_applicable")
          : result(
              "IND025",
              (averageNetSuppliers / supplierPurchases.value) * periodDays,
              "a_verifier",
              supplierDependencies,
              (hasOpeningSupplierNet
                ? "Délai calculé sur l'encours fournisseur net moyen (dettes fournisseurs moins avances versées), ouverture et clôture."
                : "Délai calculé sur l'encours fournisseur net de clôture faute de soldes d'ouverture complets.") +
                " Les achats et services disponibles sont HT ; le ratio définitif exige des achats et services TTC comparables.",
            );

  if (out.IND023.status === "non_pertinent" && out.IND024.value !== null) {
    out.IND026 = result("IND026", Number(out.IND024.value), "a_verifier", ["IND024"], "Activité sans stock significatif : cycle réduit au seul délai clients.");
  } else {
    const cycleStatus = out.IND023.status === "a_verifier" || out.IND024.status === "a_verifier" ? "a_verifier" : "calcule";
    out.IND026 = out.IND023.value !== null && out.IND024.value !== null
      ? result("IND026", Number(out.IND023.value) + Number(out.IND024.value), cycleStatus, ["IND023", "IND024"], "Somme de la rotation des stocks et du délai clients ; le statut reprend les réserves des composantes.")
      : unavailable("IND026", ["IND023", "IND024"], "IND023 et IND024 doivent être calculables.");
  }
  const cashCycleStatus = out.IND026.status === "a_verifier" || out.IND025.status === "a_verifier" ? "a_verifier" : "calcule";
  out.IND027 = out.IND026.value !== null && out.IND025.value !== null
    ? result("IND027", Number(out.IND026.value) - Number(out.IND025.value), cashCycleStatus, ["IND026", "IND025"], "Cycle d'exploitation diminué du délai fournisseurs ; le statut reprend les réserves des composantes.")
    : unavailable("IND027", ["IND026", "IND025"], "IND026 et IND025 doivent être calculables.");

  if (!current.tftProvided) {
    out.IND028 = unavailable("IND028", ["V403", "V342"], "TFT non fourni : cet indicateur n'est jamais estimé indirectement.");
    out.IND029 = unavailable("IND029", ["V403", "V406"], "TFT non fourni : flux de trésorerie disponible non calculable.");
  } else {
    out.IND028 = ratio("IND028", get(current, "V403"), get(current, "V342"), ["V403", "V342"], "nonzero");
    const cfo = get(current, "V403");
    const cfi = get(current, "V406");
    out.IND029 = cfo !== null && cfi !== null
      ? result("IND029", cfo + cfi, "calcule", ["V403", "V406"], "Flux opérationnel plus flux d'investissement.")
      : unavailable("IND029", ["V403", "V406"], "V403 ou V406 manquant malgré le TFT déclaré fourni.");
  }
  out.IND030 = ratio("IND030", get(current, "V401"), get(current, "V310"), ["V401", "V310"], "positive");

  const currentAssumedAbsent = new Set(current.structurallyAbsentVariables ?? []);
  const previousAssumedAbsent = new Set(previous?.structurallyAbsentVariables ?? []);
  const currentDerivedVariables = new Set(current.derivedVariableIds ?? []);
  const previousDerivedVariables = new Set(previous?.derivedVariableIds ?? []);
  for (const id of Object.keys(out) as IndicatorId[]) {
    const item = out[id];
    if (item.status !== "calcule") continue;
    const affectedByAssumption = item.dependencies.some((dependency) =>
      dependsOnAssumedAbsent(
        dependency,
        dependency.endsWith("_N-1") ? previousAssumedAbsent : currentAssumedAbsent,
        dependency.endsWith("_N-1") ? previousDerivedVariables : currentDerivedVariables,
      ),
    );
    if (affectedByAssumption) {
      out[id] = {
        ...item,
        status: "a_verifier",
        explanation: item.explanation + " Un poste déclaré absent intervient dans la chaîne de calcul de cet indicateur ; vérifier cette hypothèse.",
      };
    }
  }

  const flagReview = (ids: IndicatorId[], reason: string) => {
    for (const id of ids) {
      const item = out[id];
      if (item.value === null) continue;
      out[id] = {
        ...item,
        status: "a_verifier",
        explanation: `${item.explanation} ${reason}`,
      };
    }
  };
  if (negativeStockCategories.length > 0) {
    flagReview(
      ["IND014", "IND016", "IND018", "IND019"],
      "Un solde de stock créditeur anormal intervient dans cet indicateur ; interprétation à suspendre jusqu'à correction.",
    );
  }
  const abnormalTreasurySign = (get(current, "V120") !== null && get(current, "V120")! < 0)
    || (get(current, "V223") !== null && get(current, "V223")! < 0);
  if (abnormalTreasurySign) {
    flagReview(
      ["IND017", "IND018", "IND019", "IND020"],
      "Un solde de trésorerie présente un sens comptable anormal ; vérifier les affectations avant interprétation.",
    );
  }

  return out;
}

export interface HorizontalAnalysis {
  absolute: FinancialValue;
  relative: FinancialValue;
}

export function calculateHorizontalAnalysis(current: number | null | undefined, previous: number | null | undefined): HorizontalAnalysis {
  const validCurrent = isNumber(current) ? current : null;
  const validPrevious = isNumber(previous) ? previous : null;
  if (validCurrent === null || validPrevious === null) {
    const status: FinancialStatus = validCurrent === null ? "non_calculable" : "non_applicable";
    const explanation = validCurrent === null ? "Valeur courante absente ou invalide." : "Un seul exercice disponible : l’analyse horizontale N/N-1 n’est pas applicable.";
    return {
      absolute: { value: null, status, unit: "FCFA", formula: "X_N − X_N-1", dependencies: ["X_N", "X_N-1"], explanation },
      relative: { value: null, status, unit: "%", formula: "(X_N − X_N-1) / X_N-1", dependencies: ["X_N", "X_N-1"], explanation },
    };
  }
  const absolute = validCurrent - validPrevious;
  return {
    absolute: { value: absolute, status: "calcule", unit: "FCFA", formula: "X_N − X_N-1", dependencies: ["X_N", "X_N-1"], explanation: "Variation absolue." },
    relative: validPrevious === 0
      ? { value: null, status: "non_calculable", unit: "%", formula: "(X_N − X_N-1) / X_N-1", dependencies: ["X_N", "X_N-1"], explanation: "Variation relative non définie lorsque N-1 est nul ; la variation absolue reste disponible." }
      : { value: (absolute / validPrevious) * 100, status: "calcule", unit: "%", formula: "(X_N − X_N-1) / X_N-1", dependencies: ["X_N", "X_N-1"], explanation: "Variation relative." },
  };
}

export function calculateVerticalAnalysis(value: number | null | undefined, total: number | null | undefined): FinancialValue {
  if (!isNumber(value) || !isNumber(total)) {
    return { value: null, status: "non_calculable", unit: "%", formula: "X / T", dependencies: ["X", "T"], explanation: "Poste ou total de référence absent." };
  }
  if (total <= 0) {
    return { value: null, status: "non_calculable", unit: "%", formula: "X / T", dependencies: ["X", "T"], explanation: "Le total de référence doit être strictement positif." };
  }
  return { value: (value / total) * 100, status: "calcule", unit: "%", formula: "X / T", dependencies: ["X", "T"], explanation: "Poids du poste dans le total de référence." };
}

export function calculateDynamicAnalysis(
  oldest: number | null | undefined,
  previous: number | null | undefined,
  current: number | null | undefined,
): FinancialValue {
  if (!isNumber(oldest) || !isNumber(previous) || !isNumber(current)) {
    return { value: null, status: "non_calculable", unit: "qualification", formula: "Comparaison des variations N-2→N-1 et N-1→N", dependencies: ["X_N-2", "X_N-1", "X_N"], explanation: "Trois exercices sont nécessaires." };
  }
  const first = oldest === 0 ? null : (previous - oldest) / oldest;
  const second = previous === 0 ? null : (current - previous) / previous;
  if (first === null || second === null) {
    return { value: null, status: "non_calculable", unit: "qualification", formula: "Comparaison des variations N-2→N-1 et N-1→N", dependencies: ["X_N-2", "X_N-1", "X_N"], explanation: "Une base de comparaison est nulle ; les variations relatives successives ne sont pas calculables." };
  }
  if (first === 0 || second === 0) {
    return { value: "stabilisation", status: "calcule", unit: "qualification", formula: "Comparaison des variations N-2→N-1 et N-1→N", dependencies: ["X_N-2", "X_N-1", "X_N"], explanation: "Au moins une variation successive est nulle." };
  }
  const value = Math.sign(first) !== Math.sign(second)
    ? "inversion"
    : Math.abs(second) > Math.abs(first)
      ? "accélération"
      : Math.abs(second) < Math.abs(first)
        ? "ralentissement"
        : "stabilité du rythme";
  return { value, status: "calcule", unit: "qualification", formula: "Comparaison des variations N-2→N-1 et N-1→N", dependencies: ["X_N-2", "X_N-1", "X_N"], explanation: "Qualification de la trajectoire selon les deux variations successives." };
}


export interface ExtendedFinancialAnalysis {
  IND031: HorizontalAnalysis;
  IND032: FinancialValue;
  IND033: FinancialValue;
}

export function calculateExtendedFinancialAnalysis(
  variableId: string,
  current: number | null | undefined,
  previous: number | null | undefined,
  oldest: number | null | undefined,
  totalReference: number | null | undefined,
): ExtendedFinancialAnalysis {
  const horizontal = calculateHorizontalAnalysis(current, previous);
  const absoluteFormula = variableId + "_N − " + variableId + "_N-1";
  const relativeFormula = "(" + variableId + "_N − " + variableId + "_N-1) / " + variableId + "_N-1";
  horizontal.absolute = { ...horizontal.absolute, formula: absoluteFormula, dependencies: [variableId + "_N", variableId + "_N-1"] };
  horizontal.relative = { ...horizontal.relative, formula: relativeFormula, dependencies: [variableId + "_N", variableId + "_N-1"] };
  const vertical = calculateVerticalAnalysis(current, totalReference);
  vertical.formula = variableId + " / T";
  vertical.dependencies = [variableId, "T"];
  const dynamic = calculateDynamicAnalysis(oldest, previous, current);
  dynamic.formula = "Comparaison des variations successives de " + variableId;
  dynamic.dependencies = [variableId + "_N-2", variableId + "_N-1", variableId + "_N"];
  return { IND031: horizontal, IND032: vertical, IND033: dynamic };
}
