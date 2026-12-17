/** The heart from the brand icon set. */
const HEART =
  "M46.734 26.3808C54.6613 17.7836 67.7917 19.6909 71.4527 29.4276L71.6314 29.9325L71.649 29.9901C73.341 35.6305 72.4331 41.4817 68.5396 47.5234C64.6951 53.4887 57.9291 59.6726 47.8238 66.2411C47.1611 66.6719 46.3069 66.6717 45.6441 66.2411C35.5385 59.6725 28.7718 53.4888 24.9273 47.5234C21.0338 41.4817 20.1259 35.6306 21.8179 29.9901L21.8365 29.9325C25.2276 19.7595 38.6717 17.6368 46.734 26.3808Z";

/**
 * A puffy heart in the style of the custom cursor, with the colours turned
 * around: a blue body in the wordmark stroke blue, inside a thick white rim.
 */
export function BlueHeart() {
  return (
    <svg className="holiday-heart" viewBox="13 13 67 62" role="img" aria-label="heart">
      <defs>
        <linearGradient id="heart-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.7" stopColor="#f4f9ff" />
          <stop offset="1" stopColor="#cfe6fb" />
        </linearGradient>
        <linearGradient id="heart-body" x1="0.2" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#3fc3ff" />
          <stop offset="0.55" stopColor="#00afff" />
          <stop offset="1" stopColor="#0093ea" />
        </linearGradient>
        <filter id="heart-soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <clipPath id="heart-clip">
          <path d={HEART} />
        </clipPath>
      </defs>
      {/* The white rim, drawn as a thick stroke behind the body. */}
      <path d={HEART} fill="url(#heart-rim)" stroke="url(#heart-rim)" strokeWidth="11" strokeLinejoin="round" />
      <path d={HEART} fill="url(#heart-body)" />
      {/* Shade low inside the body and a soft light at the top left, for the
          puffy look of the cursor. */}
      <g clipPath="url(#heart-clip)">
        <path d={HEART} fill="none" stroke="#006fc4" strokeOpacity="0.35" strokeWidth="5" filter="url(#heart-soft)" transform="translate(0 -2)" />
        <ellipse cx="35" cy="32" rx="8" ry="4.6" transform="rotate(-32 35 32)" fill="#fff" opacity="0.6" filter="url(#heart-soft)" />
      </g>
    </svg>
  );
}
