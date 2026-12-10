/**
 * H1 + testo già nell'HTML statico (prima del gate client).
 * Senza questo le pagine vetrina restano senza titolo finché non gira JS → soft-404 in GSC.
 */
export function VetrinaSeoHeading({ title, text }: { title: string; text: string }) {
  return (
    <header className="sr-only">
      <h1>{title}</h1>
      <p>{text}</p>
    </header>
  );
}
