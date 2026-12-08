/**
 * Small UTF-8 decoder. Hermes does not guarantee TextDecoder, and the chapter
 * payload is always UTF-8, so a local decoder is both smaller and safer than a
 * Node buffer polyfill.
 */
export function utf8Decode(bytes: Uint8Array): string {
  let output = '';
  let index = 0;
  while (index < bytes.length) {
    const first = bytes[index];
    index += 1;
    let codePoint: number;
    if (first < 0x80) {
      codePoint = first;
    } else if ((first & 0xe0) === 0xc0) {
      const second = bytes[index] ?? 0;
      index += 1;
      codePoint = ((first & 0x1f) << 6) | (second & 0x3f);
    } else if ((first & 0xf0) === 0xe0) {
      const second = bytes[index] ?? 0;
      const third = bytes[index + 1] ?? 0;
      index += 2;
      codePoint = ((first & 0x0f) << 12) | ((second & 0x3f) << 6) | (third & 0x3f);
    } else if ((first & 0xf8) === 0xf0) {
      const second = bytes[index] ?? 0;
      const third = bytes[index + 1] ?? 0;
      const fourth = bytes[index + 2] ?? 0;
      index += 3;
      codePoint =
        ((first & 0x07) << 18) |
        ((second & 0x3f) << 12) |
        ((third & 0x3f) << 6) |
        (fourth & 0x3f);
    } else {
      codePoint = 0xfffd;
    }
    if (codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      codePoint = 0xfffd;
    }
    output += String.fromCodePoint(codePoint);
  }
  return output;
}
