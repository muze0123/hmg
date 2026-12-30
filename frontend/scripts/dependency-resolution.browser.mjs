import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',error=>errors.push(error.message));
const base=server.resolvedUrls.local[0];
await page.addLocatorHandler(page.locator('.arrival-stack'), async () => {
  while (await page.locator('.arrival-heading button').count()) await page.locator('.arrival-heading button').first().click();
});
try{
 await page.goto(`${base}tasks/technical`);await page.locator('.dimension-tabs').waitFor();
 const sample=await page.evaluate(async()=>{
  const c=await import('/src/modules/task-execution/data/sectionExecution.ts');
  const d=await import('/src/shared/executionDependencies.ts');
  const {projects,MOCK_CURRENT_USER}=await import('/src/modules/projects/data/projects.ts');
  const {items}=await import('/src/modules/sections/data/items.ts');
  const {vehicleRecords}=await import('/src/modules/vehicle/data/vehicle.ts');
  const parent=projects.value.find(row=>row.id==='PROJ-0082');parent.id='PROJ-9305-REGRESSION';
  for(const section of items.filter(row=>row.project==='PROJ-0082'))section.project=parent.id;
  for(const module of ['technical','testing','reports','certificates'])for(const row of c.children(module).filter(row=>row.project==='PROJ-0082')){row.project=row.projectId=parent.id;if(row.sourceProject)row.sourceProject.id=parent.id;}
  const vehicle=vehicleRecords.value.find(row=>row.projectId==='PROJ-0082');vehicle.projectId=parent.id;if(vehicle.sourceProject)vehicle.sourceProject.id=parent.id;
  vehicle.status='completed';
  const rows=c.children('technical').filter(row=>row.project===parent.id);
  // Provider registration happened before these restored legacy bindings appeared.
  for(const row of rows){delete row.templateSnapshot.referenceSnapshots.refVehicle;row.owner=row.executor=MOCK_CURRENT_USER.name;}
  const section=c.sectionRows('technical').find(row=>row.project===parent.id);
  if(rows.some(row=>d.pendingDependencies(row).length))throw Error('Approved vehicle remains blocked after late restore');
  if(!c.sectionCanFill('technical',section.id))throw Error('Section cannot execute after vehicle approval');
  const vehicleBefore=JSON.stringify(vehicle);
  for(const row of rows)if(d.dependencySources(row,'refVehicle')[0]?.id!==vehicle.id)throw Error('Wrong vehicle linked');
  if(JSON.stringify(vehicle)!==vehicleBefore)throw Error('Approval evidence changed during dependency lookup');
  const workspace=await import('/src/app/localWorkspace.ts');await workspace.flushWorkspace();
  return {id:section.id,vehicle:vehicle.id,children:rows.map(row=>row.id)};
 });
 await page.goto(`${base}tasks/technical/${sample.id}/view?scope=section`);await page.locator('.configuration-panel').waitFor();
 assert.equal(await page.getByRole('button',{name:'执行',exact:true}).isEnabled(),true);
 assert.equal(await page.locator('.arco-alert').filter({hasText:'尚未审批通过'}).count(),0);
 await page.getByRole('button',{name:'执行',exact:true}).click();await page.waitForURL('**/execute?scope=section');
 assert.equal(await page.getByRole('button',{name:'保存',exact:true}).isEnabled(),true);
 assert(await page.locator('.configuration-panel input:not([disabled])').count()>0);
 await page.reload();await page.locator('.configuration-panel').waitFor();
 assert.equal(await page.getByRole('button',{name:'保存',exact:true}).isEnabled(),true);
 // A true version mismatch must remain blocked and be explained accurately.
 await page.evaluate(async({id})=>{const c=await import('/src/modules/task-execution/data/sectionExecution.ts');for(const row of c.children('technical').filter(row=>row.sectionItemId===id))row.templateSnapshot.referenceSnapshots.refVehicle={id:row.templateSnapshot.refVehicle,name:'不匹配版本车型配置',version:'V99.0.0',type:'vehicle',status:'completed',entries:[]};await (await import('/src/app/localWorkspace.ts')).flushWorkspace();},sample);
 await page.goto(`${base}tasks/technical/${sample.id}/view?scope=section`);await page.locator('.configuration-panel').waitFor();
 assert.equal(await page.getByRole('button',{name:'执行',exact:true}).isDisabled(),true);
 assert(await page.locator('.arco-alert').innerText().then(text=>text.includes('版本不一致')));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({result:'PASS',sample,checks:['approved upstream resolves late restored references','execution enabled','editable fields available','reload retains readiness','real version mismatch remains blocked with precise reason','approval evidence unchanged']}));
}finally{await browser.close();await server.close();}
