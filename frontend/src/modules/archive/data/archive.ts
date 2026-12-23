import { reactive } from 'vue';
export interface ArchiveProject { id: string; name: string; count: number }
export interface Deliverable { id: string; projectId: string; name: string; date: string; owner: string; content?: string }
/** 项目定义只保留身份字段；交付物数量由 deliverables 派生，避免手写 count 与真实记录集不同步。 */
const projectDefinitions = [
  { id: 'P-2026-018', name: '某车型网络安全项目', sampleCount: 12 },
  { id: 'P-2026-014', name: '某新能源平台预研', sampleCount: 8 },
  { id: 'P-2025-102', name: '某出口车型合规', sampleCount: 15 },
  { id: 'P-2026-030', name: 'VW 平台测试', sampleCount: 5 },
  { id: 'P-2025-088', name: '某车型改款', sampleCount: 3 },
  { id: 'P-2025-066', name: '文档管理试点', sampleCount: 9 },
  { id: 'P-2026-021', name: 'AION Y 网安专项', sampleCount: 11 },
  { id: 'P-2025-110', name: '出口欧盟合规包', sampleCount: 7 },
];
const samples = [
 ['相关项边界说明.pdf', '2026-04-20', '陈晨'],
 ['威胁分析报告.docx', '2026-04-22', '林浩'],
 ['安全需求规格.pdf', '2026-05-02', '陈晨'],
 ['交付物清单.txt', '2026-05-10', '陈晨'],
 ['架构评审纪要.pdf', '2026-05-18', '刘洋'],
 ['测试用例集.xlsx', '2026-06-01', '孙伟'],
 ['漏洞闭环报告.pdf', '2026-06-12', '林浩'],
 ['交付验收纪要.pdf', '2026-06-28', '周凯'],
 ['安全计划.pdf', '2026-04-18', '陈晨'],
 ['风险评估报告.pdf', '2026-05-20', '林浩'],
 ['合规检查清单.xlsx', '2026-06-20', '刘洋'],
 ['归档记录.json', '2026-06-30', '周凯'],
 ['测试补充记录.pdf', '2026-06-21', '孙伟'],
 ['评审补充记录.pdf', '2026-06-22', '刘洋'],
 ['验收补充记录.pdf', '2026-06-29', '周凯'],
];
export const deliverables = reactive<Deliverable[]>(projectDefinitions.flatMap(project =>
  samples.slice(0, project.sampleCount).map((row, index) => ({
    id: `${project.id}-${index}`, projectId: project.id, name: row[0]!, date: row[1]!, owner: row[2]!,
  })),
));
export const archiveProjects = reactive<ArchiveProject[]>(projectDefinitions.map(project => ({
  id: project.id,
  name: project.name,
  count: deliverables.filter(row => row.projectId === project.id).length,
})));
