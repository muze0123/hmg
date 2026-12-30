import { projects, MOCK_CURRENT_USER, PRIORITY_CODES, type Project, type TaskHistoryEvent } from '../modules/projects/data/projects';
import { regulationCatalog } from '../modules/projects/data/regulationCatalog';
import { items, type Item } from '../modules/sections/data/items';
import { templateRecords } from '../modules/templates/data/templates';
import { fixtureRegulationTemplateId } from '../modules/templates/data/regulationMatching';
import { pendingCertificateTemplateId } from '../modules/task-execution/data/pendingExamples';
import { vehicleRecords, type Vehicle } from '../modules/vehicle/data/vehicle';
import { ensureCollaboration } from '../modules/vehicle/data/collaboration';
import { children, ensureSections, refreshProjections } from '../modules/task-execution/data/sectionExecution';
import { archiveProjects, deliverables } from '../modules/archive/data/archive';
import { TASK_STATUSES, type TaskStatus } from '../shared/taskLifecycle';
import { snapshotReferences } from '../shared/executionDependencies';

export type PracticeFilters = Partial<Record<string, string>>;
const codes = ['vehicle','technical','testing','report','certificate'] as const;
const documents = ['相关项边界说明','安全需求规格','测试用例集','架构评审纪要','风险评估报告','测试补充记录','合规检查清单','交付验收纪要','交付物清单','归档记录'];
const formats = ['pdf','docx','xlsx','txt','json'];
const labels = ['车型配置','技术资料','测试记录','认证报告','车辆证书'];
const modules = ['technical','testing','reports','certificates'] as const;
const actor = '王建国';
const account = (value: string) => ({王建国:'demo-wang',张三:'section-executor',李四:'section-reviewer'} as Record<string,string>)[value] || value;
const person = (value: string) => ({'demo-wang':actor,'section-executor':'张三','section-reviewer':'李四'} as Record<string,string>)[value] || value.replace(/^local-/, '');
export const batchSize = 50;
const titles = ['平台准入','年度一致性核查','量产变更','型式认证','配置复核','出口认证','安全验证','产品扩展','新车准入','配置变更'];
export function practiceName(i: number) { return titles[i % titles.length] + String(i + 1).padStart(2,'0'); }

