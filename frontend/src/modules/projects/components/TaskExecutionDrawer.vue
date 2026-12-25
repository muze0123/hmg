<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import TaskDetailSection from './TaskDetailSection.vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';

import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import { REGULATION_REGIONS, REGULATION_COUNTRIES, MAX_TASK_REGULATIONS, regulationCatalog, regulationsForCountry, validRegulationScope } from '../data/regulationCatalog';
import { protectedMainRegulations, synchronizeMainSections } from '../data/regulationIntegration';
import { IconPlus, IconMinus, IconLeft } from '@arco-design/web-vue/es/icon';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import { projects, TASK_CODES, MOCK_CURRENT_USER, people, syncProjectApproval, type SubTask } from '../data/projects';
import { templateRecords } from '../../templates/data/templates';
import { createVehicleTask, vehicleTemplateValid } from '../../vehicle/data/execution';
import { saveVehicle } from '../../vehicle/data/vehicle';
import { useProjectLabels } from '../labels';
const { t } = useI18n();
const label = useProjectLabels();
const props = defineProps<{ taskId: string; edit?: boolean }>();
const visible = defineModel<boolean>('visible');
const emit = defineEmits<{ saved: [] }>();
const record = computed(() => projects.value.find(item => item.id === props.taskId));
const canSave = computed(() => !!record.value && (record.value.executionRework && record.value.status === 'active'
  ? record.value.owner === MOCK_CURRENT_USER.name : ['pending', 'submitting', 'rejected'].includes(record.value.status)));
// Local task configuration uses the existing module records until an API contract is available.
const vehicleOptions = [
  { brand: '品牌1', series: [{ name: 'S1', models: ['M1', 'M2'] }, { name: 'S2', models: ['M3'] }] },
  { brand: '品牌2', series: [{ name: 'S3', models: ['M4', 'M5'] }] },
];
const vehicleTemplates = computed(() => templateRecords.value.filter(template => template.type === 'vehicle' && template.status === 'completed' && !template.disabled));
const savedDraft = record.value?.executionDraft;
const initialLaws = savedDraft?.regulations ?? record.value?.regulations ?? [];
const form = reactive({ regulationRegion: savedDraft?.regulationRegion ?? record.value?.regulationRegion ?? '', regulationCountry: savedDraft?.regulationCountry ?? record.value?.regulationCountry ?? '', lawRows: (initialLaws.length ? initialLaws : ['']).map(law => ({ id: crypto.randomUUID(), law })), brand: savedDraft?.brand ?? record.value?.brand ?? '', series: savedDraft?.series ?? record.value?.series ?? '', model: savedDraft?.model ?? record.value?.model ?? '', tasks: TASK_CODES.map(code => {
  const draftTask = savedDraft?.tasks.find(item => item.code === code);
  if (draftTask) return { ...draftTask, enabled: code === 'vehicle' || draftTask.enabled, executor: draftTask.executor || '', reviewer: draftTask.reviewer || '', template: code === 'vehicle' ? draftTask.template : '' };
  const existing = record.value?.subTasks.find(item => item.code === code);
  return { code, enabled: code === 'vehicle' || !!existing, executor: existing?.executor || '', reviewer: existing?.reviewer || '', target: existing?.target || '', template: code === 'vehicle' ? existing?.template || '' : '' };
}) });
const personOptions = computed(() => Array.from(new Set([...people, MOCK_CURRENT_USER.name, ...projects.value.flatMap(task => [task.owner, ...task.subTasks.flatMap(item => [item.executor, item.reviewer])])])).filter(Boolean));
const countries = computed(() => REGULATION_COUNTRIES[form.regulationRegion] ?? []);
const regulationOptions = computed(() => regulationsForCountry(form.regulationCountry));
const protectedLaws = computed(() => protectedMainRegulations(props.taskId));
const scopeChange = ref<{ field: 'regulationRegion' | 'regulationCountry'; value: string }>();
function applyScopeChange() {
  if (!scopeChange.value) return;
  form[scopeChange.value.field] = scopeChange.value.value;
  if (scopeChange.value.field === 'regulationRegion') form.regulationCountry = '';
  form.lawRows = [{ id: crypto.randomUUID(), law: '' }];
  scopeChange.value = undefined; formRef.value?.clearValidate();
}
function changeScope(field: 'regulationRegion' | 'regulationCountry', value: unknown) {
  const next = String(value ?? ''); if (form[field] === next) return;
  if ((record.value?.regulations ?? []).some(law => protectedLaws.value.has(law))) { Message.warning(t('mainRegulations.protected')); return; }
  scopeChange.value = { field, value: next };
  if (!form.lawRows.some(row => row.law)) applyScopeChange();
}
function addLaw(index: number) {
  if (busy.value || !form.regulationCountry || form.lawRows.length >= MAX_TASK_REGULATIONS) return;
  form.lawRows.splice(index + 1, 0, { id: crypto.randomUUID(), law: '' }); formRef.value?.clearValidate();
}
function setLaw(index: number, value: unknown) {
  const row = form.lawRows[index]; if (!row) return;
  if (row.law && protectedLaws.value.has(row.law)) { Message.warning(t('mainRegulations.protected')); return; }
  row.law = String(value ?? '');
}
function removeLaw(index: number) {
  const row = form.lawRows[index]; if (!row || form.lawRows.length === 1) return;
  if (protectedLaws.value.has(row.law)) { Message.warning(t('mainRegulations.protected')); return; }
  form.lawRows.splice(index, 1); formRef.value?.clearValidate();
}
/* 法规行校验：必填语义写在规则层（渲染首行红星），消息统一走自定义 validator——
   空值报「请选择法规编号」，不得触发 Arco 默认的「lawRows.0.law 是必填项」（2026-12-17 用户裁决）。 */
