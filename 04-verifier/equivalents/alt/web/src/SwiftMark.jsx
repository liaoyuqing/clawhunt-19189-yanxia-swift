export function SwiftMark(props) {
  const size = props.size || 44;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="雨燕标志" className="swift-mark">
      <rect x="2" y="2" width="60" height="60" rx="16" fill="#123b3a" />
      <path d="M9 40c9-2 15-8 21-18 1 7 0 11-2 15 4 2 9 2 13 0 1 4-1 8-5 10-5 3-11 2-15-1-4 3-8 4-13 3 2-3 3-6 3-9-1-1-2-1-2-1z" fill="#f2c14e" />
      <path d="M34 15c6 1 10 4 13 9-4-1-8-1-11 0 2-3 1-7-2-9z" fill="#f7ead0" />
      <circle cx="46" cy="27" r="1.8" fill="#123b3a" />
    </svg>
  );
}
