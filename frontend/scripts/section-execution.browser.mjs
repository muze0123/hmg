import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({headless:true});
const page = await browser.newPage({viewport:{width:1440,height:1000}});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
await page.addLocatorHandler(page.locator('.arrival-stack'), async () => {
  while (await page.locator('.arrival-heading button').count()) await page.locator('.arrival-heading button').first().click();
});
try {
  for(const module of ['technical','testing','reports','certificates']) {
    await page.goto(`${base}tasks/${module}`);
    await page.locator('.dimension-tabs').getByText('分项任务',{exact:true}).waitFor({timeout:30000}).catch(async error=>{console.error({base,url:page.url(),errors,body:(await page.locator('body').innerText()).slice(0,1600)});throw error;});
    const headers=await page.locator('.list-panel .arco-table-th-title').allTextContents();
    assert.deepEqual(headers.slice(0,6),['任务编号','任务名称','法规编号','优先级','执行状态','填写进度']);
    assert(!headers.includes('执行人'));
    const taskHeader=page.locator('.list-panel th').filter({hasText:'任务编号'}).first();
    const start=(await taskHeader.boundingBox()).x;
    await page.locator('.list-panel').evaluate(root=>{const scroller=[...root.querySelectorAll('div')].find(node=>node.scrollWidth>node.clientWidth+100 && ['auto','scroll'].includes(getComputedStyle(node).overflowX));if(scroller)scroller.scrollLeft=600;});
    assert(Math.abs((await taskHeader.boundingBox()).x-start)<1,'first column must stay frozen while scrolling');
    assert.notEqual(await taskHeader.evaluate(node=>getComputedStyle(node).backgroundColor),'rgba(0, 0, 0, 0)');
    assert.equal(await page.locator('.list-panel .arco-table-sorter').count() > 0,true);
    await page.locator('.dimension-tabs').getByText('法规子任务',{exact:true}).click();
    assert(!await page.locator('.list-panel').getByRole('button',{name:'执行',exact:true}).count());
  }
  const historicReference=await page.evaluate(async()=>{
    const core=await import('/src/modules/task-execution/data/sectionExecution.ts');const snapshots=core.captureSectionWorkspace().snapshots;const before=JSON.stringify(snapshots);let count=0;let sample;
    for(const module of ['technical','testing','reports','certificates'])for(const section of core.sectionRows(module))for(const field of core.fieldsFor(module,section.id).filter(field=>core.isReferenceField(module,field))){
      const entry=core.mappedValue(module,field);if(!entry.referenceTaskId)throw new Error(`Snapshot lost reference metadata: ${module}/${section.id}`);
      const owner=core.locks(module,field)[0];const saved=owner?snapshots[owner.child]?.entries.find(entry=>entry.id===owner.field):undefined;
      if(saved && JSON.stringify(saved.values)!==JSON.stringify(entry.values))throw new Error('Reference rendering changed frozen approval values');
      if(module==='reports' && section.status==='completed' && !sample)sample={module,id:section.id};count++;
    }
    if(JSON.stringify(snapshots)!==before)throw new Error('Reference metadata mutated approval evidence');return {count,sample};
  });
  assert(historicReference.count>0 && historicReference.sample);
  await page.goto(`${base}tasks/${historicReference.sample.module}/${historicReference.sample.id}/view?scope=section`);
  const historicControl=page.locator('.is-reference-disabled').first();await historicControl.waitFor();await historicControl.hover();
  await page.getByText('引用字段自动带入不可编辑',{exact:true}).waitFor();
  assert.equal(await historicControl.evaluate(node=>getComputedStyle(node).cursor),'not-allowed');
  assert.equal(await historicControl.locator('input:not([disabled]),[contenteditable="true"]').count(),0);
  const exampleId=await page.evaluate(async()=>{const core=await import('/src/modules/task-execution/data/sectionExecution.ts');return core.sectionRows('technical').find(row=>row.project==='PROJ-0082').id;});
  await page.goto(`${base}tasks/technical/${exampleId}/execute?scope=section`);
  await page.locator('.parameter-table .arco-input-number input').first().fill('1600');
  await page.getByRole('button',{name:'保存',exact:true}).click();
  await page.getByText('已保存',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'提交',exact:true}).count(),0);
  await page.screenshot({path:'/tmp/hmg-merged-execution.png',fullPage:true});
  const result=await page.evaluate(async()=>{
    const core=await import('/src/modules/task-execution/data/sectionExecution.ts');
    const {items}=await import('/src/modules/sections/data/items.ts');
    const {projects,MOCK_CURRENT_USER}=await import('/src/modules/projects/data/projects.ts');
    const {rejectSection}=await import('/src/modules/sections/data/execution.ts');
    const {templateRecords}=await import('/src/modules/templates/data/templates.ts');
    const checks=[];
    const {SUBMISSION_EXAMPLES}=await import('/src/modules/task-execution/data/submissionExamples.ts');
    const check=(condition,label)=>{if(!condition)throw new Error(label);checks.push(label);};
    const mustFail=(fn,label)=>{let caught=false;try{fn();}catch{caught=true;}check(caught,label);};
    const section=module=>core.sectionRows(module).find(row=>row.project==='PROJ-0082');
    const rows=module=>core.children(module).filter(row=>row.project==='PROJ-0082');
    const revisions=(module,id)=>Object.fromEntries(core.fieldsFor(module,id).map(field=>[field.key,field.revision]));
    const fill=(module)=>{
      const id=section(module).id,draft=core.sectionDraft(module,id);
      for(const entry of draft.entries){if(entry.referenceTaskId)continue;entry.values=[entry.format==='number'?'1800':entry.format==='rich'?'<p>填写并核对</p>':entry.format==='table'?entry.columns.map(()=> '已核对').join('\t'):entry.format==='ordered'?'1':'M1'];}
      for(const entry of draft.entries)if(entry.partsCertificate==='yes')entry.partId='PN-DCU-A01';
      core.saveSectionValues(module,id,draft,revisions(module,id));
    };
    for(const example of SUBMISSION_EXAMPLES){const row=core.children(example.module).find(row=>row.project===example.project);check(!!row && core.legalSubmitReady(example.module,row.id) && core.sectionStatus(example.module,row.sectionItemId)==='active',`${example.module} example can submit while its section is in progress`);}
    check(rows('technical').length===2 && rows('testing').length===2,'example has two regulations per section');
    const sample=JSON.parse(JSON.stringify(rows('technical')[0])), other=JSON.parse(JSON.stringify(sample));
    const firstField=sample.entries[0];other.templateSnapshot.entries[0].fieldIdentifier='different-meaning';
    check(core.mergedFieldKey(sample,firstField)!==core.mergedFieldKey(other,other.entries[0]),'same display name does not merge different field identifiers');
    other.templateSnapshot.entries[0].fieldIdentifier=sample.templateSnapshot.entries[0].fieldIdentifier;other.templateSnapshot.entries[0].unit='lb';
    check(core.mergedFieldKey(sample,firstField)!==core.mergedFieldKey(other,other.entries[0]),'same identifier with different units does not merge');
    const tech=section('technical');
    check(core.fieldsFor('technical',tech.id).length===4,'shared technical fields are merged by identifier');
    check(core.sectionCanFill('technical',tech.id) && core.sectionCanFill('testing',section('testing').id),'technical and testing fill concurrently');
    check(core.sectionCanFill('reports',section('reports').id) && core.sectionCanFill('certificates',section('certificates').id),'report and certificate sections allow parallel filling');
    const partial=core.sectionDraft('technical',tech.id);partial.entries[0].values=['1700'];
    core.saveSectionValues('technical',tech.id,partial,revisions('technical',tech.id));
    const marker=localStorage.getItem('hmg-workspace-revision');localStorage.setItem('hmg-workspace-revision','changed-by-another-window');mustFail(()=>core.saveSectionValues('technical',tech.id,partial,revisions('technical',tech.id)),'another window workspace revision blocks stale writes');if(marker===null)localStorage.removeItem('hmg-workspace-revision');else localStorage.setItem('hmg-workspace-revision',marker);
    check(section('technical').status==='active','saving a section starts execution without a section submission stage');
    check(section('technical').progress==='2/8 (25%)','progress counts original law fields');
    const invalid=core.sectionDraft('technical',tech.id);invalid.entries[0].values=['not-number'];
    mustFail(()=>core.saveSectionValues('technical',tech.id,invalid,revisions('technical',tech.id)),'invalid entered numbers cannot save');
    check(core.sectionDraft('technical',tech.id).entries[0].values[0]==='1700','failed save is atomic');
    mustFail(()=>core.legalAction('technical',rows('technical')[0].id,'submit'),'incomplete current-law fields cannot submit');
    mustFail(()=>core.legalAction('testing',rows('testing')[0].id,'submit'),'testing cannot submit before technical approval');
    fill('technical');fill('testing');
    for(const module of ['reports','certificates']){
      fill(module);
      check(section(module).status==='active',module+' allows draft saves before approval');
      for(const row of rows(module)){
        check(!core.legalSubmitReady(module,row.id),module+' not ready before upstream approval');
        mustFail(()=>core.legalAction(module,row.id,'submit'),module+' cannot submit before upstream approval');
      }
    }
    const stale=core.sectionDraft('technical',tech.id),oldRevision=revisions('technical',tech.id);
    const [first,second]=rows('technical');
    core.legalAction('technical',first.id,'submit');
    check(core.fieldsFor('technical',tech.id).every(field=>core.locks('technical',field).length===1),'submission locks all referenced shared fields');
    stale.entries[0].values=['1900'];mustFail(()=>core.saveSectionValues('technical',tech.id,stale,oldRevision),'old editor cannot overwrite newly locked fields');
    core.legalAction('technical',second.id,'submit');core.legalAction('technical',first.id,'withdraw');
    check(core.fieldsFor('technical',tech.id).every(field=>core.locks('technical',field).length===1),'withdrawing one regulation leaves the other lock');
    core.legalAction('technical',second.id,'withdraw');
    check(core.fieldsFor('technical',tech.id).every(field=>!core.locks('technical',field).length),'all owners withdrawn unlocks shared fields');
    fill('technical');
    for(const row of rows('technical')){core.legalAction('technical',row.id,'submit');core.legalAction('technical',row.id,'approve','资料核对通过');}
    check(section('technical').status==='completed' && items.find(item=>item.id===tech.id).status==='reviewing','law completion advances section management to overall review');
    check(core.legalEntries('testing',rows('testing')[0]).find(entry=>entry.format==='rich').values[0].includes('填写并核对'),'saved upstream reference flows into testing');
    for(const row of rows('testing')){core.legalAction('testing',row.id,'submit');core.legalAction('testing',row.id,'approve','试验核对通过');}
    check(core.sectionCanFill('reports',section('reports').id),'reports remain editable after upstream approvals');
    fill('reports');for(const row of rows('reports')){core.legalAction('reports',row.id,'submit');core.legalAction('reports',row.id,'approve','报告核对通过');}
    fill('certificates');for(const row of rows('certificates')){core.legalAction('certificates',row.id,'submit');core.legalAction('certificates',row.id,'approve','证书核对通过');}
    check(['technical','testing','reports','certificates'].every(module=>section(module).status==='completed'),'full multi-law workflow completes all execution sections');
    const original=core.fieldsFor('technical',tech.id).length;templateRecords.value.find(template=>template.id===first.template).entries.push({id:'new-version-field',name:'新字段',format:'text',note:''});
    check(core.fieldsFor('technical',tech.id).length===original,'template changes do not alter issued execution fields');
    check(rejectSection(tech.id,'仅退回指定法规',[first.id]),'overall review can return selected laws');
    check(rows('technical').find(row=>row.id===first.id).status==='rejected' && rows('technical').find(row=>row.id===second.id).status==='completed','unselected law retains its completed decision');
    check(core.returnImpact(tech.id,[first.id]).includes(second.id),'shared-field return impact is available explicitly');
    check(core.fieldsFor('technical',tech.id).every(field=>core.locks('technical',field).length===1),'unselected completed law retains shared locks');
    check(rows('testing').find(row=>row.regulation===first.regulation).status==='active' && rows('testing').find(row=>row.regulation===second.regulation).status==='completed','upstream return reopens only affected downstream laws');
    check(rows('technical').find(row=>row.id===first.id).submissionHistory.length>=2,'resubmission preserves previous snapshots');
    const parent=projects.value.find(project=>project.id==='PROJ-0082');parent.status='withdrawn';
    check(!core.sectionCanFill('testing',section('testing').id),'withdrawn parent blocks editing');
    mustFail(()=>core.legalAction('technical',first.id,'submit'),'withdrawn parent blocks submission');
    parent.status='active';
    const payload=JSON.parse(localStorage.getItem('hmg-section-execution-v1'));
    check(Object.values(payload.children).every(row=>!Object.hasOwn(row,'entries')),'legal children persist mappings and snapshots without duplicate writable parameters');
    return {checks,payloadBytes:localStorage.getItem('hmg-section-execution-v1').length,sectionIds:Object.fromEntries(['technical','testing','reports','certificates'].map(module=>[module,section(module).id]))};
  });
  await page.evaluate(async()=>{const {flushWorkspace}=await import('/src/app/localWorkspace.ts');await flushWorkspace();});
  await page.reload();await page.locator('.parameter-table').waitFor();
  const restored=await page.evaluate(async()=>{
    const core=await import('/src/modules/task-execution/data/sectionExecution.ts');const workspace=await import('/src/app/localWorkspace.ts');
    const {readWorkspace}=await import('/src/shared/workspace/database.ts');const saved=await readWorkspace();
    const section=core.sectionRows('technical').find(row=>row.project==='PROJ-0082');
    if(core.fieldsFor('technical',section.id)[0].entry.values[0]!=='1800')throw new Error('Refresh lost central values');
    if(!core.children('technical').filter(row=>row.project==='PROJ-0082').some(row=>row.status==='rejected'))throw new Error('Refresh lost law return status');
    if(saved.data.technical.some(row=>row.entries.length))throw new Error('Workspace duplicates writable legal parameters');
    const backup=await workspace.exportWorkspace();await workspace.resetWorkspace();
    await workspace.importWorkspace(new File([backup],'workspace.zip',{type:'application/zip'}));
    if(core.fieldsFor('technical',section.id)[0].entry.values[0]!=='1800')throw new Error('Backup restore lost central values');
    if(workspace.workspaceIssues().length)throw new Error('Workspace relation check failed');
    return ['refresh retains central values and law decisions','backup restores the same central values','workspace persists legal projections without duplicate writable parameters'];
  });
  result.checks.push(...restored);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log(JSON.stringify(result,null,2));
} finally { await browser.close(); await server.close(); }
