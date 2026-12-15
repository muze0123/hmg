<script setup lang="ts">
import { Message } from '@arco-design/web-vue';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useUserProfileStore } from '../../../app/stores/userProfile';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import { currentApiUser } from '../../../shared/api/hmg';
import { MOCK_CURRENT_USER } from '../../projects/data/projects';
import { useTaskCenterStore } from '../../task-center/stores/taskCenter';

type ExecutionExportModule = 'vehicle' | 'technical' | 'testing' | 'reports' | 'certificates';

interface Choice { id: string; name: string; fileName: string | null }
export interface TaskExportSource {
  id: string;
  module: ExecutionExportModule;
  choices: () => Promise<Choice[]> | Choice[];
  generate: (templateId: string, format: 'docx' | 'pdf') => Promise<Blob>;
}

const props = defineProps<{ source: TaskExportSource; inline?: boolean }>();
const { t } = useI18n();
const router = useRouter();
const taskCenter = useTaskCenterStore();
const userProfile = useUserProfileStore();
const newTemplateUrl = router.resolve({ name: 'new-export-template' }).href;
const visible = ref(false);
const records = ref<Choice[]>([]);
const selectedId = ref('');
const format = ref<'docx' | 'pdf'>('docx');
const fileStem = ref('');
const fileNameInput = ref<{ focus(): void }>();
const checkedFileName = ref(false);
const loading = ref(false);
const exporting = ref(false);
const failure = ref(false);
const exportError = ref(false);
let openDrawerOnClose = false;
let generation = 0;

async function load() {
  const current = ++generation;
  loading.value = true;
  failure.value = false;
  try {
    const choices = await props.source.choices();
    if (current !== generation) return;
    records.value = choices;
    selectedId.value = choices.length === 1 ? choices[0]!.id : '';
  } catch {
    if (current === generation) failure.value = true;
  } finally {
    if (current === generation) loading.value = false;
  }
}

function open() {
  records.value = [];
  selectedId.value = '';
  fileStem.value = '';
  checkedFileName.value = false;
  format.value = 'docx';
  exportError.value = false;
  visible.value = true;
  void load();
}

