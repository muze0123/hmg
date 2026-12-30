<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconCopy, IconPlus } from '@arco-design/web-vue/es/icon';
defineProps<{ ids:string[]; active:string; disabled:boolean }>();
const emit = defineEmits<{ add:[source?:number] }>();
const { t } = useI18n();
const open = ref(false);
const menu = ref<HTMLElement>();
const trigger = ref<HTMLElement>();
function focusChoice(offset:number) {
  const choices = menu.value?.querySelectorAll('button');
  if (!choices?.length) return;
  const index = Array.from(choices).findIndex(button=>button===document.activeElement);
  choices[(index + offset + choices.length) % choices.length]?.focus();
}
function close() {
  open.value = false;
  trigger.value?.querySelector('button')?.focus({preventScroll:true});
}
function choose(source?:number) { close(); emit('add',source); }
function toggle(visible:boolean) {
  open.value = visible;
  if (visible) nextTick(()=>focusChoice(1));
}
</script>
<template>
  <span ref="trigger" class="add-trigger">
    <a-trigger :popup-visible="open" trigger="click" position="bl" :popup-offset="4" :disabled="disabled" @popup-visible-change="toggle">
      <a-button class="add-group" :disabled="disabled" :aria-expanded="open" aria-haspopup="menu" :aria-label="t('vehicleFill.addColumn')"><IconPlus /></a-button>
      <template #content>
        <div ref="menu" role="menu" class="parameter-menu" @keydown.esc.stop.prevent="close" @keydown.down.prevent="focusChoice(1)" @keydown.up.prevent="focusChoice(-1)" @keydown.tab="close">
          <button type="button" role="menuitem" @click="choose()"><IconPlus />{{ t('configurationMatrix.blank') }}</button>
          <div class="copy-heading">{{ t('configurationMatrix.copyFrom') }}</div>
          <div class="sources">
            <button v-for="(id,i) in ids" :key="id" type="button" role="menuitem" :aria-label="t('configurationMatrix.copy',{n:i+1})" @click="choose(i)">
              <IconCopy />{{ t('vehicleFill.valueColumn',{n:i+1}) }}
              <span v-if="id===active">{{ t('configurationMatrix.currentGroup') }}</span>
            </button>
          </div>
        </div>
      </template>
    </a-trigger>
  </span>
</template>
<style scoped>
.add-trigger {flex:none}
.add-group.arco-btn {width:40px;height:40px;padding:0;border:1px solid var(--app-divider);border-radius:4px 4px 0 0;background:var(--app-table-header);color:var(--color-text-1)}
.parameter-menu {
  box-sizing:border-box;width:260px;max-width:calc(100vw - 24px);padding:5px;
  border:1px solid var(--app-divider);border-radius:6px;background:var(--app-surface-popup);
  box-shadow:0 4px 16px color-mix(in srgb,var(--color-text-1) 12%,transparent);
}
.parameter-menu button {
  display:flex;align-items:center;gap:10px;width:100%;height:44px;padding:0 12px;border:0;border-radius:4px;
  cursor:pointer;font:inherit;font-size:var(--mt-ds-font-body);background:transparent;color:var(--color-text-1);
}
.parameter-menu button:hover,.parameter-menu button:focus-visible,.add-group.arco-btn:hover {
  color:var(--app-color-primary);background:rgb(var(--primary-1));
}
.parameter-menu .arco-icon {font-size:18px}
.copy-heading {border-top:1px solid var(--app-divider);margin:5px 0 0;padding:10px 12px 8px;font-size:var(--mt-ds-font-caption);line-height:22px;color:var(--color-text-3)}
.sources {max-height:min(286px,45vh);overflow:auto;overscroll-behavior:contain}
.sources button {height:46px}
.sources button + button {margin-top:2px}
.sources .arco-icon {font-size:16px}
.sources span {margin-left:auto;padding:0 10px;line-height:22px;font-size:var(--mt-ds-font-caption);color:var(--color-text-2);border-radius:4px;background:var(--color-fill-2)}
</style>
