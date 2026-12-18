import { describe, expect, it } from "vitest";
import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";
import { aggregateMappedBalanceLines, deriveFinancialVariables, getBalanceSideMapping, suggestSyscohadaVariable } from "./syscohada-mapping";

function line(
  sourceRow: number,
  accountNumber: string,
  accountLabel: string,
  values: Partial<BalanceLineDraft> = {},
): BalanceLineDraft {
  return {
    source_row: sourceRow,
    account_number: accountNumber,
    account_number_raw: accountNumber,
    account_label: accountLabel,
    opening_debit: null,
    opening_credit: null,
    period_debit: null,
    period_credit: null,
    closing_debit: null,
    closing_credit: null,
    raw: {},
    ...values,
  };
}

const closingMapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  closing_debit: 2,
  closing_credit: 3,
};

const periodMapping: BalanceColumnMapping = {
  account_number: 0,
  account_label: 1,
  period_debit: 4,
  period_credit: 5,
};

describe("SYSCOHADA account mapping", () => {
  it("propose un mapping exact sur un libellé du référentiel sans l'appliquer automatiquement", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "411", "Clients"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V115");
  });

  it("classe les primes liées au capital 105 en V203", () => {
    expect(suggestSyscohadaVariable(line(2, "105", "Primes liées au capital")).suggestedVariableId).toBe("V203");
  });

  it("classe les écarts de réévaluation 106 en V204", () => {
    expect(suggestSyscohadaVariable(line(2, "106", "Écarts de réévaluation")).suggestedVariableId).toBe("V204");
  });

  it("classe les produits divers 758 parmi les autres produits des activités ordinaires, jamais en HAO", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "758", "Produits divers"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V320");
  });

  it("reclasse les soldes bancaires créditeurs en trésorerie-passif", () => {
    const debitBank = getBalanceSideMapping(line(40, "521", "Banque", { closing_debit: 500, closing_credit: 0 }));
    const creditBank = getBalanceSideMapping(line(41, "521", "Banque", { closing_debit: 0, closing_credit: 500 }));
    expect(debitBank?.variableId).toBe("V120");
    expect(creditBank?.variableId).toBe("V223");
    expect(suggestSyscohadaVariable(line(43, "521", "Banque", { closing_debit: 0, closing_credit: 500 })).suggestedVariableId).toBe("V223");
    expect(suggestSyscohadaVariable(line(44, "56", "Banques, crédits d'escompte", { closing_debit: 0, closing_credit: 500 })).suggestedVariableId).toBe("V222");
    expect(suggestSyscohadaVariable(line(45, "56", "Banques, crédits d'escompte", { closing_debit: 500, closing_credit: 0 })).suggestedVariableId).toBe("V120");
  });

  it("bloque un solde créditeur sur un compte de caisse, même si les autres banques sont positives", () => {
    const result = aggregateMappedBalanceLines([
      line(46, "571", "Caisse", { closing_debit: 0, closing_credit: 500 }),
    ], { mapping: closingMapping, assignments: { 46: "V120" }, periodType: "annuelle" });
    expect(result.readyToCalculate).toBe(false);
    expect(result.issues[0]).toContain("compte de caisse ne peut pas présenter un solde créditeur");
  });

  it("regroupe les subventions d'exploitation et autres produits ordinaires dans V320", () => {
    expect(suggestSyscohadaVariable(line(2, "711", "Subventions d'exploitation")).suggestedVariableId).toBe("V320");
    expect(suggestSyscohadaVariable(line(3, "754", "Produits des cessions courantes d'immobilisations")).suggestedVariableId).toBe("V320");
    expect(suggestSyscohadaVariable(line(4, "758", "Produits divers")).suggestedVariableId).toBe("V320");
  });

  it.each(["111", "112", "118"])("classe les réserves %s en V205", (accountNumber) => {
    expect(suggestSyscohadaVariable(line(2, accountNumber, "Réserves")).suggestedVariableId).toBe("V205");
  });

  it.each(["120", "129"])("classe le compte de report à nouveau %s en V206", (accountNumber) => {
    const suggestion = suggestSyscohadaVariable(line(3, accountNumber, "Report à nouveau"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V206");
  });

  it.each(["130", "139"])("classe le résultat net %s en V207", (accountNumber) => {
    const suggestion = suggestSyscohadaVariable(line(3, accountNumber, "Résultat net de l'exercice"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V207");
  });

  it("classe le compte 213 logiciels et sites internet en immobilisations incorporelles", () => {
    const suggestion = suggestSyscohadaVariable(line(4, "213", "Logiciels et sites internet"));
    expect(suggestion.suggestedVariableId).toBe("V101");
  });

  it("classe les reprises de charges provisionnées d'exploitation 759 en V320", () => {
    expect(suggestSyscohadaVariable(line(4, "759", "Reprises de charges pour dépréciations")).suggestedVariableId).toBe("V320");
  });

  it.each([
    ["10", "Capital social", "V201"],
    ["21", "Immobilisations incorporelles", "V101"],
    ["232", "Bâtiments sur sol d'autrui", "V103"],
    ["234", "Installations techniques", "V104"],
    ["235", "Aménagements de bureaux", "V104"],
    ["236", "Aménagements et agencements divers", "V104"],
    ["237", "Bâtiments en concession", "V103"],
    ["238", "Autres installations et agencements", "V104"],
    ["2813", "Amortissements des logiciels", "V101"],
    ["2824", "Amortissements des travaux de mise en valeur des terrains", "V102"],
    ["2831", "Amortissements bâtiments", "V103"],
    ["2834", "Amortissements installations techniques", "V104"],
    ["2836", "Amortissements aménagements et agencements", "V104"],
    ["2931", "Dépréciations des bâtiments", "V103"],
    ["2934", "Dépréciations des installations techniques", "V104"],
    ["2936", "Dépréciations des aménagements et agencements", "V104"],
    ["2841", "Amortissements matériel industriel", "V105"],
    ["2844", "Amortissements matériel et mobilier", "V105"],
    ["2845", "Amortissements matériel de transport", "V106"],
    ["291", "Dépréciations des immobilisations incorporelles", "V101"],
    ["2932", "Dépréciations des bâtiments", "V103"],
    ["294", "Dépréciations du matériel", "V105"],
    ["295", "Dépréciations du matériel de transport", "V106"],
    ["391", "Dépréciations des stocks de marchandises", "V111"],
    ["392", "Dépréciations des stocks de matières premières", "V112"],
    ["394", "Dépréciations des produits en cours", "V113"],
    ["602", "Achats matières et fournitures", "V312"],
    ["641", "Rémunérations du personnel", "V322"],
    ["645", "Charges sociales", "V322"],
    ["659", "Charges provisionnées d'exploitation à court terme", "V319"],
    ["679", "Charges pour dépréciations et provisions financières à court terme", "V332"],
    ["691", "Dotations aux provisions d'exploitation", "V326"],
    ["697", "Dotations aux provisions financières", "V332"],
    ["231", "Bâtiments", "V103"],
    ["26", "Titres de participation", "V108"],
    ["27", "Autres immobilisations financières", "V108"],
    ["491", "Dépréciations des comptes clients", "V115"],
    ["241", "Matériel et outillage industriel", "V105"],
    ["242", "Matériel et outillage agricole", "V105"],
    ["702", "Ventes de produits finis", "V305"],
    ["703", "Ventes de produits intermédiaires", "V305"],
    ["704", "Ventes de produits résiduels", "V305"],
    ["705", "Travaux facturés", "V306"],
    ["707", "Produits accessoires", "V309"],
    ["711", "Subventions d'exploitation", "V320"],
    ["721", "Production immobilisée", "V308"],
    ["736", "Variation des stocks de produits finis", "V307"],
    ["781", "Transferts de charges d'exploitation", "V325"],
    ["787", "Transferts de charges financières", "V330"],
    ["779", "Reprises de charges provisionnées financières", "V328"],
    ["791", "Reprises de provisions d'exploitation", "V324"],
    ["7591", "Reprises de charges provisionnées d'exploitation", "V320"],
    ["7791", "Reprises de charges provisionnées financières", "V328"],
    ["799", "Reprises de subventions d'investissement", "V324"],
    ["848", "Transferts de charges HAO", "V336"],
    ["849", "Reprises de charges provisionnées HAO", "V336"],
    ["797", "Reprises de provisions financières", "V329"],
    ["811", "Valeurs comptables des cessions", "V337"],
    ["822", "Produits des cessions d'immobilisations", "V335"],
    ["831", "Charges HAO", "V338"],
    ["841", "Produits HAO", "V336"],
    ["871", "Participation des travailleurs", "V340"],
    ["891", "Impôts sur le résultat", "V341"],
  ])("reconnaît le compte SYSCOHADA %s vers %s", (accountNumber, accountLabel, variableId) => {
    const suggestion = suggestSyscohadaVariable(line(7, accountNumber, accountLabel));
    expect(suggestion.suggestedVariableId).toBe(variableId);
  });

  it("demande confirmation lorsque le libellé contredit le sous-compte SYSCOHADA", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "2813", "Amortissements constructions"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V101", "V103"]);
  });

  it("ne classe pas automatiquement un compte 758 en HAO si son libellé évoque des produits exceptionnels", () => {
    const suggestion = suggestSyscohadaVariable(line(6, "758", "Produits exceptionnels"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
  });

  it("reconnaît le report à nouveau par son libellé lorsque le numéro source est non standard", () => {
    const suggestion = suggestSyscohadaVariable(line(6, "110", "Report à nouveau créditeur"));
    expect(suggestion.suggestedVariableId).toBe("V206");
  });

  it("ne force pas de correspondance pour un compte d'attente 471 non détaillé", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "471", "Compte d'attente divers"));
    expect(suggestion.status).toBe("aucune");
    expect(suggestion.suggestedVariableId).toBeNull();
  });

  it("reconnaît le compte détaillé 4711 comme autres créances", () => {
    const suggestion = suggestSyscohadaVariable(line(3, "4711", "Débiteurs divers"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V116");
  });

  it("reconnaît les fournisseurs d'investissements comme dettes circulantes HAO", () => {
    const suggestion = suggestSyscohadaVariable(line(4, "481", "Fournisseurs d'investissements"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V216");
  });

  it.each([
    ["401", "Fournisseurs", 500, 0, "V114"],
    ["411", "Clients", 0, 500, "V217"],
    ["421", "Personnel rémunérations dues", 500, 0, "V116"],
    ["431", "Organismes sociaux", 500, 0, "V116"],
    ["4441", "TVA due", 500, 0, "V116"],
    ["4452", "TVA récupérable", 0, 500, "V219"],
  ])("reclasse le compte %s selon le sens du solde de clôture", (account, label, debit, credit, expected) => {
    const suggestion = suggestSyscohadaVariable(line(8, String(account), String(label), { closing_debit: Number(debit), closing_credit: Number(credit) }));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe(expected);
  });

  it("bloque une affectation de dette fiscale lorsque le solde de clôture est débiteur", () => {
    const result = aggregateMappedBalanceLines([
      line(9, "4441", "TVA due", { closing_debit: 500, closing_credit: 0, period_debit: 500, period_credit: 0 }),
    ], {
      mapping: closingMapping,
      assignments: { 9: "V219" },
      periodType: "annuelle",
    });
    expect(result.readyToCalculate).toBe(false);
    expect(result.issues.join(" ")).toContain("reclassement vers");
  });

  it("accepte le reclassement d'une TVA débitrice en autres créances", () => {
    const result = aggregateMappedBalanceLines([
      line(10, "4441", "TVA due", { closing_debit: 500, closing_credit: 0, period_debit: 500, period_credit: 0 }),
    ], {
      mapping: closingMapping,
      assignments: { 10: "V116" },
      periodType: "annuelle",
    });
    expect(result.readyToCalculate).toBe(true);
    expect(result.variables["V116"]).toBe(500);
  });

  it("conserve les soldes d'ouverture séparément des soldes de clôture", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "401", "Fournisseurs", { opening_credit: 40, closing_credit: 50 }),
    ], {
      mapping: { ...closingMapping, opening_debit: 4, opening_credit: 5 },
      assignments: { 2: "V218" },
      periodType: "annuelle",
    });
    expect(result.openingVariables["V218"]).toBe(40);
    expect(result.variables["V218"]).toBe(50);
  });

  it("agrège les soldes débiteurs et créditeurs selon la nature SYSCOHADA", () => {
    const lines = [
      line(2, "411", "Clients", { closing_debit: 100, closing_credit: null }),
      line(3, "401", "Fournisseurs", { closing_debit: null, closing_credit: 50 }),
    ];
    const result = aggregateMappedBalanceLines(lines, {
      mapping: closingMapping,
      assignments: { 2: "V115", 3: "V218" },
      periodType: "annuelle",
    });
    expect(result.variables["V115"]).toBe(100);
    expect(result.variables["V218"]).toBe(50);
    expect(result.readyToCalculate).toBe(true);
    expect(result.durationMonths).toBe(12);
    expect(result.tftProvided).toBe(false);
  });

  it.each([
    ["V303", 25, 0, 25],
    ["V303", 0, 25, -25],
    ["V313", 12, 0, 12],
    ["V313", 0, 12, -12],
    ["V315", 7, 0, 7],
    ["V315", 0, 7, -7],
  ])("conserve la convention débit moins crédit pour les variations de stock %s", (variableId, debit, credit, expected) => {
    const result = aggregateMappedBalanceLines([
      line(2, "603", "Variation de stock", { period_debit: debit, period_credit: credit }),
    ], {
      mapping: { ...closingMapping, period_debit: 4, period_credit: 5 },
      assignments: { 2: variableId },
      periodType: "annuelle",
    });
    expect(result.variables[variableId]).toBe(expected);
  });

  it("conserve le signe des comptes créditeurs ou débiteurs selon le signe", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "12", "Report à nouveau", { closing_debit: 50, closing_credit: 40 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V206" },
      periodType: "annuelle",
    });
    expect(result.variables["V206"]).toBe(-10);
  });

  it("ne considère jamais les lignes non affectées comme zéro", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients", { closing_debit: 100 }),
    ], { mapping: closingMapping, assignments: {}, periodType: "annuelle" });
    expect(result.unmappedRows).toEqual([2]);
    expect(result.readyToCalculate).toBe(false);
    expect(result.variables["V115"]).toBeUndefined();
  });

  it("n'autorise pas l'affectation d'un sous-total calculé à partir des comptes", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "41", "Total clients", { closing_debit: 100 }),
    ], { mapping: closingMapping, assignments: { 2: "V117" }, periodType: "annuelle" });
    expect(result.issues[0]).toContain("non importable");
    expect(result.readyToCalculate).toBe(false);
  });

  it("conserve une balance périodique mensuelle comme période d'un mois", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "701", "Ventes de marchandises", { period_credit: 100 }),
    ], {
      mapping: { ...closingMapping, period_debit: 4, period_credit: 5 },
      assignments: { 2: "V301" },
      periodType: "periodique",
    });
    expect(result.durationMonths).toBe(1);
    expect(result.readyToCalculate).toBe(true);
  });

  it("conserve la durée réelle d'un exercice annuel raccourci", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients", { closing_debit: 100 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V115" },
      periodType: "annuelle",
      periodMonths: 6,
    });
    expect(result.durationMonths).toBe(6);
  });

  it("exige le nombre de mois pour une balance cumulée", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients", { closing_debit: 100 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V115" },
      periodType: "cumulee",
    });
    expect(result.durationMonths).toBeNull();
    expect(result.readyToCalculate).toBe(false);
  });

  it("bloque une ligne sans aucun montant au lieu de l'agréger à zéro", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients"),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V115" },
      periodType: "annuelle",
    });
    expect(result.issues[0]).toContain("aucun montant");
    expect(result.readyToCalculate).toBe(false);
  });

  it("n'inclut pas les lignes explicitement exclues dans l'agrégation", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients", { closing_debit: 100 }),
      line(3, "41", "Total clients", { closing_debit: 100 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V115" },
      excludedSourceRows: [3],
      exclusionReasons: { 3: "Ligne de total déjà calculée dans la balance." },
      periodType: "annuelle",
    });
    expect(result.variables["V115"]).toBe(100);
    expect(result.excludedRows).toEqual([3]);
    expect(result.readyToCalculate).toBe(true);
  });
});


