import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const inputs = ['client.html', 'client/index.html'];
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'hera-client-check-'));
let checked = 0;
try {
  for (const file of inputs) {
    const html = await fs.readFile(file, 'utf8');
    const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    let index = 0;
    for (const match of html.matchAll(pattern)) {
      const attrs = match[1] || '';
      const source = match[2] || '';
      if (/\bsrc\s*=/.test(attrs)) continue;
      const type = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase() || '';
      if (type && !['module', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript'].includes(type)) continue;
      if (!source.trim()) continue;
      const extension = type === 'module' ? '.mjs' : '.js';
      const target = path.join(temp, path.basename(file).replace(/[^a-z0-9]/gi, '-') + '-' + index++ + extension);
      await fs.writeFile(target, source, 'utf8');
      const result = spawnSync(process.execPath, ['--check', target], { encoding: 'utf8' });
      if (result.status !== 0) {
        process.stderr.write('JavaScript parse error in ' + file + ' inline script #' + (index - 1) + '\n');
        process.stderr.write(result.stderr || result.stdout || 'node --check failed\n');
        process.exitCode = 1;
        throw new Error('Client JavaScript validation failed.');
      }
      checked++;
    }
  }
  console.log('Parsed ' + checked + ' inline JavaScript blocks across both client entry points.');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
