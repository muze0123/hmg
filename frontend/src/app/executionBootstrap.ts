import { syncConfiguredVehicles } from '../modules/vehicle/data/execution';
import { syncTechnicalSections } from '../modules/technical/data/technical';
import { syncExecutionSections } from '../modules/task-execution/data/workspace';
import { projects } from '../modules/projects/data/projects';
import { items } from '../modules/sections/data/items';
import { certificates } from '../modules/certificates/data/certificates';
import { registerExecutionState } from '../shared/executionDependencies';

registerExecutionState('projects', { read: () => projects.value, restore: value => { projects.value = value as typeof projects.value; } });
registerExecutionState('sections', { read: () => items, restore: value => { items.splice(0, items.length, ...value as typeof items); } });
registerExecutionState('certificates', { read: () => certificates.value, restore: value => { certificates.value = value as typeof certificates.value; } });
// All providers must be present even when the first page opened is technical materials.
syncConfiguredVehicles();
syncTechnicalSections();
for (const module of ['testing', 'reports', 'certificates'] as const) syncExecutionSections(module);
