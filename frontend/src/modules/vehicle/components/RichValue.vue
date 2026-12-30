<script setup lang="ts">
/**
 * 富文本字段值编辑器（所见即所得）。
 *
 * 基于 wangEditor，工具栏仿平台富文本样式，并按 2026-11-17 用户裁决移除
 * 加粗（bold）与斜体（italic）按钮——其余字体 / 字号 / 下划线 / 删除线 /
 * 颜色 / 背景色 / 对齐 / 列表 / 缩进 / 链接 / 图片 / 表格均保留。
 *
 * 数据兼容：历史富文本值是纯文本（如「技术参数已按产品参数表核对。」），
 * wangEditor 以 HTML 为内容模型；纯文本能被编辑器直接当作文本节点加载，
 * 只读态使用安全标签白名单保留正文、图片、链接和表格。
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch, type ShallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import { IconDown, IconUp, IconFullscreen, IconFullscreenExit } from '@arco-design/web-vue/es/icon';
import { DomEditor, i18nChangeLanguage, type IDomEditor } from '@wangeditor/editor';
import { Editor, Toolbar } from '@wangeditor/editor-for-vue';
import '@wangeditor/editor/dist/css/style.css';
import { isRichImage, readRichImage, RICH_IMAGE_MAX_BYTES, RICH_IMAGE_TYPES, safeRichHtml } from '../../task-execution/utils/richText';
const props = defineProps<{ matrix?: boolean; readonly: boolean; readonlyAsEditor?: boolean; collapsible?: boolean; label: string; inputId: string }>();
const value = defineModel<string>({ default: '' });
const { t, locale } = useI18n();
i18nChangeLanguage(locale.value === 'en-US' ? 'en' : 'zh-CN');

/** 选择器选项与文案走 i18n，编辑器本身的工具栏使用 wangEditor 内置图标。 */
const toolbarConfig = {
  toolbarKeys: props.matrix ? [
    'fontFamily','fontSize','|','underline','through','|','color','bgColor','|',
    {key:'group-justify',title:t('configurationMatrix.align'),menuKeys:['justifyLeft','justifyCenter','justifyRight','justifyJustify'],
      iconSvg:'<svg viewBox="0 0 16 16"><path d="M1 2h14v1.5H1zm0 3.5h9V7H1zM1 9h14v1.5H1zm0 3.5h9V14H1z"/></svg>'},
    'bulletedList','|','insertLink',
    {key:'group-image',title:t('configurationMatrix.image'),menuKeys:['insertImage','uploadImage'],
      iconSvg:'<svg viewBox="0 0 16 16"><path fill-rule="evenodd" d="M1 1h14v14H1zm1.5 1.5v10l3-4L8 11l3-5 2.5 4V2.5z"/><circle cx="5" cy="5" r="1.4"/></svg>'},
    'insertTable',
    {key:'group-more',title:t('configurationMatrix.more'),menuKeys:['numberedList','indent','delIndent','unLink'],
      iconSvg:'<svg viewBox="0 0 16 16"><circle cx="2" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="14" cy="8" r="1.5"/></svg>'},
  ] : [
    'fontFamily', 'fontSize',
    // bold / italic 按用户裁决移除（wangEditor 内建 key 为 bold / italic）
    'underline', 'through',
    'color', 'bgColor',
    // 对齐在此版本无 'justify' 组合键，展开为四个独立键
    'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyJustify',
    'bulletedList', 'numberedList',
    'indent', 'delIndent',
    'insertLink', 'unLink', 'insertImage', 'uploadImage', 'insertTable',
  ],
};
interface WangEditor { destroy?: () => void; isDestroyed?: boolean; getHtml?: () => string; enable?: () => void; disable?: () => void }
type InsertImage = (url: string, alt: string, href: string) => void;
const editorRef: ShallowRef<WangEditor | null> = shallowRef<WangEditor | null>(null);
const pendingImages = ref(0);
const imageBusy = computed(() => pendingImages.value > 0);
let disposed = false;
/** wangEditor's upload, paste and file-drop paths share this callback. */
async function uploadRichImage(file: File, insert: InsertImage) {
  if (props.readonly || disposed) return;
  if (!isRichImage(file)) { Message.error(t('richImages.unsupported')); return; }
  if (file.size > RICH_IMAGE_MAX_BYTES) { Message.error(t('richImages.tooLarge')); return; }
  const editor = editorRef.value;
  if (!editor || editor.isDestroyed) return;
  pendingImages.value++;
  try {
    const url = await readRichImage(file);
    if (!disposed && !editor.isDestroyed && editorRef.value === editor) insert(url, file.name, '');
  } catch {
    if (!disposed) Message.error(t('richImages.failed'));
  } finally { pendingImages.value--; }
}
defineExpose({ imageBusy });
const editorConfig = computed(() => ({
  placeholder: t('vehicleFill.richPlaceholder'),
  readOnly: props.readonly,
  autoFocus: false,
  MENU_CONF: {
    uploadImage: {
      allowedFileTypes: [...RICH_IMAGE_TYPES],
      maxFileSize: RICH_IMAGE_MAX_BYTES,
      base64LimitSize: 0,
      customUpload: uploadRichImage,
    },
  } as Record<string, unknown>,
}));

