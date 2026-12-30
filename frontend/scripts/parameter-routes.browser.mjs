import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server:{host:'127.0.0.1',port:0},logLevel:'error' });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]+'tasks/technical',{timeout:60000});
  await page.locator('.dimension-tabs').first().waitFor();
  const paths = await page.evaluate(async()=>{
    const core = await import('/src/modules/task-execution/data/sectionExecution.ts');
    const { vehicleRecords } = await import('/src/modules/vehicle/data/vehicle.ts');
    const { MOCK_CURRENT_USER } = await import('/src/modules/projects/data/projects.ts');
    const vehicle = vehicleRecords.value.find(row=>row.sectionExecutionSubmitted!==false && row.templateSnapshot &&
      [MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(row.executor) && ['pending','active','submitting'].includes(row.status) && row.entries.length);
    const result = ['/tasks/vehicle/'+vehicle.id+'/execute','/tasks/vehicle/'+vehicle.id+'/view'];
    for(const module of ['technical','testing','reports','certificates']){
      core.ensureSections(module);
      core.refreshProjections(module);
      const section = core.sectionRows(module).find(row=>core.sectionCanFill(module,row.id) && core.canChangeParameterGroups(module,row.id) &&
        core.fieldsFor(module,row.id).some(field=>!core.isReferenceField(module,field) && field.entry.format!=='ordered'));
      const child = core.children(module).find(row=>row.sectionItemId===section.id);
      const prefix='/tasks/'+module+'/';
      result.push(prefix+section.id+'/execute?scope=section',prefix+section.id+'/view?scope=section',prefix+child.id+'/view?scope=legal');
    }
    return result;
  });
  for (const path of paths) {
    await page.evaluate(async path=>{await (await import('/src/app/router.ts')).default.push(path);},path);
    const edit=path.includes('/execute');
    const matrix = page.locator(edit?'.configuration-matrix:not(.is-detail)':'.configuration-matrix.is-detail');
    await matrix.locator('.parameter-tab[aria-selected=true]').waitFor({timeout:15000});
    assert.ok(await matrix.locator('tbody tr').count(),path);
    assert.equal(await matrix.locator('.add-group').count(),edit?1:0,path);
    if (!edit) assert.equal(await matrix.locator('tbody input:not(:disabled),tbody [contenteditable=true]').count(),0);
    assert.equal(await matrix.locator('.matrix-toolbar .arco-switch-checked').count(),edit?1:0,path);
    console.log('OK',path);
  }
  // This database belongs to the temporary browser. Save an incomplete section and try to submit its law.
  const path=await page.evaluate(async()=>{
    const core=await import('/src/modules/task-execution/data/sectionExecution.ts');
    const row=core.children('technical').find(row=>row.project==='PROJ-0082');
    const draft=core.sectionDraft('technical',row.sectionItemId);
    draft.entries[0].values=['1800'];
    const revisions=Object.fromEntries(core.fieldsFor('technical',row.sectionItemId).map(field=>[field.key,field.revision]));
    core.saveSectionValues('technical',row.sectionItemId,draft,revisions);
    if(core.legalSubmitBlockedReason('technical',row.id)!=='mergedExecution.incompleteBeforeSubmit') throw Error('Expected incomplete draft');
    return '/tasks/technical/'+row.id+'/submit?scope=legal';
  });
  await page.evaluate(async path=>{await (await import('/src/app/router.ts')).default.push(path);},path);
  await page.locator('.configuration-matrix.is-detail [data-invalid=true] [role=alert]').first().waitFor({timeout:12000});
  assert.equal(await page.locator('.parameter-tab[aria-selected=true] .parameter-state.invalid').count(),1);
  console.log('OK incomplete legal submission highlights the saved field');
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  await server.close();
}
