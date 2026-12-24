import { useState } from 'react';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult('Copied');
    } catch {
      setResult('Could not copy. Select the text and copy it.');
    }
    window.setTimeout(() => setResult(''), 3000);
  }

  return (
    <span className="copy">
      <button type="button" className="button plain small" onClick={copy}>{label}</button>
      <span role="status">{result}</span>
    </span>
  );
}
