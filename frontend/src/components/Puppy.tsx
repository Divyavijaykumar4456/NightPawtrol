interface Props extends React.SVGProps<SVGSVGElement> {
  scarf?: boolean;
  hat?: boolean;
  asleep?: boolean;
}

export default function Puppy({ scarf = false, hat = false, asleep = false, className = '', ...svg }: Props) {
  return (
    <svg viewBox="0 0 120 124" className={`puppy ${className}`} aria-hidden="true" {...svg}>
      <path className="puppy-tail" d="M82 104 Q106 102 102 80" fill="none" stroke="#b87840" strokeWidth="9" strokeLinecap="round" />
      <ellipse cx="60" cy="93" rx="27" ry="25" fill="#c98b52" />
      <ellipse cx="60" cy="95" rx="14" ry="18" fill="#f6e3c8" />
      <ellipse cx="47" cy="115" rx="10" ry="6.5" fill="#f6e3c8" />
      <ellipse cx="73" cy="115" rx="10" ry="6.5" fill="#f6e3c8" />
      <ellipse cx="60" cy="46" rx="29" ry="26" fill="#c98b52" />
      <path d="M36 28 Q20 28 20 52 Q22 66 32 62 Q38 50 42 32 Z" fill="#8a5a33" />
      <path d="M84 28 Q100 28 100 52 Q98 66 88 62 Q82 50 78 32 Z" fill="#8a5a33" />
      <path d="M60 22 Q54 36 57 46 L63 46 Q66 36 60 22Z" fill="#f6e3c8" />
      <ellipse cx="60" cy="57" rx="15" ry="12" fill="#f6e3c8" />
      {asleep ? (
        <path d="M44 45 Q49 49 54 45 M66 45 Q71 49 76 45" fill="none" stroke="#2b1c12" strokeWidth="2.5" strokeLinecap="round" />
      ) : (
        <g className="puppy-eyes" fill="#2b1c12"><circle cx="49" cy="44" r="3.8" /><circle cx="71" cy="44" r="3.8" /><circle cx="50.3" cy="42.7" r="1.2" fill="#fff" /><circle cx="72.3" cy="42.7" r="1.2" fill="#fff" /></g>
      )}
      <ellipse cx="60" cy="52" rx="5.5" ry="4" fill="#2b1c12" />
      <path d="M60 56 V60 M53 60 Q56.5 64 60 60 Q63.5 64 67 60" fill="none" stroke="#2b1c12" strokeWidth="2" strokeLinecap="round" />
      {scarf && (
        <g className="puppy-scarf">
          <path d="M72 74 L84 98 L73 102 L63 77Z" fill="#8f1823" />
          <path d="M34 66 Q60 84 86 66 L87 76 Q60 94 33 76Z" fill="#c62a38" />
          <path d="M45 72 L44 83 M60 76 V87 M75 72 L76 83" stroke="#fff" strokeWidth="3" />
        </g>
      )}
      {hat && (
        <g className="puppy-hat">
          <path d="M38 24 Q46 0 74 2 Q92 6 94 22 Q84 14 80 25Z" fill="#c62a38" />
          <path d="M35 25 Q60 13 84 25" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
          <circle cx="95" cy="24" r="6" fill="#fff" />
        </g>
      )}
    </svg>
  );
}
