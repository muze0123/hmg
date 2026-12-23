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
export async function packWorkspace(value: unknown): Promise<unknown> {
  if (value instanceof Blob) return value;
  if (typeof value === 'string' && value.startsWith('blob:')) {
    let blob = packedUrls.get(value);
    if (!blob) { const response = await fetch(value); if (!response.ok) throw new Error('Attachment is unavailable'); blob = await response.blob(); packedUrls.set(value, blob); }
    return { __hmgObjectUrl: blob };
  }
  if (Array.isArray(value)) return Promise.all(value.map(packWorkspace));
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) result[key] = await packWorkspace(child);
    return result;
  }
  return value;
}
export function unpackWorkspace(value: unknown): unknown {
  if (value instanceof Blob) return value;
  if (Array.isArray(value)) return value.map(unpackWorkspace);
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    if (object.__hmgObjectUrl instanceof Blob) {
      const url = URL.createObjectURL(object.__hmgObjectUrl); packedUrls.set(url, object.__hmgObjectUrl); return url;
    }
    return Object.fromEntries(Object.entries(object).map(([key, child]) => [key, unpackWorkspace(child)]));
  }
  return value;
}
