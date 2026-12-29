import test from 'node:test';
import assert from 'node:assert/strict';
import {regulationChoices, regulationsForCountry, regulationCatalog, REGULATION_COUNTRIES, MAX_TASK_REGULATIONS, validRegulationScope, fixtureRegulationScope} from '../src/modules/projects/data/regulationCatalog.ts';
import {matchingRegulationTemplates, templateRegulation} from '../src/modules/templates/data/regulationMatching.ts';
test('country applicability uses the OpenData ID/code relation and includes EU',()=>{
 assert.ok(regulationCatalog.every(row=>row.platformId.startsWith('LAW-')&&row.version));
 assert.ok(REGULATION_COUNTRIES.europe.includes('eu'));
 const cn=regulationCatalog.find(row=>row.country==='china');assert.ok(cn);
 assert.equal(validRegulationScope('asia','china',[cn.id]),true);
 assert.equal(validRegulationScope('europe','germany',[cn.id]),false);
 assert.equal(validRegulationScope('asia','china',[cn.id,cn.id]),false);
 assert.equal(validRegulationScope('asia','china',[]),false);
 assert.equal(MAX_TASK_REGULATIONS,200);
 assert.equal(validRegulationScope('asia','china',Array.from({length:201},()=>cn.id)),false);
});
test('every rebuilt fixture scope is valid platform data',()=>{
 for(const id of ['PROJ-0003','PROJ-0004','PROJ-0005','PROJ-0010']){
  const s=fixtureRegulationScope(id);assert.ok(validRegulationScope(s.regulationRegion,s.regulationCountry,s.regulations));
 }
});
test('multiple templates can match one law; derived law follows technical reference only',()=>{
 const records=[{id:'tech1',type:'technical',regulation:'A',status:'completed',entries:[{}]},
 {id:'tech2',type:'technical',regulation:'A',status:'completed',entries:[{}]},
 {id:'draft',type:'technical',regulation:'A',status:'reviewing',entries:[{}]},
 {id:'other',type:'technical',regulation:'B',status:'completed',entries:[{}]},
 {id:'report',type:'report',regulation:'WRONG',refTechnical:'tech1',status:'completed',entries:[{}]},
 {id:'broken',type:'report',regulation:'A',refTechnical:'absent',status:'completed',entries:[{}]}];
 assert.deepEqual(matchingRegulationTemplates(records,'technical','A').map(r=>r.id),['tech1','tech2']);
 assert.equal(templateRegulation(records[4],records),'A');
 assert.deepEqual(matchingRegulationTemplates(records,'report','A').map(r=>r.id),['report']);
 assert.equal(templateRegulation(records[5],records),'');
});
test('template options display names and store the exact task code for each country', () => {
  assert.equal(new Set(regulationChoices.map(choice => choice.value)).size, regulationCatalog.length);
  for (const {code, name, country, region} of regulationCatalog) {
    const choice = regulationChoices.find(item => item.value === code);
    assert.equal(choice?.label, `${code} · ${name}`);
    const rows = regulationsForCountry(country);
    assert.ok(rows.every(row => row.country === country));
    assert.ok(rows.some(row => row.id === choice.value && row.label === choice.label));
    assert.ok(validRegulationScope(region, country, [choice.value]));
  }
});
