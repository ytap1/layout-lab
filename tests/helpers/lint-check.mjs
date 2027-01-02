import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function collectJsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectJsFiles(full));
    else if (/\.(js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out.sort();
}

const files = [
  ...collectJsFiles(path.join(ROOT, 'js')),
  ...collectJsFiles(path.join(ROOT, 'tests')),
  path.join(ROOT, 'playwright.config.js'),
].filter((f) => fs.existsSync(f));

for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

// Verify all static ES imports/exports under js/ link cleanly
const jsFiles = collectJsFiles(path.join(ROOT, 'js'));
const exportsMap = new Map();
const importsList = [];

for (const file of jsFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const modKey = `./${path.basename(file)}`;
  const exp = new Set();
  for (const m of content.matchAll(/^export\s+(?:async\s+)?(?:function|class|const|let)\s+(\w+)/gm)) {
    exp.add(m[1]);
  }
  exportsMap.set(modKey, exp);
  for (const m of content.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gs)) {
    const syms = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    importsList.push({ file: modKey, from: m[2], syms });
  }
}

const errors = [];
for (const imp of importsList) {
  const target = exportsMap.get(imp.from);
  if (!target) {
    errors.push(`${imp.file}: missing module ${imp.from}`);
    continue;
  }
  for (const sym of imp.syms) {
    if (!target.has(sym)) {
      errors.push(`${imp.file}: "${sym}" is not exported by ${imp.from}`);
    }
  }
}

if (errors.length > 0) {
  console.error('Module link errors:\n' + errors.join('\n'));
  process.exit(1);
}

console.log(`Lint OK: ${files.length} JS files checked, ${importsList.length} ES import blocks verified.`);
