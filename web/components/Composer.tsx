import { type FormEvent, type KeyboardEvent, useState } from 'react';
import type { Genie } from '../lib/genie.js';

export function Composer({ genie }: { genie: Genie }) {
  const [text, setText] = useState('');

  function submit(event: FormEvent | KeyboardEvent) {
    event.preventDefault();
    if (!text.trim() || genie.busy) return;
    genie.send(text.trim());
    setText('');
  }

  function onKeyDown(event: KeyboardEvent) {
    // isComposing: Enter is choosing a word in a Hindi or other input method, not sending.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  }

  return (
    <form className="composer" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="message">Message Genie</label>
      <textarea
        id="message" rows={1} maxLength={1000} value={text} placeholder="What do you feel like eating?"
        onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown}
      />
      {genie.streaming
        ? <button type="button" className="button plain" onClick={() => genie.stop()}>Stop</button>
        : <button type="submit" className="button" disabled={genie.busy || !text.trim()}>Send</button>}
    </form>
  );
}
