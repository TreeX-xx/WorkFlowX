// Note: .agents/notes/distribution/module.md
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ErrorCode, ListResourcesRequestSchema, ListToolsRequestSchema, McpError, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { posix } from 'node:path'
import bundle from 'workflowx:bundle'
import { createNoteTools } from './notes.mjs'

const { version, documents } = bundle
const prefix = 'workflowx://rules/'
const guide = name => 'skills/' + name + '/SKILL.md'
const routes = new Set(['xdo', 'xdel', 'xflow', 'xarch', 'xstatus'])
const instructions = 'WorkflowX is enabled for this session. Within the assigned role and workspace, clear engineering work defaults to xdo. Before implementation use workflowx_read with the selected mode for engineering standards, verification and Note maintenance. The current user’s explicit mode, opt-out or analysis-only scope takes precedence. Honor project requirements, host permissions and Task ownership. Apply the workflow once when already present. Delegate or review only through actual host capabilities. Read shipped skills, role contracts, templates and the pinned standard using workflowx_read; resource list is the catalog. Use workflowx_note_list, workflowx_note_context and workflowx_note_read to inspect original project Notes. When the task changes recorded facts or introduces a lasting decision, maintain the owning Note through workflowx_note_write using the source hash. Initialize a new Note repository only when needed and authorized, using workflowx_note_init preview and apply. Use the same session for the read and write. Mechanical changes need no new Note or Task.'

const packagedPath = path => path.replace(/^\.(?:codex|claude)\/skills\//, 'skills/')
const mime = name => name.endsWith('.json') ? 'application/json' : name.endsWith('.toml') ? 'text/plain' : 'text/markdown'
function source(key) {
  key = packagedPath(key)
  if (!Object.hasOwn(documents, key)) throw new McpError(ErrorCode.InvalidParams, 'Unknown WorkflowX resource: ' + key)
  const body = documents[key].replace(/\]\(([^\s()]+)\)/g, (match, link) => {
    const [target, anchor] = link.split('#')
    const dest = packagedPath(posix.normalize(posix.join(posix.dirname(key), target)))
    return target && Object.hasOwn(documents, dest) ? '](' + prefix + dest + (anchor ? '#' + anchor : '') + ')' : match
  })
  return { uri: prefix + key, mimeType: mime(key), text: body }
}
function lookup(key) {
  if (key.startsWith(prefix)) key = key.slice(prefix.length).split('#')[0]
  if (!routes.has(key)) return [source(key)]
  const entries = ['AGENTS.md', guide('orchestrateX')]
  if (key === 'xdo') entries.push(guide('engineeringX'), guide('noteX'), guide('proseX'))
  else if (key === 'xarch' || key === 'xstatus') entries.push('skills/orchestrateX/modules/' + (key === 'xarch' ? '03-scaffold.md' : '07-status-report.md'))
  else {
    entries.push('skills/orchestrateX/modules/02-bus-payload.md', 'skills/orchestrateX/modules/09-dispatch-adapter.md', guide('specX'), guide('engineeringX'), guide('noteX'), guide('proseX'))
    if (key === 'xflow') entries.push('skills/orchestrateX/modules/08-requirements-discovery.md', guide('socratesX'), guide('auditX'))
  }
  return entries.map(source)
}
const server = new Server({ name: 'workflowx', version }, { capabilities: { tools: {}, resources: {} }, instructions })
const notes = createNoteTools(server)
server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: Object.keys(documents).map(name => ({ name, uri: prefix + name, mimeType: mime(name) })) }))
server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
  if (!params.uri.startsWith(prefix)) throw new McpError(ErrorCode.InvalidParams, 'Unknown WorkflowX URI')
  return { contents: [source(params.uri.slice(prefix.length).split('#')[0])] }
})
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: 'workflowx_read',
  description: 'Read WorkflowX guidance for an engineering mode or a packaged resource. Defaults to xdo. Use list to discover resource names, skills/<skill>/SKILL.md for named skills and standards/harness-note/2/ for the Note format. Explicit project and user scope takes precedence.',
  inputSchema: { type: 'object', properties: { resource: { type: 'string', minLength: 1, maxLength: 512 } }, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false } }, ...notes.definitions] }))
server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
  const args = params.arguments ?? {}
  if (params.name.startsWith('workflowx_note_')) {
    try { return await notes.call(params.name, args, extra.signal) }
    catch (cause) { return { isError: true, content: [{ type: 'text', text: cause?.message ?? JSON.stringify(cause) ?? 'Note operation failed' }] } }
  }
  if (params.name !== 'workflowx_read' || Object.keys(args).some(key => key !== 'resource') || (args.resource !== undefined && (typeof args.resource !== 'string' || !args.resource || args.resource.length > 512))) throw new McpError(ErrorCode.InvalidParams, 'Expected a WorkflowX resource name')
  if (args.resource === 'list') return { content: [{ type: 'text', text: Object.keys(documents).sort().join('\n') }] }
  const pages = lookup(args.resource ?? 'xdo')
  return { content: pages.map(page => ({ type: 'text', text: page.uri + '\n\n' + page.text })) }
})
server.connect(new StdioServerTransport()).catch(error => { console.error(error.message); process.exitCode = 1 })
