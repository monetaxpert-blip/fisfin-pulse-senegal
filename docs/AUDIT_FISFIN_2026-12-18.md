# Audit technique et financier FISFIN — 18 décembre 2026

## Périmètre

Audit du dépôt, inspection en lecture seule du projet Supabase de production, puis exécution de la CI après corrections. Périmètre : référentiel SYSCOHADA, agrégation des soldes, formules des 30 indicateurs, propagation des hypothèses, diagnostics, contrôles, imports Excel/CSV, validation serveur, sécurité RLS, migrations et retrait du reliquat fonctionnel fiscal.

Base de départ : branche `main`, commit `9f2c8ab`. Corrections : `cto/full-financial-audit-corrections`. CI finale sur le commit `49d9041` : ESLint réussi, 11 fichiers de test réussis, 187 tests réussis, build de production réussi.

## Constats et corrections préparées

### 1. Affectations SYSCOHADA

- Le compte 758 « Produits divers » ne doit pas être envoyé vers V336 (produits HAO). La correspondance retenue est V320, autres produits des activités ordinaires.
- Les comptes 759 et 779 sont des reprises de charges provisionnées respectivement d'exploitation et financières ; ils sont donc classés en V324 et V329, et non avec les produits ordinaires ou les revenus financiers.
- Les correspondances des comptes 759, 779 et 799 ont été distinguées : 759 vers V324, 779 vers V329, 799 vers V324.
- Les transferts 781 et 787 sont séparés entre V325 (exploitation) et V330 (financier).
- Les reprises 791, 798 et 799 sont rattachées à V324 ; les reprises financières 797 à V329.
- Les dotations financières 697 sont séparées des dotations d'exploitation 681/691 (V326) et les charges financières 67 restent en V331.
- Les classes 72, 73 et 81 à 89, ainsi que plusieurs comptes d'immobilisations, de stocks et de dépréciations, ont reçu des règles explicites lorsque la correspondance est suffisamment certaine.
- Les anciennes affectations manuelles erronées connues (758→V336, 759→V324, 779→V329, 781→V324) sont corrigibles via l'action de proposition des correspondances. Les affectations manuelles non concernées restent préservées.

Règle de prudence : les comptes ambigus ou non couverts restent à confirmer manuellement. Aucune correspondance arbitraire n'est créée pour forcer l'analyse.

### 2. Calcul et statut des indicateurs

- Les formules de croissance contenant les suffixes N et N-1 étaient insuffisamment traduites ; elles affichent désormais les libellés des postes et les périodes comparées.
- Les intitulés d'indicateurs sont développés en français professionnel ; les identifiants INDxxx restent internes.
- Les postes absents ne dégradent plus indistinctement les 30 indicateurs. La réserve est propagée dans la chaîne réelle des sous-totaux effectivement calculés, en distinguant les variables directement importées des variables dérivées.
- Les diagnostics et alertes n'utilisent plus les valeurs d'indicateurs « À vérifier » comme si elles étaient fiables. Les variables brutes affectées par une hypothèse d'absence sont également exclues des diagnostics.
- La durée de stockage est désormais non calculable dès qu'une catégorie de stocks présente un solde créditeur, même si les autres catégories rendent le total agrégé positif.
- Les durées des exercices annuels sont calculées à partir des dates réelles ; un exercice raccourci n'est plus supposé durer automatiquement 12 mois.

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
- Neuf politiques présentaient des expressions `auth.uid()` évaluées de manière répétée. La migration 0015 a été appliquée en production ; les avertissements RLS correspondants ont disparu de l'advisor performance.
- Les migrations SQL 0013 et 0014 existaient dans le dépôt mais manquaient du journal Drizzle ; le journal est réconcilié avec les migrations effectivement présentes.
- La table historique `public.fiscal_obligations` était vide et aucun code applicatif ni type Supabase ne l'utilisait. La migration 0016 a été appliquée en production avec un garde-fou ; la table n'existe plus.
- Avant migration, l'advisor Supabase signalait 9 optimisations RLS, 7 fonctions SECURITY DEFINER et 4 index non utilisés. Après migration, les 9 avertissements RLS ont disparu et il reste 2 index non utilisés ; les deux index de la table historique ont disparu avec elle. Les 7 fonctions SECURITY DEFINER restent signalées, mais sont limitées à `authenticated`/`postgres`, jamais à `anon`, et leurs contrôles d'accès ont été inspectés.

