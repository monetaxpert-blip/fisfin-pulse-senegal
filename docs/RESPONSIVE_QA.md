# FISFIN : contrôle responsive

## Corrections
- Suppression des masquages de débordement sur la page et des règles globales imposant une disposition aux grilles/flex de toutes les pages.
- Illustration publique redimensionnée à sa source : grille transformée contenue sans clip de la page.
- Intro publique sur une colonne mobile ; sélecteurs CSS incorrects corrigés ; placement explicite de la flèche des étapes.
- Barre privée avec commandes séparées des sélecteurs sur téléphone ; entreprise et exercice accessibles.
- Fenêtres partagées : largeur contenue, repli 100vh puis 100dvh, défilement vertical, boutons accessibles.
- Formulaires : champs rétractables, dates empilées sur téléphone, texte 16 px pour éviter le zoom automatique iOS.
- Cartes entreprise : min-width 0, titre sur plusieurs lignes, grille texte/statut.
- Tableaux avec défilement local ; historique d’activité adaptable ; boutons à texte long pouvant revenir à la ligne.
- viewport-fit=cover et prise en compte des zones sûres.

## Fichiers concernés
`src/styles.css`, `src/routes/__root.tsx`, `src/routes/auth.tsx`,
`src/routes/_authenticated/entreprises.tsx`, `src/routes/_authenticated/exercices.tsx`,
`src/routes/_authenticated/imports.tsx`, `src/components/layout/AppShell.tsx`,
`src/components/layout/PageHeader.tsx`, `src/components/ActivityList.tsx`,
`src/components/ui/{alert-dialog,button,dialog,input,select,sheet,table,textarea}.tsx`,
`AGENTS.md`, `roadmap.md`, `tests/browser/responsive*.{py,ts}` et ce rapport.

## Résultats exécutés
- Chromium : 320, 375, 390, 414, 430, 768, 1024 et 1280 pixels.
- Pages publiques : accueil, connexion, inscription, mot de passe oublié, réinitialisation sans lien de récupération.
- Pages privées : tableau de bord, entreprises, exercices, imports, analyse financière et profil.
- Contrôle de la largeur du document et des éléments de contenu hors tableaux : succès aux huit largeurs.
- Nouvelle entreprise et nouvel exercice : fenêtres contenues, boutons Annuler accessibles par défilement, aux huit largeurs (hauteur mobile 568 px).
- Tableau des exercices : défilement horizontal local vérifié à 320 px.
- Sélecteur d’exercice accessible ; menu privé ouvert puis fermé lors de la navigation ; menu public ouvert/fermé.
- Import : lecture locale d’un XLSX de test, correspondance des colonnes, aperçu et tableau d’affectation testés aux huit largeurs, aucun enregistrement serveur.
- Analyse financière remplie : état issu des fixtures du moteur existant, tableaux et indicateurs testés aux huit largeurs.
- Aucune erreur JavaScript non interceptée pendant les scripts réussis.
- Vitest : 102 tests réussis / 11 fichiers. Avertissement SheetJS existant sur les tables de codepage du test CSV.
- `bun run build` : code de sortie 0 ; dernier contrôle automatique de compilation : build OK.

## Limites importantes
Les pages privées remplies ont été testées avec une vraie session et des réponses de lecture simulées dans le navigateur de test. Aucune entreprise, balance ou donnée financière n’a été ajoutée/modifiée dans Lovable Cloud. Ces fixtures ne sont pas présentes dans l’application.

Chromium ne prouve pas la compatibilité Safari : aucun iPhone 7 Plus ni Safari iOS réel disponible. Clavier iOS, barres Safari, zones sûres physiques et ancien moteur iOS restent à vérifier sur appareil. Le formulaire de récupération avec lien valide et les confirmations de clôture/réouverture n’ont pas été exercés. Le site publié n’a pas été vérifié après publication ; cette intervention ne publie pas automatiquement.

## Relancer les contrôles
Les scripts s’exécutent avec Python Playwright, Chromium installé et serveur sur localhost:8080. Renouveler la session avec `lovable auth-session --json --self` avant chaque session de test.

```text
mkdir -p /tmp/browser/fisfin-responsive
bun tests/browser/responsive-fixtures.ts
python3 tests/browser/responsive.py
python3 tests/browser/responsive-advanced.py
```

Les scripts bloquent les écritures réseau dans leurs états simulés. Captures et fixtures sont conservées sous /tmp/browser/fisfin-responsive, hors du projet.
