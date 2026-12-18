/** Mechanischer Zähler: jede Ziffer rollt auf ihren Wert (Überschwinger), Nicht-Ziffern stehen fest. */
export default function Roll({ value }: { value: number | string }) {
  const s = String(value);
  return (
    <span className="roll" role="img" aria-label={s}>
      {[...s].map((ch, i) =>
        /\d/.test(ch) ? (
          <span className="rd" key={i} aria-hidden>
            <span className="rd-strip" style={{ transform: `translateY(${-Number(ch)}em)` }}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => <span key={d}>{d}</span>)}
            </span>
          </span>
        ) : (
          <span key={i} aria-hidden>{ch}</span>
        ),
      )}
    </span>
  );
}
