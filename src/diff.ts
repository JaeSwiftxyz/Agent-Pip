export function createDiff(path: string, before: string, after: string): string {
  const oldLines = before.split('\n'), newLines = after.split('\n');
  const lines: string[] = [];
  let start = 0, oldEnd = oldLines.length, newEnd = newLines.length;
  while (start < oldEnd && start < newEnd && oldLines[start] === newLines[start]) start++;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) { oldEnd--; newEnd--; }
  for (const line of oldLines.slice(0, start)) lines.push(` ${line}`);
  const oldChanged = oldLines.slice(start, oldEnd), newChanged = newLines.slice(start, newEnd);
  // The comparison table grows with both sizes, so a huge rewrite is shown as one replaced block instead.
  const comparable = oldChanged.length * newChanged.length <= 25_000_000;
  const table = comparable ? Array.from({ length: oldChanged.length + 1 }, () => new Uint16Array(newChanged.length + 1)) : [];
  if (comparable) for (let a = oldChanged.length - 1; a >= 0; a--) for (let b = newChanged.length - 1; b >= 0; b--) {
    table[a][b] = oldChanged[a] === newChanged[b] ? table[a + 1][b + 1] + 1 : Math.max(table[a + 1][b], table[a][b + 1]);
  }
  let i = 0, j = 0;
  while (i < oldChanged.length || j < newChanged.length) {
    if (comparable && i < oldChanged.length && j < newChanged.length && oldChanged[i] === newChanged[j]) { lines.push(` ${oldChanged[i++]}`); j++; }
    else if (j < newChanged.length && (i === oldChanged.length || (comparable && table[i][j + 1] > table[i + 1][j]))) lines.push(`+${newChanged[j++]}`);
    else lines.push(`-${oldChanged[i++]}`);
  }
  for (const line of oldLines.slice(oldEnd)) lines.push(` ${line}`);
  const shown = [`--- a/${path}`, `+++ b/${path}`];
  let lineNumber = 1, previous = -2;
  lines.forEach((line, index) => {
    if (lines.slice(Math.max(0, index - 3), index + 4).some(near => near[0] !== ' ')) {
      if (index !== previous + 1) shown.push(`@@ line ${lineNumber} @@`);
      shown.push(line); previous = index;
    }
    if (line[0] !== '-') lineNumber++;
  });
  return shown.join('\n');
}
