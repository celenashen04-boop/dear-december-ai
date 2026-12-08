'use client';
/* The desk tree drawn with its 4 ornaments lit like the real LEDs:
 * each glows at 12 + 243 × its feeling's share of the votes (out of 255), the top orb is white when joy + surprise are over half.
 * Used on the home page (per place) and on /tree (the ESP32 feed). */
import { useId } from 'react';
import { emotions } from '../lib/data';
import { TREE_FEELINGS } from '../lib/feelings';

// Where each ornament hangs on the drawn tree.
const SPOTS: Record<string, [number, number]> = { joy: [128, 175], sadness: [234, 238], anger: [108, 300], surprise: [252, 352] };
export const pwm = (share: number) => 12 + Math.floor(243 * share);   // same as the sketch's setLed()
export const feelingColor = (id: string | null) => emotions.find(e => e.id === id)?.color ?? '#9b8d7d';

export default function TreeLights({ counts, topWhite, label }: { counts: Record<string, number>; topWhite: boolean; label: string }) {
  const uid = useId().replace(/:/g, '');
  const total = TREE_FEELINGS.reduce((a, f) => a + (counts[f] ?? 0), 0);
  return <svg className="tree-lights" viewBox="0 0 360 440" role="img" aria-label={label}>
    <defs>
      {TREE_FEELINGS.map(f => <radialGradient key={f} id={`${uid}-${f}`}><stop offset="0" stopColor={feelingColor(f)} stopOpacity=".9" /><stop offset="1" stopColor={feelingColor(f)} stopOpacity="0" /></radialGradient>)}
      <radialGradient id={`${uid}-top`}><stop offset="0" stopColor="#fffdf3" stopOpacity=".95" /><stop offset="1" stopColor="#fffdf3" stopOpacity="0" /></radialGradient>
    </defs>
    <path d="M180 40 L250 140 H215 L285 240 H240 L320 360 H40 L120 240 H75 L145 140 H110 Z" fill="#5f7350" />
    <path d="M180 40 L250 140 H215 L285 240 H240 L320 360 H180 Z" fill="#53664a" />
    <rect x="160" y="360" width="40" height="30" fill="#6b5543" />
    <path d="M120 390 H240 L228 430 H132 Z" fill="#a65749" />
    {TREE_FEELINGS.map(f => {
      const [x, y] = SPOTS[f]; const b = pwm(total ? (counts[f] ?? 0) / total : 0) / 255;
      return <g key={f}>
        <line x1={x} y1={y - 26} x2={x} y2={y - 14} stroke="#cdbf9f" strokeWidth="2" />
        <circle cx={x} cy={y} r={20 + 26 * b} fill={`url(#${uid}-${f})`} opacity={b} />
        <circle cx={x} cy={y} r="14" fill={feelingColor(f)} opacity={0.25 + 0.75 * b} stroke="#00000026" />
      </g>;
    })}
    <circle cx="180" cy="34" r="46" fill={`url(#${uid}-top)`} opacity={topWhite ? 1 : 0} />
    <circle cx="180" cy="34" r="16" fill={topWhite ? '#fffdf3' : '#cfc8b8'} stroke="#00000030" />
  </svg>;
}
