import type { Item } from './items';
export interface ExternalReviewConfig { externalReview?: boolean; externalReviewEmail?: string }
export function externalReviewConfig(item: Item): ExternalReviewConfig {
  return { externalReview: item.externalReview ?? (!item.externalReviewConfigured && item.executionSubmitted && item.entries?.some(row => row.externalReview !== undefined) ? item.entries.some(row => row.externalReview === true) : undefined), externalReviewEmail: item.externalReviewEmail || '' };
}
export function validExternalReview(config: ExternalReviewConfig) {
  const email = config.externalReviewEmail?.trim() || '';
  return config.externalReview !== true || email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
