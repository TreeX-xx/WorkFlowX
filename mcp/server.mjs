// Note: .agents/notes/distribution/module.md
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ErrorCode, ListResourcesRequestSchema, ListToolsRequestSchema, McpError, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { posix } from 'node:path'
import bundle from 'workflowx:bundle'

const { version, documents } = bundle
const prefix = 'workflowx://rules/'
const guide = name => 'skills/' + name + '/SKILL.md'
const routes = new Set(['xdo', 'xdel', 'xflow', 'xarch', 'xstatus'])
const instructions = 'WorkflowX is enabled for this session. Within the assigned role and workspace, clear engineering work defaults to xdo. Before implementation use workflowx_read with resource xdo for the engineering principles, verification and Note rules. The current user’s explicit mode, opt-out or analysis-only scope takes precedence. Honor project requirements, native file permissions and existing Task ownership. Apply the workflow once when the project already uses it. Explain missing delegation or independent review capabilities before starting a mode that needs them. Read packaged guidance by resource name. Use resource list to find a template or linked rule.'

function source(key) {
  if (!Object.hasOwn(documents, key)) throw new McpError(ErrorCode.InvalidParams, 'Unknown WorkflowX resource: ' + key)
  const body = documents[key].replace(/\]\(([^\s()]+)\)/g, (match, link) => {
    const [target, anchor] = link.split('#')
    const dest = posix.normalize(posix.join(posix.dirname(key), target))
    return target && Object.hasOwn(documents, dest) ? '](' + prefix + dest + (anchor ? '#' + anchor : '') + ')' : match
  })
  return { uri: prefix + key, mimeType: key.endsWith('.json') ? 'application/json' : 'text/markdown', text: body }
}
function lookup(key) {
  if (key.startsWith(prefix)) key = key.slice(prefix.length).split('#')[0]
  if (!routes.has(key)) return [source(key)]
  const entries = [guide('orchestrateX')]
  if (key === 'xdo') entries.push(guide('engineeringX'), guide('noteX'))
  else if (key === 'xarch' || key === 'xstatus') entries.push('skills/orchestrateX/modules/' + (key === 'xarch' ? '03-scaffold.md' : '07-status-report.md'))
  else entries.push('skills/orchestrateX/modules/02-bus-payload.md', 'skills/orchestrateX/modules/09-dispatch-adapter.md')
  return entries.map(source)
}
const server = new Server({ name: 'workflowx', version }, { capabilities: { tools: {}, resources: {} }, instructions })
server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: Object.keys(documents).map(name => ({ name, uri: prefix + name, mimeType: name.endsWith('.json') ? 'application/json' : 'text/markdown' })) }))
server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
  if (!params.uri.startsWith(prefix)) throw new McpError(ErrorCode.InvalidParams, 'Unknown WorkflowX URI')
  return { contents: [source(params.uri.slice(prefix.length).split('#')[0])] }
})
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: 'workflowx_read',
  description: 'Read WorkflowX guidance for an engineering mode or a packaged resource. Defaults to xdo. Use list to discover resource names, skills/<skill>/SKILL.md for named skills and standards/harness-note/2/ for the Note format. Explicit project and user scope takes precedence.',
  inputSchema: { type: 'object', properties: { resource: { type: 'string', minLength: 1, maxLength: 512 } }, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false } }] }))
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const args = params.arguments ?? {}
  if (params.name !== 'workflowx_read' || Object.keys(args).some(key => key !== 'resource') || (args.resource !== undefined && (typeof args.resource !== 'string' || !args.resource || args.resource.length > 512))) throw new McpError(ErrorCode.InvalidParams, 'Expected a WorkflowX resource name')
  if (args.resource === 'list') return { content: [{ type: 'text', text: Object.keys(documents).sort().join('\n') }] }
  const pages = lookup(args.resource ?? 'xdo')
  return { content: pages.map(page => ({ type: 'text', text: page.uri + '\n\n' + page.text })) }
})
server.connect(new StdioServerTransport()).catch(error => { console.error(error.message); process.exitCode = 1 })
