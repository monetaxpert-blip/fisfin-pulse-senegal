import { describe, expect, it } from "vitest";
import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";
import { aggregateMappedBalanceLines, deriveFinancialVariables, getObsoleteSyscohadaMappingCorrection, suggestSyscohadaVariable, SYSCOHADA_VARIABLES } from "./syscohada-mapping";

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

describe("SYSCOHADA account mapping", () => {
  it("propose un mapping exact sur un libellé du référentiel sans l'appliquer automatiquement", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "411", "Clients"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V115");
  });

  it("classe les primes liées au capital 105 en V203", () => {
    expect(suggestSyscohadaVariable(line(2, "105", "Primes liées au capital")).suggestedVariableId).toBe("V203");
  });

  it.each([
    ["106", "V204", "V205"],
    ["421", "V116", "V220"],
    ["758", "V336", "V320"],
    ["781", "V324", "V325"],
  ])("corrige une ancienne affectation erronée du compte %s", (account, oldId, expectedId) => {
    expect(getObsoleteSyscohadaMappingCorrection(account, oldId)).toBe(expectedId);
  });

  it("ne corrige pas une affectation historique non répertoriée", () => {
    expect(getObsoleteSyscohadaMappingCorrection("411", "V116")).toBeNull();
  });

  it("classe les réserves 106 en V205", () => {
    expect(suggestSyscohadaVariable(line(2, "106", "Réserves")).suggestedVariableId).toBe("V205");
  });

  it("classe les produits divers 758 parmi les autres produits des activités ordinaires, jamais en HAO", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "758", "Produits divers"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V320");
  });

  it("regroupe les subventions d'exploitation et autres produits ordinaires dans V320", () => {
    expect(suggestSyscohadaVariable(line(2, "711", "Subventions d'exploitation")).suggestedVariableId).toBe("V320");
    expect(suggestSyscohadaVariable(line(3, "754", "Produits des cessions courantes d'immobilisations")).suggestedVariableId).toBe("V320");
    expect(suggestSyscohadaVariable(line(4, "759", "Reprises de charges pour dépréciations")).suggestedVariableId).toBe("V324");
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

  it("classe les constructions en immobilisations corporelles et non incorporelles", () => {
    const suggestion = suggestSyscohadaVariable(line(4, "213", "Constructions"));
    expect(suggestion.suggestedVariableId).toBe("V103");
  });

  it.each([
    ["2831", "Amortissements bâtiments", "V103"],
    ["2841", "Amortissements matériel industriel", "V105"],
    ["2844", "Amortissements matériel et mobilier", "V105"],
    ["2845", "Amortissements matériel de transport", "V106"],
    ["291", "Dépréciations des immobilisations incorporelles", "V101"],
    ["293", "Dépréciations des bâtiments", "V103"],
    ["294", "Dépréciations du matériel", "V105"],
    ["295", "Dépréciations du matériel de transport", "V106"],
    ["391", "Dépréciations des stocks de marchandises", "V111"],
    ["392", "Dépréciations des stocks de matières premières", "V112"],
    ["394", "Dépréciations des produits en cours", "V113"],
    ["602", "Achats matières et fournitures", "V312"],
    ["641", "Rémunérations du personnel", "V322"],
    ["645", "Charges sociales", "V322"],
    ["659", "Charges provisionnées d'exploitation à court terme", "V319"],
    ["679", "Charges provisionnées financières à court terme", "V331"],
    ["691", "Dotations aux provisions d'exploitation", "V326"],
    ["697", "Dotations aux provisions financières", "V332"],
    ["231", "Bâtiments", "V103"],
    ["26", "Titres de participation", "V108"],
    ["27", "Autres immobilisations financières", "V108"],
    ["491", "Dépréciations des comptes clients", "V115"],
    ["241", "Matériel et outillage industriel", "V105"],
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
    ["779", "Reprises de charges provisionnées financières", "V329"],
    ["791", "Reprises de provisions d'exploitation", "V324"],
    ["7591", "Reprises de charges provisionnées d'exploitation", "V324"],
    ["7791", "Reprises de charges provisionnées financières", "V329"],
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

  it("ne force pas une affectation d'amortissement lorsque le sous-compte et le libellé se contredisent", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "2813", "Amortissements constructions"));
    expect(suggestion.status).toBe("aucune");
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

  it("calcule les mouvements du compte de résultat d'une balance mensuelle périodique", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "701", "Ventes de marchandises", { period_credit: 100, closing_credit: 1_200 }),
      line(3, "601", "Achats de marchandises", { period_debit: 40, closing_debit: 480 }),
    ], {
      mapping: { ...closingMapping, period_debit: 4, period_credit: 5 },
      assignments: { 2: "V301", 3: "V302" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(result.issues).toEqual([]);
    expect(result.readyToCalculate).toBe(true);
    expect(result.variables["V301"]).toBe(100);
    expect(result.variables["V302"]).toBe(40);
    expect(result.durationMonths).toBe(1);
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
      V335: 10, V336: 5, V337: 3, V338: 2, V340: 2, V341: 3,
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
    expect(result.variables["V321"]).toBe(95);
    expect(result.variables["V323"]).toBe(65);
    expect(result.variables["V327"]).toBe(63);
    expect(result.variables["V333"]).toBe(3);
    expect(result.variables["V334"]).toBe(66);
    expect(result.variables["V339"]).toBe(10);
    expect(result.variables["V342"]).toBe(71);
    expect(result.variables["V401"]).toBe(67);
    expect(result.derivedIds).toContain("V401");
  });

  it("reconstitue le bilan et les SIG de la balance mensuelle SEN DISTRIBUTION de bout en bout", () => {
    const lines = [
      line(2, "101", "Capital social", { closing_credit: 15_000_000 }),
      line(3, "106", "Réserves", { closing_credit: 2_000_000 }),
      line(4, "164", "Emprunts", { closing_credit: 8_000_000 }),
      line(5, "211", "Terrains", { closing_debit: 5_000_000 }),
      line(6, "244", "Matériel et outillage", { closing_debit: 10_000_000 }),
      line(7, "311", "Marchandises", { closing_debit: 8_000_000 }),
      line(8, "401", "Fournisseurs", { closing_credit: 3_658_000 }),
      line(9, "411", "Clients", { closing_debit: 5_816_000 }),
      line(10, "421", "Personnel", { closing_credit: 1_100_000 }),
      line(11, "431", "Organismes sociaux", { closing_credit: 650_000 }),
      line(12, "491", "Dépréciations clients", { closing_credit: 500_000 }),
      line(13, "521", "Banques", { closing_debit: 6_475_000 }),
      line(14, "571", "Caisse", { closing_debit: 550_000 }),
      line(15, "601", "Achats marchandises", { period_debit: 3_000_000 }),
      line(16, "605", "Autres achats", { period_debit: 100_000 }),
      line(17, "622", "Locations", { period_debit: 300_000 }),
      line(18, "631", "Frais bancaires", { period_debit: 25_000 }),
      line(19, "661", "Rémunérations", { period_debit: 1_000_000 }),
      line(20, "664", "Charges sociales", { period_debit: 150_000 }),
      line(21, "681", "Dotations amortissements", { period_debit: 100_000 }),
      line(22, "701", "Ventes marchandises", { period_credit: 5_250_000 }),
      line(23, "706", "Services vendus", { period_credit: 1_200_000 }),
      line(24, "2844", "Amortissements matériel", { closing_credit: 3_100_000 }),
      line(25, "4431", "TVA facturée", { closing_credit: 1_116_000 }),
      line(26, "4452", "TVA récupérable", { closing_debit: 1_058_000 }),
    ];
    const assignments: Record<number, string> = {
      2: "V201", 3: "V205", 4: "V211", 5: "V102", 6: "V105", 7: "V111",
      8: "V218", 9: "V115", 10: "V220", 11: "V219", 12: "V115", 13: "V120",
      14: "V120", 15: "V302", 16: "V314", 17: "V317", 18: "V317", 19: "V322",
      20: "V322", 21: "V326", 22: "V301", 23: "V306", 24: "V105", 25: "V219",
      26: "V116",
    };
    const aggregation = aggregateMappedBalanceLines(lines, {
      mapping: { ...closingMapping, period_debit: 3, period_credit: 4 },
      assignments,
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.variables["V105"]).toBe(6_900_000);
    expect(aggregation.variables["V115"]).toBe(5_316_000);
    expect(aggregation.variables["V120"]).toBe(7_025_000);

    const derivedIds = new Set([
      "V107", "V109", "V117", "V121", "V123", "V207", "V210", "V214", "V215",
      "V221", "V224", "V226", "V304", "V310", "V311", "V321", "V323", "V327",
      "V333", "V334", "V339", "V342", "V401",
    ]);
    const absent = SYSCOHADA_VARIABLES
      .filter((item) => item.statement !== "TFT" && !derivedIds.has(item.id) && aggregation.variables[item.id] === undefined)
      .map((item) => item.id);
    const result = deriveFinancialVariables(aggregation.variables, absent);

    expect(result.missingIds).toEqual([]);
    expect(result.variables["V304"]).toBe(2_250_000);
    expect(result.variables["V310"]).toBe(6_450_000);
    expect(result.variables["V321"]).toBe(3_025_000);
    expect(result.variables["V323"]).toBe(1_875_000);
    expect(result.variables["V342"]).toBe(1_775_000);
    expect(result.variables["V123"]).toBe(33_299_000);
    expect(result.variables["V226"]).toBe(33_299_000);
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
