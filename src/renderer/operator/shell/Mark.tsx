/** The Chancel mark: a pointed arch standing on a screen's lower edge. */
export const Mark = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden>
    <path d="M3 17V10.5C3 6.4 5.9 3.1 10 1.5c4.1 1.6 7 4.9 7 9V17" stroke="var(--color-ink)" strokeWidth="1.8" />
    <path d="M7 17v-5.6C7 9.3 8.2 7.7 10 6.7c1.8 1 3 2.6 3 4.7V17z" fill="var(--color-ink)" />
    <path d="M1 18.1h18" stroke="var(--color-ink)" strokeWidth="1.8" />
  </svg>
);
