-- FISFIN : tests de sécurité de l'étape 1 (VERSION CORRIGÉE — 100 % synthétique, TOUJOURS annulée).
-- Ne touche AUCUN profil, entreprise, exercice ou historique réel.
-- Simule deux identités synthétiques au niveau de la base (rôle `authenticated` + jeton JWT),
-- exactement comme l'API les évalue. Le bloc se termine par une exception volontaire :
-- tout ce qui a été créé pendant le test (y compris les profils via trigger) est annulé.
-- Exécution : vérifier d'abord en lecture seule les colonnes obligatoires de auth.users
-- puis coller ce bloc dans le SQL Editor Supabase.
-- Attendu : erreur volontaire « RAPPORT FISFIN 1 (annulé, aucune donnée conservée) : 31 réussis, 0 échoués ».
DO $test$
DECLARE
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  ca uuid; cb uuid; fy_open uuid; fy_closed uuid; fy_b uuid;
  v_active uuid;
  n int; st text; ok int := 0; ko int := 0; report text := '';
BEGIN
  -- 0. Deux identités et profils 100 % synthétiques (aucun email envoyé, annulés par le RAISE EXCEPTION final)
  INSERT INTO auth.users (
    instance_id, id, aud, role, email,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) VALUES
    ('00000000-0000-0000-0000-000000000000', ua, 'authenticated', 'authenticated',
     'fisfin-test-a-' || ua || '@example.invalid',
     '{"provider":"email","providers":["email"]}'::jsonb,
     '{"full_name":"Test Synthetique A"}'::jsonb, now(), now()),
    ('00000000-0000-0000-0000-000000000000', ub, 'authenticated', 'authenticated',
     'fisfin-test-b-' || ub || '@example.invalid',
     '{"provider":"email","providers":["email"]}'::jsonb,
     '{"full_name":"Test Synthetique B"}'::jsonb, now(), now());

  SELECT count(*) INTO n FROM public.profiles WHERE id IN (ua, ub);
  IF n <> 2 THEN
    RAISE EXCEPTION 'Précondition échouée : % profil(s) synthétique(s) créé(s) au lieu de 2', n;
  END IF;

  -- Données de départ (créées comme chaque utilisateur, sous RLS)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.companies(name, legal_form, sector) VALUES ('TEST SYNTHETIQUE A', 'SARL', 'Commerce') RETURNING id INTO ca;
  INSERT INTO public.fiscal_years(company_id, label, start_date, end_date) VALUES (ca, 'TEST-1', '2030-01-01', '2030-12-31') RETURNING id INTO fy_open;
  INSERT INTO public.fiscal_years(company_id, label, start_date, end_date) VALUES (ca, 'TEST-2', '2031-01-01', '2031-12-31') RETURNING id INTO fy_closed;
  UPDATE public.fiscal_years SET status = 'cloture' WHERE id = fy_closed;
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.companies(name, legal_form, sector) VALUES ('TEST SYNTHETIQUE B', 'SA', 'Services') RETURNING id INTO cb;
  INSERT INTO public.fiscal_years(company_id, label, start_date, end_date) VALUES (cb, 'TEST-B', '2030-01-01', '2030-12-31') RETURNING id INTO fy_b;
  RESET ROLE;

  -- ===== Tests en tant qu'utilisateur A (21 tests : T01 à T21) =====
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO n FROM public.companies WHERE id = cb;
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T01 A ne voit pas l''entreprise de B';
  ELSE ko := ko + 1; report := report || E'\nKO  T01 A voit l''entreprise de B'; END IF;

  SELECT count(*) INTO n FROM public.fiscal_years WHERE company_id = cb;
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T02 A ne voit pas les exercices de B';
  ELSE ko := ko + 1; report := report || E'\nKO  T02 A voit les exercices de B'; END IF;

  SELECT count(*) INTO n FROM public.activity_log WHERE company_id = cb;
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T03 A ne voit pas l''historique de B';
  ELSE ko := ko + 1; report := report || E'\nKO  T03 A voit l''historique de B'; END IF;

  UPDATE public.companies SET name = 'pirate' WHERE id = cb; GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T04 A ne peut pas modifier l''entreprise de B';
  ELSE ko := ko + 1; report := report || E'\nKO  T04 A a modifié l''entreprise de B'; END IF;

  UPDATE public.fiscal_years SET label = 'pirate' WHERE id = fy_b; GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T05 A ne peut pas modifier un exercice de B';
  ELSE ko := ko + 1; report := report || E'\nKO  T05 A a modifié un exercice de B'; END IF;

  DELETE FROM public.fiscal_years WHERE id = fy_b; GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T06 A ne peut pas supprimer un exercice de B';
  ELSE ko := ko + 1; report := report || E'\nKO  T06 A a supprimé un exercice de B'; END IF;

  st := 'aucune erreur';
  BEGIN INSERT INTO public.fiscal_years(company_id, label, start_date, end_date) VALUES (cb, 'X', '2040-01-01', '2040-12-31');
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = '42501' THEN ok := ok + 1; report := report || E'\nOK  T07 A ne peut pas créer d''exercice chez B (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T07 création chez B : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN INSERT INTO public.companies(owner_id, name, legal_form, sector) VALUES (ub, 'usurpation', 'SA', 'Services');
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = '42501' THEN ok := ok + 1; report := report || E'\nOK  T08 A ne peut pas créer une entreprise au nom de B (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T08 usurpation propriétaire : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN UPDATE public.companies SET owner_id = ub WHERE id = ca;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'FS005' THEN ok := ok + 1; report := report || E'\nOK  T09 A ne peut pas transférer son entreprise (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T09 transfert propriétaire : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN DELETE FROM public.companies WHERE id = ca;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = '42501' THEN ok := ok + 1; report := report || E'\nOK  T10 suppression d''entreprise refusée côté API (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T10 suppression entreprise : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN UPDATE public.profiles SET active_company_id = cb WHERE id = ua;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'FS004' THEN ok := ok + 1; report := report || E'\nOK  T11 entreprise active de B refusée pour A (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T11 entreprise active étrangère : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN UPDATE public.profiles SET active_company_id = gen_random_uuid() WHERE id = ua;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'FS004' THEN ok := ok + 1; report := report || E'\nOK  T12 entreprise active inexistante refusée (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T12 entreprise active inexistante : ' || st; END IF;

  -- T13 corrigé : exige 1 ligne effectivement mise à jour ET relecture = ca
  st := 'aucune erreur'; n := 0; v_active := NULL;
  BEGIN
    UPDATE public.profiles SET active_company_id = ca WHERE id = ua;
    GET DIAGNOSTICS n = ROW_COUNT;
    SELECT active_company_id INTO v_active FROM public.profiles WHERE id = ua;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'aucune erreur' AND n = 1 AND v_active = ca THEN ok := ok + 1; report := report || E'\nOK  T13 A active réellement sa propre entreprise (1 ligne)';
  ELSE ko := ko + 1; report := report || E'\nKO  T13 activation propre entreprise : ' || st || ', rows=' || n; END IF;

  st := 'aucune erreur';
  BEGIN DELETE FROM public.fiscal_years WHERE id = fy_closed;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'FS002' THEN ok := ok + 1; report := report || E'\nOK  T14 exercice clôturé non supprimable (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T14 suppression exercice clôturé : ' || st; END IF;

  st := 'aucune erreur'; n := 0;
  BEGIN DELETE FROM public.fiscal_years WHERE id = fy_open; GET DIAGNOSTICS n = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'aucune erreur' AND n = 1 THEN ok := ok + 1; report := report || E'\nOK  T15 exercice ouvert sans données supprimable';
  ELSE ko := ko + 1; report := report || E'\nKO  T15 suppression exercice ouvert : ' || st || ', rows=' || n; END IF;

  st := 'aucune erreur';
  BEGIN UPDATE public.fiscal_years SET company_id = cb WHERE id = fy_closed;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'FS005' THEN ok := ok + 1; report := report || E'\nOK  T16 exercice non déplaçable vers une autre entreprise (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T16 déplacement exercice : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN INSERT INTO public.activity_log(company_id, user_id, action, entity) VALUES (ca, ua, 'faux', 'faux');
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = '42501' THEN ok := ok + 1; report := report || E'\nOK  T17 historique non falsifiable (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T17 écriture historique : ' || st; END IF;

  -- T18 : vérifie le périmètre d'accès par RLS sans appeler une fonction interne
  -- volontairement non exécutable par authenticated. L'entreprise de A reste visible,
  -- celle de B reste invisible, y compris après les contrôles précédents.
  SELECT count(*) INTO n FROM public.companies WHERE id IN (ca, cb);
  IF n = 1 THEN ok := ok + 1; report := report || E'\nOK  T18 RLS expose uniquement l''entreprise de A';
  ELSE ko := ko + 1; report := report || E'\nKO  T18 périmètre RLS : ' || n || ' entreprise(s) visible(s) sur 2'; END IF;

  -- T19 durci : vérifie que l'archivage a mis à jour 1 ligne ET libéré active_company_id
  UPDATE public.companies SET archived_at = now() WHERE id = ca;
  GET DIAGNOSTICS n = ROW_COUNT;
  SELECT active_company_id INTO v_active FROM public.profiles WHERE id = ua;
  IF n = 1 AND v_active IS NULL THEN ok := ok + 1; report := report || E'\nOK  T19 archivage : l''entreprise passe bien de active à NULL';
  ELSE ko := ko + 1; report := report || E'\nKO  T19 archivage : rows=' || n; END IF;

  st := 'aucune erreur';
  BEGIN UPDATE public.profiles SET active_company_id = ca WHERE id = ua;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'FS004' THEN ok := ok + 1; report := report || E'\nOK  T20 entreprise archivée non activable (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T20 activation archivée : ' || st; END IF;

  SELECT count(*) INTO n FROM public.companies WHERE id = ca;
  IF n = 1 THEN ok := ok + 1; report := report || E'\nOK  T21 entreprise archivée conservée et visible par A';
  ELSE ko := ko + 1; report := report || E'\nKO  T21 entreprise archivée introuvable'; END IF;
  RESET ROLE;

  -- ===== Symétrie B -> A (3 tests : T24 à T26) =====
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO n FROM public.companies WHERE id = ca;
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T24 B ne voit pas l''entreprise de A';
  ELSE ko := ko + 1; report := report || E'\nKO  T24 B voit l''entreprise de A'; END IF;

  SELECT count(*) INTO n FROM public.profiles WHERE id = ua;
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T25 B ne voit pas le profil de A';
  ELSE ko := ko + 1; report := report || E'\nKO  T25 B voit le profil de A'; END IF;

  st := 'aucune erreur';
  BEGIN UPDATE public.profiles SET active_company_id = ca WHERE id = ub;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'FS004' THEN ok := ok + 1; report := report || E'\nOK  T26 B ne peut pas activer l''entreprise de A (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T26 B active entreprise de A : ' || st; END IF;
  RESET ROLE;

  -- ===== Accès anonyme sur les 4 tables (4 tests : T22, T27 à T29) =====
  -- (L'accès anonyme aux RPC est couvert par F05/F06/F07 dans security_phase1b.sql.)
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  SET LOCAL ROLE anon;

  st := 'aucune erreur';
  BEGIN PERFORM 1 FROM public.companies LIMIT 1;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = '42501' THEN ok := ok + 1; report := report || E'\nOK  T22 anonyme sans accès à companies (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T22 anonyme companies : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN PERFORM 1 FROM public.fiscal_years LIMIT 1;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = '42501' THEN ok := ok + 1; report := report || E'\nOK  T27 anonyme sans accès à fiscal_years (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T27 anonyme fiscal_years : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN PERFORM 1 FROM public.profiles LIMIT 1;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = '42501' THEN ok := ok + 1; report := report || E'\nOK  T28 anonyme sans accès à profiles (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T28 anonyme profiles : ' || st; END IF;

  st := 'aucune erreur';
  BEGIN PERFORM 1 FROM public.activity_log LIMIT 1;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = '42501' THEN ok := ok + 1; report := report || E'\nOK  T29 anonyme sans accès à activity_log (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T29 anonyme activity_log : ' || st; END IF;
  RESET ROLE;

  -- ===== Accès privilégié + protection TRUNCATE (3 tests : T23, T30, T31) =====
  st := 'aucune erreur';
  BEGIN DELETE FROM public.companies WHERE id = cb;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  IF st = 'FS001' THEN ok := ok + 1; report := report || E'\nOK  T23 suppression d''entreprise bloquée même hors API (' || st || ')';
  ELSE ko := ko + 1; report := report || E'\nKO  T23 suppression privilégiée : ' || st; END IF;

  -- T30 : vérifie les 7 triggers BEFORE TRUNCATE (tgtype = 34), actifs et reliés aux bonnes fonctions.
  SELECT count(*) INTO n
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace ns ON ns.oid = c.relnamespace
  JOIN pg_proc p ON p.oid = t.tgfoid
  WHERE ns.nspname = 'public'
    AND NOT t.tgisinternal
    AND t.tgenabled IN ('O', 'A')
    AND t.tgtype = 34
    AND (
      (c.relname = 'profiles' AND t.tgname = 'profiles_no_truncate' AND p.proname = 'prevent_truncate')
      OR (c.relname = 'companies' AND t.tgname = 'companies_no_truncate' AND p.proname = 'prevent_company_delete')
      OR (c.relname = 'fiscal_years' AND t.tgname = 'fiscal_years_no_truncate' AND p.proname = 'prevent_truncate')
      OR (c.relname = 'activity_log' AND t.tgname = 'activity_log_no_truncate' AND p.proname = 'prevent_truncate')
      OR (c.relname = 'balance_imports' AND t.tgname = 'balance_imports_no_truncate' AND p.proname = 'prevent_balance_import_delete')
      OR (c.relname = 'balance_lines' AND t.tgname = 'balance_lines_no_truncate' AND p.proname = 'prevent_truncate')
      OR (c.relname = 'balance_import_issues' AND t.tgname = 'balance_import_issues_no_truncate' AND p.proname = 'prevent_truncate')
    );
  IF n = 7 THEN ok := ok + 1; report := report || E'\nOK  T30 7 triggers BEFORE TRUNCATE actifs et reliés aux bonnes fonctions';
  ELSE ko := ko + 1; report := report || E'\nKO  T30 triggers BEFORE TRUNCATE valides : ' || n || '/7'; END IF;

  -- T31 : aucun rôle API ni rôle applicatif privilégié ne conserve TRUNCATE sur les tables métier.
  SELECT count(*) INTO n
  FROM (VALUES
    ('public.profiles'), ('public.companies'), ('public.fiscal_years'),
    ('public.activity_log'), ('public.balance_imports'),
    ('public.balance_lines'), ('public.balance_import_issues')
  ) AS tables(table_name)
  CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name)
  WHERE has_table_privilege(roles.role_name, tables.table_name, 'TRUNCATE');
  IF n = 0 THEN ok := ok + 1; report := report || E'\nOK  T31 aucun privilège TRUNCATE sur les 7 tables métier';
  ELSE ko := ko + 1; report := report || E'\nKO  T31 privilèges TRUNCATE encore présents : ' || n; END IF;

  RAISE EXCEPTION 'RAPPORT FISFIN 1 (annulé, aucune donnée conservée) : % réussis, % échoués%', ok, ko, report;
END
$test$;
