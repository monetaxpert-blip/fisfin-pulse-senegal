import { getFinancialIndicatorName, getFinancialVariableName, isFinancialVariableAffectedByAssumptions, type IndicatorId, type FinancialIndicatorSet, type FinancialPeriod, type FinancialValue } from "./financial-engine";

export type InsightSeverity = "info" | "attention" | "critique";

export interface FinancialDiagnostic {
  id: string;
  name: string;
  severity: InsightSeverity;
  message: string;
  recommendation: string;
  conditions: string[];
}

export interface FinancialAlert {
  id: string;
  sourceType: "Indicateur" | "Diagnostic";
  sourceId: string;
  name: string;
  severity: InsightSeverity;
  message: string;
}

function numeric(value: FinancialValue | undefined): number | null {
  return value?.status === "calcule" && typeof value.value === "number" && Number.isFinite(value.value)
    ? value.value
    : null;
}

function readableReferences(text: string): string {
  const readable = text
    .replace(/\b(IND\d{3})\b/g, (id) => getFinancialIndicatorName(id as IndicatorId))
    .replace(/\b(V\d{3})\b/g, (id) => getFinancialVariableName(id))
    .replace(/\bBFR\b/g, "besoin en fonds de roulement")
    .replace(/\bFRNG\b/g, "fonds de roulement net global")
    .replace(/\bROE\b/g, "rentabilité financière")
    .replace(/\bROA\b/g, "rentabilité économique")
    .replace(/\bEBE\b/g, "excédent brut d'exploitation")
    .replace(/\bHAO\b/g, "hors activités ordinaires")
    .replace(/\bCAF\b/g, "capacité d'autofinancement")
    .replace(/\bCA\b/g, "chiffre d'affaires")
    .replace(/\bTFT\b/g, "tableau des flux de trésorerie");
  return readable ? readable[0]!.toUpperCase() + readable.slice(1) : readable;
}

