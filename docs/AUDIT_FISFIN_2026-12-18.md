# Audit technique et financier FISFIN — 18 décembre 2026

## Périmètre

Audit du dépôt, inspection en lecture seule du projet Supabase de production, puis exécution de la CI après corrections. Périmètre : référentiel SYSCOHADA, agrégation des soldes, formules des 30 indicateurs, propagation des hypothèses, diagnostics, contrôles, imports Excel/CSV, validation serveur, sécurité RLS, migrations et retrait du reliquat fonctionnel fiscal.

Base de départ : branche `main`, commit `9f2c8ab`. Corrections : `cto/full-financial-audit-corrections`. CI finale sur le commit `49d9041` : ESLint réussi, 11 fichiers de test réussis, 187 tests réussis, build de production réussi.

## Constats et corrections préparées

### 1. Affectations SYSCOHADA

- Le compte 758 « Produits divers » ne doit pas être envoyé vers V336 (produits HAO). La correspondance retenue est V320, autres produits des activités ordinaires.
- Les correspondances des comptes 759, 779 et 799 sont distinguées : 759 vers V324 (reprises d'exploitation), 779 vers V329 (reprises financières), 799 vers V324 (reprises de subventions d'investissement, hors HAO).
- Les transferts 781 et 787 sont séparés entre V325 (exploitation) et V330 (financier).
- Les reprises 791, 798 et 799 sont rattachées à V324 ; les reprises financières 797 à V329.
- Les dotations financières 697 sont séparées des dotations d'exploitation 681/691 (V326) et les charges financières 67 restent en V331.
- Les classes 72, 73 et 81 à 89, ainsi que plusieurs comptes d'immobilisations, de stocks et de dépréciations, ont reçu des règles explicites lorsque la correspondance est suffisamment certaine.
- Les anciennes affectations manuelles erronées connues (758→V336, 759→V320, 779→V328, 781→V324) sont corrigibles via l'action de proposition des correspondances. Les affectations manuelles non concernées restent préservées.

Règle de prudence : les comptes ambigus ou non couverts restent à confirmer manuellement. Aucune correspondance arbitraire n'est créée pour forcer l'analyse.

### 2. Calcul et statut des indicateurs

- Les formules de croissance contenant les suffixes N et N-1 étaient insuffisamment traduites ; elles affichent désormais les libellés des postes et les périodes comparées.
- Les intitulés d'indicateurs sont développés en français professionnel ; les identifiants INDxxx restent internes.
- Les postes absents ne dégradent plus indistinctement les 30 indicateurs. La réserve est propagée dans la chaîne réelle des sous-totaux effectivement calculés, en distinguant les variables directement importées des variables dérivées.
- Les diagnostics et alertes n'utilisent plus les valeurs d'indicateurs « À vérifier » comme si elles étaient fiables. Les variables brutes affectées par une hypothèse d'absence sont également exclues des diagnostics.
- La durée de stockage est désormais non calculable dès qu'une catégorie de stocks présente un solde créditeur, même si les autres catégories rendent le total agrégé positif.
- Les durées des exercices annuels et intermédiaires sont calculées à partir des dates réelles ; les ratios exprimés en jours utilisent la durée réelle sur une convention 30/360.
- Les délais de stockage, de recouvrement clients et de règlement fournisseurs utilisent les soldes moyens d'ouverture et de clôture ; les variations de stocks de marchandises sont intégrées aux achats consommés.
- Les balances mensuelles périodiques isolées peuvent alimenter les postes de résultat du mois ; les ratios en jours sont rapportés à 30 jours, tandis que les comparaisons de croissance restent désactivées si les périodes ne sont pas comparables.

### 3. Complétude et validation serveur

- Le serveur vérifie désormais que le type de période envoyé correspond au type de balance et à la base enregistrés.
- La durée déclarée d'une balance cumulée est rapprochée du nombre de mois compris entre les dates.
- Un poste dérivé, un poste TFT ou un poste déjà alimenté par une ligne ne peut pas être déclaré absent.
- Une balance comportant des postes directs manquants non confirmés comme absents génère une anomalie bloquante. La confirmation ne peut donc plus être contournée en modifiant simplement le client.
- Les incohérences financières critiques sont enregistrées dans les anomalies de l'import et bloquent la validation définitive. Les contrôles de niveau « À vérifier » doivent être explicitement acquittés.
- Le contrôle de comparabilité N-1 reçoit désormais réellement la période précédente.
- Le recalcul des anciennes analyses applique les mêmes réserves de complétude et les contrôles critiques.

