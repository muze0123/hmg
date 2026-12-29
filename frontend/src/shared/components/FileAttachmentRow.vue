<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconFile, IconEye, IconDelete, IconDownload } from '@arco-design/web-vue/es/icon';
import DocumentPreviewDialog from '../../modules/archive/components/DocumentPreviewDialog.vue';
const props = defineProps<{ name: string; file?: File; editable?: boolean; disabled?: boolean; external?: boolean }>();
const emit = defineEmits<{ remove: []; preview: []; download: [] }>();
const { t } = useI18n();
const visible = ref(false);
const kind = computed(() => { const ext = props.name.split('.').pop()?.toLowerCase(); return ['doc','docx'].includes(ext || '') ? 'W' : ['xls','xlsx','csv'].includes(ext || '') ? 'X' : ext === 'pdf' ? 'PDF' : ['png','jpg','jpeg','gif','webp'].includes(ext || '') ? 'IMG' : ['zip','rar','7z'].includes(ext || '') ? 'ZIP' : 'FILE'; });
function preview() { if (props.external) emit('preview'); else if (props.file) visible.value = true; }
function download() { if (props.external) { emit('download'); return; } if (!props.file) return; const url = URL.createObjectURL(props.file); const a = document.createElement('a'); a.href = url; a.download = props.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
</script>
<template>
  <div class="attachment-row">
    <span class="attachment-icon" :data-kind="kind" aria-hidden="true"><IconFile /><b>{{ kind }}</b></span>
    <a-tooltip :content="name" :content-style="{ overflowWrap: 'anywhere', whiteSpace: 'normal' }"><span class="attachment-name">{{ name }}</span></a-tooltip>
    <a-tooltip :content="t('archive.preview')"><button type="button" :aria-label="`${t('archive.preview')} ${name}`" :disabled="disabled || (!file && !external)" @click="preview"><IconEye /></button></a-tooltip>
    <a-tooltip :content="t(editable ? 'templates.remove' : 'archive.download')"><button type="button" :aria-label="`${t(editable ? 'templates.remove' : 'archive.download')} ${name}`" :disabled="disabled || (!editable && !file && !external)" @click="editable ? emit('remove') : download()"><IconDelete v-if="editable" /><IconDownload v-else /></button></a-tooltip>
  </div>
  <DocumentPreviewDialog v-if="file" v-model:visible="visible" :file="file" />
</template>
<style scoped>
.attachment-row { display: flex; align-items: center; gap: var(--mt-ds-space-2); width: min(440px, 100%); box-sizing: border-box; padding: var(--mt-ds-space-1) var(--mt-ds-space-2); border-radius: var(--mt-ds-control-radius); background: var(--color-fill-2); }
.attachment-icon { display: grid; place-items: center; position: relative; flex: none; color: var(--app-color-primary); width: 24px; height: 28px; }
.attachment-icon svg { width: 24px; height: 28px; }
.attachment-icon b { position: absolute; font-size: 8px; line-height: 12px; background: var(--app-color-primary); color: var(--app-on-accent); padding: 0 2px; border-radius: 2px; }
.attachment-icon[data-kind="X"] { color: var(--app-color-success); }
.attachment-icon[data-kind="X"] b { background: var(--app-color-success); }
.attachment-icon[data-kind="PDF"] { color: var(--app-color-danger); }
.attachment-icon[data-kind="PDF"] b { background: var(--app-color-danger); }
.attachment-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; text-overflow: ellipsis; white-space: normal; min-width: 0; flex: 1; overflow-wrap: anywhere; color: var(--color-text-1); font-size: var(--mt-ds-font-body); line-height: var(--mt-ds-line-body); }
button { display: grid; place-items: center; flex: none; width: 24px; height: 28px; border: 0; background: transparent; color: var(--color-text-2); cursor: pointer; }
button:hover { color: var(--app-color-primary); }
button:disabled { opacity: .4; cursor: not-allowed; }
button:focus-visible { outline: 2px solid var(--app-color-primary); }
</style>
