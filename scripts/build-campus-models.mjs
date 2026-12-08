// Build the Blender campus models listed in scripts/campus-models.json and compress them for the web.
//
//   npm run campus:models                      # list the models
//   npm run campus:models -- engineering       # build one (or several) by name
//   npm run campus:models -- all               # rebuild everything that needs no extra input
//   npm run campus:models -- benches --input ~/Downloads/wood_floor_deck
//
// Blender: set BLENDER to the executable, or have `blender` on PATH (4.3 or newer). A Python that has the
// `bpy` module (pip install bpy) also works: set CAMPUS_BPY_PYTHON to it. gltfpack runs through npx.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'scripts/campus-models.json'), 'utf8'));
const args = process.argv.slice(2);
const inputAt = args.indexOf('--input');
const input = inputAt >= 0 ? args.splice(inputAt, 2)[1] : undefined;
const names = args.filter(arg => !arg.startsWith('--'));

if (!names.length) {
  console.log('npm run campus:models -- <name ...|all>\n');
  for (const model of manifest.models) console.log(`  ${model.name.padEnd(16)} ${model.script} → ${model.output}${model.input ? ' (--input 필요)' : ''}`);
  process.exit(0);
}
const unknown = names.filter(name => name !== 'all' && !manifest.models.some(model => model.name === name));
if (unknown.length) {
  console.error(`scripts/campus-models.json에 없는 모델이에요: ${unknown.join(', ')}`);
  process.exit(1);
}
const selected = manifest.models.filter(model => names.includes(model.name) || names.includes('all') && !model.input);

// npx is a .cmd script on Windows, which spawnSync cannot start without a shell: run npm's npx-cli.js with node.
const npxCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
const npx = process.platform === 'win32' && existsSync(npxCli) ? [process.execPath, npxCli] : ['npx'];

function run(command, list, label) {
  const result = spawnSync(command, list, { cwd: root, stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    console.error(`${label} 실패${result.error ? `: ${result.error.message}` : ` (종료 코드 ${result.status})`}`);
    process.exit(1);
  }
}

function blender() {
  if (process.env.CAMPUS_BPY_PYTHON) return { command: process.env.CAMPUS_BPY_PYTHON, prefix: script => [script, '--'] };
  const command = process.env.BLENDER || 'blender';
  const probe = spawnSync(command, ['--version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    console.error('Blender를 찾을 수 없어요. BLENDER에 실행 파일 경로를 지정하거나, bpy 모듈이 있는 Python을 CAMPUS_BPY_PYTHON에 지정하세요.');
    process.exit(1);
  }
  console.log(probe.stdout.split('\n')[0]);
  return { command, prefix: script => ['--background', '--factory-startup', '--python-exit-code', '1', '--python', script, '--'] };
}

function glbNodes(file) {
  const glb = readFileSync(file);
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  return { names: new Set((json.nodes ?? []).map(node => node.name).filter(Boolean)), meshes: json.meshes?.length ?? 0 };
}

const tool = blender();
const scratch = mkdtempSync(join(tmpdir(), 'campus-models-'));
try {
  for (const model of selected) {
    if (model.input && !input) {
      console.error(`${model.name}: --input으로 ${model.input} 경로를 넘겨 주세요.`);
      process.exit(1);
    }
    const started = Date.now();
    const raw = model.pack ? join(scratch, `${model.name}-raw.glb`) : undefined;
    console.log(`\n▶ ${model.name}: ${model.script}`);
    run(tool.command, [...tool.prefix(model.script), ...(raw ? [raw] : []), ...(model.input ? [input] : [])], `${model.name} 모델링`);
    if (raw) {
      run(npx[0], [...npx.slice(1), '--yes', '--package=gltfpack@0.18.0', 'gltfpack', '-i', raw, '-o', model.output,
        ...manifest.gltfpack, ...(model.keepNames ? ['-kn'] : [])], `${model.name} 압축`);
    }
    const { names: nodes, meshes } = glbNodes(join(root, model.output));
    const missing = (model.nodes ?? []).filter(name => !nodes.has(name));
    if (missing.length) {
      console.error(`${model.output}에 필요한 노드가 없어요: ${missing.join(', ')}`);
      process.exit(1);
    }
    const size = statSync(join(root, model.output)).size / 1024 / 1024;
    console.log(`✔ ${model.output} ${size.toFixed(2)} MB, 메시 ${meshes}개, ${((Date.now() - started) / 1000).toFixed(1)}초`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
