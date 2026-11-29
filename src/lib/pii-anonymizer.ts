/**
 * PII Anonymizer Utility
 * Replaces child names with {{CHILD_NAME}} before sending to AI,
 * and restores them on response for display.
 * Database always stores anonymized text.
 */

const PLACEHOLDER = "{{CHILD_NAME}}";

/** Anonymize all occurrences of a child's first/last name in text. */
export function anonymizeText(text: string, firstName: string, lastName?: string | null): string {
  if (!text || !firstName) return text;

  let result = text;
  if (lastName) {
    result = replaceAllCaseInsensitive(result, `${firstName} ${lastName}`, PLACEHOLDER);
  }
  result = replaceAllCaseInsensitive(result, firstName, PLACEHOLDER);
  if (lastName) {
    result = replaceAllCaseInsensitive(result, lastName, PLACEHOLDER);
  }
  return result;
}

/** Replace {{CHILD_NAME}} back with the child's first name for display. */
export function deanonymizeText(text: string, firstName: string): string {
  if (!text || !firstName) return text;
  return text.split(PLACEHOLDER).join(firstName);
}

/** Anonymize chat messages array (for sending to AI). */
export function anonymizeMessages(
  messages: { role: string; content: string }[],
  firstName: string,
  lastName?: string | null
): { role: string; content: string }[] {
  return messages.map((msg) => ({
    ...msg,
    content: anonymizeText(msg.content, firstName, lastName),
  }));
}

function replaceAllCaseInsensitive(text: string, search: string, replacement: string): string {
  if (!search) return text;
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(escaped, "gi"), replacement);
}

export { PLACEHOLDER as PII_PLACEHOLDER };
