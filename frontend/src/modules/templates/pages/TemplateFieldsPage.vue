<script setup lang="ts">
import ApiSession from '../../../shared/components/ApiSession.vue';
import TemplateFieldCatalog from '../components/TemplateFieldCatalog.vue';

const connected = (import.meta.env.VITE_HMG_API_ENABLED === 'true' || import.meta.env.VITE_HMG_WORKFLOW_ENABLED === 'true');
</script>

<template>
  <component :is="connected ? ApiSession : 'div'">
    <TemplateFieldCatalog :key="$route.path" creating />
  </component>
</template>
