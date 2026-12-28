import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../public/markdown.js';

const { parse } = (globalThis as any).pipMarkdown;
const text = (value: string) => ({ type: 'text', text: value });

test('parses headings, paragraphs, rules and inline marks', () => {
  assert.deepEqual(parse('## Plan\nUse **`a_b.ts`** and *care*.\nSecond line\n\n---\n[docs](https://example.com/a)'), [
    { type: 'heading', children: [text('Plan')] },
    { type: 'paragraph', children: [text('Use '), { type: 'strong', children: [{ type: 'code', text: 'a_b.ts' }] }, text(' and '), { type: 'em', children: [text('care')] }, text('.\nSecond line')] },
    { type: 'rule' },
    { type: 'paragraph', children: [{ type: 'link', href: 'https://example.com/a', children: [text('docs')] }] },
  ]);
});

test('leaves code, arithmetic and unsafe links alone', () => {
  assert.deepEqual(parse('2 * 3 * 4 and snake_case_name'), [{ type: 'paragraph', children: [text('2 * 3 * 4 and snake_case_name')] }]);
  assert.deepEqual(parse('[x](javascript:alert(1))'), [{ type: 'paragraph', children: [text('[x](javascript:alert(1))')] }]);
  assert.deepEqual(parse('`**not bold**`')[0].children, [{ type: 'code', text: '**not bold**' }]);
});

test('keeps fenced code exact, including a fence still being written', () => {
  assert.deepEqual(parse('Run:\n```sh\n# not a heading\n\n- a\n```\nDone'), [
    { type: 'paragraph', children: [text('Run:')] }, { type: 'code', text: '# not a heading\n\n- a' }, { type: 'paragraph', children: [text('Done')] },
  ]);
  assert.deepEqual(parse('```\nhalf'), [{ type: 'code', text: 'half' }]);
});

test('nests lists and keeps their numbering', () => {
  const [list, code, rest] = parse('1. one\n   - inner\n\n2. two\n   more\n```\nx\n```\n3. three');
  assert.equal(list.ordered, true); assert.equal(list.items.length, 2);
  assert.deepEqual(list.items[0].lists[0].items[0].children, [text('inner')]); assert.equal(list.items[0].lists[0].ordered, false);
  assert.deepEqual(list.items[1].children, [text('two\nmore')]);
  assert.equal(code.type, 'code'); assert.equal(rest.start, 3);
});

test('parses tables, including one straight after text or a list', () => {
  const [intro, table, after] = parse('Prices:\n| Name | Cost |\n|:--|--:|\n| `a\\|b` | **2** |\n| short |\n\nDone | really');
  assert.deepEqual(intro.children, [text('Prices:')]); assert.deepEqual(table.align, ['left', 'right']); assert.deepEqual(table.head, [[text('Name')], [text('Cost')]]);
  assert.deepEqual(table.rows, [[[{ type: 'code', text: 'a|b' }], [{ type: 'strong', children: [text('2')] }]], [[text('short')], []]]);
  assert.equal(after.type, 'paragraph');
  assert.deepEqual(parse('- one\na | b\n--- | :-:\n1 | 2').map((block: any) => block.type), ['list', 'table']);
  assert.deepEqual(parse('a | b\nnot a table').map((block: any) => block.type), ['paragraph']);
});
