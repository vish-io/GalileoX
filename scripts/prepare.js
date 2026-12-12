import { cpSync } from 'node:fs'
cpSync('node_modules/@fugood/node-whisper-wasm', 'public/speech', { recursive: true })
