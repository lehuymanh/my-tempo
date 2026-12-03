// Settings page: Claude Desktop / Claude Code / Claude API, where the data lives, microphone tools.
import { mountClaudeApiKey } from "./claude-api.js";
import { mountClaudeConnect } from "./claude-connect.js";
import { $ } from "./ui.js";

mountClaudeConnect($("#claude-connect"), $("#claude-code"), $("#storage"));
mountClaudeApiKey($("#claude-api"));
