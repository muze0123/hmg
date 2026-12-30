import { projects } from '../modules/projects/data/projects';
import { regulationCatalog } from '../modules/projects/data/regulationCatalog';
import { fixtureEvents, templateRecords, TEMPLATE_STATUS_CODES, TEMPLATE_REGION_COUNTRY_MAP } from '../modules/templates/data/templates';
import { fixtureRegulationTemplateId } from '../modules/templates/data/regulationMatching';
import { libraryRecords, LIBRARY_STATUSES, type LibraryEvent } from '../modules/certificate-library/data/records';
import { tagRecords } from '../modules/tags/data/tags';
import { deliverables, archiveProjects } from '../modules/archive/data/archive';
import { useMessagesStore, MESSAGE_TYPES } from '../modules/messages/store';
import { useTaskCenterStore } from '../modules/task-center/stores/taskCenter';
import { TASK_MODULE_KEYS, type TaskKind, type TaskModuleKey } from '../modules/task-center/data/taskCenter';
import { practiceEnabled, batchSize, practiceName, type PracticeFilters } from './practiceTasks';

const actor = '王建国';
const pad = (n:number) => String(n).padStart(2,'0');
const day = (i:number) => '2026-11-'+pad(i%25+1);
const serial = (rows: {id:string}[], prefix:string) => {
  const ids = new Set(rows.map(row=>row.id));
  let n=rows.length;
  return () => { while (ids.has(prefix+n)) n++; return prefix+n++; };
};
function amount(query:PracticeFilters,count:number, text:string[]) {
  return practiceEnabled && Object.values(query).some(Boolean) && !text.some(key=>query[key]) ? Math.max(0,batchSize-count) : 0;
}
export function fillTemplates(type:string,q:PracticeFilters,count:number) {
  const size = amount(q,count,['search','createdBy','updatedBy']);
  if (!size || q.created && q.updated && q.created>q.updated) return;
  const laws = regulationCatalog.filter(row=>!row.example && (!q.region || row.region===q.region) && (!q.country || row.country===q.country));
  if (!laws.length && type!=='vehicle') return;
  const next = serial(templateRecords.value,'TPL-PRACTICE-');
  for(let i=0;i<size;i++){
    const law=laws[i%laws.length];
    const base=templateRecords.value.find(row=>row.id===(type==='vehicle'?'TPL-1-3':fixtureRegulationTemplateId(type,law!.id)));
    if (!base) continue;
    const id=next(),status=q.status || TEMPLATE_STATUS_CODES[i%5]!;
    const region=q.region || (q.country?Object.keys(TEMPLATE_REGION_COUNTRY_MAP).find(key=>TEMPLATE_REGION_COUNTRY_MAP[key]?.includes(q.country!)):undefined) || base.region;
    const country=q.country || (q.region?TEMPLATE_REGION_COUNTRY_MAP[region]?.[0]:undefined) || base.country;
    const created=q.created || q.updated || day(i),updated=q.updated || created;
    const events=fixtureEvents(status,pad(i%25+1),actor,actor,actor);
    for(const event of events) event.time=(event.time.startsWith('2025-12')?updated:created)+event.time.slice(10);
    templateRecords.value.push({...base,id,name:practiceName(i)+base.name+' '+id.slice(13),status,region,country,created,updated,createdBy:actor,updatedBy:actor,submitter:actor,reviewer:actor,
      history:[],events,baseVersion:'',version:q.version||'V1.0.0',vehicleType:q.vehicleType||base.vehicleType,
      entries:base.entries.map((field,n)=>({...field,id:id+'-field-'+(n+1),fieldIdentifier:field.fieldIdentifier||field.id,columns:field.columns?.slice()}))});
  }
}
// All text in this small local PDF is ASCII, so string offsets match the PDF byte offsets.
function certificateFile(number:string,project:string,law:string) {
  const stream = 'BT /F1 18 Tf 60 755 Td (HMG Certificate '+number+') Tj 0 -40 Td (Project '+project+') Tj 0 -30 Td (Regulation '+law+') Tj ET';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    '<</Length '+stream.length+'>>\nstream\n'+stream+'\nendstream',
  ];
  let pdf='%PDF-1.4\n';
  const offsets = objects.map((object,i)=>{
    const start=pdf.length;
    pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n';
    return String(start).padStart(10,'0')+' 00000 n \n';
  });
  pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.join('')+'trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n'+pdf.length+'\n%%EOF';
  return new File([pdf],number+'.pdf',{type:'application/pdf'});
}
export function fillLibrary(q:PracticeFilters,count:number) {
  const size=amount(q,count,['number','name','taskName','regulation','regulationName','issuer','agency']);
  if(!size || q.issued && q.expires && q.issued>q.expires)return;
  const parents=projects.value.filter(row=>row.status==='completed' && row.regulations?.length && (q.project?row.id===q.project:row.id.startsWith('PROJ-2')));
  if(!parents.length)return;
  const next=serial(libraryRecords.value,'CL-P-');
  for(let i=0;i<size;i++){
    const task=parents[i%parents.length]!,id=next(),number='CERT-'+id.slice(3);
    const law=regulationCatalog.find(row=>row.code===task.regulations![0]);
    if (!law) continue;
    const status=LIBRARY_STATUSES.find(value=>value===q.status) || LIBRARY_STATUSES[i%5]!;
    const issued=q.issued || q.expires || day(i), expires=q.expires || (Number(issued.slice(0,4))+4)+issued.slice(4);
    const events: LibraryEvent[]=[];
    for(const action of ['create','draft','submit','withdraw'] as const){
      if(action==='submit' && status==='submitting' || action==='withdraw' && status!=='withdrawn')break;
      events.push({id:id+'-'+action,action,actor,time:issued+' '+pad(8+events.length)+':00:00'});
    }
    const file=certificateFile(number,task.id,law.code);
    libraryRecords.value.push({id,name:task.model+' 车辆认证证书 '+number,project:task.id,status,submitter:actor,reviewer:actor,events,
      entries:[{regulation:law.code,regulationName:law.name,number,issuer:i%2?'中汽研':'DEKRA',agency:i%2?'TÜV':'SGS',issued,expires,file}],
      history:['completed','rejected'].includes(status)?[{reviewer:actor,approved:status==='completed',opinion:status==='completed'?'资料核对通过':'请核对发证机构',time:issued+' 12:00:00'}]:[]});
  }
}
export function fillTags(q:PracticeFilters,count:number) {
  const size=amount(q,count,['name','description']);
  if(!size || q.date && q.updatedAt && q.date>q.updatedAt)return;
  const next=serial(tagRecords.value,'TAG-P-');
  for(let i=0;i<size;i++){
    const id=next(),date=q.date||q.updatedAt||day(i);
    tagRecords.value.push({id,name:practiceName(i)+'-'+id.slice(6),description:'用于标记'+practiceName(i)+'相关认证资料',date,updatedAt:q.updatedAt||date,
      creator:q.creator||actor,updater:q.updater||actor,color:tagRecords.value[i%6]!.color});
  }
}
export function fillArchive(projectId:string,q:PracticeFilters,count:number) {
  const size=amount(q,count,['name']);
  const project=archiveProjects.find(row=>row.id===projectId);
  if(!size || !project)return;
  const next=serial(deliverables,'FILE-P-');
  for(let i=0;i<size;i++){
    const id=next();
    deliverables.push({projectId,id,owner:q.owner||actor,date:q.date||day(i),name:practiceName(i)+'交付材料-'+id.slice(7)+'.'+['pdf','docx','xlsx','txt'][i%4]});
  }
  project.count=deliverables.filter(row=>row.projectId===projectId).length;
}
export function fillTransfers(kind:TaskKind,module:TaskModuleKey|undefined,operator:string,range:string[],count:number,seedStatus?:string) {
  if(!practiceEnabled || count>=batchSize || !(module || operator || range?.length))return;
  const store=useTaskCenterStore();
  const next=serial(kind==='import'?store.importTasks:store.downloadTasks,kind+'-P-');
  for(let i=0;i<batchSize-count;i++){
    const time=(range?.[0] || day(i))+' 08:'+pad(i)+':00';
    const fileStamp=time.replace(/\D/g,'');
    const row={id:next(),module:module||'templates',time,operator:operator||['王建国','赵磊','李伟'][i%3]!,progress:seedStatus==='processing'?i:100};
    if(kind==='import'){
      const status=seedStatus==='fail'||seedStatus==='partial_fail'||seedStatus==='processing'?seedStatus:'success';
      const fail=status==='fail'?20:status==='partial_fail'?2:0;
      store.importTasks.push({...row,fileStamp:fileStamp.slice(0,8),status,total:20,ok:status==='processing'?0:20-fail,fail});
    } else store.downloadTasks.push({...row,fileStamp,status:seedStatus==='fail'||seedStatus==='processing'?seedStatus:'success',expired:seedStatus==='expired'});
  }
}
export function fillNotifications(type:string,dates:string[],unread:boolean,count:number) {
  if(!practiceEnabled || count>=batchSize)return;
  const records=useMessagesStore().records;
  const next=serial(records,'MSG-P-');
  for(let i=0;i<batchSize-count;i++) records.push({id:next(),announcement:false,read:!unread,type:MESSAGE_TYPES.find(code=>code===type)||MESSAGE_TYPES[i%3]!,time:(dates?.[0]||day(i))+' 09:'+pad(i)+':00'});
}
export function seedPracticeCatalog() {
  for (const type of ['vehicle','technical','testing','report','certificate']) for(const status of TEMPLATE_STATUS_CODES) fillTemplates(type,{status},0);
  for(const status of LIBRARY_STATUSES) fillLibrary({status},0);
  fillTags({creator:actor},0);
  for(const type of MESSAGE_TYPES) for(const unread of [true,false]) fillNotifications(type,[],unread,0);
  const records=useMessagesStore().records;
  for(const kind of ['notice','release']) for(const read of [true,false]){
    const examples=records.filter(row=>row.kind===kind && !row.id.startsWith('ANN-P-'));
    if(examples.length)for(let i=0;i<batchSize;i++)records.push({...examples[i%examples.length]!,id:'ANN-P-'+records.length,read,time:day(i)+' 10:'+pad(i)+':00'});
  }
  for(const module of TASK_MODULE_KEYS){
    for(const status of ['processing','success','fail','expired'])fillTransfers('download',module,'',[],0,status);
    if(module==='certificateLibrary'||module==='templates')for(const status of ['processing','success','partial_fail','fail'])fillTransfers('import',module,'',[],0,status);
  }
}
