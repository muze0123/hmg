import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
const base = server.resolvedUrls.local[0];
let projectId;
const state = async () => { await page.waitForTimeout(500); return page.evaluate(async projectId => {
  const { projects, projectStatus, withdrawProject, syncProjectApproval } = await import('/src/modules/projects/data/projects.ts');
  const { items } = await import('/src/modules/sections/data/items.ts');
  const { childLocked, childDisplayStatus } = await import('/src/modules/projects/data/suspension.ts');
  const { vehicleRecords } = await import('/src/modules/vehicle/data/vehicle.ts');
  const { technicalTasks } = await import('/src/modules/technical/data/technical.ts');
  const { executionRecords } = await import('/src/modules/task-execution/data/workspace.ts');
  const descendants = [...items.map(row=>({...row,projectId:row.project})), ...vehicleRecords.value, ...technicalTasks.map(row=>({...row,projectId:row.project})), ...Object.values(executionRecords).flat().map(row=>({...row,projectId:row.project}))];
  const record = projects.value.find(row => row.id === projectId);
  syncProjectApproval(record);
  return { status: projectStatus(record), rework: !!record.executionRework, paused: !!record.descendantsPaused,
    round: record.executionRound, withdrawal: record.withdrawal, draft: !!record.executionDraft,
    children: descendants.filter(row => row.projectId === record.id).map(row => ({ id: row.id, status: row.status, shown: childDisplayStatus(row.projectId, row.status), locked: childLocked(row.projectId, row.status) })),
    repeatedWithdrawal: record.executionRework ? withdrawProject(record.id) : false };
}, projectId); };
await page.addLocatorHandler(page.locator('.arrival-stack'), async () => {
  while (await page.locator('.arrival-heading button').count()) await page.locator('.arrival-heading button').first().click();
});
try {
  await page.goto(`${base}projects`, { waitUntil: 'domcontentloaded' });
  await page.locator('.projects-page').waitFor();
  projectId = await page.evaluate(async()=>{const {projects,projectStatus,MOCK_CURRENT_USER}=await import('/src/modules/projects/data/projects.ts'); return projects.value.find(row=>projectStatus(row)==='reviewing'&&row.owner===MOCK_CURRENT_USER.name).id;});
  await page.goto(`${base}projects/${projectId}`, { waitUntil: 'domcontentloaded' });
  await page.locator('.task-detail').getByRole('button', { name: '撤回执行', exact: true }).waitFor();
  const before = await state(); assert.equal(before.status, 'reviewing');
  await page.locator('.task-detail').getByRole('button', { name: '撤回执行', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '取消', exact: true }).click();
  assert.equal((await state()).status, 'reviewing');
  await page.locator('.task-detail').getByRole('button', { name: '撤回执行', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '撤回执行', exact: true }).click();
  await page.locator('.task-detail').getByText('进行中 · 待修改', { exact: true }).waitFor();
  const recalled = await state(); assert.equal(recalled.status, 'active'); assert.equal(recalled.rework, true);
  assert.equal(recalled.repeatedWithdrawal, false); assert.equal(recalled.withdrawal.source, 'hmg'); assert.equal(recalled.withdrawal.scope, 'execution');
  assert.deepEqual(recalled.children.map(({id,status})=>({id,status})), before.children.map(({id,status})=>({id,status})));
  assert.ok(recalled.children.every(row => row.locked && row.shown === row.status));
  await page.locator('.task-detail').getByRole('button', { name: '取消', exact: true }).click();
  await page.locator('#projects-filter-id').fill(projectId);
  await page.locator('#projects-filter-status').click();
  await page.locator('.arco-select-dropdown:visible .arco-select-option').filter({hasText:'进行中'}).click();
  await page.getByRole('button', {name:'查询',exact:true}).click();
  await page.locator('.list-panel').getByText('进行中 · 待修改',{exact:true}).waitFor();
  assert.equal(await page.locator('.list-panel').getByRole('button',{name:'编辑',exact:true}).count(),1);
  await page.locator(`a.task-id-link[href='/projects/${projectId}']`).click();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  let drawer = page.locator('.arco-drawer:visible');
  await drawer.getByRole('button', { name: '保存草稿', exact: true }).click();
  await drawer.waitFor({ state: 'hidden' });
  assert.equal((await state()).rework, true); assert.equal((await state()).status, 'active');
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  drawer = page.locator('.arco-drawer:visible');
  await drawer.getByRole('button', { name: '提交', exact: true }).click();
  await drawer.waitFor({ state: 'hidden' });
  const resumed = await state(); assert.equal(resumed.rework, false); assert.equal(resumed.paused, false); assert.equal(resumed.status, 'active'); assert.equal(resumed.round, 2);
  // Platform withdrawal takes precedence even if the editor was already open.
  await page.evaluate(async projectId => {
    const { projects, withdrawProject } = await import('/src/modules/projects/data/projects.ts');
    const record = projects.value.find(row => row.id === projectId);
    record.subTasks.forEach(row => row.status = 'completed'); record.status = 'reviewing'; record.sectionApprovalReady = true;
    if (!withdrawProject(record.id)) throw Error('Cannot prepare second execution recall');
  }, projectId);
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  drawer = page.locator('.arco-drawer:visible');
  await page.evaluate(async projectId => { const { projects } = await import('/src/modules/projects/data/projects.ts'); const record = projects.value.find(row => row.id === projectId); record.status = 'withdrawn'; record.executionRework = false; record.withdrawal = { source:'opendata', scope:'task', actor:'平台操作人', reason:'修改基本信息', time:'2026-12-24 12:00:00', round:2 }; }, projectId);
  assert.equal(await drawer.getByRole('button', { name: '提交', exact: true }).isDisabled(), true);
  assert.equal((await state()).status, 'withdrawn');
  await drawer.getByRole('button', { name: '取消', exact: true }).click();
  await drawer.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.task-detail').getByRole('button', { name: '编辑', exact: true }).count(), 0);
  assert.equal(await page.locator('.task-detail').getByRole('button', { name: '撤回执行', exact: true }).count(), 0);
  assert.ok((await state()).children.every(row=>row.locked && row.shown==='withdrawn'));
  assert.deepEqual(errors, []); console.log(JSON.stringify({ result:'PASS', recalled, resumed, platform: await state() }));
} finally { await browser.close(); await server.close(); }
