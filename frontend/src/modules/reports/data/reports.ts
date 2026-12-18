import { TASK_STATUSES } from '../../../shared/taskLifecycle';
import { executionRecords } from '../../task-execution/data/workspace';

export const REPORT_STATUSES = TASK_STATUSES;
export type ReportStatus = typeof REPORT_STATUSES[number];

/**
 * 报告执行记录的唯一数据源是任务执行工作区（/tasks/reports 列表与详情读取 executionRecords.reports）。
 * 这里直接导出同一响应式集合，供法规候选与证书台账关联报告等只读消费方使用，
 * 避免旧的独立 RPT-xxxx 样例与真实报告记录脱节（链接指不到详情、状态不同步）。
 */
export const reports = executionRecords.reports;
