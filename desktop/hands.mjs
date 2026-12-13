// desktop/hands.mjs — OS input simulation for Hands and Dictation.
// Like NUS Companion's Hands: clicks, types, scrolls and presses keys
// on screen. Platform-specific via PowerShell (Windows), AppleScript
// (macOS) and xdotool (Linux). No native addons — uses child_process.

import { exec } from 'node:child_process'
import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

const platform = process.platform
const scriptDir = join(tmpdir(), 'galileox-hands')

async function ensureDir() {
  if (!existsSync(scriptDir)) await mkdir(scriptDir, { recursive: true })
}

function run(cmd) {
  return new Promise((resolve, reject) => {
    exec(cmd, { timeout: 10000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr?.trim() || err.message))
      else resolve(stdout?.trim())
    })
  })
}

async function runPS(script) {
  await ensureDir()
  const file = join(scriptDir, `action-${Date.now()}.ps1`)
  await writeFile(file, script, 'utf8')
  return run(
    `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${file}"`,
  )
}

// ── CLICK ────────────────────────────────────────────────────────
export async function click(x, y, button = 'left') {
  if (platform === 'win32') {
    const down = button === 'right' ? 0x0008 : 0x0002 // RIGHTDOWN : LEFTDOWN
    const up = button === 'right' ? 0x0010 : 0x0004 // RIGHTUP : LEFTUP
    return runPS(`
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class M { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint c, uint i); }'
[M]::SetCursorPos(${Math.round(x)}, ${Math.round(y)})
Start-Sleep -Milliseconds 80
[M]::mouse_event(${down}, 0, 0, 0, 0)
Start-Sleep -Milliseconds 50
[M]::mouse_event(${up}, 0, 0, 0, 0)
`)
  }
  if (platform === 'darwin') {
    const btn = button === 'right' ? 'rclick' : 'c'
    return run(`cliclick ${btn}:${Math.round(x)},${Math.round(y)} 2>/dev/null || true`)
  }
  // Linux
  const btn = button === 'right' ? '3' : '1'
  return run(`xdotool mousemove ${Math.round(x)} ${Math.round(y)} click ${btn} 2>/dev/null || true`)
}

