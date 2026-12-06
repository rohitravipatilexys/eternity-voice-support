import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function findTests(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return findTests(path);
    return entry.isFile() && entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

// Pass explicit files for Node versions that do not discover TypeScript tests.
const testFiles = findTests(fileURLToPath(new URL('../test/', import.meta.url))).sort();
if (testFiles.length === 0) throw new Error('No TypeScript test files found under test/');

const result = spawnSync(process.execPath, [
  '--import', 'tsx', '--test', ...process.argv.slice(2), ...testFiles,
], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
