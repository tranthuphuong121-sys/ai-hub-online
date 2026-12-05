import { checkRuntime } from './runtime-check.js';

const loadSqlite = process.env.AIHUB_SIMULATE_NO_SQLITE === '1'
  ? async () => {
      throw new Error('Simulated missing node:sqlite');
    }
  : () => import('node:sqlite');

const result = await checkRuntime({ version: process.versions.node, loadSqlite });
if (!result.ok) {
  console.error(result.message);
  process.exit(1);
}

if (result.warning) console.warn(result.warning);
await import('./server.js');