function variable(period: FinancialPeriod | undefined, id: string): number | null {
  if (!period || isFinancialVariableAffectedByAssumptions(id, period)) return null;
  const value = period.variables[id];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function growth(now: number | null, before: number | null): number | null {
  if (now === null || before === null || before <= 0) return null;
  return ((now - before) / before) * 100;
}

function change(now: number | null, before: number | null): number | null {
  return now === null || before === null ? null : now - before;
}

function diagnostic(
  id: string,
  name: string,
  severity: InsightSeverity,
  message: string,
  recommendation: string,
  conditions: string[],
): FinancialDiagnostic {
  return {
    id,
    name: readableReferences(name),
    severity,
    message: readableReferences(message),
    recommendation: readableReferences(recommendation),
    conditions: conditions.map(readableReferences),
  };
}

/** Les 8 règles de diagnostic du classeur maître, sans déclenchement par défaut si une condition manque. */
export function evaluateFinancialDiagnostics(
  current: FinancialPeriod,
  previous: FinancialPeriod | undefined,
  currentIndicators: FinancialIndicatorSet,
  previousIndicators?: FinancialIndicatorSet,
): FinancialDiagnostic[] {
  if (!previous || !previousIndicators) return [];
  const out: FinancialDiagnostic[] = [];

  const currentCA = numeric(currentIndicators.IND001);
  const priorMargin = numeric(previousIndicators.IND008);
  const currentMargin = numeric(currentIndicators.IND008);
  const currentBfr = numeric(currentIndicators.IND016);
  const priorBfr = numeric(previousIndicators.IND016);
  const currentCash = numeric(currentIndicators.IND017);
  const priorCash = numeric(previousIndicators.IND017);

  const bfrGrowth = growth(currentBfr, priorBfr);
  const marginChange = change(currentMargin, priorMargin);
  const caGrowth = currentCA;
  const cashDown = currentCash !== null && priorCash !== null && currentCash < priorCash;

  // DR001 — croissance non rentable.
  const c1 = caGrowth !== null && caGrowth > 5;
  const c2 = marginChange !== null && marginChange < -1;
  const c3 = bfrGrowth !== null && caGrowth !== null && bfrGrowth - caGrowth > 5;
  const c4 = cashDown;
  if (c1 && c2 && c3 && c4) {
    out.push(diagnostic(
      "DR001",
      "Croissance non rentable",
      currentCash !== null && currentCash < 0 ? "critique" : "attention",
      "La croissance de l'activité mobilise davantage de ressources financières (BFR) sans amélioration de la rentabilité, et cette mobilisation pèse déjà sur la trésorerie.",
      "Examiner en priorité les diagnostics de sur-stockage (DR005) et de dérive du poste clients (DR006). En leur absence, analyser les charges d'exploitation et la politique de prix ; si la trésorerie est négative, traiter le financement du BFR en urgence.",
      ["IND001 > 5 %", "IND008 en baisse de plus de 1 point", "Croissance du BFR global supérieure à celle du CA de plus de 5 points", "IND017 en baisse en valeur absolue"],
    ));
  }

  // DR002 — dégradation structurelle de l'équilibre financier.
  const frng = numeric(currentIndicators.IND013);
  const priorFrng = numeric(previousIndicators.IND013);
  const dr2 = frng !== null && priorFrng !== null && frng < priorFrng
    && currentBfr !== null && priorBfr !== null && currentBfr > priorBfr
    && cashDown;
  if (dr2) {
    out.push(diagnostic(
      "DR002",
      "Dégradation structurelle de l'équilibre financier",
      frng! <= 0 && currentCash! < 0 ? "critique" : "attention",
      "Le financement à long terme se réduit pendant que le besoin d'exploitation augmente ; la trésorerie absorbe mécaniquement l'écart croissant.",
      "Si le FRNG est négatif ou en passe de l'être, examiner la consolidation du financement des investissements (emprunt à long terme ou augmentation de capital) avant toute action portant sur le BFR.",
      ["IND013 en baisse", "IND016 en hausse", "IND017 en baisse"],
    ));
  }

  // DR003 — rentabilité portée par l'effet de levier.
  const roeChange = change(numeric(currentIndicators.IND010), numeric(previousIndicators.IND010));
  const gearing = numeric(currentIndicators.IND021);
  const gearingChange = change(gearing, numeric(previousIndicators.IND021));
  const economicChange = change(numeric(currentIndicators.IND011), numeric(previousIndicators.IND011));
  if (roeChange !== null && roeChange > 0 && gearingChange !== null && gearingChange > 0 && economicChange !== null && economicChange <= 1) {
    out.push(diagnostic(
      "DR003",
      "Rentabilité portée par l'effet de levier",
      gearing !== null && gearing > 100 ? "attention" : "info",
      "Le ROE progresse alors que la rentabilité économique stagne ou recule : la hausse du rendement actionnarial est principalement portée par un recours accru à l'endettement.",
      "Vérifier si le gearing dépasse 100 %. Si oui, croiser avec IND022 (capacité de remboursement) ; sinon, conserver une note de lecture sans action corrective automatique.",
      ["IND010 en hausse", "IND021 en hausse", "Variation d'IND011 inférieure ou égale à +1 point"],
    ));
  }

  // DR004 — EBE stable, résultat d'exploitation en baisse.
  const ebeChange = change(numeric(currentIndicators.IND005), numeric(previousIndicators.IND005));
  const opChange = change(numeric(currentIndicators.IND006), numeric(previousIndicators.IND006));
  if (ebeChange !== null && ebeChange >= -2 && opChange !== null && opChange <= -3) {
    out.push(diagnostic(
      "DR004",
      "EBE stable, résultat d'exploitation en baisse",
      "info",
      "L'EBE reste stable ou s'améliore, mais le résultat d'exploitation se dégrade ; l'écart provient probablement des dotations aux amortissements et provisions.",
      "Vérifier le montant et la nature des dotations (V326) avant toute conclusion. Un investissement récent identifié appelle une note de lecture, pas nécessairement une action corrective.",
      ["IND005 variation supérieure ou égale à −2 points", "IND006 baisse d'au moins 3 points"],
    ));
  }

  // DR005 — sur-stockage.
  const currentStock = ["V111", "V112", "V113"].every((id) => variable(current, id) !== null)
    ? variable(current, "V111")! + variable(current, "V112")! + variable(current, "V113")!
    : null;
  const priorStock = ["V111", "V112", "V113"].every((id) => variable(previous, id) !== null)
    ? variable(previous, "V111")! + variable(previous, "V112")! + variable(previous, "V113")!
    : null;
  const stockGrowth = growth(currentStock, priorStock);
  const stockDaysChange = change(numeric(currentIndicators.IND023), numeric(previousIndicators.IND023));
  if (stockDaysChange !== null && stockDaysChange > 0 && stockGrowth !== null && caGrowth !== null && stockGrowth - caGrowth > 5) {
    out.push(diagnostic(
      "DR005",
      "Sur-stockage",
      "attention",
      "Le stock croît plus vite que l'activité commerciale et met plus de temps à se renouveler : des ressources financières croissantes sont immobilisées en stock.",
      "Examiner la rotation par nature et ancienneté si cette information est disponible, puis réviser le rythme d'approvisionnement au regard de la demande réelle.",
      ["IND023 en hausse", "Croissance du stock supérieure à celle du CA de plus de 5 points"],
    ));
  }

  // DR006 — dérive du poste clients.
  const receivablesGrowth = growth(variable(current, "V115"), variable(previous, "V115"));
  const customerDaysChange = change(numeric(currentIndicators.IND024), numeric(previousIndicators.IND024));
  if (customerDaysChange !== null && customerDaysChange > 0 && receivablesGrowth !== null && caGrowth !== null && receivablesGrowth - caGrowth > 5) {
    out.push(diagnostic(
      "DR006",
      "Dérive du poste clients",
      "attention",
      "Les créances clients croissent plus vite que le chiffre d'affaires et le délai de paiement s'allonge, ce qui accroît le risque d'impayés et de tension de trésorerie.",
      "Revoir le processus de relance et de recouvrement. Si DR001 se déclenche également, traiter conjointement la croissance non rentable et le poste clients.",
      ["IND024 en hausse", "Croissance des créances clients supérieure à celle du CA de plus de 5 points"],
    ));
  }

  // DR007 — dépendance structurelle au découvert.
  const currentOverdraft = variable(current, "V224");
  const priorOverdraft = variable(previous, "V224");
  const currentDependence = currentOverdraft !== null && currentBfr !== null && currentBfr > 0 ? currentOverdraft / currentBfr : null;
  const priorDependence = priorOverdraft !== null && priorBfr !== null && priorBfr > 0 ? priorOverdraft / priorBfr : null;
  if (currentDependence !== null && priorDependence !== null && currentDependence > 0.4 && priorDependence > 0.4) {
    out.push(diagnostic(
      "DR007",
      "Dépendance structurelle au découvert bancaire",
      currentDependence > priorDependence ? "critique" : "attention",
      "Une part significative et récurrente du besoin de financement du cycle d'exploitation est couverte par le découvert bancaire plutôt que par des ressources stables ou une ligne dédiée.",
      "Examiner si DR002 se déclenche également. Négocier une ligne de trésorerie ou un financement du BFR dédié plutôt que de dépendre du découvert par défaut.",
      ["V224 / IND016 > 40 % sur N", "V224 / IND016 > 40 % sur N-1"],
    ));
  }

  // DR008 — risque de continuité d'exploitation.
  const equityRatio = numeric(currentIndicators.IND012);
  const currentNetIncome = variable(current, "V342");
  const priorNetIncome = variable(previous, "V342");
  const hasTwoComparableFiscalYears = current.periodType !== "periodique"
    && previous.periodType !== "periodique"
    && current.durationMonths === 12
    && previous.durationMonths === 12;
  if (hasTwoComparableFiscalYears && equityRatio !== null && equityRatio <= 0 && currentNetIncome !== null && currentNetIncome < 0 && priorNetIncome !== null && priorNetIncome < 0) {
    out.push(diagnostic(
      "DR008",
      "Risque de continuité d'exploitation",
      "critique",
      "Les capitaux propres sont négatifs ou nuls et l'entreprise continue d'enregistrer des pertes : la capacité à poursuivre l'activité doit être examinée sans délai.",
      "Orienter immédiatement l'entreprise vers un expert-comptable ou un avocat pour les implications juridiques OHADA. FISFIN ne remplace pas une analyse juridique.",
      ["IND012 ≤ 0", "V342 négatif sur N et N-1"],
    ));
  }

  return out;
}

const SEVERITY_RANK: Record<InsightSeverity, number> = { info: 1, attention: 2, critique: 3 };

/** Registre AL001–AL029 du référentiel ; en cas de doublon sur une source, seule l'alerte la plus sévère est conservée. */
export function evaluateFinancialAlerts(
  current: FinancialPeriod,
  previous: FinancialPeriod | undefined,
  indicators: FinancialIndicatorSet,
  diagnostics: FinancialDiagnostic[],
): FinancialAlert[] {
  const alerts: FinancialAlert[] = [];
  const add = (id: string, sourceType: FinancialAlert["sourceType"], sourceId: string, name: string, severity: InsightSeverity, message: string) => {
    alerts.push({ id, sourceType, sourceId, name: readableReferences(name), severity, message: readableReferences(message) });
  };
  const val = (id: keyof FinancialIndicatorSet) => numeric(indicators[id]);
  const dr = new Set(diagnostics.map((item) => item.id));
  const v = (id: string) => variable(current, id);
  const pv = (id: string) => variable(previous, id);

  const currentNetIncome = v("V342");
  const previousNetIncome = pv("V342");
  const currentCash = val("IND017");
  const currentFrng = val("IND013");
  const currentGearing = val("IND021");
  const currentAutonomy = val("IND012");
  const currentBfrGlobal = val("IND016");
  const currentBfrHao = val("IND015");
  const currentCurrentRatio = val("IND018");
  const currentRepayment = val("IND022");
  if (val("IND003") !== null && previous && v("V301") !== null && pv("V301") !== null) {
    const previousMargin = pv("V304") !== null && pv("V301")! > 0 ? (pv("V304")! / pv("V301")!) * 100 : null;
    if (previousMargin !== null && val("IND003")! - previousMargin < -3) add("AL001", "Indicateur", "IND003", "Recul de la marge commerciale", "info", "La marge commerciale se dégrade — vérifier la politique tarifaire et les conditions fournisseurs.");
  }
  if (val("IND005") !== null && previous && pv("V310") !== null && v("V310") !== null && pv("V310")! > 0) {
    const previousEbe = pv("V323") !== null ? (pv("V323")! / pv("V310")!) * 100 : null;
    const salesGrowth = growth(v("V310"), pv("V310"));
    if (previousEbe !== null && val("IND005")! - previousEbe < -5 && salesGrowth !== null && salesGrowth >= -5) add("AL002", "Indicateur", "IND005", "Recul de la marge d'EBE", "attention", "La performance opérationnelle se dégrade alors que l'activité se maintient — dérive de charges à identifier.");
  }
  if (v("V327") !== null && v("V323") !== null && v("V327")! < 0 && v("V323")! > 0) add("AL003", "Indicateur", "IND006", "Résultat d'exploitation négatif malgré un EBE positif", "attention", "Le poids des amortissements pèse sur l'exploitation — comparer à la marge d'EBE avant conclusion.");
  if (val("IND007") !== null && val("IND007")! > 75) add("AL004", "Indicateur", "IND007", "Poids du personnel élevé dans la VA", "attention", "La marge de manœuvre financière de l'entreprise est structurellement étroite.");
  if (val("IND008") !== null && previous && pv("V310") !== null && pv("V310")! > 0 && pv("V342") !== null) {
    const priorMargin = (pv("V342")! / pv("V310")!) * 100;
    if (val("IND008")! - priorMargin < -3) add("AL005", "Indicateur", "IND008", "Recul de la marge nette", "attention", "La rentabilité finale se dégrade — décomposer via la cascade SIG.");
  }
  if (currentNetIncome !== null && currentNetIncome < 0 && previousNetIncome !== null && previousNetIncome < 0) add("AL006", "Indicateur", "IND008", "Pertes répétées", "critique", "L'entreprise enregistre des pertes deux exercices consécutifs.");
  if (v("V339") !== null && currentNetIncome !== null && currentNetIncome !== 0 && Math.abs(v("V339")!) / Math.abs(currentNetIncome) > 0.3) add("AL007", "Indicateur", "IND009", "Résultat porté par le HAO", "info", "Le résultat net dépend d'éléments exceptionnels — à ne pas extrapoler tel quel.");
  if (v("V210") !== null && v("V210")! <= 0) add("AL008", "Indicateur", "IND012", "Capitaux propres négatifs ou nuls", "critique", "Signal de structure financière le plus grave au niveau indicateur — continuité d'exploitation en question.");
  if (currentAutonomy !== null && currentAutonomy > 0 && currentAutonomy < 20) add("AL009", "Indicateur", "IND012", "Autonomie financière faible", "attention", "La structure financière est jugée fragile selon la pratique bancaire courante.");
  if (currentFrng !== null && currentFrng < 0) add("AL010", "Indicateur", "IND013", "FRNG négatif", "attention", "Les emplois stables sont partiellement financés par des ressources court terme.");
  if (currentBfrHao !== null && currentBfrGlobal !== null && Math.abs(currentBfrGlobal) > 0 && Math.abs(currentBfrHao) / Math.abs(currentBfrGlobal) > 0.15) add("AL011", "Indicateur", "IND015", "BFR HAO significatif", "info", "Le BFR global est en partie porté par des opérations hors exploitation.");
  if (currentCash !== null && currentCash < 0) add("AL012", "Indicateur", "IND017", "Trésorerie nette négative", "attention", "L'entreprise dépend du découvert bancaire à la clôture.");
  if (currentCash !== null && currentCash < 0 && previous && pv("V121") !== null && pv("V224") !== null && pv("V121")! - pv("V224")! < 0) add("AL013", "Indicateur", "IND017", "Trésorerie nette négative répétée", "critique", "La dépendance au découvert bancaire est installée, pas ponctuelle.");
  if (currentCurrentRatio !== null && currentCurrentRatio < 1) add("AL014", "Indicateur", "IND018", "Liquidité générale insuffisante", "attention", "L'actif court terme ne couvre plus le passif court terme.");
  if (currentGearing !== null && currentGearing > 100) add("AL015", "Indicateur", "IND021", "Endettement financier élevé", "attention", "Les dettes financières dépassent les capitaux propres.");
  if (currentRepayment !== null && currentRepayment > 5) add("AL016", "Indicateur", "IND022", "Capacité de remboursement dégradée", "attention", "Le délai théorique de remboursement dépasse le seuil usuel de vigilance bancaire.");
  if (val("IND028") !== null && val("IND028")! < 0.5) add("AL017", "Indicateur", "IND028", "Faible conversion du résultat en trésorerie", "attention", "Le résultat comptable ne se traduit pas en trésorerie dans les mêmes proportions.");

  if (dr.has("DR001")) {
    if (currentCash !== null && currentCash >= 0) add("AL018", "Diagnostic", "DR001", "Croissance non rentable (trésorerie encore positive)", "attention", "La croissance mobilise des ressources sans amélioration de rentabilité — trésorerie sous surveillance.");
    if (currentCash !== null && currentCash < 0) add("AL019", "Diagnostic", "DR001", "Croissance non rentable (trésorerie déjà négative)", "critique", "La croissance non rentable a déjà atteint la trésorerie.");
  }
  if (dr.has("DR002")) {
    if (currentFrng !== null && currentFrng >= 0) add("AL020", "Diagnostic", "DR002", "Dégradation de l'équilibre financier (FRNG encore positif)", "attention", "L'équilibre financier se dégrade avant d'atteindre un seuil critique.");
    if (currentFrng !== null && currentFrng < 0 && currentCash !== null && currentCash < 0) add("AL021", "Diagnostic", "DR002", "Dégradation de l'équilibre financier (FRNG négatif)", "critique", "L'équilibre financier est structurellement rompu.");
  }
  if (dr.has("DR003")) {
    if (currentGearing !== null && currentGearing < 100) add("AL022", "Diagnostic", "DR003", "Rentabilité par effet de levier (maîtrisé)", "info", "Le rendement actionnarial progresse par le levier, niveau d'endettement encore maîtrisé.");
    if (currentGearing !== null && currentGearing >= 100) add("AL023", "Diagnostic", "DR003", "Rentabilité par effet de levier (à surveiller)", "attention", "Le levier qui porte la rentabilité franchit le seuil de vigilance de l'endettement.");
  }
  if (dr.has("DR004")) add("AL024", "Diagnostic", "DR004", "EBE stable, résultat d'exploitation en baisse", "info", "Signal de lecture — probable effet d'amortissement, pas nécessairement une dégradation.");
  if (dr.has("DR005")) add("AL025", "Diagnostic", "DR005", "Sur-stockage", "attention", "Le stock immobilise des ressources croissantes plus vite que l'activité.");
  if (dr.has("DR006")) add("AL026", "Diagnostic", "DR006", "Dérive du poste clients", "attention", "Les créances clients croissent plus vite que l'activité, délai en hausse.");
  if (dr.has("DR007")) {
    const overdraft = v("V224");
    const currentRatio = currentBfrGlobal !== null && currentBfrGlobal > 0 && overdraft !== null ? overdraft / currentBfrGlobal : null;
    if (currentRatio !== null) {
      // DR007 severity already encodes stable/improving vs aggravating.
      const dr007 = diagnostics.find((item) => item.id === "DR007");
      if (dr007?.severity === "critique") add("AL028", "Diagnostic", "DR007", "Dépendance au découvert (aggravation)", "critique", "La dépendance au découvert s'aggrave, pas seulement récurrente.");
      else add("AL027", "Diagnostic", "DR007", "Dépendance au découvert (répétée)", "attention", "Financement récurrent du BFR par découvert plutôt que ressources dédiées.");
    }
  }
  if (dr.has("DR008")) add("AL029", "Diagnostic", "DR008", "Risque de continuité d'exploitation", "critique", "Signal le plus grave du référentiel FISFIN — orientation professionnelle immédiate.");

  // La règle de précédence est appliquée à chaque source : Critique > Attention > Info.
  const bySource = new Map<string, FinancialAlert>();
  for (const alert of alerts) {
    const key = `${alert.sourceType}:${alert.sourceId}`;
    const existing = bySource.get(key);
    if (!existing || SEVERITY_RANK[alert.severity] > SEVERITY_RANK[existing.severity]) bySource.set(key, alert);
  }
  return [...bySource.values()];
}