type Level = 'main' | 'section' | 'child';
type Code = typeof codes[number];
function createBatch() {
  const taken = new Set(projects.value.map(task => task.id));
  let number = 20000;
  const versions = new Map(templateRecords.value.map(row => [row.id, row]));
  const snapshots = new Map<string, ReturnType<typeof snapshotReferences>>();
  const vehicles = [...new Map(projects.value.filter(task => task.brand && task.model && task.series)
    .map(row => [[row.brand,row.series,row.model].join('/'),row])).values()];
  const available = regulationCatalog.filter(law => codes.slice(1).every(code => versions.get(fixtureRegulationTemplateId(code,law.id))?.status==='completed'));
  const defaultLaws = available.filter(row => ['GB-2024-001','EU-2023-011'].includes(row.id));
  function pinned(id: string) {
    if (!snapshots.has(id)) snapshots.set(id, snapshotReferences(versions.get(id)!, templateRecords.value));
    return snapshots.get(id)!;
  }
  return (level: Level, status: TaskStatus, target?: Code, query: PracticeFilters = {}, amount = batchSize, tab = 'all') => {
    const matches = vehicles.filter(row => (!query.brand || row.brand === query.brand) && (!query.series || row.series === query.series) && (!query.model || row.model === query.model));
    const laws = defaultLaws;
    const current = MOCK_CURRENT_USER.name;
    if (!matches.length || !laws.length) return 0;
    const last = target ? codes.indexOf(target) : 4;
    const issued = !(level === 'main' && ['pending','submitting'].includes(status));
    const mainStatus = level === 'main' ? status : 'active';

    for (let i=0; i<amount; i++) {
      while (taken.has('PROJ-' + number)) number++;
      const id = 'PROJ-' + number++;
      const law = laws[i % laws.length]!;
      const {brand, series, model} = matches[i % Math.min(matches.length, 8)]!;
      const vehicle = { brand, series, model };
      const day = '2026-11-' + String(1 + i % 25).padStart(2,'0');
      const deadline = query.end || query.deadline;
      const created = query.createdAt || query.executedAt || query.reviewedAt || query.actual || query.actualEnd || query.updatedAt || (deadline && deadline<day?deadline:day);
      const executed = query.executedAt || created;
      const reviewed = query.reviewedAt || query.actual || query.actualEnd || query.updatedAt || executed;
      const end = deadline || (reviewed > '2026-12-31' ? reviewed : '2026-12-31');
      const name = (model + ' ' + labels[last] + practiceName(i)) + ' ' + id.slice(5);
      const owner = query.owner || current;
      const approver = query.approver || current;
      const priority = PRIORITY_CODES.find(p => p === query.priority) || PRIORITY_CODES[i%4]!;
      const user = person(query.executor || (level === 'child' && query.owner) || current);
      const reviewer = person(query.reviewer || current);
      const chain = codes.slice(0,last+1);
      const sectionState = (index:number): TaskStatus => {
        if (!issued) return 'pending';
        if (mainStatus==='voided' || mainStatus==='withdrawn') return mainStatus;
        if (target && index < last) return 'completed';
        return level==='section' ? status : level==='child' && status!=='completed' ? 'active' : 'completed';
      };
      const vehicleTemplate = pinned(fixtureRegulationTemplateId('technical',law.id)).refVehicle || 'TPL-1-3';
      const subTasks = chain.map((code,index) => ({ code, target:end, executor:user, reviewer, status:sectionState(index), template:code==='vehicle'?vehicleTemplate:'' }));
      const history: TaskHistoryEvent[] = [];
      function event(action: TaskHistoryEvent['action'], date:string, hour:number, by:string, code?:string, sourceId?:string) {
        const row: TaskHistoryEvent = { id:id+'-event-'+history.length, action, time:date+' '+String(hour).padStart(2,'0')+':00:00', actor:by, taskCodes:code?[code]:[],sourceId,taskName:name };
        history.push(row);
        return row;
      }
      const task: Project = { id,name,type:'standalone',status:mainStatus,priority,owner,reviewer:approver,creator:query.creator||current,updater:query.updater||owner,
        ...vehicle,createdAt:created+' 08:00:00',updatedAt:(query.updatedAt||reviewed)+' 20:00:00',deadline:end,actualEnd:mainStatus==='completed'?reviewed:'',
        ccUsers:tab==='cc' || i%3===0?[current]:[],handledBy:issued || tab==='handled'?[current]:[],
        description:name+'，核对车辆配置、适用法规及对应技术资料。',subTasks,history };
      const scope = { regulationRegion:law.region,regulationCountry:law.country,regulations:[law.id] };
      event('create',created,8,task.creator);
      if (!issued) {
        if (status==='submitting') {
          task.executionDraft = {...vehicle,...scope,tasks:subTasks.map(row => ({...row,enabled:true}))};
          event('draft',executed,9,owner);
        }
        projects.value.push(task);
        continue;
      }
      Object.assign(task,scope,{regulationReferences:[{id:law.platformId,code:law.code,name:law.name,version:law.version,region:law.region,country:law.country}]});
      Object.assign(event('execute',created,9,owner),{taskConfigs:subTasks,vehicle,regulations:{region:law.region,country:law.country,laws:[law.id]}});
      const byCode = new Map<string,Vehicle>();
      for (const [index,code] of chain.entries()) {
        const state = sectionState(index);
        const configured = !['pending','submitting'].includes(state);
        const childStatus: TaskStatus = level==='child' && (!target || index===last) ? status :
          state==='withdrawn' || state==='voided' ? state : state==='active'?'pending':configured?'completed':'pending';
        const sid=id+'-'+code+'-section', entryId=sid+'-entry-1';
        const key = code==='vehicle'?vehicleTemplate:code==='certificate' && versions.has(pendingCertificateTemplateId(law.id))?pendingCertificateTemplateId(law.id):fixtureRegulationTemplateId(code,law.id);
        const template = pinned(key);
        const section: Item = { id:sid,project:id,name,priority,type:code==='testing'?'test':code,status:state,law:index?law.id:'',
          start:created,end,actual:state==='completed'?reviewed:'',creator:account(owner),executor:query.executor || account(user),reviewer:level==='section' && query.reviewer || account(reviewer),
          createdAt:created+' 09:00:00',executedAt:configured?executed+' 10:00:00':'',reviewedAt:['completed','rejected'].includes(state)?reviewed+' 17:00:00':'',
          handledBy:tab==='handled'?[account(current)]:configured?[account(user)]:[],ccUsers:tab==='cc' || i%3===0?[account(current)]:[],executionSubmitted:configured,
          entries:index?[{id:entryId,law:law.id,template:state==='pending'?'':key,approval:childStatus==='completed'?'completed':childStatus==='rejected'?'rejected':'pending',externalReview:undefined}]:[],
          tagOwners:state==='pending'?{}:Object.fromEntries(template.entries.filter(field=>field.tag).map(field=>[field.tag!,user])) };
        if (code==='technical' && state!=='pending') Object.assign(section,{externalReviewConfigured:true,externalReview:i%2===0,externalReviewEmail:i%2===0?'review-'+id.slice(5)+'@example.com':''});
        items.push(section);
        event('create',created,9,owner,code,sid);
        if (state==='submitting') event('draft',executed,10,user,code,sid);
        if (configured) event('execute',executed,10,user,code,sid);
        if (!configured && index) continue;
        const childId = index ? id+'-'+code : id+'-vehicle';
        const decided = ['completed','rejected'].includes(childStatus);
        const submitted = decided || childStatus==='reviewing';
        const record = {
          practice:true,id:childId,project:id,projectId:id,name,priority,status:childStatus,regulation:law.id,owner:user,executor:user,reviewer,
          sectionItemId:sid,sectionEntryId:entryId,sectionExecutionSubmitted:configured,sectionDraft:state==='submitting',sectionExecutedAt:section.executedAt,
          ready:true,...vehicle,start:executed,end,actual:childStatus==='completed'?reviewed:'',region:template.region,country:template.country,type:template.vehicleType,
          template:key,templateSnapshot:template,version:template.version,createdAt:created+' 10:00:00',executedAt:submitted?executed+' 12:00:00':'',reviewedAt:decided?reviewed+' 14:00:00':'',
          note:'',attachment:'',value:'',opinion:'',hasSavedParameters:childStatus!=='pending',rowIds:['shared-value'],
          entries:template.entries.map((field,n) => {
            const ref = (['vehicle','technical','testing','report'] as const).find(kind=>field[kind]);
            const source = ref && byCode.get(ref);
            const linked = source && ref && source.entries.find(entry => entry.id===field[ref]);
            const text = field.format==='ordered'?'1':field.format==='number'?String(1750+i):field.format==='rich'?'<p>'+model+' 量产配置核查记录</p>':
              field.format==='table'?(field.name==='外廓尺寸'?'长\t4850\n宽\t1900\n高\t1680':(field.columns||[]).map((_,j)=>j?'符合要求':'样车'+(i+1)).join('\t')):model+' '+practiceName(i);
            const blank = childStatus==='pending' || childStatus==='active' && n===template.entries.length-1;
            return {...field,tag:field.tag||'__unclassified',partId:!blank && field.partsCertificate==='yes'?'PN-DCU-A01':undefined,
              values:linked?[...linked.values]:[blank?'':text],referenceTaskId:source?.id};
          }),
        } satisfies Vehicle & Record<string,unknown>;
        const row: Vehicle = record;
        ensureCollaboration(row);
        for (const group of row.assignments || []) {
          group.owner=state==='pending'?'':user;
          if (['active','submitting'].includes(childStatus)) group.status='filling';
        }
        if (configured) event('create',executed,11,user,code,childId);
        if (childStatus==='active' || childStatus==='submitting') event('draft',executed,12,user,code,childId);
        if (submitted) event('review',executed,12,user,code,childId);
        if (decided) {
          const opinion=childStatus==='completed'?'参数核对通过':'请核对配置参数后重新提交';
          event(childStatus==='completed'?'approve':'reject',reviewed,14,reviewer,code,childId).comment=opinion;
          row.reviews=[{actor:reviewer,result:childStatus,time:record.reviewedAt,opinion}];
        }
        if (['reviewing','completed','rejected'].includes(state)) event('review',reviewed,15,user,code,sid);
        if (section.reviewedAt) event(state==='completed'?'approve':'reject',reviewed,17,reviewer,code,sid);
        byCode.set(code,row);
        if (!index) vehicleRecords.value.push(row);
        else children(modules[index-1]!).push(record);
      }
      if (['reviewing','completed','rejected'].includes(mainStatus)) event('review',reviewed,18,owner);
      if (mainStatus==='reviewing') task.sectionApprovalReady=true;
      if (mainStatus==='completed') {
        event('approve',reviewed,19,approver);
        const completion=event('complete',reviewed,20,approver);
        archiveProjects.push({id,name,count:batchSize});
        for(let n=0;n<batchSize;n++) {
          const manifest=n===batchSize-1;
          const topic=labels[Math.floor(n/documents.length)]+'_'+documents[n%documents.length];
          const ext=formats[n%formats.length];
          deliverables.push({id:manifest?'archive-'+id+'-'+completion.id:id+'-file-'+n,projectId:id,
            owner:manifest?owner:[owner,reviewer,'张三','李四','王五'][n%5]!,date:reviewed,
            name:manifest?name+'_审批与填写归档.json':topic+'_'+id+'.'+ext,content:manifest?JSON.stringify(task):undefined});
        }
      }
      if (mainStatus==='rejected') event('reject',reviewed,19,approver).comment='请核对法规范围后重新提交';
      if (mainStatus==='voided') event('void',reviewed,19,approver);
      if (mainStatus==='withdrawn') {
        const withdrawal=event('withdraw',reviewed,19,owner);
        task.withdrawal=withdrawal.withdrawal={source:'opendata',scope:'task',actor:owner,time:withdrawal.time,reason:'platformRecall',round:1};
      }
      projects.value.push(task);
    }
    return amount;
  };
}
function projectFields() {
  for (const module of modules) { ensureSections(module); refreshProjections(module); }
}
export function seedPracticeTasks() {
  const batch=createBatch();
  for (const status of TASK_STATUSES) if (status!=='active') batch('main',status);
  for (const state of ['pending','submitting','reviewing','rejected'] as const) batch('section',state);
  for (const state of ['pending','active'] as const) batch('child',state);
  for (const code of codes) for (const state of ['submitting','reviewing','rejected'] as const) batch('child',state,code);
  projectFields();
}

