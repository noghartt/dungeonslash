import { parseArgs } from 'node:util';

/** Thin wrapper over node:util parseArgs: spec = { name: { type: 'string'|'boolean', short?, default?, description } }. */
export function parseCli(spec, argv = process.argv.slice(2), usage = '') {
  const options = {};
  for (const [k, v] of Object.entries(spec)) options[k] = { type: v.type, ...(v.short ? { short: v.short } : {}), ...(v.multiple ? { multiple: true } : {}) };
  options.help = { type: 'boolean', short: 'h' };
  let parsed;
  try { parsed = parseArgs({ args: argv, options, allowPositionals: true }); }
  catch (e) { console.error(`${usage.split('\n')[0] || 'usage'}: ${e.message}`); process.exit(2); }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(usage);
    for (const [k, v] of Object.entries(spec)) console.log(`  --${k.padEnd(14)} ${v.description ?? ''}${v.default !== undefined ? ` (default ${v.default})` : ''}`);
    process.exit(0);
  }
  for (const [k, v] of Object.entries(spec)) if (values[k] === undefined && v.default !== undefined) values[k] = v.default;
  return { values, positionals };
}
