// Turns the Markdown models tend to write into plain data. The page builds elements from it, so text is never treated as HTML.
(() => {
  const marks = /(`+)(.+?)\1|\*\*(?!\s)(.+?)\*\*|(?<![\w*])\*(?![\s*])(.+?)(?<!\s)\*(?![\w*])|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/s;
  function inline(source) {
    const nodes = [];
    for (let rest = source; rest;) {
      const match = marks.exec(rest);
      if (!match) { nodes.push({ type: 'text', text: rest }); break; }
      if (match.index) nodes.push({ type: 'text', text: rest.slice(0, match.index) });
      const [all, , code, strong, em, label, href] = match;
      if (code) nodes.push({ type: 'code', text: code });
      else if (strong) nodes.push({ type: 'strong', children: inline(strong) });
      else if (em) nodes.push({ type: 'em', children: inline(em) });
      else nodes.push({ type: 'link', href, children: inline(label) });
      rest = rest.slice(match.index + all.length);
    }
    return nodes;
  }
  function nest(entries) {
    const lists = [];
    for (const entry of entries) {
      const list = lists.at(-1);
      if (list && entry.indent > list.indent + 1) list.items.at(-1).inner.push(entry);
      else {
        const item = { text: entry.text, inner: [] };
        if (list && list.ordered === entry.ordered) list.items.push(item);
        else lists.push({ type: 'list', indent: entry.indent, ordered: entry.ordered, start: entry.start, items: [item] });
      }
    }
    return lists.map(({ indent, ...list }) => ({ ...list, items: list.items.map(item => ({ children: inline(item.text), lists: nest(item.inner) })) }));
  }
  function parse(source) {
    const blocks = [], lines = source.split('\n');
    const bullet = line => /^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/.exec(line ?? '');
    const fence = line => /^\s*(```+|~~~+)/.exec(line ?? '');
    const heading = line => /^#{1,6}\s+(.*)$/.exec(line ?? '');
    const rule = line => /^\s*([-*_])(\s*\1){2,}\s*$/.test(line ?? '');
    const plain = line => line?.trim() && !rule(line) && !bullet(line) && !fence(line) && !heading(line);
    const cells = line => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'));
    // A table is a row of headings above a row of dashes with as many columns.
    const table = i => lines[i]?.includes('|') && lines[i + 1]?.includes('|') && cells(lines[i + 1]).every(cell => /^:?-+:?$/.test(cell)) && cells(lines[i]).length === cells(lines[i + 1]).length;
    for (let i = 0; i < lines.length;) {
      const line = lines[i], open = fence(line);
      if (!line.trim()) i++;
      else if (open) {
        const code = [];
        for (i++; i < lines.length && !lines[i].trim().startsWith(open[1]); i++) code.push(lines[i]);
        i++; blocks.push({ type: 'code', text: code.join('\n') });
      } else if (heading(line)) { blocks.push({ type: 'heading', children: inline(heading(line)[1]) }); i++; }
      else if (rule(line)) { blocks.push({ type: 'rule' }); i++; }
      else if (bullet(line)) {
        const entries = [];
        while (i < lines.length) {
          const match = bullet(lines[i]);
          if (match && !rule(lines[i])) entries.push({ indent: match[1].length, ordered: Boolean(match[3]), start: Number(match[3] || 1), text: match[4] });
          else if (plain(lines[i]) && !table(i)) entries.at(-1).text += `\n${lines[i].trim()}`;
          else if (lines[i].trim() || !bullet(lines[i + 1])) break;
          i++;
        }
        blocks.push(...nest(entries));
      } else if (table(i)) {
        const head = cells(lines[i]), align = cells(lines[i + 1]).map(cell => cell.endsWith(':') ? cell.startsWith(':') ? 'center' : 'right' : 'left'), rows = [];
        for (i += 2; plain(lines[i]); i++) { const row = cells(lines[i]); rows.push(head.map((_, column) => inline(row[column] || ''))); }
        blocks.push({ type: 'table', align, head: head.map(inline), rows });
      } else {
        const text = [];
        while (plain(lines[i]) && !table(i)) text.push(lines[i++]);
        blocks.push({ type: 'paragraph', children: inline(text.join('\n')) });
      }
    }
    return blocks;
  }
  globalThis.pipMarkdown = { parse };
})();
