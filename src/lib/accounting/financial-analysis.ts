/**
 * Moteur de calcul financier FISFIN V1.
 *
 * Les calculs ne remplacent jamais une donnée absente par zéro.
 * Les formules ci-dessous sont limitées aux identités documentées du référentiel :
 * FRNG = V215 - V109 ; trésorerie nette = V121 - V224.
 * Le BFR direct doit provenir de ses postes détaillés ; la réconciliation FRNG = BFR + TN
 * n'est contrôlée que si ce BFR indépendant est fourni.
 */

export type CalculationStatus =
  | "calcule"
  | "non_calculable"
  | "a_verifier"
  | "non_applicable"
  | "bloque";

export interface FinancialValue {
  value: number | null;
  status: CalculationStatus;
  unit: "FCFA" | "ratio" | "pourcentage";
  formula: string;
  dependencies: string[];
  explanation?: string;
}

export type FinancialVariableSet = Record<string, number | null | undefined>;

export interface StructuralAnalysis {
  frng: FinancialValue;
  netCash: FinancialValue;
  bfrReconciliation: FinancialValue;
  consistency: {
    status: "coherent" | "ecart" | "non_verifiable";
    difference: number | null;
    tolerance: number;
    message: string;
  };
}

const DEFAULT_TOLERANCE = 1;

function numeric(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function calculated(value: number, formula: string, dependencies: string[], unit: FinancialValue["unit"] = "FCFA"): FinancialValue {
  return { value, status: "calcule", unit, formula, dependencies };
}

function unavailable(formula: string, dependencies: string[], explanation: string): FinancialValue {
  return { value: null, status: "non_calculable", unit: "FCFA", formula, dependencies, explanation };
}

/** Calcule FRNG et trésorerie nette à partir des variables normalisées du référentiel. */
export function calculateStructuralAnalysis(
  variables: FinancialVariableSet,
  independentBfr?: number | null,
  tolerance = DEFAULT_TOLERANCE,
): StructuralAnalysis {
  const stableResources = variables.V215;
  const stableUses = variables.V109;
  const cashAssets = variables.V121;
  const cashLiabilities = variables.V224;

  const frng = numeric(stableResources) && numeric(stableUses)
    ? calculated(stableResources - stableUses, "V215 - V109", ["V215", "V109"])
    : unavailable("V215 - V109", ["V215", "V109"], "Ressources stables (V215) ou emplois stables (V109) manquants ou invalides.");

  const netCash = numeric(cashAssets) && numeric(cashLiabilities)
    ? calculated(cashAssets - cashLiabilities, "V121 - V224", ["V121", "V224"])
    : unavailable("V121 - V224", ["V121", "V224"], "Trésorerie-actif (V121) ou trésorerie-passif (V224) manquante ou invalide.");

  let bfrReconciliation: FinancialValue;
  let consistency: StructuralAnalysis["consistency"];

  if (!numeric(independentBfr)) {
    bfrReconciliation = {
      value: null,
      status: "non_calculable",
      unit: "FCFA",
      formula: "BFR indépendant = FRNG - TN (contrôle croisé uniquement)",
      dependencies: ["FRNG", "TN", "BFR détaillé"],
      explanation: "Le BFR n'est pas reconstitué à partir de cette identité. Fournissez le BFR calculé séparément depuis les postes détaillés du bilan.",
    };
    consistency = {
      status: "non_verifiable",
      difference: null,
      tolerance,
      message: "Contrôle croisé non exécuté : le BFR indépendant n'est pas disponible.",
    };
  } else if (frng.value === null || netCash.value === null) {
    bfrReconciliation = unavailable(
      "FRNG - TN - BFR indépendant",
      ["FRNG", "TN", "BFR détaillé"],
      "Impossible de contrôler l'identité sans FRNG et trésorerie nette calculables.",
    );
    consistency = {
      status: "non_verifiable",
      difference: null,
      tolerance,
      message: "Contrôle croisé non vérifiable : une composante du FRNG ou de la trésorerie nette manque.",
    };
  } else {
    const difference = frng.value - (independentBfr + netCash.value);
    const coherent = Math.abs(difference) <= tolerance;
    bfrReconciliation = {
      value: difference,
      status: coherent ? "calcule" : "a_verifier",
      unit: "FCFA",
      formula: "FRNG - (BFR indépendant + TN)",
      dependencies: ["FRNG", "BFR détaillé", "TN"],
      explanation: coherent
        ? "L'identité de contrôle est respectée dans la tolérance définie."
        : "Écart détecté : vérifier les postes, les signes, le périmètre et la période avant toute interprétation.",
    };
    consistency = {
      status: coherent ? "coherent" : "ecart",
      difference,
      tolerance,
      message: coherent
        ? "FRNG = BFR + trésorerie nette, dans la tolérance admise."
        : "L'identité FRNG = BFR + trésorerie nette n'est pas respectée.",
    };
  }

  return { frng, netCash, bfrReconciliation, consistency };
}

/** Divise deux valeurs uniquement si elles sont présentes et le dénominateur non nul. */
export function calculateRatio(
  numerator: number | null | undefined,
  denominator: number | null | undefined,
  formula: string,
  dependencies: string[],
  unit: FinancialValue["unit"] = "ratio",
): FinancialValue {
  if (!numeric(numerator) || !numeric(denominator)) {
    return {
      value: null,
      status: "non_calculable",
      unit,
      formula,
      dependencies,
      explanation: "Une ou plusieurs données nécessaires sont absentes ou invalides.",
    };
  }
  if (denominator === 0) {
    return {
      value: null,
      status: "non_applicable",
      unit,
      formula,
      dependencies,
      explanation: "Le dénominateur est nul ; le ratio n'est pas défini.",
    };
  }
  const value = numerator / denominator;
  if (!Number.isFinite(value)) {
    return {
      value: null,
      status: "non_calculable",
      unit,
      formula,
      dependencies,
      explanation: "Le résultat numérique n'est pas fini.",
    };
  }
  return calculated(value, formula, dependencies, unit);
}

/** Rend un ratio en pourcentage sans arrondi prématuré du calcul source. */
export function asPercentage(value: FinancialValue): FinancialValue {
  if (value.value === null) return { ...value, unit: "pourcentage" };
  return { ...value, value: value.value * 100, unit: "pourcentage", formula: `(${value.formula}) × 100` };
}
