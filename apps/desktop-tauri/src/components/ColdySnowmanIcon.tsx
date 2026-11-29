/**
 * Original minimalist geometric snowman SVG badge for IseeUsage (Coldy aesthetic).
 */
export function ColdySnowmanIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      {/* 斜戴极简几何绒线帽 */}
      <path
        d="M8.4 5.9L13.8 4.4C14.7 4.2 15.6 4.8 15.8 5.7L16.1 6.8L7.9 7.8L8.4 5.9Z"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinejoin="round"
      />
      <circle cx="11.7" cy="3.6" r="1" fill="currentColor" />
      {/* 雪人头部圆 */}
      <circle cx="12" cy="9.6" r="3.5" stroke="currentColor" strokeWidth="1.5" />
      {/* 极简圆点眼 */}
      <circle cx="10.8" cy="9.4" r="0.65" fill="currentColor" />
      <circle cx="13.2" cy="9.4" r="0.65" fill="currentColor" />
      {/* 冰川冷调围巾细线 */}
      <path
        d="M9.1 12.7C10.8 13.5 13.2 13.5 14.9 12.7"
        stroke="var(--coldy-snowman-scarf)"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M13.6 13.1L14.5 15.6"
        stroke="var(--coldy-snowman-scarf)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* 雪人身体圆 */}
      <path
        d="M8.5 13.8C7.1 14.7 6.3 16.2 6.5 17.9C6.8 20.1 9.1 21.4 12 21.4C14.9 21.4 17.2 20.1 17.5 17.9C17.7 16.2 16.9 14.7 15.5 13.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
