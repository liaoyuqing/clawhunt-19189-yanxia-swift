export function NestSchematic(props) {
  const occupied = props.occupancy === 'occupied';
  return (
    <svg viewBox="0 0 220 170" className="nest-schematic" role="img" aria-label={'巢箱示意图：' + (occupied ? '已占巢' : '空置')}>
      <rect x="0" y="0" width="220" height="170" rx="18" fill="#fbf4e3" />
      <polygon points="40,34 110,8 180,34" fill="#9c4a2f" stroke="#6d3320" strokeWidth="3" />
      <rect x="62" y="30" width="96" height="112" rx="6" fill="#e8d7b9" stroke="#7a5c3e" strokeWidth="3" />
      <line x1="62" y1="54" x2="158" y2="54" stroke="#7a5c3e" strokeWidth="2" />
      <circle cx="110" cy="84" r="16" fill="#3a2a1d" />
      {occupied ? (
        <g>
          <path d="M96 96c5-1 9-4 12-10 1 4 1 7 0 9 3 1 6 1 8 0 1 3-1 6-4 7-3 1-7 1-9-1-2 1-4 2-7 2 1-2 2-4 2-6-1-1-1-1-2-1z" fill="#f2c14e" stroke="#a67a1c" strokeWidth="1" />
        </g>
      ) : null}
      <rect x="84" y="118" width="52" height="10" rx="3" fill="#b98f62" />
      <line x1="110" y1="142" x2="110" y2="160" stroke="#7a5c3e" strokeWidth="4" />
      {occupied ? <circle cx="140" cy="48" r="5" fill="#4c7a5a" /> : <circle cx="140" cy="48" r="5" fill="#c8b79a" />}
    </svg>
  );
}
