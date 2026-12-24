import { type Genie, type GenieMessage, type MessagePart, readToolCall } from '../lib/genie.js';
import { PreviewCard, SecondConfirmationCard } from './ConfirmCards.js';
import { Sprite } from '../pixels/Sprite.js';
import { FormattedText } from './FormattedText.js';
import { ToolTrace } from './ToolTrace.js';

export function ChatMessage({ message, genie }: { message: GenieMessage; genie: Genie }) {
  // The server ends a clean preview with a summary for text-only clients. The card already shows all of it.
  const calls = message.parts.map(readToolCall).filter((call) => call !== null);
  const cardSaysItAll = calls.at(-1)?.name === 'preview_order' && calls.every((call) => call.output);
  const lastCall = message.parts.findLastIndex((part) => readToolCall(part));
  const parts = cardSaysItAll ? message.parts.slice(0, lastCall + 1) : message.parts;

  return (
    <article className={`message ${message.role}`}>
      <h2 className="visually-hidden">{message.role === 'user' ? 'You' : 'Genie'}</h2>
      {parts.map((part, index) => <Part key={index} part={part} genie={genie} />)}
    </article>
  );
}

function Part({ part, genie }: { part: MessagePart; genie: Genie }) {
  if (part.type === 'text') return part.text.trim() ? <FormattedText text={part.text} /> : null;

  const call = readToolCall(part);
  if (!call) return null;
  return (
    <>
      <ToolTrace call={call} />
      {call.name === 'preview_order' && call.output && <PreviewCard preview={call.output} genie={genie} />}
      {call.name === 'place_order' && call.output?.confirmation_id && (
        <SecondConfirmationCard id={call.output.confirmation_id} reasons={call.output.reasons} genie={genie} />
      )}
      {call.name === 'place_order' && call.output?.order && (
        <p className="placed"><Sprite name="scooter" size={45} /> Order placed</p>
      )}
    </>
  );
}
