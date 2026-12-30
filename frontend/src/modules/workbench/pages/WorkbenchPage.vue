<script setup lang="ts">
import { completeTaskQuery } from '../../../app/practiceTasks';
import { useListReturn } from '../../../shared/useListReturn';
import { formatPercentage } from '../../../shared/percentage';
import { isTaskStatus } from '../../../shared/taskLifecycle';
import AppPagination from '../../../design/components/AppPagination.vue';
import { watch, computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { Message } from '@arco-design/web-vue';
import AppListToolbar from '../../../design/components/AppListToolbar.vue';
import WorkbenchChart from '../components/WorkbenchChart.vue';
import { donut, bars, type ChartPalette } from '../data/charts';
import { useI18n } from 'vue-i18n';
import { taskMetrics, sectionMetrics, subtaskMetrics, materials, groups, workRows, workRowActions, withdrawWorkTask, activities, STATUS_CODES, WORK_TASK_TYPES, WORK_TYPE_KEYS, ACTIVITY_MODULE_KEYS, type Metric, type WorkRow, type WorkTaskKind, type WorkAction } from '../data/workbench';
import { childDisplayStatus, isReturnedForRevision } from '../../projects/data/suspension';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import { statusRole } from '../../../shared/status';
const { t, locale } = useI18n();
const router = useRouter();

const themeVersion = ref(0);
let observer: MutationObserver;
onMounted(()=>{ observer=new MutationObserver(()=>themeVersion.value++); observer.observe(document.body,{attributes:true,attributeFilter:['arco-theme']}); themeVersion.value++; });
onBeforeUnmount(()=>observer?.disconnect());
const palette = computed(()=>{ void themeVersion.value; const read=(key:string)=>{ const probe=document.createElement('span'); probe.style.color=`var(${key})`; document.body.append(probe); const color=getComputedStyle(probe).color; probe.remove(); return color; }; return {text:read('--app-text-primary'),muted:read('--app-text-secondary'),surface:read('--app-surface-container'),track:read('--app-fill-1'),border:read('--app-divider'),primary:read('--app-color-primary'),success:read('--app-color-success'),danger:read('--app-color-danger'),warning:read('--app-color-warning'),neutral:read('--app-text-muted'),accent:read('--chart-series-4')} as ChartPalette; });
const label=(code:string)=>isTaskStatus(code) ? t(`taskStatus.${code}`) : t(`wb.${code}`);
const chartSummary=(rows: Metric[])=>rows.map(r=>`${label(r.code)} ${r.value}`).join(', ');
const materialOption = computed(() => {
  const values = materials.flatMap(row => [row.ready, row.pass]);
  const names = materials.flatMap(row => [ `${label(row.code)} / ${label('ready')}`, `${label(row.code)} / ${label('pass')}` ]);
  return {
    animation: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    aria: { enabled: true },
    grid: { left: 0, right: 42, top: 8, bottom: 8 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, backgroundColor: palette.value.surface, borderColor: palette.value.border, textStyle: { color: palette.value.text }, formatter: (params: { dataIndex: number }[]) => { const index = params[0]?.dataIndex ?? 0; return `${names[index]}: ${formatPercentage(values[index]!)}`; } },
    xAxis: { type: 'value', min: 0, max: 100, show: false },
    yAxis: { type: 'category', inverse: true, data: names, show: false },
    series: [
      { type: 'bar', barWidth: 8, showBackground: true, backgroundStyle: { color: palette.value.track, borderRadius: 4 }, data: values.map((value,index) => ({ value, itemStyle: { color: index % 2 ? palette.value.success : palette.value.primary, borderRadius: 4 } })) },
      { type: 'bar', barWidth: 8, barGap: '-100%', silent: true, tooltip: { show: false }, itemStyle: { color: 'transparent' }, data: values.map(() => 100), label: { show: true, position: 'right', distance: 12, color: palette.value.muted, formatter: (params: { dataIndex: number }) => `${formatPercentage(values[params.dataIndex]!)}` } },
    ],
  };
});
const search = ref('');
const status = ref('');
const pendingStatusCodes = STATUS_CODES.filter(code => !(['completed', 'withdrawn', 'voided'] as string[]).includes(code));
const taskType = ref('');
/** 待办任务筛选（2026-12-17 用户裁决）：状态筛选与列显示同为派生口径（主任务撤回后按已撤回筛选命中，按原状态筛不出，所见即所得）；任务类型可选筛选；搜索覆盖编号 / 名称 / 法规。 */
const filtered = computed(()=>workRows.value.filter(r=>(!status.value||childDisplayStatus(r.project || r.projectId || '', r.status)===status.value)&&(!taskType.value||r.type===taskType.value)&&`${r.project} ${r.name} ${r.regulation}`.toLowerCase().includes(search.value.trim().toLowerCase())));

interface QueueColumn { title: string; dataIndex: string; slotName?: string; width?: number; fixed?: 'right'; ellipsis?: boolean }
/** 待办任务列（2026-12-16 用户裁决）：任务类型列；列宽按内容单行显示调整（不换行，超长省略悬停可见）；操作列固定右侧。 */
const COLUMN_WIDTHS: Record<string, number> = { dimension:110, projectId: 160, name: 260, type: 110, regulation: 130, status: 110, date: 130, action: 100 };
const columns = computed<QueueColumn[]>(()=>{
  const list: { key: 'projectId' | 'name' | 'type' | 'regulation' | 'status' | 'date' | 'action' | 'dimension'; label: string }[] = [
    { key: 'projectId', label: t('wb.projectId') },
    { key: 'name', label: t('wb.name') },
    { key: 'type', label: t('wb.taskType') },
    { key: 'dimension', label: t('wb.dimension') },
    { key: 'regulation', label: t('wb.regulation') },
    { key: 'status', label: t('wb.status') },
    { key: 'date', label: t('vehicle.end') },
    { key: 'action', label: t('wb.action') },
  ];
  return list.map(({key,label})=>({title:label,dataIndex:key,slotName:key==='type'||key==='status'||key==='action'||key==='dimension'?key:undefined,width:COLUMN_WIDTHS[key],ellipsis:key==='name',fixed:key==='action'?('right' as const):undefined}));
});
/** 待办任务操作（2026-12-16 用户裁决）：与任务执行子项行操作同一规则；主任务撤回（已撤回闩锁）不渲染操作。 */
function rowActions(row: WorkRow): { action: WorkAction; actions: WorkAction[] } {
  const entry = workRowActions.value.find(item => item.id === row.id);
  return { action: 'execute', actions: entry?.actions ?? [] };
}
function displayStatus(row: WorkRow) { return childDisplayStatus(row.project || row.projectId || '', row.status); }
function typeLabel(kind: WorkTaskKind) { return t(WORK_TYPE_KEYS[kind]); }
/** 待办操作跳转：执行/编辑进对应任务执行模块（与执行列表路由一致）。 */
function runAction(row: WorkRow, action: WorkAction) {
  if (action === 'withdraw') { withdrawRow.value = row; return; }
  const module = row.type === 'reports' ? 'reports' : row.type;
  void router.push({path:`/tasks/${module}/${row.id}/${action}`,query:row.dimension?{scope:row.dimension}:undefined});
}
const withdrawRow = ref<WorkRow>();
function confirmWithdrawal() {
  const row = withdrawRow.value;
  if (!row) return;
  if (withdrawWorkTask(row.type, row.id)) Message.success(t('taskWithdrawal.childSuccess'));
  else Message.warning(t('taskWithdrawal.changed'));
  withdrawRow.value = undefined;
}
/** 最近动态最多展示 5 行（2026-11-12 用户裁决）。 */
const ACTIVITY_LIMIT = 5;
const pageSize = ref(10) /* 2026-12-16 用户修正：任务待办区恢复默认 10 条/页，其余分页器保持 20 */;
const page = ref(1);
watch(filtered, () => { page.value = 1; });
watch([status, taskType], () => {
  if (search.value.trim() || !status.value || !taskType.value) return;
  const grouped = taskType.value !== 'vehicle' && ['active','pending'].includes(status.value);
  // Returned legal records are handled from their section, not a standalone to-do.
  if (taskType.value !== 'vehicle' && status.value === 'rejected') return;
  completeTaskQuery('child', {status:status.value}, filtered.value.length, 'pending',taskType.value,grouped);
});
useListReturn(page, pageSize, () => filtered.value.length, { search, status, taskType });
</script>
<template>
  <main class="workbench" :aria-label="t('wb.title')">
    
    <section class="summary" :aria-label="t('wb.projects')">
      <div class="summary-total"><div class="total-copy"><span>{{ t('wb.projects') }}</span><strong>{{ taskMetrics.reduce((sum, row) => sum + row.value, 0) }}</strong><span>{{ t('wb.completion') }} <b>{{ formatPercentage((taskMetrics.find(row => row.code === 'completed')?.value || 0) / (taskMetrics.reduce((sum, row) => sum + row.value, 0) || 1) * 100) }}</b></span></div><div class="total-distribution"><div class="stack"><span v-for="item in taskMetrics" :key="item.code" :style="{flex:item.value,background:palette[item.tone as keyof ChartPalette]}" :title="`${label(item.code)} ${item.value}`"/></div><div class="stack-labels"><span v-for="item in taskMetrics" :key="item.code">{{ label(item.code) }} <b>{{ item.value }}</b></span></div></div></div>
      <div v-for="item in taskMetrics" :key="item.code" class="summary-stat" :style="{borderTopColor:palette[item.tone as keyof ChartPalette]}"><span>{{ label(item.code) }}</span><strong>{{ item.value }}</strong></div>
    </section>
    <!-- 快捷入口已按 2026-12-16 用户裁决移除。 -->
    <div class="analytics">
      <section class="panel project-chart"><h2>{{ t('wb.distribution') }}</h2><WorkbenchChart :option="donut(taskMetrics,label,t('wb.total'),palette)" :summary="chartSummary(taskMetrics)"/></section>
      <section class="panel material-panel"><h2>{{ t('wb.materials') }}</h2><div class="material-comparison"><div class="material-labels"><div v-for="item in materials" :key="item.code" class="material-label-group"><span class="material-category">{{ label(item.code) }}</span><div class="material-metric-labels"><span>{{ label('ready') }}</span><span>{{ label('pass') }}</span></div></div></div><WorkbenchChart :option="materialOption" :summary="materials.map(r=>`${label(r.code)} ${label('ready')} ${formatPercentage(r.ready)}, ${label('pass')} ${formatPercentage(r.pass)}`).join('; ')"/></div></section>
      <section class="panel"><h2>{{ t('wb.tasks') }}</h2><WorkbenchChart :option="donut(sectionMetrics,label,t('wb.total'),palette)" :summary="chartSummary(sectionMetrics)"/></section>
      <section v-for="group in groups.slice(0,2)" :key="group.code" class="panel"><h2>{{ label(group.code) }}</h2><WorkbenchChart :option="bars(group.rows,label,palette,t('wb.items'))" :summary="chartSummary(group.rows)"/></section>
      <section class="panel"><h2>{{ t('wb.audits') }}</h2><WorkbenchChart :option="donut(subtaskMetrics,label,t('wb.total'),palette)" :summary="chartSummary(subtaskMetrics)"/></section>
      <section class="panel"><h2>{{ t('wb.regions') }}</h2><WorkbenchChart :option="bars(groups[2]!.rows,label,palette,t('wb.regulationsUnit'))" :summary="chartSummary(groups[2]!.rows)"/></section>
      <section class="panel"><h2>{{ t('wb.certificates') }}</h2><div class="certificates"><div v-for="kind in ['vehicle','part']" :key="kind"><h3>{{ label(kind) }}</h3><a-empty :description="t('wb.noCertificate')" /></div></div></section>
    </div>
    <div class="bottom-grid"><section class="panel queue"><AppListToolbar :title="t('wb.todo')" :summary="t('wb.queueCount', {count: filtered.length})"/><!-- 筛选（2026-12-16 用户裁决）：无字段标签、无查询/重置按钮，控件实时过滤；可清除选择即恢复。 --><div class="queue-filters"><a-input-search v-model="search" allow-clear :placeholder="t('wb.search')" :aria-label="t('wb.search')"/><a-select v-model="status" allow-clear :aria-label="t('wb.status')" :placeholder="t('wb.all')"><a-option v-for="code in pendingStatusCodes" :key="code" :value="code">{{ t(`taskStatus.${code}`) }}</a-option></a-select><a-select v-model="taskType" allow-clear :aria-label="t('wb.taskType')" :placeholder="t('wb.allTypes')"><a-option v-for="kind in WORK_TASK_TYPES" :key="kind" :value="kind">{{ typeLabel(kind) }}</a-option></a-select></div><a-table :columns="columns" :data="filtered.slice((page - 1) * pageSize, page * pageSize)" row-key="key" :pagination="false" :bordered="false" :scroll="{x:1000}"><template #dimension="{record}">{{ record.dimension ? t(record.dimension==='section'?'mergedExecution.sectionTab':'mergedExecution.legalTab') : '—' }}</template><template #type="{record}"><span class="queue-type">{{ typeLabel(record.type) }}</span></template><template #status="{record}"><AppStatusTag :role="statusRole(displayStatus(record), 'workbench')" :label="isReturnedForRevision(record.project || record.projectId || '', record.status, record.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${displayStatus(record)}`)"/></template><!-- 操作与任务执行子项一致（2026-12-16 用户裁决）：主任务撤回（已撤回闩锁）不渲染操作按钮，保持 - - 占位；其余按行状态渲染。 --><template #action="{record}"><span v-if="!rowActions(record).actions.length" class="wb-noop">- -</span><div v-else class="row-actions"><button v-for="action in rowActions(record).actions" :key="action" type="button" @click="runAction(record, action)">{{ action==='submit' ? t('vehicle.submit') : t(`sections.${action}`) }}</button></div></template><template #empty><a-empty :description="search.trim() || status || taskType ? t('designSystem.listNoMatch') : t('designSystem.listEmpty')"/></template></a-table><AppPagination v-model:current="page" v-model:page-size="pageSize" :total="filtered.length" /></section><section class="panel activity-panel"><h2>{{ t('wb.activity') }}</h2><ul v-if="activities.length" class="activity-list" :aria-label="t('wb.activity')"><li v-for="item in activities.slice(0, ACTIVITY_LIMIT)" :key="item.id" class="activity-row"><span class="activity-main"><span class="activity-module">【{{ t(ACTIVITY_MODULE_KEYS[item.module]) }}】</span><span class="activity-action">{{ t(`wb.${item.action}`) }}</span><span class="activity-content"><span class="activity-actor">{{ item.actor }}</span> <span class="activity-verb">{{ t(`wb.activityVerb.${item.action}`) }}</span> <span class="activity-target">{{ item.target }}</span></span></span><time class="activity-time" :datetime="item.time.replace(' ', 'T')">{{ item.time }}</time></li></ul><a-empty v-else :description="t('designSystem.empty')" /></section></div>
    <ConfirmDialog :visible="!!withdrawRow" :ok-text="t('taskWithdrawal.submissionAction')" :title="t('taskWithdrawal.submissionConfirm', { name: withdrawRow?.name || withdrawRow?.id })" :description="t('taskWithdrawal.childDescription')" @update:visible="!$event && (withdrawRow = undefined)" @confirm="confirmWithdrawal" />
  </main>
</template>
<style scoped>
/* 最近动态：逐行列表，结构为【功能模块】操作功能  操作内容（操作人名称 + 动作 + 内容）  时间。
   文字统一 400 字重（DESIGN.md · Data-list text weight），颜色全部走语义 Token。 */
.activity-list{list-style:none;margin:0;padding:0}
/* 待办任务筛选（2026-12-16 用户裁决）：无字段标签、无查询/重置按钮，控件实时过滤。
   输入 260px，两个下拉 160px，间距 12px，行下距 16px。 */
.queue-filters{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-bottom:16px}
.queue-filters>.arco-input-search{flex:0 0 260px}
.queue-filters :deep(> .arco-select){flex:0 0 160px}
@media(max-width:760px){.queue-filters{flex-direction:column;align-items:stretch}.queue-filters>.arco-input-search,.queue-filters>.arco-select{width:100%}}
/* 待办操作列（2026-12-16）：与任务执行列表同一行操作样式。 */
.wb-noop{color:var(--app-text-muted)}
.row-actions { display:flex; gap:var(--mt-ds-space-3); }
.row-actions button { padding:0; border:0; background:transparent; color:var(--app-color-primary); font:inherit; font-weight:400; cursor:pointer; }
.row-actions button:hover { text-decoration:underline; }
.row-actions button:focus-visible { outline:2px solid var(--app-color-primary); outline-offset:2px; }
.row-actions button:disabled { color: var(--color-text-4); cursor: not-allowed; }
.queue-type{font-weight:var(--mt-ds-weight-body)}
.activity-row{display:flex;align-items:baseline;gap:16px;padding:8px 0;border-bottom:1px solid var(--app-divider);font-size:var(--mt-ds-font-body);line-height:var(--mt-ds-line-body);font-weight:var(--mt-ds-weight-body);color:var(--app-text-primary)}
.activity-row:last-child{border-bottom:0;padding-bottom:0}
.activity-main{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 8px;min-width:0;flex:1 1 160px}
.activity-module{white-space:nowrap;font-weight:500}
.activity-action{white-space:nowrap;color:var(--app-color-primary);font-weight:400}
.activity-content{min-width:0}
.activity-actor{color:var(--app-text-primary);font-weight:500}
.activity-verb{white-space:nowrap}
.activity-target{color:var(--app-text-secondary);overflow-wrap:anywhere}
.activity-time{flex-shrink:0;margin-left:auto;white-space:nowrap;font-size:var(--mt-ds-font-caption);line-height:var(--mt-ds-line-caption);color:var(--app-text-muted)}
@media(max-width:480px){.activity-row{flex-wrap:wrap;gap:4px 8px}.activity-main{flex-basis:100%}.activity-time{margin-left:0}}
.material-comparison{display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px}.material-labels{display:grid;grid-template-rows:repeat(4,1fr);padding:8px 0}.material-label-group{display:grid;grid-template-columns:minmax(56px, max-content) max-content;gap:16px;align-items:center;font-size:12px;color:var(--app-text-secondary)}.material-category{text-align:right;max-width:140px;overflow-wrap:anywhere}.material-metric-labels{height:100%;display:grid;grid-template-rows:1fr 1fr;align-items:center;text-align:right}.material-metric-labels span{white-space:nowrap}@media(max-width:1200px){.material-panel{grid-column:1 / -1}}@media(max-width:480px){.material-comparison{gap:8px}.material-label-group{grid-template-columns:72px max-content;gap:8px}.material-category{max-width:72px}}

.workbench{display:grid;gap:12px;min-width:0;color:var(--app-text-primary);font-variant-numeric:tabular-nums}.summary{display:grid;grid-template-columns:minmax(360px,4fr) repeat(4,minmax(110px,1fr));grid-template-rows:repeat(2,minmax(112px,auto));gap:12px}.summary-total,.summary-stat,.panel{background:var(--app-surface-container);border-radius:var(--mt-ds-radius-card,4px);min-width:0}.summary-total{grid-row:span 2;display:flex;align-items:center;gap:24px;padding:24px;background:linear-gradient(115deg,var(--app-primary-light-bg),var(--app-surface-container))}.total-copy{display:flex;flex-direction:column;justify-content:space-between;align-self:stretch;gap:20px;flex-shrink:0}.total-copy>span:last-child{font-size:12px;color:var(--app-text-secondary)}.summary strong{font-size:32px;line-height:40px;font-weight:600}.total-distribution{flex:1;align-self:center;min-width:0}.stack{display:flex;height:12px;border-radius:6px;overflow:hidden}.stack-labels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:20px;font-size:12px;color:var(--app-text-secondary)}.stack-labels b{font-weight:400;color:var(--app-text-primary);margin-left:4px}.summary-stat{border-top:3px solid;padding:20px;display:flex;flex-direction:column;justify-content:center;gap:12px}.summary-stat>span{color:var(--app-text-secondary)}.panel{padding:var(--mt-ds-space-4)}h2{font-size:var(--mt-ds-font-title);line-height:var(--mt-ds-line-title);font-weight:var(--mt-ds-weight-title);margin:0 0 12px}h3{font-size:14px;font-weight:400;margin:0 0 16px}.analytics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.material-panel{grid-column:span 2}.bottom-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(360px,1fr);gap:12px}.queue :deep(th),.queue :deep(td),.queue :deep(.arco-tag){font-weight:400}.certificates{display:grid;grid-template-columns:1fr 1fr;gap:12px;height:240px;align-items:center}.certificates>div{padding:16px;background:var(--app-fill-1);border:1px solid var(--app-divider);min-width:0}.certificates :deep(.arco-empty){padding:20px 0}a:focus-visible{outline:2px solid var(--app-color-primary);outline-offset:2px}@media(max-width:1200px){.summary{grid-template-columns:repeat(4,minmax(0,1fr))}.summary-total{grid-column:span 4;grid-row:auto;min-height:200px}.analytics{grid-template-columns:repeat(2,minmax(0,1fr))}.material-panel{grid-column:span 1}.bottom-grid{grid-template-columns:1fr}}@media(max-width:760px){.summary{grid-template-columns:repeat(2,minmax(0,1fr))}.summary-total{grid-column:span 2;grid-row:auto;flex-direction:column;align-items:stretch;gap:16px}.total-copy{gap:12px}.total-distribution{align-self:stretch}.analytics{grid-template-columns:1fr}.certificates{height:auto}.summary-stat{padding:16px}}
@media(min-width:761px) and (max-width:1200px){.material-panel{grid-column:1 / -1}}
</style>