const lawRules = (index: number) => [{ required: true, validator: (value: unknown, callback: (message?: string) => void) => {
  const law = String(value ?? '');
  if (!law) return callback(t('taskExecution.selectRequired', { field: t('mainRegulations.law') }));
  if (!regulationOptions.value.some(row => row.id === law)) return callback(t('mainRegulations.invalid'));
  if (form.lawRows.some((row, other) => index !== other && row.law === law)) return callback(t('mainRegulations.duplicate'));
  callback();
} }];
const seriesOptions = computed(() => vehicleOptions.find(item => item.brand === form.brand)?.series || []);
const modelOptions = computed(() => seriesOptions.value.find(item => item.name === form.series)?.models || []);
const initial = ref(JSON.stringify(form));
const formRef = ref();
const busy = ref(false);
const submitted = ref(false);
const leaveVisible = ref(false);
/* 提交校验：选中国家下无法规编号（2026-12-17 用户裁决）——弹窗提醒联系管理员
   在 OpenData 系统平台维护该「区域 / 国家」下的法规信息，阻止提交。 */
const noLawsVisible = ref(false);
const noLawsScope = computed(() => ({
  region: t(`templates.regions.${form.regulationRegion}`),
  country: t(`templates.countries.${form.regulationCountry}`),
}));

