// The topic pages that answer a common search for the best repos of a kind, or for an awesome list of them, from
// keyword research in 2026-12 (US monthly searches in the comments). Each page is a list of the topic's repos ranked by
// how many developers star them, so it says so in the words people search: the heading leads the page's title and is its
// heading, and the repos name what the list holds and open a sentence of its description. A topic leads with whichever
// search is larger.
export interface BestOf {
  readonly heading: string;
  readonly repos: string;
}

export const bestOf: ReadonlyMap<string, BestOf> = new Map([
  // awesome mcp servers 880, best mcp servers 720
  ["mcp", { heading: "awesome mcp servers and tools", repos: "MCP servers and tools" }],
  // best coding agent 880, best ai coding tools 720, best ai coding assistant 720
  ["coding-agents", { heading: "best ai coding agents and tools", repos: "AI coding agents and tools" }],
  // awesome selfhosted 1,900, best self hosted apps 390
  ["self-hosted", { heading: "awesome self-hosted", repos: "Self-hosted apps and tools" }],
  // awesome claude code 1,000, best claude code plugins 720
  ["claude-code", { heading: "awesome claude code", repos: "Claude Code plugins, skills and tools" }],
  // best claude code skills 720
  ["agent-skills", { heading: "best claude code skills", repos: "Agent skills for Claude Code and other agents" }],
  // awesome go and awesome golang 480
  ["go", { heading: "awesome go", repos: "Go libraries and tools" }],
  // awesome neovim 260, best neovim plugins 140
  ["neovim", { heading: "awesome neovim", repos: "Neovim plugins and tools" }],
  // best react ui library 210, best react component library 170
  ["react-components", { heading: "best react component libraries", repos: "React component libraries" }],
  // awesome rust 320
  ["rust", { heading: "awesome rust", repos: "Rust crates and tools" }],
  // best web scraping tool 320
  ["web-scraping", { heading: "best web scraping tools", repos: "Web scraping tools" }],
  // best vector database 320
  ["vector-database", { heading: "best vector databases", repos: "Vector databases and vector search tools" }],
  // best terminal emulator 260
  ["terminal-emulator", { heading: "best terminal emulators", repos: "Terminal emulators" }],
]);
