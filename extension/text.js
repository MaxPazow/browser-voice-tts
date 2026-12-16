export function splitForSpeech(text, maxChunkLength = 3500, firstChunkLength = maxChunkLength) {
  const chunks = [];
  let remaining = text.replace(/\r\n?/g, "\n").trim();
  let limit = firstChunkLength;

  while (remaining.length > limit) {
    const prefix = remaining.slice(0, limit);
    const paragraph = prefix.lastIndexOf("\n\n") + 2;
    const sentence = [...prefix.matchAll(/[.!?。！？]["'’”)\]]*\s+/gu)].at(-1);
    const sentenceEnd = sentence ? sentence.index + sentence[0].length : 0;
    const wordEnd = prefix.search(/\s+\S*$/u);

    let end = limit;
    if (paragraph >= limit / 2) {
      end = paragraph;
    } else if (sentenceEnd >= limit / 2) {
      end = sentenceEnd;
    } else if (wordEnd > 0) {
      end = wordEnd;
    }

    // Leave a bracketed performance cue with the text that follows it.
    const openBracket = remaining.lastIndexOf("[", end - 1);
    const closeBracket = openBracket < 0 ? -1 : remaining.indexOf("]", openBracket + 1);
    if (openBracket > 0 && closeBracket >= end && closeBracket - openBracket <= 100) {
      end = openBracket;
    }

    // Keep UTF-16 surrogate pairs together when splitting an unbroken token.
    if (/[\uD800-\uDBFF]/u.test(remaining.charAt(end - 1))) end -= 1;

    chunks.push(remaining.slice(0, end).trimEnd());
    remaining = remaining.slice(end).trimStart();
    limit = maxChunkLength;
  }

  if (remaining) chunks.push(remaining);
  return chunks;
}
