# FISFIN — audit du référentiel financier V1

## Source analysée

Fichier transmis pour le projet : `FISFIN_Final Referentiel_Maitre_V1(2).xlsx`.

Le classeur contient 20 feuilles. Ce document enregistre les éléments structurants utiles à l'implémentation ; il ne remplace pas le classeur maître.

## Inventaire vérifié

| Élément | Volume |
|---|---:|
| Variables normalisées | 105 |
| Lignes de mapping SYSCOHADA | 105 |
| Indicateurs | 33 |
| Diagnostics | 8 |
| Alertes | 32 |
| Recommandations | 8 |
| Contrôles de cohérence | 35 |
| Résultats de tests consignés | 56 |

Les 105 variables sont réparties en 49 variables de bilan (V101–V149), 42 variables de compte de résultat (V301–V342) et 14 variables de tableau des flux de trésorerie (V401–V414). Les 105 lignes de mapping référencent toutes une variable du dictionnaire. La couverture du dictionnaire par le mapping est donc de 105/105 ; cela ne signifie pas que chaque mapping est certain ou automatique.

### Niveau de confiance des mappings

- 63 mappings « Élevé » ;
- 30 mappings « Moyen » ;
- 11 mappings « Faible variance mais rare » ;
- 1 mapping classé « Variable ».

Les correspondances moyennes, rares ou variables doivent rester explicables et révisables dans le parcours d'import. Ne pas convertir un mapping ambigu en affectation silencieuse.

### Contrôles de structure complémentaires

- Aucun identifiant dupliqué détecté dans les 105 variables ou les 33 indicateurs.
- Les 33 indicateurs ont une formule renseignée.
- Les références Vxxx/INDxxx utilisées dans les formules d'indicateurs renvoient à des identifiants présents dans le dictionnaire/catalogue.
- Le graphe de dépendances extrait des formules est acyclique : les 33 indicateurs peuvent être ordonnés topologiquement.
- Aucun identifiant orphelin Vxxx/INDxxx/DRxxx/ALxxx/RECxxx n'a été détecté dans les champs examinés des feuilles diagnostics, alertes, recommandations et contrôles.

Ces vérifications portent sur la structure et les références textuelles du classeur. Elles ne constituent pas une validation indépendante de la pertinence comptable de chaque formule.

## Règles d'implémentation à préserver

1. La colonne **Formule** du catalogue est l'unique source de vérité pour l'ordre et le calcul des indicateurs. Le champ « Dépendances » est une aide de lecture et ne doit pas être interprété comme un graphe de calcul.
2. Une donnée absente ne doit pas être assimilée automatiquement à zéro. La règle propre à chaque variable/indicateur détermine si zéro est admissible, si une vérification est requise ou si le calcul est non disponible.
3. Les indicateurs comparatifs nécessitant N-1 ou N-2 doivent rester non calculables si les exercices comparables manquent.
4. Les indicateurs IND028 et IND029 nécessitent un tableau des flux de trésorerie fourni. Une balance seule ne suffit pas à les produire.
5. Les résultats doivent conserver les statuts prévus par le référentiel : calculé, non calculable, non applicable, à vérifier ou bloqué.
6. Les contrôles de cohérence doivent signaler les écarts et bloquer les cas explicitement bloquants ; ils ne doivent pas réécrire silencieusement les données comptables.
7. En cas d'alertes multiples sur une même source, présenter d'abord la sévérité la plus élevée (Critique > Attention > Info), tout en conservant les autres alertes accessibles.

## Seuils et validations professionnelles

La feuille `18_Audit_Seuils` documente 13 points :
- 2 seuils fondés sur des identités/signes mathématiques, indiqués comme validés ;
- 10 seuils méthodologiques indicatifs propres à FISFIN V1, indiqués comme à valider par un expert ;
- 1 point mixte prioritaire relatif au diagnostic DR008.

Les seuils indicatifs ne doivent pas être présentés dans l'interface comme des normes OHADA, bancaires ou professionnelles. Ils doivent porter un statut de validation explicite et rester configurables/versionnés avant leur activation en production.

### Point prioritaire DR008

Le classeur indique que la condition `capitaux propres <= 0` est plus tardive que le déclencheur OHADA lié à la perte de plus de la moitié du capital social. Le référentiel ne fournit pas encore une règle légale validée à implémenter. **Ne pas coder un seuil de 50 % comme règle juridique définitive sur la seule base de cette note** : faire valider le texte et le traitement par un professionnel du droit OHADA, puis versionner la règle validée.

## Conséquences sur le produit

- L'import d'une balance ne doit pas prétendre fournir automatiquement toutes les 105 variables : les données de TFT et les données comparatives peuvent nécessiter des sources complémentaires.
- Le mapping doit exposer le libellé source, le compte/groupe, la variable cible, le niveau de confiance et les exceptions.
- Toute affectation non univoque doit être confirmée par l'utilisateur ou classée « à vérifier ».
- Les calculs doivent être centralisés dans un moteur métier indépendant de l'interface et couverts par des tests de référence.
- Les diagnostics et recommandations doivent être reliés aux identifiants du référentiel, à la période, aux valeurs sources et à la version de règle.

