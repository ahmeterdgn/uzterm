// Tools UzTerm gives the agents that run in it (Claude Code, Codex) over MCP:
// see the other panes, read them, type into them, open new ones and wait on them.

export interface ToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

const pane = { type: 'string', description: 'Pane number from list_panes (1, 2…) or part of its name.' }

export const AGENT_TOOLS: ToolDef[] = [
  {
    name: 'list_panes',
    description:
      'List every terminal pane open in UzTerm: number, name, what runs in it (shell, Claude Code, Codex, a program), whether an agent there is working or waiting, and its folder. The pane you run in is marked "you".',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'read_pane',
    description: "Read the last lines on another pane's screen, e.g. a dev server's log, test output, or what another agent answered.",
    inputSchema: {
      type: 'object',
      properties: { pane, lines: { type: 'number', description: 'How many lines from the bottom (default 60, at most 400).' } },
      required: ['pane']
    }
  },
  {
    name: 'send_to_pane',
    description:
      'Type into another pane, then press Enter (unless enter is false). Use it to run a command in a shell pane or to give another agent (Claude Code or Codex) a task or a question; then wait_for_pane for the result. keys sends a special key instead of text: ctrl+c, esc, enter, up, down, tab, or a digit to pick an option.',
    inputSchema: {
      type: 'object',
      properties: {
        pane,
        text: { type: 'string', description: 'Text to type. Several lines are pasted as one block.' },
        enter: { type: 'boolean', description: 'Press Enter after the text (default true).' },
        keys: { type: 'string', description: 'A special key to press instead of text: ctrl+c, ctrl+d, esc, enter, up, down, tab, 1-9.' }
      },
      required: ['pane']
    }
  },
  {
    name: 'open_pane',
    description:
      'Open a new terminal pane beside yours (or in a new tab) and optionally run a command in it: a dev server, a watcher, a long build, or another agent such as `claude` or `codex`. It keeps running on its own; read it later with read_pane. Returns its pane number.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command to run once the shell is ready. Leave out for a plain shell.' },
        cwd: { type: 'string', description: 'Folder to start in (default: your folder).' },
        name: { type: 'string', description: 'Short name for the pane, e.g. "dev server".' },
        where: { type: 'string', enum: ['right', 'down', 'tab'], description: 'Split right of you (default), below you, or a new tab.' }
      }
    }
  },
  {
    name: 'wait_for_pane',
    description:
      "Wait until a pane is ready and return its screen: until the text matches `until` (a regular expression, e.g. 'ready in|error'), or, for a pane with an agent, until that agent finishes or stops to ask something, or until the output has been quiet for a few seconds.",
    inputSchema: {
      type: 'object',
      properties: {
        pane,
        until: { type: 'string', description: 'Regular expression to wait for in the new output.' },
        timeout: { type: 'number', description: 'Seconds to wait at most (default 120, at most 600).' },
        lines: { type: 'number', description: 'Lines of screen to return (default 60).' }
      },
      required: ['pane']
    }
  },
  {
    name: 'close_pane',
    description: 'Close a pane you opened with open_pane (stops what runs in it). Panes the person opened are not closed.',
    inputSchema: { type: 'object', properties: { pane }, required: ['pane'] }
  }
]

/** A request from an agent's MCP server to the app. */
export interface ToolRequest {
  tool: string
  args: Record<string, unknown>
  /** UZTERM_SESSION, if the agent passed it on. */
  session?: string
  /** The MCP server's process and its ancestors, to find the pane it runs in. */
  pids?: number[]
}

export interface ToolReply {
  text: string
  error?: boolean
}

/** What the window gets: the request, with the pane the agent runs in. */
export interface ToolAsk extends ToolRequest {
  /** Session id of the agent's pane, if found. */
  from?: string
}
