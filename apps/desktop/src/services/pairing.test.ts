import { test, expect } from 'vitest'
import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { pairingText, parsePairing } from './pairing'
test('a generated device QR decodes to a typed pairing payload', () => {
  const server = 'https://life.example.org',
    code = '0123456789abcdef'
  const qr = QRCode.create(pairingText(server, code), { errorCorrectionLevel: 'M' }),
    scale = 5,
    margin = 4
  const width = (qr.modules.size + margin * 2) * scale,
    rgba = new Uint8ClampedArray(width * width * 4).fill(255)
  for (let row = 0; row < qr.modules.size; row++)
    for (let col = 0; col < qr.modules.size; col++)
      if (qr.modules.get(row, col)) {
        for (let y = 0; y < scale; y++)
          for (let x = 0; x < scale; x++) {
            const offset = (((row + margin) * scale + y) * width + (col + margin) * scale + x) * 4
            rgba[offset] = 0
            rgba[offset + 1] = 0
            rgba[offset + 2] = 0
          }
      }
  const decoded = jsQR(rgba, width, width)
  expect(decoded).not.toBeNull()
  expect(parsePairing(decoded!.data)).toEqual({ kind: 'poke-life-device', version: 1, server, code })
})
test('invitations, credentials in URLs and unknown QR types cannot authorize pairing', () => {
  const base = {
    kind: 'poke-life-device',
    version: 1,
    server: 'https://life.example.org',
    code: '0123456789abcdef',
  }
  for (const change of [
    { kind: 'poke-life-invitation' },
    { version: 2 },
    { code: 'invite_' + 'a'.repeat(64) },
    { server: 'http://outside.example.org' },
    { server: 'https://user@example.org' },
    { extra: true },
  ])
    expect(() => parsePairing(JSON.stringify({ ...base, ...change }))).toThrow()
})
