import { run } from './deploy-release.mjs'

// API 37 is published as android-37.0; android-37 is not a repository package.
export const SDK_PACKAGES = ['platforms;android-37.0', 'build-tools;37.0.0', 'ndk;28.2.13676358']
export function checkSdkPackages(listing) {
  for (const name of SDK_PACKAGES) {
    if (!listing.split(/\r?\n/).some((line) => line.trim().split(/\s*\|\s*/)[0] === name))
      throw new Error(`Android stable repository package unavailable: ${name}`)
  }
}
if (process.argv[2] === 'install') {
  checkSdkPackages(run('sdkmanager', ['--list', '--channel=0'], { capture: true }))
  run('sdkmanager', ['--channel=0', ...SDK_PACKAGES])
}
