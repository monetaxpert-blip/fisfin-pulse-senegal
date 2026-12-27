import type { FinancialIndicatorSet, FinancialPeriod, FinancialValue } from "./financial-engine";

export type ControlSeverity = "info" | "attention" | "critique";
export type ControlStatus = "ok" | "ecart" | "non_calculable" | "non_applicable";

export interface FinancialControl {
  id: string;
  name: string;
  severity: ControlSeverity;
  status: ControlStatus;
  message: string;
  expected?: number;
  actual?: number;
  difference?: number;
}

function number(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function variable(period: FinancialPeriod, id: string): number | null {
  const value = period.variables[id];
  return number(value) ? value : null;
}

function indicator(set: FinancialIndicatorSet, id: keyof FinancialIndicatorSet): number | null {
  const value = set[id]?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function compare(
  id: string,
  name: string,
  severity: ControlSeverity,
  actual: number | null,
  expected: number | null,
  message: string,
  tolerance = 0,
): FinancialControl {
  if (actual === null || expected === null) {
    return { id, name, severity, status: "non_calculable", message: `${name} non contrôlable : données nécessaires absentes. Contrôle non exécuté.` };
  }
  const difference = actual - expected;
  return {
    id,
    name,
    severity,
    status: Math.abs(difference) <= tolerance ? "ok" : "ecart",
    message: Math.abs(difference) <= tolerance ? `${name} : cohérent.` : message,
    actual,
    expected,
    difference,
  };
}

function sum(period: FinancialPeriod, ids: string[], signs: number[] = []): number | null {
  let total = 0;
  for (let index = 0; index < ids.length; index += 1) {
    const value = variable(period, ids[index]!);
    if (value === null) return null;
    total += value * (signs[index] ?? 1);
  }
  return total;
}

function controlForIndicator(
  id: string,
  name: string,
  severity: ControlSeverity,
  actual: number | null,
  expected: number | null,
  message: string,
  tolerance = 0,
): FinancialControl {
  return compare(id, name, severity, actual, expected, message, tolerance);
}

/** Contrôles arithmétiques CTRL001–CTRL027 du référentiel maître. */
export function evaluateFinancialControls(
  period: FinancialPeriod,
  indicators: FinancialIndicatorSet,
  previous?: FinancialPeriod,
): FinancialControl[] {
  const controls: FinancialControl[] = [];
  const v = (id: string) => variable(period, id);
  const i = (id: keyof FinancialIndicatorSet) => indicator(indicators, id);
  // En mensuel, V207 au bilan porte le résultat cumulé depuis l'ouverture
  // de l'exercice, distinct du résultat du seul mois (V342).
  const balanceSheetNetIncome = period.periodType === "periodique"
    ? (number(period.yearToDateNetIncome) ? period.yearToDateNetIncome : null)
    : v("V342");

  controls.push(compare("CTRL001", "Équilibre Actif = Passif", "critique", v("V123"), period.periodType === "periodique" && balanceSheetNetIncome === null ? null : v("V226"), "Bilan déséquilibré : rejeter le jeu de données et signaler la source.", 1));
  controls.push(compare("CTRL002", "Sous-total actif immobilisé", "attention", v("V109"), sum(period, ["V101", "V102", "V103", "V104", "V105", "V106", "V108", "V124"]), "Sous-total actif immobilisé incohérent."));
  controls.push(compare("CTRL003", "Sous-total actif circulant", "attention", v("V117"), sum(period, ["V110", "V111", "V112", "V113", "V114", "V115", "V116"]), "Sous-total actif circulant incohérent."));
  controls.push(compare("CTRL004", "Sous-total trésorerie-actif", "attention", v("V121"), sum(period, ["V118", "V119", "V120"]), "Sous-total trésorerie-actif incohérent."));
  controls.push(compare("CTRL005", "Sous-total capitaux propres", "attention", v("V210"), sum(period, ["V201", "V202", "V203", "V204", "V205", "V206", "V207", "V208", "V209"], [1, -1, 1, 1, 1, 1, 1, 1, 1]), "Sous-total capitaux propres incohérent."));
  controls.push(compare("CTRL006", "Sous-total dettes financières", "attention", v("V214"), sum(period, ["V211", "V212", "V213"]), "Sous-total dettes financières incohérent."));
  controls.push(compare("CTRL007", "Sous-total ressources stables", "attention", v("V215"), v("V210") !== null && v("V214") !== null ? v("V210")! + v("V214")! : null, "Sous-total ressources stables incohérent."));
  controls.push(compare("CTRL008", "Sous-total passif circulant", "attention", v("V221"), sum(period, ["V216", "V217", "V218", "V219", "V220", "V227", "V228"]), "Sous-total passif circulant incohérent."));
  controls.push(compare("CTRL009", "Sous-total trésorerie-passif", "attention", v("V224"), sum(period, ["V222", "V223"]), "Sous-total trésorerie-passif incohérent."));
  controls.push(compare("CTRL010", "Cohérence SIG — marge commerciale", "attention", v("V304"), v("V301") !== null && v("V302") !== null && v("V303") !== null ? v("V301")! - v("V302")! - v("V303")! : null, "Marge commerciale incohérente avec ses composantes."));
  controls.push(compare("CTRL011", "Cohérence SIG — valeur ajoutée", "attention", v("V321"), sum(period, ["V304", "V311", "V309", "V320", "V343", "V344", "V350", "V351", "V325", "V312", "V313", "V314", "V315", "V316", "V317", "V318", "V319", "V345"], [1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1]), "Valeur ajoutée incohérente avec la cascade SIG."));
  controls.push(compare("CTRL012", "Cohérence SIG — EBE", "attention", v("V323"), v("V321") !== null && v("V322") !== null ? v("V321")! - v("V322")! : null, "EBE incohérent avec la VA et les charges de personnel."));
  controls.push(compare("CTRL013", "Cohérence SIG — résultat d'exploitation", "attention", v("V327"), v("V323") !== null && v("V324") !== null && v("V349") !== null && v("V326") !== null && v("V354") !== null ? v("V323")! + v("V324")! + v("V349")! - v("V326")! - v("V354")! : null, "Résultat d'exploitation incohérent avec l'EBE, les reprises et les dotations."));
  controls.push(compare("CTRL040", "Cohérence SIG — résultat financier", "attention", v("V333"), sum(period, ["V328", "V329", "V330", "V352", "V331", "V332", "V355"], [1, 1, 1, 1, -1, -1, -1]), "Résultat financier incohérent avec les revenus, reprises, transferts et charges financières."));

  controls.push(compare("CTRL014", "Cohérence SIG — résultat des activités ordinaires", "attention", v("V334"), v("V327") !== null && v("V333") !== null ? v("V327")! + v("V333")! : null, "Résultat des activités ordinaires incohérent."));
  controls.push(compare("CTRL015", "Cohérence SIG — résultat net", "critique", v("V342"), v("V334") !== null && v("V339") !== null && v("V340") !== null && v("V341") !== null ? v("V334")! + v("V339")! - v("V340")! - v("V341")! : null, "Résultat net incohérent avec la cascade complète."));
  controls.push(compare("CTRL041", "Cohérence SIG — résultat HAO", "attention", v("V339"), sum(period, ["V335", "V336", "V346", "V348", "V353", "V337", "V338", "V347", "V356"], [1, 1, 1, 1, 1, -1, -1, -1, -1]), "Résultat HAO incohérent avec les produits, reprises, transferts et charges HAO."));
  controls.push(compare("CTRL042", "Cohérence CAF — méthode additive", "attention", v("V401"), sum(period, ["V342", "V326", "V332", "V347", "V324", "V329", "V346", "V350", "V337", "V345", "V335", "V344", "V349"], [1, 1, 1, 1, -1, -1, -1, -1, 1, 1, -1, -1, -1]), "CAF additive incohérente avec le résultat net et les retraitements non décaissables."));

  controls.push(compare("CTRL016", "Cohérence résultat net bilan / compte de résultat", "critique", v("V207"), balanceSheetNetIncome, "Le résultat net du bilan diffère du résultat cumulé de référence.", 1));
  controls.push(compare("CTRL017", "Cohérence FRNG — signe et calcul", "attention", i("IND013"), v("V215") !== null && v("V109") !== null ? v("V215")! - v("V109")! : null, "FRNG affiché incohérent avec le recalcul direct."));
  controls.push(compare("CTRL018", "Cohérence BFR global — double méthode", "attention", i("IND016"), v("V117") !== null && v("V221") !== null ? v("V117")! - v("V221")! : null, "Les deux méthodes de calcul du BFR global divergent."));
  controls.push(compare("CTRL019", "Cohérence trésorerie nette — double méthode", "critique", i("IND017"), i("IND013") !== null && i("IND016") !== null ? i("IND013")! - i("IND016")! : null, "Incohérence entre la trésorerie nette de bas de bilan et celle issue du FRNG − BFR."));
  if (!period.tftProvided) {
    controls.push({ id: "CTRL020", name: "Cohérence du tableau des flux de trésorerie — somme des trois flux", severity: "attention", status: "non_applicable", message: "Tableau des flux de trésorerie non fourni : contrôle non applicable." });
    controls.push({ id: "CTRL021", name: "Cohérence du tableau des flux de trésorerie — ouverture / clôture", severity: "attention", status: "non_applicable", message: "Tableau des flux de trésorerie non fourni : contrôle non applicable." });
    controls.push({ id: "CTRL022", name: "Cohérence du tableau des flux de trésorerie / bilan", severity: "critique", status: "non_applicable", message: "Tableau des flux de trésorerie non fourni : contrôle non applicable." });
  } else {
    controls.push(compare("CTRL020", "Cohérence du tableau des flux de trésorerie — somme des trois flux", "attention", v("V412"), v("V403") !== null && v("V406") !== null && v("V411") !== null ? v("V403")! + v("V406")! + v("V411")! : null, "Variation de trésorerie TFT incohérente avec la somme des trois flux."));
    controls.push(compare("CTRL021", "Cohérence du tableau des flux de trésorerie — ouverture / clôture", "attention", v("V414"), v("V413") !== null && v("V412") !== null ? v("V413")! + v("V412")! : null, "Trésorerie de clôture TFT incohérente avec l'ouverture et la variation."));
    controls.push(compare("CTRL022", "Cohérence du tableau des flux de trésorerie / bilan", "critique", v("V414"), v("V121") !== null && v("V224") !== null ? v("V121")! - v("V224")! : null, "La trésorerie de clôture du TFT ne correspond pas à celle du bilan."));
  }
  controls.push({
    id: "CTRL023",
    name: "Cohérence de la capacité d’autofinancement — double reconstitution",
    severity: "attention",
    status: "non_calculable",
    message: "La méthode soustractive de la CAF et sa tolérance ne sont pas suffisamment spécifiées dans le référentiel maître FISFIN ; aucun contrôle comparatif n’est simulé.",
  });
  controls.push(compare("CTRL024", "Cohérence BFR global — composantes", "attention", i("IND016"), i("IND014") !== null && i("IND015") !== null ? i("IND014")! + i("IND015")! : null, "BFR global incohérent avec ses deux composantes.", 1));
  controls.push(compare("CTRL025", "Cohérence trésorerie nette — composantes du bilan", "critique", i("IND017"), v("V121") !== null && v("V224") !== null ? v("V121")! - v("V224")! : null, "Trésorerie nette incohérente avec la trésorerie-actif et la trésorerie-passif.", 1));
  controls.push(compare("CTRL026", "Cohérence cycle d'exploitation", "attention", i("IND026"), i("IND023") !== null && i("IND024") !== null ? i("IND023")! + i("IND024")! : null, "Cycle d'exploitation incohérent avec ses composantes.", 1));
  controls.push(compare("CTRL027", "Cohérence cycle de conversion", "attention", i("IND027"), i("IND026") !== null && i("IND025") !== null ? i("IND026")! - i("IND025")! : null, "Cycle de conversion incohérent avec ses composantes.", 1));
  const signFailures: string[] = [];
  if (v("V210") !== null && v("V210")! <= 0 && i("IND012") !== null && i("IND012")! > 0) signFailures.push("autonomie financière");
  if (v("V215") !== null && v("V109") !== null && v("V215")! < v("V109")! && i("IND013") !== null && i("IND013")! >= 0) signFailures.push("fonds de roulement net global");
  if (v("V121") !== null && v("V224") !== null && v("V121")! < v("V224")! && i("IND017") !== null && i("IND017")! >= 0) signFailures.push("trésorerie nette");
  if (v("V342") !== null && v("V342")! < 0 && v("V310") !== null && v("V310")! > 0 && i("IND008") !== null && i("IND008")! >= 0) signFailures.push("taux de marge nette");
  controls.push({ id: "CTRL032", name: "Cohérence des signes — résultats négatifs jamais masqués", severity: "critique", status: signFailures.length ? "ecart" : "ok", message: signFailures.length ? "Signe négatif neutralisé ou incohérent : " + signFailures.join(", ") + "." : "Les signes négatifs connus sont préservés par les indicateurs calculés." });
  const stockVariableIds = ["V111", "V112", "V113"];
  const knownStockBalances = stockVariableIds
    .map((id) => ({ id, value: v(id) }))
    .filter((item) => item.value !== null);
  const openingStockBalances = period.openingBalancesComplete && period.openingVariables
    ? stockVariableIds.map((id) => ({ id, value: period.openingVariables?.[id] ?? null })).filter((item) => item.value !== null)
    : [];
  const negativeStockBalances = [
    ...knownStockBalances.filter((item) => item.value !== null && item.value < 0),
    ...openingStockBalances.filter((item) => item.value !== null && item.value < 0),
  ];
  const stockLabels: Record<string, string> = {
    V111: "stocks de marchandises",
    V112: "stocks de matières premières et approvisionnements",
    V113: "stocks de produits et en-cours",
  };
  controls.push({
    id: "CTRL036",
    name: "Sens des soldes des stocks",
    // Un stock créditeur à l'ouverture ou à la clôture est une anomalie bloquante : il fausse
    // le bilan, le BFR et les indicateurs de rotation tant qu'il n'est pas reclassé.
    severity: "critique",
    status: knownStockBalances.length === 0 && openingStockBalances.length === 0 ? "non_calculable" : negativeStockBalances.length > 0 ? "ecart" : "ok",
    message: negativeStockBalances.length > 0
      ? `Solde créditeur anormal détecté à l'ouverture ou à la clôture sur : ${negativeStockBalances.map((item) => stockLabels[item.id] ?? item.id).join(", ")}. Vérifiez les mouvements, l'affectation et les soldes avant d'interpréter la durée de stockage.`
      : knownStockBalances.length === 0 && openingStockBalances.length === 0
        ? "Aucun poste de stock exploitable pour contrôler le sens des soldes."
        : "Les soldes des postes de stocks disponibles sont débiteurs ou nuls.",
  });
  const abnormalTreasuryBalances = [
    ...(v("V118") !== null && v("V118")! < 0 ? ["titres de placement"] : []),
    ...(v("V119") !== null && v("V119")! < 0 ? ["valeurs à encaisser"] : []),
    ...(v("V120") !== null && v("V120")! < 0 ? ["banques, établissements financiers et caisse"] : []),
    ...(v("V222") !== null && v("V222")! < 0 ? ["crédits d'escompte"] : []),
    ...(v("V223") !== null && v("V223")! < 0 ? ["crédits de trésorerie et découverts"] : []),
  ];
  controls.push({
    id: "CTRL037",
    name: "Sens des soldes de trésorerie",
    severity: "critique",
    status: ["V118", "V119", "V120", "V222", "V223"].some((key) => v(key) === null)
      ? "non_calculable"
      : abnormalTreasuryBalances.length > 0 ? "ecart" : "ok",
    message: abnormalTreasuryBalances.length > 0
      ? `Solde de sens anormal détecté sur : ${abnormalTreasuryBalances.join(", ")}. Reclassifiez les soldes créditeurs d'actif ou débiteurs de passif avant validation.`
      : "Les postes de trésorerie actif et passif respectent leur sens comptable attendu.",
  });
  const openingClientBalance = period.openingBalancesComplete ? period.openingVariables?.V115 ?? null : null;
  const abnormalClientBalance = (v("V115") !== null && v("V115")! < 0) || (openingClientBalance !== null && openingClientBalance < 0);
  controls.push({
    id: "CTRL038",
    name: "Sens des soldes clients",
    severity: "attention",
    status: abnormalClientBalance ? "ecart" : v("V115") === null ? "non_calculable" : "ok",
    message: abnormalClientBalance
      ? "Solde créditeur clients détecté à l'ouverture ou à la clôture : reclasser les avances reçues avant d’interpréter le délai de recouvrement."
      : v("V115") === null
        ? "Créances clients non disponibles pour contrôler le sens du solde."
        : "Les soldes des créances clients à l'ouverture et à la clôture sont débiteurs ou nuls.",
  });
  const openingSupplierBalance = period.openingBalancesComplete ? period.openingVariables?.V218 ?? null : null;
  const abnormalSupplierBalance = (v("V218") !== null && v("V218")! < 0) || (openingSupplierBalance !== null && openingSupplierBalance < 0);
  controls.push({
    id: "CTRL039",
    name: "Sens des soldes fournisseurs",
    severity: "attention",
    status: abnormalSupplierBalance ? "ecart" : v("V218") === null ? "non_calculable" : "ok",
    message: abnormalSupplierBalance
      ? "Solde débiteur fournisseurs détecté à l'ouverture ou à la clôture : reclasser les avances versées avant d’interpréter le délai de règlement."
      : v("V218") === null
        ? "Dettes fournisseurs non disponibles pour contrôler le sens du solde."
        : "Les soldes des dettes fournisseurs à l'ouverture et à la clôture sont créditeurs ou nuls.",
  });
  controls.push(evaluatePeriodComparability(period, previous));
  return controls;
}

export interface ReferenceIntegrityInput {
  knownVariableIds: string[];
  knownIndicatorIds: string[];
  knownDiagnosticIds: string[];
  indicatorFormulaReferences: Record<string, string[]>;
  dependencyGraph: Record<string, string[]>;
  alertSourceIds: string[];
  recommendationDiagnosticIds: string[];
  indicatorUnits: Record<string, string>;
}

function hasCycle(graph: Record<string, string[]>): boolean {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (node: string): boolean => {
    if (visiting.has(node)) return true;
    if (visited.has(node)) return false;
    visiting.add(node);
    for (const dependency of graph[node] ?? []) {
      if (graph[dependency] && visit(dependency)) return true;
    }
    visiting.delete(node);
    visited.add(node);
    return false;
  };
  return Object.keys(graph).some((node) => visit(node));
}

/** Contrôles de cohérence du référentiel (CTRL028–CTRL035), à exécuter sur les métadonnées versionnées. */
export function evaluateReferenceIntegrity(input: ReferenceIntegrityInput): FinancialControl[] {
  const variableIds = new Set(input.knownVariableIds);
  const indicatorIds = new Set(input.knownIndicatorIds);
  const diagnosticIds = new Set(input.knownDiagnosticIds);
  const orphanVariables = Object.entries(input.indicatorFormulaReferences)
    .flatMap(([indicatorId, refs]) => refs.filter((ref) => !variableIds.has(ref)).map((ref) => `${indicatorId} → ${ref}`));
  const allowedUnits = new Set(["%", "FCFA", "jours", "x", "années", "qualification"]);
  const invalidUnits = Object.entries(input.indicatorUnits).filter(([, unit]) => !allowedUnits.has(unit)).map(([id]) => id);
  const orphanAlerts = input.alertSourceIds.filter((id) => !indicatorIds.has(id) && !diagnosticIds.has(id));
  const orphanRecommendations = input.recommendationDiagnosticIds.filter((id) => !diagnosticIds.has(id));
  const cyclic = hasCycle(input.dependencyGraph);
  const chainBroken = orphanAlerts.length > 0 || orphanRecommendations.length > 0;

  return [
    { id: "CTRL028", name: "Références orphelines — variables", severity: "critique", status: orphanVariables.length ? "ecart" : "ok", message: orphanVariables.length ? `Variables inconnues : ${orphanVariables.join(", ")}.` : "Toutes les variables des formules existent dans le dictionnaire." },
    { id: "CTRL029", name: "Références orphelines — indicateurs / diagnostics", severity: "critique", status: chainBroken ? "ecart" : "ok", message: chainBroken ? `Sources d'alerte inconnues : ${orphanAlerts.join(", ")} ; diagnostics de recommandation inconnus : ${orphanRecommendations.join(", ")}.` : "Toutes les sources d'alertes et de recommandations existent." },
    { id: "CTRL030", name: "Absence de dépendances circulaires", severity: "critique", status: cyclic ? "ecart" : "ok", message: cyclic ? "Une dépendance circulaire existe dans le graphe de calcul." : "Le graphe de calcul est acyclique." },
    { id: "CTRL031", name: "Cohérence des unités", severity: "info", status: invalidUnits.length ? "ecart" : "ok", message: invalidUnits.length ? `Unités non autorisées pour : ${invalidUnits.join(", ")}.` : "Toutes les unités appartiennent à l'ensemble autorisé." },
    { id: "CTRL034", name: "Chaîne variable → indicateur", severity: "critique", status: orphanVariables.length ? "ecart" : "ok", message: orphanVariables.length ? "La chaîne est rompue au niveau des formules d'indicateurs." : "Les formules d'indicateurs ne référencent que des variables connues." },
    { id: "CTRL035", name: "Chaîne alerte / diagnostic / recommandation", severity: "critique", status: chainBroken ? "ecart" : "ok", message: chainBroken ? "La chaîne de référence contient des maillons orphelins." : "Les sources d'alertes et de recommandations sont reliées à des éléments connus." },
  ];
}

export function evaluatePeriodComparability(current: FinancialPeriod, previous?: FinancialPeriod): FinancialControl {
  const hasValidPeriod = (period: FinancialPeriod) => period.periodType !== undefined
    && Number.isInteger(period.durationMonths)
    && period.durationMonths! > 0
    && period.durationMonths! <= 12;
  const comparable = !!previous
    && hasValidPeriod(current)
    && hasValidPeriod(previous)
    && current.periodType === previous.periodType
    && current.durationMonths === previous.durationMonths;
  return {
    id: "CTRL033",
    name: "Cohérence des périodes — durée comparable",
    severity: "attention",
    status: !previous ? "non_applicable" : comparable ? "ok" : "ecart",
    message: !previous
      ? "Période précédente comparable absente : les indicateurs de croissance et diagnostics comparatifs restent non calculables."
      : comparable
        ? "Les deux périodes sont de même nature et couvrent une durée identique."
        : "Les périodes ne sont pas comparables : type de balance ou durée différente.",
  };
}
