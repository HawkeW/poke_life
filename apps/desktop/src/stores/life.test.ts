import { afterEach, test, vi, expect } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { newLife } from '@poke-life/game-core'
import type { Snapshot } from '@poke-life/contracts'
import { useLife } from './life'
import * as native from '../services/native'

vi.mock('../services/native', () => ({
  onWaterSynced: vi.fn(async () => () => {}),
  onTasksSynced: vi.fn(async () => () => {}),
  onWater: vi.fn(async () => () => {}),
  onTasksChanged: vi.fn(async () => () => {}),
  readLife: vi.fn(),
  readGrants: vi.fn(async () => []),
  saveRoom: vi.fn(),
}))
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
test('CLI updates the live room and a stale edit is recovered without overwriting a remote task', async () => {
  vi.stubGlobal('window', { clearTimeout: () => {}, setTimeout: () => 1 })
  setActivePinia(createPinia())
  const s = newLife()
  const day = s.started
  const task = { id: 'a', title: '拍照', created: day, done: null }
  const fresh: Snapshot = { ...s, cliRevision: 1, tasks: [task] }
  vi.mocked(native.readLife).mockResolvedValueOnce(s).mockResolvedValueOnce(fresh)
  const life = useLife()
  await life.init()
  const changed = vi.mocked(native.onTasksChanged).mock.calls[0][0]
  changed(1)
  await vi.waitFor(() => expect(life.tasks[0]?.title).toBe('拍照'))
  const active = life.tasks[0]
  const snapshot: Snapshot = {
    ...fresh,
    cliRevision: 2,
    tasks: [
      { ...task, done: day },
      { id: 'b', created: day, title: '学习', done: null },
    ],
    grants: [
      {
        seq: 1,
        day,
        at: day,
        label: '拍照',
        rule: 'task/1',
        source: 'task/' + day + '/a',
        event: 'e',
        reverses: null,
        xp: { life: 30, 创造: 20 },
      },
    ],
  }
  vi.mocked(native.readLife).mockResolvedValueOnce(snapshot)
  vi.mocked(native.saveRoom).mockRejectedValueOnce('STALE_ROOM')
  active.deleted = true
  life.state.name = '未写入'
  await life.save()
  expect(life.notice).toContain('未保存')
  expect(life.state.name).toBe('小满')
  expect(active.done).toBe(day)
  expect(active.deleted).toBeUndefined()
  expect(life.tasks).toHaveLength(2)
  expect(life.stats.xp).toBe(30)
  expect(life.state.cliRevision).toBe(2)
  changed(2)
  expect(native.readLife).toHaveBeenCalledTimes(3)
  life.$dispose()
})
test('remote water refreshes the room without replaying old celebrations or replacing local tasks', async () => {
  vi.stubGlobal('window', { clearTimeout: () => {}, setTimeout: () => 1 })
  setActivePinia(createPinia())
  const s = newLife()
  const task = { id: 'local', created: s.started, title: '读书', done: null }
  vi.mocked(native.readLife)
    .mockResolvedValueOnce({ ...s, tasks: [task] })
    .mockResolvedValueOnce({ ...s, days: { [s.started]: { cups: 2 } } })
  const life = useLife()
  await life.init()
  vi.mocked(native.onWaterSynced).mock.calls[0][0]()
  await vi.waitFor(() => expect(life.state.days[s.started]?.cups).toBe(2))
  expect(life.state.tasks[0].title).toBe('读书')
  expect(life.notice).toBe('')
})

