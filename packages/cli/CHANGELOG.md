# Changelog

## [Unreleased]

## [0.13.3] - 2026-12-03

### Fixed

* Parse JSON values for flags that accept an object or any type, such as `--args`
  and `--payload` (#47).

### Changed

* Update the pinned `@hypothesi/tauri-mcp-server` dependency to `0.13.3`.
* Remove `webview_get_styles` from the CLI skill.

## [0.13.2] - 2026-10-22

### Changed

* Update the pinned `@hypothesi/tauri-mcp-server` dependency to `0.13.2`.

## [0.13.1] - 2026-10-09

### Changed

* Update the pinned `@hypothesi/tauri-mcp-server` dependency to `0.13.1`.

## [0.13.0] - 2026-08-28

### Changed
- Update the bundled `@hypothesi/tauri-mcp-server` dependency to `0.13.0`.

### Fixed
- Allow `--raw` tool arguments without duplicating required fields as separate CLI flags.

## [0.12.0] - 2026-07-05

### Changed
- Update the bundled `@hypothesi/tauri-mcp-server` dependency to `0.12.0`.
- Update Intent skill checks to use the current `intent list` command.

## [0.11.2] - 2026-05-19

_No changes to this package._

## [0.11.1] - 2026-04-25

_No changes to this package._

## [0.11.0] - 2026-04-07

### Changed
- Align marketplace.json with claude-code best practices

## [0.10.0] - 2026-03-16

- Add Claude Code Plugin packaging for CLI installation
- Add Gemini CLI extension metadata for AI-agent discovery
- Add Agent Skills packaging and docs via TanStack Intent

## [0.9.0] - 2026-03-10

- Initial release of `@hypothesi/tauri-mcp-cli`
- Add a direct terminal CLI for the Tauri MCP server using MCPorter keep-alive runtime support
