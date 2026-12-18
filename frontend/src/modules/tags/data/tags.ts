import { ref } from 'vue';
import { MOCK_CURRENT_USER } from '../../projects/data/projects';
import { FALLBACK_TAG_COLORS } from './tagColorHistory';

/* 2026-12-16 用户裁决：标签颜色改为调色板任意取色，数据层存 6 位 HEX（如 #1E3DF5）。
 * 旧 6 色码 → HEX 的迁移映射仅用于读取历史 localStorage 记录与存量 mock，不再约束新值。
 * 旧 6 色 HEX 集中定义在 tagColorHistory.ts 的 FALLBACK_TAG_COLORS（seed 与调色板历史回退共用，单一来源）。 */
export const LEGACY_COLOR_TO_HEX: Record<string, string> = {
  blue: '#1E3DF5', green: '#22A83C', orange: '#F85B1A', red: '#EC1240', purple: '#6D22E6', teal: '#22B2B5',
};
const HEX_COLOR_RE = /^#[\da-f]{6}$/i;
/** 归一化为 6 位 HEX（大写）；非法或旧色码回退 null，由调用方决定默认色。 */
export function normalizeTagColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (HEX_COLOR_RE.test(value)) return value.toUpperCase();
  if (LEGACY_COLOR_TO_HEX[value]) return LEGACY_COLOR_TO_HEX[value].toUpperCase();
  return null;
}
export const DEFAULT_TAG_COLOR = '#1E3DF5';
/** Local account options until a tenant-scoped personnel-directory API is supplied.
 * 2026-12-16 用户裁决：标签管理移除「负责人」字段；此清单仅供车辆协作填写指派解析姓名。 */
export const TAG_OWNER_OPTIONS: readonly { accountId: string; name: string }[] = [
  { accountId: MOCK_CURRENT_USER.accountId, name: MOCK_CURRENT_USER.name },
  { accountId: 'tag-user-lisy', name: '李思远' },
  { accountId: 'tag-user-zhangm', name: '张明' },
  { accountId: 'tag-user-zhangs', name: '张三' },
  { accountId: 'tag-user-lis', name: '李四' },
  { accountId: 'tag-user-wangw', name: '王五' },
];
export function tagOwnerName(accountId: string): string {
  return TAG_OWNER_OPTIONS.find(owner => owner.accountId === accountId)?.name || accountId || '—';
}
const STORAGE_KEY = 'hmg-tags-v1';

export interface Tag {
  id: string;
  name: string;
  description: string;
  /** 标签颜色：6 位 HEX（2026-12-16 起由调色板自由选取，兼容旧 6 色码记录）。 */
  color: string;
  creator: string;
  date: string;
  updater?: string;
  updatedAt?: string;
}

const TAG_NAMES = [
  '数据合规', '高风险项', '需复核', '已归档', '跨境传输', '敏感个人信息',
  '车联网数据', '型式试验', '法规变更', '内部评审', '待补充材料', '软件升级',
  '外部审核', '整改跟踪', '试验记录', '证书有效', '临时标签',
];
const PEOPLE = ['王建国', '李思远', '张明'];
export const tagRecords = ref<Tag[]>(TAG_NAMES.map((name, index) => ({
  id: `TAG-${String(index + 1).padStart(4, '0')}`,
  name,
  description: index % 3 === 0 ? `${name}相关的项目与任务标记，用于筛选与归档。` : index % 3 === 1 ? '' : `${name}专用标记`,
  color: FALLBACK_TAG_COLORS[index % FALLBACK_TAG_COLORS.length],
  creator: PEOPLE[index % PEOPLE.length],
  updater: PEOPLE[(index + 1) % PEOPLE.length],
  updatedAt: `2026-11-${String(index + 1).padStart(2, '0')} 10:00:00`,
  date: `2026-${String((index % 10) + 1).padStart(2, '0')}-${String(((index * 3) % 27) + 1).padStart(2, '0')}`,
})));

// Responsibility tags shared by vehicle template configuration and task filling.
tagRecords.value.push(
  { id: 'TAG-SALES', name: '销售', description: '车型销售参数填写职责', color: '#1E3DF5', creator: '王建国', date: '2026-11-17' },
  { id: 'TAG-PROJECT', name: '项目经理', description: '车型项目参数填写职责', color: '#22B2B5', creator: '王建国', date: '2026-11-17' },
);

// Persist tag maintenance only. This does not rewrite assignments on previously issued tasks.
// 旧 6 色码或非 6 位 HEX 的记录在读取时归一化；与磁盘内容有差异时回写存储，完成一次性迁移。
try {
  const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  if (Array.isArray(saved)) {
    const migrated = saved.filter((row): row is Tag => !!row && typeof row.id === 'string' && typeof row.name === 'string'
      && typeof row.description === 'string' && typeof row.creator === 'string' && typeof row.date === 'string'
      && normalizeTagColor(row.color) !== null).map(row => ({ ...row, color: normalizeTagColor(row.color) ?? DEFAULT_TAG_COLOR }));
    tagRecords.value = migrated;
    if (JSON.stringify(migrated) !== JSON.stringify(saved)) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
    }
  }
} catch { /* Existing authored records remain available when storage cannot be read. */ }
export function saveTagRecord(record: Tag) {
  const exists = tagRecords.value.some(row => row.id === record.id);
  const next = exists ? tagRecords.value.map(row => row.id === record.id ? { ...record } : row) : [{ ...record }, ...tagRecords.value];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  tagRecords.value = next;
}
export function deleteTagRecord(id: string) {
  const next = tagRecords.value.filter(row => row.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  tagRecords.value = next;
}
