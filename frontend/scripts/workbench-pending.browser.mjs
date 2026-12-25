import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1600,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
await page.goto(`${server.resolvedUrls.local[0]}workbench`);await page.locator('.queue').waitFor();
 const result=await page.evaluate(async()=>{const w=await import('/src/modules/workbench/data/workbench.ts');const c=await import('/src/modules/task-execution/data/sectionExecution.ts');const rows=w.workRows.value,actions=w.workRowActions.value;
 const keys=new Set();for(const row of rows){if(keys.has(row.key))throw Error('duplicate work key');keys.add(row.key);if(row.projectId!==row.project)throw Error('displayed task number not main project');if(row.type==='vehicle')continue;const a=actions.find(x=>x.id===row.id && x.kind===row.type).actions;if(row.dimension==='section'){if(!c.sectionHasEditableFields(row.type,row.id))throw Error('locked task pending');if(a.join()!=='execute')throw Error('wrong section action');}else{if(!c.legalNeedsAttention(row.type,row.id))throw Error('non-actionable law pending');if(!a.every(x=>['submit','review'].includes(x)))throw Error('legal filling duplicated');}}
 if(rows.some(r=>r.project==='PROJ-0058' && r.type==='technical' && r.dimension==='section'))throw Error('0058 locked filling present');
 for(const m of ['technical','testing','reports','certificates']){const section=c.sectionRows(m).find(r=>r.project==='PROJ-0082');if(c.sectionHasEditableFields(m,section.id) && rows.filter(r=>r.dimension==='section' && r.id===section.id).length!==1)throw Error('merged filling not unique');}
 return {count:rows.length,submit:rows.find(r=>r.dimension==='legal' && actions.some(a=>a.id===r.id && a.actions.includes('submit'))),section:rows.find(r=>r.dimension==='section')};});
 const headers=await page.locator('.queue th').allTextContents();assert(headers.some(t=>t.includes('任务维度')));assert(!await page.locator('body').innerText().then(t=>t.includes('sections.submit')));

 await page.locator('.queue-filters input').first().fill(result.submit.project);
 await page.locator('.queue tbody tr').filter({hasText:'法规子任务'}).getByRole('button').first().click();
 await page.waitForURL(`**/tasks/${result.submit.type}/${result.submit.id}/submit?scope=legal`);
 await page.locator('.configuration-panel').waitFor();assert.equal(await page.locator('.configuration-panel input:not([disabled])').count(),0);
 await page.goto(`${server.resolvedUrls.local[0]}workbench`);await page.locator('.queue-filters input').first().fill(result.section.project);
 await page.locator('.queue tbody tr').filter({hasText:'分项任务'}).filter({hasText:result.section.regulation}).first().getByRole('button',{name:'执行',exact:true}).click();
 await page.waitForURL('**/execute?scope=section');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',...result}));

}finally{await browser.close();await server.close();}
