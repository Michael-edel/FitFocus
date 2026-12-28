import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const required = ['dist/index.html', 'dist/sw.js', 'dist/_routes.json', 'dist/_worker.js/index.js',
  'source.tar', 'package-lock.json', 'wrangler.toml'];

const legacy = '0021_family_menu_generations.sql';
const stripe = '0022_stripe_subscriptions.sql';
const menuLimits = '0023_menu_storage_limits.sql';
const supportLimits = '0024_support_storage_limits.sql';
const planning = '0025_family_planning.sql';
// The immutable family bridge predates Stripe and used a different number for the same SQL.
const planningBridge = '0022_family_planning.sql';
const migrationChains = new Map([
  [legacy, [legacy]],
  [stripe, [legacy, stripe]],
  [supportLimits, [legacy, stripe, menuLimits, supportLimits]],
  [planningBridge, [legacy, planningBridge]],
  [planning, [legacy, stripe, menuLimits, supportLimits, planning]],
]);

export function releaseStorageContract(migration) {
  const base = { idbVersion: 3, d1Migration: migration };
  if (!migrationChains.has(migration)) throw new Error('Unsupported release identity or storage contract');
  if ([planningBridge, planning].includes(migration)) return { ...base, familyPlanning: {
    schemaVersion: 1, formatMarker: 1, archiveColumn: 'legacy_menu_json',
    purchaseCas: 1, accountCleanup: 'family_dining_profiles',
  } };
  return base;
}

export function assertRollbackCompatibility(candidate, retained) {
  const current = candidate.compatibility, previous = retained.compatibility;
  const migration = current?.d1Migration, target = previous?.d1Migration;
  const familyPlanning = releaseStorageContract(migration).familyPlanning;
  const sameSchema = migration === target;
  const existingBridge = migration === planning && target === planningBridge;
  const legacyRollback = [stripe, supportLimits].includes(migration) && target === legacy;
  if (current?.idbVersion !== 3 || previous?.idbVersion !== 3
    || !(sameSchema || existingBridge || legacyRollback)
    || !isDeepStrictEqual(current.familyPlanning, familyPlanning)
    || !isDeepStrictEqual(previous.familyPlanning, familyPlanning)) {
    throw new Error('Incompatible rollback target: a 0021 worker cannot read structured menus; retain a reviewed family bridge');
  }
  if (familyPlanning && candidate.sourceSha === retained.sourceSha) {
    throw new Error('Candidate and retained family bridge must be distinct reviewed commits');
  }
}

function inventory(root, directory = root) {
  return readdirSync(directory).sort().flatMap(name => {
    const path = resolve(directory, name), info = lstatSync(path);
    if (info.isSymbolicLink()) throw new Error(`Release contains a symlink: ${relative(root, path)}`);
    if (info.isDirectory()) return inventory(root, path);
    if (!info.isFile()) throw new Error(`Release contains a non-file: ${relative(root, path)}`);
    const file = relative(root, path).split(sep).join('/');
    return file === 'release.json' ? [] : [{ path: file, bytes: info.size, sha256: sha256(readFileSync(path)) }];
  }).sort((left, right) => left.path.localeCompare(right.path));
}

/** Hashes detect damaged/mixed files; source review and runtime tests establish compatibility. */
export function verifyReleaseArtifact(root) {
  const manifest = JSON.parse(readFileSync(resolve(root, 'release.json'), 'utf8'));
  const migration = manifest.compatibility?.d1Migration;
  const contract = releaseStorageContract(migration);
  if (manifest.format !== (contract.familyPlanning ? 2 : 1) || !/^[a-f0-9]{40}$/.test(manifest.sourceSha)
    || manifest.compatibility?.idbVersion !== 3
    || !isDeepStrictEqual(manifest.compatibility?.familyPlanning, contract.familyPlanning)) {
    throw new Error('Unsupported release identity or storage contract');
  }
  const files = inventory(root);
  const migrations = migrationChains.get(migration).map(name => `migrations/${name}`);
  for (const file of [...required, ...migrations]) {
    if (!files.some(entry => entry.path === file)) throw new Error(`Missing release file: ${file}`);
  }
  if (JSON.stringify(files) !== JSON.stringify(manifest.files)) throw new Error('Release file inventory or SHA-256 mismatch');
  return manifest;
}

