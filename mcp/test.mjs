import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

test('a clean checkout can read every packaged rule without installing skills or JanusX', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'workflowx-mcp-'))
  const client = new Client({ name: 'release-check', version: '1' })
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('./dist/workflowx-mcp.cjs', import.meta.url))], cwd }))
    assert.match(client.getInstructions(), /defaults to xdo/)
    const { resources } = await client.listResources()
    const names = resources.map(resource => resource.name)
    for (const name of ['skills/noteX/templates/decision.md', 'skills/proseX/SKILL.md', 'standards/harness-note/2/note.schema.json']) assert.ok(names.includes(name), name)
    for (const { uri } of resources) assert.ok((await client.readResource({ uri })).contents[0].text.length)
    const index = await client.callTool({ name: 'workflowx_read', arguments: { resource: 'list' } })
    assert.deepEqual(index.content[0].text.split('\n'), names.toSorted())
    const { content } = await client.callTool({ name: 'workflowx_read', arguments: {} })
    assert.ok(names.includes('AGENTS.md') && names.includes('.codex/agents/coderX.toml') && names.includes('.claude/agents/evaluatorX.md'))
    assert.match(content.map(row => row.text).join('\n'), /self-review/)
    for (const runtime of ['.codex', '.claude']) {
      const chapter = await client.callTool({ name: 'workflowx_read', arguments: { resource: runtime + '/skills/engineeringX/SKILL.md' } })
      assert.match(chapter.content[0].text, /self-review/)
    }
    assert.match(content.map(row => row.text).join('\n'), /No Note change is needed/)
    for (const route of ['xdel','xflow','xstatus','xarch']) assert.ok((await client.callTool({ name:'workflowx_read', arguments:{resource:route} })).content.length > 1)
    await assert.rejects(client.readResource({ uri: 'workflowx://rules/../../outside' }))
    assert.deepEqual(await readdir(cwd), [])
  } finally { await client.close(); await rm(cwd, { recursive: true, force: true }) }
})

test('a client with only MCP initializes, reads, maintains and validates original project Notes', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'workflowx-note-'))
  const root = join(parent, 'project'), other = join(parent, 'other')
  await Promise.all([mkdir(root), mkdir(other)])
  const entry = fileURLToPath(new URL('./dist/workflowx-mcp.cjs', import.meta.url))
  const clients = []
  const connect = async (env = {}) => {
    const client = new Client({ name: 'notes-only', version: '1' })
    clients.push(client)
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], cwd: other, env: { WORKFLOWX_WORKSPACE_ROOT: root, ...env }, stderr: 'pipe' }))
    return client
  }
  const call = async (client, op, args = {}) => {
    const result = await client.callTool({ name: 'workflowx_note_' + op, arguments: args })
    if (result.isError) throw new Error(result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  try {
    const client = await connect()
    assert.deepEqual((await client.listTools()).tools.map(t => t.name).sort(), ['workflowx_read','workflowx_note_list','workflowx_note_read','workflowx_note_write','workflowx_note_init','workflowx_note_context'].sort())
    await assert.rejects(call(client, 'init', { workspacePath: other }), /authorized/)
    assert.equal((await call(client, 'list')).notes.length, 0)
    assert.deepEqual(await readdir(root), [])
    const preview = await call(client, 'init', { name: 'Project' })
    assert.deepEqual(await readdir(root), [])
    await call(client, 'init', { previewId: preview.previewId })
    const profile = (await client.readResource({ uri: 'workflowx://rules/profile.json' })).contents[0].text
    assert.deepEqual(JSON.parse(await readFile(join(root, '.agents/harness.json'))).profile, JSON.parse(profile))
    const module = (await call(client, 'list')).notes[0]
    const created = await call(client, 'write', { reason: 'Record policy', operations: [{ type: 'create', kind: 'decision', title: 'Retention', module: module.uri, sections: { Problem: 'Disk use grows.', Decision: 'Keep 30 days.', 'Alternatives considered': 'Keep indefinitely.', Consequences: 'Older records expire.' } }] })
    const uri = created.files[0].uri
    const { notes } = await call(client, 'context', { uris: [uri] })
    assert.ok(notes.some(n => n.uri === module.uri))
    const missing = module.uri.replace(/.{36}$/, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')
    const partial = await call(client, 'context', { uris: [uri, missing] })
    assert.deepEqual(partial.unavailable, [{ uri: missing, reason: 'Source is absent or invalid' }])
    assert.match(partial.continuation, /expectedHash/)
    const selected = notes.find(n => n.uri === uri)
    const update = { reason: 'Adopt new retention', operations: [{ type: 'update', uri, expectedHash: selected.expectedHash, relativePath: 'retention-policy.md', sections: { Decision: 'Keep 14 days.' } }] }
    const independent = await connect()
    await assert.rejects(call(independent, 'write', update), /read/i)
    await call(client, 'write', update)
    assert.match(await readFile(join(root, '.agents/notes/retention-policy.md'), 'utf8'), /Keep 14 days/)
    await assert.rejects(call(client, 'write', update))
    const page = await call(client, 'read', { uri })
    await writeFile(join(root, '.agents/notes/retention-policy.md'), page.markdown + '\nExternal update.\n')
    const remove = { reason: 'Remove obsolete policy', operations: [{ type: 'delete', uri, expectedHash: page.expectedHash }] }
    await assert.rejects(call(client, 'write', remove))
    remove.operations[0].expectedHash = (await call(client, 'read', { uri })).expectedHash
    await call(client, 'write', remove)
    assert.equal((await call(client, 'list')).notes.length, 1)
    const restricted = await connect({ WORKFLOWX_NOTE_ACCESS: 'read-only' })
    assert.ok(!(await restricted.listTools()).tools.some(t => t.name === 'workflowx_note_write'))
    await assert.rejects(call(restricted, 'init'), /unavailable/)
    const worker = await connect({ WORKFLOWX_NOTE_ROLE: 'worker' })
    await assert.rejects(call(worker, 'write', { reason: 'Subagent Task', operations: [{ type: 'create', kind: 'task', title: 'Task', module: module.uri }] }), /read-only for delegated Workers/)
    assert.deepEqual(await readdir(other), [])
    const rootsClient = new Client({ name: 'roots-only', version: '1' }, { capabilities: { roots: {} } })
    clients.push(rootsClient)
    let roots = [root, other]
    rootsClient.setRequestHandler(ListRootsRequestSchema, () => ({ roots: roots.map(path => ({ uri: pathToFileURL(path).href })) }))
    await rootsClient.connect(new StdioClientTransport({ command: process.execPath, args: [entry], cwd: parent }))
    await assert.rejects(call(rootsClient, 'list'), /authorized/)
    assert.equal((await call(rootsClient, 'list', { workspacePath: root })).notes.length, 1)
    roots = [other]
    await assert.rejects(call(rootsClient, 'list', { workspacePath: root }), /authorized/)
    await symlink(join(parent, 'missing'), join(other, '.agents'))
    await assert.rejects(call(rootsClient, 'init'), /inside the bound checkout/)
    roots = []
    await assert.rejects(call(rootsClient, 'list'), /authorized/)
  } finally { await Promise.all(clients.map(client => client.close())); await rm(parent, { recursive: true, force: true }) }
})
