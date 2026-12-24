export function Rules({ open = false }: { open?: boolean }) {
  return (
    <details className="rules" open={open}>
      <summary>How to play</summary>
      <ul>
        <li>Each player picks a secret <b>4-digit number with no repeated digits</b> (e.g. 0473).</li>
        <li>Take turns guessing each other&apos;s number. Each guess is scored:
          <span className="chip bull">B</span> <b>bulls</b>: right digit in the right place,
          <span className="chip cow">C</span> <b>cows</b>: right digit in the wrong place.</li>
        <li>Crack the code (4 bulls) first to win. If you crack it, your opponent still gets that
          round&apos;s guess, so equal rounds can end in a draw.</li>
        <li>Your secret never leaves your device. At the end, both secrets are revealed and checked
          against a fingerprint shared at the start, so nobody can lie about the score.</li>
      </ul>
    </details>
  );
}
