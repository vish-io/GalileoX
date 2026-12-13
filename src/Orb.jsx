import React from 'react'
import orb from './orb.webp'
export function Orb({ active = false, speaking = false, compact = false }) {
  return (
    <div
      className={'cosmos ' + (active ? 'active' : '') + (speaking ? ' speaking' : '') + (compact ? ' compact' : '')}
      aria-hidden="true"
    >
      <svg className="waves" viewBox="0 0 1440 300" preserveAspectRatio="none">
        <defs>
          <linearGradient id="wave">
            <stop stopColor="#658efd" />
            <stop offset=".38" stopColor="#84adfc" />
            <stop offset=".65" stopColor="#b59afc" />
            <stop offset="1" stopColor="#9265fa" />
          </linearGradient>
        </defs>
        {Array.from({ length: 32 }, (_, i) => (
          <path
            key={i}
            d={`M-20 ${96 + i * 2} C230 ${35 + i * 5},340 ${305 - i * 4},565 ${177 - i * 2} S820 ${80 + i * 5},1030 ${129 + i * 2} S1280 ${225 - i * 6},1460 ${105 + i * 2.4}`}
            fill="none"
            stroke="url(#wave)"
            strokeWidth=".8"
            opacity={0.19 - i * 0.003}
          />
        ))}
      </svg>
      <div className="stars">
        {[
          [-164, -40, 10],
          [-230, 27, 5],
          [-106, 63, 5],
          [-136, 9, 4],
          [-85, -77, 4],
          [138, -52, 6],
          [182, 22, 11],
          [100, 64, 4],
          [254, -19, 4],
          [119, 10, 5],
          [-274, -19, 4],
          [223, 60, 3],
        ].map(([x, y, s]) => (
          <i
            key={x}
            style={{ left: `calc(50% + ${x}px)`, top: `calc(50% + ${y}px)`, width: s, height: s }}
            className={s > 5 ? 'spark' : ''}
          />
        ))}
      </div>
      <img className="orb" src={orb} alt="" />
    </div>
  )
}
