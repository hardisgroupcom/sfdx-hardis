/*
Data kept inside a Pull Request comment, out of sight: a JSON value written as base64 in an HTML
comment (`<!-- name:BASE64 -->`). The visible text of a comment is for people and may be reworded
or cut by the size guard; what the code reads back is this marker. Base64 keeps the JSON away from
markdown and from the "--" that would end the HTML comment early.
*/

/**
 * The marker carrying `value`, or an empty string when there is nothing to write, when the value
 * cannot be serialized (a cycle), or when its encoded form is longer than `maxChars`.
 */
export function encodeHiddenJsonMarker(name: string, value: unknown, maxChars = Number.MAX_SAFE_INTEGER): string {
  if (value === undefined || value === null) {
    return '';
  }
  try {
    const encoded = Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
    if (encoded.length > maxChars) {
      return '';
    }
    return `<!-- ${name}:${encoded} -->`;
  } catch (_e) {
    return '';
  }
}

/** The value of the first marker `name` found in `text`, undefined when none or when it does not parse. */
export function decodeHiddenJsonMarker(name: string, text: string): unknown {
  const match = hiddenJsonMarkerRegex(name).exec(text || '');
  return match ? parseEncoded(match[1]) : undefined;
}

/** The values of every marker `name` found in `text`, in order, the ones that do not parse left out. */
export function decodeAllHiddenJsonMarkers(name: string, text: string): unknown[] {
  const values: unknown[] = [];
  const regex = new RegExp(hiddenJsonMarkerRegex(name).source, 'g');
  for (const match of (text || '').matchAll(regex)) {
    const value = parseEncoded(match[1]);
    if (value !== undefined) {
      values.push(value);
    }
  }
  return values;
}

function hiddenJsonMarkerRegex(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  return new RegExp(`<!--\\s*${escaped}:([A-Za-z0-9+/=]+)\\s*-->`);
}

function parseEncoded(encoded: string): unknown {
  try {
    return JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  } catch (_e) {
    return undefined;
  }
}
