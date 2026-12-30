<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { IconClose, IconNotification } from '@arco-design/web-vue/es/icon';
import { useMessagesStore } from '../store';
import { messageTitleLabel } from '../labels';
const { t } = useI18n();
const router = useRouter();
const messages = useMessagesStore();
messages.initializeArrivals(router.currentRoute.value.name === 'messages');
const tooltipVisible = ref(false);
/** 新标签页打开消息中心（2026-12-15 用户裁决）：保留当前页上下文，到达提示条同步清空。 */
function openCenter(id?: string) {
  tooltipVisible.value = false;
  if (id) messages.dismiss(id);
  else messages.arrivals = [];
  window.open(router.resolve('/messages').href, '_blank', 'noopener');
}
</script>
<template>
  <a-tooltip v-model:popup-visible="tooltipVisible" :content="t('mc.title')" position="bottom" content-class="app-tooltip-light" arrow-class="app-tooltip-light-arrow">
    <button class="shell-icon-button shell-notice-trigger" type="button" :aria-label="`${t('mc.title')} (${messages.unread})`" @focus="tooltipVisible=true" @blur="tooltipVisible=false" @click="openCenter()">
      <IconNotification :size="19" /><span v-if="messages.unread>0" class="shell-task-badge" aria-hidden="true">{{ messages.unread>99?'99+':messages.unread }}</span>
    </button>
  </a-tooltip>
  <Teleport to="body">
    <div v-if="messages.arrivals.length" class="arrival-stack" aria-live="polite">
      <aside v-for="item in messages.arrivals" :key="item.id" class="message-arrival" role="status"
        @animationend.self="messages.dismiss(item.id)">
        <button type="button" class="arrival-body" :aria-label="t('mc.view') + ' ' + messageTitleLabel(t,item.type)" @click="openCenter(item.id)">
          <span class="arrival-heading">
            <strong>{{ t('mc.arrival') }}</strong>
            <time>{{ item.time.slice(11, 16) }}</time>
          </span>
          <span class="arrival-summary">{{ messageTitleLabel(t,item.type) }}</span>
        </button>
        <button type="button" class="arrival-close" :aria-label="t('shell.dismiss')" @click="messages.dismiss(item.id)"><IconClose /></button>
      </aside>
    </div>
  </Teleport>
</template>
<style scoped>
/* 角标复用全局 .shell-task-badge（2026-12-16 用户裁决）：与导入导出角标同样式同位置，删除本组件差异实现。 */
.arrival-stack {
  position:fixed; z-index:100; top:64px; right:var(--mt-ds-space-2);
  display:grid; gap:var(--mt-ds-space-3); width:min(376px,calc(100vw - 16px));
  max-height:calc(100dvh - 72px); overflow-y:auto; overflow-x:hidden; box-sizing:border-box; padding:var(--mt-ds-space-2);
}
.message-arrival {
  position:relative; background:var(--app-surface); border:1px solid var(--app-divider);
  border-radius:var(--mt-ds-control-radius); box-shadow:var(--app-shadow-4);
  animation:arrival-exit 300ms linear 5s forwards;
}
@keyframes arrival-exit { to { transform:translateX(calc(100% + 24px)); } }
.message-arrival button { border:0; background:transparent; cursor:pointer; font:inherit; }
.arrival-body {
  display:grid; width:100%; gap:var(--mt-ds-space-2); text-align:left;
  padding:var(--mt-ds-space-4) var(--mt-ds-space-4) var(--mt-ds-space-4) 32px;
  color:var(--color-text-1);
}
.arrival-heading { display:flex; align-items:center; justify-content:space-between; padding-right:28px; line-height:20px; }
.arrival-heading::before {
  content:""; position:absolute; left:16px; width:6px; height:6px;
  border-radius:50%; background:var(--app-color-danger);
}
.arrival-heading time { color:var(--color-text-3); font-size:12px; }
.arrival-summary { color:var(--mt-ds-text-secondary); font-size:13px; line-height:20px; }
.arrival-close { position:absolute; top:10px; right:8px; display:grid; place-items:center; width:32px; height:32px; color:var(--color-text-3); }
.arrival-close:hover { color:var(--color-text-1); }
</style>
