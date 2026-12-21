/** Psychotherapy: the platform mark (a psi inside a rounded square) and wordmark. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Psychotherapy" className="mark">
      <rect width="32" height="32" rx="9" fill="var(--brand)" />
      <path d="M9 9.5c0 5 2.6 8 7 8s7-3 7-8M16 6v20M11.5 26h9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand({ sub = 'Advisor desk', size = 28, dark = false }: { sub?: string | null; size?: number; dark?: boolean }) {
  return (
    <span className={`brand${dark ? ' dark' : ''}`}>
      <Mark size={size} />
      <span className="bt"><b>Psychotherapy</b>{sub && <small>{sub}</small>}</span>
    </span>
  );
}
