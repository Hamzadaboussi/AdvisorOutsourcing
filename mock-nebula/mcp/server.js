#!/usr/bin/env node
// stdio MCP server (Claude Desktop on the same PC as the mock):  MOCK_URL=http://localhost:4000 node mcp/server.js
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildServer } from './tools.js';

await buildServer(process.env.MOCK_URL ?? 'http://localhost:4000').connect(new StdioServerTransport());
