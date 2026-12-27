import type { BalanceColumnMapping, BalanceLineDraft } from "./balance-workbook";

export interface SyscohadaVariable {
  id: string;
  label: string;
  aliases: string[];
  statement: "Bilan actif" | "Bilan passif" | "Compte de résultat" | "TFT";
  nature: string;
  confidence: string;
}

const RAW_MAPPING = [
["V101","Immobilisations incorporelles (nettes)",["Immobilisations incorporelles","Actifs incorporels","Frais de développement","Frais de recherche et de développement","Brevets, licences, concessions et droits similaires","Logiciels et brevets","Logiciels et sites internet","Fonds commercial","Droit au bail","Investissements de création","Autres droits et valeurs incorporels","Marques"],"Bilan actif","Débiteur","Moyen"],
["V102","Terrains",["Terrains","Terrains et aménagements de terrains (si non séparés de V104)","Travaux de mise en valeur des terrains","Terrains agricoles et forestiers","Terrains nus","Terrains bâtis","Terrains de gisement","Terrains aménagés","Terrains mis en concession","Autres terrains","Aménagements de terrains en cours"],"Bilan actif","Débiteur","Élevé"],
["V103","Bâtiments",["Bâtiments","Constructions","Bâtiments industriels et administratifs","Bâtiments industriels, agricoles, administratifs et commerciaux sur sol propre","Bâtiments industriels, agricoles, administratifs et commerciaux sur sol d’autrui","Bâtiments industriels, agricoles et commerciaux mis en concession","Bâtiments en cours"],"Bilan actif","Débiteur","Élevé"],
["V104","Aménagements, agencements et installations",["Aménagements et installations","Agencements","Installations générales","Installations techniques","Ouvrages d’infrastructure","Ouvrages d’infrastructures","Aménagements, agencements et installations techniques","Aménagements de bureaux","Autres installations et agencements","Installations en cours","Installations techniques en cours","Aménagements et agencements en cours"],"Bilan actif","Débiteur","Moyen"],
["V105","Matériel, mobilier et actifs biologiques",["Matériel et mobilier","Matériel et outillage","Matériel et outillage industriel","Matériel et outillage industriel et commercial","Matériel et outillage agricole","Matériel d’emballage récupérable et identifiable","Matériel de bureau","Mobilier de bureau","Matériel informatique","Actifs biologiques","Agencements et aménagements du matériel et des actifs biologiques","Autres matériels","Matériel et outillage industriel et commercial en cours","Matériel et outillage agricole en cours","Matériel d’emballage récupérable et identifiable en cours","Matériel et mobilier de bureau en cours","Actifs biologiques en cours","Agencements et aménagements du matériel et des actifs biologiques en cours","Autres matériels en cours"],"Bilan actif","Débiteur","Élevé"],
["V106","Matériel de transport",["Matériel de transport","Véhicules","Matériel roulant","Matériel de transport en cours"],"Bilan actif","Débiteur","Élevé"],
["V124","Avances et acomptes versés sur immobilisations",["Avances et acomptes versés sur immobilisations","Avances et acomptes versés sur immobilisations incorporelles","Avances et acomptes versés sur immobilisations corporelles"],"Bilan actif","Débiteur","Élevé"],
["V108","Immobilisations financières",["Immobilisations financières","Titres de participation","Prêts et créances non courants","Dépôts et cautionnements"],"Bilan actif","Débiteur","Moyen"],
["V110","Actif circulant HAO",["Actif circulant HAO","Actif HAO"],"Bilan actif","Débiteur","Moyen"],
["V111","Stocks de marchandises",["Stocks de marchandises","Marchandises en stock","Marchandises en cours de route"],"Bilan actif","Débiteur","Élevé"],
["V112","Stocks de matières premières et autres approvisionnements",["Matières premières","Approvisionnements","Fournitures stockées","Matières premières et fournitures liées en cours de route","Autres approvisionnements en cours de route"],"Bilan actif","Débiteur","Élevé"],
["V113","En-cours et produits fabriqués (stocks)",["En-cours de production","Produits finis","Produits fabriqués en stock","Produits finis en cours de route"],"Bilan actif","Débiteur","Moyen"],
["V114","Fournisseurs, avances versées",["Avances fournisseurs","Acomptes versés sur commandes","Fournisseurs débiteurs"],"Bilan actif","Débiteur","Moyen"],
["V115","Clients",["Clients","Créances clients","Clients et comptes rattachés"],"Bilan actif","Débiteur","Élevé"],
["V116","Autres créances",["Autres créances","Créances diverses","Débiteurs divers","État débiteur","Charges constatées d’avance","Charges payées d’avance","Personnel, avances et acomptes","Avances et acomptes au personnel","État, crédit de TVA à reporter","État, produits à recevoir","Personnel, produits à recevoir","Organismes sociaux, produits à recevoir","État, avances et acomptes versés sur impôts","État, subventions d’exploitation à recevoir","État, fonds de dotation à recevoir","État, subventions d’équipement à recevoir","État, subventions d’équilibre à recevoir"],"Bilan actif","Débiteur","Moyen"],
["V118","Titres de placement",["Titres de placement","Valeurs mobilières de placement","VMP"],"Bilan actif","Débiteur","Élevé"],
["V119","Valeurs à encaisser",["Valeurs à encaisser","Effets à l'encaissement","Chèques à encaisser"],"Bilan actif","Débiteur","Moyen"],
["V120","Banques, chèques postaux, caisse",["Banques","Caisse","Disponibilités","Trésorerie disponible"],"Bilan actif","Débiteur","Élevé"],
["V122","Écart de conversion-actif",["Écart de conversion actif","Perte de change latente"],"Bilan actif","Débiteur","Faible variance mais rare"],
["V201","Capital",["Capital","Capital social","Capital souscrit non appelé","Capital souscrit appelé non versé"],"Bilan passif","Créditeur","Élevé"],
["V202","Apporteurs, capital non appelé",["Capital non appelé","Actionnaires, capital souscrit non appelé"],"Bilan passif","Débiteur (soustractif)","Moyen"],
["V203","Primes liées au capital social",["Primes d'émission","Primes liées au capital"],"Bilan passif","Créditeur","Élevé"],
["V204","Écarts de réévaluation",["Écarts de réévaluation"],"Bilan passif","Créditeur","Élevé"],
["V205","Réserves",["Réserves","Autres réserves","Réserve légale","Réserves statutaires","Réserves libres"],"Bilan passif","Créditeur","Élevé"],
["V206","Report à nouveau",["Report à nouveau","Report à nouveau créditeur","Report à nouveau débiteur","RAN","Pertes antérieures"],"Bilan passif","Créditeur ou débiteur selon signe","Élevé"],
["V207","Résultat net de l'exercice (bilan)",["Résultat net de l'exercice","Résultat de l'exercice","Bénéfice net","Perte nette"],"Bilan passif","Créditeur ou débiteur selon signe","Élevé"],
["V208","Subventions d'investissement",["Subventions d'investissement","Subventions d'équipement"],"Bilan passif","Créditeur","Moyen"],
["V209","Provisions réglementées",["Provisions réglementées","Amortissements dérogatoires"],"Bilan passif","Créditeur","Moyen"],
["V211","Emprunts et dettes financières diverses",["Emprunts","Emprunts obligataires","Emprunts auprès des établissements de crédit","Dettes liées à des participations","Dettes liées à des sociétés en participation","Intérêts courus sur dettes liées à des participations","Dettes financières","Emprunts bancaires","Dettes de crédit-bail (si non isolées, cf. V212)"],"Bilan passif","Créditeur","Élevé"],
["V212","Dettes de location-acquisition",["Dettes de crédit-bail","Location-acquisition","Location financement"],"Bilan passif","Créditeur","Variable"],
["V213","Provisions pour risques et charges (financières)",["Provisions pour risques et charges","Provisions pour litiges","Provisions pour pensions et obligations similaires","Provisions pour restructuration","Autres provisions pour risques et charges"],"Bilan passif","Créditeur","Moyen"],
["V216","Dettes circulantes HAO",["Dettes circulantes HAO","Dettes HAO"],"Bilan passif","Créditeur","Moyen"],
["V217","Clients, avances reçues",["Avances clients","Acomptes reçus","Clients créditeurs"],"Bilan passif","Créditeur","Moyen"],
["V218","Fournisseurs d'exploitation",["Fournisseurs","Dettes fournisseurs","Fournisseurs et comptes rattachés"],"Bilan passif","Créditeur","Élevé"],
["V219","Dettes fiscales et sociales",["Dettes fiscales et sociales","État, TVA à payer","État, TVA due","État, charges à payer","Organismes sociaux"],"Bilan passif","Créditeur","Élevé"],
["V220","Autres dettes",["Autres dettes","Créditeurs divers","Personnel, rémunérations dues","Représentants du personnel","Personnel, dépôts","Personnel, participation aux bénéfices et au capital"],"Bilan passif","Créditeur","Moyen"],
["V222","Banques, crédits d'escompte",["Crédits d'escompte","Effets escomptés non échus"],"Bilan passif","Créditeur","Moyen"],
["V223","Banques, crédits de trésorerie et découverts",["Découverts bancaires","Crédits de trésorerie","Concours bancaires courants"],"Bilan passif","Créditeur","Élevé"],
["V225","Écart de conversion-passif",["Écart de conversion passif","Gain de change latent"],"Bilan passif","Créditeur","Faible variance mais rare"],
["V227","Provisions pour risques à court terme à caractère financier (4997, 599)",["Provisions pour risques à court terme à caractère financier","Provisions financières à court terme","Provisions sur opérations financières"],"Bilan passif","Créditeur","Moyen"],
["V228","Provisions pour risques à court terme d'exploitation (4991)",["Provisions pour risques à court terme d'exploitation","Provisions pour risques d'exploitation à court terme"],"Bilan passif","Créditeur","Moyen"],
["V301","Ventes de marchandises",["Ventes de marchandises","Chiffre d'affaires négoce"],"Compte de résultat","Créditeur","Élevé"],
["V302","Achats de marchandises",["Achats de marchandises"],"Compte de résultat","Débiteur","Élevé"],
["V303","Variation de stocks de marchandises",["Variation de stocks de marchandises"],"Compte de résultat","Débiteur ou créditeur selon signe","Moyen"],
["V305","Ventes de produits fabriqués",["Ventes de produits fabriqués","Ventes de produits finis"],"Compte de résultat","Créditeur","Élevé"],
["V306","Travaux, services vendus",["Prestations de services","Travaux facturés","Ventes de services","Services vendus"],"Compte de résultat","Créditeur","Élevé"],
["V307","Production stockée (ou déstockée)",["Production stockée","Variation de stocks de produits finis"],"Compte de résultat","Créditeur ou débiteur selon signe","Élevé"],
["V308","Production immobilisée",["Production immobilisée","Travaux faits par l'entreprise pour elle-même"],"Compte de résultat","Créditeur","Élevé"],
["V309","Produits accessoires",["Produits accessoires","Locations diverses","Commissions reçues"],"Compte de résultat","Créditeur","Moyen"],
["V312","Achats de matières premières et fournitures liées",["Achats de matières premières","Achats de matières et fournitures"],"Compte de résultat","Débiteur","Élevé"],
["V313","Variation de stocks de matières premières",["Variation de stocks de matières premières"],"Compte de résultat","Débiteur ou créditeur selon signe","Moyen"],
["V314","Autres achats",["Autres achats","Achats non stockés","Eau et électricité"],"Compte de résultat","Débiteur","Élevé"],
["V315","Variation de stocks d'autres approvisionnements",["Variation de stocks d'autres approvisionnements"],"Compte de résultat","Débiteur ou créditeur selon signe","Faible variance mais rare"],
["V316","Transports",["Transports","Frais de transport"],"Compte de résultat","Débiteur","Élevé"],
["V317","Services extérieurs",["Services extérieurs","Autres services extérieurs","Locations et charges locatives","Honoraires","Assurances","Frais bancaires"],"Compte de résultat","Débiteur","Élevé"],
["V318","Impôts et taxes",["Impôts et taxes","Contribution des patentes","Taxes diverses d'exploitation"],"Compte de résultat","Débiteur","Élevé"],
["V319","Autres charges",["Autres charges","Charges diverses de gestion courante"],"Compte de résultat","Débiteur","Moyen"],
["V320","Subventions d’exploitation",["Subventions d’exploitation","Subventions d’équilibre d’exploitation"],"Compte de résultat","Créditeur","Élevé"],
["V322","Charges de personnel",["Charges de personnel","Frais de personnel","Salaires et charges sociales","Rémunérations du personnel","Rémunérations et charges sociales","Rémunérations directes","Charges sociales"],"Compte de résultat","Débiteur","Élevé"],
["V324","Reprises d'amortissements, de provisions et de dépréciations d'exploitation (791, 798)",["Reprises de provisions","Reprises d'amortissements"],"Compte de résultat","Créditeur","Moyen"],
["V325","Transferts de charges d'exploitation",["Transferts de charges d'exploitation"],"Compte de résultat","Créditeur","Faible variance mais rare"],
["V326","Dotations aux amortissements et dépréciations d'exploitation (68, 69, 6593/4)",["Dotations aux amortissements","Dotations aux provisions","DAP"],"Compte de résultat","Débiteur","Élevé"],
["V328","Revenus financiers",["Revenus financiers","Produits financiers","Intérêts reçus"],"Compte de résultat","Créditeur","Élevé"],
["V329","Reprises de dépréciations financières (7795, 797)",["Reprises financières","Reprises de dépréciations financières"],"Compte de résultat","Créditeur","Moyen"],
["V330","Transferts de charges financières",["Transferts de charges financières"],"Compte de résultat","Créditeur","Faible variance mais rare"],
["V331","Frais financiers",["Frais financiers","Charges financières","Intérêts d'emprunts","Intérêts des emprunts","Agios"],"Compte de résultat","Débiteur","Élevé"],
["V332","Dotations aux amortissements, provisions et dépréciations financières (687, 697, 6795)",["Dotations financières","Dotations aux amortissements à caractère financier"],"Compte de résultat","Débiteur","Faible variance mais rare"],
["V335","Produits des cessions d'immobilisations",["Produits de cession d'immobilisations","Plus-values de cession"],"Compte de résultat","Créditeur","Moyen"],
["V336","Autres produits HAO (84)",["Autres produits HAO","Produits exceptionnels"],"Compte de résultat","Créditeur","Moyen"],
["V337","Valeurs comptables des cessions d'immobilisations",["Valeur comptable des cessions","VNC des immobilisations cédées"],"Compte de résultat","Débiteur","Moyen"],
["V338","Autres charges HAO",["Autres charges HAO","Charges exceptionnelles"],"Compte de résultat","Débiteur","Moyen"],
["V340","Participation des travailleurs",["Participation des travailleurs","Intéressement"],"Compte de résultat","Débiteur","Faible variance mais rare"],
["V341","Impôts sur le résultat",["Impôts sur les bénéfices","Impôt sur les sociétés","IS"],"Compte de résultat","Débiteur","Élevé"],
["V343","Autres produits des activités ordinaires (comptes 75 hors 754 et 759)",["Autres produits ordinaires","Produits divers de gestion courante","Autres produits"],"Compte de résultat","Créditeur","Moyen"],
["V344","Produits des cessions courantes d'immobilisations (754)",["Produits des cessions courantes d'immobilisations"],"Compte de résultat","Créditeur","Élevé"],
["V345","Valeurs comptables des cessions courantes d'immobilisations (654)",["Valeurs comptables des cessions courantes d'immobilisations"],"Compte de résultat","Débiteur","Élevé"],
["V346","Reprises de dépréciations HAO (86, 8493/4)",["Reprises HAO","Reprises de dépréciations HAO"],"Compte de résultat","Créditeur","Moyen"],
["V347","Dotations et dépréciations HAO (85, 8393/4)",["Dotations HAO","Charges pour dépréciations HAO"],"Compte de résultat","Débiteur","Moyen"],
["V348","Transferts de charges HAO (848)",["Transferts de charges HAO"],"Compte de résultat","Créditeur","Moyen"],
["V349","Reprises de subventions d'investissement (799)",["Reprises de subventions d'investissement","Quote-part de subventions d'investissement virée au résultat"],"Compte de résultat","Créditeur","Élevé"],
["V350","Reprises de dépréciations d'exploitation à court terme (7593, 7594)",["Reprises de dépréciations d'exploitation","Reprises de dépréciations sur stocks","Reprises de dépréciations sur créances"],"Compte de résultat","Créditeur","Élevé"],
["V351","Reprises de provisions pour risques à court terme d'exploitation (7591)",["Reprises de provisions pour risques à court terme d'exploitation"],"Compte de résultat","Créditeur","Élevé"],
["V352","Reprises de provisions pour risques à court terme financières (7791)",["Reprises de provisions pour risques à court terme financières"],"Compte de résultat","Créditeur","Élevé"],
["V353","Reprises de provisions pour risques à court terme HAO (8491)",["Reprises de provisions pour risques à court terme HAO"],"Compte de résultat","Créditeur","Moyen"],
["V354","Charges pour provisions pour risques à court terme d'exploitation (6591)",["Charges pour provisions pour risques à court terme d'exploitation"],"Compte de résultat","Débiteur","Élevé"],
["V355","Charges pour provisions pour risques à court terme financières (6791)",["Charges pour provisions pour risques à court terme financières"],"Compte de résultat","Débiteur","Élevé"],
["V356","Charges pour provisions pour risques à court terme HAO (8391)",["Charges pour provisions pour risques à court terme HAO"],"Compte de résultat","Débiteur","Moyen"],
["V404","Décaissements liés aux acquisitions d'immobilisations",["Acquisitions d'immobilisations","Investissements"],"TFT","Débiteur","Moyen"],
["V405","Encaissements liés aux cessions d'immobilisations",["Cessions d'immobilisations","Produits de cession encaissés"],"TFT","Créditeur","Moyen"],
["V407","Augmentations de capital par apports nouveaux",["Augmentation de capital","Apports en capital"],"TFT","Créditeur","Faible variance mais rare"],
["V408","Emprunts et dettes financières nouveaux",["Nouveaux emprunts","Emprunts souscrits"],"TFT","Créditeur","Moyen"],
["V409","Remboursements des emprunts et dettes financières",["Remboursements d'emprunts","Remboursements de dettes financières"],"TFT","Débiteur","Moyen"],
["V410","Dividendes versés",["Dividendes versés","Distributions aux associés"],"TFT","Débiteur","Moyen"],
["V413","Trésorerie nette au début de l'exercice",["Trésorerie d'ouverture","Trésorerie au 1er janvier"],"TFT","Débiteur ou créditeur selon signe","Élevé"]
] as const;

