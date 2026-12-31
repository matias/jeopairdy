import type { Grid } from './config';

// Preview complete JSON string values only. Authoritative parsing and validation
// happen once, after the stream ends. Never persist this partial board.
export function previewGrid(raw: string): Grid {
  const grid: Grid = [];
  let depth = 0,
    index = -1;
  let item: Partial<{ answer: string; clue: string }> = {};
  for (const match of raw.matchAll(/"(?:[^"\\]|\\.)*(?:"|$)|[{}]/gs)) {
    const token = match[0];
    if (token === '{') {
      depth++;
      if (depth === 2 && grid.length < 6) {
        grid.push({ name: '', clues: [] });
        index++;
      }
      if (depth === 3) item = {};
    } else if (token === '}') {
      if (
        depth === 3 &&
        item.answer &&
        item.clue &&
        grid[index]?.clues.length < 5
      )
        grid[index].clues.push({ answer: item.answer, clue: item.clue });
      depth--;
    } else if (token.endsWith('"')) {
      const field = raw
        .slice(Math.max(0, match.index! - 32), match.index)
        .match(/"(name|clue|answer)"\s*:\s*$/)?.[1];
      if (!field || !grid[index]) continue;
      try {
        const value = JSON.parse(token);
        if (depth === 2 && field === 'name') grid[index].name = value;
        if (depth === 3 && (field === 'clue' || field === 'answer'))
          item[field] = value;
      } catch {
        /* A chunk may end in an escaped quote. */
      }
    }
  }
  return grid;
}

export async function readStream(res: Response, preview: (grid: Grid) => void) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '',
    text = '',
    last = '',
    meta: any = {},
    candidate: any = {};
  function event(block: string) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (!data || data === '[DONE]') return;
    const message = JSON.parse(data);
    if (message.error)
      throw Error(message.error.message || 'Gemini stream failed');
    const c = message.candidates?.[0];
    meta = { ...meta, ...message };
    if (!c) return;
    candidate = { ...candidate, ...c };
    for (const part of c.content?.parts ?? [])
      if (!part.thought && part.text) text += part.text;
    const board = previewGrid(text);
    const signature = board.map((c) => c.name + ':' + c.clues.length).join('|');
    if (signature !== last) {
      last = signature;
      preview(board);
    }
  }
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop()!;
    for (const b of blocks) event(b);
    if (done) {
      event(buffer);
      break;
    }
  }
  return {
    ...meta,
    candidates: [{ ...candidate, content: { parts: [{ text }] } }],
  };
}
