export function BoxLogo({ className = 'box-logo' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Inner Left Wall (recessed interior shadow) */}
      <polygon
        points="12,2.5 2.5,7.5 12,12.5"
        fill="#141414"
        stroke="#141414"
        strokeWidth="0.5"
        strokeLinejoin="round"
      />
      {/* Inner Right Wall (interior light face) */}
      <polygon
        points="12,2.5 21.5,7.5 12,12.5"
        fill="#333333"
        stroke="#333333"
        strokeWidth="0.5"
        strokeLinejoin="round"
      />
      {/* Outer Left Face (angled front-left face) */}
      <polygon
        points="2.5,7.5 12,12.5 12,22 3.8,16.8"
        fill="#222222"
        stroke="#222222"
        strokeWidth="0.5"
        strokeLinejoin="round"
      />
      {/* Outer Right Face (angled front-right deep black face) */}
      <polygon
        points="12,12.5 21.5,7.5 20.2,16.8 12,22"
        fill="#000000"
        stroke="#000000"
        strokeWidth="0.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