export const SYSCOHADA_VARIABLES: SyscohadaVariable[] = RAW_MAPPING.map(([id, label, aliases, statement, nature, confidence]) => ({
  id,
  label,
  aliases: [...aliases],
  statement,
  nature,
  confidence,
}));

const VARIABLE_BY_ID = new Map(SYSCOHADA_VARIABLES.map((item) => [item.id, item]));

// Ces rubriques sont des sous-totaux ou indicateurs calculés par FISFIN.
// Une ligne de balance ne doit jamais les alimenter directement.
const DERIVED_SYSCOHADA_VARIABLE_IDS = new Set([
  "V107", "V109", "V117", "V121", "V123",
  "V304", "V310", "V311", "V321", "V323", "V327", "V333", "V334", "V339", "V342",
  "V207", "V210", "V214", "V215", "V221", "V224", "V226", "V401",
]);
const DEBIT_NATURE_VARIABLE_IDS = new Set(["V303", "V313", "V315"]);

// Ces sous-comptes spécialisés peuvent être absents d'une balance complète.
// Leur absence signifie zéro ; les comptes agrégés 3 chiffres restent bloqués car
// ils mélangent provisions à court terme et dépréciations.
export const OPTIONAL_SYSCOHADA_VARIABLE_IDS = new Set(["V227", "V228", "V351", "V352", "V353", "V354", "V355", "V356"]);

