<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import ApiSession from '../shared/components/ApiSession.vue';
import DefaultLayout from '../layouts/DefaultLayout.vue';
import ProductLayout from '../layouts/ProductLayout.vue';
import { applyTheme, themeMode } from '../design/theme';
import { useLocaleStore } from './stores/locale';

const route = useRoute();
const workflowRequiresLogin = computed(()=>import.meta.env.VITE_HMG_WORKFLOW_ENABLED === 'true' && (route.path.startsWith('/templates/') || route.path.startsWith('/certificate-library')));
// 语言持久化、<html lang>、跨标签页同步都收在 store 里，这里只消费结果
const localeStore = useLocaleStore();
watch(themeMode, applyTheme, { immediate: true });

/** 左侧菜单壳子（ProductLayout）承载全部业务路由；其余走顶部导航壳子（DefaultLayout） */
</script>

<template>
  <a-config-provider
    :locale="localeStore.arcoLocale"
    size="medium"
  >
    <router-view v-slot="{ Component }">
      <component :is="route.meta.layout === false ? Component : route.meta.layout === 'product' ? ProductLayout : DefaultLayout">
        <ApiSession v-if="route.meta.layout !== false && workflowRequiresLogin"><component :is="Component" /></ApiSession>
        <component v-else-if="route.meta.layout !== false" :is="Component" />
      </component>
    </router-view>
  </a-config-provider>
</template>
