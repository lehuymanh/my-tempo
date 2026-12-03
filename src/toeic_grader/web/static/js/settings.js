// Settings page: microphone tools, the Claude Desktop connection and the Claude API key.
import { mountClaudeApiKey } from "./claude-api.js";
import { mountClaudeConnect } from "./claude-connect.js";
import { $ } from "./ui.js";

mountClaudeConnect($("#claude-connect"));
mountClaudeApiKey($("#claude-api"));
