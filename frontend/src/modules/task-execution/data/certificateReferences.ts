import { dependencySources, type DependencyRecord } from '../../../shared/executionDependencies';
import { richHasContent } from '../utils/richText';

export function certificateReferenceValues(task: DependencyRecord) {
  const completed = (field: 'refTechnical' | 'refReport') => {
    const sources = dependencySources(task, field);
    return sources.length === 1 && sources[0]?.status === 'completed' ? sources[0] : undefined;
  };
  const technical = completed('refTechnical');
  const report = completed('refReport');
  return (task.templateSnapshot?.entries || []).flatMap(field => {
    if (!field.technical && !field.report) return [];
    const source = field.technical ? technical : report;
    const sourceField = source?.entries.find(entry => entry.id === (field.technical || field.report));
    const compatible = !(field.technical && field.report) && field.format !== 'ordered'
      && sourceField?.format === field.format
      && (field.format !== 'table' || JSON.stringify(field.columns) === JSON.stringify(sourceField.columns));
    const values = (task.rowIds || []).map((_, index) => compatible ? sourceField?.values[index] ?? '' : '');
    const complete = !!compatible && values.length > 0 && values.every(value => {
      if (field.format === 'rich') return richHasContent(value);
      if (field.format === 'table') return value.split('\n').every(row => {
        const cells = row.split('\t');
        return cells.length === field.columns?.length && cells.every(cell => cell.trim());
      });
      return !!value.trim() && (field.format !== 'number' || Number.isFinite(Number(value)));
    });
    return [{ id: field.id, name: field.name, sourceId: compatible ? source?.id : undefined, values, complete }];
  });
}

export function applyCertificateReferences(task: DependencyRecord, references = certificateReferenceValues(task)) {
  for (const reference of references) {
    const entry = task.entries.find(item => item.id === reference.id);
    if (!entry || !reference.sourceId) continue;
    entry.referenceTaskId = reference.sourceId;
    entry.values = [...reference.values];
  }
}
