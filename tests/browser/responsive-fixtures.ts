import { readFileSync, writeFileSync } from 'node:fs';
import { calculateFinancialIndicators, FINANCIAL_ENGINE_VERSION } from '/dev-server/src/lib/accounting/financial-engine.ts';
import * as XLSX from 'xlsx';
const source=readFileSync('/dev-server/src/lib/accounting/financial-engine.test.ts','utf8');
const match=source.match(/const currentVariables: Record<string, number> = (\{[\s\S]*?\});/);if(!match)throw Error('fixture missing');
const variables=Function('return ('+match[1]+')')();
writeFileSync('/tmp/browser/fisfin-responsive/snapshot.json',JSON.stringify({engineVersion:FINANCIAL_ENGINE_VERSION,durationMonths:12,variables,indicators:calculateFinancialIndicators({variables,durationMonths:12,tftProvided:true}),alerts:[],diagnostics:[],controls:[],ready:true,issues:[]}));
const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Compte','Intitulé','Débit période','Crédit période'],['601','Compte de test',10000,0],['701','Compte de test',0,10000]]),'Test mobile');writeFileSync('/tmp/browser/fisfin-responsive/layout.xlsx',XLSX.write(wb,{type:'buffer',bookType:'xlsx'}));