export function normalizeAccountingLabel(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export interface MappingSuggestion {
  sourceRow: number;
  accountNumber: string;
  accountLabel: string | null;
  status: "proposition" | "ambigue" | "aucune";
  suggestedVariableId: string | null;
  candidates: Array<{ id: string; label: string; confidence: string }>;
  reason?: string;
}

const SYSCOHADA_ACCOUNT_CODE_RULES: Array<{ prefix: string; id: string; confidence: string }> = [
  { prefix: "101", id: "V201", confidence: "Élevé" },
  { prefix: "102", id: "V201", confidence: "Élevé" },
  { prefix: "103", id: "V201", confidence: "Élevé" },
  { prefix: "181", id: "V211", confidence: "Élevé" },
  { prefix: "182", id: "V211", confidence: "Élevé" },
  { prefix: "183", id: "V211", confidence: "Élevé" },
  { prefix: "184", id: "V211", confidence: "Élevé" },
  { prefix: "185", id: "V220", confidence: "Moyen" },
  { prefix: "188", id: "V211", confidence: "Élevé" },
  { prefix: "105", id: "V203", confidence: "Élevé" },
  { prefix: "106", id: "V204", confidence: "Élevé" },
  { prefix: "111", id: "V205", confidence: "Élevé" },
  { prefix: "112", id: "V205", confidence: "Élevé" },
  { prefix: "113", id: "V205", confidence: "Élevé" },
  { prefix: "118", id: "V205", confidence: "Élevé" },
  { prefix: "14", id: "V208", confidence: "Élevé" },
  { prefix: "15", id: "V209", confidence: "Élevé" },
  { prefix: "16", id: "V211", confidence: "Élevé" },
  { prefix: "17", id: "V212", confidence: "Élevé" },
  { prefix: "19", id: "V213", confidence: "Élevé" },
  { prefix: "121", id: "V206", confidence: "Élevé" },
  { prefix: "129", id: "V206", confidence: "Élevé" },
  { prefix: "109", id: "V202", confidence: "Élevé" },
  { prefix: "22", id: "V102", confidence: "Élevé" },
  { prefix: "25", id: "V124", confidence: "Élevé" },
  { prefix: "213", id: "V101", confidence: "Élevé" },
  { prefix: "211", id: "V101", confidence: "Élevé" },
  { prefix: "21", id: "V101", confidence: "Élevé" },
  { prefix: "2391", id: "V103", confidence: "Élevé" },
  { prefix: "2392", id: "V104", confidence: "Élevé" },
  { prefix: "2393", id: "V104", confidence: "Élevé" },
  { prefix: "231", id: "V103", confidence: "Élevé" },
  { prefix: "232", id: "V103", confidence: "Élevé" },
  { prefix: "233", id: "V104", confidence: "Élevé" },
  { prefix: "234", id: "V104", confidence: "Élevé" },
  { prefix: "235", id: "V104", confidence: "Élevé" },
  { prefix: "237", id: "V103", confidence: "Élevé" },
  { prefix: "238", id: "V104", confidence: "Élevé" },
  { prefix: "241", id: "V105", confidence: "Élevé" },
  { prefix: "242", id: "V105", confidence: "Élevé" },
  { prefix: "243", id: "V105", confidence: "Élevé" },
  { prefix: "244", id: "V105", confidence: "Élevé" },
  { prefix: "245", id: "V106", confidence: "Élevé" },
  { prefix: "246", id: "V105", confidence: "Élevé" },
  { prefix: "247", id: "V105", confidence: "Élevé" },
  { prefix: "248", id: "V105", confidence: "Élevé" },
  { prefix: "2491", id: "V105", confidence: "Élevé" },
  { prefix: "2492", id: "V105", confidence: "Élevé" },
  { prefix: "2493", id: "V105", confidence: "Élevé" },
  { prefix: "2494", id: "V105", confidence: "Élevé" },
  { prefix: "2495", id: "V106", confidence: "Élevé" },
  { prefix: "2496", id: "V105", confidence: "Élevé" },
  { prefix: "2497", id: "V105", confidence: "Élevé" },
  { prefix: "2498", id: "V105", confidence: "Élevé" },
  { prefix: "26", id: "V108", confidence: "Élevé" },
  { prefix: "27", id: "V108", confidence: "Élevé" },
  { prefix: "2811", id: "V101", confidence: "Élevé" },
  { prefix: "2812", id: "V101", confidence: "Élevé" },
  { prefix: "2813", id: "V101", confidence: "Élevé" },
  { prefix: "2814", id: "V101", confidence: "Élevé" },
  { prefix: "2815", id: "V101", confidence: "Élevé" },
  { prefix: "2816", id: "V101", confidence: "Élevé" },
  { prefix: "2817", id: "V101", confidence: "Élevé" },
  { prefix: "2818", id: "V101", confidence: "Élevé" },
  { prefix: "2821", id: "V102", confidence: "Élevé" },
  { prefix: "2824", id: "V102", confidence: "Élevé" },
  { prefix: "2825", id: "V102", confidence: "Élevé" },
  { prefix: "2831", id: "V103", confidence: "Élevé" },
  { prefix: "2832", id: "V103", confidence: "Élevé" },
  { prefix: "2833", id: "V104", confidence: "Élevé" },
  { prefix: "2834", id: "V104", confidence: "Élevé" },
  { prefix: "2835", id: "V104", confidence: "Élevé" },
  { prefix: "2837", id: "V103", confidence: "Élevé" },
  { prefix: "2838", id: "V104", confidence: "Élevé" },
  { prefix: "2841", id: "V105", confidence: "Élevé" },
  { prefix: "2842", id: "V105", confidence: "Élevé" },
  { prefix: "2843", id: "V105", confidence: "Élevé" },
  { prefix: "2844", id: "V105", confidence: "Élevé" },
  { prefix: "2845", id: "V106", confidence: "Élevé" },
  { prefix: "2846", id: "V105", confidence: "Élevé" },
  { prefix: "2847", id: "V105", confidence: "Élevé" },
  { prefix: "2848", id: "V105", confidence: "Élevé" },
  { prefix: "291", id: "V101", confidence: "Élevé" },
  { prefix: "292", id: "V102", confidence: "Élevé" },
  { prefix: "2931", id: "V103", confidence: "Élevé" },
  { prefix: "2932", id: "V103", confidence: "Élevé" },
  { prefix: "2933", id: "V104", confidence: "Élevé" },
  { prefix: "2934", id: "V104", confidence: "Élevé" },
  { prefix: "2935", id: "V104", confidence: "Élevé" },
  { prefix: "2938", id: "V104", confidence: "Élevé" },
  { prefix: "2937", id: "V103", confidence: "Élevé" },
  { prefix: "2941", id: "V105", confidence: "Élevé" },
  { prefix: "2942", id: "V105", confidence: "Élevé" },
  { prefix: "2943", id: "V105", confidence: "Élevé" },
  { prefix: "2944", id: "V105", confidence: "Élevé" },
  { prefix: "2945", id: "V106", confidence: "Élevé" },
  { prefix: "2946", id: "V105", confidence: "Élevé" },
  { prefix: "2947", id: "V105", confidence: "Élevé" },
  { prefix: "2948", id: "V105", confidence: "Élevé" },
  { prefix: "295", id: "V124", confidence: "Élevé" },
  
  { prefix: "296", id: "V108", confidence: "Élevé" },
  { prefix: "297", id: "V108", confidence: "Élevé" },
  { prefix: "31", id: "V111", confidence: "Élevé" },
  { prefix: "32", id: "V112", confidence: "Élevé" },
  { prefix: "33", id: "V112", confidence: "Élevé" },
  { prefix: "34", id: "V113", confidence: "Élevé" },
  { prefix: "35", id: "V113", confidence: "Élevé" },
  { prefix: "36", id: "V113", confidence: "Élevé" },
  { prefix: "37", id: "V113", confidence: "Élevé" },
  { prefix: "381", id: "V111", confidence: "Élevé" },
  { prefix: "382", id: "V112", confidence: "Élevé" },
  { prefix: "383", id: "V112", confidence: "Élevé" },
  { prefix: "386", id: "V113", confidence: "Élevé" },
  { prefix: "391", id: "V111", confidence: "Élevé" },
  { prefix: "392", id: "V112", confidence: "Élevé" },
  { prefix: "393", id: "V112", confidence: "Élevé" },
  { prefix: "394", id: "V113", confidence: "Élevé" },
  { prefix: "395", id: "V113", confidence: "Élevé" },
  { prefix: "396", id: "V113", confidence: "Élevé" },
  { prefix: "397", id: "V113", confidence: "Élevé" },
  { prefix: "404", id: "V216", confidence: "Élevé" },
  { prefix: "409", id: "V114", confidence: "Élevé" },
  { prefix: "490", id: "V114", confidence: "Élevé" },
  { prefix: "4991", id: "V228", confidence: "Élevé" },
  { prefix: "4997", id: "V227", confidence: "Élevé" },
  { prefix: "4998", id: "V216", confidence: "Élevé" },
  { prefix: "492", id: "V116", confidence: "Élevé" },
  { prefix: "493", id: "V116", confidence: "Élevé" },
  { prefix: "494", id: "V116", confidence: "Élevé" },
  { prefix: "495", id: "V116", confidence: "Élevé" },
  { prefix: "496", id: "V116", confidence: "Élevé" },
  { prefix: "497", id: "V116", confidence: "Élevé" },
  { prefix: "498", id: "V110", confidence: "Élevé" },
  { prefix: "40", id: "V218", confidence: "Élevé" },
  { prefix: "419", id: "V217", confidence: "Élevé" },
  { prefix: "41", id: "V115", confidence: "Élevé" },
  { prefix: "4287", id: "V116", confidence: "Élevé" },
  { prefix: "425", id: "V220", confidence: "Élevé" },
  { prefix: "421", id: "V116", confidence: "Élevé" },
  { prefix: "42", id: "V220", confidence: "Élevé" },
  { prefix: "4387", id: "V116", confidence: "Élevé" },
  { prefix: "43", id: "V219", confidence: "Élevé" },
  { prefix: "443", id: "V219", confidence: "Élevé" },
  { prefix: "444", id: "V219", confidence: "Élevé" },
  { prefix: "445", id: "V116", confidence: "Élevé" },
  { prefix: "447", id: "V219", confidence: "Élevé" },
  { prefix: "4449", id: "V116", confidence: "Élevé" },
  { prefix: "4487", id: "V116", confidence: "Élevé" },
  { prefix: "4492", id: "V116", confidence: "Élevé" },
  { prefix: "4493", id: "V116", confidence: "Élevé" },
  { prefix: "4494", id: "V116", confidence: "Élevé" },
  { prefix: "4495", id: "V116", confidence: "Élevé" },
  { prefix: "4496", id: "V116", confidence: "Élevé" },
  { prefix: "44", id: "V219", confidence: "Élevé" },
  { prefix: "4711", id: "V116", confidence: "Élevé" },
  { prefix: "4712", id: "V220", confidence: "Élevé" },
  { prefix: "476", id: "V116", confidence: "Élevé" },
  { prefix: "481", id: "V216", confidence: "Élevé" },
  { prefix: "482", id: "V216", confidence: "Élevé" },
  { prefix: "484", id: "V216", confidence: "Élevé" },
  { prefix: "485", id: "V110", confidence: "Élevé" },
  { prefix: "488", id: "V110", confidence: "Élevé" },
  { prefix: "477", id: "V220", confidence: "Élevé" },
  { prefix: "4781", id: "V122", confidence: "Élevé" },
  { prefix: "4782", id: "V122", confidence: "Élevé" },
  { prefix: "4788", id: "V122", confidence: "Moyen" },
  { prefix: "4791", id: "V225", confidence: "Élevé" },
  { prefix: "4792", id: "V225", confidence: "Élevé" },
  { prefix: "4798", id: "V225", confidence: "Moyen" },
  { prefix: "491", id: "V115", confidence: "Élevé" },
  { prefix: "50", id: "V118", confidence: "Élevé" },
  { prefix: "51", id: "V119", confidence: "Élevé" },
  { prefix: "52", id: "V120", confidence: "Élevé" },
  { prefix: "53", id: "V120", confidence: "Élevé" },
  { prefix: "55", id: "V120", confidence: "Élevé" },
  { prefix: "561", id: "V223", confidence: "Élevé" },
  { prefix: "564", id: "V222", confidence: "Élevé" },
  { prefix: "565", id: "V222", confidence: "Élevé" },
  { prefix: "566", id: "V223", confidence: "Élevé" },
  { prefix: "57", id: "V120", confidence: "Élevé" },
  { prefix: "58", id: "V120", confidence: "Moyen" },
  { prefix: "590", id: "V118", confidence: "Élevé" },
  { prefix: "592", id: "V120", confidence: "Élevé" },
  { prefix: "593", id: "V120", confidence: "Élevé" },
  { prefix: "599", id: "V227", confidence: "Élevé" },
  { prefix: "601", id: "V302", confidence: "Élevé" },
  { prefix: "602", id: "V312", confidence: "Élevé" },
  { prefix: "6031", id: "V303", confidence: "Élevé" },
  { prefix: "6032", id: "V313", confidence: "Élevé" },
  { prefix: "6033", id: "V315", confidence: "Élevé" },
  { prefix: "604", id: "V314", confidence: "Élevé" },
  { prefix: "605", id: "V314", confidence: "Élevé" },
  { prefix: "608", id: "V314", confidence: "Élevé" },
  { prefix: "61", id: "V316", confidence: "Élevé" },
  { prefix: "62", id: "V317", confidence: "Élevé" },
  { prefix: "63", id: "V317", confidence: "Élevé" },
  { prefix: "64", id: "V318", confidence: "Élevé" },
  { prefix: "6591", id: "V354", confidence: "Élevé" }, { prefix: "6593", id: "V326", confidence: "Élevé" }, { prefix: "6594", id: "V326", confidence: "Élevé" },
  { prefix: "654", id: "V345", confidence: "Élevé" },
  { prefix: "65", id: "V319", confidence: "Élevé" },
  { prefix: "66", id: "V322", confidence: "Élevé" },
  { prefix: "6791", id: "V355", confidence: "Élevé" }, { prefix: "6795", id: "V332", confidence: "Élevé" },
  { prefix: "67", id: "V331", confidence: "Élevé" },
  { prefix: "687", id: "V332", confidence: "Élevé" },
  { prefix: "68", id: "V326", confidence: "Élevé" },
  { prefix: "697", id: "V332", confidence: "Élevé" },
  { prefix: "69", id: "V326", confidence: "Élevé" },
  { prefix: "701", id: "V301", confidence: "Élevé" },
  { prefix: "702", id: "V305", confidence: "Élevé" },
  { prefix: "703", id: "V305", confidence: "Élevé" },
  { prefix: "704", id: "V305", confidence: "Élevé" },
  { prefix: "705", id: "V306", confidence: "Élevé" },
  { prefix: "706", id: "V306", confidence: "Élevé" },
  { prefix: "707", id: "V309", confidence: "Élevé" },
  { prefix: "71", id: "V320", confidence: "Élevé" },
  { prefix: "72", id: "V308", confidence: "Élevé" },
  { prefix: "73", id: "V307", confidence: "Élevé" },
  { prefix: "752", id: "V343", confidence: "Élevé" },
  { prefix: "754", id: "V344", confidence: "Élevé" },
  { prefix: "758", id: "V343", confidence: "Élevé" },
  { prefix: "7591", id: "V351", confidence: "Élevé" }, { prefix: "7593", id: "V350", confidence: "Élevé" }, { prefix: "7594", id: "V350", confidence: "Élevé" },
  { prefix: "7791", id: "V352", confidence: "Élevé" }, { prefix: "7795", id: "V329", confidence: "Élevé" },
  { prefix: "799", id: "V349", confidence: "Élevé" },
  { prefix: "77", id: "V328", confidence: "Élevé" },
  { prefix: "781", id: "V325", confidence: "Élevé" },
  { prefix: "787", id: "V330", confidence: "Élevé" },
  { prefix: "791", id: "V324", confidence: "Élevé" },
  { prefix: "797", id: "V329", confidence: "Élevé" },
  { prefix: "798", id: "V324", confidence: "Élevé" },
  { prefix: "81", id: "V337", confidence: "Élevé" },
  { prefix: "82", id: "V335", confidence: "Élevé" },
  { prefix: "8391", id: "V356", confidence: "Élevé" }, { prefix: "8393", id: "V347", confidence: "Élevé" }, { prefix: "8394", id: "V347", confidence: "Élevé" },
  { prefix: "83", id: "V338", confidence: "Élevé" },
  { prefix: "848", id: "V348", confidence: "Élevé" },
  { prefix: "8491", id: "V353", confidence: "Moyen" }, { prefix: "8493", id: "V346", confidence: "Moyen" }, { prefix: "8494", id: "V346", confidence: "Moyen" },
  { prefix: "84", id: "V336", confidence: "Élevé" },
  { prefix: "85", id: "V347", confidence: "Élevé" },
  { prefix: "86", id: "V346", confidence: "Élevé" },
  { prefix: "87", id: "V340", confidence: "Élevé" },
  { prefix: "88", id: "V336", confidence: "Élevé" },
    { prefix: "89", id: "V341", confidence: "Élevé" },
];

// Détecte les intitulés qui correspondent clairement à un autre compte SYSCOHADA,
// même lorsque les deux comptes aboutissent au même poste financier agrégé.
const SYSCOHADA_ACCOUNT_LABEL_CONFLICTS: Array<{
  accountPrefix: string;
  conflictingLabels: string[];
  codeVariableId: string;
  labelVariableId: string;
  description: string;
}> = [
  { accountPrefix: "11", conflictingLabels: ["Écarts de réévaluation", "Écarts de réévaluation légale", "Écarts de réévaluation libre"], codeVariableId: "V205", labelVariableId: "V204", description: "La classe 11 désigne les réserves ; les écarts de réévaluation relèvent du compte 106." },
  { accountPrefix: "22", conflictingLabels: ["Frais de recherche et de développement", "Frais de développement"], codeVariableId: "V102", labelVariableId: "V101", description: "La classe 22 désigne les terrains ; les frais de recherche et développement relèvent du compte 211." },
  { accountPrefix: "162", conflictingLabels: ["Emprunts obligataires", "Emprunts obligataires ordinaires"], codeVariableId: "V211", labelVariableId: "V211", description: "162 désigne les emprunts auprès des établissements de crédit ; les emprunts obligataires relèvent du compte 161." },
  { accountPrefix: "241", conflictingLabels: ["Matériel et mobilier"], codeVariableId: "V105", labelVariableId: "V105", description: "241 désigne le matériel et outillage industriel et commercial ; le matériel et mobilier relève du compte 244." },
  { accountPrefix: "2841", conflictingLabels: ["Amortissements des marques"], codeVariableId: "V105", labelVariableId: "V101", description: "2841 désigne les amortissements du matériel et outillage industriel et commercial ; les amortissements des marques relèvent du compte 2814." },
  { accountPrefix: "2848", conflictingLabels: ["Amortissements du matériel et mobilier"], codeVariableId: "V105", labelVariableId: "V105", description: "2848 désigne les amortissements des autres matériels ; les amortissements du matériel et mobilier relèvent du compte 2844." },
  { accountPrefix: "422", conflictingLabels: ["Personnel, avances et acomptes", "Avances et acomptes au personnel"], codeVariableId: "V220", labelVariableId: "V116", description: "422 désigne les rémunérations dues au personnel ; les avances et acomptes relèvent du compte 421." },
  { accountPrefix: "106", conflictingLabels: ["Réserves", "Réserve légale", "Réserves statutaires", "Réserves libres"], codeVariableId: "V204", labelVariableId: "V205", description: "106 désigne les écarts de réévaluation ; les réserves relèvent de la classe 11." },
  { accountPrefix: "211", conflictingLabels: ["Terrains"], codeVariableId: "V101", labelVariableId: "V102", description: "211 désigne les frais de recherche et développement ; les terrains relèvent de la classe 22." },
  { accountPrefix: "181", conflictingLabels: ["Comptes permanents bloqués", "Comptes permanents non bloqués", "Comptes de liaison charges", "Comptes de liaison produits", "Comptes de liaison des sociétés en participation"], codeVariableId: "V211", labelVariableId: "V220", description: "181 désigne les dettes liées à des participations ; les comptes de liaison relèvent des comptes 184 à 188." },
  { accountPrefix: "182", conflictingLabels: ["Comptes permanents bloqués", "Comptes permanents non bloqués", "Comptes de liaison charges", "Comptes de liaison produits", "Comptes de liaison des sociétés en participation"], codeVariableId: "V211", labelVariableId: "V220", description: "182 désigne les dettes liées à des sociétés en participation ; les comptes de liaison relèvent des comptes 184 à 188." },
  { accountPrefix: "183", conflictingLabels: ["Comptes permanents bloqués", "Comptes permanents non bloqués", "Comptes de liaison charges", "Comptes de liaison produits", "Comptes de liaison des sociétés en participation"], codeVariableId: "V211", labelVariableId: "V220", description: "183 désigne les intérêts courus sur dettes liées à des participations ; les comptes de liaison relèvent des comptes 184 à 188." },
  { accountPrefix: "161", conflictingLabels: ["Emprunts auprès des établissements de crédit", "Emprunts bancaires"], codeVariableId: "V211", labelVariableId: "V211", description: "161 désigne les emprunts obligataires ; les emprunts auprès des établissements de crédit relèvent du compte 162." },
  { accountPrefix: "244", conflictingLabels: ["Matériel et outillage", "Matériel et outillage industriel et commercial"], codeVariableId: "V105", labelVariableId: "V105", description: "244 désigne le matériel et mobilier ; le matériel et outillage industriel et commercial relève du compte 241." },
  { accountPrefix: "2814", conflictingLabels: ["Amortissements du matériel et outillage", "Amortissements du matériel et outillage industriel et commercial"], codeVariableId: "V101", labelVariableId: "V105", description: "2814 désigne les amortissements des marques ; le matériel et outillage relève du compte 2841." },
  { accountPrefix: "2844", conflictingLabels: ["Amortissements des autres matériels"], codeVariableId: "V105", labelVariableId: "V105", description: "2844 désigne les amortissements du matériel et mobilier ; les autres matériels relèvent du compte 2848." },
  { accountPrefix: "425", conflictingLabels: ["Personnel, avances et acomptes", "Avances et acomptes au personnel"], codeVariableId: "V220", labelVariableId: "V116", description: "425 désigne les représentants du personnel ; les avances et acomptes relèvent du compte 421." },
  { accountPrefix: "421", conflictingLabels: ["Personnel, rémunérations dues", "Rémunérations dues au personnel"], codeVariableId: "V116", labelVariableId: "V220", description: "421 désigne les avances et acomptes au personnel ; les rémunérations dues relèvent du compte 422." },
];

const SHORT_TERM_MIXED_ACCOUNT_FAMILIES: Record<string, { allowed: string[]; candidates: string[] }> = {
  "659": { allowed: ["6591", "6593", "6594"], candidates: ["V326", "V354"] },
  "679": { allowed: ["6791", "6795"], candidates: ["V332", "V355"] },
  "839": { allowed: ["8391", "8393", "8394"], candidates: ["V347", "V356"] },
  "759": { allowed: ["7591", "7593", "7594"], candidates: ["V350", "V351"] },
  "779": { allowed: ["7791", "7795"], candidates: ["V329", "V352"] },
  "849": { allowed: ["8491", "8493", "8494"], candidates: ["V346", "V353"] },
};

const SYSCOHADA_AGGREGATE_ACCOUNT_RULES: Record<string, { candidateIds: string[]; reason: string }> = {
  "10": { candidateIds: ["V201", "V203", "V204", "V205", "V206", "V208", "V209"], reason: "Le compte 10 regroupe capital, primes, écarts de réévaluation et réserves. Le sous-compte est obligatoire." },
  "196": { candidateIds: ["V108", "V213"], reason: "Le compte 196 comprend les provisions pour pensions (1961) et l'actif du régime de retraite (1962). Ces deux sous-comptes n'ont pas le même sens au bilan." },
  "18": { candidateIds: ["V116", "V211", "V220"], reason: "Le compte 18 regroupe dettes liées aux participations et comptes de liaison, susceptibles d'être débiteurs ou créditeurs. Le sous-compte est obligatoire." },
  "20": { candidateIds: ["V101", "V102", "V103", "V104", "V105", "V106", "V108"], reason: "Le compte 20 regroupe plusieurs catégories d'immobilisations et de comptes correcteurs. Le sous-compte est obligatoire." },
  "239": { candidateIds: ["V103", "V104"], reason: "Le compte 239 regroupe les bâtiments en cours (2391) et les installations/agencements en cours (2392/2393). Le sous-compte est obligatoire." },
  "249": { candidateIds: ["V105", "V106"], reason: "Le compte 249 regroupe les matériels et actifs biologiques en cours, y compris le matériel de transport (2495). Le sous-compte est obligatoire." },
  "23": { candidateIds: ["V103", "V104"], reason: "Le compte 23 regroupe bâtiments, installations techniques et agencements. Le sous-compte est obligatoire." },
  "24": { candidateIds: ["V105", "V106"], reason: "Le compte 24 regroupe matériel, mobilier, actifs biologiques et matériel de transport. Le sous-compte est obligatoire." },
  "28": { candidateIds: ["V101", "V102", "V103", "V104", "V105", "V106"], reason: "Le compte 28 regroupe les amortissements de plusieurs catégories d'immobilisations. Le sous-compte est obligatoire." },
  "294": { candidateIds: ["V105", "V106"], reason: "Le compte 294 regroupe les dépréciations du matériel et du matériel de transport. Le sous-compte est obligatoire." },
  "293": { candidateIds: ["V103", "V104"], reason: "Le compte 293 regroupe les dépréciations des bâtiments et des installations techniques/agencements. Le sous-compte est obligatoire." },
  "29": { candidateIds: ["V101", "V102", "V103", "V104", "V105", "V106", "V108"], reason: "Le compte 29 regroupe les dépréciations de plusieurs catégories d'immobilisations. Le sous-compte est obligatoire." },
  "30": { candidateIds: ["V111", "V112", "V113"], reason: "Le compte 30 regroupe plusieurs catégories de stocks. Le sous-compte est obligatoire." },
  "45": { candidateIds: ["V116", "V220"], reason: "Le compte 45 peut présenter des créances ou des dettes envers les organismes internationaux. Le sous-compte est obligatoire." },
  "46": { candidateIds: ["V116", "V220"], reason: "Le compte 46 regroupe des créances et des dettes envers les apporteurs, associés et le groupe. Le sous-compte est obligatoire." },
  "47": { candidateIds: ["V116", "V220"], reason: "Le compte 47 regroupe des débiteurs et créditeurs divers. Le sous-compte est obligatoire." },
  "65": { candidateIds: ["V319", "V326", "V354"], reason: "Le compte 65 regroupe les autres charges et les charges provisionnées/dépréciations à court terme du compte 659. Le sous-compte est obligatoire." },
  "60": { candidateIds: ["V302", "V312", "V314"], reason: "Le compte 60 regroupe plusieurs catégories d'achats. Le sous-compte est obligatoire." },
  "80": { candidateIds: ["V335", "V336", "V337", "V338", "V340", "V341", "V346", "V347", "V348", "V349"], reason: "La classe 8 regroupe plusieurs natures de charges et produits HAO. Le sous-compte est obligatoire." },
  "83": { candidateIds: ["V338", "V347", "V356"], reason: "Le compte 83 regroupe les autres charges HAO et les charges pour dépréciations/provisions HAO. Le sous-compte est obligatoire." },
  "84": { candidateIds: ["V336", "V346", "V348", "V353"], reason: "Le compte 84 regroupe les autres produits HAO, transferts et reprises de dépréciations/provisions HAO. Le sous-compte est obligatoire." },
  "38": { candidateIds: ["V111", "V112", "V113"], reason: "Le compte 38 regroupe plusieurs catégories de stocks en transit ou en consignation. Le sous-compte et la nature du stock sont nécessaires." },
  "39": { candidateIds: ["V111", "V112", "V113"], reason: "Le compte 39 regroupe les dépréciations de plusieurs catégories de stocks. Le poste d'actif concerné doit être identifié." },
  "40": { candidateIds: ["V114", "V218"], reason: "Le compte 40 regroupe les dettes fournisseurs et les avances/acomptes débiteurs. Le détail est nécessaire pour éviter une compensation actif-passif." },
  "41": { candidateIds: ["V115", "V217"], reason: "Le compte 41 regroupe les créances clients et les avances reçues créditeurs. Le détail est nécessaire pour éviter une compensation actif-passif." },
  "42": { candidateIds: ["V116", "V220"], reason: "Le compte 42 regroupe les avances au personnel et les dettes envers le personnel. Le sous-compte est obligatoire." },
  "43": { candidateIds: ["V116", "V219"], reason: "Le compte 43 comprend les dettes sociales et les produits à recevoir. Le sous-compte est obligatoire." },
  "44": { candidateIds: ["V116", "V219"], reason: "Le compte 44 regroupe des créances fiscales et des dettes envers l'État. Le sous-compte est obligatoire." },
  "48": { candidateIds: ["V110", "V216"], reason: "Le compte 48 regroupe les créances et les dettes hors activités ordinaires. Le sous-compte est obligatoire." },
  "428": { candidateIds: ["V116", "V220"], reason: "Le compte 428 regroupe les charges à payer et les produits à recevoir du personnel. Le sous-compte est obligatoire." },
  "438": { candidateIds: ["V116", "V219"], reason: "Le compte 438 regroupe les charges à payer et les produits à recevoir des organismes sociaux. Le sous-compte est obligatoire." },
  "444": { candidateIds: ["V116", "V219"], reason: "Le compte 444 distingue la TVA due (4441) du crédit de TVA à reporter (4449). Le sous-compte est obligatoire." },
  "449": { candidateIds: ["V116", "V219"], reason: "Le compte 449 regroupe des créances et dettes diverses envers l'État. Le sous-compte est obligatoire." },
  "499": { candidateIds: ["V216", "V227", "V228"], reason: "Le compte 499 regroupe les provisions à court terme d'exploitation (4991), financières (4997) et HAO (4998), qui relèvent de postes distincts du passif. Le sous-compte est obligatoire." },
  "56": { candidateIds: ["V222", "V223"], reason: "Le compte 56 regroupe les crédits de trésorerie et les crédits d'escompte. Le sous-compte est nécessaire." },
  "58": { candidateIds: ["V120"], reason: "Le compte 58 regroupe les régies d'avances, accréditifs et virements internes. Vérifiez le détail et les soldes de transit avant de les intégrer aux disponibilités." },
  "49": { candidateIds: ["V110", "V114", "V115", "V116", "V216", "V220", "V227", "V228"], reason: "Le compte 49 regroupe des dépréciations de plusieurs postes d'actif et des provisions pour risques à court terme. Le sous-compte est obligatoire." },
  "52": { candidateIds: ["V120", "V223"], reason: "Le compte 52 peut regrouper des banques débitrices et des découverts créditeurs. Les soldes bancaires ne doivent pas être compensés." },
  "59": { candidateIds: ["V118", "V119", "V120", "V227"], reason: "Le compte 59 regroupe des dépréciations de plusieurs postes de trésorerie et les provisions financières à court terme (599). Le sous-compte est obligatoire." },
  "67": { candidateIds: ["V331", "V332", "V355"], reason: "Le compte 67 regroupe des frais financiers et des charges provisionnées financières. Le sous-compte est nécessaire pour calculer le résultat financier et la CAF." },
  "68": { candidateIds: ["V326", "V332"], reason: "Le compte 68 distingue les amortissements d'exploitation (681) des amortissements à caractère financier (687)." },
  "69": { candidateIds: ["V326", "V332"], reason: "Le compte 69 regroupe les dotations d'exploitation (691) et financières (697). Le sous-compte est nécessaire." },
  "70": { candidateIds: ["V301", "V305", "V306", "V309"], reason: "Le compte 70 regroupe plusieurs natures de ventes et de produits accessoires. Le sous-compte est nécessaire pour calculer le chiffre d'affaires." },
  "75": { candidateIds: ["V343", "V344", "V350", "V351"], reason: "Le compte 75 regroupe les autres produits, les cessions courantes et les reprises de provisions/dépréciations. Le sous-compte est nécessaire." },
  "77": { candidateIds: ["V328", "V329", "V352"], reason: "Le compte 77 regroupe les revenus financiers et les reprises de provisions/dépréciations financières. Le sous-compte est nécessaire." },
  "78": { candidateIds: ["V325", "V330"], reason: "Le compte 78 regroupe les transferts de charges d'exploitation et financiers. Le sous-compte est nécessaire." },
  "79": { candidateIds: ["V324", "V329", "V349"], reason: "Le compte 79 regroupe plusieurs reprises de provisions, dépréciations et subventions. Le sous-compte est nécessaire." },
};

function shortTermMixedAccountFamily(accountNumber: string): string | null {
  const digits = accountNumber.replace(/\D/g, "").replace(/0+$/, "");
  for (const [family, definition] of Object.entries(SHORT_TERM_MIXED_ACCOUNT_FAMILIES)) {
    if (digits === family || (digits.startsWith(family) && !definition.allowed.some((allowed) => digits.startsWith(allowed)))) {
      return family;
    }
  }
  return null;
}

export function suggestSyscohadaVariable(line: BalanceLineDraft): MappingSuggestion {
  const rawLabel = (line.account_label ?? "").trim();
  const accountNumber = line.account_number.trim();
  const hasValidClosingSides = line.closing_debit !== null && line.closing_credit !== null
    && !(line.closing_debit > 0 && line.closing_credit > 0);
  const closingNet = hasValidClosingSides
    ? line.closing_debit! - line.closing_credit!
    : null;
  if (accountNumber.startsWith("404") && hasValidClosingSides && line.closing_debit! > line.closing_credit!) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "aucune",
      suggestedVariableId: null,
      candidates: [],
      reason: "Un solde débiteur du compte 404 est anormal pour un fournisseur d'immobilisations ; vérifiez l'écriture et utilisez le compte 25 adapté pour les avances sur immobilisations.",
    };
  }
  if (accountNumber.startsWith("13")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "aucune",
      suggestedVariableId: null,
      candidates: [],
      reason: "Le compte 13 porte le résultat net déjà recalculé par FISFIN à partir des classes 6, 7 et 8 ; il ne doit pas alimenter directement V207.",
    };
  }
  const aggregateRule = SYSCOHADA_AGGREGATE_ACCOUNT_RULES[accountNumber];
  if (aggregateRule) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: aggregateRule.candidateIds.map((id) => {
        const variable = VARIABLE_BY_ID.get(id)!;
        return { id, label: variable.label, confidence: "Moyen" };
      }),
      reason: aggregateRule.reason + " Détaillez la balance au niveau des sous-comptes avant de confirmer l'affectation.",
    };
  }
  const mixedFamily = shortTermMixedAccountFamily(accountNumber);
  if (mixedFamily) {
    const candidates = SHORT_TERM_MIXED_ACCOUNT_FAMILIES[mixedFamily]!.candidates
      .map((id) => VARIABLE_BY_ID.get(id)!)
      .map((variable) => ({ id: variable.id, label: variable.label, confidence: "Moyen" }));
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates,
      reason: "Le compte " + mixedFamily + " agrège des dépréciations non décaissables et des provisions pour risques à court terme. Le détail du sous-compte est indispensable pour calculer la CAF sans approximation.",
    };
  }
  if (/^18[4-8]/.test(accountNumber)) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: ["V116", "V211", "V220"].map((id) => {
        const variable = VARIABLE_BY_ID.get(id)!;
        return { id, label: variable.label, confidence: "Moyen" };
      }),
      reason: "Les comptes 184 à 188 sont des comptes de liaison entre établissements ou sociétés en participation. Leur traitement dépend des comptes réciproques et de la consolidation ; le seul sens du solde ne suffit pas à les classer.",
    };
  }
  if (accountNumber.startsWith("1962")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: ["V108", "V213"].map((id) => {
        const variable = VARIABLE_BY_ID.get(id)!;
        return { id, label: variable.label, confidence: "Moyen" };
      }),
      reason: "Le compte 1962 correspond à l'actif du régime de retraite et ne doit pas être assimilé automatiquement aux provisions pour pensions du compte 1961. Vérifiez sa présentation dans le bilan.",
    };
  }
  if (accountNumber.startsWith("104")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: [{ id: "V201", label: VARIABLE_BY_ID.get("V201")!.label, confidence: "Moyen" }],
      reason: "Le compte 104 est un compte temporaire de l'exploitant, soldé à la clôture vers le capital personnel. Il ne doit pas être assimilé automatiquement au capital en cours d'exercice ; confirmez son traitement selon la forme de l'entité et la période.",
    };
  }
  if (accountNumber.startsWith("110")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: [{ id: "V206", label: VARIABLE_BY_ID.get("V206")!.label, confidence: "Moyen" }],
      reason: "Le numéro du compte et son libellé ne correspondent pas au SYSCOHADA révisé : le report à nouveau créditeur utilise le compte 121 et le report à nouveau débiteur le compte 129. Corrigez la balance source.",
    };
  }
  if (/^(?:387[12]?|388|398)/.test(accountNumber)) {
    const candidates = ["V111", "V112", "V113"].map((id) => VARIABLE_BY_ID.get(id)!)
      .map((variable) => ({ id: variable.id, label: variable.label, confidence: "Moyen" }));
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates,
      reason: "Le compte de stocks en consignation, issu d'immobilisations hors service ou de dépréciation des stocks en transit ne permet pas d'identifier seul la catégorie de stock. Ventilez selon la nature réelle du stock avant affectation.",
    };
  }
  if (accountNumber.startsWith("591")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: ["V118", "V119"].map((id) => {
        const variable = VARIABLE_BY_ID.get(id)!;
        return { id, label: variable.label, confidence: "Moyen" };
      }),
      reason: "Le compte 591 couvre les dépréciations de titres et de valeurs à encaisser. La catégorie de l'actif déprécié doit être identifiée avant de choisir entre V118 et V119.",
    };
  }
  if (accountNumber.startsWith("594")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "aucune",
      suggestedVariableId: null,
      candidates: [],
      reason: "Le compte 594 concerne les dépréciations des instruments de trésorerie de la classe 54. Le dictionnaire FISFIN ne possède pas de poste direct correspondant ; aucune affectation automatique n'est sûre.",
    };
  }
  if (accountNumber.startsWith("54")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "aucune",
      suggestedVariableId: null,
      candidates: [],
      reason: "Les instruments de trésorerie de la classe 54 ne disposent pas d'une rubrique directe dédiée dans le dictionnaire financier actuel. Ne les assimilez pas automatiquement aux titres de placement ou aux disponibilités.",
    };
  }
  if (accountNumber.startsWith("13")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "aucune",
      suggestedVariableId: null,
      candidates: [],
      reason: "Le compte 13 porte le résultat net déjà recalculé par FISFIN à partir des classes 6, 7 et 8 ; il ne doit pas alimenter directement V207.",
    };
  }
  const hasAccountPrefixForConflict = rawLabel.toLowerCase().startsWith(accountNumber.toLowerCase())
    && (rawLabel.length === accountNumber.length || /[\s\-–:/.]/.test(rawLabel[accountNumber.length] ?? ""));
  const normalizedSourceLabel = normalizeAccountingLabel(
    hasAccountPrefixForConflict ? rawLabel.slice(accountNumber.length).replace(/^[\s\-–:/.]+/, "") : rawLabel,
  );
  const accountLabelConflict = SYSCOHADA_ACCOUNT_LABEL_CONFLICTS.find((rule) =>
    accountNumber.startsWith(rule.accountPrefix)
      && rule.conflictingLabels.some((candidate) => normalizeAccountingLabel(candidate) === normalizedSourceLabel),
  );
  if (accountLabelConflict) {
    const codeVariable = VARIABLE_BY_ID.get(accountLabelConflict.codeVariableId)!;
    const labelVariable = VARIABLE_BY_ID.get(accountLabelConflict.labelVariableId)!;
    const candidates = [codeVariable, labelVariable]
      .filter((variable, index, all) => all.findIndex((candidate) => candidate.id === variable.id) === index)
      .map((variable) => ({ id: variable.id, label: variable.label, confidence: "Moyen" }));
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates,
      reason: `Le numéro du compte et son libellé sont incohérents : ${accountLabelConflict.description} Corrigez la balance source avant de confirmer l'affectation.`,
    };
  }
  const specialLabelConflict = (targetId: string): MappingSuggestion | null => {
    const hasAccountPrefix = rawLabel.toLowerCase().startsWith(accountNumber.toLowerCase())
      && (rawLabel.length === accountNumber.length || /[\s\-–:/.]/.test(rawLabel[accountNumber.length] ?? ""));
    const label = normalizeAccountingLabel(hasAccountPrefix ? rawLabel.slice(accountNumber.length).replace(/^[\s\-–:/.]+/, "") : rawLabel)
      .replace(/^(?:amortissements?|depreciations?)\s+/, "")
      .replace(/^(?:des?|du|de la|de l)\s+/, "");
    const candidate = SYSCOHADA_VARIABLES.find((item) =>
      item.statement !== "TFT" && !DERIVED_SYSCOHADA_VARIABLE_IDS.has(item.id)
      && [item.label, ...item.aliases].some((alias) => normalizeAccountingLabel(alias) === label),
    );
    if (!candidate || candidate.id === targetId) return null;
    const target = VARIABLE_BY_ID.get(targetId)!;
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: [
        { id: target.id, label: target.label, confidence: "Moyen" },
        { id: candidate.id, label: candidate.label, confidence: "Moyen" },
      ],
      reason: "Le numéro du compte correcteur et son libellé désignent deux rubriques différentes ; aucune affectation automatique n'est proposée.",
    };
  };
  if (accountNumber.startsWith("2951") || accountNumber.startsWith("2952")) {
    const conflict = specialLabelConflict("V124");
    if (conflict) return conflict;
    const definition = VARIABLE_BY_ID.get("V124")!;
    const hasAccountPrefix = rawLabel.toLowerCase().startsWith(accountNumber.toLowerCase())
      && (rawLabel.length === accountNumber.length || /[\s\-–:/.]/.test(rawLabel[accountNumber.length] ?? ""));
    const normalizedLabel = normalizeAccountingLabel(
      hasAccountPrefix ? rawLabel.slice(accountNumber.length).replace(/^[\s\-–:/.]+/, "") : rawLabel,
    ).replace(/^(?:amortissements?|depreciations?)\s+/, "").replace(/^(?:des?|du|de la|de l)\s+/, "");
    const exactLabel = [definition.label, ...definition.aliases]
      .some((alias) => normalizeAccountingLabel(alias) === normalizedLabel);
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "proposition",
      suggestedVariableId: definition.id,
      candidates: [{ id: definition.id, label: definition.label, confidence: !rawLabel || exactLabel ? "Élevé" : "Moyen" }],
      reason: "Compte correcteur d'actif : les dépréciations des avances sur immobilisations diminuent les avances versées et sont agrégées dans V124 pour présenter leur valeur nette.",
    };
  }
  // Les comptes correcteurs d'actif sont agrégés dans le poste net correspondant :
  // 2844 diminue la valeur nette du matériel (V105) et 491 diminue les créances clients (V115).
  // Ces règles explicites évitent de présenter amortissements/dépréciations comme des actifs autonomes.
  if (accountNumber.startsWith("2844")) {
    const conflict = specialLabelConflict("V105");
    if (conflict) return conflict;
    const definition = VARIABLE_BY_ID.get("V105")!;
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "proposition",
      suggestedVariableId: definition.id,
      candidates: [{ id: definition.id, label: definition.label, confidence: "Élevé" }],
      reason: "Compte correcteur d'actif : les amortissements cumulés du matériel diminuent sa valeur brute et sont agrégés dans V105 pour présenter la valeur nette comptable.",
    };
  }
  if (accountNumber.startsWith("491")) {
    const conflict = specialLabelConflict("V115");
    if (conflict) return conflict;
    const definition = VARIABLE_BY_ID.get("V115")!;
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "proposition",
      suggestedVariableId: definition.id,
      candidates: [{ id: definition.id, label: definition.label, confidence: "Élevé" }],
      reason: "Compte correcteur d'actif : les dépréciations des comptes clients diminuent les créances clients et sont agrégées dans V115 pour présenter leur valeur nette.",
    };
  }
  if (accountNumber.startsWith("2936")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "aucune",
      suggestedVariableId: null,
      candidates: [],
      reason: "La subdivision 2936 n'est pas prévue dans le plan SYSCOHADA révisé. Vérifiez le numéro de compte dans la balance source.",
    };
  }
  if (accountNumber.startsWith("2949")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: ["V105", "V106"].map((id) => {
        const variable = VARIABLE_BY_ID.get(id)!;
        return { id, label: variable.label, confidence: "Moyen" };
      }),
      reason: "Le compte 2949 concerne les dépréciations du matériel en cours. La rubrique dépend de la nature du matériel (équipement ou transport) et doit être confirmée.",
    };
  }
  if (accountNumber.startsWith("2939")) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: ["V103", "V104"].map((id) => {
        const variable = VARIABLE_BY_ID.get(id)!;
        return { id, label: variable.label, confidence: "Moyen" };
      }),
      reason: "Le compte 2939 concerne les dépréciations de bâtiments et installations en cours. Le poste dépend de la nature des immobilisations en cours ; le compte doit être ventilé.",
    };
  }
  const oppositeSideVariable = closingNet === null ? null
    : accountNumber.startsWith("409") ? (closingNet < 0 ? "V218" : "V114")
    : accountNumber.startsWith("419") ? (closingNet > 0 ? "V115" : "V217")
    : accountNumber.startsWith("40") && !accountNumber.startsWith("404") ? (closingNet > 0 ? "V114" : "V218")
    : accountNumber.startsWith("41") ? (closingNet < 0 ? "V217" : "V115")
    : accountNumber.startsWith("52") ? (closingNet < 0 ? "V223" : "V120")
    : accountNumber.startsWith("42") ? (closingNet > 0 ? "V116" : "V220")
    : accountNumber.startsWith("43") || accountNumber.startsWith("44") ? (closingNet > 0 ? "V116" : "V219")
    : accountNumber.startsWith("181") || accountNumber.startsWith("182") || accountNumber.startsWith("183") || accountNumber.startsWith("184") || accountNumber.startsWith("188") ? (closingNet > 0 ? "V116" : "V211")
    : accountNumber.startsWith("185") || accountNumber.startsWith("186") || accountNumber.startsWith("187") || accountNumber.startsWith("45") || accountNumber.startsWith("46") ? (closingNet > 0 ? "V116" : "V220")
    : null;
  if (oppositeSideVariable && closingNet !== 0) {
    const definition = VARIABLE_BY_ID.get(oppositeSideVariable);
    if (definition) {
      const normalSideVariable =
        accountNumber.startsWith("409") ? "V114"
        : accountNumber.startsWith("419") ? "V217"
        : accountNumber.startsWith("40") ? "V218"
        : accountNumber.startsWith("41") ? "V115"
        : accountNumber.startsWith("421") ? "V116"
        : accountNumber.startsWith("42") ? "V220"
        : accountNumber.startsWith("4387") ? "V116"
        : accountNumber.startsWith("43") ? "V219"
        : accountNumber.startsWith("4449") || accountNumber.startsWith("445") || accountNumber.startsWith("4487")
          || /^449[2-6]/.test(accountNumber) ? "V116"
        : accountNumber.startsWith("44") ? "V219"
        : accountNumber.startsWith("52") ? "V120"
        : accountNumber.startsWith("181") || accountNumber.startsWith("182") || accountNumber.startsWith("183") ? "V211"
        : null;
      const requiresReview = (
        accountNumber.startsWith("184") || accountNumber.startsWith("185") || accountNumber.startsWith("188")
        || accountNumber.startsWith("45") || accountNumber.startsWith("46")
        || (normalSideVariable !== null && oppositeSideVariable !== normalSideVariable)
      );
      return {
        sourceRow: line.source_row,
        accountNumber: line.account_number,
        accountLabel: line.account_label,
        status: "proposition",
        suggestedVariableId: definition.id,
        candidates: [{
          id: definition.id,
          label: definition.label,
          confidence: requiresReview ? "Moyen" : "Élevé",
        }],
        reason: requiresReview
          ? "Le sens du solde conduit à un reclassement ou concerne un compte mixte ; vérifiez la nature de l'opération avant de confirmer."
          : "Affectation cohérente avec la nature du compte et son solde de clôture.",
      };
    }
  }
  const codeRule = SYSCOHADA_ACCOUNT_CODE_RULES
    .filter((rule) => accountNumber.startsWith(rule.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];

  const hasAccountPrefix = rawLabel.toLowerCase().startsWith(accountNumber.toLowerCase()) &&
    (rawLabel.length === accountNumber.length || /[\s\-–:/.]/.test(rawLabel[accountNumber.length] ?? ""));
  const label = normalizeAccountingLabel(hasAccountPrefix ? rawLabel.slice(accountNumber.length).replace(/^[\s\-–:/.]+/, "") : rawLabel);
  const labelForMatching = label
    .replace(/^(?:amortissements?|depreciations?)\s+/, "")
    .replace(/^(?:des?|du|de la|de l)\s+/, "");
  const matches = SYSCOHADA_VARIABLES.filter((item) =>
    item.statement !== "TFT" &&
    !DERIVED_SYSCOHADA_VARIABLE_IDS.has(item.id) &&
    [item.label, ...item.aliases].some((candidate) => normalizeAccountingLabel(candidate) === labelForMatching),
  );
  const labelCandidates = matches.map(({ id, label: name, confidence }) => ({ id, label: name, confidence }));
  const codeDefinition = codeRule ? VARIABLE_BY_ID.get(codeRule.id) : undefined;

  // Un libellé exact qui contredit le plan de comptes est une anomalie de source,
  // même sur un préfixe de deux chiffres : aucune des deux rubriques ne doit être choisie automatiquement.
  if (codeRule && codeDefinition) {
    if (labelCandidates.length === 1 && labelCandidates[0]!.id !== codeRule.id) {
      const labelCandidate = labelCandidates[0]!;
      return {
        sourceRow: line.source_row,
        accountNumber: line.account_number,
        accountLabel: line.account_label,
        status: "ambigue",
        suggestedVariableId: null,
        candidates: [
          { id: codeDefinition.id, label: codeDefinition.label, confidence: "Moyen" },
          { ...labelCandidate, confidence: "Moyen" },
        ],
        reason: "Le numéro de compte et son libellé désignent deux rubriques différentes ; aucune affectation automatique n'est proposée.",
      };
    }
    if (codeRule.prefix.length <= 2 && labelCandidates.length === 1) {
      const candidate = labelCandidates[0]!;
      const labelConflictsWithAccountFamily = candidate.id !== codeRule.id;
      return {
        sourceRow: line.source_row,
        accountNumber: line.account_number,
        accountLabel: line.account_label,
        status: "proposition",
        suggestedVariableId: candidate.id,
        candidates: [{ ...candidate, confidence: labelConflictsWithAccountFamily ? "Moyen" : codeRule.confidence }],
      };
    }
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "proposition",
      suggestedVariableId: codeDefinition.id,
      candidates: [{
        id: codeDefinition.id,
        label: codeDefinition.label,
        confidence: !rawLabel || (labelCandidates.length === 1 && labelCandidates[0]!.id === codeRule.id)
          ? codeRule.confidence
          : "Moyen",
      }],
    };
  }

  if (labelCandidates.length === 1) {
    return {
      sourceRow: line.source_row,
      accountNumber: line.account_number,
      accountLabel: line.account_label,
      status: "ambigue",
      suggestedVariableId: null,
      candidates: [{ ...labelCandidates[0]!, confidence: "Moyen" }],
      reason: "Le libellé correspond à une rubrique, mais le numéro de compte n'est pas reconnu dans le référentiel SYSCOHADA révisé. Une confirmation manuelle est nécessaire.",
    };
  }
  return {
    sourceRow: line.source_row,
    accountNumber: line.account_number,
    accountLabel: line.account_label,
    status: labelCandidates.length > 1 ? "ambigue" : "aucune",
    suggestedVariableId: null,
    candidates: labelCandidates,
  };
}

