import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { findBusinessesByName } from './businessRulesQueries.js'
import { formatBusinessRules, formatBusinessSearch, formatNoBusinessFound } from './formatBusinesses.js'

export const MCP_SERVER_NAME = 'zenvyro'

const MAXIMUM_SEARCH_TEXT_LENGTH = 200

// Builds the zenvyro MCP server with its two tools. The stdio and the HTTP entry points both call this.
//   database      anything with query(text, values), connected as the read-only role
//   onToolCall    optional, called after each tool call with { tool, query, resultCount } (the HTTP entry
//                 point uses it to write the request log)
export function createMcpServer({ database, onToolCall = async () => {} }) {
  const server = new McpServer({ name: MCP_SERVER_NAME, version: '0.1.0' })

  // Both tools run the same lookup and differ only in what they print.
  function registerLookupTool({ toolName, inputName, title, description, formatResults }) {
    server.registerTool(
      toolName,
      {
        title,
        description,
        inputSchema: {
          [inputName]: z
            .string()
            .trim()
            .min(1, 'Give at least part of a business name.')
            .max(MAXIMUM_SEARCH_TEXT_LENGTH)
            .describe('Part of the business name. Matching is partial and ignores upper and lower case.'),
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async (input) => {
        const searchText = input[inputName]
        const results = await findBusinessesByName(database, searchText)
        await onToolCall({ tool: toolName, query: searchText, resultCount: results.businesses.length })
        const text = results.businesses.length === 0 ? formatNoBusinessFound(searchText) : formatResults(results)
        return { content: [{ type: 'text', text }] }
      },
    )
  }

  registerLookupTool({
    toolName: 'search_businesses',
    inputName: 'query',
    title: 'Search businesses',
    description:
      'Find businesses on Zenvyro by name. Returns up to 5 businesses whose name contains the query, each with ' +
      'name, slug, signup date, active config version and enabled rule count. Use get_business_rules to read the rules.',
    formatResults: formatBusinessSearch,
  })

  registerLookupTool({
    toolName: 'get_business_rules',
    inputName: 'name',
    title: 'Get business rules',
    description:
      'Read the enabled business rules (title, description, severity) of a business on Zenvyro, looked up by name. ' +
      'The rules come from the business\'s active configuration, so they are exactly what its AI enforces. ' +
      'Matches up to 5 businesses by partial name.',
    formatResults: formatBusinessRules,
  })

  return server
}
