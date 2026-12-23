<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { IconLeft } from '@arco-design/web-vue/es/icon';
const props = withDefaults(defineProps<{
  ancestorTo?: string;
  ancestorLabel: string;
  currentLabel: string;
  /** 面包屑导航的 aria-label；不传时回退为父级模块名。 */
  navAriaLabel?: string;
  /** 当详情子页是页内状态（非独立路由）时，传此回调让「‹ 父级」作为按钮关闭子页而非跳转。 */
  ancestorBack?: () => void;
  /** 禁用滚动吸顶（如窄屏文档流布局下的子页）。 */
  noStick?: boolean;
}>(), { ancestorTo: '', navAriaLabel: '', ancestorBack: undefined, noStick: false });

/* 滚动吸顶（2026-12-18 用户裁决）：详情子页上滑、操作栏顶部触到全局导航栏（56px 顶栏）时
   悬浮置顶。置顶态：
   - fixed 脱离文档流，模板内等高占位（.detail-toolbar-spacer，v-if 随 stuck）防跳动；
   - 横向拉宽：JS 测量内容区（.product-main）左右视口边界并向外各扩 16px（gutter）——
     左缘对齐左侧栏外缘（sidebar 右缘 + gutter 的一半语义：即内容 gutter 的外边），
     右缘对齐视口右缘；inline left/right 定位，置顶态左右内边距 +16px 使内容与原位对齐；
   - z-index 19（低于全局导航栏 20、高于侧栏 10），圆角归 0，阴影 0 4px 12px；
   - 与下方内容的间距：页面区块 12px gap 自然保留 + 阴影层次。
   判定：进入用自身 rect（top ≤ 56 贴顶栏底缘）；释放用占位符 rect（原位回到贴线之上）。
   reduced-motion 用户无过渡（本实现天然瞬时，无 transition）。 */
const HEADER_BOTTOM = 56;
const GUTTER = 16;
const toolbar = ref<HTMLElement | null>(null);
const spacer = ref<HTMLElement | null>(null);
const stuck = ref(false);
const stickLeft = ref('0px');
const stickRight = ref('0px');
const spacerHeight = ref(0);

function measure() {
  if (!toolbar.value) return;
  const el = toolbar.value;
  spacerHeight.value = el.offsetHeight;
  const main = el.closest('.product-main') || el.closest('.default-layout-content') || document.querySelector('.product-main');
  const mr = main ? main.getBoundingClientRect() : null;
  if (mr) {
    // 左：内容区左缘外扩 16px（进入 gutter，与左侧栏外缘对齐）
    stickLeft.value = `${Math.max(0, mr.left - GUTTER)}px`;
    // 右：内容区右缘外扩 16px（进入 body 右 padding 的 gutter，与视口右缘对齐）——
    // 元素目标右缘 = mr.right + 16 = 视口右缘，inline right = 视口宽 - 目标右缘
    const right = Math.max(0, window.innerWidth - mr.right - GUTTER);
    stickRight.value = `${right}px`;
  } else {
    stickLeft.value = '0px';
    stickRight.value = '0px';
  }
}

function evaluate() {
  if (!toolbar.value) return;
  if (!stuck.value) {
    const rect = toolbar.value.getBoundingClientRect();
    if (rect.top <= HEADER_BOTTOM) {
      measure();
      stuck.value = true;
    }
    return;
  }
  // 释放判定用占位符（自身已 fixed，rect 恒 top=56 不反映原位）
  const spacerTop = spacer.value ? spacer.value.getBoundingClientRect().top : Infinity;
  if (spacerTop > HEADER_BOTTOM) {
    stuck.value = false;
  }
}

function onScroll() { evaluate(); }
function onResize() {
  if (stuck.value) measure();
  evaluate();
}

onMounted(() => {
  if (props.noStick) return;
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  evaluate();
});

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('resize', onResize);
});

/* 内容变化（面包屑文案、操作区按钮数量变化）导致高度变化时，置顶态下同步占位高度。 */
watch(() => props.currentLabel, () => { if (stuck.value) measure(); });
</script>

