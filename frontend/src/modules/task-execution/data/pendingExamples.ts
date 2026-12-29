/** Deterministic task examples: twenty pending executions per module, each with its own parent. */
const modules = [
  { module: 'vehicle', type: 'vehicle', name: '车型配置' },
  { module: 'technical', type: 'technical', name: '技术资料' },
  { module: 'testing', type: 'test', name: '测试记录' },
  { module: 'reports', type: 'report', name: '报告' },
  { module: 'certificates', type: 'certificate', name: '证书' },
] as const;
export const PENDING_EXECUTION_EXAMPLES = modules.flatMap((definition, group) => Array.from({ length: 20 }, (_, index) => ({
  ...definition,
  project: `PROJ-${9500 + group * 20 + index}`,
  name: `${definition.name}任务${String(index + 1).padStart(2, '0')}`,
})));
export function pendingExampleTypes(type: typeof modules[number]['type']) {
  const chain = ['vehicle', 'technical', 'test', 'report', 'certificate'] as const;
  return chain.slice(0, chain.indexOf(type) + 1);
}
export function isPendingVehicleExample(project: string) {
  return PENDING_EXECUTION_EXAMPLES.some(example => example.project === project && example.module === 'vehicle');
}
/** Dedicated certificate schema for these examples: source scope plus a locally filled description. */
export function pendingCertificateTemplateId(law: string) { return `TASK-LAW-${encodeURIComponent(law)}-certificate-pending`; }
