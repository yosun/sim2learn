import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = path.join(ROOT, '.kiro', 'gcp-project.json');
const FIREBASE_CONFIG_PATH = path.join(ROOT, 'firebase.json');
const FIREBASE_RC_PATH = path.join(ROOT, '.firebaserc');
const REQUIRED_APIS = new Set([
  'aiplatform.googleapis.com',
  'artifactregistry.googleapis.com',
  'cloudbuild.googleapis.com',
  'run.googleapis.com'
]);
const PRODUCTION_APPROVAL_FLAG = '--approve-production';
const LIVE_MODEL_FLAG = '--live-model';

function fail(message) {
  throw new Error(`Worldmatica release: ${message}`);
}

function renderedCommand(command, args) {
  return [command, ...args].map(value => JSON.stringify(value)).join(' ');
}

function run(command, args, { capture = false } = {}) {
  console.log(`$ ${renderedCommand(command, args)}`);
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit'
  });
  if (result.error) fail(`could not run ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    const details = capture ? (result.stderr || result.stdout || '').trim() : '';
    fail(`${command} exited with status ${result.status}${details ? `: ${details}` : ''}`);
  }
  return capture ? result.stdout.trim() : '';
}

function runJson(command, args) {
  const output = run(command, [...args, '--format=json'], { capture: true });
  try {
    return JSON.parse(output);
  } catch {
    fail(`${command} returned invalid JSON`);
  }
}

function requireString(source, name) {
  const value = source[name];
  if (typeof value !== 'string' || !value.trim()) fail(`${name} must be a non-empty string in .kiro/gcp-project.json`);
  return value.trim();
}

function requirePositiveInteger(source, name) {
  const value = source[name];
  if (!Number.isInteger(value) || value <= 0) fail(`${name} must be a positive integer in .kiro/gcp-project.json`);
  return value;
}

async function readJson(filePath, description) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    fail(`could not read ${description}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function readReleaseConfig() {
  const raw = await readJson(CONFIG_PATH, '.kiro/gcp-project.json');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('.kiro/gcp-project.json must contain an object');
  const cloudRun = raw.cloudRun;
  if (!cloudRun || typeof cloudRun !== 'object' || Array.isArray(cloudRun)) fail('cloudRun must be an object in .kiro/gcp-project.json');
  const rateLimits = cloudRun.rateLimits;
  if (!rateLimits || typeof rateLimits !== 'object' || Array.isArray(rateLimits)) fail('cloudRun.rateLimits must be an object in .kiro/gcp-project.json');

  const config = {
    projectId: requireString(raw, 'projectId'),
    region: requireString(raw, 'region'),
    cloudRunService: requireString(raw, 'cloudRunService'),
    firebaseHostingSite: requireString(raw, 'firebaseHostingSite'),
    publicUrl: requireString(raw, 'publicUrl').replace(/\/$/, ''),
    buildServiceAccount: requireString(raw, 'buildServiceAccount'),
    runtimeServiceAccount: requireString(raw, 'runtimeServiceAccount'),
    vertexLocation: requireString(raw, 'vertexLocation'),
    cloudRun: {
      memory: requireString(cloudRun, 'memory'),
      maxInstances: requirePositiveInteger(cloudRun, 'maxInstances'),
      concurrency: requirePositiveInteger(cloudRun, 'concurrency'),
      rateLimits: {
        windowMs: requirePositiveInteger(rateLimits, 'windowMs'),
        perClient: requirePositiveInteger(rateLimits, 'perClient'),
        global: requirePositiveInteger(rateLimits, 'global')
      }
    }
  };

  let parsedUrl;
  try {
    parsedUrl = new URL(config.publicUrl);
  } catch {
    fail('publicUrl must be a valid absolute URL');
  }
  if (parsedUrl.protocol !== 'https:') fail('publicUrl must use HTTPS');
  return config;
}

async function validateRepositoryConfiguration(config) {
  const firebase = await readJson(FIREBASE_CONFIG_PATH, 'firebase.json');
  const hosting = firebase?.hosting;
  if (!hosting || Array.isArray(hosting) || typeof hosting !== 'object') fail('firebase.json must define one hosting object');
  if (hosting.site !== config.firebaseHostingSite) {
    fail(`firebase.json hosting.site must equal firebaseHostingSite (${config.firebaseHostingSite})`);
  }
  if (hosting.public !== 'dist') fail('firebase.json hosting.public must be dist');
  if (!Array.isArray(hosting.rewrites)) fail('firebase.json hosting.rewrites must be an array');
  const apiRewrite = hosting.rewrites.find(rewrite => rewrite?.source === '/api/**');
  if (apiRewrite?.run?.serviceId !== config.cloudRunService || apiRewrite?.run?.region !== config.region) {
    fail('firebase.json /api/** rewrite must target the configured Cloud Run service and region');
  }
  const fallback = hosting.rewrites.at(-1);
  if (fallback?.source !== '**' || fallback?.destination !== '/index.html') {
    fail('firebase.json must end with the SPA fallback rewrite');
  }

  const firebaseRc = await readJson(FIREBASE_RC_PATH, '.firebaserc');
  if (firebaseRc?.projects?.default !== config.projectId) {
    fail(`.firebaserc default project must equal projectId (${config.projectId})`);
  }
}

function commandExists(command) {
  const result = spawnSync(command, ['--version'], { cwd: ROOT, encoding: 'utf8', stdio: 'ignore' });
  return !result.error && result.status === 0;
}

function cloudRunEnvironment(config) {
  return [
    'WORLDMATICA_GEMINI_AUTH_MODE=vertex-adc',
    `GOOGLE_CLOUD_PROJECT=${config.projectId}`,
    `GOOGLE_CLOUD_LOCATION=${config.vertexLocation}`,
    `WORLDMATICA_RATE_LIMIT_WINDOW_MS=${config.cloudRun.rateLimits.windowMs}`,
    `WORLDMATICA_RATE_LIMIT_PER_CLIENT=${config.cloudRun.rateLimits.perClient}`,
    `WORLDMATICA_RATE_LIMIT_GLOBAL=${config.cloudRun.rateLimits.global}`
  ].join(',');
}

function cloudRunDeployArguments(config, { candidate }) {
  return [
    'run', 'deploy', config.cloudRunService,
    '--source', '.',
    `--project=${config.projectId}`,
    `--region=${config.region}`,
    `--build-service-account=projects/${config.projectId}/serviceAccounts/${config.buildServiceAccount}`,
    `--service-account=${config.runtimeServiceAccount}`,
    '--allow-unauthenticated',
    '--remove-secrets=GEMINI_API_KEY',
    `--set-env-vars=${cloudRunEnvironment(config)}`,
    `--memory=${config.cloudRun.memory}`,
    `--max-instances=${config.cloudRun.maxInstances}`,
    `--concurrency=${config.cloudRun.concurrency}`,
    '--quiet',
    ...(candidate ? ['--no-traffic', '--tag=candidate'] : [])
  ];
}

function serviceDescription(config) {
  return runJson('gcloud', [
    'run', 'services', 'describe', config.cloudRunService,
    `--project=${config.projectId}`,
    `--region=${config.region}`
  ]);
}

function latestCandidate(config) {
  const service = serviceDescription(config);
  const revision = service?.status?.latestReadyRevisionName;
  if (typeof revision !== 'string' || !revision) fail('Cloud Run did not report a ready candidate revision');
  const candidate = service?.status?.traffic?.find(traffic => traffic?.tag === 'candidate' && traffic?.revisionName === revision);
  if (!candidate?.url) fail(`Cloud Run revision ${revision} has no candidate tag URL`);
  return { revision, url: candidate.url.replace(/\/$/, '') };
}

async function wait(milliseconds) {
  await new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function requestJson(url, label, attempts = 12) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, { headers: { accept: 'application/json' } });
      const body = await response.json().catch(() => undefined);
      if (response.ok && body !== undefined) return { response, body };
      lastError = new Error(`${label} returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts) await wait(2_000);
  }
  fail(`${label} did not become ready: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

function assertAdcReadiness(body, label) {
  if (body?.configured !== true
    || body?.authenticationMode !== 'vertex-adc'
    || body?.secretSource !== 'cloud-run-service-account') {
    fail(`${label} is not configured for Cloud Run ADC`);
  }
}

async function verifyApiReadiness(baseUrl, label) {
  const { body } = await requestJson(`${baseUrl}/api/world-intelligence/status`, `${label} readiness`);
  assertAdcReadiness(body, label);
  console.log(`✓ ${label} is configured for Vertex ADC`);
}

async function verifyPublicRelease(config, { liveModel = false } = {}) {
  const root = await fetch(config.publicUrl, { redirect: 'follow' });
  const html = await root.text();
  if (!root.ok || !html.includes('<title>Worldmatica — Simulate to Learn</title>')) {
    fail(`${config.publicUrl} did not return the Worldmatica Hosting application`);
  }
  await verifyApiReadiness(config.publicUrl, 'Firebase Hosting API rewrite');

  const diagnostics = await fetch(`${config.publicUrl}/api/world-intelligence/diagnostics`);
  if (diagnostics.status !== 404) fail('production diagnostics route must return 404');
  console.log('✓ public Hosting application and protected diagnostics route verified');

  if (!liveModel) return;
  const response = await fetch(`${config.publicUrl}/api/world-intelligence`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      operation: 'designLearningWorld',
      input: {
        learnerPrompt: 'Help a high-school learner discover how pendulum length changes period using an observable experiment.'
      }
    })
  });
  const body = await response.json().catch(() => undefined);
  if (!response.ok || !body?.data || body?.trace?.status !== 'success') {
    fail(`opt-in live model smoke failed with HTTP ${response.status}`);
  }
  console.log('✓ opt-in live typed Gemini generation verified');
}

