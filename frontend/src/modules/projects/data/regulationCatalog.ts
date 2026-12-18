import snapshot from './opendataRegulations.snapshot.json' with { type: 'json' };
/** Read-only OpenData adapter. The local snapshot is generated from OpenData, not maintained in HMG.
 * OpenData currently has no confirmed regulation-list API in this checkout. Refresh the local source
 * with scripts/sync-opendata-regulations.mjs; production transport must bind the platform contract. */
export const REGULATION_REGIONS = snapshot.regions;
export const MAX_TASK_REGULATIONS = 200;
export const REGULATION_COUNTRIES: Record<string, readonly string[]> = { ...snapshot.countries, europe: ['eu', ...snapshot.countries.europe] };
export const regulationCatalog = snapshot.records.map(row => ({ ...row, platformId: row.id, id: row.code }));
export function regulationsForCountry(country: string) { return regulationCatalog.filter(row => row.country === country); }
export function validRegulationScope(region: string, country: string, laws: readonly string[]): boolean {
  return !!REGULATION_COUNTRIES[region]?.includes(country) && laws.length > 0 && laws.length <= MAX_TASK_REGULATIONS
    && new Set(laws).size === laws.length && laws.every(law => regulationCatalog.some(row => row.id === law && row.region === region && row.country === country));
}
/** Shared platform-backed fixtures keep main/section scopes consistent without circular imports. */
export function fixtureRegulationScope(projectId: string) {
  const country = Number(projectId.replace(/\D/g, '')) % 2 === 0 ? 'germany' : 'china';
  const records = regulationsForCountry(country);
  return { regulationRegion: records[0]!.region, regulationCountry: country, regulations: records.map(row => row.id), regulationReferences: records.map(row => ({ id: row.platformId, code: row.code, name: row.name, version: row.version, region: row.region, country: row.country })) };
}
