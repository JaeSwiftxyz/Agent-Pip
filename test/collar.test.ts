import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('the tag on Pip’s collar has a short name for the model, that fits', async () => {
  const window: any = {}; new Function('window', 'Image', await readFile(new URL('../public/webcam.js', import.meta.url), 'utf8'))(window, class {});
  const { tagName, TAG_ROOM, textWidth } = window.pipWebcam;
  for (const [name, short] of Object.entries({
    'Arlen': 'ARLEN', 'Claude Opus 5.6': 'OPUS 5.6', 'Claude Opus 5.5 Fast': 'OPUS 5.5', 'Claude Fable 5': 'FABLE 5', 'DeepSeek V4.1 Flash 1017 Unrestricted': 'DEEPSEEK',
    'GPT-5.6 Luna Pro': 'GPT 5.6', 'Google Gemma 4 26B A4B Instruct': 'GEMMA 4', 'Qwen 3.8 27B': 'QWEN 3.8', 'Gemini 4 Carbon': 'GEMINI 4', 'Gemini Helium': 'GEMINI', 'Kimi K3.1 Pro': 'KIMI K3.1',
    // With VENICE_MODEL there is only the id to go by.
    'claude-opus-5-6': 'OPUS 5.6', 'llama-3.2-3b': 'LLAMA 3.2', 'Claude': 'CLAUDE', '': '', '模型': '',
  })) { assert.equal(tagName(name), short, name); assert.ok(textWidth(tagName(name)) <= TAG_ROOM, name); }
  assert.ok(textWidth(tagName('Mmmmmmmmmmmmmmmm')) <= TAG_ROOM);
});