// ── TYPE TEXT ────────────────────────────────────────────────────
export async function type(text) {
  if (!text) return
  if (platform === 'win32') {
    // SendKeys needs special escaping: + ^ % ~ ( ) { } are special chars.
    const escaped = text
      .replace(/\+/g, '{+}')
      .replace(/\^/g, '{^}')
      .replace(/%/g, '{%}')
      .replace(/~/g, '{~}')
      .replace(/\(/g, '{(}')
      .replace(/\)/g, '{)}')
      .replace(/\{/g, '{{}')
      .replace(/\}/g, '{}}')
      .replace(/\r\n/g, '{~}')
      .replace(/\n/g, '{~}')
    return runPS(`
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('${escaped.replace(/'/g, "''")}')
`)
  }
  if (platform === 'darwin') {
    // AppleScript keystroke
    const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
    return run(
      `osascript -e 'tell application "System Events" to keystroke "${escaped}"' 2>/dev/null || true`,
    )
  }
  // Linux
  const escaped = text.replace(/'/g, "'\\''")
  return run(`xdotool type -- '${escaped}' 2>/dev/null || true`)
}

// ── SCROLL ───────────────────────────────────────────────────────
export async function scroll(amount) {
  // amount: positive = down, negative = up
  if (platform === 'win32') {
    return runPS(`
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class M { [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint c, uint i); }'
[M]::mouse_event(0x0800, 0, 0, ${Math.round(amount * 120)}, 0)
`)
  }
  if (platform === 'darwin') {
    return run(`cliclict scroll ${Math.round(amount * 3)} 2>/dev/null || true`)
  }
  return run(`xdotool click ${amount > 0 ? '5' : '4'} --repeat ${Math.abs(Math.round(amount))} 2>/dev/null || true`)
}

// ── KEY PRESS (combo like "ctrl+c", "enter", "alt+tab") ─────────
export async function keyPress(combo) {
  const normalized = combo.toLowerCase().replace(/\s/g, '')
  if (platform === 'win32') {
    // Map to SendKeys format
    const map = {
      ctrl: '^',
      shift: '+',
      alt: '%',
      cmd: '^',
      win: '',
    }
    let sk = ''
    const parts = normalized.split('+')
    for (const p of parts) {
      if (map[p]) sk += map[p]
      else {
        // Single key
        const keyMap = {
          enter: '{ENTER}',
          esc: '{ESC}',
          tab: '{TAB}',
          space: ' ',
          backspace: '{BACKSPACE}',
          delete: '{DELETE}',
          up: '{UP}',
          down: '{DOWN}',
          left: '{LEFT}',
          right: '{RIGHT}',
          home: '{HOME}',
          end: '{END}',
        }
        sk += keyMap[p] || p.toUpperCase()
      }
    }
    return runPS(`
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('${sk.replace(/'/g, "''")}')
`)
  }
  if (platform === 'darwin') {
    const parts = normalized.split('+')
    const key = parts.pop()
    const mods = parts.map((m) => (m === 'ctrl' ? 'control' : m === 'cmd' ? 'command' : m))
    const modStr = mods.length ? mods.join(' down, ') + ' down, ' : ''
    return run(
      `osascript -e 'tell application "System Events" to key code ${keyToMacKeyCode(key)} using {${modStr}}' 2>/dev/null || true`,
    )
  }
  // Linux
  const xdotoolKeys = normalized
    .replace(/\+/g, '+')
    .replace(/enter/g, 'Return')
    .replace(/esc/g, 'Escape')
    .replace(/space/g, 'space')
    .replace(/cmd/g, 'super')
    .replace(/win/g, 'super')
  return run(`xdotool key '${xdotoolKeys}' 2>/dev/null || true`)
}

// ── EXECUTE A SEQUENCE OF ACTIONS ───────────────────────────────
let executing = false
let abortFlag = false

export function isExecuting() {
  return executing
}

export function abortExecution() {
  abortFlag = true
}

export async function executeActions(actions) {
  if (executing) throw new Error('Hands is already executing. Wait or stop first.')
  check(typeof actions?.length === 'number' && actions.length <= 8, 'Invalid actions.')
  executing = true
  abortFlag = false
  try {
    for (const action of actions) {
      if (abortFlag) break
      // Validate each action before executing.
      check(
        ['click', 'type', 'key', 'scroll', 'wait'].includes(action.type),
        `Unknown action type: ${action.type}`,
      )
      switch (action.type) {
        case 'click':
          check(
            Number.isFinite(action.x) && Number.isFinite(action.y),
            'Click requires x and y coordinates.',
          )
          await click(action.x, action.y, action.button || 'left')
          break
        case 'type':
          check(typeof action.text === 'string' && action.text.length <= 2000, 'Invalid type text.')
          await type(action.text)
          break
        case 'key':
          check(typeof action.combo === 'string' && action.combo.length <= 50, 'Invalid key combo.')
          await keyPress(action.combo)
          break
        case 'scroll':
          check(Number.isFinite(action.amount), 'Scroll requires a numeric amount.')
          await scroll(action.amount)
          break
        case 'wait':
          await new Promise((r) => setTimeout(r, Math.min(action.ms || 500, 5000)))
          break
      }
      // Small delay between actions for reliability.
      await new Promise((r) => setTimeout(r, 200))
    }
  } finally {
    executing = false
  }
}

// ── GET CURSOR POSITION ─────────────────────────────────────────
export function getCursorPos() {
  // Use Electron's screen module — caller should pass it.
  // This is a placeholder; actual implementation is in main.js.
  return null
}

// ── CHECK IF HANDS IS AVAILABLE ─────────────────────────────────
export function handsAvailable() {
  if (platform === 'win32') return true // PowerShell is always available
  if (platform === 'darwin') {
    return existsSync('/usr/bin/osascript')
  }
  if (platform === 'linux') {
    return existsSync('/usr/bin/xdotool')
  }
  return false
}

// macOS key code lookup
function keyToMacKeyCode(key) {
  const codes = {
    a: 0, b: 11, c: 8, d: 2, e: 14, f: 3, g: 5, h: 4, i: 34, j: 38,
    k: 40, l: 37, m: 46, n: 45, o: 31, p: 35, q: 12, r: 15, s: 1,
    t: 17, u: 32, v: 9, w: 13, x: 7, y: 16, z: 6,
    '0': 29, '1': 18, '2': 19, '3': 20, '4': 21, '5': 23,
    '6': 22, '7': 26, '8': 28, '9': 25,
    enter: 36, return: 36, esc: 53, escape: 53, tab: 48, space: 49,
    up: 126, down: 125, left: 123, right: 124,
  }
  return codes[key] ?? 0
}
