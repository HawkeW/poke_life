import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { devicePairSchema, type DevicePair } from '@poke-life/contracts'
export function pairingText(server: string, code: string) {
  return JSON.stringify(devicePairSchema.parse({ kind: 'poke-life-device', version: 1, server, code }))
}
export const pairingImage = (server: string, code: string) =>
  QRCode.toDataURL(pairingText(server, code), { width: 320, margin: 4, errorCorrectionLevel: 'M' })
export function parsePairing(text: string): DevicePair {
  if (text.length > 4096) throw new Error('二维码内容过长')
  return devicePairSchema.parse(JSON.parse(text))
}
export async function scanPairingImage(file: File): Promise<DevicePair> {
  if (!file.type.startsWith('image/') || file.size > 8 * 1024 * 1024)
    throw new Error('请选择不超过 8 MiB 的二维码图片')
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('无法读取二维码图片')
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const decoded = jsQR(image.data, image.width, image.height)
    if (!decoded) throw new Error('未识别出设备配对二维码，可改用手动配对码')
    return parsePairing(decoded.data)
  } finally {
    bitmap.close()
  }
}
