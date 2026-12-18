import type { TemplateRecord } from './templates';
export function templateRegulation(template: TemplateRecord, records: readonly TemplateRecord[]): string {
  if (!['testing', 'report', 'certificate'].includes(template.type)) return template.regulation;
  return template.referenceSnapshots?.refTechnical?.regulation ?? records.find(row => row.id === template.refTechnical && row.type === 'technical')?.regulation ?? '';
}
/** Single selection per law; multiple eligible templates may share the same regulation. */
export function matchingRegulationTemplates(records: readonly TemplateRecord[], type: string, law: string): TemplateRecord[] {
  return records.filter(row => row.type === type && row.status === 'completed' && !row.disabled && row.entries.length > 0 && templateRegulation(row, records) === law
    && (!['testing', 'report', 'certificate'].includes(type) || records.some(source => source.id === row.refTechnical && source.type === 'technical' && source.status === 'completed' && !source.disabled)));
}
export function fixtureRegulationTemplateId(type: string, law: string, variant = 1) {
  return `TASK-LAW-${encodeURIComponent(law)}-${type}-${variant}`;
}