## État après corrections

- PR #27 fusionnée dans `main` au commit `c2f299d`.
- CI : ESLint réussi, 11 fichiers de test réussis, 187 tests réussis, build de production réussi.
- Migrations Supabase 0015 (optimisation RLS) et 0016 (retrait de la table historique) appliquées en production.
- Vérification après migration : table `fiscal_obligations` absente ; avertissements RLS de performance résolus ; 2 index non utilisés conservés ; 7 avertissements SECURITY DEFINER intentionnels et limités à `authenticated`/`postgres`.
- Le déploiement Vercel de `c2f299d` n'a pas pu être créé : l'API a renvoyé HTTP 402, quota quotidien de créations de déploiements dépassé, avec une fenêtre de réessai de 24 heures. Le dernier déploiement production vérifié pointe encore sur l'ancien commit `9f2c8ab`. Le code est donc fusionné et compilé, mais pas encore servi en production.

## Points restant à finaliser avant clôture

1. Relancer le déploiement Vercel de `main` après le renouvellement du quota ou après résolution de la limite de déploiement du compte.
2. Réimporter le classeur de référence dans l'application déployée et vérifier les valeurs calculées, les anomalies persistées et le blocage de validation.
3. Refaire une vérification responsive réelle sur Safari/iPhone ; la CI valide le build mais ne remplace pas ce contrôle sur appareil.
4. Les imports historiques calculés avec un moteur antérieur à 1.3.1 doivent être réimportés/remplacés pour alimenter les comparaisons N-1 ; l'interface signale les périodes non comparables.
5. Le contrôle Supabase `auth_leaked_password_protection` reste désactivé. C'est un réglage de projet Auth, pas un réglage de code ; l'activer dans Authentication / Password Security du tableau de bord Supabase.

## Vérification du classeur de référence

Le fichier de test contient 36 lignes comptables et des totaux Débit/Crédit équilibrés. Deux points influencent volontairement l'analyse :
- Le compte 758 créditeur de 200 000 FCFA doit rejoindre les autres produits des activités ordinaires (V320), et non les produits HAO (V336). Ce reclassement modifie la valeur ajoutée, l'EBE, le résultat d'exploitation et le résultat HAO, sans modifier le résultat net global.
- Le compte 311 présente un solde final créditeur de 10 000 000 FCFA. FISFIN doit signaler l'anomalie de stock et ne pas calculer la durée de stockage ni le cycle qui en dépend.

Les autres résultats doivent être recalculés dans l'application après déploiement ; ils ne sont pas déclarés validés par la seule lecture du fichier.

## Références SYSCOHADA consultées

- Guide d'application du SYSCOHADA révisé, OHADA : https://www.ohada.com/uploads/actualite/3504/Guide-d-application-du-SYSCOHADA.pdf
- Présentation SYSCOHADA du compte de résultat et des postes de reprises/dotations : https://www.msg-innov.online/gallery/ACTE%20UNIFORME%20SYSCOHADA%20REVISE.pdf#page=1050
- Compte 75 (autres produits, sauf 759) : https://plan-comptable-ohada.com/nouvelle-norme-2016/compte/75.html
- Compte 79 (reprises) et exclusions 759/779/849 : https://plan-comptable-ohada.com/nouvelle-norme-2016/compte/79.html
- Guide d'application SYSCOHADA, parallélisme 659/759, 679/779 et 839/849 : https://icamo.sn/wp-content/uploads/2026/04/guidesyscohada.pdf#page=84
- Plan comptable SYSCOHADA révisé : https://plan-comptable-ohada.com/nouvelle-norme-2016/plan-comptable-syscohada.html

