// Run from the repository root after building the selected sync image.
// Creates only randomly named test resources and retains the stopped container
// and volume for inspection. Credentials remain in memory and are never logged.
const cp = require('node:child_process'),
  crypto = require('node:crypto'),
  http = require('node:http'),
  net = require('node:net'),
  assert = require('node:assert/strict')
const run = (...a) =>
  cp
    .execFileSync('docker', a, { encoding: 'utf8', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    .trim()
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
const wait = async (f) => {
  for (let i = 0; i < 100; i++) {
    try {
      const value = await f()
      if (value) return value
    } catch {}
    await delay(50)
  }
  throw Error('QA wait timed out')
}
const framesHaveClose = (bytes) => {
  let p = 0
  while (p + 2 <= bytes.length) {
    const op = bytes[p] & 15,
      len = bytes[p + 1] & 127
    if (len >= 126 || p + 2 + len > bytes.length) return false
    if (op === 8) return true
    p += 2 + len
  }
  return false
}
;(async () => {
  const suffix = crypto.randomUUID().slice(0, 8),
    name = 'pokelife-stop043-fixed-' + suffix,
    volume = 'pokelife-stop043-fixed-' + suffix,
    image = process.argv[2] || 'pokelife-stop043-fixed-sync',
    password = crypto.randomUUID() + crypto.randomUUID()
  console.log(JSON.stringify({ name, volume, image }))
  cp.execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '-i',
      '-e',
      'LIFE_PASSWORD_FILE=/dev/stdin',
      '-v',
      volume + ':/data',
      image,
      'add-user',
      'qa',
    ],
    { input: password, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  run('run', '-d', '--name', name, '-p', '127.0.0.1::3840', '-v', volume + ':/data', image)
  let address = run('port', name, '3840/tcp'),
    url = 'http://' + address
  await wait(async () => (await fetch(url + '/health')).ok)
  const post = async (path, body, token) => {
    const r = await fetch(url + '/v1/' + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(body),
    })
    assert.equal(r.status, 200)
    return r.json()
  }
  const session = await post('login', { username: 'qa', password })
  let received = Buffer.alloc(0),
    ws
  await new Promise((resolve, reject) => {
    const req = http.request(url + '/v1/updates', {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
        Authorization: 'Bearer ' + session.token,
      },
    })
    req.on('error', reject)
    req.on('upgrade', (_r, socket, head) => {
      ws = socket
      received = head
      socket.on('data', (b) => (received = Buffer.concat([received, b])))
      socket.on('error', () => {})
      resolve()
    })
    req.end()
  })
  const event = {
      id: crypto.randomUUID(),
      day: '2026-12-29',
      at: '2026-12-29T08:00:00+08:00',
      action: 'drink',
    },
    body = JSON.stringify({ cursor: 0, events: [event] })
  const socket = net.createConnection({ host: '127.0.0.1', port: Number(address.split(':').at(-1)) })
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('error', reject)
  })
  let response = ''
  socket.on('data', (b) => (response += b))
  const responseDone = new Promise((resolve, reject) => {
    socket.once('end', resolve)
    socket.once('error', reject)
  })
  const half = Math.floor(body.length / 2)
  socket.write(
    `POST /v1/sync HTTP/1.1\r\nHost: ${address}\r\nAuthorization: Bearer ${session.token}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nExpect: 100-continue\r\nConnection: close\r\n\r\n` +
      body.slice(0, half),
  )
  await wait(() => response.startsWith('HTTP/1.1 100'))
  const began = Date.now()
  let completed = false
  const child = cp.spawn('docker', ['stop', '--timeout', '5', name], { windowsHide: true, stdio: 'ignore' })
  const stopped = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code) => {
      completed = true
      code === 0 ? resolve() : reject(Error('docker stop ' + code))
    })
  })
  await wait(() => framesHaveClose(received))
  assert.equal(completed, false, 'must drain incomplete accepted request')
  socket.write(body.slice(half))
  await responseDone
  assert(response.includes('HTTP/1.1 200'))
  await stopped
  const elapsed = Date.now() - began,
    state = JSON.parse(run('inspect', name, '--format', '{{json .State}}'))
  assert.equal(state.ExitCode, 0)
  assert.equal(state.OOMKilled, false)
  assert(elapsed < 5000)
  ws.destroy()
  const events = run(
    'events',
    '--since',
    '1m',
    '--until',
    '0s',
    '--filter',
    'container=' + name,
    '--filter',
    'type=container',
    '--format',
    '{{.Action}} {{index .Actor.Attributes "signal"}}',
  )
  assert(events.includes('kill 15'))
  assert(!events.includes('kill 9'))
  run('start', name)
  address = run('port', name, '3840/tcp')
  url = 'http://' + address
  await wait(async () => (await fetch(url + '/health')).ok)
  const page = await post('sync', { cursor: 0, events: [event] }, session.token)
  assert.equal(page.changes.length, 1)
  assert.equal(page.changes[0].cups, 1)
  await post('login', { username: 'qa', password })
  const beganIdle = Date.now()
  run('stop', '--timeout', '5', name)
  const idleMs = Date.now() - beganIdle,
    idle = JSON.parse(run('inspect', name, '--format', '{{json .State}}'))
  assert.equal(idle.ExitCode, 0)
  assert.equal(idle.OOMKilled, false)
  assert(idleMs < 5000)
  const result = {
    name,
    volume,
    image,
    signal: 'SIGTERM',
    activeStopMs: elapsed,
    idleStopMs: idleMs,
    activeExitCode: state.ExitCode,
    idleExitCode: idle.ExitCode,
    OOMKilled: false,
    webSocketClose: true,
    activeHttpCommit: true,
    restartPersistence: true,
    retryIdempotent: true,
    noSigkill: true,
  }
  console.log(
    'PASS actual Docker SIGTERM: WebSocket closes, active HTTP drains, exit 0 without OOM/SIGKILL, restart and exact retry preserve one cup.',
  )
  console.log(JSON.stringify(result))
})().catch((e) => {
  console.error('Docker stop QA failed: ' + e.message)
  process.exit(1)
})
