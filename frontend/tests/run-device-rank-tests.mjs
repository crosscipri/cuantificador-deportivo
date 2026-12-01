import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Gráficas «frente al resto»: por deporte y en HRV, FC en reposo y GPS.
const entries = ['tests/device-sport-rank-chart.test.ts', 'tests/device-score-rank-chart.test.ts'];
const dir = await mkdtemp(join(tmpdir(), 'device-rank-tests-'));
try {
  for (const [i, entry] of entries.entries()) {
    const outfile = join(dir, `test-${i}.mjs`);
    await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'warning', tsconfig: 'tsconfig.json' });
    const result = spawnSync(process.execPath, [outfile], { stdio: 'inherit' });
    if (result.status !== 0) { process.exitCode = result.status ?? 1; break; }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