const preview = computed(() => safeRichHtml(value.value || ''));
const previewBody = ref<HTMLElement>();
const editorHost = ref<HTMLElement>();
const fullscreen = ref(false);
function documentIsFullscreen() { return document.fullscreenElement===editorHost.value; }
async function toggleFullscreen() {
  if (document.fullscreenElement===editorHost.value) await document.exitFullscreen();
  else await editorHost.value?.requestFullscreen();
}
const canFullscreen = document.fullscreenEnabled;
const imagePreview = ref('');
const previewLimit = 300;
const expandable = ref(false);
const expanded = ref(false);
watch([previewBody, preview], ([body], _, cleanup) => {
  imagePreview.value = '';
  expanded.value = false;
  expandable.value = false;
  if (!props.collapsible || !body) return;
  // Only decorate the sanitized preview. Never add controls to saved HTML.
  for (const image of body.querySelectorAll('img[src]')) {
    const frame = document.createElement('span');
    frame.className = 'rich-picture';
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label',t('configurationMatrix.preview'));
    button.onclick = event => {
      event.preventDefault();
      imagePreview.value = image.getAttribute('src') || '';
    };
    image.replaceWith(frame);
    frame.append(image,button);
  }
  const observer = new ResizeObserver(() => {
    expandable.value = body.offsetHeight > previewLimit;
  });
  observer.observe(body);
  cleanup(() => observer.disconnect());
}, { flush:'post' });

let initialHtml = '';
let initialModel = value.value;
let firstChange = true;
function handleCreated(editor: WangEditor) { editorRef.value = editor; initialHtml = editor.getHtml?.() || ''; initialModel = value.value; firstChange = true; }
function updateHtml(html: string) {
  if (props.readonly) return;
  // Opening an inline editor may normalize plain text/empty HTML; that is not a user edit.
  if (firstChange) { firstChange = false; if (html === initialHtml && value.value === initialModel) return; }
  value.value = html;
}
function destroyEditor() {
  const editor = editorRef.value;
  editorRef.value = null;
  if (editor && !editor.isDestroyed) {
    // wangEditor 5.1.x removes the listener but leaves its queued selection debounce alive.
    // Cancel it before destroying an inline editor during a parameter switch.
    const textarea = DomEditor.getTextarea(editor as IDomEditor) as unknown as { onDOMSelectionChange?: { cancel?: () => void } };
    textarea.onDOMSelectionChange?.cancel?.();
    editor.destroy?.();
  }
}
watch(() => props.readonly, readonly => {
  if (props.readonlyAsEditor) { if (readonly) editorRef.value?.disable?.(); else editorRef.value?.enable?.(); }
  else if (readonly) destroyEditor();
});
onBeforeUnmount(() => { disposed = true; destroyEditor(); });
</script>
<template>
  <div ref="editorHost" class="rich-value" :class="{'matrix-editor':matrix}" @fullscreenchange="fullscreen=documentIsFullscreen()">
    <template v-if="readonly && !readonlyAsEditor">
      <div :id="inputId" class="rich-preview" :class="{'detail-preview':collapsible}" :style="{maxHeight:collapsible && !expanded ? previewLimit+'px' : undefined}">
        <div ref="previewBody" v-html="preview || '—'" />
      </div>
      <a-image-preview v-if="imagePreview" :src="imagePreview" :visible="true" @update:visible="imagePreview=''" />
      <button v-if="expandable" type="button" class="rich-toggle" :aria-controls="inputId" :aria-expanded="expanded" @click="expanded=!expanded">
        {{ t(expanded ? 'configurationMatrix.collapseText' : 'configurationMatrix.expandText') }}
        <IconUp v-if="expanded" /><IconDown v-else />
      </button>
    </template>
    <template v-else>
      <div class="rich-toolbar-host">
        <Toolbar :editor="editorRef" :default-config="toolbarConfig" mode="default" />
        <button v-if="matrix && canFullscreen" type="button" class="rich-fullscreen" :disabled="readonly" :aria-label="t(fullscreen?'configurationMatrix.exitFullscreen':'configurationMatrix.fullscreen')" @click="toggleFullscreen">
          <IconFullscreenExit v-if="fullscreen" /><IconFullscreen v-else />
        </button>
      </div>
      <div :id="inputId" class="rich-editor-host" :aria-label="label">
        <Editor :model-value="value" @update:model-value="updateHtml" :default-config="editorConfig" :mode="'default'" @on-created="handleCreated" />
      </div>
    </template>
  </div>
