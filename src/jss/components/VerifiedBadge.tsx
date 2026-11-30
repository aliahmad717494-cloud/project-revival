// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — Verified by JSS badge.
 *
 * The blue check shown next to a verified name/username in post
 * cards, comments, profiles, search results and client lists.
 *
 * Honesty (binding): this is an ADMIN-GRANTED JSS mark — a JSS admin
 * chose to grant it to that client. It is NOT an external
 * identity-provider verification (no government ID, no social
 * account check). The title / aria-label says "Verified by JSS" so
 * the mark is never read as anything stronger than that.
 */
export function VerifiedBadge({ size = 16 }: { size?: number }) {
  return (
    <span
      className="verified-badge"
      title="Verified by JSS"
      aria-label="Verified by JSS — badge granted by a JSS admin, not an external identity check"
      role="img"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: '50%',
        background: '#1d9bf0',
        color: '#ffffff',
        flexShrink: 0,
        verticalAlign: 'middle',
      }}
    >
      <svg
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={3.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 6 9 17l-5-5" />
      </svg>
    </span>
  );
}

export default VerifiedBadge;