/**
 * Corrige les affectations historiques connues qui faussaient les capitaux propres, les SIG, la CAF et le classement des dettes.
 * Les lignes explicitement exclues restent inchangées.
 */
export function normalizeLegacySyscohadaAssignments(
  lines: BalanceLineDraft[],
  assignments: Record<number, string>,
  excludedSourceRows: number[] = [],
): { assignments: Record<number, string>; corrections: string[] } {
  const normalized = { ...assignments };
  const excluded = new Set(excludedSourceRows);
  const corrections: string[] = [];

  for (const line of lines) {
    if (excluded.has(line.source_row)) continue;
    const accountNumber = line.account_number.trim();
    const currentVariable = normalized[line.source_row];

    if (accountNumber.startsWith("404") && currentVariable === "V218") {
      normalized[line.source_row] = "V216";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V218 corrigée vers V216 (fournisseurs d'immobilisations HAO).`);
    } else if (accountNumber.startsWith("4991") && currentVariable !== "V228") {
      normalized[line.source_row] = "V228";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique ${currentVariable ?? "non définie"} corrigée vers V228 (provision pour risque à court terme d'exploitation, distincte des autres dettes).`);
    } else if ((accountNumber.startsWith("4997") || accountNumber.startsWith("599")) && currentVariable !== "V227") {
      normalized[line.source_row] = "V227";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique ${currentVariable ?? "non définie"} corrigée vers V227 (provisions financières à court terme, passif circulant, distinctes des autres dettes).`);
    } else if ((accountNumber.startsWith("1011") || accountNumber.startsWith("1012")) && currentVariable === "V202") {
      normalized[line.source_row] = "V201";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V202 corrigée vers V201 (les comptes 1011 et 1012 restent dans le capital social ; seul le compte 109 est soustractif).`);
    } else if (
      accountNumber.startsWith("106") &&
      currentVariable === "V205" &&
      !normalizeAccountingLabel(line.account_label ?? "").includes("reserv")
    ) {
      normalized[line.source_row] = "V204";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V205 corrigée vers V204 (écarts de réévaluation).`);
    } else if (accountNumber.startsWith("6591") && currentVariable !== "V354") {
      normalized[line.source_row] = "V354";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V326 corrigée vers V354 (provision d'exploitation à court terme, non assimilable à une dépréciation non décaissable).`);
    } else if (accountNumber.startsWith("6791") && currentVariable !== "V355") {
      normalized[line.source_row] = "V355";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V332 corrigée vers V355 (provision financière à court terme).`);
    } else if (accountNumber.startsWith("8391") && currentVariable !== "V356") {
      normalized[line.source_row] = "V356";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V347 corrigée vers V356 (provision HAO à court terme).`);
    } else if (accountNumber.startsWith("7591") && currentVariable !== "V351") {
      normalized[line.source_row] = "V351";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V350 corrigée vers V351 (reprise de provision d'exploitation à court terme).`);
    } else if (accountNumber.startsWith("7791") && currentVariable !== "V352") {
      normalized[line.source_row] = "V352";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V329 corrigée vers V352 (reprise de provision financière à court terme).`);
    } else if (accountNumber.startsWith("8491") && currentVariable !== "V353") {
      normalized[line.source_row] = "V353";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V346 corrigée vers V353 (reprise de provision HAO à court terme).`);
    } else if ((accountNumber.startsWith("8393") || accountNumber.startsWith("8394")) && currentVariable === "V338") {
      normalized[line.source_row] = "V347";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V338 corrigée vers V347 (charges de dépréciation HAO).`);
    } else if ((accountNumber.startsWith("7593") || accountNumber.startsWith("7594")) && currentVariable === "V324") {
      normalized[line.source_row] = "V350";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V324 corrigée vers V350 (reprises de dépréciations d'exploitation à court terme).`);
    } else if (accountNumber.startsWith("7795") && currentVariable === "V328") {
      normalized[line.source_row] = "V329";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V328 corrigée vers V329 (reprises de dépréciations financières).`);
    } else if ((accountNumber.startsWith("8493") || accountNumber.startsWith("8494")) && currentVariable === "V336") {
      normalized[line.source_row] = "V346";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V336 corrigée vers V346 (reprises de dépréciations HAO).`);
    } else if (accountNumber.startsWith("754") && currentVariable === "V343") {
      normalized[line.source_row] = "V344";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V343 corrigée vers V344 (cessions courantes d'immobilisations).`);
    } else if (accountNumber.startsWith("777") && currentVariable === "V349") {
      normalized[line.source_row] = "V328";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation historique V349 corrigée vers V328 (revenus financiers).`);
    } else if (accountNumber.startsWith("799") && currentVariable !== "V349") {
      normalized[line.source_row] = "V349";
      corrections.push(`Ligne ${line.source_row} — compte ${accountNumber} : affectation corrigée vers V349 (reprises de subventions d’investissement).`);
    }
  }

  return { assignments: normalized, corrections };
}

export interface VariableAggregationResult {
  variables: Record<string, number>;
  openingVariables: Record<string, number>;
  openingBalancesComplete: boolean;
  unmappedRows: number[];
  excludedRows: number[];
  issues: string[];
  readyToCalculate: boolean;
  tftProvided: false;
  durationMonths: number | null;
}

export interface VariableAggregationOptions {
  mapping: BalanceColumnMapping;
  assignments: Record<number, string>;
  excludedSourceRows?: number[];
  exclusionReasons?: Record<number, string>;
  periodType: "annuelle" | "cumulee" | "periodique";
  periodMonths?: number;
  hasBlockingIssues?: boolean;
}

/**
 * Agrège uniquement les comptes explicitement affectés par l'utilisateur.
 * Les cellules vides d'un côté débit/crédit valent zéro uniquement si les deux
 * colonnes correspondantes ont été associées ; une colonne absente ne vaut jamais zéro.
 * Les sous-totaux et totaux calculés ne sont pas mappables depuis une balance.
 */
export function aggregateMappedBalanceLines(
  lines: BalanceLineDraft[],
  options: VariableAggregationOptions,
): VariableAggregationResult {
  const excluded = new Set(options.excludedSourceRows ?? []);
  const variables: Record<string, number> = {};
  const openingVariables: Record<string, number> = {};
  const hasOpeningColumns = options.mapping.opening_debit !== undefined && options.mapping.opening_credit !== undefined;
  let hasBalanceLines = false;
  // Le compte 13 est exclu du mapping direct car son résultat est reconstruit
  // depuis les mouvements mensuels ; son solde d'ouverture reste reconstituable par YTD.
  const excludedBalanceLines = lines.some((line) => excluded.has(line.source_row)
    && /^[1-5]/.test(line.account_number.trim())
    && !line.account_number.trim().startsWith("13"));
  let openingBalancesComplete = hasOpeningColumns && !excludedBalanceLines;
  const unmappedRows: number[] = [];
  const issues: string[] = [];
  const directLines = lines.filter((line) => !excluded.has(line.source_row));
  for (const sourceRow of excluded) {
    const reason = options.exclusionReasons?.[sourceRow]?.trim() ?? "";
    if (reason.length < 10 || reason.length > 500) {
      issues.push(`Ligne ${sourceRow} : un motif d'exclusion de 10 à 500 caractères est obligatoire.`);
    }
  }
  if (options.periodType === "cumulee" && (!options.periodMonths || options.periodMonths < 1 || options.periodMonths > 12)) {
    issues.push("Période cumulée : renseignez le nombre de mois couverts (1 à 12) pour conserver la durée réelle de l’exercice.");
  }

  for (const line of directLines) {
    const variableId = options.assignments[line.source_row];
    if (!variableId) {
      unmappedRows.push(line.source_row);
      if (/^[1-5]/.test(line.account_number.trim())) openingBalancesComplete = false;
      continue;
    }
    const accountCode = line.account_number.trim();
    const closingBalanceDebit = line.closing_debit ?? 0;
    const closingBalanceCredit = line.closing_credit ?? 0;
    if (accountCode.startsWith("13")) {
      issues.push(`Ligne ${line.source_row} : le compte ${accountCode} porte le résultat net cumulé ; il ne peut pas être affecté directement à une variable. Excluez-le du mapping financier avec un motif explicite : FISFIN reconstitue V207 depuis les mouvements mensuels des classes 6, 7 et 8.`);
      openingBalancesComplete = false;
      continue;
    }
    if (accountCode.startsWith("404") && closingBalanceDebit - closingBalanceCredit > 0) {
      issues.push(`Ligne ${line.source_row} : le compte 404 fournisseur d'immobilisations présente un solde débiteur ; reclassifiez l'avance sur immobilisation au compte 25 adapté avant validation.`);
      openingBalancesComplete = false;
      continue;
    }
    if (DERIVED_SYSCOHADA_VARIABLE_IDS.has(variableId)) {
      issues.push(`Ligne ${line.source_row} : ${variableId} est un sous-total calculé par FISFIN et ne peut pas recevoir directement un compte de balance.`);
      if (/^[1-5]/.test(line.account_number.trim())) openingBalancesComplete = false;
      continue;
    }
    const aggregateAccountRule = SYSCOHADA_AGGREGATE_ACCOUNT_RULES[line.account_number.trim()];
    if (aggregateAccountRule) {
      issues.push(`Ligne ${line.source_row} : le compte collectif ${line.account_number} mélange plusieurs rubriques SYSCOHADA et ne peut pas être affecté directement. ${aggregateAccountRule.reason}`);
      if (/^[1-5]/.test(line.account_number.trim())) openingBalancesComplete = false;
      continue;
    }
    const definition = VARIABLE_BY_ID.get(variableId);
    if (!definition || definition.statement === "TFT") {
      issues.push(`Ligne ${line.source_row} : variable ${variableId} inconnue ou non importable depuis une balance.`);
      if (/^[1-5]/.test(line.account_number.trim())) openingBalancesComplete = false;
      continue;
    }

    const isBalance = definition.statement === "Bilan actif" || definition.statement === "Bilan passif";
    if (isBalance && (accountCode.startsWith("585") || accountCode.startsWith("588"))) {
      if (line.closing_debit === null || line.closing_credit === null) {
        issues.push(`Ligne ${line.source_row} : le compte de passage ${accountCode} doit disposer de soldes de clôture vérifiables et être soldé avant validation.`);
        openingBalancesComplete = false;
        continue;
      }
      if (Math.abs(line.closing_debit) > 0.000001 || Math.abs(line.closing_credit) > 0.000001) {
        issues.push(`Ligne ${line.source_row} : le compte de passage ${accountCode} présente un montant en solde de clôture. Les virements internes doivent être soldés après régularisation ; vérifiez les écritures avant de l'intégrer à la trésorerie.`);
        openingBalancesComplete = false;
        continue;
      }
    }
    if (line.account_number.trim().startsWith("54") || line.account_number.trim().startsWith("594") || line.account_number.trim().startsWith("2936")) {
      issues.push(`Ligne ${line.source_row} : le compte ${line.account_number} ne dispose pas d'une variable financière directe prise en charge par le référentiel FISFIN. Il doit être exclu avec justification ou faire l'objet d'une évolution du dictionnaire avant calcul.`);
      continue;
    }
    const mixedFamily = shortTermMixedAccountFamily(line.account_number);
    if (mixedFamily) {
      issues.push(`Ligne ${line.source_row} : le compte agrégé ${line.account_number} doit être détaillé par sous-compte (4 chiffres minimum) avant validation. Les provisions à court terme et les dépréciations ne se traitent pas de la même manière dans la CAF.`);
      continue;
    }
    const accountClass = line.account_number.trim().charAt(0);
    const balanceAccountClass = /^[1-5]$/.test(accountClass);
    const incomeAccountClass = /^[678]$/.test(accountClass);
    const accountClassMismatch =
      (balanceAccountClass && !isBalance) ||
      (incomeAccountClass && isBalance) ||
      (accountClass === "1" && !line.account_number.trim().startsWith("18") && definition.statement !== "Bilan passif") ||
      ((accountClass === "2" || accountClass === "3") && definition.statement !== "Bilan actif");
    if (accountClassMismatch) {
      issues.push(`Ligne ${line.source_row} : le compte ${line.account_number} (classe ${accountClass}) ne peut pas être affecté à ${variableId} (${definition.statement}). Vérifiez la correspondance SYSCOHADA.`);
      if (balanceAccountClass) openingBalancesComplete = false;
      continue;
    }
    // En balance périodique, les classes 6 et 7 représentent les mouvements du mois.
    // Le moteur adapte ensuite les indicateurs exprimés en jours/années à la durée réelle.

    const debitField = isBalance ? "closing_debit" : "period_debit";
    const creditField = isBalance ? "closing_credit" : "period_credit";
    if (options.mapping[debitField] === undefined || options.mapping[creditField] === undefined) {
      issues.push(`Ligne ${line.source_row} : les deux colonnes débit et crédit requises pour ${variableId} ne sont pas associées.`);
      if (isBalance) openingBalancesComplete = false;
      continue;
    }

    const debitRaw = line[debitField];
    const creditRaw = line[creditField];
    if (debitRaw === null && creditRaw === null) {
      issues.push(`Ligne ${line.source_row} : aucun montant dans les colonnes mappées ; elle doit être corrigée ou explicitement exclue.`);
      if (isBalance) openingBalancesComplete = false;
      continue;
    }
    const debit = debitRaw ?? 0;
    const credit = creditRaw ?? 0;
    if (line.account_number.trim().startsWith("56") && debit > credit) {
      issues.push(`Ligne ${line.source_row} : le compte de crédit de trésorerie ${line.account_number} présente un solde débiteur anormal. Vérifiez le compte source avant de calculer l'endettement de trésorerie.`);
      continue;
    }
    if (/^(?:50|51|53|55|57)/.test(line.account_number.trim()) && credit > debit) {
      issues.push(`Ligne ${line.source_row} : le compte de trésorerie ${line.account_number} présente un solde créditeur anormal. Il ne doit pas être compensé avec les autres disponibilités ; vérifiez le compte source ou reclassez l'opération selon le SYSCOHADA.`);
      continue;
    }
    // Les variations de stocks sont des charges : leur solde débiteur augmente la charge et leur solde créditeur la diminue.
    // Elles doivent donc conserver le sens débit - crédit, contrairement aux produits variables (ex. production stockée).
    const signed = definition.nature.startsWith("Débiteur") || DEBIT_NATURE_VARIABLE_IDS.has(variableId) ? debit - credit : credit - debit;
    if (line.account_number.startsWith("75")) {
      const expectedVariableId = line.account_number.startsWith("754")
        ? "V344"
        : line.account_number.startsWith("7591")
          ? "V351"
          : line.account_number.startsWith("7593") || line.account_number.startsWith("7594")
            ? "V350"
            : "V343";
      if (variableId !== expectedVariableId) {
        issues.push(`Ligne ${line.source_row} : le compte ${line.account_number} doit être affecté à ${expectedVariableId}, pas à ${variableId}.`);
        continue;
      }
    }
    const strictAccountRules = [
      { prefix: "25", id: "V124" }, { prefix: "295", id: "V124" },
      { prefix: "381", id: "V111" }, { prefix: "382", id: "V112" }, { prefix: "383", id: "V112" }, { prefix: "386", id: "V113" },
      { prefix: "6591", id: "V354" }, { prefix: "6593", id: "V326" }, { prefix: "6594", id: "V326" },
      { prefix: "6791", id: "V355" }, { prefix: "6795", id: "V332" },
      { prefix: "687", id: "V332" },
      { prefix: "8391", id: "V356" }, { prefix: "8393", id: "V347" }, { prefix: "8394", id: "V347" },
      { prefix: "7591", id: "V351" }, { prefix: "7593", id: "V350" }, { prefix: "7594", id: "V350" },
      { prefix: "7791", id: "V352" }, { prefix: "7795", id: "V329" },
      { prefix: "8491", id: "V353" }, { prefix: "8493", id: "V346" }, { prefix: "8494", id: "V346" },
      { prefix: "4991", id: "V228" },
      { prefix: "4997", id: "V227" },
      { prefix: "4998", id: "V216" },
      { prefix: "53", id: "V120" }, { prefix: "55", id: "V120" },
      { prefix: "58", id: "V120" },
      { prefix: "561", id: "V223" },
      { prefix: "564", id: "V222" }, { prefix: "565", id: "V222" },
      { prefix: "566", id: "V223" }, { prefix: "590", id: "V118" },
      { prefix: "592", id: "V120" },
      { prefix: "593", id: "V120" },
      { prefix: "599", id: "V227" },
    ].filter((rule) => line.account_number.startsWith(rule.prefix))
      .sort((a, b) => b.prefix.length - a.prefix.length)[0];
    if (strictAccountRules && variableId !== strictAccountRules.id) {
      issues.push(`Ligne ${line.source_row} : le compte ${line.account_number} doit être affecté à ${strictAccountRules.id}, pas à ${variableId}.`);
      continue;
    }
    const mappingSuggestion = suggestSyscohadaVariable(line);
    if (mappingSuggestion.status === "ambigue" && /numéro.*libellé|numéro du compte correcteur.*libellé/i.test(mappingSuggestion.reason ?? "")) {
      issues.push(`Ligne ${line.source_row} : conflit entre le compte ${line.account_number} et son libellé ; corrigez la source avant de valider une affectation.`);
      if (/^[1-5]/.test(line.account_number.trim())) openingBalancesComplete = false;
      continue;
    }
    const suggestedConfidence = mappingSuggestion.candidates[0]?.confidence;
    if (mappingSuggestion.status === "proposition" && mappingSuggestion.suggestedVariableId
      && suggestedConfidence === "Élevé" && variableId !== mappingSuggestion.suggestedVariableId) {
      issues.push(`Ligne ${line.source_row} : l'affectation ${variableId} contredit la correspondance SYSCOHADA de confiance élevée ${mappingSuggestion.suggestedVariableId} pour le compte ${line.account_number}.`);
      if (/^[1-5]/.test(line.account_number.trim())) openingBalancesComplete = false;
      continue;
    }
    variables[variableId] = (variables[variableId] ?? 0) + signed;

    if (isBalance) {
      hasBalanceLines = true;
      const openingDebit = line.opening_debit;
      const openingCredit = line.opening_credit;
      if (!hasOpeningColumns || openingDebit === null || openingCredit === null) {
        openingBalancesComplete = false;
      } else {
        const openingSigned = definition.nature.startsWith("Débiteur")
          ? openingDebit - openingCredit
          : openingCredit - openingDebit;
        openingVariables[variableId] = (openingVariables[variableId] ?? 0) + openingSigned;
      }
    }
  }

  // Une immobilisation nette ne peut pas être négative : cela signale généralement
  // un amortissement/dépréciation sans valeur brute correspondante, une mauvaise
  // affectation ou une balance incomplète. On bloque au niveau de la rubrique nette.
  const FIXED_ASSET_NET_VARIABLE_IDS = ["V101", "V102", "V103", "V104", "V105", "V106", "V108"];
  for (const variableId of FIXED_ASSET_NET_VARIABLE_IDS) {
    const amount = variables[variableId];
    if (amount !== undefined && amount < -0.000001) {
      const label = VARIABLE_BY_ID.get(variableId)?.label ?? variableId;
      issues.push(`Immobilisations : la valeur nette de ${label} (${variableId}) est négative (${amount.toLocaleString("fr-FR")}). Vérifiez les comptes bruts, amortissements et dépréciations, ainsi que leur affectation. La balance ne peut pas être validée en l'état.`);
    }
  }

  return {
    variables,
    openingVariables,
    openingBalancesComplete: hasBalanceLines && openingBalancesComplete,
    unmappedRows,
    excludedRows: [...excluded].sort((a, b) => a - b),
    issues,
    readyToCalculate: unmappedRows.length === 0 && issues.length === 0 && !options.hasBlockingIssues && directLines.length > 0,
    tftProvided: false,
    durationMonths: options.periodType === "periodique" ? options.periodMonths ?? 1 : options.periodMonths ?? (options.periodType === "annuelle" ? 12 : null),
  };
}


