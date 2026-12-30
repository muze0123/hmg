import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
const base=server.resolvedUrls.local[0];
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1440,height:920}});
const errors=[];
page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text().slice(0,220));});
page.setDefaultTimeout(60000);
await page.addLocatorHandler(page.locator('.arrival-stack'),async()=>{
  while(await page.locator('.arrival-heading button').count())await page.locator('.arrival-heading button').first().click();
});
try {
  await page.goto(base+'projects');
  await page.locator('.mt-pagination:visible').first().waitFor();
  const baseline=await page.evaluate(async()=>{
    const {projects,projectStatus}=await import('/src/modules/projects/data/projects.ts');
    const {items}=await import('/src/modules/sections/data/items.ts');
    const {children}=await import('/src/modules/task-execution/data/sectionExecution.ts');
    const {vehicleRecords}=await import('/src/modules/vehicle/data/vehicle.ts');
    const {templateRecords}=await import('/src/modules/templates/data/templates.ts');
    const {exportTemplateDrafts}=await import('/src/modules/templates/data/exportTemplateDrafts.ts');
    const {libraryRecords}=await import('/src/modules/certificate-library/data/records.ts');
    const {TASK_STATUSES}=await import('/src/shared/taskLifecycle.ts');
    const {completeTaskQuery}=await import('/src/app/practiceTasks.ts');
    const {archiveProjects,deliverables}=await import('/src/modules/archive/data/archive.ts');
    const archived=archiveProjects.filter(row=>/^PROJ-2\d{4}$/.test(row.id));
    if(archived.length<50 || archived.some(project=>deliverables.filter(row=>row.projectId===project.id).length!==50))throw Error('Incomplete archive');
    const {workspaceIssues}=await import('/src/app/localWorkspace.ts');
    const templateStates=['submitting','completed','reviewing','rejected','withdrawn'];
    const check=(rows,name,states=TASK_STATUSES,read=r=>r.status)=>{
      for(const state of states){
        const n=rows.filter(row=>read(row)===state).length;
        if(n<50)throw Error(name+' '+state+' '+n);
      }
    };
    check(projects.value,'projects',TASK_STATUSES,projectStatus);
    for(const code of ['vehicle','technical','testing','report','certificate']){
      check(items.filter(row=>row.type===(code==='testing'?'test':code)),code);
      check(templateRecords.value.filter(row=>row.type===code),code,templateStates);
      check(exportTemplateDrafts.value.filter(row=>row.kind===code.toUpperCase()),code,['DRAFT','COMPLETED','REVIEWING','REJECTED','WITHDRAWN']);
    }
    check(libraryRecords.value,'library',templateStates);
    check(vehicleRecords.value.filter(row=>row.sectionExecutionSubmitted),'vehicle');
    for(const module of ['technical','testing','reports','certificates'])check(children(module),module);
    const n=projects.value.length;
    completeTaskQuery('main',{id:'NO-SUCH-ID',status:'pending'},0);
    completeTaskQuery('section',{name:'NO-SUCH-NAME',status:'active'},0);
    completeTaskQuery('main',{status:'active',actualEnd:'2026-11-15'},0);
    if(n!==projects.value.length)throw Error('Invalid filter generated tasks');
    return {count:n,issues:workspaceIssues()};
  });
  assert.deepEqual(baseline.issues,[]);
  console.log('baseline',baseline);
  const strip=page.locator('.app-filter-strip:visible').first();
  const select=async(index,label)=>{
    await strip.locator('.arco-select-view').nth(index).click();
    await page.locator('.arco-select-option:visible').filter({hasText:label}).first().click();
  };
  await select(1,'待处理');
  await select(2,'张三');
  const search=strip.getByText('查询',{exact:true}).first();
  await search.click();
  const count=()=>page.evaluate(async()=>{
    const {projects,projectStatus}=await import('/src/modules/projects/data/projects.ts');
    const matching=projects.value.filter(task=>task.owner==='张三' && projectStatus(task)==='pending');
    return {total:projects.value.length,matches:matching.length};
  });
  const after=await count();
  console.log('query',after,await page.locator('.mt-pagination:visible').first().innerText());
  assert.equal(after.matches,50);
  await search.click();
  assert.deepEqual(await count(),after);
  await page.evaluate(async()=>{await(await import('/src/app/localWorkspace.ts')).flushWorkspace();});
  await page.reload();await page.locator('.mt-pagination:visible').first().waitFor();
  assert.deepEqual(await count(),after);
  const saved=await page.evaluate(async()=>{
    const core=await import('/src/modules/task-execution/data/sectionExecution.ts');
    const row=core.children('technical').find(r=>/^PROJ-2\d{4}$/.test(r.project)&&r.status==='pending');
    const draft=core.sectionDraft('technical',row.sectionItemId);
    const field=draft.entries.find(e=>!e.referenceTaskId && e.format==='number');
    field.values=['1980'];
    core.saveSectionValues('technical',row.sectionItemId,draft,Object.fromEntries(core.fieldsFor('technical',row.sectionItemId).map(f=>[f.key,f.revision])));
    await(await import('/src/app/localWorkspace.ts')).flushWorkspace();
    return row.sectionItemId;
  });
  console.log('saved',saved);
  await page.goto(base+'tasks/technical/'+saved+'/execute?scope=section');
  await page.locator('.parameter-table .arco-input-number input').first().waitFor();
  assert.equal(await page.locator('.parameter-table .arco-input-number input').first().inputValue(),'1980');
  assert.deepEqual(errors,[]);
  console.log('practice coverage and persistence passed');
}finally{await browser.close();await server.close();}
