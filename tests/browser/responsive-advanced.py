import asyncio,json
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright,expect
from lovable_playwright_defaults import signed_in_context
R=Path("/tmp/browser/fisfin-responsive")
R.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=15000)
W=[320,375,390,414,430,768,1024,1280]
C={'id':'00000000-0000-4000-8000-000000000001','name':'Entreprise de test aux intitulés très longs pour vérifier les écrans mobiles','legal_form':'SARL','sector':'Commerce','currency':'XOF','fiscal_year_start_month':7,'archived_at':None,'tax_id':None,'activity_start_date':None}
F=[{'id':'00000000-0000-4000-8000-000000000002','company_id':C['id'],'label':'2026-2027','start_date':'2026-07-01','end_date':'2027-06-30','status':'ouvert','first_closed_at':None}]
async def check(page,label):
 for w in W:
  await page.set_viewport_size({'width':w,'height':1800 if w>=768 else 736})
  d=await page.evaluate('''()=>({width:document.documentElement.scrollWidth,bad:[...document.querySelectorAll('h1,h2,h3,p,input,select,button,section,article')].filter(e=>{let r=e.getBoundingClientRect();return r.width&&!e.closest('.overflow-x-auto')&&(r.left< -1||r.right>document.documentElement.clientWidth+1)}).map(e=>({tag:e.tagName,text:e.textContent.slice(0,60),cls:e.className}))})''')
  assert d['width']<=w+1 and not d['bad'],(label,w,d)
  print('PASS',label,w)
 await page.set_viewport_size({'width':414,'height':736})
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  ctx=await b.new_context(viewport={'width':414,'height':736},is_mobile=True,has_touch=True,reduced_motion='reduce')
  page=await ctx.new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)))
  try:
   for path,title in [('/','Votre gestion,'),('/auth','Connexion'),('/auth?mode=signup','Créer un compte'),('/auth?mode=forgot','Mot de passe oublié'),('/reset-password','Nouveau mot de passe')]:
    await page.goto('http://localhost:8080'+path,wait_until='domcontentloaded');await expect(page.get_by_role('heading',name=title)).to_be_visible();await check(page,path)
    if path=='/':
     await page.get_by_role('button',name='Ouvrir le menu',exact=True).click();await expect(page.get_by_role('button',name='Fermer le menu',exact=True)).to_be_visible();await page.get_by_role('button',name='Fermer le menu',exact=True).click()
   ctx=await signed_in_context(b,viewport={'width':414,'height':736},is_mobile=True,has_touch=True,reduced_motion='reduce')
   async def stub(route):
    t=urlparse(route.request.url).path.split('/')[-1]
    if route.request.method!='GET':await route.abort();raise AssertionError('write attempted')
    imp={'id':'00000000-0000-4000-8000-000000000004','file_name':'Test-mobile.xlsx','version':1,'status':'valide','is_reference':True,'period_start':'2026-07-01','period_end':'2027-06-30','created_at':'2026-12-01T00:00:00Z','validated_at':'2026-12-01T00:00:00Z','analysed_at':'2026-12-01T00:00:00Z','summary':{'financialSnapshot':json.loads((R/'snapshot.json').read_text())}}
    data={'companies':[C],'profiles':{'id':'816e5d5c-15b3-4615-89a3-5efaf6e37699','full_name':'Test mobile','active_company_id':C['id']},'fiscal_years':F,'balance_imports':imp if 'application/vnd.pgrst.object' in route.request.headers.get('accept','') else [imp],'activity_log':[]}.get(t,[])
    await route.fulfill(json=data)
   await ctx.route('**/rest/v1/**',stub);page=await ctx.new_page();page.on('pageerror',lambda e:errs.append(str(e)))
   for path,title in [('/tableau-de-bord','Tableau de bord'),('/entreprises','Mes entreprises'),('/exercices','Exercices comptables'),('/imports','Importer une balance'),('/analyse-financiere','Analyse financière'),('/profil','Profil et paramètres')]:
    await page.goto('http://localhost:8080'+path,wait_until='domcontentloaded');await expect(page.get_by_role('heading',name=title,exact=True,level=1)).to_be_visible();await expect(page.get_by_label('Période comptable',exact=True)).to_be_visible();await check(page,path)
    await page.screenshot(path=str(R/(path.strip('/')+'-advanced.png')))
    if path=='/analyse-financiere':
     await expect(page.get_by_role('heading',name='Historique des périodes validées',exact=True)).to_be_visible();await check(page,'analyse complète')
    if path=='/imports':
     await page.locator('input[type=file]').set_input_files(str(R/'layout.xlsx'));await expect(page.get_by_role('heading',name='2. Vérifier la structure et les colonnes',exact=True)).to_be_visible();await check(page,'colonnes import');await page.get_by_role('button',name='Analyser la balance',exact=True).click();await expect(page.get_by_role('heading',name='3. Résultat du contrôle',exact=True)).to_be_visible();await check(page,'aperçu import')
    if path in ['/entreprises','/exercices']:
     name='Nouvelle entreprise' if path=='/entreprises' else 'Nouvel exercice'
     for w in W:
      await page.set_viewport_size({'width':w,'height':1800 if w>=768 else 568});await page.get_by_role('button',name=name,exact=True).click();dialog=page.get_by_role('dialog',name=name,exact=True);await expect(dialog).to_be_visible()
      r=await dialog.bounding_box();assert r and r['x']>=0 and r['x']+r['width']<=w+1 and r['y']>=0 and r['y']+r['height']<=(1800 if w>=768 else 568)+1,r
      await dialog.get_by_role('button',name='Annuler',exact=True).scroll_into_view_if_needed();await expect(dialog.get_by_role('button',name='Annuler',exact=True)).to_be_in_viewport();await dialog.screenshot(path=str(R/(name+str(w)+'.png')));await dialog.get_by_role('button',name='Annuler',exact=True).click();await expect(dialog).not_to_be_visible();print('PASS dialog',name,w)
    if path=='/exercices':
     await page.set_viewport_size({'width':320,'height':568});table=page.get_by_role('table');await expect(table).to_be_visible();d=await table.evaluate('(e)=>[e.parentElement.clientWidth,e.parentElement.scrollWidth]');assert d[1]>d[0];print('PASS local table scroll')
   await page.set_viewport_size({'width':320,'height':568});await page.get_by_label('Période comptable',exact=True).click();await expect(page.get_by_role('option',name='Exercice 2026-2027',exact=True)).to_be_visible();await page.get_by_role('option',name='Exercice 2026-2027',exact=True).click();print('PASS year selector')
   await page.get_by_role('button',name='Ouvrir le menu',exact=True).click();nav=page.get_by_role('dialog',name='Navigation',exact=True);await expect(nav).to_be_visible();await nav.get_by_role('link',name='Mes entreprises',exact=True).click();await expect(nav).not_to_be_visible();await expect(page.get_by_role('heading',name='Mes entreprises',exact=True,level=1)).to_be_visible();print('PASS private navigation')
   assert not errs,errs
  except Exception:
   print(await page.locator('body').aria_snapshot());await page.screenshot(path=str(R/'failure.png'));raise
  await b.close()
asyncio.run(main())