export function buildReleaseArtifact({ sourceSha, output, project = process.cwd(), wranglerCli = undefined }) {
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error('Provide a full, immutable Git commit SHA');
  project = realpathSync(project);
  output = resolve(output);
  if (existsSync(output) || existsSync(output + '.tar')) throw new Error('Release output already exists; choose a new directory');
  const ancestor = path => existsSync(path) ? realpathSync(path) : resolve(ancestor(dirname(path)), path.slice(dirname(path).length + 1));
  const target = relative(project, ancestor(output));
  if (!target || (!target.startsWith('..' + sep) && target !== '..' && !isAbsolute(target))) {
    throw new Error('Keep release artifacts outside the source checkout');
  }
  const git = args => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim();
  git(['cat-file', '-e', `${sourceSha}^{commit}`]);
  const source = file => git(['show', `${sourceSha}:${file}`]);
  const migration = /DB_MIGRATION_VERSION\s*=\s*"([^"]+)"/.exec(source('versioning.ts'))?.[1];
  const contract = releaseStorageContract(migration);
  if (!/STATE_DATABASE_VERSION\s*=\s*3\s*;/.test(source('storage/stateDatabase.ts'))) throw new Error('This packager requires the reviewed IDB v3 contract');
  // Require all family planning sources in the immutable archive; metadata alone does not establish runtime compatibility.
  if (contract.familyPlanning) for (const file of [`migrations/${migration}`, 'domain/familyPlanning.ts',
    'functions/api/_lib/family_planning_state.ts', 'functions/api/_lib/family_dining.ts', 'functions/api/_lib/family_planning_archive.ts']) source(file);
  const require = createRequire(resolve(project, 'package.json'));
  wranglerCli ??= resolve(dirname(require.resolve('wrangler/package.json')), 'bin/wrangler.js');
  const wranglerVersion = execFileSync(process.execPath, [wranglerCli, '--version'], { encoding: 'utf8' }).trim();
  if (wranglerVersion !== '4.156.1') throw new Error('Use the pinned Wrangler 4.156.1 toolchain');
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run through npm so the configured Node/npm toolchain is preserved');
  mkdirSync(output, { recursive: true });
  const buildRoot = mkdtempSync(resolve(tmpdir(), 'fitfocus-release-'));
  const archive = resolve(output, 'source.tar');
  git(['archive', '--format=tar', `--output=${archive}`, sourceSha]);
  execFileSync('tar', ['-xf', archive, '-C', buildRoot], { stdio: 'inherit' });
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: dirname(buildRoot),
    GITHUB_SHA: sourceSha, GITHUB_REF_NAME: 'retained-release', WRANGLER_SEND_METRICS: 'false' };
  const lock = readFileSync(resolve(buildRoot, 'package-lock.json'), 'utf8');
  if (lock.trim() === readFileSync(resolve(project, 'package-lock.json'), 'utf8').trim()) {
    symlinkSync(resolve(project, 'node_modules'), resolve(buildRoot, 'node_modules'), 'junction');
  } else {
    execFileSync(process.execPath, [npm, 'ci'], { cwd: buildRoot, env, stdio: 'inherit' });
  }
  execFileSync(process.execPath, [npm, 'run', 'build'], { cwd: buildRoot, env, stdio: 'inherit' });
  cpSync(resolve(buildRoot, 'dist'), resolve(output, 'dist'), { recursive: true, errorOnExist: true, force: false });
  execFileSync(process.execPath, [wranglerCli, 'pages', 'functions', 'build', 'functions',
    '--outdir', resolve(output, 'dist/_worker.js'), '--compatibility-date', '2026-02-17',
    '--compatibility-flags', 'nodejs_compat'], { cwd: buildRoot, env, stdio: 'inherit' });
  for (const file of ['package-lock.json', 'wrangler.toml', 'migrations']) {
    cpSync(resolve(buildRoot, file), resolve(output, file), { recursive: true, errorOnExist: true, force: false });
  }
  const manifest = { format: contract.familyPlanning ? 2 : 1, sourceSha, builtAt: new Date().toISOString(),
    toolchain: { node: process.version, wrangler: wranglerVersion },
    compatibility: { ...contract,
      date: '2026-02-17', flags: ['nodejs_compat'] }, files: inventory(output) };
  writeFileSync(resolve(output, 'release.json'), JSON.stringify(manifest, null, 2) + '\n');
  verifyReleaseArtifact(output);
  execFileSync('tar', ['-cf', output + '.tar', '-C', output, '.'], { stdio: 'inherit' });
  console.log(`Retained release ${sourceSha}: ${output}.tar`);
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 2 && args[0] === '--verify') {
      const manifest = verifyReleaseArtifact(resolve(args[1]));
      console.log(`Verified ${manifest.sourceSha}: ${manifest.files.length} files`);
    } else {
      if (args.length !== 4 || args[0] !== '--source' || args[2] !== '--output') {
        throw new Error('Usage: npm run release:build -- --source <40-char SHA> --output <new external directory>');
      }
      buildReleaseArtifact({ sourceSha: args[1], output: args[3] });
    }
  } catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
