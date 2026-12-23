export default function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="6.2" stroke="#c9ced6" strokeWidth="1.4" />
      <ellipse cx="12" cy="12" rx="10.6" ry="4.2" transform="rotate(-24 12 12)" stroke="#8A9099" strokeWidth="1" />
      <circle cx="21" cy="8" r="1.4" fill="#c9ced6" />
    </svg>
  );
}
