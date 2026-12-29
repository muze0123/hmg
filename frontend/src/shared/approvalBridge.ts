import { request } from './api/hmg';
import type { ApprovalFlow, ApprovalNode, ApprovalRound, ApprovalAction } from './approvalFlow';
export type ApprovalForm = 'task-fill-template' | 'document-export-template' | 'certificate-management';
export const approvalBridgeEnabled = import.meta.env.VITE_HMG_WORKFLOW_ENABLED === 'true';
export interface WorkflowNode { id:string;kind:string;name?:string;approval?:'all'|'any';assignment:{mode:'members'|'roles'|'projectRoles'|'field'|'auto';ids?:string[];field?:string};branches?:{nodes:WorkflowNode[]}[] }
export interface WorkflowInstance {
 id:string;revision:number;definitionId:string;definition:{revision?:number;nodes:WorkflowNode[]};initiator:string;status:string;createdAt:string;
 tasks:{id:string;node:WorkflowNode;assignees:string[];originalAssignees?:string[];votes?:string[];status:string;decisions?:{actor:string;action:string;at:string;comment?:string}[];transfers?:{from:string;to:string;at:string;comment?:string}[]}[];
 history:{id:string;nodeId?:string;actor?:string;code:string;at:string;comment?:string}[];
 copies?:{id:string;nodeId:string;recipients:string[];deliveredAt:string;reads:{actor:string;at:string}[]}[];
}
export interface ApprovalReceipt { requestId?:string;approvalRequired:boolean;status:string;instance?:WorkflowInstance|null }
export interface ApprovalBinding { configured:boolean;current:ApprovalReceipt|null;rounds:ApprovalReceipt[] }
const base = (form:ApprovalForm,id:string) => `/approval-flows/${form}/${encodeURIComponent(id)}`;
export const loadApprovalBinding = (form:ApprovalForm,id:string) => request<ApprovalBinding>(base(form,id));
export const submitApprovalBinding = (form:ApprovalForm,id:string,context:unknown,requestId:string) => request<ApprovalBinding>(base(form,id)+'/submit',{requestId,context},'POST');
export const operateApprovalBinding = (form:ApprovalForm,id:string,action:Record<string,unknown>) => request<ApprovalBinding>(base(form,id)+'/actions',action,'POST');
/** Use only runtime instance history and resolved tasks; future unresolved assignees are never invented. */
export function bindingApprovalFlow(binding:ApprovalBinding):ApprovalFlow|null {
 const rounds:ApprovalRound[]=[];
 for (const receipt of binding.rounds) {
  const instance=receipt.instance;if(!instance) continue;
  const walk=(nodes:WorkflowNode[]):WorkflowNode[]=>nodes.flatMap(node=>[node,...(node.branches??[]).flatMap(branch=>walk(branch.nodes))]);
  const definitions=walk(instance.definition.nodes);
  const nodes:ApprovalNode[]=[];
  for(const def of definitions.filter(node=>['execute','review','cc'].includes(node.kind))) {
   const tasks=instance.tasks.filter(task=>task.node.id===def.id);
   const copies=instance.copies?.filter(copy=>copy.nodeId===def.id)??[];
   const relevant=instance.history.filter(event=>event.nodeId===def.id);
   if(!tasks.length&&!copies.length&&!relevant.length&&instance.status!=='running')continue;
   // Unchosen condition branches are not a future path. A future node is shown only from a plain configured sequence.
   if(!tasks.length&&!copies.length&&!relevant.length&&!instance.definition.nodes.some(node=>node.id===def.id))continue;
   for(const [index,task] of (tasks.length?tasks:[undefined]).entries()) {
    const actions:ApprovalAction[]=[];
    const taskEvents=task?.decisions??relevant.filter(event=>['approve','reject','submit'].includes(event.code)).map(event=>({actor:event.actor??'',action:event.code,at:event.at,comment:event.comment}));
    const ids=[...new Set([...(task?.originalAssignees??task?.assignees??(copies.length ? copies.flatMap(copy=>copy.recipients) : def.assignment.mode==='members' ? def.assignment.ids??[] : [])),...(task?.transfers??[]).flatMap(item=>[item.from,item.to])])];
    const automatic=relevant.find(event=>event.code==='autoCompleted');
    if(automatic && !ids.length)ids.push('__automatic__');
    const participants=ids.map(id=>{
     const decision=taskEvents.find(event=>event.actor===id);
     const transfer=task?.transfers?.find(event=>event.from===id);
     const read=copies.flatMap(copy=>copy.reads??[]).find(event=>event.actor===id);
     return {id,name:id,status:automatic?'executed' as const:transfer?'transferred' as const:decision?.action==='reject'?'rejected' as const:decision?def.kind==='execute'?'executed' as const:'approved' as const:task?.status==='completed'?'skipped' as const:'pending' as const,actedAt:automatic?.at??transfer?.at??decision?.at,readAt:read?.at};
    });
    for(const [i,event] of taskEvents.entries())actions.push({id:`${task?.id??def.id}-decision-${i}`,roundId:instance.id,nodeId:def.id,actorId:event.actor,type:event.action==='submit'?'execute':event.action==='reject'?'reject':'approve',time:event.at,opinion:event.comment});
    for(const [i,event] of (task?.transfers??[]).entries())actions.push({id:`${task?.id}-transfer-${i}`,roundId:instance.id,nodeId:def.id,actorId:event.from,type:'transfer',target:{id:event.to,name:event.to},time:event.at,opinion:event.comment});
    const rejected=taskEvents.some(event=>event.action==='reject');
    nodes.push({id:`${def.id}-${index}`,kind:def.kind as ApprovalNode['kind'],name:def.name??'',approval:def.approval??'all',assignment:{...def.assignment,ids:def.assignment.ids??[]},participants,actions,status:automatic?'executed':def.kind==='cc'&&copies.length?'delivered':rejected?'rejected':task?.status==='completed'?def.kind==='execute'?'executed':'approved':task?.status==='pending'?'active':task?.status==='cancelled'?'withdrawn':'notReached'});
   }
  }
  const terminal=[...instance.history].reverse().find(event=>['completed','rejected','withdrawn','cancelled'].includes(event.code));
  rounds.push({id:instance.id,number:rounds.length+1,definitionId:instance.definitionId,definitionRevision:instance.definition.revision,initiator:{id:instance.initiator,name:instance.initiator},submittedAt:instance.createdAt,endedAt:terminal?.at,status:instance.status==='completed'?'approved':instance.status==='rejected'?'rejected':['withdrawn','cancelled'].includes(instance.status)?'withdrawn':'active',nodes});
 }
 return rounds.length?{rounds}:null;
}

export function approvalBindingStatus(binding:ApprovalBinding):'reviewing'|'completed'|'rejected'|'withdrawn'|undefined {
 const status=binding.current?.instance?.status ?? binding.current?.status;
 return status==='running'?'reviewing':status==='completed'?'completed':status==='rejected'?'rejected':['withdrawn','cancelled'].includes(status??'')?'withdrawn':undefined;
}
