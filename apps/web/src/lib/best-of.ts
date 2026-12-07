// The topic pages that answer a common search for the best repos of a kind, or for an awesome list of them. Each page is
// a list of the topic's repos ranked by how many developers star them, so it says so in the words people search: the
// heading leads the page's title and is its heading, and the repos name what the list holds and open a sentence of its
// description.
export interface BestOf {
  readonly heading: string;
  readonly repos: string;
}

export const bestOf: ReadonlyMap<string, BestOf> = new Map([
  ["mcp", { heading: "awesome mcp servers and tools", repos: "MCP servers and tools" }],
  ["coding-agents", { heading: "best ai coding agents and tools", repos: "AI coding agents and tools" }],
  ["self-hosted", { heading: "awesome self-hosted", repos: "Self-hosted apps and tools" }],
  ["claude-code", { heading: "awesome claude code", repos: "Claude Code plugins, skills and tools" }],
  ["agent-skills", { heading: "best claude code skills", repos: "Agent skills for Claude Code and other agents" }],
  ["go", { heading: "awesome go", repos: "Go libraries and tools" }],
  ["neovim", { heading: "awesome neovim", repos: "Neovim plugins and tools" }],
  ["react-components", { heading: "best react component libraries", repos: "React component libraries" }],
  ["rust", { heading: "awesome rust", repos: "Rust crates and tools" }],
  ["web-scraping", { heading: "best web scraping tools", repos: "Web scraping tools" }],
  ["vector-database", { heading: "best vector databases", repos: "Vector databases and vector search tools" }],
  ["terminal-emulator", { heading: "best terminal emulators", repos: "Terminal emulators" }],
]);
