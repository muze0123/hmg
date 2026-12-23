/** List and detail pages share business eligibility; details replace view with cancel. */
export type ExecutionAction = 'execute' | 'edit' | 'withdraw' | 'review';
export function executionActions(status: string, options: {
  locked?: boolean; participant: boolean; reviewer: boolean;
  returnedFromReview?: boolean; activeAction?: 'execute' | 'edit';
}): ExecutionAction[] {
  if (options.locked) return [];
  if (status === 'reviewing') return [
    ...(options.participant ? ['withdraw' as const] : []),
    ...(options.reviewer ? ['review' as const] : []),
  ];
  // Editing is the entry for every in-progress row; field ownership is checked by the editor.
  if (status === 'active') return [options.activeAction ?? 'edit'];
  if (!options.participant) return [];
  if (status === 'pending') return ['execute'];
  if (status === 'withdrawn') return [];
  if (['submitting', 'rejected'].includes(status)) return ['edit'];
  return [];
}
