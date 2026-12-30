import { executionActions } from '../../../shared/detailActions';
import { MOCK_CURRENT_USER } from '../../projects/data/projects';
import { childLocked } from '../../projects/data/suspension';
import type { Item } from './items';
export function isCurrentSectionPerson(person: string) {
  return person === MOCK_CURRENT_USER.accountId || person === MOCK_CURRENT_USER.name;
}
export function sectionActions(row: Item) {
  return executionActions(row.status, {
    locked: childLocked(row.project, row.status),
    // Preserve the list's existing configuration permissions outside the review phase.
    participant: row.status !== 'reviewing' || isCurrentSectionPerson(row.executor),
    reviewer: isCurrentSectionPerson(row.reviewer),
    activeAction: 'edit',
  });
}
