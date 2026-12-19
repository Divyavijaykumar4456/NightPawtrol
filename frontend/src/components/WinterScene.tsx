import { useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import Puppy from './Puppy';

type Spot = 'puppy' | 'tree' | 'house';

const FOUND_TEXT: Record<Spot, string> = {
  puppy: 'The puppy is warm in its new scarf.',
  tree: 'The tree is glowing.',
  house: 'Somebody is home, and the fire is on.',
};
const STARS = [[60, 40], [130, 90], [205, 35], [330, 60], [395, 25], [470, 80], [535, 30], [715, 45], [790, 95], [850, 40], [905, 85]];
const TREE_LIGHTS = [[270, 128], [254, 150], [286, 153], [243, 181], [272, 176], [300, 185], [232, 214], [260, 209], [287, 216], [311, 211]];
const TREE_COLORS = ['#ffc857', '#ff6b6b', '#70b8ff', '#fff'];

function Dog({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect x="0" y="8" width="24" height="9" rx="4.5" />
      <circle cx="27" cy="6" r="5.5" />
      <path d="M25 2 L23 -4 L29 0Z M30 5 H36 V9 H30Z M3 14 L-3 24 M8 14 L11 24 M18 14 L14 24 M22 14 L28 23 M1 11 Q-6 8 -5 1" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

// A small street to warm up: puppy, tree and house. Finding all three calls the patrol sleigh.
export default function WinterScene() {
  const [found, setFound] = useState<Spot[]>([]);
  const [latest, setLatest] = useState<Spot | null>(null);
  const has = (spot: Spot) => found.includes(spot);
  const left = 3 - found.length;

  const spot = (name: Spot, label: string, children: ReactNode) => {
    const find = () => {
      setLatest(name);
      setFound((list) => (list.includes(name) ? list : [...list, name]));
    };
    return (
      <g
        className={`scene-spot spot-${name} ${has(name) ? 'found' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-pressed={has(name)}
        onClick={find}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          find();
        }}
      >
        {children}
      </g>
    );
  };

  let caption = 'It is cold out here. Tap the puppy, the tree and the house to warm them up.';
  if (left === 0) caption = 'The whole street is warm. Here comes the patrol sleigh!';
  else if (latest) caption = `${FOUND_TEXT[latest]} ${left} more to warm up.`;

  return (
    <figure className="scene">
      <svg viewBox="0 0 960 300" preserveAspectRatio="xMidYMax slice" role="group" aria-label="Snowy street at night">
        <defs>
          <linearGradient id="scene-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#163a5c" /><stop offset="1" stopColor="#5b8fae" /></linearGradient>
          <radialGradient id="scene-glow"><stop offset="0" stopColor="#ffd98a" stopOpacity=".75" /><stop offset="1" stopColor="#ffd98a" stopOpacity="0" /></radialGradient>
        </defs>
        <rect width="960" height="300" fill="url(#scene-sky)" />
        {STARS.map(([x, y], i) => <circle key={x} className="star" cx={x} cy={y} r={i % 3 ? 1.6 : 2.4} fill="#fff" style={{ animationDelay: `${i * 0.4}s` }} />)}
        <circle cx="500" cy="66" r="36" fill="#fdf3d3" />
        <circle cx="488" cy="58" r="6" fill="#eddfb4" /><circle cx="511" cy="77" r="8" fill="#eddfb4" />
        <path d="M0 205 Q170 130 370 190 T720 165 T960 185 V300 H0Z" fill="#7fa9c2" />
        <path d="M0 235 Q240 185 480 225 T960 205 V300 H0Z" fill="#bdd5e2" />
        {left === 0 && (
          <g className="sleigh" fill="#0d2237" color="#0d2237">
            <path d="M0 0 Q0 22 14 24 H52 Q62 22 64 4 L56 6 Q52 14 44 12 L38 2 H16 L10 -6Z" />
            <path d="M6 32 H62 Q72 32 72 24 M18 24 V32 M46 24 V32 M64 10 H180" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            <circle cx="26" cy="-8" r="7" /><path d="M17 4 Q26 -8 36 4Z" /><path d="M19 -11 L31 -26 L34 -10Z" fill="#c62a38" />
            <Dog x={92} /><Dog x={142} /><circle cx="179" cy="7" r="3" fill="#ff5a5f" />
          </g>
        )}
        {spot('house', 'Light the house', (
          <>
            <circle className="glow" cx="655" cy="205" r="110" fill="url(#scene-glow)" />
            <g className="smoke" fill="#e8f1f6"><circle cx="699" cy="104" r="7" /><circle cx="706" cy="88" r="9" /><circle cx="716" cy="68" r="11" /></g>
            <rect x="690" y="112" width="18" height="40" fill="#6f3330" /><rect x="687" y="108" width="24" height="8" rx="4" fill="#fff" />
            <rect x="598" y="165" width="116" height="85" fill="#9c4a42" />
            <path d="M584 170 L656 112 L728 170Z" fill="#5a2c2b" />
            <path d="M580 172 L656 108 L732 172 Q724 182 716 171 Q706 180 696 162 Q686 168 678 146 L656 128 L634 146 Q626 168 616 161 Q608 180 598 171 Q588 182 580 172Z" fill="#fff" />
            <g className="window"><rect x="610" y="186" width="26" height="26" rx="2" /><rect x="678" y="186" width="26" height="26" rx="2" /></g>
            <path d="M623 186 V212 M610 199 H636 M691 186 V212 M678 199 H704" stroke="#f6e3c8" strokeWidth="3" />
            <path d="M644 250 V206 Q657 192 670 206 V250Z" fill="#1e5c46" />
            <circle cx="657" cy="214" r="7" fill="none" stroke="#8fd0ae" strokeWidth="4" /><path d="M653 221 L657 225 L661 221Z" fill="#ff6b6b" />
          </>
        ))}
        {spot('tree', 'Light the tree', (
          <>
            <circle className="glow" cx="270" cy="175" r="105" fill="url(#scene-glow)" />
            <rect x="261" y="225" width="18" height="28" fill="#6b4528" />
            <path d="M270 160 L330 232 H210Z" fill="#17503d" /><path d="M270 125 L318 194 H222Z" fill="#1e6349" /><path d="M270 92 L305 154 H235Z" fill="#277657" />
            <path d="M270 92 L285 119 Q277 127 270 118 Q263 127 255 119Z" fill="#fff" />
            <path d="M222 194 L230 183 Q240 193 248 186 M318 194 L310 183 Q300 193 292 186 M210 232 L219 221 Q230 232 238 224 M330 232 L321 221 Q310 232 302 224" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
            <g className="tree-lights">{TREE_LIGHTS.map(([x, y], i) => <circle key={`${x}-${y}`} cx={x} cy={y} r="4.5" style={{ '--light': TREE_COLORS[i % 4], animationDelay: `${(i % 4) * 0.35}s` } as React.CSSProperties} />)}</g>
            <path className="tree-star" d="M270 72 L275 85 L289 86 L278 94 L282 108 L270 100 L258 108 L262 94 L251 86 L265 85Z" />
          </>
        ))}
        <path d="M0 252 Q150 232 330 250 T640 246 T960 250 V300 H0Z" fill="#f4f8fb" />
        {spot('puppy', 'Give the puppy a scarf', (
          <>
            <circle className="glow" cx="440" cy="215" r="95" fill="url(#scene-glow)" />
            <ellipse cx="440" cy="274" rx="46" ry="7" fill="#c9dce7" />
            <Puppy x={380} y={150} width={122} height={126} scarf={has('puppy')} hat={left === 0} />
            {has('puppy') && <g className="hearts" fill="#ff6b6b">{[408, 470, 440].map((x, i) => <path key={x} style={{ animationDelay: `${i * 0.35}s` }} d={`M${x} 152 c-9 -8 -13 -13 -8 -18 c4 -4 8 0 8 3 c0 -3 4 -7 8 -3 c5 5 1 10 -8 18Z`} />)}</g>}
          </>
        ))}
      </svg>
      <figcaption aria-live="polite">{caption}</figcaption>
    </figure>
  );
}
