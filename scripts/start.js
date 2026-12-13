// Smart launcher: only rebuilds if the frontend hasn't been built yet,
// and checks that the Electron binary is present before launching.
import { existsSync } from 'node:fs'
import { execSync } from 'node:child_process'

// Check that the Electron binary was actually downloaded during install.
// If ELECTRON_SKIP_BINARY_DOWNLOAD=1 was used, it won't be here.
const electronBinary =
  existsSync('node_modules/electron/dist/electron') ||
  existsSync('node_modules/electron/dist/electron.exe') ||
  existsSync('node_modules/electron/dist/Electron.app')

if (!electronBinary) {
  console.error(
    '\nElectron binary not found. It was probably skipped during installation.\n' +
      'Run this once to download it:\n\n' +
      '  node node_modules/electron/install.js\n\n' +
      'Or reinstall without the skip flag:\n\n' +
      '  npm ci\n',
  )
  process.exit(1)
}

const needsBuild = !existsSync('dist/index.html')

if (needsBuild) {
  console.log('First run — building the interface…')
  execSync('node scripts/prepare.js', { stdio: 'inherit' })
  execSync('npx vite build', { stdio: 'inherit' })
  console.log('Build complete. Starting GalileoX…')
} else {
  // Still run prepare (copies whisper WASM) — it's instant.
  execSync('node scripts/prepare.js', { stdio: 'inherit' })
}

