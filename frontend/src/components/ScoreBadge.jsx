import React from 'react';
import { scoreColor, formatScore } from '../api';

export function ScoreBar({ score, showLabel = false }) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) {
    return <span className="mono text-subtle">—</span>;
  }
  const s = Math.max(0, Math.min(1, Number(score)));
  const color = scoreColor(s);
  const bg =
    s >= 0.75
      ? '#FEF2F2'
      : s >= 0.5
      ? '#FFFBEB'
      : s >= 0.25
      ? '#F0FDFA'
      : '#F8FAFC';
  const border =
    s >= 0.75
      ? '#FECACA'
      : s >= 0.5
      ? '#FDE68A'
      : s >= 0.25
      ? '#99F6E4'
      : '#E2E8F0';
  return (
    <span className="score-cell" title={`Ochoa Functional Score: ${s.toFixed(4)}`}>
      <span
        className="score-num"
        style={{
          color,
          background: bg,
          border: `1px solid ${border}`,
          borderRadius: 4,
          padding: '1px 6px',
          lineHeight: 1.45,
        }}
      >
        {formatScore(s, 3)}
      </span>
      {showLabel && (
        <span className="text-xs text-subtle">
          {s >= 0.75 ? 'Very High' : s >= 0.5 ? 'High' : s >= 0.25 ? 'Mod' : 'Low'}
        </span>
      )}
    </span>
  );
}

const PILLAR_COLORS = [
  { key: 'pillar_ms', label: 'MS Support', color: '#0F766E' },
  { key: 'pillar_evolution', label: 'Evolution', color: '#1D4ED8' },
  { key: 'pillar_structure', label: 'Structure', color: '#B45309' },
  { key: 'pillar_regulation', label: 'Regulation', color: '#B91C1C' },
];

export function PillarMiniBars({ site }) {
  const title = PILLAR_COLORS.map((p) => {
    const v = site[p.key];
    return `${p.label}: ${v !== null && v !== undefined ? Number(v).toFixed(2) : 'N/A'}`;
  }).join(' | ');

  return (
    <span className="pillar-mini" title={title}>
      {PILLAR_COLORS.map((p) => {
        const v = site[p.key];
        const pct = v !== null && v !== undefined ? Math.max(12, Math.round(Number(v) * 100)) : 8;
        return (
          <span
            key={p.key}
            className="pillar-mini-bar"
            style={{
              height: `${pct}%`,
              backgroundColor: v !== null && v !== undefined ? p.color : '#E2E8F0',
              opacity: v !== null && v !== undefined ? 0.85 : 0.45,
            }}
          />
        );
      })}
    </span>
  );
}
