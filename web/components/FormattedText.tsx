/**
 * Model replies use a little Markdown. This handles **bold** and "- " bullets as React text,
 * so nothing a model or a restaurant writes can become HTML.
 */
export function FormattedText({ text }: { text: string }) {
  const lines = text.trim().split('\n').map((line) => line.replace(/^\s*[*-]\s+/, '• '));
  return (
    <p className="bubble">
      {lines.join('\n').split(/\*\*(.+?)\*\*/g).map((piece, index) =>
        // split() puts the captured bold text at every odd position
        index % 2 === 1 ? <strong key={index}>{piece}</strong> : piece)}
    </p>
  );
}
