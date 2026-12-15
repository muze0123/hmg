<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { IconClose, IconNotification } from '@arco-design/web-vue/es/icon';
import { useMessagesStore } from '../store';
import { messageTitleLabel, messageDetailLabel } from '../labels';
const { t } = useI18n();
const router = useRouter();
const messages = useMessagesStore();
const tooltipVisible = ref(false);
function openCenter() {
  tooltipVisible.value = false;
  messages.arrival = null;
  void router.push('/messages');
}
</script>
<template>
  <a-tooltip v-model:popup-visible="tooltipVisible" :content="t('mc.title')" position="bottom" content-class="app-tooltip-light" arrow-class="app-tooltip-light-arrow">
    <button class="shell-icon-button shell-notice-trigger" type="button" :aria-label="`${t('mc.title')} (${messages.unread})`" @focus="tooltipVisible=true" @blur="tooltipVisible=false" @click="openCenter">
      <IconNotification :size="19" /><span v-if="messages.unread>0" class="message-count" aria-hidden="true">{{ messages.unread>99?'99+':messages.unread }}</span>
    </button>
  </a-tooltip>
  <Teleport to="body"><aside v-if="messages.arrival" class="message-arrival" role="status">
    <div class="arrival-heading"><span>{{ t('mc.arrival') }}</span><a-button type="text" :aria-label="t('shell.dismiss')" @click="messages.arrival=null"><IconClose /></a-button></div>
    <p>{{ messageTitleLabel(t,messages.arrival.type) }}</p><p>{{ messageDetailLabel(t,messages.arrival.type) }}</p>
    <a-button type="primary" @click="openCenter">{{ t('mc.view') }}</a-button>
  </aside></Teleport>
</template>
<style scoped>
.message-count { position:absolute; top:0; right:0; min-width:16px; height:16px; padding:0 4px; border-radius:8px; background:var(--app-color-danger); color:var(--app-on-accent); font-size:var(--mt-ds-font-caption); line-height:16px; text-align:center; }
.message-arrival { position:fixed; z-index:100; top:72px; right:var(--mt-ds-space-6); width:min(360px,calc(100vw - 32px)); padding:var(--mt-ds-space-4); background:var(--app-surface); border:1px solid var(--app-divider); border-radius:var(--mt-ds-control-radius); box-shadow:var(--app-shadow-4); }
.arrival-heading { display:flex; align-items:center; justify-content:space-between; gap:var(--mt-ds-space-3); }
.message-arrival p { color:var(--mt-ds-text-secondary); line-height:var(--mt-ds-line-body); }
</style>
