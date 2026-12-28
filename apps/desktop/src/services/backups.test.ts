import { afterEach, test, expect, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { readFile } from '@tauri-apps/plugin-fs'
import { exportBackup, previewBackup } from './native'
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: vi.fn(async () => '/test/backup.sqlite3'),
  open: vi.fn(async () => '/test/backup.sqlite3'),
}))
vi.mock('@tauri-apps/plugin-fs', () => ({
  stat: vi.fn(async () => ({ size: 3 })),
  writeFile: vi.fn(async () => {}),
  readFile: vi.fn(async () => new Uint8Array([1, 2, 3])),
}))
afterEach(() => vi.resetAllMocks())
test('export does not report success if a file provider returns different backup bytes', async () => {
  vi.mocked(invoke).mockResolvedValueOnce(undefined).mockResolvedValueOnce(btoa('abc'))
  vi.mocked(readFile).mockResolvedValueOnce(new Uint8Array([0]))
  await expect(exportBackup()).rejects.toThrow('复读校验失败')
})
test('an untrusted malformed restore snapshot is rejected and its prepared native copy is cancelled', async () => {
  const id = crypto.randomUUID()
  vi.mocked(invoke)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ id, snapshot: { tasks: 'invalid' } })
    .mockResolvedValueOnce(undefined)
  await expect(previewBackup()).rejects.toThrow()
  expect(invoke).toHaveBeenLastCalledWith('backup_cancel', { id })
  expect(vi.mocked(invoke).mock.calls.some(([command]) => command === 'backup_commit')).toBe(false)
})
