export function GearIcon({ size = 20 }: { size?: number }) {
  return (
    <svg className="gear-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M9.53 5.02L9.82 2.24L14.18 2.24L14.47 5.02L15.19 5.32L17.36 3.56L20.44 6.64L18.68 8.81L18.98 9.53L21.76 9.82L21.76 14.18L18.98 14.47L18.68 15.19L20.44 17.36L17.36 20.44L15.19 18.68L14.47 18.98L14.18 21.76L9.82 21.76L9.53 18.98L8.81 18.68L6.64 20.44L3.56 17.36L5.32 15.19L5.02 14.47L2.24 14.18L2.24 9.82L5.02 9.53L5.32 8.81L3.56 6.64L6.64 3.56L8.81 5.32Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}
