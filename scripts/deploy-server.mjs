import { existsSync } from 'node:fs'
import { run } from './deploy-release.mjs'

// Separate, local-only entry for the existing first-install script. No SSH/host defaults.
const mode = process.argv.slice(2)
if (mode.length === 1 && mode[0] === '--dry-run') {
  console.log(
    '仅在目标 Linux 主机首次安装：准备 /opt/poke-life/staging 后执行 bash deploy/poke-life/deploy.sh。现有容器或数据库会拒绝部署；升级步骤见 deploy/poke-life/README.md。此命令未连接任何主机。',
  )
} else if (mode.length === 1 && mode[0] === '--execute-local-initial-install') {
  if (process.platform !== 'linux' || process.getuid?.() !== 0)
    throw new Error('Only run explicitly as root on the intended Linux target')
  for (const file of ['image.tar.gz', 'backup.py', 'poke-life-backup.service', 'poke-life-backup.timer'])
    if (!existsSync(`/opt/poke-life/staging/${file}`)) throw new Error(`Missing staging file: ${file}`)
  run('bash', ['deploy/poke-life/deploy.sh'])
} else {
  console.error(
    'Required: --dry-run | --execute-local-initial-install. This entry never runs with deploy:release.',
  )
  process.exitCode = 1
}
