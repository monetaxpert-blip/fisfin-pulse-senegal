import { describe, expect, it } from "vitest";
import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";
import { aggregateMappedBalanceLines, deriveFinancialVariables, normalizeLegacySyscohadaAssignments, suggestSyscohadaVariable, SYSCOHADA_VARIABLES } from "./syscohada-mapping";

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
  it("keeps a unique direct-variable dictionary and the documented V343 extension", () => {
    const ids = SYSCOHADA_VARIABLES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("V343");
    expect(ids).toContain("V124");
  });
  it("propose un mapping exact sur un libellé du référentiel sans l'appliquer automatiquement", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "411", "Clients"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V115");
  });

  it("vérifie les 26 correspondances du jeu de balance de janvier 2026", () => {
    const expected: Array<[string, string, string]> = [
      ["101", "Capital social", "V201"],
      ["118", "Autres réserves", "V205"],
      ["121", "Report à nouveau créditeur", "V206"],
      ["162", "Emprunts auprès des établissements de crédit", "V211"],
      ["222", "Terrains nus", "V102"],
      ["241", "Matériel et outillage", "V105"],
      ["2841", "Amortissements du matériel et outillage", "V105"],
      ["2848", "Amortissements des autres matériels", "V105"],
      ["311", "Stocks de marchandises", "V111"],
      ["401", "Fournisseurs", "V218"],
      ["411", "Clients", "V115"],
      ["422", "Personnel, rémunérations dues", "V220"],
      ["431", "Organismes sociaux", "V219"],
      ["4431", "TVA facturée", "V219"],
      ["4452", "TVA récupérable sur achats", "V116"],
      ["521", "Banques", "V120"],
      ["571", "Caisse", "V120"],
      ["601", "Achats de marchandises", "V302"],
      ["622", "Locations et charges locatives", "V317"],
      ["631", "Frais bancaires", "V317"],
      ["661", "Rémunérations directes", "V322"],
      ["664", "Charges sociales", "V322"],
      ["671", "Intérêts des emprunts", "V331"],
      ["681", "Dotations aux amortissements", "V326"],
      ["701", "Ventes de marchandises", "V301"],
      ["706", "Services vendus", "V306"],
    ];
    expect(expected).toHaveLength(26);
    for (const [account, label, variableId] of expected) {
      const suggestion = suggestSyscohadaVariable(line(2, account, label));
      expect(suggestion.status, account).toBe("proposition");
      expect(suggestion.suggestedVariableId, account).toBe(variableId);
    }
  });

  it("ne mappe pas directement le compte 13 car le résultat est reconstruit depuis les flux mensuels", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "131", "Résultat net : bénéfice reporté des périodes antérieures"));
    expect(suggestion.status).toBe("aucune");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.reason).toContain("ne doit pas alimenter directement V207");
  });

  it("bloque toute affectation manuelle du compte 13 à une variable directe", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "131", "Résultat net : bénéfice reporté des périodes antérieures", {
        closing_debit: 0, closing_credit: 7_670_000,
      }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V206" },
      periodType: "periodique",
    });

    expect(aggregation.readyToCalculate).toBe(false);
    expect(aggregation.issues.some((issue) => issue.includes("ne peut pas être affecté directement"))).toBe(true);
  });

  it("distingue les avances au personnel 421 des rémunérations dues 422", () => {
    expect(suggestSyscohadaVariable(line(2, "421", "Personnel, avances et acomptes")).suggestedVariableId).toBe("V116");
    expect(suggestSyscohadaVariable(line(3, "422", "Personnel, rémunérations dues")).suggestedVariableId).toBe("V220");
  });

  it("affecte le compte 311 aux stocks de marchandises", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "311", "Marchandises A"));
    expect(suggestion.suggestedVariableId).toBe("V111");
  });

  it.each([
    ["381", "Marchandises en cours de route", "V111"],
    ["382", "Matières premières et fournitures liées en cours de route", "V112"],
    ["383", "Autres approvisionnements en cours de route", "V112"],
    ["386", "Produits finis en cours de route", "V113"],
  ])("affecte le stock en transit SYSCOHADA %s vers %s", (accountNumber, label, expectedId) => {
    expect(suggestSyscohadaVariable(line(2, accountNumber, label)).suggestedVariableId).toBe(expectedId);
  });

  it("laisse les stocks en consignation et les stocks issus d'immobilisations hors service à vérifier", () => {
    expect(suggestSyscohadaVariable(line(2, "3871", "Stock en consignation")).suggestedVariableId).toBeNull();
    expect(suggestSyscohadaVariable(line(3, "388", "Stock provenant d'immobilisations mises hors service ou au rebut")).suggestedVariableId).toBeNull();
    expect(suggestSyscohadaVariable(line(4, "398", "Dépréciations des stocks en cours de route")).suggestedVariableId).toBeNull();
  });

  it("classe les primes liées au capital 105 en V203", () => {
    expect(suggestSyscohadaVariable(line(2, "105", "Primes liées au capital")).suggestedVariableId).toBe("V203");
  });

  it("classe les écarts de réévaluation 106 en V204", () => {
    expect(suggestSyscohadaVariable(line(2, "106", "Écarts de réévaluation")).suggestedVariableId).toBe("V204");
  });

  it("ne propose pas une affectation à confiance élevée à partir du seul libellé si le compte est inconnu", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "9999", "Clients"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates[0]?.confidence).toBe("Moyen");
  });

  it("réduit la confiance lorsque le code est connu mais que le libellé ne correspond pas au référentiel", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "521", "Compte bancaire principal"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V120");
    expect(suggestion.candidates[0]?.confidence).toBe("Moyen");
  });

  it("reconnaît le compte 161 correctement libellé comme emprunt obligataire", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "161", "Emprunts obligataires"));
    expect(suggestion.suggestedVariableId).toBe("V211");
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it.each([
    "10", "18", "20", "196", "23", "239", "249", "293", "24", "28", "29", "30", "38", "39", "40", "41", "42", "43", "44", "45", "46", "47", "48", "49", "52", "56", "58", "59", "60", "65", "80", "83", "84", "428", "438", "444", "449", "499",
    "67", "68", "69", "70", "75", "77", "78", "79",
  ])("bloque les comptes agrégés SYSCOHADA %s qui mélangent plusieurs rubriques", (account) => {
    const suggestion = suggestSyscohadaVariable(line(2, account, "Compte collectif"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.reason).toContain("sous-compte");
  });

  it("ne confond pas l'actif du régime de retraite 1962 avec les provisions pour pensions", () => {
    const asset = suggestSyscohadaVariable(line(21, "1962", "Actif du régime de retraite"));
    expect(asset.status).toBe("ambigue");
    expect(asset.suggestedVariableId).toBeNull();
    expect(asset.candidates.map((candidate) => candidate.id)).toEqual(["V108", "V213"]);
    const provision = suggestSyscohadaVariable(line(22, "1961", "Provisions pour pensions et obligations similaires"));
    expect(provision.suggestedVariableId).toBe("V213");
    expect(provision.candidates[0]?.confidence).toBe("Élevé");
  });

  it("bloque le conflit entre le compte 106 et le libellé Réserves", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "106", "Réserves"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V204", "V205"]);
  });

  it("ne force pas V204 sur un compte 106 dont le libellé indique explicitement des réserves", () => {
    const normalized = normalizeLegacySyscohadaAssignments(
      [line(2, "106", "Réserves")],
      { 2: "V205" },
    );
    expect(normalized.assignments[2]).toBe("V205");
    expect(normalized.corrections).toEqual([]);
  });

  it.each([
    ["161", "Emprunts auprès des établissements de crédit"],
    ["244", "Matériel et outillage"],
    ["2844", "Amortissements des autres matériels"],
    ["421", "Personnel, rémunérations dues"],
  ])("bloque un intitulé SYSCOHADA incompatible avec le compte %s", (account, label) => {
    const suggestion = suggestSyscohadaVariable(line(2, account, label));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.reason).toContain("Le numéro du compte et son libellé sont incohérents");
  });

  it.each([
    ["161", "Emprunts obligataires", "V211"],
    ["244", "Matériel et mobilier", "V105"],
    ["2844", "Amortissements du matériel et mobilier", "V105"],
  ])("accepte le libellé normalisé du compte %s", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(2, account, label));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe(expectedId);
  });

  it("affecte 421 aux avances et acomptes du personnel quand son intitulé est conforme", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "421", "Personnel, avances et acomptes"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V116");
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it("refuse le compte 110 non conforme au SYSCOHADA révisé et indique les comptes 121/129", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "110", "Report à nouveau créditeur"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.reason).toContain("compte 121");
  });

  it("reconnaît le report à nouveau créditeur SYSCOHADA 121", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "121", "Report à nouveau créditeur"));
    expect(suggestion.suggestedVariableId).toBe("V206");
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it("signale un conflit entre le compte 2844 et un libellé de marques", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "2844", "Amortissements des immobilisations incorporelles"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V105", "V101"]);
  });

  it.each([
    ["2811", "Amortissements des frais de développement", "V101"],
    ["2812", "Amortissements des brevets, licences, concessions et droits similaires", "V101"],
    ["2813", "Amortissements des logiciels et sites internet", "V101"],
    ["2814", "Amortissements des marques", "V101"],
    ["2815", "Amortissements du fonds commercial", "V101"],
    ["2816", "Amortissements du droit au bail", "V101"],
    ["2817", "Amortissements des investissements de création", "V101"],
    ["2818", "Amortissements des autres droits et valeurs incorporels", "V101"],
    ["2821", "Amortissements des terrains agricoles et forestiers", "V102"],
    ["2824", "Amortissements des travaux de mise en valeur des terrains", "V102"],
    ["2825", "Amortissements des terrains de gisement", "V102"],
    ["2831", "Amortissements des bâtiments industriels, agricoles, administratifs et commerciaux sur sol propre", "V103"],
    ["2832", "Amortissements des bâtiments industriels, agricoles, administratifs et commerciaux sur sol d'autrui", "V103"],
    ["2833", "Amortissements des ouvrages d'infrastructure", "V104"],
    ["2834", "Amortissements des aménagements, agencements et installations techniques", "V104"],
    ["2835", "Amortissements des aménagements de bureaux", "V104"],
    ["2837", "Amortissements des bâtiments industriels, agricoles et commerciaux mis en concession", "V103"],
    ["2838", "Amortissements des autres installations et agencements", "V104"],
    ["2841", "Amortissements du matériel et outillage industriel et commercial", "V105"],
    ["2842", "Amortissements du matériel et outillage agricole", "V105"],
    ["2843", "Amortissements du matériel d'emballage récupérable et identifiable", "V105"],
    ["2844", "Amortissements du matériel et mobilier", "V105"],
    ["2845", "Amortissements du matériel de transport", "V106"],
    ["2846", "Amortissements des actifs biologiques", "V105"],
    ["2847", "Amortissements des agencements et aménagements du matériel et des actifs biologiques", "V105"],
    ["2848", "Amortissements des autres matériels", "V105"],
  ])("reconnaît avec confiance élevée le libellé exact du compte correcteur %s", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(2, account, label));
    expect(suggestion.suggestedVariableId).toBe(expectedId);
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it("signale un conflit entre le compte 491 et un libellé de fournisseurs", () => {
    const suggestion = suggestSyscohadaVariable(line(2, "491", "Dépréciations des fournisseurs débiteurs"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V115", "V114"]);
  });

  it("signale le conflit entre le compte 2814 et un libellé de matériel au lieu de choisir une mauvaise rubrique", () => {
    const suggestion = suggestSyscohadaVariable(line(3, "2814", "Amortissements du matériel et outillage"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V101", "V105"]);
  });

  it("signale le conflit entre un compte de la famille 21 et un libellé de terrain", () => {
    const suggestion = suggestSyscohadaVariable(line(4, "211", "Terrains"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V101", "V102"]);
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
    const parent = suggestSyscohadaVariable(line(10, "249", "Matériel et actifs biologiques en cours"));
    expect(parent.status).toBe("ambigue");
    expect(parent.suggestedVariableId).toBeNull();
    expect(parent.candidates.map((candidate) => candidate.id)).toEqual(["V105", "V106"]);
  });

  it("isole les autres produits ordinaires de la classe 75 sans les classer en subventions ou en HAO", () => {
    expect(suggestSyscohadaVariable(line(2, "711", "Subventions d'exploitation")).suggestedVariableId).toBe("V320");
    expect(suggestSyscohadaVariable(line(3, "754", "Produits des cessions courantes d'immobilisations")).suggestedVariableId).toBe("V344");
    for (const account of ["2819", "2822", "2823", "2836", "2849", "2936", "6034", "6035", "708", "7091", "7092", "7095", "7098"]) {
      const suggestion = suggestSyscohadaVariable(line(4, account, "Compte absent du plan SYSCOHADA révisé"));
      expect(suggestion.suggestedVariableId).toBeNull();
    }
    expect(suggestSyscohadaVariable(line(4, "758", "Produits divers")).suggestedVariableId).toBe("V343");
    expect(suggestSyscohadaVariable(line(5, "7591", "Reprises de provisions pour risques d'exploitation à court terme")).suggestedVariableId).toBe("V351");
    expect(suggestSyscohadaVariable(line(6, "7791", "Reprises de provisions pour risques financières à court terme")).suggestedVariableId).toBe("V352");
    expect(suggestSyscohadaVariable(line(7, "8491", "Reprises de provisions pour risques HAO à court terme")).suggestedVariableId).toBe("V353");
    expect(suggestSyscohadaVariable(line(8, "8391", "Charges pour provisions pour risques HAO à court terme")).suggestedVariableId).toBe("V356");
  });

  it("signale le conflit entre la classe 64 et un libellé de rémunérations du personnel", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "641", "Rémunérations du personnel"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toContain("V318");
    expect(suggestion.candidates.map((candidate) => candidate.id)).toContain("V322");
  });

  it("signale le conflit entre la classe 64 et un libellé de charges sociales", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "645", "Charges sociales"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toContain("V318");
    expect(suggestion.candidates.map((candidate) => candidate.id)).toContain("V322");
  });

  it("reconnaît les charges de personnel SYSCOHADA dans la famille 66", () => {
    const suggestion = suggestSyscohadaVariable(line(6, "661", "Rémunérations du personnel"));
    expect(suggestion.suggestedVariableId).toBe("V322");
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it.each([
    ["401", "Fournisseurs", 100, 0, "V114", "Moyen"],
    ["411", "Clients", 0, 100, "V217", "Moyen"],
    ["521", "Banque", 0, 100, "V223", "Moyen"],
    ["421", "Personnel, avances et acomptes", 100, 0, "V116", "Élevé"],
    ["422", "Personnel, rémunérations dues", 0, 100, "V220", "Élevé"],
    ["431", "Organismes sociaux", 100, 0, "V116", "Moyen"],
  ])("reclasse un solde de tiers du côté opposé à sa nature normale (%s)", (account, label, debit, credit, expected, confidence) => {
    const suggestion = suggestSyscohadaVariable(line(8, account, label, {
      closing_debit: debit,
      closing_credit: credit,
    }));
    expect(suggestion.suggestedVariableId).toBe(expected);
    expect(suggestion.candidates[0]?.confidence).toBe(confidence);
  });

  it("ne donne pas une confiance élevée à un solde débiteur atypique de TVA facturée", () => {
    const unusual = suggestSyscohadaVariable(line(9, "4431", "TVA facturée sur ventes", {
      closing_debit: 100, closing_credit: 0,
    }));
    expect(unusual.suggestedVariableId).toBe("V116");
    expect(unusual.candidates[0]?.confidence).toBe("Moyen");
    const normalCredit = suggestSyscohadaVariable(line(10, "4449", "État, crédit de TVA à reporter", {
      closing_debit: 100, closing_credit: 0,
    }));
    expect(normalCredit.suggestedVariableId).toBe("V116");
    expect(normalCredit.candidates[0]?.confidence).toBe("Élevé");
  });

  it("classe les comptes de capitaux et dettes financières selon leur rubrique SYSCOHADA", () => {
    expect(suggestSyscohadaVariable(line(9, "1011", "Capital souscrit non appelé")).suggestedVariableId).toBe("V201");
    expect(suggestSyscohadaVariable(line(10, "1012", "Capital souscrit appelé non versé")).suggestedVariableId).toBe("V201");
    expect(suggestSyscohadaVariable(line(11, "1013", "Capital souscrit appelé versé non amorti")).suggestedVariableId).toBe("V201");
    expect(suggestSyscohadaVariable(line(12, "109", "Apporteurs capital souscrit non appelé")).suggestedVariableId).toBe("V202");
    expect(suggestSyscohadaVariable(line(14, "106", "Écarts de réévaluation")).suggestedVariableId).toBe("V204");
    expect(suggestSyscohadaVariable(line(13, "130", "Résultat net de l'exercice")).status).toBe("aucune");
    expect(suggestSyscohadaVariable(line(13, "130", "Résultat net de l'exercice")).suggestedVariableId).toBeNull();
    expect(suggestSyscohadaVariable(line(10, "102", "Capital par dotation")).suggestedVariableId).toBe("V201");
    expect(suggestSyscohadaVariable(line(11, "181", "Dettes liées à des participations")).suggestedVariableId).toBe("V211");
  });

  it("classe les dépréciations et créances HAO dans les postes d'actif correspondants", () => {
    expect(suggestSyscohadaVariable(line(12, "490", "Dépréciations des comptes fournisseurs")).suggestedVariableId).toBe("V114");
    expect(suggestSyscohadaVariable(line(13, "492", "Dépréciations des comptes personnel")).suggestedVariableId).toBe("V116");
    expect(suggestSyscohadaVariable(line(14, "4991", "Provisions pour risques d'exploitation à court terme")).suggestedVariableId).toBe("V228");
    expect(suggestSyscohadaVariable(line(15, "4997", "Provisions pour risques financiers à court terme")).suggestedVariableId).toBe("V227");
    expect(suggestSyscohadaVariable(line(16, "4998", "Provisions pour risques HAO à court terme")).suggestedVariableId).toBe("V216");
    expect(suggestSyscohadaVariable(line(16, "531", "Chèques postaux")).suggestedVariableId).toBe("V120");
    expect(suggestSyscohadaVariable(line(17, "552", "Monnaie électronique")).suggestedVariableId).toBe("V120");
    expect(suggestSyscohadaVariable(line(18, "561", "Crédits de trésorerie")).suggestedVariableId).toBe("V223");
    expect(suggestSyscohadaVariable(line(19, "564", "Escompte de crédits de campagne")).suggestedVariableId).toBe("V222");
    expect(suggestSyscohadaVariable(line(20, "565", "Escompte de crédits ordinaires")).suggestedVariableId).toBe("V222");
    expect(suggestSyscohadaVariable(line(21, "566", "Crédits de trésorerie, intérêts courus")).suggestedVariableId).toBe("V223");
    expect(suggestSyscohadaVariable(line(22, "585", "Virements de fonds")).suggestedVariableId).toBe("V120");
    expect(suggestSyscohadaVariable(line(23, "590", "Dépréciations des titres de placement")).suggestedVariableId).toBe("V118");
    const impairment = suggestSyscohadaVariable(line(24, "591", "Dépréciations des titres et valeurs à encaisser"));
    expect(impairment.status).toBe("ambigue");
    expect(impairment.suggestedVariableId).toBeNull();
    expect(impairment.candidates.map((candidate) => candidate.id)).toEqual(["V118", "V119"]);
    expect(suggestSyscohadaVariable(line(25, "592", "Dépréciations des comptes banques")).suggestedVariableId).toBe("V120");
    expect(suggestSyscohadaVariable(line(26, "599", "Provisions pour risques financiers à court terme")).suggestedVariableId).toBe("V227");
    expect(suggestSyscohadaVariable(line(14, "498", "Dépréciations des créances HAO")).suggestedVariableId).toBe("V110");
    expect(suggestSyscohadaVariable(line(15, "482", "Fournisseurs d'investissements, effets à payer")).suggestedVariableId).toBe("V216");
    expect(suggestSyscohadaVariable(line(16, "485", "Créances sur cessions d'immobilisations")).suggestedVariableId).toBe("V110");
    expect(suggestSyscohadaVariable(line(17, "477", "Produits constatés d'avance")).suggestedVariableId).toBe("V220");
    expect(suggestSyscohadaVariable(line(18, "476", "Charges constatées d'avance")).suggestedVariableId).toBe("V116");
    expect(suggestSyscohadaVariable(line(18, "4712", "Créditeurs divers")).suggestedVariableId).toBe("V220");
    expect(suggestSyscohadaVariable(line(19, "4781", "Différences de conversion actif")).suggestedVariableId).toBe("V122");
    expect(suggestSyscohadaVariable(line(20, "4782", "Augmentation des dettes - écart de conversion actif")).suggestedVariableId).toBe("V122");
    expect(suggestSyscohadaVariable(line(21, "4791", "Augmentation des créances - écart de conversion passif")).suggestedVariableId).toBe("V225");
    expect(suggestSyscohadaVariable(line(22, "4792", "Diminution des dettes - écart de conversion passif")).suggestedVariableId).toBe("V225");
  });

  it("signale un conflit lorsque le compte 486 porte à tort le libellé des charges constatées d’avance", () => {
    const suggestion = suggestSyscohadaVariable(line(21, "486", "Charges constatées d’avance"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V116"]);
  });
  it("bloque au contrôle serveur une affectation manuelle malgré un conflit code-libellé", () => {
    const result = aggregateMappedBalanceLines([
      line(30, "421", "Personnel, rémunérations dues", {
        opening_debit: 0, opening_credit: 0,
        closing_debit: 0, closing_credit: 0,
      }),
    ], {
      mapping: {
        opening_debit: 0, opening_credit: 1,
        closing_debit: 2, closing_credit: 3,
      },
      assignments: { 30: "V220" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(result.readyToCalculate).toBe(false);
    expect(result.issues.some((item) => item.includes("conflit entre le compte 421 et son libellé"))).toBe(true);
  });

  it.each([
    ["4287", "Personnel, produits à recevoir", "V116"],
    ["4387", "Organismes sociaux, produits à recevoir", "V116"],
    ["4492", "État, avances et acomptes versés sur impôts", "V116"],
    ["4495", "État, subventions d'exploitation à recevoir", "V116"],
  ])("classe les créances à recevoir de la classe 4 : %s", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(31, account, label));
    expect(suggestion.suggestedVariableId).toBe(expectedId);
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it("ne confond pas les représentants du personnel 425 avec les avances au personnel 421", () => {
    const representatives = suggestSyscohadaVariable(line(2, "425", "Représentants du personnel"));
    expect(representatives.suggestedVariableId).toBe("V220");
    expect(representatives.candidates[0]?.confidence).toBe("Élevé");
    const advances = suggestSyscohadaVariable(line(3, "421", "Personnel, avances et acomptes"));
    expect(advances.suggestedVariableId).toBe("V116");
  });

  it.each([
    ["4441", "État, TVA due", "V219"],
    ["4449", "État, crédit de TVA à reporter", "V116"],
    ["4486", "État, charges à payer", "V219"],
    ["4487", "État, produits à recevoir", "V116"],
  ])("distingue les dettes et créances de l'État : %s", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(4, account, label));
    expect(suggestion.suggestedVariableId).toBe(expectedId);
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it("ne classe pas automatiquement le compte 104 temporaire dans le capital", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "1042", "Compte de l'exploitant, opérations courantes"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates[0]?.id).toBe("V201");
  });

  it.each(["3871", "3872", "388", "398"])("demande la nature du stock pour le compte %s", (account) => {
    const suggestion = suggestSyscohadaVariable(line(6, account, "Stock ou dépréciation en consignation"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V111", "V112", "V113"]);
  });

  it.each([
    ["4788", "Différences compensées par couverture de change", "V122"],
    ["4798", "Différences compensées par couverture de change", "V225"],
  ])("classe les écarts de conversion couverts selon leur famille : %s", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(23, account, label));
    expect(suggestion.suggestedVariableId).toBe(expectedId);
    expect(suggestion.candidates[0]?.confidence).toBe("Moyen");
  });

  it("ne confond pas les dépréciations 591 de titres et valeurs à encaisser", () => {
    const suggestion = suggestSyscohadaVariable(line(8, "591", "Dépréciations des titres et valeurs à encaisser"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V118", "V119"]);
  });

  it("ne mappe pas les dépréciations 594 des instruments de trésorerie aux disponibilités", () => {
    const suggestion = suggestSyscohadaVariable(line(9, "594", "Dépréciations des comptes d'instruments de trésorerie"));
    expect(suggestion.status).toBe("aucune");
    expect(suggestion.suggestedVariableId).toBeNull();
  });

  it.each([
    ["2391", "Bâtiments en cours", "V103"],
    ["2392", "Installations techniques en cours", "V104"],
    ["2393", "Aménagements et agencements en cours", "V104"],
    ["2491", "Matériel et outillage industriel et commercial en cours", "V105"],
    ["2492", "Matériel et outillage agricole en cours", "V105"],
    ["2493", "Matériel d'emballage récupérable et identifiable en cours", "V105"],
    ["2494", "Matériel et mobilier de bureau en cours", "V105"],
    ["2495", "Matériel de transport en cours", "V106"],
    ["2496", "Actifs biologiques en cours", "V105"],
    ["2497", "Agencements et aménagements du matériel et des actifs biologiques en cours", "V105"],
    ["2498", "Autres matériels en cours", "V105"],
  ])("affecte les immobilisations en cours à la bonne rubrique : %s", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(16, account, label));
    expect(suggestion.suggestedVariableId).toBe(expectedId);
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it.each([
    ["2931", "Dépréciations des bâtiments industriels, agricoles, administratifs et commerciaux sur sol propre", "V103"],
    ["2932", "Dépréciations des bâtiments industriels, agricoles, administratifs et commerciaux sur sol d'autrui", "V103"],
    ["2933", "Dépréciations des ouvrages d'infrastructures", "V104"],
    ["2934", "Dépréciations des aménagements, agencements et installations techniques", "V104"],
    ["2935", "Dépréciations des aménagements de bureaux", "V104"],
    ["2937", "Dépréciations des bâtiments industriels, agricoles et commerciaux mis en concession", "V103"],
    ["2938", "Dépréciations des autres installations et agencements", "V104"],
  ])("affecte les dépréciations des immobilisations à la bonne rubrique : %s", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(17, account, label));
    expect(suggestion.suggestedVariableId).toBe(expectedId);
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it.each([
    ["2941", "Dépréciations du matériel et outillage industriel et commercial", "V105"],
    ["2942", "Dépréciations du matériel et outillage agricole", "V105"],
    ["2943", "Dépréciations du matériel d'emballage récupérable et identifiable", "V105"],
    ["2944", "Dépréciations du matériel et mobilier", "V105"],
    ["2945", "Dépréciations du matériel de transport", "V106"],
    ["2946", "Dépréciations des actifs biologiques", "V105"],
    ["2947", "Dépréciations des agencements et aménagements du matériel et des actifs biologiques", "V105"],
    ["2948", "Dépréciations des autres matériels", "V105"],
  ])("affecte les dépréciations du matériel au bon poste : %s", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(19, account, label));
    expect(suggestion.suggestedVariableId).toBe(expectedId);
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it("exige une ventilation du compte 2949 entre matériel et transport en cours", () => {
    const suggestion = suggestSyscohadaVariable(line(20, "2949", "Dépréciations du matériel en cours"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V105", "V106"]);
  });

  it.each([
    ["251", "Avances et acomptes versés sur immobilisations incorporelles"],
    ["252", "Avances et acomptes versés sur immobilisations corporelles"],
    ["2951", "Dépréciations des avances et acomptes versés sur immobilisations incorporelles"],
    ["2952", "Dépréciations des avances et acomptes versés sur immobilisations corporelles"],
  ])("affecte les avances sur immobilisations et leurs dépréciations à V124 : %s", (account, label) => {
    const suggestion = suggestSyscohadaVariable(line(21, account, label));
    expect(suggestion.suggestedVariableId).toBe("V124");
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

  it("agrège les avances sur immobilisations et déduit leurs dépréciations dans V124", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "251", "Avances et acomptes versés sur immobilisations incorporelles", {
        closing_debit: 100, closing_credit: 0,
      }),
      line(3, "2951", "Dépréciations des avances et acomptes versés sur immobilisations incorporelles", {
        closing_debit: 0, closing_credit: 10,
      }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V124", 3: "V124" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(result.readyToCalculate).toBe(true);
    expect(result.variables["V124"]).toBe(90);
  });

  it("inclut les avances sur immobilisations dans l'actif immobilisé net", () => {
    const result = deriveFinancialVariables({
      V101: 10, V102: 20, V103: 0, V104: 0, V105: 0, V106: 0, V108: 5, V124: 7,
    });
    expect(result.variables["V107"]).toBe(20);
    expect(result.variables["V109"]).toBe(42);
  });

  it("exige une ventilation du compte 2939 entre bâtiments et installations en cours", () => {
    const suggestion = suggestSyscohadaVariable(line(18, "2939", "Dépréciations des bâtiments et installations en cours"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V103", "V104"]);
  });

  it.each([
    ["541", "Options de taux d'intérêt", "V120"],
    ["594", "Dépréciations des comptes d'instruments de trésorerie", "V120"],
    ["2936", "Dépréciations des autres installations", "V104"],
  ])("bloque une affectation manuelle d'un compte non pris en charge : %s", (account, label, variableId) => {
    const result = aggregateMappedBalanceLines([
      line(15, account, label, {
        closing_debit: 100, closing_credit: 0,
      }),
    ], {
      mapping: closingMapping,
      assignments: { 15: variableId },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(result.readyToCalculate).toBe(false);
    expect(result.issues.some((issue) => issue.includes("ne dispose pas d'une variable financière directe"))).toBe(true);
  });

  it("bloque un solde débiteur anormal d'un crédit de trésorerie", () => {
    const result = aggregateMappedBalanceLines([
      line(16, "561", "Crédits de trésorerie", {
        closing_debit: 50, closing_credit: 0,
      }),
    ], {
      mapping: closingMapping,
      assignments: { 16: "V223" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(result.readyToCalculate).toBe(false);
    expect(result.issues.some((issue) => issue.includes("solde débiteur anormal"))).toBe(true);
  });

  it("bloque un solde créditeur anormal de caisse au lieu de le compenser avec la banque", () => {
    const result = aggregateMappedBalanceLines([
      line(10, "521", "Banque", { closing_debit: 100, closing_credit: 0 }),
      line(11, "571", "Caisse", { closing_debit: 0, closing_credit: 20 }),
    ], {
      mapping: closingMapping,
      assignments: { 10: "V120", 11: "V120" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(result.readyToCalculate).toBe(false);
    expect(result.issues.some((issue) => issue.includes("solde créditeur anormal"))).toBe(true);
    expect(result.variables["V120"]).toBe(100);
  });

  it("refuse les subdivisions 483 et 486 absentes du plan SYSCOHADA révisé", () => {
    for (const account of ["483", "486"]) {
      const suggestion = suggestSyscohadaVariable(line(12, account, "Compte non reconnu"));
      expect(suggestion.status).toBe("aucune");
      expect(suggestion.suggestedVariableId).toBeNull();
    }
  });

  it("affecte les amortissements à caractère financier 687 au résultat financier, pas au résultat d'exploitation", () => {
    const financial = suggestSyscohadaVariable(line(13, "687", "Dotations aux amortissements à caractère financier"));
    expect(financial.suggestedVariableId).toBe("V332");
    expect(financial.candidates[0]?.confidence).toBe("Élevé");
    const operating = suggestSyscohadaVariable(line(14, "681", "Dotations aux amortissements d'exploitation"));
    expect(operating.suggestedVariableId).toBe("V326");
  });

  it("ne propose pas les instruments de trésorerie de la classe 54 comme disponibilités", () => {
    const suggestion = suggestSyscohadaVariable(line(7, "54", "Instruments de trésorerie"));
    expect(suggestion.status).toBe("aucune");
    expect(suggestion.suggestedVariableId).toBeNull();
  });

  it.each([
    ["44", "État et collectivités publiques", "V219"],
    ["428", "Personnel, charges à payer et produits à recevoir", "V220"],
    ["58", "Régies d'avances, accréditifs et virements internes", "V120"],
  ])("bloque au contrôle serveur une affectation manuelle d'un compte collectif %s", (account, label, variableId) => {
    const result = aggregateMappedBalanceLines([
      line(40, account, label, {
        opening_debit: 0, opening_credit: 0,
        closing_debit: 0, closing_credit: 0,
      }),
    ], {
      mapping: {
        opening_debit: 0, opening_credit: 1,
        closing_debit: 2, closing_credit: 3,
      },
      assignments: { 40: variableId },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(result.readyToCalculate).toBe(false);
    expect(result.issues.some((issue) => issue.includes("compte collectif"))).toBe(true);
  });

  it("refuse les affectations entre classes comptables et états financiers incompatibles", () => {
    const result = aggregateMappedBalanceLines([
      line(30, "401", "Fournisseurs", { closing_debit: 0, closing_credit: 100 }),
      line(31, "701", "Ventes de marchandises", { closing_debit: 0, closing_credit: 100 }),
    ], {
      mapping: closingMapping,
      assignments: { 30: "V301", 31: "V101" },
      periodType: "periodique",
      periodMonths: 1,
    });
    expect(result.variables["V301"]).toBeUndefined();
    expect(result.variables["V101"]).toBeUndefined();
    expect(result.issues.some((item) => item.includes("classe 4"))).toBe(true);
    expect(result.issues.some((item) => item.includes("classe 7"))).toBe(true);
  });

  it("sépare les fournisseurs d'immobilisations des fournisseurs d'exploitation", () => {
    const credit = suggestSyscohadaVariable(line(2, "404", "Fournisseurs acquisitions courantes d'immobilisations", { closing_debit: 0, closing_credit: 100 }));
    const debit = suggestSyscohadaVariable(line(3, "404", "Fournisseurs acquisitions courantes d'immobilisations", { closing_debit: 100, closing_credit: 0 }));
    expect(credit.suggestedVariableId).toBe("V216");
    expect(debit.status).toBe("aucune");
    expect(debit.reason).toContain("solde débiteur");
  });
  it("classe les dettes liées à des participations selon leur solde, mais exige une revue des comptes de liaison", () => {
    const creditDebt = suggestSyscohadaVariable(line(18, "181", "Dettes liées à des participations", { closing_debit: 0, closing_credit: 50 }));
    expect(creditDebt.suggestedVariableId).toBe("V211");
    expect(creditDebt.candidates[0]?.confidence).toBe("Élevé");

    const debitDebt = suggestSyscohadaVariable(line(19, "181", "Dettes liées à des participations", { closing_debit: 50, closing_credit: 0 }));
    expect(debitDebt.suggestedVariableId).toBe("V116");
    expect(debitDebt.candidates[0]?.confidence).toBe("Moyen");

    const liaison = suggestSyscohadaVariable(line(20, "184", "Compte permanent bloqué", { closing_debit: 50, closing_credit: 0 }));
    expect(liaison.status).toBe("ambigue");
    expect(liaison.suggestedVariableId).toBeNull();
    expect(liaison.candidates.map((candidate) => candidate.id)).toEqual(["V116", "V211", "V220"]);
  });

  it("laisse les comptes de liaison 184 à 188 en revue manuelle quel que soit leur solde", () => {
    for (const account of ["184", "185", "186", "187", "188"]) {
      for (const balance of [
        { closing_debit: 50, closing_credit: 0 },
        { closing_debit: 0, closing_credit: 50 },
      ]) {
        const suggestion = suggestSyscohadaVariable(line(18, account, "Compte de liaison", balance));
        expect(suggestion.status).toBe("ambigue");
        expect(suggestion.suggestedVariableId).toBeNull();
      }
    }
  });

  it("intègre les ventes accessoires 707 au chiffre d'affaires et les transferts 781 à la valeur ajoutée sans double comptage", () => {
    const derived = deriveFinancialVariables({
      V301: 100, V302: 10, V303: 0,
      V305: 200, V306: 300, V307: 0, V308: 0, V309: 40, V320: 0, V343: 0,
      V325: 20, V344: 0, V345: 0, V349: 0, V312: 0, V313: 0, V314: 0, V315: 0,
      V316: 0, V317: 0, V318: 0, V319: 0, V322: 100, V350: 0,
      V324: 5, V326: 7,
    });
    expect(derived.variables["V310"]).toBe(640);
    expect(derived.variables["V321"]).toBe(650);
    expect(derived.variables["V323"]).toBe(550);
    expect(derived.variables["V327"]).toBe(548);
  });


  it("calcule la CAF additive en neutralisant les cessions courantes et les éléments non encaissables", () => {
    const result = deriveFinancialVariables({
      V342: 1000, V326: 100, V332: 20, V347: 5,
      V324: 10, V329: 2, V346: 3, V337: 30, V345: 40,
      V335: 20, V344: 15, V325: 11, V330: 12, V348: 13, V349: 14, V350: 0,
    });
    expect(result.variables["V401"]).toBe(1131);
  });

  it("préserve les provisions à court terme dans la CAF et neutralise uniquement les dépréciations", () => {
    const result = deriveFinancialVariables({
      V301: 0, V302: 0, V303: 0, V305: 0, V306: 0, V307: 0, V308: 0, V309: 0,
      V320: 0, V343: 0, V344: 0, V345: 0, V349: 0, V350: 0, V351: 100,
      V325: 0, V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0, V318: 0, V319: 0, V322: 0,
      V324: 0, V326: 0, V354: 40,
      V328: 0, V329: 0, V330: 0, V352: 50, V331: 0, V332: 0, V355: 30,
      V335: 0, V336: 0, V346: 0, V348: 0, V353: 25, V337: 0, V338: 0, V347: 0, V356: 20,
      V340: 0, V341: 0,
    });
    expect(result.variables["V321"]).toBe(100);
    expect(result.variables["V327"]).toBe(60);
    expect(result.variables["V333"]).toBe(20);
    expect(result.variables["V339"]).toBe(5);
    expect(result.variables["V342"]).toBe(85);
    expect(result.variables["V401"]).toBe(85);
  });

  it("conserve les soldes d'ouverture pour la traçabilité et les contrôles", () => {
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

  it("ne considère pas les soldes d'ouverture complets si une ligne de bilan est non affectée ou exclue", () => {
    const mapping: BalanceColumnMapping = {
      account_number: 0, account_label: 1,
      opening_debit: 2, opening_credit: 3,
      period_debit: 4, period_credit: 5,
      closing_debit: 6, closing_credit: 7,
    };
    const rows = [
      line(2, "401", "Fournisseurs", { opening_debit: 0, opening_credit: 100, period_debit: 0, period_credit: 20, closing_debit: 0, closing_credit: 120 }),
      line(3, "411", "Clients", { opening_debit: 80, opening_credit: 0, period_debit: 20, period_credit: 0, closing_debit: 100, closing_credit: 0 }),
    ];
    const unmapped = aggregateMappedBalanceLines(rows, {
      mapping, assignments: { 2: "V218" }, periodType: "periodique", periodMonths: 1,
    });
    expect(unmapped.openingBalancesComplete).toBe(false);

    const excluded = aggregateMappedBalanceLines(rows, {
      mapping, assignments: { 2: "V218", 3: "V115" },
      excludedSourceRows: [3], exclusionReasons: { 3: "Ligne exclue après contrôle" },
      periodType: "periodique", periodMonths: 1,
    });
    expect(excluded.openingBalancesComplete).toBe(false);
  });

  it("préserve la complétude des soldes d'ouverture quand le compte 13 est exclu du mapping", () => {
    const mapping: BalanceColumnMapping = {
      account_number: 0, account_label: 1,
      opening_debit: 2, opening_credit: 3,
      period_debit: 4, period_credit: 5,
      closing_debit: 6, closing_credit: 7,
    };
    const aggregation = aggregateMappedBalanceLines([
      line(2, "101", "Capital social", {
        opening_debit: 0, opening_credit: 40_000_000,
        period_debit: 0, period_credit: 0,
        closing_debit: 0, closing_credit: 40_000_000,
      }),
      line(3, "131", "Résultat net : bénéfice reporté des périodes antérieures", {
        opening_debit: 0, opening_credit: 7_670_000,
        period_debit: 0, period_credit: 0,
        closing_debit: 0, closing_credit: 7_670_000,
      }),
    ], {
      mapping, assignments: { 2: "V201" },
      excludedSourceRows: [3],
      exclusionReasons: { 3: "Résultat net reconstitué depuis les mouvements mensuels" },
      periodType: "periodique", periodMonths: 1,
    });

    expect(aggregation.openingBalancesComplete).toBe(true);
    expect(aggregation.variables.V207).toBeUndefined();
  });

  it("conserve la durée réelle d'une balance périodique couvrant plusieurs mois", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "701", "Ventes de marchandises", { period_debit: 0, period_credit: 100 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 2: "V301" },
      periodType: "periodique",
      periodMonths: 6,
    });
    expect(aggregation.durationMonths).toBe(6);
  });

  it("agrège les comptes 75 dans la variable dédiée aux autres produits ordinaires", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "758", "Produits divers", { period_debit: 0, period_credit: 200 }),
      line(3, "711", "Subventions d'exploitation", { period_debit: 0, period_credit: 100 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 2: "V343", 3: "V320" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.variables["V343"]).toBe(200);
    expect(aggregation.variables["V320"]).toBe(100);
  });

  it("affecte distinctement les comptes 754, 758 et 759 à leurs rubriques SYSCOHADA", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "7541", "Cession courante d'immobilisation incorporelle", { period_debit: 0, period_credit: 120 }),
      line(3, "7588", "Autres produits divers", { period_debit: 0, period_credit: 80 }),
      line(4, "7593", "Reprise de dépréciation des stocks", { period_debit: 0, period_credit: 30 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 2: "V344", 3: "V343", 4: "V350" },
      periodType: "annuelle",
      periodMonths: 12,
    });

    expect(aggregation.readyToCalculate).toBe(true);
    expect(aggregation.variables["V344"]).toBe(120);
    expect(aggregation.variables["V343"]).toBe(80);
    expect(aggregation.variables["V350"]).toBe(30);
    expect(aggregation.issues).toHaveLength(0);
  });

  it("intègre les reprises 759 dans la valeur ajoutée puis les neutralise dans la CAF additive", () => {
    const derived = deriveFinancialVariables({
      V304: 100, V311: 0, V309: 0, V320: 0, V343: 0, V344: 0, V350: 30, V325: 0,
      V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0, V318: 0, V319: 0, V345: 0,
      V322: 10, V324: 5, V329: 0, V346: 0, V349: 0, V326: 2, V333: 0, V339: 0, V340: 0, V341: 0,
      V342: 113, V332: 0, V347: 0, V337: 0, V335: 0, V330: 0, V348: 0,
    });
    expect(derived.variables["V321"]).toBe(130);
    expect(derived.variables["V323"]).toBe(120);
    expect(derived.variables["V327"]).toBe(123);
    expect(derived.variables["V401"]).toBe(80);
  });

  it("réintègre les charges HAO non décaissables 839 dans la CAF additive", () => {
    const derived = deriveFinancialVariables({
      V342: 100, V347: 25, V326: 0, V332: 0, V324: 0, V329: 0,
      V346: 0, V350: 0, V337: 0, V345: 0, V335: 0, V344: 0,
      V325: 0, V330: 0, V348: 0, V349: 0,
    });
    expect(derived.variables["V401"]).toBe(125);
  });

  it("neutralise les reprises 779 et 849 dans la CAF sans les confondre avec les produits financiers et HAO", () => {
    const derived = deriveFinancialVariables({
      V327: 0, V328: 12, V329: 16, V331: 0, V332: 0,
      V336: 8, V346: 10, V338: 0, V347: 0, V350: 0, V337: 0, V335: 0, V348: 0,
      V340: 0, V341: 0, V324: 0, V326: 0, V344: 0, V345: 0, V325: 0, V330: 0, V349: 0,
    });

    expect(derived.variables["V333"]).toBe(28);
    expect(derived.variables["V339"]).toBe(18);
    expect(derived.variables["V342"]).toBe(46);
    expect(derived.variables["V401"]).toBe(20);
  });

  it.each([
    ["293", ["V103", "V104"]],
    ["294", ["V105", "V106"]],
  ])("exige le détail des comptes collectifs de dépréciation %s", (account, expectedCandidates) => {
    const suggestion = suggestSyscohadaVariable(line(5, account, "Dépréciations d'immobilisations"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(expectedCandidates);
  });

  it("preserves a supplied net-income balance on a monthly period", () => {
    const withResult = deriveFinancialVariables({ V207: 25, V342: 10 }, [], "periodique");
    expect(withResult.variables["V207"]).toBe(25);
    expect(withResult.missingIds).not.toContain("V207");

    const withoutResult = deriveFinancialVariables({ V342: 10 }, [], "periodique");
    expect(withoutResult.missingIds).toContain("V207");
  });

  it("calcule la CAF additive selon le référentiel maître FISFIN V1", () => {
    const derived = deriveFinancialVariables({
      V342: 100, V326: 10, V332: 5, V324: 2, V329: 1, V337: 3, V335: 4,
      V344: 0, V345: 0, V346: 0, V347: 0, V348: 0, V349: 0, V350: 0, V325: 0, V330: 0,
    });
    expect(derived.variables["V401"]).toBe(111);
  });

  it("bloque une affectation HAO du compte 758", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "758", "Produits divers", { period_debit: 0, period_credit: 200 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 2: "V336" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.readyToCalculate).toBe(false);
    expect(aggregation.issues.join(" ")).toContain("doit être affecté à V343");
  });

  it.each(["111", "112", "113", "118"])("classe les réserves %s en V205", (accountNumber) => {
    expect(suggestSyscohadaVariable(line(2, accountNumber, "Réserves")).suggestedVariableId).toBe("V205");
  });

  it.each(["121", "129"])("classe le compte de report à nouveau %s en V206", (accountNumber) => {
    const suggestion = suggestSyscohadaVariable(line(3, accountNumber, "Report à nouveau"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V206");
  });

  it.each(["130", "139"])("ne propose pas le compte de résultat %s comme source directe de V207", (accountNumber) => {
    const suggestion = suggestSyscohadaVariable(line(3, accountNumber, "Résultat net de l'exercice"));
    expect(suggestion.status).toBe("aucune");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.reason).toContain("recalculé par FISFIN");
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
    ["391", "Dépréciations des stocks de marchandises", "V111"],
    ["392", "Dépréciations des stocks de matières premières", "V112"],
    ["394", "Dépréciations des produits en cours", "V113"],
    ["602", "Achats matières et fournitures", "V312"],
    ["641", "Impôts et taxes directs", "V318"],
    ["645", "Autres impôts et taxes", "V318"],
    ["661", "Rémunérations directes du personnel", "V322"],
    ["664", "Charges sociales", "V322"],
    ["6591", "Charges pour provisions pour risques à court terme d'exploitation", "V354"],
    ["6593", "Charges pour dépréciations des stocks", "V326"],
    ["6791", "Charges pour provisions pour risques financières à court terme", "V355"],
    ["6795", "Charges pour dépréciations financières", "V332"],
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
    ["7791", "Reprises de provisions pour risques financières à court terme", "V352"],
    ["7795", "Reprises de dépréciations financières", "V329"],
    ["791", "Reprises de provisions d'exploitation", "V324"],
    ["7591", "Reprises de provisions pour risques d'exploitation à court terme", "V351"],
    ["7593", "Reprises de dépréciations des stocks", "V350"],
    ["7795", "Reprises de dépréciations financières", "V329"],
    ["848", "Transferts de charges HAO", "V348"],
    ["8491", "Reprises de provisions pour risques HAO à court terme", "V353"],
    ["8493", "Reprises de dépréciations HAO", "V346"],
    ["8391", "Charges pour provisions pour risques HAO à court terme", "V356"],
    ["8393", "Charges pour dépréciations HAO", "V347"],
    ["851", "Dotations HAO", "V347"],
    ["861", "Reprises HAO", "V346"],
    ["654", "Valeurs comptables des cessions courantes", "V345"],
    ["754", "Produits des cessions courantes d'immobilisations", "V344"],
    ["777", "Gains sur cessions de titres de placement", "V328"],
    ["799", "Reprises de subventions d’investissement", "V349"],
    ["8493", "Reprises de dépréciations HAO", "V346"],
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

  it.each([
    ["659", ["V326", "V354"]],
    ["679", ["V332", "V355"]],
    ["839", ["V347", "V356"]],
    ["759", ["V350", "V351"]],
    ["779", ["V329", "V352"]],
    ["849", ["V346", "V353"]],
  ])("refuse le compte agrégé %s sans détail du sous-compte pour la CAF", (accountNumber, expectedCandidates) => {
    const suggestion = suggestSyscohadaVariable(line(2, accountNumber, "Compte agrégé de dépréciations et provisions"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(expectedCandidates);
    expect(suggestion.reason).toContain("sous-compte");
  });

  it("refuse une affectation manuelle d'un compte provisionné agrégé à trois chiffres", () => {
    const aggregation = aggregateMappedBalanceLines([
      line(2, "659", "Charges pour dépréciations et provisions", { period_debit: 100, period_credit: 0 }),
    ], {
      mapping: { period_debit: 0, period_credit: 1 },
      assignments: { 2: "V326" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(aggregation.readyToCalculate).toBe(false);
    expect(aggregation.issues.join(" ")).toContain("détaillé par sous-compte");
  });

  it("ne confond pas les comptes de personnel français avec les comptes SYSCOHADA de taxes", () => {
    for (const [accountNumber, label] of [["641", "Rémunérations du personnel"], ["645", "Charges sociales"]]) {
      const suggestion = suggestSyscohadaVariable(line(2, accountNumber, label));
      expect(suggestion.status).toBe("ambigue");
      expect(suggestion.suggestedVariableId).toBeNull();
      expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V318", "V322"]);
    }
  });

  it("explique les affectations nettes des comptes correcteurs 2844 et 491", () => {
    const depreciation = suggestSyscohadaVariable(line(2, "2844", "Amortissements du matériel et outillage"));
    expect(depreciation.suggestedVariableId).toBe("V105");
    expect(depreciation.candidates[0]?.confidence).toBe("Élevé");
    expect(depreciation.reason).toContain("valeur nette comptable");

    const impairment = suggestSyscohadaVariable(line(3, "491", "Dépréciations des comptes clients"));
    expect(impairment.suggestedVariableId).toBe("V115");
    expect(impairment.candidates[0]?.confidence).toBe("Élevé");
    expect(impairment.reason).toContain("valeur nette");
  });

  it("demande une confirmation lorsque le sous-compte d'amortissement et le libellé se contredisent", () => {
    const suggestion = suggestSyscohadaVariable(line(5, "2813", "Amortissements constructions"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toEqual(["V101", "V103"]);
  });

  it("affecte les reprises de subventions d'investissement 799 au poste dédié", () => {
    const suggestion = suggestSyscohadaVariable(line(6, "799", "Reprises de subventions d'investissement"));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe("V349");
  });

  it("signale le conflit entre le compte 295 et un libellé de dépréciation du matériel de transport", () => {
    const suggestion = suggestSyscohadaVariable(line(6, "295", "Dépréciations du matériel de transport"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.candidates.map((candidate) => candidate.id)).toContain("V124");
    expect(suggestion.candidates.map((candidate) => candidate.id)).toContain("V106");
  });

  it("refuse le numéro 110 non conforme malgré un libellé de report à nouveau", () => {
    const suggestion = suggestSyscohadaVariable(line(6, "110", "Report à nouveau créditeur"));
    expect(suggestion.status).toBe("ambigue");
    expect(suggestion.suggestedVariableId).toBeNull();
    expect(suggestion.reason).toContain("compte 121");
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
    expect(result.issues[0]).toContain("sous-total calculé");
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

  it("bloque un solde débiteur sur les fournisseurs d'immobilisations", () => {
    const credit = aggregateMappedBalanceLines([
      line(2, "404", "Fournisseurs d'immobilisations", { closing_debit: 0, closing_credit: 100 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V216" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    const debit = aggregateMappedBalanceLines([
      line(3, "404", "Fournisseurs d'immobilisations", { closing_debit: 100, closing_credit: 0 }),
    ], {
      mapping: closingMapping,
      assignments: { 3: "V216" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(credit.variables.V216).toBe(100);
    expect(debit.readyToCalculate).toBe(false);
    expect(debit.issues.some((issue) => issue.includes("compte 404 fournisseur d'immobilisations présente un solde débiteur"))).toBe(true);
  });

  it("bloque une affectation manuelle contraire au code ou au libellé SYSCOHADA", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "601", "Achats de marchandises", { period_debit: 100, period_credit: 0 }),
      line(3, "211", "Terrains", { closing_debit: 50, closing_credit: 0 }),
      line(4, "70", "Chiffre d'affaires", { period_debit: 0, period_credit: 50 }),
    ], {
      mapping: { ...closingMapping, period_debit: 4, period_credit: 5 },
      assignments: { 2: "V312", 3: "V102", 4: "V310" },
      periodType: "annuelle",
      periodMonths: 12,
    });
    expect(result.readyToCalculate).toBe(false);
    expect(result.issues.some((issue) => issue.includes("confiance élevée"))).toBe(true);
    expect(result.issues.some((issue) => issue.includes("conflit entre le compte 211 et son libellé"))).toBe(true);
    expect(result.issues.some((issue) => issue.includes("V310 est un sous-total calculé"))).toBe(true);
    expect(result.variables.V312).toBeUndefined();
    expect(result.variables.V102).toBeUndefined();
    expect(result.variables.V310).toBeUndefined();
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
      V101: 10, V102: 20, V103: 30, V104: 4, V105: 5, V106: 6, V108: 7, V124: 0,
      V110: 8, V111: 1, V112: 2, V113: 3, V114: 4, V115: 5, V116: 6,
      V118: 2, V119: 3, V120: 4, V122: 1,
      V201: 100, V202: 5, V203: 2, V204: 1, V205: 3, V206: -2, V207: 10, V208: 4, V209: 1,
      V211: 20, V212: 5, V213: 2, V216: 1, V217: 2, V218: 3, V219: 4, V220: 5,
      V222: 2, V223: 3, V225: 0,
      V301: 100, V302: 40, V303: 5, V305: 20, V306: 30, V307: 5, V308: 2, V309: 3, V320: 2, V343: 0, V350: 0,
      V312: 10, V313: 1, V314: 2, V315: 1, V316: 2, V317: 3, V318: 1, V319: 2, V322: 30,
      V324: 2, V325: 1, V326: 5, V328: 4, V329: 1, V330: 2, V331: 3, V332: 1,
      V344: 0, V345: 0, V346: 0, V347: 0, V348: 0, V349: 0, V350: 0,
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

  it("classe les reprises 799 en résultat d'exploitation et non en résultat financier", () => {
    const result = deriveFinancialVariables({
      V323: 100, V324: 5, V325: 0, V326: 10, V349: 7,
      V328: 3, V329: 0, V330: 0, V331: 1, V332: 0,
    });
    expect(result.variables["V327"]).toBe(102);
    expect(result.variables["V333"]).toBe(2);
    expect(result.variables["V334"]).toBe(104);
  });

  it("inclut les produits accessoires 707 dans le chiffre d'affaires et la valeur ajoutée", () => {
    const result = deriveFinancialVariables({
      V301: 100, V302: 40, V303: 5,
      V305: 20, V306: 30, V307: 5, V308: 2, V309: 7, V320: 0, V343: 0, V344: 0, V345: 0, V350: 0, V325: 0,
      V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0, V318: 0, V319: 0,
    });
    expect(result.variables["V310"]).toBe(157);
    expect(result.variables["V321"]).toBe(119);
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
      V301: 0, V302: 0, V303: 0, V305: 0, V306: 0, V307: 0, V308: 0, V309: 0, V320: 0, V343: 0, V350: 0,
      V312: 0, V313: 0, V314: 0, V315: 0, V316: 0, V317: 0, V318: 0, V319: 0, V322: 0,
      V324: 0, V325: 0, V326: 0, V328: 0, V329: 0, V330: 0, V331: 0, V332: 0,
      V335: 0, V336: 0, V337: 0, V338: 0, V340: 0, V341: 0,
      V344: 0, V345: 0, V346: 0, V347: 0, V348: 0, V349: 0,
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
      V124: 0,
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

describe("Monthly-period safeguards", () => {
  it("does not derive an annual balance-sheet result from one isolated monthly income statement", () => {
    const result = deriveFinancialVariables({ V342: 75 }, [], "periodique");
    expect(result.variables["V207"]).toBeUndefined();
    expect(result.variables["V210"]).toBeUndefined();
    expect(result.missingIds).toContain("V207");
  });

  it("reconstruit le résultat mensuel sans le confondre avec le résultat cumulé au bilan", () => {
    const lines = [
      line(2, "101", "Capital social", { closing_credit: 15_000_000 }),
      line(3, "106", "Écarts de réévaluation", { closing_credit: 2_000_000 }),
      line(4, "164", "Emprunts", { closing_credit: 8_000_000 }),
      line(5, "221", "Terrains", { closing_debit: 5_000_000 }),
      line(6, "244", "Matériel et mobilier", { closing_debit: 10_000_000 }),
      line(7, "311", "Marchandises", { closing_debit: 8_000_000 }),
      line(8, "401", "Fournisseurs", { closing_credit: 3_658_000 }),
      line(9, "411", "Clients", { closing_debit: 5_816_000 }),
      line(10, "422", "Personnel, rémunérations dues", { closing_credit: 1_100_000 }),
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
      2: "V201", 3: "V204", 4: "V211", 5: "V102", 6: "V105", 7: "V111",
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
    const result = deriveFinancialVariables(aggregation.variables, absent, "periodique");

    expect(result.variables["V304"]).toBe(2_250_000);
    expect(result.variables["V310"]).toBe(6_450_000);
    expect(result.variables["V321"]).toBe(3_025_000);
    expect(result.variables["V323"]).toBe(1_875_000);
    expect(result.variables["V342"]).toBe(1_775_000);
    expect(result.variables["V207"]).toBeUndefined();
    expect(result.missingIds).toContain("V207");
    expect(result.variables["V226"]).toBeUndefined();
  });
});

describe("Corrections de compatibilité des anciennes affectations SYSCOHADA", () => {
  it("réaffecte les anciennes affectations erronées sans toucher aux lignes exclues ni aux reprises déjà bien classées", () => {
    const result = normalizeLegacySyscohadaAssignments([
      line(2, "777", "Gains sur cessions de titres de placement"),
      line(3, "799", "Reprises de subventions d'investissement"),
      line(4, "799", "Reprises de subventions d'investissement"),
      line(5, "7593", "Reprises de dépréciations d'exploitation"),
      line(6, "754", "Produits des cessions courantes"),
      line(7, "7795", "Reprises de dépréciations financières"),
      line(8, "8493", "Reprises de dépréciations HAO"),
      line(9, "1011", "Capital souscrit non appelé"),
      line(10, "1012", "Capital souscrit appelé non versé"),
      line(11, "106", "Écarts de réévaluation"),
      line(13, "8393", "Charges pour dépréciations HAO"),
      line(14, "7591", "Reprises de provisions pour risques d'exploitation"),
      line(15, "7791", "Reprises de provisions pour risques financières"),
      line(16, "8491", "Reprises de provisions pour risques HAO"),
      line(17, "6591", "Charges pour provisions pour risques d'exploitation"),
      line(18, "6791", "Charges pour provisions pour risques financières"),
      line(19, "8391", "Charges pour provisions pour risques HAO"),
      line(20, "599", "Provisions pour risques financiers à court terme"),
      line(21, "4991", "Provisions pour risques d'exploitation à court terme"),
      line(22, "4997", "Provisions pour risques financiers à court terme"),
    ], {
      2: "V349",
      3: "V324",
      4: "V324",
      5: "V324",
      6: "V343",
      7: "V328",
      8: "V336",
      9: "V202",
      10: "V202",
      11: "V205",
      13: "V338",
      14: "V350",
      15: "V329",
      16: "V346",
      17: "V326",
      18: "V332",
      19: "V347",
      20: "V220",
      21: "V220",
      22: "V220",
    }, [4]);

    expect(result.assignments[2]).toBe("V328");
    expect(result.assignments[3]).toBe("V349");
    expect(result.assignments[4]).toBe("V324");
    expect(result.assignments[5]).toBe("V350");
    expect(result.assignments[6]).toBe("V344");
    expect(result.assignments[7]).toBe("V329");
    expect(result.assignments[8]).toBe("V346");
    expect(result.assignments[9]).toBe("V201");
    expect(result.assignments[10]).toBe("V201");
    expect(result.assignments[11]).toBe("V204");
    expect(result.assignments[13]).toBe("V347");
    expect(result.assignments[14]).toBe("V351");
    expect(result.assignments[15]).toBe("V352");
    expect(result.assignments[16]).toBe("V353");
    expect(result.assignments[17]).toBe("V354");
    expect(result.assignments[18]).toBe("V355");
    expect(result.assignments[19]).toBe("V356");
    expect(result.assignments[20]).toBe("V227");
    expect(result.assignments[21]).toBe("V228");
    expect(result.assignments[22]).toBe("V227");
    expect(result.corrections).toHaveLength(19);
  });
  it.each([
    ["118", "Autres réserves", "V205"],
    ["631", "Frais bancaires", "V317"],
    ["661", "Rémunérations directes", "V322"],
    ["671", "Intérêts des emprunts", "V331"],
    ["706", "Services vendus", "V306"],
  ])("reconnaît précisément le libellé du compte %s sans validation automatique", (account, label, expectedId) => {
    const suggestion = suggestSyscohadaVariable(line(2, account, label));
    expect(suggestion.status).toBe("proposition");
    expect(suggestion.suggestedVariableId).toBe(expectedId);
    expect(suggestion.candidates[0]?.confidence).toBe("Élevé");
  });

});


describe("Contrôle des valeurs nettes des immobilisations", () => {
  it("bloque une immobilisation nette négative lorsqu'un amortissement dépasse la valeur brute", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "241", "Matériel et outillage", { closing_debit: 0, closing_credit: 0 }),
      line(3, "2848", "Amortissements des autres matériels", { closing_debit: 0, closing_credit: 250_000 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V105", 3: "V105" },
      periodType: "periodique",
      periodMonths: 1,
    });

    expect(result.variables.V105).toBe(-250_000);
    expect(result.issues.some((issue) => issue.includes("valeur nette") && issue.includes("V105"))).toBe(true);
    expect(result.readyToCalculate).toBe(false);
  });

  it("accepte une valeur nette positive après déduction des amortissements", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "241", "Matériel et outillage", { closing_debit: 10_000_000, closing_credit: 0 }),
      line(3, "2848", "Amortissements des autres matériels", { closing_debit: 0, closing_credit: 3_100_000 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V105", 3: "V105" },
      periodType: "periodique",
      periodMonths: 1,
    });

    expect(result.variables.V105).toBe(6_900_000);
    expect(result.issues).toEqual([]);
    expect(result.readyToCalculate).toBe(true);
  });

});


describe("Contrôle des comptes de passage de trésorerie SYSCOHADA", () => {
  it.each(["585", "588"])("bloque un solde de clôture non nul sur le compte de passage %s", (account) => {
    const result = aggregateMappedBalanceLines([
      line(2, account, "Virements internes", { closing_debit: 100_000, closing_credit: 0 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V120" },
      periodType: "periodique",
      periodMonths: 1,
    });

    expect(result.variables.V120).toBeUndefined();
    expect(result.issues.some((issue) => issue.includes("compte de passage") && issue.includes("montant en solde de clôture"))).toBe(true);
    expect(result.readyToCalculate).toBe(false);
  });

  it("accepte une régie d'avance 581 avec un solde débiteur justifié", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "581", "Régies d'avance", { closing_debit: 100_000, closing_credit: 0 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V120" },
      periodType: "periodique",
      periodMonths: 1,
    });

    expect(result.variables.V120).toBe(100_000);
    expect(result.issues).toEqual([]);
    expect(result.readyToCalculate).toBe(true);
  });


  it("bloque aussi un compte de passage avec des montants simultanés au débit et au crédit", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "585", "Virements de fonds", { closing_debit: 100_000, closing_credit: 100_000 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V120" },
      periodType: "periodique",
      periodMonths: 1,
    });

    expect(result.variables.V120).toBeUndefined();
    expect(result.issues.some((issue) => issue.includes("compte de passage") && issue.includes("montant en solde de clôture"))).toBe(true);
    expect(result.readyToCalculate).toBe(false);
  });
  it("accepte les comptes 585 et 588 lorsqu'ils sont soldés à la clôture", () => {
    const result = aggregateMappedBalanceLines([
      line(2, "585", "Virements de fonds", { closing_debit: 0, closing_credit: 0 }),
      line(3, "588", "Autres virements internes", { closing_debit: 0, closing_credit: 0 }),
    ], {
      mapping: closingMapping,
      assignments: { 2: "V120", 3: "V120" },
      periodType: "periodique",
      periodMonths: 1,
    });

    expect(result.variables.V120).toBe(0);
    expect(result.issues).toEqual([]);
    expect(result.readyToCalculate).toBe(true);
  });
});


describe("Réconciliation des anciennes affectations du compte 404", () => {
  it("bloque un solde débiteur anormal et corrige les anciennes affectations vers V216", () => {
    const debit = suggestSyscohadaVariable(line(2, "404", "Fournisseurs d'immobilisations", {
      closing_debit: 100,
      closing_credit: 0,
    }));
    expect(debit.status).toBe("aucune");

    const normalized = normalizeLegacySyscohadaAssignments(
      [line(3, "404", "Fournisseurs d'immobilisations")],
      { 3: "V218" },
    );
    expect(normalized.assignments[3]).toBe("V216");
  });
});
