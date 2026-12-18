import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = process.env.OPENDATA_REGULATIONS_SOURCE || resolve(root, '../../../OpenData/OpenData/frontend/src/modules/regulations/data/regulations.ts');
const { REGION_CODES, REGION_COUNTRIES, initialRegulations } = await import(pathToFileURL(source).href);
// Read-only consumption of OpenData's local authoritative fixture. No second authored law catalog.
await writeFile(resolve(root, 'src/modules/projects/data/opendataRegulations.snapshot.json'), JSON.stringify({
  source: 'OpenData/frontend/src/modules/regulations/data/regulations.ts',
  regions: REGION_CODES, countries: REGION_COUNTRIES,
  records: initialRegulations.map(({ id, code, name, region, country, version, status }) => ({ id, code, name, region, country, version, status })),
}, null, 2) + '\n');
console.log(`Read ${initialRegulations.length} OpenData regulations; source project unchanged.`);
