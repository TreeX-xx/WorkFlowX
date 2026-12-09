import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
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
    assert.equal(content.length, 3)
    assert.match(content[1].text, /Self|self-review/)
    assert.match(content[2].text, /No Note change is needed/)
    for (const route of ['xdel','xflow','xstatus','xarch']) assert.ok((await client.callTool({ name:'workflowx_read', arguments:{resource:route} })).content.length > 1)
    await assert.rejects(client.readResource({ uri: 'workflowx://rules/../../outside' }))
    assert.deepEqual(await readdir(cwd), [])
  } finally { await client.close(); await rm(cwd, { recursive: true, force: true }) }
})