test('a delayed remote snapshot cannot replace a newer local drink', async () => {
  vi.stubGlobal('window', { clearTimeout: () => {}, setTimeout: () => 1 })
  setActivePinia(createPinia())
  const initial = newLife()
  const day = initial.started
  let release: (snapshot: Snapshot) => void = () => {}
  const delayed = new Promise<Snapshot>((resolve) => {
    release = resolve
  })
  vi.mocked(native.readLife)
    .mockResolvedValueOnce(initial)
    .mockReturnValueOnce(delayed)
    .mockResolvedValue({ ...initial, days: { [day]: { cups: 3 } } })
  const life = useLife()
  await life.init()
  vi.mocked(native.onWaterSynced).mock.calls[0][0]()
  await vi.waitFor(() => expect(native.readLife).toHaveBeenCalledTimes(2))
  vi.mocked(native.onWater).mock.calls[0][0]({ day, cups: 3, delta: 1 })
  release({ ...initial, days: { [day]: { cups: 2 } } })
  await vi.waitFor(() => expect(native.readGrants).toHaveBeenCalled())
  expect(life.state.days[day]?.cups).toBe(3)
  life.$dispose()
})

test('the first remote eight-cup gift cannot overwrite a ninth cup during a second snapshot read', async () => {
  vi.stubGlobal('window', { clearTimeout: () => {}, setTimeout: () => 1 })
  setActivePinia(createPinia())
  const initial = newLife()
  const day = initial.started
  initial.days[day] = { cups: 7 }
  const earned: Snapshot = {
    ...initial,
    days: { [day]: { cups: 8 } },
    souvenir: {
      grant: 'eight',
      rule: 'first-eight/1',
      status: 'pending',
      memory: { id: crypto.randomUUID(), day },
      item: { id: crypto.randomUUID(), kind: 'water-drop', position: 'office/desk' },
    },
    grants: [
      {
        seq: 1,
        day,
        at: day,
        label: '八杯达标',
        rule: 'water/1',
        source: 'water/' + day + '/8',
        event: 'eight',
        reverses: null,
        xp: { life: 15, 健康: 5 },
      },
    ],
  }
  let finish: (snapshot: Snapshot) => void = () => {}
  const secondRead = new Promise<Snapshot>((resolve) => {
    finish = resolve
  })
  vi.mocked(native.readLife)
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce(earned)
    .mockReturnValueOnce(secondRead)
  const life = useLife()
  await life.init()
  vi.mocked(native.onWaterSynced).mock.calls[0][0]()
  await vi.waitFor(() =>
    expect(vi.mocked(native.readLife).mock.calls.length === 3 || life.state.days[day]?.cups === 8).toBe(
      true,
    ),
  )
  vi.mocked(native.onWater).mock.calls[0][0]({ day, cups: 9, delta: 1 })
  finish(earned)
  await vi.waitFor(() => expect(native.readGrants).toHaveBeenCalled())
  expect(life.state.days[day]?.cups).toBe(9)
  expect(life.state.souvenir?.grant).toBe('eight')
  life.$dispose()
})

test('remote task corrections explain linked ledger changes without replaying a level celebration', async () => {
  vi.stubGlobal('window', { clearTimeout: () => {}, setTimeout: () => 1 })
  setActivePinia(createPinia())
  const initial = newLife(),
    day = initial.started
  const grant = {
    seq: 1,
    day,
    at: day,
    label: '任务',
    rule: 'task/1',
    source: 'task/' + day + '/one',
    event: 'earned',
    reverses: null,
    xp: { life: 110 },
  }
  initial.tasks = [{ id: 'one', title: '任务', created: day, done: day }]
  initial.grants = [grant]
  const corrected: Snapshot = {
    ...initial,
    cliRevision: 1,
    tasks: [{ ...initial.tasks[0], done: null }],
    grants: [grant, { ...grant, seq: 2, event: 'correction', reverses: 'earned', xp: { life: -110 } }],
  }
  vi.mocked(native.readLife).mockResolvedValueOnce(initial).mockResolvedValueOnce(corrected)
  const life = useLife()
  await life.init()
  vi.mocked(native.onTasksSynced).mock.calls[0][0]()
  await vi.waitFor(() => expect(life.stats.xp).toBe(0))
  expect(life.notice).toContain('关联流水')
  expect(life.notice).not.toContain('人生升级')
  life.$dispose()
})
