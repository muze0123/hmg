/**
 * 导入导出面板（异步导入 / 下载任务列表）数据层。
 *
 * 示例记录使用 HMG 已提供导入或下载入口的模块，证书任务与证书管理分别记录。
 * 模块名称由 taskCenter.modules.* 本地化。
 */

export type TaskKind = 'import' | 'download';

export const TASK_MODULE_KEYS = ['sections', 'vehicle', 'technical', 'testing', 'reports', 'certificates', 'archive', 'templates', 'certificateLibrary', 'tags', 'audit'] as const;
export type TaskModuleKey = typeof TASK_MODULE_KEYS[number];

export type ImportTaskStatus = 'processing' | 'success' | 'partial_fail' | 'fail';

export type DownloadTaskStatus = 'processing' | 'success' | 'fail';

export interface ImportTaskRecord {
  id: string;
  module: TaskModuleKey;
  /** 文件名时间戳（导入源文件为 YYYYMMDD） */
  fileStamp: string;
  operator: string;
  /** 操作时间，YYYY-MM-DD HH:mm:ss，精确到秒 */
  time: string;
  status: ImportTaskStatus;
  progress?: number;
  total?: number;
  ok?: number;
  fail?: number;
  /** 演示扩展：错误数据文件 Blob URL 与实际文件名，供任务抽屉列表直接下载 */
  errorUrl?: string;
  errorName?: string;
}

/** 演示错误数据（2026-12-04 用户裁决：下载必须真实落文件）：partial_fail 行的兜底错误数据行，
 *  错误说明列在首列；抽屉层读取后按当前语言渲染红字并生成 xlsx。 */
export const DEMO_ERROR_ROWS: Record<string, (string | number)[][]> = {
  'imp-03': [
    ['required', 'CERT-2024-0007', '新能源整车认证项目', 'UN R155', 'CERT-2024-0007', 'TÜV', 'SGS', '2024-05-12', '2027-05-11', 'completed'],
    ['duplicate', 'CERT-2024-0011', '新能源整车认证项目', 'UN R155', 'CERT-2024-0002', 'DEKRA', 'SGS', '2024-08-01', '2027-07-31', 'submitting'],
  ],
};

export interface DownloadTaskRecord {
  id: string;
  module: TaskModuleKey;
  /** 文件名时间戳（导出文件为 YYYYMMDDHHMMSS） */
  fileStamp: string;
  operator: string;
  time: string;
  status: DownloadTaskStatus;
  progress?: number;
  /** 导出成功但超过 30 天保留期：下载链接置灰 */
  expired?: boolean;
  /** 演示扩展：导出文件 Blob URL 与实际文件名，供任务抽屉列表直接下载 */
  fileUrl?: string;
  fileName?: string;
}

export function createImportTaskRecords(): ImportTaskRecord[] {
  return [
    { id: 'imp-01', module: 'certificateLibrary', fileStamp: '20261130', operator: '王芳', time: '2026-11-30 09:15:30', status: 'processing', progress: 48, total: 18, ok: 18, fail: 0 },
    { id: 'imp-02', module: 'templates', fileStamp: '20261130', operator: '李伟', time: '2026-11-30 08:42:18', status: 'success', total: 8, ok: 8, fail: 0 },
    { id: 'imp-03', module: 'certificateLibrary', fileStamp: '20261127', operator: '赵磊', time: '2026-11-27 15:42:18', status: 'partial_fail', total: 24, ok: 22, fail: 2 },
    { id: 'imp-04', module: 'templates', fileStamp: '20261127', operator: '李伟', time: '2026-11-27 14:08:12', status: 'fail' },
    { id: 'imp-05', module: 'certificateLibrary', fileStamp: '20261126', operator: '王芳', time: '2026-11-26 11:05:27', status: 'success', total: 12, ok: 12, fail: 0 },
    { id: 'imp-06', module: 'templates', fileStamp: '20261125', operator: '赵磊', time: '2026-11-25 15:42:18', status: 'success', total: 5, ok: 5, fail: 0 },
  ];
}

export function createDownloadTaskRecords(): DownloadTaskRecord[] {
  return [
    { id: 'dl-01', module: 'vehicle', fileStamp: '20261130090812', operator: '李伟', time: '2026-11-30 09:08:12', status: 'success', fileName: '乘用车车型配置参数表.docx' },
    { id: 'dl-02', module: 'technical', fileStamp: '20261130085730', operator: '王芳', time: '2026-11-30 08:57:30', status: 'success', fileName: '高压系统技术参数表.pdf' },
    { id: 'dl-03', module: 'testing', fileStamp: '20261130083616', operator: '赵磊', time: '2026-11-30 08:36:16', status: 'processing', progress: 42, fileName: '车辆制动系统测试记录.docx' },
    { id: 'dl-04', module: 'reports', fileStamp: '20261127155820', operator: '赵磊', time: '2026-11-27 15:58:20', status: 'success', fileName: '车辆制动系统检测报告.pdf' },
    { id: 'dl-05', module: 'certificates', fileStamp: '20261127143022', operator: '王芳', time: '2026-11-27 14:30:22', status: 'fail', fileName: '零部件认证证书.pdf' },
    { id: 'dl-06', module: 'archive', fileStamp: '20261126174455', operator: '李伟', time: '2026-11-26 17:44:55', status: 'success', fileName: '整车型式认证交付清单.xlsx' },
    { id: 'dl-07', module: 'certificateLibrary', fileStamp: '20261126112748', operator: '王芳', time: '2026-11-26 11:27:48', status: 'success' },
    { id: 'dl-08', module: 'sections', fileStamp: '20261125150233', operator: '赵磊', time: '2026-11-25 15:02:33', status: 'success' },
    { id: 'dl-09', module: 'templates', fileStamp: '20261125093015', operator: '李伟', time: '2026-11-25 09:30:15', status: 'success' },
    { id: 'dl-10', module: 'tags', fileStamp: '20261124082247', operator: '王芳', time: '2026-11-24 08:22:47', status: 'success' },
    { id: 'dl-11', module: 'audit', fileStamp: '20261123164109', operator: '赵磊', time: '2026-11-23 16:41:09', status: 'success' },
    { id: 'dl-12', module: 'archive', fileStamp: '20261028101240', operator: '李伟', time: '2026-10-28 10:12:40', status: 'success', expired: true, fileName: '车型认证阶段审查记录.docx' },
  ];
}
