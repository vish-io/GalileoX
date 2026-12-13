// src/Knot.jsx — The animated entity that replaces the static orb.
// Like NUS's Knot: a living character with state-based body changes,
// sleep/breath idle, brightness adaptation, size control, and gestures.
// Uses CSS animations for smooth 60fps visuals (JS refs don't trigger
// re-renders, so all motion is CSS-driven for performance).
import React, { useState, useEffect, useRef } from 'react'

const STATES = {
  idle: { color: '#658efd', label: '', anim: 'knot-breathe' },
  listening: { color: '#ef4444', label: 'Listening', anim: 'knot-pulse-fast' },
  working: { color: '#84adfc', label: 'Working', anim: 'knot-spin' },
  thinking: { color: '#b59afc', label: 'Thinking', anim: 'knot-sway' },
  reading: { color: '#658efd', label: 'Reading', anim: 'knot-breathe' },
  speaking: { color: '#9265fa', label: 'Speaking', anim: 'knot-pulse' },
  done: { color: '#22c55e', label: '', anim: 'knot-breathe' },
  error: { color: '#ef4444', label: 'Error', anim: 'knot-shake' },
  sleeping: { color: '#3a3a3a', label: '', anim: 'knot-sleep' },
}

export function Knot({ state = 'idle', size = 48, onPoint, compact = false }) {
  const [brightness, setBrightness] = useState(0.1)
  const [actualState, setActualState] = useState(state)
  const lastActivity = useRef(Date.now())

  // Track idle time → sleep after 90s (like NUS)
  useEffect(() => {
    const interval = setInterval(() => {
      const idle = Date.now() - lastActivity.current
      if (idle > 90000 && state === 'idle') {
        setActualState('sleeping')
      }
    }, 1000)
    return () => clearInterval(interval)
  }, [state])

  // Wake on state change, update actualState
  useEffect(() => {
    if (state !== 'idle') {
      lastActivity.current = Date.now()
      setActualState(state)
    } else if (actualState === 'sleeping') {
      // Wake from sleep when activity resumes
      lastActivity.current = Date.now()
      setActualState('idle')
    } else {
      lastActivity.current = Date.now()
      setActualState('idle')
    }
  }, [state])

  // Read screen brightness behind the knot every 1.5s (like NUS)
  useEffect(() => {
    const checkBrightness = () => {
      try {
        const bg = getComputedStyle(document.body).backgroundColor
        const match = bg.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/)
        if (match) {
          const [, r, g, b] = match.map(Number)
          setBrightness((r * 0.299 + g * 0.587 + b * 0.114) / 255)
        }
      } catch {}
    }
    checkBrightness()
    const interval = setInterval(checkBrightness, 1500)
    return () => clearInterval(interval)
  }, [])

  const cfg = STATES[actualState] || STATES.idle
  const s = compact ? size * 0.75 : size
  const isDark = brightness < 0.3

  // Edge color adapts to screen brightness (like NUS "stays clean on white")
  const edgeColor = isDark ? cfg.color : 'rgba(255,255,255,0.9)'
  const shadowColor = isDark ? cfg.color : 'rgba(0,0,0,0.3)'
  const showHalo = ['listening', 'speaking', 'working'].includes(actualState)
  const showStrand = ['reading', 'done'].includes(actualState)

  return (
    <div
      className={'knot-entity state-' + actualState + (compact ? ' compact' : '')}
      style={{ width: s, height: s, position: 'relative' }}
      aria-label={cfg.label || 'GalileoX'}
    >
      {/* Pulsing halo — outer ring that breathes when active */}
      {showHalo && (
        <div
          className="knot-halo"
          style={{
            borderColor: cfg.color,
            width: s * 1.3,
            height: s * 1.3,
          }}
        />
      )}

      <svg
        width={s}
        height={s}
        viewBox="0 0 100 100"
        className={cfg.anim}
        style={{
          filter: `drop-shadow(0 2px 8px ${shadowColor})`,
        }}
      >
        <defs>
          <radialGradient id={`knot-grad-${actualState}`} cx="40%" cy="35%">
            <stop offset="0%" stopColor={cfg.color} stopOpacity="0.95" />
            <stop offset="60%" stopColor={cfg.color} stopOpacity="0.7" />
            <stop offset="100%" stopColor={cfg.color} stopOpacity="0.4" />
          </radialGradient>
        </defs>

        {/* Main body — the knot shape (interlocking loops) */}
        <path
          d="M 50 18 C 72 18, 82 35, 76 52 C 70 68, 54 72, 48 60 C 42 48, 32 54, 28 42 C 24 32, 30 18, 50 18 Z"
          fill={`url(#knot-grad-${actualState})`}
          stroke={edgeColor}
          strokeWidth="1.5"
        />
        {/* Inner loop (the "knot" crossing) */}
        <path
          d="M 44 34 C 56 28, 62 40, 56 49 C 50 58, 40 53, 40 44 C 40 38, 41 36, 44 34 Z"
          fill={cfg.color}
          fillOpacity="0.6"
          stroke={edgeColor}
          strokeWidth="0.8"
        />
        {/* Center dot */}
        <circle
          cx="50" cy="44" r="3"
          fill={actualState === 'error' ? '#fff' : isDark ? '#fff' : '#0a0a0a'}
          opacity={actualState === 'sleeping' ? 0.25 : 0.85}
        />

        {/* Strand/loose end — reaches out when pointing (reading/done) */}
        {showStrand && (
          <path
            d="M 72 48 Q 86 42, 92 28"
            fill="none"
            stroke={cfg.color}
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.6"
            className="knot-strand"
          />
        )}

        {/* Error indicator */}
        {actualState === 'error' && (
          <text x="50" y="82" textAnchor="middle" fontSize="22" fontWeight="bold" fill={cfg.color}>!</text>
        )}

        {/* Done checkmark */}
        {actualState === 'done' && (
          <path
            d="M 40 46 L 48 54 L 60 38"
            fill="none"
            stroke={cfg.color}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {/* State label (shown when not idle/sleeping/done) */}
      {cfg.label && !compact && (
        <span className="knot-label" style={{ color: cfg.color }}>
          {cfg.label}
        </span>
      )}
    </div>
  )
}

export { STATES as KNOT_STATES }
