#!/usr/bin/env node
// WATEEN AI — one-click launcher (used by START_WATEEN.bat, also works on macOS/Linux: `npm run launch`).
// Steps: check Node → create .env → install dependencies (first run) → build (when sources changed)
//        → reuse an already-running WATEEN or pick a free port → start server → wait for /api/health → open browser.
// Uses only Node built-ins so it runs before `npm install`.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);
const IS_WIN = process.platform === 'win32';
const NO_BROWSER = process.env.WATEEN_NO_BROWSER === '1';

const say = (msg = '') => console.log(msg);
const step = (msg) => console.log(`\n>> ${msg}`);
function fail(msg, hint) {
  console.error(`\n[ERROR] ${msg}`);
  if (hint) console.error(`        ${hint}`);
  process.exit(1);
}

say('==============================================');
say('   WATEEN AI  |  وتين  —  starting the website');
say('==============================================');

// 1. Node.js version (node:sqlite needs 22.13+ without flags)
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) {
  fail(
    `Node.js ${process.versions.node} is too old. WATEEN needs Node.js 22.13 or newer.`,
    'Install the "LTS" version from https://nodejs.org then run START_WATEEN.bat again.'
  );
}
say(`Node.js ${process.versions.node} OK`);

if (IS_WIN && /\\AppData\\Local\\Temp\\/i.test(ROOT)) {
  fail(
    'It looks like WATEEN is running from inside the ZIP file.',
    'Right-click the ZIP > "Extract All...", open the extracted folder, then double-click START_WATEEN.bat.'
  );
}

// 2. .env
if (!fs.existsSync('.env')) {
  if (fs.existsSync('.env.example')) {
    fs.copyFileSync('.env.example', '.env');
    say('Created .env from .env.example (add your GEMINI_API_KEY there to enable the AI features).');
  } else {
    fs.writeFileSync('.env', 'GEMINI_API_KEY=\nPORT=3000\nDATABASE_PATH=database/wateen.db\n');
  }
}
const envFile = {};
for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m && !line.trim().startsWith('#')) envFile[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

// 3. Dependencies
function tryRun(cmd, args) {
  const r = IS_WIN
    ? spawnSync(`${cmd} ${args.join(' ')}`, { stdio: 'inherit', shell: true, env: process.env })
    : spawnSync(cmd, args, { stdio: 'inherit', env: process.env });
  return !r.error && r.status === 0;
}
function run(cmd, args, label) {
  // On Windows npm is a .cmd script, so run it through the shell as one command line.
  const r = IS_WIN
    ? spawnSync(`${cmd} ${args.join(' ')}`, { stdio: 'inherit', shell: true, env: process.env })
    : spawnSync(cmd, args, { stdio: 'inherit', env: process.env });
  if (r.error || r.status !== 0) {
    fail(`${label} failed${r.error ? `: ${r.error.message}` : ` (exit code ${r.status})`}.`, labelHints[label]);
  }
}
const labelHints = {
  'Installing dependencies':
    'Read the npm error above. If it mentions ENOTFOUND/ETIMEDOUT, check your internet connection; otherwise send the error text for help. Then run START_WATEEN.bat again.',
  'Building the website': 'Scroll up to see the build error. If you edited code, undo the last change and try again.',
};
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const required = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
const missing = required.filter((name) => !fs.existsSync(path.join('node_modules', name, 'package.json')));
if (missing.length > 0) {
  step(`Installing dependencies (first run only, may take a few minutes)… [${missing.length} missing]`);
  const base = ['install', '--include=dev', '--no-audit', '--no-fund'];
  if (!tryRun('npm', base)) {
    // Safety net: if npm rejects a peer-version rule (ERESOLVE), retry with npm's compatibility mode.
    say('\nFirst install attempt failed — retrying in compatibility mode (--legacy-peer-deps)…');
    run('npm', [...base, '--legacy-peer-deps'], 'Installing dependencies');
  }
} else {
  say('Dependencies OK');
}

// 4. Build when dist is missing or older than the sources
function newestMtime(p) {
  if (!fs.existsSync(p)) return 0;
  const st = fs.statSync(p);
  if (!st.isDirectory()) return st.mtimeMs;
  let newest = 0;
  for (const entry of fs.readdirSync(p)) newest = Math.max(newest, newestMtime(path.join(p, entry)));
  return newest;
}
const distIndex = path.join('dist', 'index.html');
const builtAt = fs.existsSync(distIndex) ? fs.statSync(distIndex).mtimeMs : 0;
const sourcesAt = Math.max(...['src', 'public', 'index.html', 'vite.config.ts', 'package.json'].map(newestMtime));
if (!builtAt || sourcesAt > builtAt) {
  step('Building the website (first run or code changed)…');
  run('npm', ['run', 'build'], 'Building the website');
} else {
  say('Website build is up to date');
}

// 5. Port: reuse a running WATEEN, otherwise find a free port
async function wateenHealth(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) });
    const d = await r.json();
    return d && d.service === 'WATEEN AI';
  } catch {
    return false;
  }
}
function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '0.0.0.0');
  });
}
function openBrowser(url) {
  if (NO_BROWSER) return;
  const opener = IS_WIN ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(opener[0], opener[1], { stdio: 'ignore', detached: true, windowsVerbatimArguments: IS_WIN }).unref();
  } catch {
    // Browser could not be opened automatically; the URL is printed below.
  }
}

