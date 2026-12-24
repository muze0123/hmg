/** Authored execution examples, kept separate from the read-only OpenData snapshot. */
export const REPORT_MERGE_EXAMPLE_PROJECT = 'PROJ-0083';
export const REPORT_MERGE_EXAMPLE_LAWS = ['001', '002', '003'].map(number => ({
  id: `LAW-DEMO-REPORT-${number}`, code: `DEMO-RPT-${number}`,
  name: `报告合并示例法规${number}`, region: 'asia', country: 'china',
  version: 'V1.0.0', status: 'completed', number,
}));
