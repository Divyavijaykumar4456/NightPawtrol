import { useState } from 'react';

const COLORS = ['#ffc857', '#e5484d', '#4cc38a', '#70b8ff'];
const BULBS = Array.from({ length: 16 }, (_, i) => i);

// Decorative fairy lights. Tapping a bulb switches it off or on.
export default function Garland() {
  const [off, setOff] = useState<number[]>([]);
  const toggle = (i: number) => setOff((list) => (list.includes(i) ? list.filter((n) => n !== i) : [...list, i]));
  return (
    <div className="garland" aria-hidden="true">
      {BULBS.map((i) => (
        <span key={i} className="garland-cell">
          <span
            className={`bulb ${off.includes(i) ? 'off' : ''}`}
            style={{ '--bulb': COLORS[i % COLORS.length] } as React.CSSProperties}
            onClick={() => toggle(i)}
          />
        </span>
      ))}
    </div>
  );
}