export const practiceEnabled = import.meta.env.VITE_HMG_API_ENABLED !== 'true' && import.meta.env.VITE_HMG_WORKFLOW_ENABLED !== 'true';
// Free text and unique identifiers are lookup-only. Never turn a typing error into a task.
export function completeTaskQuery(level: Level, query: PracticeFilters, count: number, tab = 'all', module?: string, grouped = false) {
  if (!practiceEnabled || count >= batchSize || query.id || query.project || query.name || query.law || query.regulation || !Object.values(query).some(Boolean)) return;
  const type = module || query.type;
  const code = codes.find(code => code === (type==='test'?'testing':type==='reports'?'report':type==='certificates'?'certificate':type));
  const date = query.actual || query.actualEnd;
  const fallback = date || tab==='handled' || query.reviewedAt || (query.executedAt && level==='child')
    ? 'completed' : tab==='pending' ? 'pending' : 'active';
  const status = TASK_STATUSES.find(s => s===query.status) || fallback;
  if (date && (status !== 'completed' || query.reviewedAt && query.reviewedAt !== date)) return;
  if (query.reviewedAt && !['completed','rejected'].includes(status) && !(grouped && status==='active')) return;
  if (query.executedAt && ['pending','submitting'].includes(status) && level!=='child') return;
  if (query.executedAt && level==='child' && ['pending','active','submitting','withdrawn','voided'].includes(status) && !grouped) return;
  if (grouped && query.executedAt && status==='pending') return;
  const dates = [query.createdAt, query.executedAt, query.reviewedAt || date, query.updatedAt].filter(Boolean) as string[];
  if (dates.some((value,i) => i && value < dates[i-1]!)) return;
  const deadline=query.end || query.deadline;
  if (deadline && query.createdAt && query.createdAt>deadline) return;
  if (tab==='cc' && level==='child' || tab==='handled' && level==='child' && !['completed','voided','withdrawn'].includes(status)) return;
  if (tab==='pending' && !['pending','submitting','reviewing','rejected'].includes(status) && !grouped) return;
  if (tab==='pending' && ['completed','withdrawn','voided'].includes(status)) return;
  const actor = MOCK_CURRENT_USER.name;
  const owner = person(query.executor || query.owner || actor);
  const reviewer = person(query.reviewer || query.approver || actor);
  if (tab==='pending' && (status==='reviewing'?reviewer:owner)!==actor) return;
  if (tab==='participated' && owner!==actor && reviewer!==actor) return;
  if (tab==='created' && (level==='child'?owner:query.creator || actor)!==actor) return;
  const parentTerminal = level!=='main' && ['withdrawn','voided'].includes(status);
  // Parent closure cascades. An active parent needs a non-terminal section.
  const stage = parentTerminal ? 'main' : level==='main' && status==='active' ? 'child' : level;
  const target = code || (level==='section'?'vehicle':undefined);
  if (tab==='pending' && level==='section' && (status==='reviewing'?query.reviewer:query.executor) && (status==='reviewing'?query.reviewer:query.executor)!==account(actor)) return;
  if (tab==='handled' && level==='child' && status==='withdrawn' && !grouped && module!=='vehicle') return;
  // In the grouped view a law awaiting a decision still counts as an active section.
  const childState = grouped && status==='active' && (query.reviewedAt || query.executedAt)
    ? (query.reviewedAt?'rejected':'reviewing') : status;
  const created = createBatch()(stage,childState,target,query,batchSize-count,tab);
  if (created) projectFields();
}
