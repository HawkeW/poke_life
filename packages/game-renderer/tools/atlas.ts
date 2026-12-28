import * as T from 'three'
import { human } from '../src/actors'
import { furnish } from '../src/room'

// Rows correspond to the CSS background positions in the desktop pet.
const poses = ['type', 'wave', 'stretch', 'rest', 'drink', 'yay'] as const
export function renderAtlas() {
  const scene = new T.Scene()
  const { deskGroup, cup } = furnish(new T.Scene())
  scene.add(deskGroup)
  const hero = human(deskGroup)
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  const tile = 256
  renderer.setSize(tile * 2, tile * 2)
  scene.add(new T.HemisphereLight(0xfffdf8, 0xffe4df, 1.94))
  const light = new T.DirectionalLight(0xffebc2, 2.14)
  light.position.set(5, 9, 4)
  scene.add(light)
  const cam = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 60)
  cam.position.set(6, 5, 7)
  cam.lookAt(0.04, 1.52, 0.58)
  const atlas = document.createElement('canvas')
  atlas.width = 8 * tile
  atlas.height = poses.length * tile
  const ctx = atlas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  poses.forEach((mode, row) => {
    cup.visible = mode !== 'drink'
    for (let frame = 0; frame < 8; frame++) {
      hero.poseForPet(mode, frame / 8)
      renderer.render(scene, cam)
      ctx.drawImage(renderer.domElement, frame * tile, row * tile, tile, tile)
    }
  })
  renderer.dispose()
  return atlas.toDataURL('image/webp', 0.92)
}
