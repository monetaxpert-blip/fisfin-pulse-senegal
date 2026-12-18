import { describe, expect, it } from "vitest";
import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";
import { aggregateMappedBalanceLines, deriveFinancialVariables, suggestSyscohadaVariable } from "./syscohada-mapping";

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

  it("classe les écarts de réévaluation 106 en V204", () => {
    expect(suggestSyscohadaVariable(line(2, "106", "Écarts de réévaluation")).suggestedVariableId).toBe("V204");
  });

  it("classe les immobilisations incorporelles et les amortissements selon leur famille SYSCOHADA", () => {
    expect(suggestSyscohadaVariable(line(2, "213", "Logiciels")).suggestedVariableId).toBe("V101");
    expect(suggestSyscohadaVariable(line(3, "2813", "Amortissements des logiciels")).suggestedVariableId).toBe("V101");
    expect(suggestSyscohadaVariable(line(4, "2824", "Amortissements des travaux de mise en valeur des terrains")).suggestedVariableId).toBe("V102");
    expect(suggestSyscohadaVariable(line(5, "2341", "Installations techniques")).suggestedVariableId).toBe("V104");
    expect(suggestSyscohadaVariable(line(6, "2834", "Amortissements des installations techniques")).suggestedVariableId).toBe("V104");
    expect(suggestSyscohadaVariable(line(7, "296", "Dépréciations des titres de participation")).suggestedVariableId).toBe("V108");
    expect(suggestSyscohadaVariable(line(8, "295", "Dépréciations des avances sur immobilisations")).suggestedVariableId).toBe("V124");
    expect(suggestSyscohadaVariable(line(9, "25", "Avances et acomptes versés sur immobilisations")).suggestedVariableId).toBe("V124");
    expect(suggestSyscohadaVariable(line(10, "249", "Matériel et actifs biologiques en cours")).suggestedVariableId).toBe("V105");
  });

  it("classe les produits divers 758 parmi les autres produits des activités ordinaires, jamais en HAO", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "758", "Produits divers"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V320");
  });

  it("regroupe les subventions d'exploitation et autres produits ordinaires dans V320", () => {
    expect(suggestSyscohadaVariable(line(2, "711", "Subventions d'exploitation")).suggestedVariableId).toBe("V320");
    expect(suggestSyscohadaVariable(line(3, "754", "Produits des cessions courantes d'immobilisations")).suggestedVariableId).toBe("V320");
    expect(suggestSyscohadaVariable(line(4, "758", "Produits divers")).suggestedVariableId).toBe("V320");
    expect(suggestSyscohadaVariable(line(5, "759", "Reprises de provisions d'exploitation")).suggestedVariableId).toBe("V324");
    expect(suggestSyscohadaVariable(line(6, "779", "Reprises de provisions financières")).suggestedVariableId).toBe("V329");
    expect(suggestSyscohadaVariable(line(4, "759", "Reprises de charges pour dépréciations")).suggestedVariableId).toBe("V324");
  });

  it("ne donne pas une confiance élevée à un compte 64 dont le libellé indique des charges de personnel", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "641", "Rémunérations du personnel"));
    expect(suggestion.suggestedVariableId).toBe("V322");
    expect(suggestion.candidates[0]?.confidence).toBe("Moyen");
  });

  it("traite aussi les charges sociales non standard en proposition à confirmer", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "645", "Charges sociales"));
    expect(suggestion.suggestedVariableId).toBe("V322");
    expect(suggestion.candidates[0]?.confidence).toBe("Moyen");
  });

  it("reconnaît les charges de personnel SYSCOHADA dans la famille 66", () => {
    const suggestion = suggestSyscohadaVariable(line(6, "661", "Rémunérations du personnel"));
    expect(suggestion.suggestedVariableId).toBe("V322");
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it.each([
    ["401", "Fournisseurs", 100, 0, "V114"],
    ["411", "Clients", 0, 100, "V217"],
    ["521", "Banque", 0, 100, "V223"],
    ["421", "Personnel", 100, 0, "V116"],
    ["431", "Organismes sociaux", 100, 0, "V116"],
  ])("reclasse un solde de tiers du côté opposé à sa nature normale (%s)", (account, label, debit, credit, expected) => {
    const suggestion = suggestSyscohadaVariable(line(8, account, label, {
      closing_debit: debit,
      closing_credit: credit,
    }));
    expect(suggestion.suggestedVariableId).toBe(expected);
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it("classe les comptes de capitaux et dettes financières selon leur rubrique SYSCOHADA", () => {
    expect(suggestSyscohadaVariable(line(9, "1011", "Capital souscrit non appelé")).suggestedVariableId).toBe("V202");
    expect(suggestSyscohadaVariable(line(10, "102", "Capital par dotation")).suggestedVariableId).toBe("V201");
    expect(suggestSyscohadaVariable(line(11, "181", "Dettes liées à des participations")).suggestedVariableId).toBe("V211");
  });

  it("classe les dépréciations et créances HAO dans les postes d'actif correspondants", () => {
    expect(suggestSyscohadaVariable(line(12, "490", "Dépréciations des comptes fournisseurs")).suggestedVariableId).toBe("V114");
    expect(suggestSyscohadaVariable(line(13, "492", "Dépréciations des comptes personnel")).suggestedVariableId).toBe("V116");
    expect(suggestSyscohadaVariable(line(14, "498", "Dépréciations des créances HAO")).suggestedVariableId).toBe("V110");
    expect(suggestSyscohadaVariable(line(15, "482", "Fournisseurs d'investissements, effets à payer")).suggestedVariableId).toBe("V216");
    expect(suggestSyscohadaVariable(line(16, "485", "Créances sur cessions d'immobilisations")).suggestedVariableId).toBe("V110");
    expect(suggestSyscohadaVariable(line(17, "477", "Produits constatés d'avance")).suggestedVariableId).toBe("V220");
    expect(suggestSyscohadaVariable(line(18, "4712", "Créditeurs divers")).suggestedVariableId).toBe("V220");
    expect(suggestSyscohadaVariable(line(19, "4781", "Différences de conversion actif")).suggestedVariableId).toBe("V122");
    expect(suggestSyscohadaVariable(line(20, "4782", "Différences de conversion passif")).suggestedVariableId).toBe("V225");
  });

  it("classe les comptes de liaison selon leur solde débiteur ou créditeur", () => {
    const debitSuggestion = suggestSyscohadaVariable(line(18, "184", "Compte permanent bloqué", { closing_debit: 50, closing_credit: 0 }));
    const creditSuggestion = suggestSyscohadaVariable(line(19, "184", "Compte permanent bloqué", { closing_debit: 0, closing_credit: 50 }));
    expect(debitSuggestion.suggestedVariableId).toBe("V116");
    expect(creditSuggestion.suggestedVariableId).toBe("V220");
    expect(debitSuggestion.candidates[0]?.confidence).toBe("Moyen");
    expect(creditSuggestion.candidates[0]?.confidence).toBe("Moyen");
  });

  it("inclut les transferts de charges 781 dans la valeur ajoutée une seule fois", () => {
    const derived = deriveFinancialVariables({
      V301: 100, V302: 40, V303: 0,
      V305: 0, V306: 0, V307: 0, V308: 0, V309: 0, V320: 0,
      V325: 10, V312: 0, V313: 0, V314: 0, V315: 0,
      V316: 0, V317: 0, V318: 0, V319: 0, V322: 0,
      V324: 0, V326: 0,
    });
    expect(derived.variables["V321"]).toBe(70);
    expect(derived.variables["V323"]).toBe(70);
    expect(derived.variables["V327"]).toBe(70);
  });

  it("conserve les soldes d'ouverture pour calculer les moyennes de bilan", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "311", "Stocks de marchandises", {
        opening_debit: 100, opening_credit: 0,
        closing_debit: 150, closing_credit: 0,
      }),
    ], {
      mapping: {
        opening_debit: 0, opening_credit: 1,
        closing_debit: 2, closing_credit: 3,
      },
      assignments: { 2: "V111" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.openingBalancesComplete).toBe(true);
    expect(aggregation.openingVariables["V111"]).toBe(100);
    expect(aggregation.variables["V111"]).toBe(150);
  });

  it("permet de calculer les mouvements de résultat d'une balance mensuelle périodique", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "701", "Ventes de marchandises", {
        period_debit: 0, period_credit: 100,
        closing_debit: 0, closing_credit: 100,
      }),
      line(3, "411", "Clients", {
        period_debit: 0, period_credit: 0,
        closing_debit: 25, closing_credit: 0,
      }),
    ], {
      mapping: {
        period_debit: 4, period_credit: 5,
        closing_debit: 2, closing_credit: 3,
      },
      assignments: { 2: "V301", 3: "V115" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.durationMonths).toBe(1);
    expect(aggregation.variables["V301"]).toBe(100);
    expect(aggregation.variables["V115"]).toBe(25);
  });

  it("isole les ajustements CAF des comptes 654, 754, 85 et 86 sans les retirer des SIG", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "654", "Valeurs comptables des cessions courantes", { period_debit: 500, period_credit: 0 }),
      line(3, "754", "Produits des cessions courantes", { period_debit: 0, period_credit: 300 }),
      line(4, "851", "Dotations HAO", { period_debit: 100, period_credit: 0 }),
      line(5, "861", "Reprises HAO", { period_debit: 0, period_credit: 50 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 2: "V319", 3: "V320", 4: "V338", 5: "V336" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.variables["V319"]).toBe(500);
    expect(aggregation.variables["V320"]).toBe(300);
    expect(aggregation.variables["V338"]).toBe(100);
    expect(aggregation.variables["V336"]).toBe(50);
    expect(aggregation.variables["V343"]).toBe(500);
    expect(aggregation.variables["V344"]).toBe(300);
    expect(aggregation.variables["V345"]).toBeUndefined();
    expect(aggregation.variables["V346"]).toBeUndefined();
  });

  it("rend la CAF non calculable lorsqu'un compte d'ajustement CAF est explicitement exclu", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "654", "Valeurs comptables des cessions courantes", { period_debit: 500, period_credit: 0 }),
      line(3, "701", "Ventes de marchandises", { period_debit: 0, period_credit: 100 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 3: "V301" },
      excludedSourceRows: [2],
      exclusionReasons: { 2: "Compte exclu après contrôle documenté." },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.incompleteCafAdjustmentIds).toContain("V343");
    const derived = deriveFinancialVariables({ V342: 100, V326: 0, V332: 0, V324: 0, V329: 0, V337: 0, V335: 0 }, [], aggregation.incompleteCafAdjustmentIds);
    expect(derived.variables["V401"]).toBeUndefined();
    expect(derived.missingIds).toContain("V401");
  });

  it("calcule la CAF additive avec les retraitements de cessions courantes et HAO", () => {
    const derived = deriveFinancialVariables({
      V323: 100, V333: 5, V336: 10, V338: 2, V340: 0, V341: 0,
      V343: 500, V344: 300,
    });
    expect(derived.variables["V401"]).toBe(313);
  });

  it("bloque une affectation incohérente d'un compte participant au calcul de la CAF", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "754", "Produits des cessions courantes", { period_debit: 0, period_credit: 300 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 2: "V336" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.readyToCalculate).toBe(false);
    expect(aggregation.issues[0]).toContain("doit être affecté à V320");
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

  it("classe les constructions en immobilisations corporelles et les logiciels en incorporelles", () => {
    expect(suggestSyscohadaVariable(line(4, "231", "Constructions")).suggestedVariableId).toBe("V103");
    expect(suggestSyscohadaVariable(line(5, "213", "Logiciels")).suggestedVariableId).toBe("V101");
  });

  it.each([
    ["2831", "Amortissements bâtiments", "V103"],
    ["2841", "Amortissements matériel industriel", "V105"],
    ["2844", "Amortissements matériel et mobilier", "V105"],
    ["2845", "Amortissements matériel de transport", "V106"],
    ["291", "Dépréciations des immobilisations incorporelles", "V101"],
    ["293", "Dépréciations des bâtiments", "V103"],
    ["294", "Dépréciations du matériel", "V105"],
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

  it("demande une confirmation lorsque le sous-compte d'amortissement et le libellé se contredisent", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "2813", "Amortissements constructions"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V101", "V103"]);
  });

  it("ne classe pas automatiquement les dépréciations d'avances sur immobilisations dans le matériel de transport", () => {
    const suggestion = suggestSyscohadaVariable(line(6, "295", "Dépréciations du matériel de transport"));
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

  it("calcule les mouvements du compte de résultat pour une balance mensuelle isolée", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "701", "Ventes de marchandises", { period_credit: 100 }),
    ], {
      mapping: { ...closingMapping, period_debit: 4, period_credit: 5 },
      assignments: { 2: "V301" },
      periodType: "periodique",
    });
    expect(result.issues).toEqual([]);
    expect(result.readyToCalculate).toBe(true);
    expect(result.durationMonths).toBe(1);
    expect(result.variables["V301"]).toBe(100);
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

describe("Completeness and balance-sheet safeguards", () => {
  it("does not calculate CAFG until missing 654 and 754 adjustments are explicitly confirmed absent", () => {
    const source = { V323: 100, V333: 5, V336: 10, V338: 2, V340: 0, V341: 0 };
    const withoutConfirmation = deriveFinancialVariables(source);
    expect(withoutConfirmation.variables["V401"]).toBeUndefined();
    expect(withoutConfirmation.missingIds).toContain("V401");
    const confirmed = deriveFinancialVariables(source, [], [], ["V343", "V344"], "annuelle");
    expect(confirmed.variables["V401"]).toBe(113);
    expect(confirmed.assumedAbsentIds).toEqual(expect.arrayContaining(["V343", "V344"]));
  });

  it("does not derive an annual balance-sheet result from one isolated monthly income statement", () => {
    const result = deriveFinancialVariables({ V342: 75 }, [], [], ["V343", "V344"], "periodique");
    expect(result.variables["V207"]).toBeUndefined();
    expect(result.variables["V210"]).toBeUndefined();
    expect(result.missingIds).toContain("V207");
  });

  it("includes fixed-asset advances and their depreciation in net fixed assets", () => {
    const result = deriveFinancialVariables({
      V101: 0, V102: 0, V103: 0, V104: 0, V105: 0, V106: 0, V108: 0, V124: 75,
    }, ["V110", "V111", "V112", "V113", "V114", "V115", "V116", "V118", "V119", "V120", "V122"]);
    expect(result.variables["V109"]).toBe(75);
  });

  it("refuses to classify account 758 as an HAO product even when manually assigned", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "758", "Produits divers", { period_debit: 0, period_credit: 200 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 2: "V336" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.readyToCalculate).toBe(false);
    expect(aggregation.issues.join(" ")).toContain("doit être affecté à V320");
  });
});
