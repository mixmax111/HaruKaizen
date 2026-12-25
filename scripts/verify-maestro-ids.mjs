#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = process.cwd();
const FLOWS_DIR = path.join(REPO_ROOT, '.maestro', 'flows');
const MOBILE_SCAN_DIRS = [
  path.join(REPO_ROOT, 'apps', 'mobile', 'app'),
  path.join(REPO_ROOT, 'apps', 'mobile', 'src'),
];
const EXPECTED_APP_ID = 'com.harukaizen.sovereign';

function walkFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectMobileTestIds() {
  const staticIds = new Set();
  const dynamicMatchers = [];
  const files = MOBILE_SCAN_DIRS.flatMap((dir) => walkFiles(dir, ['.ts', '.tsx']));

  const staticPropRegex = /\b(?:testID|tabBarButtonTestID)\s*[:=]\s*\{?\s*['"`]([^'"`${}]+)['"`]\s*\}?/g;
  const templatePropRegex = /\b(?:testID|tabBarButtonTestID)\s*[:=]\s*\{?\s*`([^`]*\$\{[^}]+\}[^`]*)`\s*\}?/g;
  const exprPropRegex = /\b(?:testID|tabBarButtonTestID)\s*=\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g;

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = staticPropRegex.exec(src)) !== null) {
      staticIds.add(match[1]);
    }
    while ((match = templatePropRegex.exec(src)) !== null) {
      const tpl = match[1];
      const pattern = tpl
        .split(/\$\{[^}]+\}/g)
        .map(escapeRegex)
        .join('[^/]+');
      dynamicMatchers.push({
        template: tpl,
        regex: new RegExp(`^${pattern}$`),
        file: path.relative(REPO_ROOT, file),
      });
    }
    while ((match = exprPropRegex.exec(src)) !== null) {
      const expr = match[1];
      if (!expr.includes('?')) continue;
      for (const qm of expr.matchAll(/['"]([^'"`${}]+)['"]/g)) {
        staticIds.add(qm[1]);
      }
      for (const tm of expr.matchAll(/`([^`]*\$\{[^}]+\}[^`]*)`/g)) {
        const tpl = tm[1];
        const pattern = tpl
          .split(/\$\{[^}]+\}/g)
          .map(escapeRegex)
          .join('[^/]+');
        dynamicMatchers.push({
          template: tpl,
          regex: new RegExp(`^${pattern}$`),
          file: path.relative(REPO_ROOT, file),
        });
      }
    }
  }

  return { staticIds, dynamicMatchers, scannedFiles: files.length };
}

function parseMaestroFlow(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const docs = raw.split(/\r?\n---\r?\n/);
  const errors = [];
  if (docs.length !== 2) {
    errors.push(`Expected 2 YAML documents separated by '---', found ${docs.length}`);
  }
  const header = docs[0] ?? '';
  const body = docs[1] ?? '';

  const appIdMatch = header.match(/^\s*appId:\s*(\S+)\s*$/m);
  const appId = appIdMatch?.[1] ?? null;
  if (appId !== EXPECTED_APP_ID) {
    errors.push(`Expected appId: ${EXPECTED_APP_ID}, found '${appId ?? 'MISSING'}'`);
  }

  if (body.trim().length === 0) {
    errors.push('Flow body is empty');
  }

  const fileName = path.basename(filePath);
  if (fileName.includes('offline-queue-recovery') && !/\bsetAirplaneMode\s*:/.test(body)) {
    errors.push('Offline recovery flow must include setAirplaneMode');
  }

  const ids = [];
  const idRegex = /^\s*id:\s*["']?([^"'\s#]+)["']?\s*$/gm;
  let m;
  while ((m = idRegex.exec(body)) !== null) {
    ids.push(m[1]);
  }

  return { fileName, appId, ids, errors };
}

function main() {
  if (!fs.existsSync(FLOWS_DIR)) {
    console.error(`ERROR: Flows directory not found: ${FLOWS_DIR}`);
    process.exit(1);
  }

  const flowFiles = walkFiles(FLOWS_DIR, ['.yaml', '.yml']).sort();
  if (flowFiles.length === 0) {
    console.error(`ERROR: No Maestro flow files found in ${FLOWS_DIR}`);
    process.exit(1);
  }

  const { staticIds, dynamicMatchers, scannedFiles } = collectMobileTestIds();
  let totalRefs = 0;
  let totalMissing = 0;
  let structureErrors = 0;

  console.log(`Scanned ${scannedFiles} mobile files: ${staticIds.size} static testIDs, ${dynamicMatchers.length} dynamic templates.\n`);
  console.log('Flow Verification Summary:');
  console.log('------------------------------------------------------------------------');

  for (const flowFile of flowFiles) {
    const parsed = parseMaestroFlow(flowFile);
    const missing = [];
    const uniqueIds = [...new Set(parsed.ids)];
    totalRefs += parsed.ids.length;

    for (const id of uniqueIds) {
      const matched =
        staticIds.has(id) || dynamicMatchers.some((dm) => dm.regex.test(id));
      if (!matched) {
        missing.push(id);
      }
    }

    totalMissing += missing.length;
    structureErrors += parsed.errors.length;

    const status = parsed.errors.length === 0 && missing.length === 0 ? 'PASS' : 'FAIL';
    console.log(
      `[${status}] ${parsed.fileName} | appId=${parsed.appId ?? 'MISSING'} | refs=${parsed.ids.length} | unique=${uniqueIds.length} | missing=${missing.length}`,
    );
    for (const err of parsed.errors) {
      console.error(`  - STRUCTURE: ${err}`);
    }
    for (const miss of missing) {
      console.error(`  - MISSING testID: "${miss}"`);
    }
  }

  console.log('------------------------------------------------------------------------');
  console.log(`Total flows: ${flowFiles.length} | Total id refs: ${totalRefs} | Missing: ${totalMissing} | Structure errors: ${structureErrors}`);

  if (totalMissing > 0 || structureErrors > 0) {
    process.exit(1);
  }
}

main();