const selected = computed(() => records.value.find(record => record.id === selectedId.value));
const fileNameError = computed(() => {
  const stem = fileStem.value.trim();
  if (!stem) return t('templateExport.fileNameRequired');
  if (/[<>:"/\\|?*]/.test(stem) || [...stem].some(char => char.charCodeAt(0) < 32) || /^\.+$/.test(stem)) {
    return t('templateExport.fileNameInvalid');
  }
  return '';
});
watch(selectedId, () => {
  fileStem.value = selected.value?.fileName?.replace(/\.docx$/i, '') ?? '';
  checkedFileName.value = false;
  exportError.value = false;
});

async function generate() {
  if (!selected.value || loading.value || exporting.value) return;
  checkedFileName.value = true;
  if (fileNameError.value) {
    await nextTick();
    fileNameInput.value?.focus();
    return;
  }
  const current = generation;
  const source = props.source;
  const apiUser = currentApiUser.value;
  const operator = apiUser ? userProfile.profile.displayName || apiUser : MOCK_CURRENT_USER.name;
  const fileName = `${fileStem.value.trim()}.${format.value}`;
  exporting.value = true;
  exportError.value = false;
  try {
    const file = await source.generate(selected.value.id, format.value);
    if (current !== generation) return;
    const time = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' });
    taskCenter.addDownloadTask({
      id: crypto.randomUUID(), module: source.module, operator, time,
      fileStamp: time.replace(/\D/g, ''), status: 'success',
      fileUrl: URL.createObjectURL(file), fileName,
    }, !!apiUser);
    openDrawerOnClose = true;
    visible.value = false;
  } catch {
    if (current === generation) exportError.value = true;
  } finally {
    if (current === generation) exporting.value = false;
  }
}

function handleClose() {
  if (!openDrawerOnClose) return;
  openDrawerOnClose = false;
  taskCenter.open('download');
  Message.success(t('sections.exportCreated'));
}

watch([() => props.source.id, currentApiUser], () => {
  generation += 1;
  openDrawerOnClose = false;
  visible.value = false;
  loading.value = false;
  exporting.value = false;
}, { flush: 'sync' });
onBeforeUnmount(() => { generation += 1; });
</script>

<template>
  <a-button :type="inline ? 'text' : 'secondary'" :class="inline ? 'row-export' : 'app-btn-neutral'" @click="open">{{ t('templateExport.exportAction') }}</a-button>
  <a-modal
    v-model:visible="visible"
    role="dialog"
    aria-modal="true"
    :aria-label="t('templateExport.exportAction')"
    :title="t('templateExport.exportAction')"
    width="min(560px, calc(100vw - 32px))"
    :mask-closable="false"
    :closable="!exporting"
    :esc-to-close="!exporting"
    @close="handleClose"
  >
    <a-spin :loading="loading" class="export-dialog-content">
      <a-alert v-if="failure" type="error">
        {{ t('connected.loadFailed') }}
        <template #action><a-button type="text" @click="load">{{ t('connected.retry') }}</a-button></template>
      </a-alert>
      <a-empty v-else-if="!loading && !records.length" :description="t('templateExport.exportEmpty')" />
      <a-form v-else :model="{ selectedId, format, fileStem }" layout="vertical" @submit="generate">
        <a-form-item required>
          <template #label><AppFieldLabel :text="t('templateExport.title')" /></template>
          <a-select v-model="selectedId" :aria-label="t('templateExport.title')" :disabled="loading || exporting" :placeholder="t('templateExport.selectExport')">
            <a-option v-for="record in records" :key="record.id" :value="record.id">{{ record.name }} · {{ record.fileName }}</a-option>
          </a-select>
        </a-form-item>
        <a-form-item required>
          <template #label><AppFieldLabel :text="t('templateExport.exportFormat')" /></template>
          <a-select v-model="format" :aria-label="t('templateExport.exportFormat')" :disabled="loading || exporting">
            <a-option value="docx">{{ t('templateExport.docx') }}</a-option>
            <a-option value="pdf">{{ t('templateExport.pdf') }}</a-option>
          </a-select>
        </a-form-item>
        <a-form-item v-if="selected" required :validate-status="checkedFileName && fileNameError ? 'error' : undefined" :help="checkedFileName ? fileNameError : undefined">
          <template #label><AppFieldLabel :text="t('templateExport.exportFileName')" /></template>
          <a-input
            ref="fileNameInput"
            v-model="fileStem"
            :append="`.${format}`"
            :input-attrs="{ 'aria-label': t('templateExport.exportFileName'), 'aria-required': true, 'aria-invalid': checkedFileName && !!fileNameError }"
            :disabled="exporting"
            @press-enter="generate"
          />
        </a-form-item>
        <a-alert v-if="exportError" type="error">{{ t('templateExport.exportFailed') }}</a-alert>
      </a-form>
    </a-spin>
    <template #footer>
      <div class="export-dialog-footer">
        <a-button class="app-btn-neutral new-export-template" :href="newTemplateUrl" target="_blank" rel="noopener noreferrer">
          {{ t('templateExport.newExportTemplate') }}
        </a-button>
        <div class="export-dialog-actions">
          <a-button class="app-btn-neutral" :disabled="exporting" @click="visible = false">{{ t('templates.cancel') }}</a-button>
          <a-button type="primary" html-type="button" :loading="exporting" :disabled="!selected || loading || failure" @click="generate">
            {{ t('templateExport.exportAction') }}
          </a-button>
        </div>
      </div>
    </template>
  </a-modal>
</template>

<style scoped>
.row-export { padding: 0; font-weight: var(--mt-ds-weight-body); }
.export-dialog-content { display: block; width: 100%; min-width: 0; }
.export-dialog-footer, .export-dialog-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mt-ds-space-2);
}
.new-export-template { margin-inline-end: auto; }
.export-dialog-actions { margin-inline-start: auto; }
</style>
