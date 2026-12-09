---
{
  "schema": "harness-note/2",
  "id": "7d9d87b8-8153-4b01-8c0b-fa52f50127cf",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-07",
  "updated": "2026-12-09T06:07:24Z",
  "moduleState": "implemented",
  "parent": "note://d2499d5b-4ceb-4d46-aa3b-18e5c9b86034/6be08bc0-2ac5-4638-8263-cf9883c7cdae"
}
---

# Rule distribution

## Responsibility

Keep Codex and Claude instructions equivalent while preserving host-local settings and ensuring adopters explicitly select a supported standard.

## Design

Managed skill files and marked entry/agent blocks are synchronized. Commands point to their owning skill rather than duplicate policy. [Rule synchronization](rule-sync.md) describes the version guard. Adopters are upgraded sequentially; applying rules to an old profile must fail before any write.

Use scripts/sync-harness-rules.mjs with an explicit repository list. WorkflowX, agentX and JanusX now pass local managed parity and repeat-apply checks.

[Readiness review](../../../docs/reviews/workflowx-v2.md) findings are repaired and source regressions pass. Teammate files now use managed blocks; unmarked existing files require a merge and fail synchronization without being overwritten. Source rules and downstream integration pass independent local acceptance; exact revisions, historical evidence qualifications and the separate release/push boundary are recorded in the [agentX then JanusX adoption Task](tasks/sync-adopters.md).

[README demonstration refresh](requirements/readme-demo.md) is required before final release after integration stabilizes.

Tool-only clients use the `list` argument to discover the same portable resource names as clients supporting MCP resources. Literal Codex and Claude skill paths from the entry documents also resolve to their packaged originals. The connection instructions preserve existing project rules and host permissions and require an explicit capability check for delegated work.

Public plugin metadata and installation guidance use https://github.com/TreeX-xx/WorkFlowX . The account migration preserves Git history, plugin names, standard identity and original license attribution. Source configuration alone does not prove the new repository has been uploaded or the plugin installed.

The standalone stdio MCP embeds the managed entry points, agent role contracts, tracked skills and pinned standard at build time. The five project tools list, read, load context, initialize and transactionally write original harness-note/2 documents. They use the same MIT-licensed, version-pinned Note implementation as Janus through local npm archives; the distributed executable runs independently. Context identifies absent sources and reports the offset and hash for continuing a partial read. Updates and deletions require the exact source version read on the same connection. Initialization requires returning a preview token. Reads bind to client roots, an explicit project root or the launch directory when the client has no roots capability. Host read-only mode removes mutations, and a Worker cannot edit Task documents. Changing the standard requires updating both its manifest and the runtime profile. [Standalone round-trip checks](../../../mcp/test.mjs)

Clients receive the default engineering route during initialization and can read its rules and templates through `workflowx_read` or the resource API. A tag matching the MCP package version publishes the executable, its compressed archive and release metadata containing the source commit and archive SHA-256. The build pins a portable gzip implementation and clears the archive timestamp so macOS and Linux produce the same release bytes. JanusX consumes the compressed artifact under its own plugin version. [Build](../../../mcp/build.mjs) · [Release](../../../.github/workflows/release-mcp.yml)
