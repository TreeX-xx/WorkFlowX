// Note: .agents/notes/distribution/module.md
import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ToolRegistry, toolSchemaToZod } from '@janus-agent/agent-core'
import { NoteChatEditor, NoteService } from '@janus-agent/harness-node'
import { registerNoteTools } from '@janus-agent/node-hosts'

async function workspace(server, requested, signal) {
  let paths
  if (process.env.WORKFLOWX_WORKSPACE_ROOT) paths = [process.env.WORKFLOWX_WORKSPACE_ROOT]
  else if (server.getClientCapabilities()?.roots) {
    const { roots } = await server.listRoots({}, { signal, timeout: 5000 })
    paths = roots.filter(root => root.uri.startsWith('file:')).map(root => fileURLToPath(root.uri))
  } else paths = [process.cwd()]
  if (paths.some(path => !isAbsolute(path))) throw new Error('WorkflowX requires absolute workspace roots.')
  const allowed = [...new Set(await Promise.all(paths.map(path => realpath(path))))]
  if (requested === undefined && allowed.length === 1) return allowed[0]
  if (typeof requested === 'string' && isAbsolute(requested)) {
    const selected = await realpath(requested)
    if (allowed.includes(selected)) return selected
  }
  throw new Error('Select an authorized workspacePath from the MCP client roots or configure WORKFLOWX_WORKSPACE_ROOT.')
}

export function createNoteTools(server) {
  const service = new NoteService()
  const editor = new NoteChatEditor(service)
  const registry = new ToolRegistry()
  registerNoteTools(registry, service, editor)
  registry.register({
    name: 'note.context', actionRisk: 'read',
    description: 'Read selected original Notes and their owning modules. Returns source hashes, paging and directly related URIs.',
    inputSchema: { type: 'object', properties: { uris: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 16 } }, required: ['uris'], additionalProperties: false },
    async execute({ uris }, { workspaceRoot }) {
      const snapshot = await service.readSnapshot(workspaceRoot)
      const selected = new Set(uris)
      for (const uri of uris) {
        const entry = snapshot.entries.find(row => row.uri === uri && row.classification === 'valid')
        if (entry?.doc?.module) selected.add(entry.doc.module)
        if (entry?.doc?.parent) selected.add(entry.doc.parent)
      }
      const notes = [], unavailable = []
      for (const uri of selected) {
        const entry = snapshot.entries.find(row => row.uri === uri && row.classification === 'valid')
        if (!entry?.sourceHash) { unavailable.push({ uri, reason: 'Source is absent or invalid' }); continue }
        notes.push(await editor.readPage(workspaceRoot, uri, { expectedHash: entry.sourceHash, maxChars: Math.min(12000, Math.floor(80000 / selected.size)) }))
      }
      if (snapshot.coverage.snapshotHash !== (await service.readSnapshot(workspaceRoot)).coverage.snapshotHash) throw new Error('Note sources changed. Read the context again.')
      return { notes, unavailable, coverage: snapshot.coverage, relations: snapshot.relations.filter(edge => selected.has(edge.sourceUri) || selected.has(edge.targetUri)), relationBodiesRead: false,
        continuation: 'For truncated Notes call workflowx_note_read with uri, nextOffset as offset, and the same expectedHash.' }
    },
  })
  const available = new Map()
  for (const tool of registry.list()) {
    const readOnly = tool.actionRisk === 'read'
    if (!readOnly && process.env.WORKFLOWX_NOTE_ACCESS === 'read-only') continue
    const { workspaceId: _id, ...properties } = tool.inputSchema.properties
    const name = 'workflowx_' + tool.name.replace('.', '_')
    const schema = { ...tool.inputSchema, properties: { ...properties, workspacePath: { type: 'string', description: 'One of the authorized absolute workspace roots. Optional for a single project.' } },
      required: (tool.inputSchema.required ?? []).filter(field => field !== 'workspaceId') }
    available.set(name, { tool: registry.get(tool.name), parameters: toolSchemaToZod(schema), definition: { name,
      description: tool.description.replaceAll('note.read', 'workflowx_note_read'), inputSchema: schema,
      annotations: { readOnlyHint: readOnly, destructiveHint: tool.name === 'note.write', openWorldHint: false } } })
  }
  return {
    definitions: [...available.values()].map(entry => entry.definition),
    async call(name, args, signal) {
      const entry = available.get(name)
      if (!entry) throw new Error('Unknown or unavailable WorkflowX Note tool.')
      if (Object.keys(args).some(key => !Object.hasOwn(entry.definition.inputSchema.properties, key))) throw new Error('Unexpected Note tool argument.')
      const parsed = entry.parameters.safeParse(args)
      if (!parsed.success) throw new Error(parsed.error.issues.map(issue => (issue.path.join('.') || 'arguments') + ': ' + issue.message).join('\n'))
      const { workspacePath, ...input } = parsed.data
      const root = await workspace(server, workspacePath, signal)
      // A symlinked identity or state directory cannot grant access to a different checkout.
      for (const rel of ['.agents', '.agents/harness.json', '.agents/notes', '.agents/.local']) {
        const path = join(root, rel)
        try { if ((await lstat(path)).isSymbolicLink()) throw new Error('The Note repository must stay inside the bound checkout.') }
        catch (error) { if (error.code !== 'ENOENT') throw error }
      }
      if (name !== 'workflowx_note_init') {
        const identity = await lstat(join(root, '.agents/harness.json')).catch(error => {
          if (error.code === 'ENOENT') return null
          throw error
        })
        if (!identity) {
          if (name === 'workflowx_note_list') return { content: [{ type: 'text', text: JSON.stringify({ status: 'uninitialized', notes: [] }) }] }
          throw new Error('Project Note identity is missing. Use workflowx_note_init to preview initialization.')
        }
      }
      if (name === 'workflowx_note_write' && process.env.WORKFLOWX_NOTE_ROLE === 'worker') {
        const snapshot = await service.readSnapshot(root)
        const tasks = new Set(snapshot.entries.filter(row => row.doc?.kind === 'task').map(row => row.uri))
        if (input.operations.some(op => op.kind === 'task' || tasks.has(op.uri))) throw new Error('Task documents are read-only for delegated Workers.')
      }
      const value = await entry.tool.execute({ ...input, workspaceId: root }, { workspaceId: root, workspaceRoot: root, signal })
      return { content: [{ type: 'text', text: JSON.stringify(value) }] }
    },
  }
}
