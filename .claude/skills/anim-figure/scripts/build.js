'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validate, page } = require('./lib.js');

const args = process.argv.slice(2);
if (args.length === 0 || args.length % 2 !== 0) {
  console.error('Usage: node scripts/build.js <spec.js> <out.html> [spec2.js out2.html ...]');
  process.exit(1);
}

let failed = false;
for (let i = 0; i < args.length; i += 2) {
  const specPath = path.resolve(args[i]);
  const outPath = path.resolve(args[i + 1]);
  let spec;
  try {
    delete require.cache[specPath];
    spec = require(specPath);
  } catch (err) {
    console.error(`${args[i]}: failed to load (${err.message})`);
    failed = true;
    continue;
  }

  const errs = validate(spec);
  if (errs.length > 0) {
    console.error(`${args[i]}: ${errs.length} problem(s):`);
    for (const e of errs) console.error(`  - ${e}`);
    failed = true;
    continue;
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, page(spec), 'utf8');
  console.log(`built ${args[i + 1]}`);
}

process.exit(failed ? 1 : 0);