function requestClose() {
  if (busy.value) return;
  if (JSON.stringify(form) === initial.value) { visible.value = false; return; }
  leaveVisible.value = true;
}
let resolveRouteLeave: ((allow: boolean) => void) | undefined;
function guardRouteLeave() {
  if (!visible.value || JSON.stringify(form) === initial.value) return true;
  if (busy.value) return false;
  leaveVisible.value = true;
  return new Promise<boolean>(resolve => { resolveRouteLeave = resolve; });
}
onBeforeRouteLeave(guardRouteLeave);
onBeforeRouteUpdate(guardRouteLeave);
function leave(allow: boolean) {
  const resolve = resolveRouteLeave;
  resolveRouteLeave = undefined;
  resolve?.(allow);
  leaveVisible.value = false;
  if (allow) visible.value = false;
}
function changeBrand() { form.series = ''; form.model = ''; }
function changeSeries() { form.model = ''; }
const required = (field: string) => [{ required: true, message: t('taskExecution.selectRequired', { field }) }];
async function save(submit: boolean) {
  if (busy.value || !record.value) return;
  // 已驳回（2026-12-17 用户裁决：已驳回需返工）：允许再次编辑并重新提交，提交后回到进行中。
  if (!canSave.value) { Message.warning(t('taskWithdrawal.changed')); return; }
  // Vehicle configuration is mandatory, including when reopening older drafts.
  const vehicleTask = form.tasks.find(task => task.code === 'vehicle');
  if (vehicleTask) vehicleTask.enabled = true;
  const laws = form.lawRows.map(row => row.law);
  if ((record.value.regulations ?? []).some(law => !laws.includes(law) && protectedLaws.value.has(law))) { Message.warning(t('mainRegulations.protected')); return; }
  if (submit) {
    // 选中国家下无法规编号：优先于表单校验弹窗提醒维护，阻止提交（2026-12-17 用户裁决）。
    // 该场景下法规行必然为空（无可选项），若走通用校验会误报"请选择法规编号"而非真正的根因。
    if (form.regulationCountry && !regulationOptions.value.length) { noLawsVisible.value = true; return; }
    const errors = await formRef.value?.validate();
    if (errors) { formRef.value?.scrollToField(Object.keys(errors)[0]); return; }
    if (!validRegulationScope(form.regulationRegion, form.regulationCountry, laws)) { Message.error(t('mainRegulations.invalid')); return; }
    if (!form.tasks.some(item => item.enabled)) { Message.error(t('taskExecution.typesRequired')); return; }
    const vehicle = form.tasks.find(item => item.code === 'vehicle' && item.enabled);
    if (vehicle && !vehicleTemplateValid(vehicleTemplates.value.find(template => template.id === vehicle.template))) {
      Message.error(t('vehicleFill.invalidTemplate'));
      formRef.value?.scrollToField(`tasks.${form.tasks.indexOf(vehicle)}.template`);
      return;
    }
  }
  busy.value = true;
  try {
    const nextProject = JSON.parse(JSON.stringify(record.value)) as NonNullable<typeof record.value>;
    // Preserve all draft fields, including unchecked rows, independently from submitted subtasks.
    nextProject.executionDraft = {
      regulationRegion: form.regulationRegion, regulationCountry: form.regulationCountry, regulations: laws,
      brand: form.brand,
      series: form.series,
      model: form.model,
      tasks: form.tasks.map(item => ({ ...item })),
    };
    // 草稿保存保留既有子项状态与返工标记（2026-12-17 复核修复：原实现保存草稿会把子项统一重置为待处理）。
    const selected: SubTask[] = form.tasks.filter(item => item.enabled).map(item => {
      const previous = record.value?.subTasks.find(old => old.code === item.code);
      return { code: item.code, target: item.target, template: item.code === 'vehicle' ? item.template : '', status: previous?.status ?? 'pending', executor: item.executor, reviewer: item.reviewer, ...(previous?.returnedFromReview ? { returnedFromReview: true } : {}) };
    });
    Object.assign(nextProject, { brand: form.brand, series: form.series, model: form.model, subTasks: selected, updater: MOCK_CURRENT_USER.name, updatedAt: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()) });
    // 已驳回返工与撤回恢复同口径：配置有变更时使受影响的子项审批失效、需重新执行/审核。
    const resumed = !!record.value.executionRework || record.value.status === 'rejected';
    const resubmit = submit && (record.value.status === 'rejected' || !!record.value.executionRework);
    const changedCodes = selected.filter(task => {
      const old = record.value?.subTasks.find(previous => previous.code === task.code);
      return resumed && (record.value?.brand !== form.brand || record.value?.series !== form.series || record.value?.model !== form.model
        || old?.template !== task.template || old?.executor !== task.executor || old?.reviewer !== task.reviewer);
    }).map(task => task.code);
    if (submit) {
      nextProject.regulationReferences = laws.map(law => { const source = regulationCatalog.find(row => row.id === law)!; return { id: source.platformId, code: source.code, name: source.name, version: source.version, region: source.region, country: source.country }; });
      nextProject.regulationRegion = form.regulationRegion; nextProject.regulationCountry = form.regulationCountry; nextProject.regulations = laws;
      nextProject.status = 'active';
      nextProject.descendantsPaused = false;
      nextProject.executionRework = false;
      if (resubmit) nextProject.executionRound = (record.value.executionRound ?? 1) + 1;
      nextProject.subTasks.forEach(task => {
        const previous = record.value?.subTasks.find(old => old.code === task.code);
        const unchanged = record.value?.brand === form.brand && record.value?.series === form.series && record.value?.model === form.model
          && previous?.executor === task.executor && previous?.reviewer === task.reviewer && previous?.template === task.template;
        // 首次下发的所有分项均待处理；车型配置仍需在分项执行时分配标签负责人。
        task.status = resumed && unchanged && previous ? previous.status : 'pending';
        if (resumed && unchanged && previous?.returnedFromReview) task.returnedFromReview = true;
      });
      // 处理人记录：执行提交把当前用户记入 handledBy（与分项执行提交同口径）→ 计入「已处理的」。
      if (!(nextProject.handledBy ?? []).includes(MOCK_CURRENT_USER.name)) nextProject.handledBy = [...(nextProject.handledBy ?? []), MOCK_CURRENT_USER.name];
      // 全部分项已通过时提交后直接进入审批中（同步 sectionApprovalReady 并确保审批人存在）。
      syncProjectApproval(nextProject);
    } else if (record.value.status === 'pending') {
      // 2026-12-16 用户裁决：保存草稿 = 「待提交」态——执行内容已填写待提交，可再次编辑；
      // 其余状态（待处理之外，含已驳回）保存草稿不改变状态。
      nextProject.status = 'submitting';
    }
    nextProject.history = [...(nextProject.history || []), {
      id: `${Date.now()}`, action: submit ? (resubmit ? 'resubmit' as const : 'execute' as const) : 'draft' as const,
      actor: MOCK_CURRENT_USER.name, time: nextProject.updatedAt, round: nextProject.executionRound ?? 1,
      taskCodes: submit && !resubmit ? [] : selected.map(task => task.code), taskName: nextProject.name,
      regulations: { region: form.regulationRegion, country: form.regulationCountry, laws: [...laws] },
      vehicle: { brand: form.brand, series: form.series, model: form.model },
      taskConfigs: selected.map(({ code, target, template }) => ({ code, target, template })),
    }];
    if (submit && !resubmit) {
      nextProject.history.push(...selected.map(task => ({
        id: `${Date.now()}-${task.code}`, action: 'create' as const,
        actor: MOCK_CURRENT_USER.name, time: nextProject.updatedAt, round: nextProject.executionRound ?? 1, taskCodes: [task.code], taskName: nextProject.name,
      })));
    }
    if (submit) {
      const child = nextProject.subTasks.find(task => task.code === 'vehicle');
      const template = vehicleTemplates.value.find(template => template.id === child?.template);
      if (child && template && (!resumed || changedCodes.includes('vehicle'))) saveVehicle(createVehicleTask(nextProject, child, template));
      if (resumed && changedCodes.length) {
        // Retain entered content, invalidate approvals affected by a changed configuration.
        // 2026-12-17 用户裁决（轮次规则）：重置走 startExecutionRound——审批轮次 +1、状态回进行中·返工、
        // 清当前轮次审批时间 / 实际结束 / 有效结论，但 reviews 与时间线是历史证据，不得清空；
        // 随后 invalidateDependents 级联重开下游已完成 / 审批中依赖记录（测试记录 / 报告 / 证书），
        // 全部在 executionTransaction 内提交或整体回滚。
        const { items } = await import('../../sections/data/items');
        const { executionTransaction, startExecutionRound, invalidateDependents } = await import('../../../shared/executionDependencies');
        const { technicalTasks } = await import('../../technical/data/technical');
        const { executionRecords, moduleCode } = await import('../../task-execution/data/workspace');
        executionTransaction(() => {
          for (const section of items.filter(item => item.project === nextProject.id && changedCodes.includes(item.type === 'test' ? 'testing' : item.type))) {
            section.status = 'pending'; section.executionSubmitted = false;
            section.executedAt = ''; section.reviewedAt = ''; section.actual = '';
            for (const entry of section.entries || []) entry.approval = 'pending';
          }
          const affected = [
            ...(changedCodes.includes('technical') ? technicalTasks.filter(item => item.project === nextProject.id) : []),
            ...Object.entries(executionRecords).flatMap(([module, rows]) => changedCodes.includes(moduleCode(module as keyof typeof executionRecords)) ? rows.filter(item => item.project === nextProject.id) : []),
          ];
          for (const item of affected) {
            startExecutionRound(item);
            item.sourceProject = JSON.parse(JSON.stringify(nextProject));
            invalidateDependents(item);
          }
        });
      }
    }
    if (submit) synchronizeMainSections(nextProject);
    // 2026-12-21 口径：主任务已驳回 / 已撤回编辑重提后，全量重新审批——
    // 主任务进入进行中，关联分项与子任务统一更新为审批中，旧审批结论作废、填写内容与历史保留。
    if (submit && (record.value.executionRework || record.value.status === 'rejected')) {
      const { items } = await import('../../sections/data/items');
      const { technicalTasks } = await import('../../technical/data/technical');
      const { executionRecords } = await import('../../task-execution/data/workspace');
      const { vehicleRecords } = await import('../../vehicle/data/vehicle');
      const { startExecutionRound } = await import('../../../shared/executionDependencies');
      for (const task of nextProject.subTasks) { task.status = 'reviewing'; delete task.returnedFromReview; }
      for (const section of items.filter(row => row.project === nextProject.id)) {
        // A directly created vehicle task may predate its section row; retain its executed lifecycle.
        const linkedVehicle = section.type === 'vehicle' && record.value.subTasks.some(task => task.code === 'vehicle')
          && vehicleRecords.value.some(task => task.projectId === nextProject.id && !['pending', 'submitting'].includes(task.status));
        section.executionSubmitted = section.executionSubmitted || linkedVehicle;
        section.status = section.executionSubmitted ? 'reviewing' : 'pending';
        const configured = nextProject.subTasks.find(task => task.code === (section.type === 'test' ? 'testing' : section.type));
        if (configured) configured.status = section.status;
        section.reviewedAt = '';
        section.actual = '';
        for (const entry of section.entries || []) entry.approval = 'pending';
      }
      const children = [
        ...technicalTasks.filter(row => row.project === nextProject.id),
        ...vehicleRecords.value.filter(row => row.projectId === nextProject.id),
        ...Object.values(executionRecords).flat().filter(row => row.project === nextProject.id),
      ];
      for (const child of children) {
        child.sourceProject = JSON.parse(JSON.stringify(nextProject));
        startExecutionRound(child);
        child.status = 'reviewing';
        child.returnedFromReview = false;
      }
      nextProject.status = 'active';
      nextProject.sectionApprovalReady = false;
    }
    Object.assign(record.value, nextProject);
    initial.value = JSON.stringify(form);
    submitted.value = submit;
    Message.success(t(submit ? 'taskExecution.submitted' : 'taskExecution.saved'));
    emit('saved');
    visible.value = false;
  } catch { Message.error(t('vehicle.actionFailed')); } finally { busy.value = false; }
}
</script>
<template>
<a-drawer :visible="visible" :title="t(props.edit ? 'projects.editTitle' : 'executionDetail.execute')" width="min(1200px, 100vw)" :mask-closable="false" :esc-to-close="false" :closable="!busy" unmount-on-close @cancel="requestClose">
  <a-form ref="formRef" :model="form" layout="vertical" :disabled="busy || !canSave" class="execution-form">
    <TaskDetailSection v-if="record" :record="record" block="task" class="execution-panel" />
    <section class="execution-panel"><h2>{{ t('taskExecution.vehicles') }}</h2><div class="vehicle-fields">
      <a-form-item field="brand" :rules="required(t('projects.brand'))"><template #label><AppFieldLabel class="app-field-label" :text="t('projects.brand')" /></template><a-select allow-clear v-model="form.brand" :placeholder="t('taskExecution.select')" @change="changeBrand"><a-option v-for="item in vehicleOptions" :key="item.brand" :value="item.brand">{{ item.brand }}</a-option></a-select></a-form-item>
      <a-form-item field="series" :rules="required(t('projects.series'))"><template #label><AppFieldLabel class="app-field-label" :text="t('projects.series')" /></template><a-select allow-clear v-model="form.series" :disabled="!form.brand" :placeholder="t('taskExecution.select')" @change="changeSeries"><a-option v-for="item in seriesOptions" :key="item.name" :value="item.name">{{ item.name }}</a-option></a-select></a-form-item>
      <a-form-item field="model" :rules="required(t('projects.model'))"><template #label><AppFieldLabel class="app-field-label" :text="t('projects.model')" /></template><a-select allow-clear v-model="form.model" :disabled="!form.series" :placeholder="t('taskExecution.select')"><a-option v-for="item in modelOptions" :key="item" :value="item">{{ item }}</a-option></a-select></a-form-item>
    </div>
    </section>
    <section class="execution-panel regulation-panel"><h2>{{ t('mainRegulations.title') }}</h2>
      <div class="vehicle-fields">
        <a-form-item field="regulationRegion" :rules="required(t('mainRegulations.region'))"><template #label><AppFieldLabel colon :text="t('mainRegulations.region')" /></template><a-select :model-value="form.regulationRegion || undefined" allow-search allow-clear :aria-label="t('mainRegulations.region')" :placeholder="t('taskExecution.select')" @update:model-value="changeScope('regulationRegion', $event)"><a-option v-for="region in REGULATION_REGIONS" :key="region" :value="region" :label="t(`templates.regions.${region}`)">{{ t(`templates.regions.${region}`) }}</a-option></a-select></a-form-item>
        <a-form-item field="regulationCountry" :rules="required(t('mainRegulations.country'))"><template #label><AppFieldLabel colon :text="t('mainRegulations.country')" /></template><a-select :model-value="form.regulationCountry || undefined" allow-search allow-clear :disabled="!form.regulationRegion" :aria-label="t('mainRegulations.country')" :placeholder="t('taskExecution.select')" @update:model-value="changeScope('regulationCountry', $event)"><a-option v-for="country in countries" :key="country" :value="country" :label="t(`templates.countries.${country}`)">{{ t(`templates.countries.${country}`) }}</a-option></a-select></a-form-item>
      </div>
      <div class="regulation-rows">
        <p v-if="form.lawRows.some(row => protectedLaws.has(row.law))" class="regulation-hint">{{ t('mainRegulations.protected') }}</p>
        <div v-for="(row,index) in form.lawRows" :key="row.id" class="regulation-row">
          <a-form-item :field="`lawRows.${index}.law`" :hide-label="index > 0" :hide-asterisk="index > 0" :class="{ 'regulation-continuation': index > 0 }" :rules="lawRules(index)"><template v-if="index === 0" #label><AppFieldLabel colon :text="t('mainRegulations.law')" /></template><a-select :model-value="row.law || undefined" allow-search allow-clear :disabled="!form.regulationCountry || protectedLaws.has(row.law)" :aria-label="`${t('mainRegulations.law')} ${index + 1}`" :placeholder="t('taskExecution.select')" @update:model-value="setLaw(index,$event)"><a-option v-for="law in regulationOptions" :key="law.platformId" :value="law.id" :label="`${law.id} ${law.name}`" :disabled="form.lawRows.some(other => other.id !== row.id && other.law === law.id)">{{ law.id }} · {{ law.name }}</a-option></a-select></a-form-item>
          <a-tooltip :content="t('mainRegulations.limit')" :disabled="form.lawRows.length < MAX_TASK_REGULATIONS"><a-button class="app-btn-neutral regulation-row-action" shape="square" :disabled="busy || !form.regulationCountry || form.lawRows.length >= MAX_TASK_REGULATIONS" :aria-label="t('mainRegulations.add', { row: index + 1 })" @click="addLaw(index)"><IconPlus /></a-button></a-tooltip>
          <a-button v-if="form.lawRows.length > 1" class="app-btn-neutral regulation-row-action" shape="square" :disabled="busy || protectedLaws.has(row.law)" :aria-label="t('mainRegulations.remove', { row: index + 1 })" @click="removeLaw(index)"><IconMinus /></a-button>
        </div>
        <p v-if="form.regulationCountry && !regulationOptions.length" class="regulation-alert">{{ t('mainRegulations.noLaws') }}</p>
      </div>
    </section>
    <section class="execution-panel"><h2>{{ t('executionDetail.subtaskInfo') }}</h2>
      <div class="task-table-scroll"><table class="task-table"><thead><tr><th v-for="title in [t('taskExecution.types'), t('taskExecution.date'), t('projects.executor'), t('projects.reviewer'), t('executionTable.template')]" :key="title" scope="col"><span class="required-mark" aria-hidden="true">*</span> {{ title }}</th></tr></thead><tbody>
        <tr v-for="(task,index) in form.tasks" :key="task.code">
          <td><a-checkbox v-model="task.enabled" :class="{ 'mandatory-checkbox': task.code === 'vehicle' }" :disabled="task.code === 'vehicle'" @change="formRef?.clearValidate([`tasks.${index}.target`, `tasks.${index}.template`, `tasks.${index}.executor`, `tasks.${index}.reviewer`])">{{ label(task.code) }}</a-checkbox></td>
          <td><a-form-item :field="`tasks.${index}.target`" hide-label :hide-asterisk="true" :rules="task.enabled ? required(t('taskExecution.date')) : []"><a-date-picker allow-clear v-model="task.target" :aria-label="`${label(task.code)} ${t('taskExecution.date')}`" :aria-required="task.enabled" :disabled="!task.enabled" /></a-form-item></td>
          <td v-for="personField in (['executor', 'reviewer'] as const)" :key="personField"><a-form-item :field="`tasks.${index}.${personField}`" hide-label :hide-asterisk="true" :rules="task.enabled ? required(t(`projects.${personField}`)) : []"><a-select v-model="task[personField]" allow-search allow-clear :aria-label="`${label(task.code)} ${t(`projects.${personField}`)}`" :aria-required="task.enabled" :disabled="!task.enabled" :placeholder="t('taskExecution.select')"><a-option v-for="person in personOptions" :key="person" :value="person">{{ person }}</a-option></a-select></a-form-item></td>
          <td><a-form-item v-if="task.code === 'vehicle'" :field="`tasks.${index}.template`" hide-label :hide-asterisk="true" :rules="task.enabled ? required(t('executionTable.template')) : []"><a-select class="execution-template-select" allow-clear v-model="task.template" :aria-label="`${label(task.code)} ${t('executionTable.template')}`" :aria-required="task.enabled" :disabled="!task.enabled" :placeholder="t('taskExecution.select')"><template #label><span class="execution-template-option"><span class="execution-template-name" :title="vehicleTemplates.find(option => option.id === task.template)?.name">{{ vehicleTemplates.find(option => option.id === task.template)?.name }}</span><span class="execution-template-version">{{ vehicleTemplates.find(option => option.id === task.template)?.version }}</span></span></template><a-option v-for="template in vehicleTemplates" :key="template.id" :value="template.id" :label="`${template.name} · ${template.version}`"><span class="execution-template-option"><span class="execution-template-name" :title="template.name">{{ template.name }}</span><span class="execution-template-version">{{ template.version }}</span></span></a-option></a-select></a-form-item><span v-else>- -</span></td>
        </tr>
      </tbody></table></div>
    </section>
  </a-form>