</template>
<style scoped>
/* 宽度由外层抽屉白卡 .value-drawer-group 统一控制，这里填满容器即可，
   保证富文本区块与表格 div 左右间距一致（均为卡片 16px 内边距）。 */
.rich-value { width: 100%; max-width: 100%; min-width: 0; }
.rich-toolbar-host { border: 1px solid var(--app-control-border); border-bottom: 0; background: var(--app-surface); }
/* 编辑输入区调高调大：宿主与 wangEditor 文本容器同步给足最小高度，内容多时继续自然增高。 */
.rich-editor-host { border: 1px solid var(--app-control-border); background: var(--app-surface); min-height: 340px; }
.rich-preview { overflow-wrap: anywhere; overflow-x: auto; }
.detail-preview { overflow-y:hidden; line-height:var(--mt-ds-line-body); }
.detail-preview :deep(p) { margin:0 0 6px; }
.detail-preview :deep(p:last-child) { margin-bottom:0; }
.detail-preview :deep(img) { max-height:178px; object-fit:contain; object-position:left; border-radius:4px; }
.rich-toggle { display:inline-flex; align-items:center; gap:6px; padding:0; height:32px; margin-top:8px; background:transparent; border:0; color:var(--app-color-primary); font:inherit; cursor:pointer; }
.rich-preview :deep(img) { max-width: 100%; height: auto; }
.rich-preview :deep(table) { border-collapse: collapse; }
.rich-preview :deep(td), .rich-preview :deep(th) { border: 1px solid var(--app-divider); padding: var(--mt-ds-space-2); }
.rich-value :deep(.w-e-text-container) { background: var(--app-surface); min-height: 340px; }
.rich-value :deep(.w-e-text-placeholder) { color: var(--color-text-4); }
/* 主题色适配：wangEditor 默认蓝色，覆盖为项目主色（亮 #0DB9C6 / 暗随之）。 */
.rich-value :deep(.w-e-toolbar .w-e-bar-item button:hover),
.rich-value :deep(.w-e-toolbar .w-e-bar-item button.active) { color: var(--app-color-primary); }
.rich-value :deep(.w-e-toolbar .w-e-bar-item .w-e-dropdown-panel .w-e-panel-content a:hover) { color: var(--app-color-primary); }
.matrix-editor .rich-toolbar-host {display:flex;align-items:center}
.matrix-editor .rich-toolbar-host > :first-child {min-width:0;flex:1}
.matrix-editor :deep(.w-e-bar-item) {padding:4px 1px}
.matrix-editor :deep(.w-e-bar-item > button) {padding:0 5px}
.matrix-editor :deep(.w-e-bar-divider) {margin:0 4px}
.matrix-editor .rich-editor-host,.matrix-editor :deep(.w-e-text-container) {min-height:240px}
.rich-fullscreen {display:grid;place-items:center;width:32px;height:32px;flex:none;padding:0;border:0;background:transparent;color:var(--color-text-2);font-size:16px;cursor:pointer}
.rich-fullscreen:hover {color:var(--app-color-primary)}
.matrix-editor:fullscreen {display:flex;flex-direction:column;overflow:auto;background:var(--app-surface)}
.matrix-editor:fullscreen .rich-toolbar-host {padding-right:0!important}
.matrix-editor:fullscreen .rich-editor-host {flex:1}
.matrix-editor:fullscreen :deep(.w-e-text-container) {min-height:calc(100vh - 50px)}
.detail-preview :deep(.rich-picture) {position:relative;display:inline-block;min-width:36px;min-height:36px;max-width:100%;vertical-align:top;line-height:0}
.detail-preview :deep(.rich-picture button) {
  position:absolute;bottom:6px;right:6px;width:24px;height:24px;display:grid;place-items:center;cursor:pointer;
  border:none;border-radius:4px;background:color-mix(in srgb,var(--color-text-1) 60%,transparent);color:white;
}
.detail-preview :deep(.rich-picture button::before) {
  content:"";width:13px;height:13px;border:2px solid currentColor;box-sizing:border-box;
  clip-path:polygon(0 0,40% 0,40% 40%,60% 40%,60% 0,100% 0,100% 40%,60% 40%,60% 60%,100% 60%,100% 100%,60% 100%,60% 60%,40% 60%,40% 100%,0 100%,0 60%,40% 60%,40% 40%,0 40%);
}
</style>
