export type ToolCall = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

export type Message = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
  /** Names of saved images the user attached, or of the screenshot a tool took. */
  images?: string[];
  /** How Pip was asked to work, on messages the user typed. */
  mode?: Mode;
  /** The helper's chat, on a report from the helper. */
  from?: string;
};

export type Mode = 'plan' | 'build';

/** `images` is how many the model accepts at once; `price` is US dollars per million tokens in and out; `chatOnly` models cannot use tools; `enclave` ones run in secure hardware. */
export type Model = { id: string; name: string; images: number; context: number; private: boolean; price?: [number, number]; chatOnly?: true; enclave?: true; retires?: string };

/** What Venice charged, in US dollars and in Diem credits. */
export type Cost = { usd: number; diem: number };

export type SessionEvent = {
  id: number;
  type: 'text' | 'activity' | 'tool' | 'permission' | 'approval' | 'done' | 'error' | 'message' | 'compact' | 'undo';
  text?: string;
  data?: unknown;
  createdAt: string;
};

export type Session = {
  id: string;
  title: string;
  root: string;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
  events: SessionEvent[];
  /** Edits are written without asking. */
  autoEdits?: boolean;
  cost?: Cost;
  /** The chat this one helps with. Only a helper's chat has it. */
  parent?: string;
};

export type AssistantMessage = { content: string; tool_calls?: ToolCall[] };