async function preflight(config) {
  await validateRepositoryConfiguration(config);
  if (!commandExists('gcloud')) fail('gcloud CLI is required; install and authenticate it before releasing');
  if (!commandExists('firebase')) fail('Firebase CLI is required; install and authenticate it before releasing');

  const activeAccount = run('gcloud', ['auth', 'list', '--filter=status:ACTIVE', '--format=value(account)'], { capture: true });
  if (!activeAccount) fail('no active gcloud account; run gcloud auth login');
  run('gcloud', ['projects', 'describe', config.projectId, `--project=${config.projectId}`, '--format=value(projectNumber)'], { capture: true });
  const enabled = runJson('gcloud', ['services', 'list', '--enabled', `--project=${config.projectId}`]);
  const enabledNames = new Set(enabled.map(service => service?.config?.name));
  const missing = [...REQUIRED_APIS].filter(api => !enabledNames.has(api));
  if (missing.length) fail(`required APIs are disabled: ${missing.join(', ')}`);

  const service = serviceDescription(config);
  if (service?.spec?.template?.spec?.serviceAccountName !== config.runtimeServiceAccount) {
    fail(`Cloud Run service must use runtime service account ${config.runtimeServiceAccount}`);
  }
  console.log(`✓ preflight passed for ${config.projectId}/${config.region}/${config.cloudRunService} as ${activeAccount}`);
}

