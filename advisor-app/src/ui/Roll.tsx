/** A label whose letters roll up one after the other when the button is pressed or hovered. */
export function Roll({ children }: { children: string }) {
  return (
    <span className="rl" aria-label={children}>
      {Array.from(children).map((c, i) => <i key={i} aria-hidden="true" style={{ ['--i' as string]: i }} data-c={c}>{c}</i>)}
    </span>
  );
}
