import type { TaskStatus } from './taskLifecycle';
interface Event { id?: string; action: string; time: string; sourceId?: string; taskCodes: readonly string[] }
interface Execution { id: string; status: TaskStatus; reviewedAt?: string; reviews?: readonly {result:string;time:string}[] }
interface Section { id: string; status: TaskStatus; reviewedAt: string; actual: string }
/** Execution approval makes the owning section ready for its own independent approval. */
export function vehicleSectionState(execution: Execution, section: Section | undefined, history: readonly Event[]) {
  if (section && ['voided','withdrawn'].includes(section.status)) return { status: section.status, reviewedAt: section.reviewedAt, actual: section.actual };
  if (execution.status !== 'completed') return { status: execution.status === 'voided' ? 'voided' as const : 'active' as const, reviewedAt: '', actual: '' };
  const decisions = history.map((event,index)=>({...event,index})).filter(event=>['approve','reject'].includes(event.action));
  const newest = (events: typeof decisions) => [...events].sort((a,b)=>a.time.localeCompare(b.time) || a.index-b.index).at(-1);
  const child = newest(decisions.filter(event=>event.sourceId===execution.id));
  const own = newest(decisions.filter(event=>event.sourceId===section?.id || (!event.sourceId && event.taskCodes.length===1 && event.taskCodes[0]==='vehicle')));
  const childTime = child?.time || execution.reviewedAt || [...(execution.reviews || [])].reverse().find(review=>review.result==='completed')?.time;
  // A missing child-specific event is not proof that the section was independently approved.
  // Keep explicitly authored historical section decisions, not a completion copied from the child.
  const authoredSection = own && !own.sourceId && own.id?.startsWith(`${execution.id.replace(/-vehicle$/, '')}-`) && /^PROJ-\d+-(?:.*-)?approve(?:-|$)/.test(own.id) && (!childTime || own.time>=childTime);
  const separateDecision = own && (authoredSection || (childTime
    ? own.time>childTime || own.time===childTime && (own.sourceId===section?.id || !!child && own.index>child.index)
    : own.sourceId===section?.id));
  if (section && separateDecision && ((section.status==='completed' && own.action==='approve') || (section.status==='rejected' && own.action==='reject'))) {
    return { status: section.status, reviewedAt: section.reviewedAt || own.time, actual: section.status==='completed' ? section.actual || own.time.slice(0,10) : '' };
  }
  return { status: 'reviewing' as const, reviewedAt: '', actual: '' };
}
