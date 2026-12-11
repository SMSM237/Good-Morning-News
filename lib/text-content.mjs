import { decodeHTMLStrict } from 'entities';

// Return text, never markup. A bounded repeat handles double-escaped publisher metadata.
export function decodeText(value) {
  let text = String(value ?? '');
  for (let pass = 0; pass < 4; pass++) {
    const next = decodeHTMLStrict(text);
    if (next === text) break;
    text = next;
  }
  return text.replace(/\s+/g, ' ').trim();
}