export interface DerivedVariableResult {
  variables: Record<string, number>;
  derivedIds: string[];
  missingIds: string[];
  assumedAbsentIds: string[];
}

function sumIfComplete(values: Record<string, number>, ids: string[], signs: number[] = [], absent: Set<string> = new Set()): number | null {
  let total = 0;
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index]!;
    if (absent.has(id)) {
      total += (values[id] ?? 0) * (signs[index] ?? 1);
      continue;
    }
    if (typeof values[id] !== "number" || !Number.isFinite(values[id])) return null;
    total += values[id]! * (signs[index] ?? 1);
  }
  return total;
}

/** Reconstitue uniquement les sous-totaux dont les formules sont explicites dans le dictionnaire V1. */
export function deriveFinancialVariables(
  source: Record<string, number>,
  structurallyAbsentVariables: string[] = [],
  periodType: "annuelle" | "cumulee" | "periodique" = "annuelle",
): DerivedVariableResult {
  const variables = { ...source };
  const derivedIds: string[] = [];
  const missingIds: string[] = [];
  const absent = new Set(structurallyAbsentVariables.filter((id) => id !== "V207"));
  for (const id of OPTIONAL_SYSCOHADA_VARIABLE_IDS) {
    if (variables[id] === undefined) absent.add(id);
  }
  for (const id of absent) if (variables[id] === undefined) variables[id] = 0;
  const derive = (id: string, dependencies: string[], signs: number[] = []) => {
    if (typeof variables[id] === "number" && Number.isFinite(variables[id])) return;
    const value = sumIfComplete(variables, dependencies, signs, absent);
    if (value === null) {
      missingIds.push(id);
      return;
    }
    variables[id] = value;
    derivedIds.push(id);
  };

  derive("V107", ["V102", "V103", "V104", "V105", "V106"]);
  derive("V109", ["V101", "V107", "V108", "V124"]);
  derive("V117", ["V110", "V111", "V112", "V113", "V114", "V115", "V116"]);
  derive("V121", ["V118", "V119", "V120"]);
  derive("V123", ["V109", "V117", "V121", "V122"]);

  // Reconstitute the income statement first. On an interim trial balance, account
  // 12 (net income carried to equity) is commonly absent before year-end closing.
  derive("V304", ["V301", "V302", "V303"], [1, -1, -1]);
  // Le chiffre d’affaires SYSCOHADA regroupe les ventes 701 à 707 dans le chiffre d’affaires, dont les produits accessoires V309.
  derive("V310", ["V301", "V305", "V306", "V309"]);
  derive("V311", ["V305", "V306", "V307", "V308"]);
  // Les comptes 7591, 7791 et 8491 sont des reprises de provisions à court terme :
  // elles restent dans la CAF comme encaissements probables. Les comptes 7593/4,
  // 7795 et les reprises de dépréciations HAO restent neutralisés comme produits calculés.
  // Symétriquement, 6591, 6791 et 8391 sont des charges de provisions à court terme :
  // elles restent dans la CAF comme décaissements probables ; les dépréciations 6593/4,
  // 6795 et 8393/4 sont réintégrées.
  derive("V321", ["V304", "V311", "V309", "V320", "V343", "V344", "V350", "V351", "V325", "V312", "V313", "V314", "V315", "V316", "V317", "V318", "V319", "V345"], [1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1]);
  derive("V323", ["V321", "V322"], [1, -1]);
  derive("V327", ["V323", "V324", "V349", "V326", "V354"], [1, 1, 1, -1, -1]);
  derive("V333", ["V328", "V329", "V330", "V352", "V331", "V332", "V355"], [1, 1, 1, 1, -1, -1, -1]);
  derive("V334", ["V327", "V333"]);
  derive("V339", ["V335", "V336", "V346", "V348", "V353", "V337", "V338", "V347", "V356"], [1, 1, 1, 1, 1, -1, -1, -1, -1]);
  derive("V342", ["V334", "V339", "V340", "V341"], [1, 1, -1, -1]);

  // If account 12 is not present, carry the calculated period result into equity.
  // An explicitly absent V207 must not erase a result that can be reconstructed.
  if (periodType === "periodique" && variables["V207"] === undefined) missingIds.push("V207");
  else derive("V207", ["V342"]);

  derive("V210", ["V201", "V202", "V203", "V204", "V205", "V206", "V207", "V208", "V209"], [1, -1, 1, 1, 1, 1, 1, 1, 1]);
  derive("V214", ["V211", "V212", "V213"]);
  derive("V215", ["V210", "V214"]);
  derive("V221", ["V216", "V217", "V218", "V219", "V220", "V227", "V228"]);
  derive("V224", ["V222", "V223"]);
  derive("V226", ["V215", "V221", "V224", "V225"]);
  // CAF additive retenue par le référentiel maître FISFIN V1.
  derive("V401", ["V342", "V326", "V332", "V347", "V324", "V329", "V346", "V350", "V337", "V345", "V335", "V344", "V349"], [1, 1, 1, 1, -1, -1, -1, -1, 1, 1, -1, -1, -1]);

  return { variables, derivedIds, missingIds, assumedAbsentIds: [...absent] };
}