function runQualityChecks() {
  run('npm', ['run', 'lint']);
  run('npm', ['test']);
  run('npm', ['run', 'build']);
  run('npm', ['run', 'test:browser']);
  console.log('✓ local quality gate passed');
}

async function deployCandidate(config, { runChecks = true } = {}) {
  if (runChecks) {
    await preflight(config);
    runQualityChecks();
  }
  run('gcloud', cloudRunDeployArguments(config, { candidate: true }));
  const candidate = latestCandidate(config);
  await verifyApiReadiness(candidate.url, `Cloud Run candidate ${candidate.revision}`);
  console.log(`✓ candidate ready: ${candidate.revision} (${candidate.url})`);
  return candidate;
}

function requireProductionApproval(flags) {
  if (!flags.has(PRODUCTION_APPROVAL_FLAG)) {
    fail(`production changes require ${PRODUCTION_APPROVAL_FLAG}`);
  }
}

async function promoteRevision(config, revision) {
  if (!revision) fail('promotion requires --revision=<Cloud Run revision>');
  run('gcloud', [
    'run', 'services', 'update-traffic', config.cloudRunService,
    `--project=${config.projectId}`,
    `--region=${config.region}`,
    `--to-revisions=${revision}=100`,
    '--quiet'
  ]);
  const service = serviceDescription(config);
  const traffic = service?.status?.traffic ?? [];
  if (!traffic.some(entry => entry?.revisionName === revision && entry?.percent === 100)) {
    fail(`Cloud Run did not route 100% traffic to ${revision}`);
  }
  console.log(`✓ promoted ${revision} to 100% Cloud Run traffic`);
}

