import { toRaw } from 'vue';
/** Browser-only workspace adapter. A server adapter replaces this boundary in connected mode. */
export interface WorkspaceSnapshot { schema: 1; revision: number; savedAt: string; data: Record<string, unknown> }
const DATABASE = 'hmg-business-workspace';
export function openWorkspaceDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Workspace database is blocked'));
  });
}
export async function readWorkspace(): Promise<WorkspaceSnapshot | undefined> {
  const db = await openWorkspaceDatabase();
  try { return await new Promise((resolve, reject) => {
    const tx = db.transaction('workspace', 'readonly');
    const request = tx.objectStore('workspace').get('current');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }); } finally { db.close(); }
}
export async function writeWorkspace(snapshot: WorkspaceSnapshot, expectedRevision: number): Promise<void> {
  const db = await openWorkspaceDatabase();
  try { await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('workspace', 'readwrite');
    const store = tx.objectStore('workspace');
    let conflict = false;
    const current = store.get('current');
    current.onsuccess = () => {
      if ((current.result?.revision ?? 0) !== expectedRevision) { conflict = true; tx.abort(); return; }
      store.put(snapshot, 'current');
    };
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(conflict ? new Error('WORKSPACE_CONFLICT') : tx.error || new Error('Workspace write failed'));
  }); } finally { db.close(); }
}
// Blob URLs expire at refresh. Store the underlying Blob, then issue fresh URLs on restore.
const packedUrls = new Map<string, Blob>();
// Preserve shared pinned schemas when cloning a large workspace. Only object URLs need async I/O.
function copyWorkspace(value: unknown, packing: boolean, pending: Promise<void>[], seen = new WeakMap<object, unknown>()): unknown {
  if (value instanceof Blob) return value;
  if (packing && typeof value === 'string' && value.startsWith('blob:')) {
    const container = { __hmgObjectUrl: packedUrls.get(value) };
    if (!container.__hmgObjectUrl) pending.push(fetch(value).then(async response => {
      if (!response.ok) throw new Error('Attachment is unavailable');
      container.__hmgObjectUrl = await response.blob();
      packedUrls.set(value, container.__hmgObjectUrl);
    }));
    return container;
  }
  if (!value || typeof value !== 'object') return value;
  // Publishing a snapshot is not a reactive read. Avoid proxy traversal and retain shared schemas.
  const raw = toRaw(value);
  if (raw !== value) return copyWorkspace(raw, packing, pending, seen);
  if (seen.has(value)) return seen.get(value);
  const source = value as Record<string, unknown>;
  if (!packing && source.__hmgObjectUrl instanceof Blob) {
    const url = URL.createObjectURL(source.__hmgObjectUrl);
    packedUrls.set(url, source.__hmgObjectUrl);
    return url;
  }
  if (Array.isArray(value)) {
    const list: unknown[] = [];
    seen.set(value, list);
    for (const child of value) list.push(copyWorkspace(child, packing, pending, seen));
    return list;
  }
  const result: Record<string, unknown> = {};
  seen.set(value, result);
  for (const key of Object.keys(source)) if (key !== '__proto__') result[key] = copyWorkspace(source[key], packing, pending, seen);
  return result;
}
export async function packWorkspace(value: unknown): Promise<unknown> {
  const pending: Promise<void>[] = [];
  const result = copyWorkspace(value, true, pending);
  if (pending.length) await Promise.all(pending);
  return result;
}
export function unpackWorkspace(value: unknown): unknown {
  return copyWorkspace(value, false, []);
}