describe("SYSCOHADA derived variables", () => {
  it("reconstitue les sous-totaux bilan, SIG et CAF avec les formules du dictionnaire", () => {
    const result = deriveFinancialVariables({
      V101: 10, V102: 20, V103: 30, V104: 4, V105: 5, V106: 6, V108: 7,
      V110: 8, V111: 1, V112: 2, V113: 3, V114: 4, V115: 5, V116: 6,
      V118: 2, V119: 3, V120: 4, V122: 1,
      V201: 100, V202: 5, V203: 2, V204: 1, V205: 3, V206: -2, V207: 10, V208: 4, V209: 1,
      V211: 20, V212: 5, V213: 2, V216: 1, V217: 2, V218: 3, V219: 4, V220: 5,
      V222: 2, V223: 3, V225: 0,
      V301: 100, V302: 40, V303: 5, V305: 20, V306: 30, V307: 5, V308: 2, V309: 3, V320: 2,
      V312: 10, V313: 1, V314: 2, V315: 1, V316: 2, V317: 3, V318: 1, V319: 2, V322: 30,
      V324: 2, V325: 1, V326: 5, V328: 4, V329: 1, V330: 2, V331: 3, V332: 1,
      V335: 10, V336: 5, V337: 3, V338: 2, V340: 2, V341: 3, V654: 0, V754: 0,
    });

    expect(result.variables["V107"]).toBe(65);
    expect(result.variables["V109"]).toBe(82);
    expect(result.variables["V117"]).toBe(29);
    expect(result.variables["V121"]).toBe(9);
    expect(result.variables["V123"]).toBe(121);
    expect(result.variables["V210"]).toBe(114);
    expect(result.variables["V214"]).toBe(27);
    expect(result.variables["V215"]).toBe(141);
    expect(result.variables["V221"]).toBe(15);
    expect(result.variables["V224"]).toBe(5);
    expect(result.variables["V226"]).toBe(161);
    expect(result.variables["V304"]).toBe(55);
    expect(result.variables["V310"]).toBe(153);
    expect(result.variables["V311"]).toBe(57);
    expect(result.variables["V321"]).toBe(96);
    expect(result.variables["V323"]).toBe(66);
    expect(result.variables["V327"]).toBe(63);
    expect(result.variables["V333"]).toBe(3);
    expect(result.variables["V334"]).toBe(66);
    expect(result.variables["V339"]).toBe(10);
    expect(result.variables["V342"]).toBe(71);
    expect(result.variables["V401"]).toBe(67);
    expect(result.derivedIds).toContain("V401");
  });

  it("intègre les transferts de charges d'exploitation dans la valeur ajoutée sans double comptage", () => {
    const result = deriveFinancialVariables({
      V301: 10, V302: 0, V303: 0,
      V305: 20, V306: 0, V307: 0, V308: 0, V309: 5, V320: 4, V325: 3,
      V312: 1, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0, V318: 0, V319: 0,
      V322: 2, V324: 1, V326: 1,
      V328: 0, V329: 0, V330: 0, V331: 0, V332: 0,
      V335: 0, V336: 0, V337: 0, V338: 0, V340: 0, V341: 0,
    });
    expect(result.variables.V321).toBe(41);
    expect(result.variables.V323).toBe(39);
    expect(result.variables.V327).toBe(39);
  });

  it("capture les comptes 654 et 754 séparément pour le calcul de la CAFG", () => {
    const result = aggregateMappedBalanceLines([
      line(20, "654", "Valeurs comptables des cessions courantes d'immobilisations", { period_debit: 300, period_credit: 0 }),
      line(21, "754", "Produits des cessions courantes d'immobilisations", { period_debit: 0, period_credit: 400 }),
    ], {
      mapping: periodMapping,
      assignments: { 20: "V319", 21: "V320" },
      periodType: "annuelle",
    });
    expect(result.readyToCalculate).toBe(true);
    expect(result.variables.V654).toBe(300);
    expect(result.variables.V754).toBe(400);
    expect(result.variables.V319).toBe(300);
    expect(result.variables.V320).toBe(400);
  });

  it("ne fabrique pas la CAFG lorsqu'une cession courante est explicitement exclue", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(22, "654", "Valeurs comptables des cessions courantes", { period_debit: 300, period_credit: 0 }),
      line(23, "754", "Produits des cessions courantes", { period_debit: 0, period_credit: 400 }),
    ], {
      mapping: periodMapping,
      assignments: { 23: "V320" },
      excludedSourceRows: [22],
      exclusionReasons: { 22: "Compte exclu après vérification" },
      periodType: "annuelle",
    });
    const derived = deriveFinancialVariables({
      ...aggregation.variables,
      V323: 100, V333: 10, V336: 5, V338: 2, V340: 1, V341: 2,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(derived.variables.V401).toBeUndefined();
    expect(derived.missingIds).toContain("V401");
  });

  it("calcule la CAFG selon la formule SYSCOHADA fondée sur l'EBE", () => {
    const result = deriveFinancialVariables({
      V323: 100, V654: 3, V754: 4, V333: 10, V336: 5, V338: 2, V340: 1, V341: 2,
      V324: 900, V326: 800, V329: 700, V332: 600, V335: 500, V337: 400,
    });
    expect(result.variables.V401).toBe(109);
  });

  it("inclut les produits accessoires 707 dans le chiffre d'affaires", () => {
    const result = deriveFinancialVariables({
      V301: 100,
      V305: 20,
      V306: 30,
      V309: 7,
    });
    expect(result.variables["V310"]).toBe(157);
  });

  it("ne remplace pas les composantes manquantes par zéro", () => {
    const result = deriveFinancialVariables({ V301: 100, V302: 40 });
    expect(result.variables["V304"]).toBeUndefined();
    expect(result.missingIds).toContain("V304");
    expect(result.missingIds).toContain("V109");
  });

  it("réintègre le résultat net calculé dans les capitaux propres si le compte 12 est absent", () => {
    const result = deriveFinancialVariables({
      V342: 75,
      V201: 100,
      V202: 0,
      V203: 0,
      V204: 0,
      V205: 20,
      V206: 5,
      V208: 0,
      V209: 0,
    }, ["V207"]);

    expect(result.variables["V207"]).toBe(75);
    expect(result.variables["V210"]).toBe(200);
    expect(result.assumedAbsentIds).not.toContain("V207");
  });

  it("préserve les résultats et capitaux propres négatifs", () => {
    const result = deriveFinancialVariables({
      V201: 10, V202: 0, V203: 0, V204: 0, V205: 0, V206: -30, V207: -20, V208: 0, V209: 0,
      V211: 0, V212: 0, V213: 0,
      V301: 0, V302: 0, V303: 0, V305: 0, V306: 0, V307: 0, V308: 0, V309: 0, V320: 0,
      V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0, V318: 0, V319: 0, V322: 0,
      V324: 0, V325: 0, V326: 0, V328: 0, V329: 0, V330: 0, V331: 0, V332: 0,
      V335: 0, V336: 0, V337: 0, V338: 0, V340: 0, V341: 0,
    });
    expect(result.variables["V210"]).toBe(-40);
    expect(result.variables["V342"]).toBe(0);
  });
});


describe("Explicitly absent SYSCOHADA postes", () => {
  it("calcule un sous-total avec un poste déclaré absent et conserve la réserve", () => {
    const result = deriveFinancialVariables({
      V101: 5,
      V103: 10,
      V104: 0,
      V105: 0,
      V106: 0,
      V108: 0,
    }, ["V102"]);
    expect(result.variables["V107"]).toBe(10);
    expect(result.variables["V109"]).toBe(15);
    expect(result.assumedAbsentIds).toContain("V102");
  });
});


describe("Motifs d'exclusion des lignes", () => {
  it("bloque l'analyse si une ligne exclue n'a pas de motif suffisant", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "411", "Clients", { closing_debit: 100 }),
      line(3, "41", "Total clients", { closing_debit: 100 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V115" },
      excludedSourceRows: [3],
      periodType: "annuelle",
    });
    expect(result.issues[0]).toContain("motif d'exclusion");
    expect(result.readyToCalculate).toBe(false);
  });
});


describe("Normalisation des libellés de comptes", () => {
  it("reconnaît un libellé précédé de son numéro de compte exact", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "411", "411 - Clients"));
    expect(suggestion.suggestedVariableId).toBe("V115");
  });
});