function deployHosting(config) {
  run('firebase', [
    'deploy', '--only', 'hosting',
    `--project=${config.projectId}`,
    '--non-interactive'
  ]);
  console.log(`✓ deployed Firebase Hosting site ${config.firebaseHostingSite}`);
}

function optionValue(args, name) {
  const inline = args.find(argument => argument.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function printHelp() {
  console.log(`Worldmatica release commands

  npm run release:preflight
  npm run release:check
  npm run release:candidate
  npm run release:promote -- --revision=worldmatica-000NN-xxx ${PRODUCTION_APPROVAL_FLAG}
  npm run release:hosting -- ${PRODUCTION_APPROVAL_FLAG}
  npm run release:verify
  npm run release:verify:live
  npm run deploy
  npm run deploy -- --live-model
  npm run release:deploy -- ${PRODUCTION_APPROVAL_FLAG}
  npm run release:rollback -- --revision=previous-revision ${PRODUCTION_APPROVAL_FLAG}

Candidate deploys are safe at zero traffic. npm run deploy is the canonical approved full-release command. Lower-level promotion, Hosting-only deployment, release:deploy, and rollback modify public production and require explicit approval. ${LIVE_MODEL_FLAG} is the only command option that makes a billable Gemini request.`);
}

async function main() {
  const [command = 'help', ...arguments_] = process.argv.slice(2);
  const flags = new Set(arguments_.filter(argument => argument.startsWith('--')));
  const config = await readReleaseConfig();

  switch (command) {
    case 'help':
      printHelp();
      return;
    case 'preflight':
      await preflight(config);
      return;
    case 'check':
      await preflight(config);
      runQualityChecks();
      return;
    case 'candidate':
      await deployCandidate(config);
      return;
    case 'promote':
      requireProductionApproval(flags);
      await preflight(config);
      await promoteRevision(config, optionValue(arguments_, '--revision'));
      return;
    case 'hosting':
      requireProductionApproval(flags);
      await preflight(config);
      deployHosting(config);
      await verifyPublicRelease(config);
      return;
    case 'verify':
      await validateRepositoryConfiguration(config);
      await verifyPublicRelease(config, { liveModel: flags.has(LIVE_MODEL_FLAG) });
      return;
    case 'deploy': {
      requireProductionApproval(flags);
      await preflight(config);
      runQualityChecks();
      const candidate = await deployCandidate(config, { runChecks: false });
      await promoteRevision(config, candidate.revision);
      deployHosting(config);
      await verifyPublicRelease(config, { liveModel: flags.has(LIVE_MODEL_FLAG) });
      return;
    }
    case 'rollback':
      requireProductionApproval(flags);
      await preflight(config);
      await promoteRevision(config, optionValue(arguments_, '--revision'));
      return;
    default:
      fail(`unknown command ${command}; run npm run release:help`);
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
