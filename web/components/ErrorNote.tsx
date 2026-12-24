import { ERROR_TEXT, type WebErrorCode } from '../lib/errors.js';

type Props = { code: WebErrorCode | null; text?: string; retryLabel?: string; onRetry?: () => void };

/** A failure in plain language. `text` replaces the default wording where the page knows more. */
export function ErrorNote({ code, text, retryLabel = 'Try again', onRetry }: Props) {
  if (!code) return null;
  return (
    <div className="error-note" role="alert">
      <p>{text ?? ERROR_TEXT[code]}</p>
      {onRetry && <button type="button" className="button small" onClick={onRetry}>{retryLabel}</button>}
    </div>
  );
}
