# One shared Sarvam agent; Place knowledge arrives per call

Every Owner and Place uses the same Sarvam voice agent. What differs between Places is data, not agent configuration. When a Guidance call starts, Pataa gives Sarvam a call identifier. The agent's on-start hook and tools send that identifier back to Pataa's API, which answers only from that call's Place and Route. Agents are not created per Owner because Sarvam configures agents through MCP or its dashboard, not a public REST API, and versions have to be committed by hand. Thousands of near-identical agents would be impossible to keep up to date.

The agent's prompt and configuration are kept in the repo and pushed through Sarvam's MCP server. The app pins one committed agent version.
