import { REPORT_MERGE_EXAMPLE_PROJECT, REPORT_MERGE_EXAMPLE_LAWS } from '../../task-execution/data/reportMergeExample.ts';
import snapshot from './opendataRegulations.snapshot.json' with { type: 'json' };
/** Read-only OpenData adapter. The local snapshot is generated from OpenData, not maintained in HMG.
 * OpenData currently has no confirmed regulation-list API in this checkout. Refresh the local source
 * with scripts/sync-opendata-regulations.mjs; production transport must bind the platform contract. */
export const REGULATION_REGIONS = snapshot.regions;
export const MAX_TASK_REGULATIONS = 200;
export const REGULATION_COUNTRIES: Record<string, readonly string[]> = { ...snapshot.countries, europe: ['eu', ...snapshot.countries.europe] };
// Local authored examples are marked explicitly; the upstream snapshot remains unchanged.
export const regulationCatalog = [...snapshot.records.map(row => ({...row, example:false})), ...REPORT_MERGE_EXAMPLE_LAWS.map(row=>({...row,example:true}))].map(row => ({ ...row, platformId: row.id, id: row.code, label: `${row.code} · ${row.name}` }));
export const regulationChoices = regulationCatalog.map(({ code, label }) => ({ value: code, label }));
export function regulationsForCountry(country: string) { return regulationCatalog.filter(row => row.country === country); }
export function validRegulationScope(region: string, country: string, laws: readonly string[]): boolean {
  return !!REGULATION_COUNTRIES[region]?.includes(country) && laws.length > 0 && laws.length <= MAX_TASK_REGULATIONS
    && new Set(laws).size === laws.length && laws.every(law => regulationCatalog.some(row => row.id === law && row.region === region && row.country === country));
}
/** Shared platform-backed fixtures keep main/section scopes consistent without circular imports. */
export function fixtureRegulationScope(projectId: string) {
  const country = projectId===REPORT_MERGE_EXAMPLE_PROJECT?'china':Number(projectId.replace(/\D/g, '')) % 2 === 0 ? 'germany' : 'china';
  const records = regulationsForCountry(country).filter(row=>row.example===(projectId===REPORT_MERGE_EXAMPLE_PROJECT));
  return { regulationRegion: records[0]!.region, regulationCountry: country, regulations: records.map(row => row.id), regulationReferences: records.map(row => ({ id: row.platformId, code: row.code, name: row.name, version: row.version, region: row.region, country: row.country })) };
}