<template>
  <div class="detail-toolbar-shell">
    <header
      ref="toolbar"
      class="detail-toolbar"
      :class="{ 'is-stuck': stuck }"
      :style="stuck ? { left: stickLeft, right: stickRight } : undefined"
      :data-sticky-state="stuck ? 'stuck' : undefined"
    >
      <nav class="detail-breadcrumb" :aria-label="navAriaLabel || ancestorLabel">
        <router-link v-if="!ancestorBack" class="detail-ancestor" :to="ancestorTo">
          <IconLeft />
          <span class="detail-ancestor-text">{{ ancestorLabel }}</span>
        </router-link>
        <button v-else type="button" class="detail-ancestor" @click="ancestorBack">
          <IconLeft />
          <span class="detail-ancestor-text">{{ ancestorLabel }}</span>
        </button>
        <span class="detail-separator" aria-hidden="true">/</span>
        <span class="detail-current" aria-current="page">{{ currentLabel }}</span>
      </nav>
      <div v-if="$slots.actions" class="detail-actions">
        <slot name="actions" />
      </div>
    </header>
    <!-- 置顶占位：等高、占文档流位置，防止内容跳动；aria-hidden，不参与可访问性树 -->
    <div v-if="stuck" ref="spacer" class="detail-toolbar-spacer" aria-hidden="true" :style="{ height: spacerHeight ? `${spacerHeight}px` : undefined }"></div>
  </div>
</template>

<style scoped>
/* 外壳：普通态为透明容器（不产生额外盒子效果），子页面 flex gap 语义由 shell 承担。
   注意：页面根节点若以 > .detail-toolbar 直接子选择器写样式将失效——全项目已核查，
   页面一律通过 AppDetailHeader 使用，无此类选择器。 */
.detail-toolbar-shell { min-width: 0; }
.detail-toolbar-spacer { width: 100%; }

.detail-toolbar { display: flex; align-items: center; justify-content: space-between; gap: var(--mt-ds-space-4); flex-wrap: wrap; padding: var(--mt-ds-space-4); border-radius: var(--mt-ds-control-radius); background: var(--app-surface); min-width: 0; }
.detail-breadcrumb { display: flex; align-items: center; flex-wrap: wrap; gap: var(--mt-ds-space-2); font-size: var(--mt-ds-font-body); line-height: var(--mt-ds-line-body); }

.detail-ancestor { display: inline-flex; align-items: center; gap: var(--mt-ds-space-2); padding: 4px 8px; margin: -4px -8px; border-radius: var(--mt-ds-control-radius); color: var(--color-text-3); font-weight: var(--mt-ds-weight-body); text-decoration: none; transition: color .12s, background-color .12s; }
.detail-ancestor:hover { color: var(--app-color-primary); background: transparent; }
.detail-ancestor:focus-visible { outline: 2px solid var(--app-accent); outline-offset: 2px; }
.detail-separator { color: var(--color-text-3); }
.detail-current { color: var(--color-text-1); font-weight: var(--mt-ds-weight-title); }
.detail-actions { display: flex; align-items: center; gap: var(--mt-ds-space-2); flex-wrap: wrap; }
button.detail-ancestor { border: 0; background: transparent; font: inherit; cursor: pointer; }

/* ---------------------------------------------------------------- 滚动吸顶（2026-12-18 用户裁决）
   触发：操作栏上边缘贴住导航栏底缘（56px）。置顶态：
   - fixed + inline left/right（JS 测量：内容区左右缘外扩 16px gutter——左与左侧栏外缘
     对齐、右与视口右缘对齐，实现「拉宽」）；内边距同步 +16px，内容与原位对齐；
   - 圆角 0、z-index 19（低于全局导航栏 20、高于侧栏 10）、阴影 0 4px 12px；
   - 占位符等高，防止 fixed 脱流导致内容跳动。 */
.detail-toolbar.is-stuck {
  position: fixed;
  top: 56px;
  z-index: 19;
  margin: 0;
  border-radius: 0;
  box-shadow: var(--app-sticky-shadow);
  padding-left: calc(var(--mt-ds-space-4) + 16px);
  padding-right: calc(var(--mt-ds-space-4) + 16px);
}
</style>