<template #footer><a-space class="execution-footer"><a-button class="app-btn-neutral" :disabled="busy" @click="requestClose">{{ t('taskExecution.cancel') }}</a-button><a-button class="app-btn-neutral" :loading="busy" :disabled="!canSave" @click="save(false)">{{ t('taskExecution.draft') }}</a-button><a-button type="primary" :loading="busy" :disabled="!canSave" @click="save(true)">{{ t('taskExecution.submit') }}</a-button></a-space></template>
</a-drawer>
<ConfirmDialog :visible="!!scopeChange" :title="t('mainRegulations.changeTitle')" :description="t('mainRegulations.changeDescription')" @update:visible="scopeChange = undefined" @confirm="applyScopeChange" />
<ConfirmDialog :visible="noLawsVisible" icon="warning" single :title="t('mainRegulations.noLawsTitle')" :description="[t('mainRegulations.noLawsDesc', noLawsScope), t('mainRegulations.noLawsDescAdmin', noLawsScope)]" @update:visible="!$event && (noLawsVisible = false)" @confirm="noLawsVisible = false" />
<ConfirmDialog :visible="leaveVisible" unsaved :title="t('projects.taskCreate.unsaved')" @update:visible="leave(false)" @confirm="leave(true)" />
</template>
<style scoped>
:global(.arco-drawer:has(.execution-form)) { background: var(--app-fill-1); }
:global(.arco-drawer:has(.execution-form) .arco-drawer-header) { box-sizing: border-box; height: 56px; background: var(--app-surface); flex: none; }
:global(.arco-drawer:has(.execution-form) .arco-drawer-title) { font-size: var(--mt-ds-font-title); font-weight: var(--mt-ds-weight-title); line-height: var(--mt-ds-line-title); }
:global(.arco-drawer:has(.execution-form) .arco-drawer-body) { padding: var(--mt-ds-space-4); background: var(--app-fill-1); overflow-y: auto; overflow-x: hidden; }
:global(.arco-drawer:has(.execution-form) .arco-drawer-footer) { background: var(--app-surface); flex: none; }
:global(.arco-drawer:has(.execution-form).slide-right-drawer-leave-active) { transition-timing-function: linear; }
.execution-form { --execution-label-width: 6em; display: flex; flex-direction: column; gap: var(--mt-ds-space-3); min-width: 0; }
.execution-panel { background: var(--app-surface); padding: var(--mt-ds-space-4); border-radius: var(--mt-ds-control-radius); }
h2 { font-size: var(--mt-ds-font-title); line-height: var(--mt-ds-line-title); font-weight: var(--mt-ds-weight-title); margin: 0 0 var(--mt-ds-space-3); }
.vehicle-fields { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--mt-ds-space-4) var(--mt-ds-space-6); }
.vehicle-fields :deep(.arco-form-item) { display: grid; grid-template-columns: var(--execution-label-width) minmax(0, 400px); column-gap: var(--mt-ds-space-2); width: auto; max-width: 100%; }
.vehicle-fields :deep(.arco-form-item-label-col) { display: flex; justify-content: flex-end; text-align: right; margin: 0; line-height: var(--mt-ds-control-height); }
.vehicle-fields :deep(.arco-form-item-wrapper-col) { width: 400px; max-width: 100%; }
.task-types-label { display: flex; align-items: baseline; gap: 4px; margin-top: var(--mt-ds-space-4); }
.required-mark { color: var(--app-color-danger); }
.task-options { margin-top: var(--mt-ds-space-3); }
.task-option { display: grid; grid-template-columns: 100px minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: var(--mt-ds-space-4); padding: var(--mt-ds-space-4) 0; border-top: 1px solid var(--app-divider); }
:deep(.arco-form-item) { width: 400px; max-width: 100%; min-width: 0; margin: 0; }
:deep(.arco-form-item-content-flex), :deep(.arco-form-item-wrapper-col) { min-width: 0; }
:deep(.arco-select), :deep(.arco-picker) { width: 100%; }
.execution-footer { display: flex; justify-content: flex-end; width: 100%; }