## Limite de validation

Le classeur consigne 56 lignes de résultats de tests marquées « OK » et un verdict de validation technique/méthodologique de son auteur. Ces résultats sont des preuves documentaires fournies avec le classeur ; ils n'ont pas encore été reproduits indépendamment dans le dépôt FISFIN ni exécutés dans l'environnement Supabase connecté. Ils ne doivent pas être assimilés à des tests d'intégration de l'application.

## Addendum de correction comptable — FISFIN 1.7

Le classeur maître V1 demeure la référence des 105 variables initiales. L'audit du code a toutefois identifié un compte ordinaire de la classe 75 non couvert par sa grille : le compte 758 « Produits divers ». Pour éviter son classement erroné en subvention ou en HAO, FISFIN introduit une extension documentée :

- **V343 — Autres produits des activités ordinaires (comptes 75)** : variable directe dédiée aux comptes 751 à 758.
- **659 — Charges pour dépréciations et provisions d'exploitation à court terme** est affecté à V326 ; **679 — Charges pour dépréciations financières à court terme** est affecté à V332. Ces reclassements les font entrer dans les dotations/réintégrations prévues par la CAF additive, sans les confondre avec les autres charges d'exploitation ou financières.
- **759** reste affecté aux reprises de charges provisionnées d'exploitation (V324).
- **V320** reste réservé aux subventions d'exploitation (compte 71).
- **799 — Reprises de subventions d'investissement** n'est pas assimilé à V324 : le référentiel applicatif actuel ne possède pas de variable dédiée à cette nature de produit. FISFIN exige donc une affectation manuelle ou une exclusion explicite, en attendant la révision du dictionnaire.
- Cette extension porte le dictionnaire applicatif à 106 variables ; le classeur maître de 105 variables devra être révisé séparément pour intégrer V343.

Les règles de calcul corrigées sont :

- **V310 — Chiffre d'affaires** = V301 + V305 + V306. V309 (produits accessoires) n'est pas inclus dans le chiffre d'affaires.
- **V321 — Valeur ajoutée** inclut V309, V320 et V343, et déduit les consommations intermédiaires V312 à V319.
- **V325 — Transferts de charges d'exploitation** est exclu de V321 et inclus dans **V327 — Résultat d'exploitation**.
- **V401 — CAF additive** = V342 + V326 + V332 − V324 − V329 + V337 − V335. Le contrôle soustractif CTRL023 reste non calculable tant que sa formule complète et sa tolérance ne sont pas définies dans le référentiel.

Conventions des indicateurs :

- ROE : résultat net / capitaux propres de clôture.
- ROA : résultat d'exploitation / total actif de clôture.
- Délai de stockage : stock moyen entre clôtures N et N-1 lorsque la période est comparable ; à défaut, stock de clôture avec statut « à vérifier ». Un stock créditeur rend l'indicateur non applicable.
- Délais clients et fournisseurs : créances et dettes de clôture, respectivement ; la différence entre bases TTC et HT reste signalée.

Les balances mensuelles isolées ne doivent pas servir à reconstruire un résultat annuel ou un bilan de clôture. Les analyses horizontale, verticale et dynamique sont présentées comme méthodes complémentaires, distinctes des 30 indicateurs numériques. Les identifiants techniques restent internes ; les interfaces et rapports affichent les intitulés financiers.
Le moteur applicatif ajoute quatre contrôles opérationnels spécifiques au-delà des 35 contrôles du classeur maître : sens des soldes de stocks (CTRL036), de trésorerie (CTRL037), des créances clients (CTRL038) et des dettes fournisseurs (CTRL039). Le total applicatif est donc de 39 contrôles, dont les quatre contrôles complémentaires sont explicitement identifiés.
## Audit de sécurité et de traçabilité — Supabase

- Les 27 migrations actuellement appliquées au projet Supabase sont désormais archivées dans `supabase/migrations` avec leurs versions et noms exacts. Les deux anciennes copies locales non appliquées ont été retirées.
- Les tables métier publiques ont RLS activé. Les politiques d'accès aux entreprises, exercices, imports, lignes et anomalies reposent sur le contrôle propriétaire dans le schéma privé.
- Le bucket `balances` est privé ; l'upload est limité aux imports brouillon de leur créateur et les fichiers sources ne peuvent pas être remplacés ou supprimés via les politiques Storage.
- Les transitions d'import, de remplacement, d'archivage et de confirmation d'anomalie sont protégées par des RPC à portée propriétaire et par des triggers d'état.
- Le journal d'activité est maintenant append-only : un trigger bloque UPDATE et DELETE, en complément du blocage TRUNCATE. La migration correspondante est `20261218164300_activity_log_immutable`.
- Les fonctions SECURITY DEFINER exposées comme RPC restent limitées au rôle authentifié et contrôlent l'accès à l'entreprise via les fonctions du schéma privé ; leurs search_path sont explicitement fixés.

**Action de configuration externe restante :** la protection Supabase contre les mots de passe compromis est désactivée. Son activation se fait dans Authentication → Auth settings → Password security et dépend du plan Supabase (fonctionnalité disponible à partir du plan Pro). Cette option ne peut pas être activée par une migration SQL.
