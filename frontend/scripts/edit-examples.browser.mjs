import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0] + 'projects');
  await page.locator('.mt-pagination:visible').first().waitFor();
  // Reconstruct an old workspace with a missing law alongside a deliberately cleared user value.
  await page.evaluate(async () => {
    const { readWorkspace, writeWorkspace } = await import('/src/shared/workspace/database.ts');
    const snapshot = await readWorkspace();
    const { projects, sections, technical, mergedExecution } = snapshot.data;
    const parent = projects.find(row => row.id === 'PROJ-9520');
    delete parent.regulations;
    delete parent.regulationCountry;
    delete parent.regulationRegion;
    const section = sections.find(row => row.id === 'ITEM-27');
    const second = section.entries.pop();
    delete section.tagOwners;
    const index = technical.findIndex(row => row.sectionEntryId === second.id);
    if (index < 0) throw new Error('Missing second law');
    const [removed] = technical.splice(index, 1);
    const group = mergedExecution.data['technical:ITEM-27'];
    for (const field of group.fields) field.sources = field.sources.filter(row => row.child !== removed.id);
    group.fields = group.fields.filter(field => field.sources.length);
    const custom = mergedExecution.data['technical:ITEM-28'];
    custom.savedAt = '2026-12-01 10:00:00';
    custom.fields.find(field => field.entry.name === '技术说明').entry.values = [''];
    custom.fields.find(field => field.entry.name === '产品版本').entry.values = ['V7.8'];
    await writeWorkspace({ ...snapshot, revision: snapshot.revision + 1 }, snapshot.revision);
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.reload();
    await page.locator('.mt-pagination:visible').first().waitFor();
    const result = await page.evaluate(async () => {
      const { projects } = await import('/src/modules/projects/data/projects.ts');
      const { items } = await import('/src/modules/sections/data/items.ts');
      const { sectionActions } = await import('/src/modules/sections/data/actions.ts');
      const core = await import('/src/modules/task-execution/data/sectionExecution.ts');
      const missing = items.filter(row => sectionActions(row).includes('edit')).filter(row => {
        if (!Object.keys(row.tagOwners || {}).length) return true;
        if (row.type === 'vehicle') return false;
        const parent = projects.value.find(task => task.id === row.project);
        return !parent.regulationCountry || !parent.regulations?.length || parent.regulations.length !== row.entries.length ||
          row.entries.some((entry, index) => !entry.template || entry.law !== parent.regulations[index]) ||
          (row.externalReview && !row.externalReviewEmail);
      });
      const rows = core.children('technical').filter(row => row.sectionItemId === 'ITEM-27');
      const custom = core.fieldsFor('technical', 'ITEM-28');
      return {
        missing: missing.map(row => row.id),
        tasks: projects.value.find(row => row.id === 'PROJ-0096').executionDraft.tasks.length,
        sources: rows.map(row => core.fieldsFor('technical','ITEM-27').some(field => field.sources.some(source => source.child === row.id))),
        values: ['技术说明', '产品版本'].map(name => custom.find(field => field.entry.name === name).entry.values[0]),
      };
    });
    assert.deepEqual(result, { missing: [], tasks: 5, sources: [true, true], values: ['', 'V7.8'] });
  }
  assert.deepEqual(errors, []);
  console.log('Edit examples, migration and repeated reload passed');
} finally {
  await browser.close();
  await server.close();
}