.task-option :deep(.arco-form-item) { width: 100%; max-width: 100%; }
@media (max-width: 600px) {
  .task-option { grid-template-columns: 1fr; align-items: start; }
}

.task-table-scroll { overflow-x: auto; }
.task-table { width: 100%; min-width: 1000px; table-layout: fixed; border-collapse: separate; border-spacing: 0; }
.task-table th, .task-table td { padding: 8px 12px; text-align: left; font-weight: var(--mt-ds-weight-body); border-bottom: 1px solid var(--app-divider); }
.task-table th { height: 50px; background: var(--app-table-header); }
.task-table td { height: 50px; vertical-align: top; }
.task-table th:first-child { width: 120px; }
.task-table th:nth-child(2) { width: 180px; }
.task-table td:first-child :deep(.arco-checkbox) { min-height: var(--mt-ds-control-height); align-items: center; }
/* 必选分项（车型配置）的禁用仅用于防止取消勾选，属已选中项：文本用正文色 Text-1，
   与其余分项一致；Arco 禁用态标签为灰字，须同时覆盖 -webkit-text-fill-color（2026-12-24 用户纠偏）。 */
.task-table :deep(.arco-checkbox-disabled.mandatory-checkbox .arco-checkbox-label) { color: var(--color-text-1); -webkit-text-fill-color: var(--color-text-1); }
.task-table td>span { display: inline-flex; align-items: center; min-height: var(--mt-ds-control-height); }
.task-table :deep(.arco-form-item) { width: 100%; }
.execution-template-option { display: flex; align-items: center; justify-content: space-between; gap: var(--mt-ds-space-3); width: 100%; min-width: 0; }
.execution-template-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.execution-template-version { flex-shrink: 0; color: var(--color-text-3); }
:global(.arco-select-option:has(.execution-template-option) .arco-select-option-content) { display: block; flex: 1; min-width: 0; width: 100%; }
.execution-template-select :deep(.arco-select-view-value) { flex:1; min-width:0; width:100%; }
.regulation-rows { margin-top: var(--mt-ds-space-4); display: flex; flex-direction: column; gap: var(--mt-ds-space-3); }
.regulation-row { display: flex; align-items: flex-start; gap: var(--mt-ds-space-2); }
.regulation-row :deep(.arco-form-item) { display: grid; grid-template-columns: var(--execution-label-width) minmax(0,400px); gap: var(--mt-ds-space-2); width: auto; }
.regulation-row :deep(.arco-form-item-label-col) { display: flex; justify-content: flex-end; text-align: right; margin: 0; line-height: var(--mt-ds-control-height); }
.regulation-row :deep(.arco-form-item-wrapper-col) { width: 400px; max-width: 100%; }
.regulation-row :deep(.arco-form-item) { min-width: 0; flex-shrink: 1; }
.regulation-hint { color: var(--color-text-3); margin: 0; }
/* 国家下无法规：红色提醒，位于法规编号控件下方并与其左对齐（2026-12-17 用户裁决）——
   复用 .regulation-row form-item 的 grid（label 列 + gap + 控件列），空占位对齐控件列起点。 */
.regulation-alert {
  display: grid;
  grid-template-columns: var(--execution-label-width) minmax(0, 400px);
  gap: var(--mt-ds-space-2);
  color: var(--app-color-danger);
  margin: 0;
}
.regulation-alert::before { content: ''; }
.execution-form:lang(en) { --execution-label-width: 10em; }
.vehicle-fields :deep(.arco-form-item-label), .regulation-row :deep(.arco-form-item-label) { justify-content: flex-end; white-space: nowrap; }
.regulation-row :deep(.arco-form-item-wrapper-col) { grid-column: 2; }
.regulation-row-action { width: var(--mt-ds-control-height); height: var(--mt-ds-control-height); flex: 0 0 var(--mt-ds-control-height); padding: 0; }
</style>
