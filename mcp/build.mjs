// Note: .agents/notes/distribution/module.md — the MCP release carries the original rule texts.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'fflate'
import { SUPPORTED_HARNESS_PROFILE } from '@janus-agent/harness-node'
import { isDeepStrictEqual } from 'node:util'

const directory = dirname(fileURLToPath(import.meta.url))
const root = resolve(directory, '..')
const output = resolve(process.argv[2] ?? join(directory, 'dist'))
const read = path => readFile(join(root, path), 'utf8')
const managed = JSON.parse(await read('scripts/sync-managed.json'))
const { version } = JSON.parse(await read('mcp/package.json'))
const standardText = (await read(managed.standard.manifest)).replace(/\r\n/g, '\n')
const standard = JSON.parse(standardText)
const skillDirs = managed.pairs.map(pair => pair.a).filter(path => path.startsWith('.codex/skills/') && path.endsWith('/SKILL.md')).map(dirname)
const paths = execFileSync('git', ['ls-files', '-z', '--', ...skillDirs], { cwd: root, encoding: 'utf8' }).split('\0').filter(path => path.endsWith('.md'))
const standardDir = dirname(managed.standard.manifest)
const roleFiles = managed.pairs.filter(pair => pair.mode === 'blocks').flatMap(pair => [pair.a, pair.b])
const files = [...new Set([...paths, ...managed.entries, ...roleFiles, ...standard.files.map(path => standardDir + '/' + path)])].sort()
const documents = Object.create(null)
for (const path of files) documents[path.replace(/^\.codex\/skills\//, 'skills/')] = (await read(path)).replace(/\r\n/g, '\n')
const { profile } = JSON.parse(await read('.agents/harness.json'))
if (!isDeepStrictEqual(profile, SUPPORTED_HARNESS_PROFILE) || profile.version !== standard.version
  || profile.digest !== createHash('sha256').update(standardText).digest('hex')) throw new Error('Update the Note reader/writer for the pinned standard before releasing.')
documents['profile.json'] = JSON.stringify(profile, null, 2)
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const compiled = await build({ absWorkingDir: directory, entryPoints: ['server.mjs'], platform: 'node', target: 'node22', format: 'cjs',
  bundle: true, minify: true, legalComments: 'eof', banner: { js: '/*\n' + (await read('LICENSE')).trim() + '\n\n' + (await read('mcp/vendor/LICENSE')).trim() + '\n*/' }, write: false, plugins: [{
    name: 'workflowx-rules', setup(build) {
      build.onResolve({ filter: /^workflowx:bundle$/ }, () => ({ path: 'rules', namespace: 'workflowx' }))
      build.onLoad({ filter: /.*/, namespace: 'workflowx' }, () => ({ loader: 'json', contents: JSON.stringify({ version, documents }) }))
    },
  }] })
const artifact = compiled.outputFiles[0].contents
// Pin the compressor as well as the bundler. System zlib embeds the build OS in the gzip header.
const archive = gzipSync(artifact, { level: 9, mtime: 0 })
const sha256 = createHash('sha256').update(archive).digest('hex')
await mkdir(output, { recursive: true })
await writeFile(join(output, 'workflowx-mcp.cjs'), artifact)
await writeFile(join(output, 'workflowx-mcp.cjs.gz'), archive)
await writeFile(join(output, 'workflowx-release.json'), JSON.stringify({ version, revision, sha256 }, null, 2) + '\n')
console.log(`WorkflowX ${version} · ${Object.keys(documents).length} resources · ${sha256}`)
