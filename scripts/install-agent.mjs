import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const base = join(import.meta.dirname, '../apps/desktop/src-tauri')
const extension = process.platform === 'win32' ? '.exe' : ''
const bin = join(homedir(), '.local/bin', 'poke-life' + extension)
const skill = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'skills/poke-life')
const source = join(import.meta.dirname, '../skills/poke-life')
const run = (args) =>
  execFileSync('cargo', [...args, '--manifest-path', join(base, 'Cargo.toml')], {
    cwd: base,
    encoding: 'utf8',
  })
const target = JSON.parse(
  run(['metadata', '--no-deps', '--format-version', '1', '--locked']),
).target_directory
run(['build', '--release', '--locked', '--package', 'life-store', '--bin', 'poke-life-cli'])
const files = [
  [join(target, 'release', 'poke-life-cli' + extension), bin],
  ...['SKILL.md', 'agents/openai.yaml'].map((file) => [join(source, file), join(skill, file)]),
]
for (const [from, to] of files) {
  if (!existsSync(from)) throw new Error('找不到 ' + from)
  if (
    existsSync(to) &&
    !process.argv.includes('--update') &&
    !readFileSync(from).equals(readFileSync(to))
  ) {
    throw new Error('已有不同版本 ' + to + '，确认要替换时运行 pnpm install:agent --update')
  }
}
for (const [from, to] of files) {
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
}
if (!extension) chmodSync(bin, 0o755)
console.log(execFileSync(bin, ['--version'], { encoding: 'utf8' }).trim(), bin)
console.log('Codex skill', skill)
