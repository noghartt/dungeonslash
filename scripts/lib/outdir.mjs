// Safe handling of artifact directories. Tools never recursively delete a path they do not own:
// a directory is "owned" when it contains the marker file written when a tool created it.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

export const MARKER = '.ds-tool-output';

/**
 * Make `dir` an empty, tool-owned artifact directory. Creates it (with the marker) if missing; empties it only if it
 * already carries the marker. Refuses (throws) anything else: a non-empty directory without the marker, the
 * working directory or any of its ancestors, the home directory, the filesystem root, or a path containing a
 * project checkout (package.json, .git, src).
 */
export function prepareOutDir(dir) {
  const abs = resolve(dir);
  claim(abs);
  for (const name of readdirSync(abs)) if (name !== MARKER) rmSync(join(abs, name), { recursive: true, force: true });
  return abs;
}

/** Make `dir` tool-owned without emptying it (used when several runs share one root, e.g. e2e). */
export function ensureOutDir(dir) {
  const abs = resolve(dir);
  claim(abs);
  return abs;
}

/** Remove `<root>/<name>` (a direct child of an owned root; name is validated). */
export function resetChild(root, name) {
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name === '.' || name === '..' || name === MARKER) throw new Error(`unsafe artifact name "${name}"`);
  const abs = resolve(root);
  if (!existsSync(join(abs, MARKER))) throw new Error(`${abs} is not a tool-owned directory`);
  const child = join(abs, name);
  if (relative(abs, child).split(sep)[0] !== name) throw new Error(`unsafe artifact path ${child}`);
  rmSync(child, { recursive: true, force: true });
  return child;
}

function claim(abs) {
  const cwd = process.cwd();
  const forbidden = abs === resolve('/') || abs === homedir() || abs === cwd || cwd.startsWith(abs + sep);
  if (forbidden) throw new Error(`refusing to use ${abs} as an output directory (it is, or contains, the working directory / home / root)`);
  const marker = join(abs, MARKER);
  if (existsSync(abs)) {
    if (!statSync(abs).isDirectory()) throw new Error(`${abs} exists and is not a directory`);
    if (!existsSync(marker)) {
      if (readdirSync(abs).length > 0) {
        const why = ['package.json', '.git', 'src'].some((n) => existsSync(join(abs, n))) ? ' (it looks like a project directory)' : '';
        throw new Error(`refusing to clear ${abs}: it is not empty and was not created by these tools${why}. Choose another --out, or delete it yourself.`);
      }
    }
  } else mkdirSync(abs, { recursive: true });
  writeFileSync(marker, 'created by scripts/ verification tools; may be cleared on the next run\n');
}
