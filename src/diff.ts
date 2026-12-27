export function createDiff(path: string, before: string, after: string): string {
  const oldLines = before.split('\n'), newLines = after.split('\n');
  const lines: string[] = [`--- a/${path}`, `+++ b/${path}`, '@@'];
  let i = 0, j = 0;
  // A compact LCS is sufficient for the small files reviewed in this version.
  const table = Array.from({ length: oldLines.length + 1 }, () => new Uint16Array(newLines.length + 1));
  for (let a = oldLines.length - 1; a >= 0; a--) for (let b = newLines.length - 1; b >= 0; b--) {
    table[a][b] = oldLines[a] === newLines[b] ? table[a + 1][b + 1] + 1 : Math.max(table[a + 1][b], table[a][b + 1]);
  }
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) { lines.push(` ${oldLines[i++]}`); j++; }
    else if (j < newLines.length && (i === oldLines.length || table[i][j + 1] >= table[i + 1][j])) lines.push(`+${newLines[j++]}`);
    else lines.push(`-${oldLines[i++]}`);
  }
  return lines.join('\n');
}
