<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
interface ProcessingEvent { action: string; actor: string | null; time: string; opinion?: string | null }
const props = defineProps<{ events: readonly ProcessingEvent[]; name: string; reviewer?: string | null }>();
const { t, te, locale } = useI18n();
const actions: Record<string, string> = { 'workflow-not-required':'workflowNotRequired', create:'created', created:'created', draft:'draft', submit:'submitted', submitted:'submitted', review:'submitted', approve:'approved', approved:'approved', reject:'rejected', rejected:'rejected', withdraw:'withdraw' };
const orderedEvents = computed(() => props.events.map((event,index) => ({...event,index})).sort((a,b) => a.time.localeCompare(b.time) || a.index-b.index));
function actionLabel(action: string) {
  const key = actions[action] || action;
  return te(`templateDetail.${key}`) ? t(`templateDetail.${key}`) : action;
}
function description(event: ProcessingEvent) {
  let text = t('certificateLibrary.eventDescription', {actor:event.actor || '—',action:actionLabel(event.action),name:props.name});
  if (['submit','submitted','review'].includes(event.action) && props.reviewer) text += ' ' + t('timelineContent.waitReview',{actor:props.reviewer});
  return text;
}
function displayTime(value: string) {
  const date = new Date(value.includes('T') ? value : value.replace(' ','T'));
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(locale.value,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(date);
}
function opinionLabel(action: string) { return t(['reject','rejected'].includes(action) ? 'sections.rejectReason' : ['approve','approved'].includes(action) ? 'sections.note' : 'templates.approveOpinion'); }
</script>
<template>
  <a-empty v-if="!orderedEvents.length" :description="t('templateDetail.noEvents')" />
  <a-timeline v-else class="processing-timeline">
    <a-timeline-item v-for="event in orderedEvents" :key="event.index">
      <div class="timeline-heading"><strong>{{ actionLabel(event.action) }}</strong><time :datetime="event.time">{{ displayTime(event.time) }}</time></div>
      <p class="event-description">{{ description(event) }}</p>
      <p v-if="event.opinion?.trim()" class="event-comment"><AppFieldLabel context="detail" colon :text="opinionLabel(event.action)" /> {{ event.opinion }}</p>
    </a-timeline-item>
  </a-timeline>
</template>
<style scoped>
.timeline-heading { display:flex; align-items:center; flex-wrap:wrap; gap:var(--mt-ds-space-4); }
time { color:var(--color-text-3); }
.event-description { color:var(--color-text-1); line-height:var(--mt-ds-line-body); overflow-wrap:anywhere; }
.event-comment { white-space:pre-wrap; overflow-wrap:anywhere; }
:deep(.arco-timeline-item:not(.arco-timeline-item-last)) { padding-bottom:var(--mt-ds-space-6); }
</style>