### 4. Contrôles d'import

- Les montants négatifs dans les colonnes Débit/Crédit sont bloquants. Le contrôle est centralisé dans la validation comptable pour éviter les doublons d'anomalies.
- Le format CSV est annoncé dans l'interface, conformément au parseur et à la configuration du stockage privé.
- Les contrôles de stocks affichent les libellés comptables plutôt que les codes de variables.

### 5. Base de données, sécurité et migrations

Inspection Supabase en lecture seule :
- Le bucket `balances` est privé et limite les fichiers à 10 Mo.
- Les tables de balances, lignes et anomalies ont des politiques RLS.
- Les fonctions de validation et de mutation sont des fonctions SECURITY DEFINER exposées à `authenticated` par conception ; leurs chemins d'autorisation vérifient l'utilisateur appelant et l'accès à l'import. Les fonctions d'accès entreprise servent également aux politiques RLS. Vérification des privilèges : aucune de ces fonctions n'est exécutable par `anon`; les exécutions sont limitées à `authenticated` et `postgres`.
- Neuf politiques présentaient des expressions `auth.uid()` évaluées de manière répétée ; une migration les enveloppe dans des sous-requêtes scalaires sans changer les règles d'autorisation.
- Les migrations SQL 0013 et 0014 existaient dans le dépôt mais manquaient du journal Drizzle ; le journal est réconcilié avec les migrations effectivement présentes.
- La table historique `public.fiscal_obligations` était vide et aucun code applicatif ni type Supabase ne l'utilisait. Une migration séparée la retire avec un garde-fou qui interrompt la migration si des lignes apparaissent avant déploiement.
- L'advisor Supabase signalait 9 optimisations RLS, 7 fonctions SECURITY DEFINER et 4 index non utilisés. Les 9 politiques sont couvertes par la migration ; les 7 fonctions sont limitées à `authenticated`/`postgres` et leurs contrôles d'accès ont été inspectés. Deux index inutilisés appartiennent à la table historique supprimée ; les deux autres sont conservés pour les accès aux journaux et aux anomalies.

## Points restant à finaliser avant clôture

1. Appliquer les migrations RLS et de retrait de la table historique sur Supabase, puis relire les advisors après migration.
2. Réimporter le classeur de référence dans l'application déployée et vérifier les valeurs calculées, les anomalies persistées et le blocage de validation.
3. Refaire une vérification responsive réelle sur Safari/iPhone ; la CI valide le build mais ne remplace pas ce contrôle sur appareil.
4. Les imports historiques calculés avec un moteur antérieur à 1.3.0 doivent être réimportés/remplacés pour alimenter les comparaisons N-1 ; l'interface signale les périodes non comparables.
5. Le contrôle Supabase `auth_leaked_password_protection` reste désactivé. C'est un réglage de projet Auth, pas un réglage de code ; l'activer dans Authentication / Password Security du tableau de bord Supabase.

## Vérification du classeur de référence

Le fichier de test contient 36 lignes comptables et des totaux Débit/Crédit équilibrés. Deux points influencent volontairement l'analyse :
- Le compte 758 créditeur de 200 000 FCFA doit rejoindre les autres produits des activités ordinaires (V320), et non les produits HAO (V336). Ce reclassement modifie la valeur ajoutée, l'EBE, le résultat d'exploitation et le résultat HAO, sans modifier le résultat net global.
- Le compte 311 présente un solde final créditeur de 10 000 000 FCFA. FISFIN doit signaler l'anomalie de stock et ne pas calculer la durée de stockage ni le cycle qui en dépend.

Les autres résultats doivent être recalculés dans l'application après déploiement ; ils ne sont pas déclarés validés par la seule lecture du fichier.

## Références SYSCOHADA consultées

- Guide d'application du SYSCOHADA révisé, OHADA : https://www.ohada.com/uploads/actualite/3504/Guide-d-application-du-SYSCOHADA.pdf
- Présentation SYSCOHADA du compte de résultat et des postes de reprises/dotations : https://www.msg-innov.online/gallery/ACTE%20UNIFORME%20SYSCOHADA%20REVISE.pdf#page=1050
- Plan comptable SYSCOHADA révisé : https://plan-comptable-ohada.com/nouvelle-norme-2016/plan-comptable-syscohada.html

