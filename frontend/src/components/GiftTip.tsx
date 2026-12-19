import { useState } from 'react';

const TIPS = [
  'Tap the bonnet before you start a car. Cats climb in to sleep near the warm engine.',
  'Making an outdoor bed? Use dry straw. Blankets soak up water and turn cold.',
  'Animals still need water in winter. Check the bowl for ice in the morning.',
  'A cardboard box on its side, raised off the ground, helps block the wind.',
  'Is the animal scared or hurt? Keep your distance, send a report and let the patrol approach.',
];

export default function GiftTip() {
  const [index, setIndex] = useState<number | null>(null);
  const open = index !== null;
  return (
    <section className={`card gift-card ${open ? 'open' : ''}`}>
      <button
        type="button"
        className="gift"
        onClick={() => setIndex((i) => (i === null ? Math.floor(Math.random() * TIPS.length) : (i + 1) % TIPS.length))}
        aria-label={open ? 'Open another winter tip' : 'Open the gift for a winter tip'}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <rect x="16" y="46" width="68" height="46" rx="4" fill="#b3202e" /><rect x="43" y="46" width="14" height="46" fill="#ffc857" />
          <g className="gift-lid"><rect x="10" y="32" width="80" height="18" rx="4" fill="#cf3341" /><rect x="43" y="32" width="14" height="18" fill="#ffc857" /><path d="M50 32 Q22 30 28 15 Q38 6 50 32 Q62 6 72 15 Q78 30 50 32Z" fill="none" stroke="#ffc857" strokeWidth="7" strokeLinejoin="round" /></g>
        </svg>
      </button>
      <div aria-live="polite">
        <h2>{open ? 'A winter tip for you' : 'A small gift for you'}</h2>
        <p key={index}>{open ? TIPS[index] : 'Tap the gift to find one easy way to help street animals in the cold.'}</p>
        {open && <p className="hint">Tap again for another tip.</p>}
      </div>
    </section>
  );
}
