export function revisedWords(original: string, revised: string) {
  const split = (value: string) => value.match(/[\p{L}\p{N}]+(?:[./-][\p{L}\p{N}]+)*(?:\+\+|#)?|[^\s]|\s+/gu) ?? [];
  const before = split(original).filter((part) => part.trim()).map((part) => part.toLowerCase());
  const after = split(revised);
  const words = after.filter((part) => part.trim()).map((part) => part.toLowerCase());
  const matches = Array.from({ length: before.length + 1 }, () => new Uint16Array(words.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = words.length - 1; j >= 0; j--) {
      matches[i][j] = before[i] === words[j] ? 1 + matches[i + 1][j + 1]
        : Math.max(matches[i + 1][j], matches[i][j + 1]);
    }
  }
  const shared = new Set<number>();
  for (let i = 0, j = 0; i < before.length && j < words.length;) {
    if (before[i] === words[j]) { shared.add(j++); i++; }
    else if (matches[i + 1][j] >= matches[i][j + 1]) i++;
    else j++;
  }
  let j = 0;
  const parts: { text: string; added: boolean }[] = [];
  for (const part of after) {
    const added = part.trim() ? !shared.has(j++) : Boolean(parts.at(-1)?.added && !shared.has(j));
    const last = parts.at(-1);
    if (last?.added === added) last.text += part;
    else parts.push({ text: part, added });
  }
  return parts;
}
