import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

export const APPLICATION_ID = 'com.oncew.pokelife'
export function configureAndroidProject(root) {
  const gradle = path.join(root, 'app/build.gradle.kts')
  let source = readFileSync(gradle, 'utf8')
  const oldNamespace = source.match(/namespace\s*=\s*"([^"]+)"/)?.[1]
  for (const key of ['namespace', 'applicationId']) {
    const pattern = new RegExp(`(${key}\\s*=\\s*)"[^"]+"`, 'g')
    if (!pattern.test(source)) throw new Error(`Generated Gradle missing ${key}`)
    source = source.replace(pattern, `$1"${APPLICATION_ID}"`)
  }
  // Rehome generated Java/Kotlin sources, never touch installed applications/data.
  if (oldNamespace && oldNamespace !== APPLICATION_ID) {
    for (const language of ['java', 'kotlin']) {
      const tree = path.join(root, 'app/src/main', language)
      const visit = (folder) =>
        existsSync(folder)
          ? readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
              entry.isDirectory() ? visit(path.join(folder, entry.name)) : [path.join(folder, entry.name)],
            )
          : []
      for (const file of visit(tree).filter((file) => /\.(kt|java)$/.test(file))) {
        const text = readFileSync(file, 'utf8')
        const original = text.match(/^package\s+([\w.]+)/m)?.[1]
        if (original !== oldNamespace && !original?.startsWith(oldNamespace + '.')) continue
        const replacement = APPLICATION_ID + original.slice(oldNamespace.length)
        const destination = path.join(tree, ...replacement.split('.'), path.basename(file))
        mkdirSync(path.dirname(destination), { recursive: true })
        // MainActivity will be replaced by the tracked template immediately after this.
        if (existsSync(destination)) {
          if (path.basename(file) !== 'MainActivity.kt')
            throw new Error('Conflicting generated native sources; regenerate Android project')
          rmSync(file)
        } else {
          writeFileSync(file, text.replaceAll(oldNamespace, APPLICATION_ID))
          renameSync(file, destination)
        }
      }
    }
  }
  if (!source.includes('// poke-life release signing'))
    source += `
// poke-life release signing: passwords stay in the environment.
android {
    signingConfigs {
        create("pokeLifeRelease") {
            storeFile = System.getenv("ANDROID_KEYSTORE_PATH")?.let { file(it) }
            storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("ANDROID_KEY_ALIAS")
            keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
        }
    }
    buildTypes.getByName("release") {
        signingConfig = signingConfigs.getByName("pokeLifeRelease")
    }
}
`
  writeFileSync(gradle, source)
}
