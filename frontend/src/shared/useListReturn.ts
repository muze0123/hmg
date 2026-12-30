import { isRef, nextTick, onBeforeUnmount, watch, type Ref } from 'vue';
import { useRouter } from 'vue-router';

// Only retain list controls for the current detail visit, never business rows.
interface ReturnState {
  path: string;
  page: number;
  controls: Record<string, unknown>;
}
let pending: ReturnState | undefined;

export function useListReturn(
  page: Ref<number>, pageSize: Ref<number>, count: () => number,
  controls: Record<string, object>, loading?: Ref<boolean>,
) {
  const router = useRouter();
  const path = router.currentRoute.value.path;
  const isChild = (target: string) => path === '/workbench'
    ? /^\/tasks\/[^/]+\/[^/]+/.test(target)
    : target.startsWith(path + '/');
  const fields: Record<string, object> = { pageSize, ...controls };
  const saved = pending;
  if (saved?.path === path) {
    pending = undefined;
    for (const [key, field] of Object.entries(fields)) {
      if (isRef(field)) field.value = saved.controls[key];
      else Object.assign(field, saved.controls[key]);
    }
    // Apply after tab/filter watchers and any initial asynchronous data load.
    const restore = () => { page.value = Math.min(saved.page, Math.max(1, Math.ceil(count() / pageSize.value))); };
    if (loading?.value) watch(loading, busy => { if (!busy) restore(); }, { once: true, flush: 'post' });
    else void nextTick(restore);
  }

  onBeforeUnmount(() => {
    if (!isChild(router.currentRoute.value.path)) return;
    const snapshot = Object.fromEntries(Object.entries(fields).map(([key, field]) =>
      [key, isRef(field) ? field.value : { ...field }]));
    pending = { path, page: page.value, controls: snapshot };
    const stop = router.afterEach((to, _from, failure) => {
      if (failure || isChild(to.path)) return;
      if (to.path !== path) pending = undefined;
      stop();
    });
  });
}
