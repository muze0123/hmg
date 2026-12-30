import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

// Mount the shared execution matrix without changing any saved tasks or current-user permissions.
const fixture = `
<div id="app" style="width:1080px;padding:24px"></div>
<script type="module">
import { createApp, h, ref } from 'vue';
import Arco from '@arco-design/web-vue';
import '@arco-design/web-vue/es/style/index.css';
import './src/styles/global.css';
import './src/design/tokens.css';
import i18n from './src/app/i18n';
import Matrix from './src/modules/vehicle/components/VehicleValues.vue';
const detail = location.search === '?detail';
const many = location.search === '?many';
const editor = location.search === '?editor';
const matrix = ref();
const task = ref({
  rowIds: many ? Array.from({length:12},(_,index)=>String(index)) : detail ? ['a','b','c'] : ['a','b'],
  assignments:[{tag:'x',owner:'a'}],
  entries:many ? [{id:'region',tag:'x',format:'text',name:'销售区域',values:['华东',...Array(11).fill('华南')]}]
    :editor ? [{id:'size',tag:'x',format:'table',name:'外廓尺寸',columns:['长（mm）','宽（mm）','高（mm）'],values:['4850\\t\\t1650','4850\\t1900\\t1700']},
    {id:'rich',tag:'x',format:'rich',name:'销售说明',values:['<p>标准版</p>','<p>豪华版</p>']}]
    :detail ? [
    {id:'size',tag:'x',format:'table',name:'外廓尺寸',columns:['长（mm）','宽（mm）','高（mm）'],values:['4850\\t1900\\t1650','4850\\t1900\\t1700','4900\\t1900\\t1700']},
    {id:'conditions',tag:'x',format:'table',name:'试验条件',columns:['参数','结果'],values:['长\\t1\\n高\\t2','长\\t1\\n高\\t3','长\\t1\\n高\\t3']},
    {id:'rich',tag:'x',format:'rich',name:'销售说明',values:['<p>标准版</p>','<p>豪华版</p>','<p>旗舰版</p><p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=" /></p>']}
  ] : [{id:'measurement',tag:'x',format:'number',name:'测量值',values:['','']}]
});
window.validate = ()=>matrix.value.validate();
createApp({render:()=>h(Matrix,{ref:matrix,modelValue:task.value,actor:'a',manager:true,readonly:detail})}).use(i18n).use(Arco).mount('#app');
</script>`;
const server = await createServer({
  server:{host:'127.0.0.1',port:0},logLevel:'error',
  plugins:[{name:'matrix-test',transformIndexHtml:{order:'pre',handler:()=>fixture}}]
});
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(7000);
  const tabs = page.locator('.parameter-tab');
  const popup = page.locator('.comparison-popup');
  const badge = page.locator('.relation');
  const number = page.locator('.arco-input-number input');
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  async function enter(value) {
    await number.fill(value);
    await number.blur();
  }
  async function inspect(trigger,title,active,values) {
    await trigger.hover();
    await popup.waitFor();
    assert.equal(await popup.locator('strong').innerText(),title);
    assert.deepEqual(await popup.locator('.parameter-value').allTextContents(),values);
    assert.equal(await popup.locator('.current-group').innerText(),'当前');
    assert.equal(await popup.locator('.comparison-row').nth(active).getAttribute('aria-current'),'true');
    if (values.length===3) {
      const rich = await popup.evaluate(el=>el.classList.contains('is-rich'));
      assert.deepEqual(await popup.evaluate(el=>[el.offsetWidth,el.offsetHeight]),rich?[400,270]:[296,188]);
    }
    if (process.env.PREVIEW && title==='外廓尺寸 · 长（mm）') await popup.screenshot({path:process.env.PREVIEW});
    await page.mouse.move(0,0);
    await popup.waitFor({state:'hidden'});
  }

  await page.goto(server.resolvedUrls.local[0],{timeout:45000});
  await enter('111');
  assert.equal(await badge.count(),0);
  await tabs.nth(1).click();
  await enter('111');
  assert.equal(await badge.innerText(),'同参数值 1');
  await inspect(badge,'测量值',1,['111','111']);
  await tabs.first().click();
  assert.equal(await badge.innerText(),'同参数值 2');
  await enter('112');
  assert.equal(await badge.innerText(),'有差异');
  await enter('');
  assert.equal(await badge.count(),0);

  await enter('111');
  await page.locator('.add-group').click();
  await page.getByRole('menuitem',{name:'复制参数值 2'}).click();
  assert.equal(await number.inputValue(),'111');
  await enter('116');
  await tabs.nth(1).click();
  assert.equal(await number.inputValue(),'111');
  await page.locator('.add-group').click();
  const menu=page.locator('.parameter-menu:visible');
  assert.deepEqual(await menu.evaluate(el=>[el.offsetWidth,el.offsetHeight]),[260,244]);
  assert.match(await menu.locator('.sources button').nth(1).innerText(),/当前/);
  await menu.getByText('新增空白参数值').click();
  assert.equal(await number.inputValue(),'');
  assert.equal(await tabs.count(),4);
  await page.locator('.parameter-nav-item').last().locator('.parameter-action').click();
  assert.equal(await tabs.count(),3);
  await page.goto(server.resolvedUrls.local[0]+'?many');
  await tabs.nth(3).click();
  assert.equal(await badge.innerText(),'与 10 组相同');
  await badge.hover();
  await popup.waitFor();
  assert.equal(await popup.locator('.comparison-row').count(),3);
  if (process.env.MATRIX_SHOTS) await popup.screenshot({path:'/tmp/hmg-popup.png'});
  assert.match(await popup.locator('.grouped .parameter-name').innerText(),/2、3、5、6、7、8、9、10、11、12/);
  assert.match(await popup.locator('[aria-current=true] .parameter-name').innerText(),/4/);
  const left = (await page.locator('.add-group').boundingBox()).x;
  await tabs.nth(3).press('End');
  await page.locator('.parameter-tab[aria-selected=true]').last().waitFor();
  assert.equal((await page.locator('.add-group').boundingBox()).x,left);
  assert.ok(await page.locator('.parameter-nav-scroll').evaluate(el=>el.scrollLeft>0));
  if (process.env.MATRIX_SHOTS) await page.locator('.vehicle-values').screenshot({path:'/tmp/hmg-many.png'});
  await page.goto(server.resolvedUrls.local[0]+'?editor');
  await page.locator('.w-e-toolbar').waitFor();
  assert.equal(await page.evaluate(()=>window.validate()),false);
  await page.getByText('请输入宽度').waitFor();
  assert.equal(await page.locator('.table-value-field [role=alert]').count(),1);
  if (process.env.MATRIX_SHOTS) await page.locator('.vehicle-values').screenshot({path:'/tmp/hmg-editor.png'});
  await page.locator('.table-value-field input').nth(1).fill('1900');
  assert.equal(await page.evaluate(()=>window.validate()),true);
  await page.locator('.rich-fullscreen').click();
  await page.locator('.matrix-editor:fullscreen').waitFor();
  await page.locator('.rich-fullscreen').click();
  await page.locator('.matrix-editor:fullscreen').waitFor({state:'hidden'});
  await page.goto(server.resolvedUrls.local[0]+'?detail',{timeout:45000});
  await tabs.nth(2).click();
  const fields=page.locator('.table-value-field');
  await inspect(fields.nth(0).locator('.relation'),'外廓尺寸 · 长（mm）',2,['4850','4850','4900']);
  assert.equal(await fields.nth(1).locator('.relation').innerText(),'同参数值 1、2');
  await inspect(fields.nth(2).locator('.relation'),'外廓尺寸 · 高（mm）',2,['1650','1700','1700']);
  await inspect(fields.nth(6).locator('.relation'),'试验条件 · 结果（第2行）',2,['2','3','3']);
  await inspect(page.locator('.comparison.rich .relation'),'销售说明',2,['标准版','豪华版','旗舰版']);
  await page.getByRole('button',{name:'放大图片'}).click();
  await page.locator('.arco-image-preview').first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('Parameter comparisons passed');
} finally {
  await browser.close();
  await server.close();
}
