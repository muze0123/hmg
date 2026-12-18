/**
 * 标签调色板「最近使用颜色」持久化（2026-12-16 用户裁决）。
 *
 * Arco ColorPicker 的 historyColors 是受控数组：保存标签成功时调用 pushTagHistory()
 * 把所选色写入 localStorage（最多 8 色、去重置顶），下次打开抽屉时作为初始历史色。
 * 未记录过时回退旧 6 色板作为初始展示，保证历史区非空可用。
 */
const KEY = 'hmg-tag-color-history-v1';
/** 旧 6 色板（HEX 形态）：调色板历史回退色与标签 seed 色的单一来源（tags.ts 复用）。 */
export const FALLBACK_TAG_COLORS = ['#1E3DF5', '#22A83C', '#F85B1A', '#EC1240', '#6D22E6', '#22B2B5'];
const MAX = 8;

/** 读取历史色（未记录回退旧 6 色）；校验 6 位 HEX，异常回退。 */
export function loadTagColorHistory(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) || 'null');
    const list = Array.isArray(raw)
      ? raw.filter((v): v is string => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v))
      : [];
    return list.length ? list.slice(0, MAX) : [...FALLBACK_TAG_COLORS];
  } catch {
    return [...FALLBACK_TAG_COLORS];
  }
}

/** 记录一次选色：去重置顶、上限 8 色，返回新列表。 */
export function pushTagColorHistory(color: string): string[] {
  if (!/^#[\da-f]{6}$/i.test(color)) return loadTagColorHistory();
  const next = [color.toUpperCase(), ...loadTagColorHistory().filter(c => c.toUpperCase() !== color.toUpperCase())].slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 存储不可写时仅内存生效 */ }
  return next;
}
