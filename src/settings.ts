import { HOOK_EVENTS, HOOK_TOOLS, type Hook } from './hooks.ts';

export type PermissionRule = { pattern: string; effect: 'allow' | 'ask' | 'deny' };
export type Settings = {
  sendOnEnter: boolean; composerHints: boolean;
  thinking: 'collapsed' | 'expanded' | 'hidden'; toolCalls: 'collapsed' | 'expanded';
  submitScroll: 'bottom' | 'keep'; animations: boolean; fontSize: 'small' | 'normal' | 'large';
  notifications: boolean; sound: boolean;
  defaultMode: 'build' | 'plan'; autoEdits: boolean;
  maxSteps: number; compactionAuto: boolean; compactionBuffer: number;
  /** Pip makes things for his room by himself. */
  things: boolean;
  instructions: string; permissions: PermissionRule[]; hooks: Hook[];
};

export const DEFAULT_SETTINGS: Settings = {
  sendOnEnter: true, composerHints: true,
  thinking: 'collapsed', toolCalls: 'collapsed',
  submitScroll: 'bottom', animations: true, fontSize: 'normal',
  notifications: true, sound: false,
  defaultMode: 'build', autoEdits: false,
  // Like OpenCode: no step limit unless one is set. A set limit ends with a text wrap-up on the last step.
  maxSteps: 0, compactionAuto: true, compactionBuffer: 15,
  things: true,
  instructions: '', permissions: [], hooks: [],
};

const oneOf = (value: unknown, options: readonly string[]) => typeof value === 'string' && options.includes(value);

/** Merges a change over existing settings, refusing anything that is the wrong shape or size. */
export function cleanSettings(input: any, base: Settings = DEFAULT_SETTINGS): Settings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Settings must be an object.');
  const next: Settings = { ...structuredClone(base) };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (!(key in input)) continue;
    const value = input[key];
    if (typeof DEFAULT_SETTINGS[key] === 'boolean') {
      if (typeof value !== 'boolean') throw new Error(`${key} must be true or false.`);
      (next as any)[key] = value;
    } else if (key === 'maxSteps') {
      if (!Number.isInteger(value) || value < 0 || value > 10_000) throw new Error('maxSteps must be a whole number from 0 to 10,000 (0 means no limit).');
      next.maxSteps = value;
    } else if (key === 'compactionBuffer') {
      if (typeof value !== 'number' || !(value >= 1 && value <= 60)) throw new Error('compactionBuffer must be from 1 to 60 per cent.');
      next.compactionBuffer = value;
    } else if (key === 'instructions') {
      if (typeof value !== 'string' || value.length > 50_000) throw new Error('instructions must be text of at most 50,000 characters.');
      next.instructions = value;
    } else if (key === 'permissions') {
      if (!Array.isArray(value) || value.length > 100) throw new Error('permissions takes at most 100 rules.');
      next.permissions = value.map((rule: any) => {
        if (!rule || typeof rule.pattern !== 'string' || !rule.pattern.trim() || rule.pattern.length > 300 || !oneOf(rule.effect, ['allow', 'ask', 'deny'])) throw new Error('Each permission rule needs a pattern of 1 to 300 characters and an effect of allow, ask or deny.');
        return { pattern: rule.pattern.trim(), effect: rule.effect };
      });
    } else if (key === 'hooks') {
      if (!Array.isArray(value) || value.length > 50) throw new Error('hooks takes at most 50.');
      next.hooks = value.map((hook: any) => {
        if (!hook || !oneOf(hook.event, HOOK_EVENTS) || !oneOf(hook.tools, HOOK_TOOLS) || typeof hook.command !== 'string' || !hook.command.trim() || hook.command.length > 2000 || typeof hook.on !== 'boolean') throw new Error('Each hook needs a moment to run at, the tools it is for, a command of 1 to 2,000 characters, and to be on or off.');
        return { event: hook.event, tools: hook.tools, command: hook.command.trim(), on: hook.on };
      });
    } else {
      const choices: Record<string, string[]> = { thinking: ['collapsed', 'expanded', 'hidden'], toolCalls: ['collapsed', 'expanded'], submitScroll: ['bottom', 'keep'], fontSize: ['small', 'normal', 'large'], defaultMode: ['build', 'plan'] };
      if (!oneOf(value, choices[key])) throw new Error(`${key} must be one of ${choices[key].join(', ')}.`);
      (next as any)[key] = value;
    }
  }
  return next;
}

/** Plain command text for permission rules to match, so `echo secret*` matches `echo secret plan`. */
export const commandLine = (argv: string[]) => argv.join(' ');

/** The last rule that matches wins, as in OpenCode. `*` matches any text; repeated stars are folded so a rule cannot backtrack for ever. */
export function matchPermission(rules: PermissionRule[], text: string): PermissionRule | null {
  let found: PermissionRule | null = null;
  for (const rule of rules) {
    const pattern = rule.pattern.replace(/\*+/g, '*').replace(/[.*+?^${}()|[\]\\]/g, ch => ch === '*' ? '.*' : `\\${ch}`);
    if (new RegExp(`^${pattern}$`).test(text)) found = rule;
  }
  return found;
}