const preferred = Number(process.env.PORT || envFile.PORT || 3000);
if (await wateenHealth(preferred)) {
  const url = `http://localhost:${preferred}`;
  say(`\nWATEEN is already running at ${url} — opening it (no second copy started).`);
  openBrowser(url);
  process.exit(0);
}
let port = preferred;
while (!(await portFree(port))) {
  if (await wateenHealth(port)) break;
  port += 1;
  if (port > preferred + 20) fail(`Ports ${preferred}-${preferred + 20} are all busy.`, 'Close other programs or set another PORT in .env.');
}
if (await wateenHealth(port)) {
  const url = `http://localhost:${port}`;
  say(`\nWATEEN is already running at ${url} — opening it.`);
  openBrowser(url);
  process.exit(0);
}
if (port !== preferred) say(`Port ${preferred} is used by another program, using port ${port} instead.`);

// 6. Start the server
step('Starting WATEEN server…');
const tsxCli = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const child = spawn(process.execPath, [tsxCli, 'server.ts'], {
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'production', PORT: String(port), NODE_NO_WARNINGS: '1' },
});
let exited = false;
let ready = false;
child.on('exit', (code) => {
  exited = true;
  if (!ready) {
    console.error('\n[ERROR] The WATEEN server stopped before it was ready. Read the messages above.');
    process.exit(code || 1);
  }
  process.exit(code ?? 0);
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    if (!exited) child.kill();
  });
}

// 7. Wait for health, then open the browser
const deadline = Date.now() + 120_000;
while (!exited && Date.now() < deadline) {
  if (await wateenHealth(port)) {
    ready = true;
    break;
  }
  await new Promise((r) => setTimeout(r, 500));
}
if (!ready) {
  if (!exited) child.kill();
  fail('WATEEN did not respond within 2 minutes.', 'Read the messages above, then run START_WATEEN.bat again.');
}
const url = `http://localhost:${port}`;
const hasKey = Boolean((process.env.GEMINI_API_KEY || envFile.GEMINI_API_KEY || '').trim());
say('\n==============================================');
say(`  WATEEN is running:  ${url}`);
say(`  AI (Gemini): ${hasKey ? 'key found in .env' : 'NOT configured — site works, AI chat/vision disabled (see START_HERE.md)'}`);
say('  To stop WATEEN: close this window (or press Ctrl+C).');
say('==============================================\n');
openBrowser(url);
