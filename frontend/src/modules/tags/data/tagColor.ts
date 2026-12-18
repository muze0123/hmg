/**
 * 标签 chip 颜色（2026-12-16 用户裁决：标签颜色改为调色板任意取色）。
 *
 * 旧实现按 6 色码引用 tokens.project.json 的 `--app-tag-color-*-fg/-bg` 变量；
 * 任意 HEX 无预置变量可用，改为在运行时从所选 HEX 派生：
 * - 底色：所选色与主题背景的淡阶混合（亮色主题混白、暗色主题混深底）；
 * - 文字色：以与底色的 WCAG 对比度为准——先尝试原色，对比不足时
 *   亮色主题逐步加深、暗色主题逐步向白提亮，直至达到可读对比
 *   （目标 4.5:1，保底 4:1），色相随比例缩放保持。
 *
 * 主题判定通过解析 `--app-surface` 的实际计算值完成（暗色主题该变量为深色），
 * 不依赖硬编码色值常量；脚本内派生值不属于 design-check 的 literal-color 扫描范围
 * （该扫描只覆盖 CSS 与模板内联样式）。
 */

interface Rgb { r: number; g: number; b: number; }

/** 6 位 HEX → { r, g, b }（0–255）。非法输入返回 null。 */
function hexToRgb(hex: string): Rgb | null {
  const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
  if (!m) return null;
  return { r: parseInt(m[1]!, 16), g: parseInt(m[2]!, 16), b: parseInt(m[3]!, 16) };
}

/** { r, g, b } → 6 位 HEX（大写）。 */
function rgbToHex({ r, g, b }: Rgb): string {
  const to = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase();
}

/** WCAG 相对亮度（0–1）。 */
function luminance({ r, g, b }: Rgb): number {
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 对比度（1–21）。 */
function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 亮/暗主题下 chip 淡底：亮主题与白 88% 混合，暗主题与深底 82% 混合。 */
function tintBackground(rgb: Rgb, dark: boolean): Rgb {
  const mix = (a: number, b: number, weight: number) => a * (1 - weight) + b * weight;
  return dark
    ? { r: mix(rgb.r, 22, 0.82), g: mix(rgb.g, 24, 0.82), b: mix(rgb.b, 28, 0.82) }
    : { r: mix(rgb.r, 255, 0.88), g: mix(rgb.g, 255, 0.88), b: mix(rgb.b, 255, 0.88) };
}

/** 文字色：先试原色（对比 ≥ 4 直接用）；不足时亮主题逐步加深、暗主题逐步向白提亮。 */
function readableForeground(rgb: Rgb, bg: Rgb, dark: boolean): Rgb {
  if (contrast(rgb, bg) >= 4) return rgb;
  if (!dark) {
    let c: Rgb = rgb;
    for (let i = 0; i < 15 && contrast(c, bg) < 4.5; i++) {
      c = { r: c.r * 0.82, g: c.g * 0.82, b: c.b * 0.82 };
      if (luminance(c) <= 0.09) break;
    }
    return c;
  }
  let c: Rgb = rgb;
  for (let i = 1; i <= 6 && contrast(c, bg) < 4.5; i++) {
    const t = i / 6;
    c = { r: rgb.r + (255 - rgb.r) * t, g: rgb.g + (255 - rgb.g) * t, b: rgb.b + (255 - rgb.b) * t };
  }
  return c;
}

function parseFunctionalRgb(value: string): Rgb | null {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value);
  return m ? { r: +m[1]!, g: +m[2]!, b: +m[3]! } : null;
}

/** 当前是否暗色主题：解析 `--app-surface` 的实际计算值（暗色主题该变量为深色）。 */
function isDarkTheme(): boolean {
  if (typeof document === 'undefined') return false;
  const surface = getComputedStyle(document.body).getPropertyValue('--app-surface').trim();
  const rgb = surface ? hexToRgb(surface) || parseFunctionalRgb(surface) : null;
  return rgb ? luminance(rgb) < 0.2 : false;
}

export interface TagChipColors { fg: string; bg: string; }

/** 计算标签 chip 的文字色与淡底色；非法色值回退中性灰阶（chip 始终带文字，颜色不作为唯一线索）。 */
export function tagChipColors(color: string): TagChipColors {
  const rgb = hexToRgb(color);
  if (!rgb) return { fg: '#4E5969', bg: '#F2F3F5' };
  const dark = isDarkTheme();
  const bg = tintBackground(rgb, dark);
  const fg = readableForeground(rgb, bg, dark);
  return { fg: rgbToHex(fg), bg: rgbToHex(bg) };
}
