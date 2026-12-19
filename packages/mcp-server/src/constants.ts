import { PLUGIN_VERSION_CARGO } from './version.js';

export const SETUP_INSTRUCTIONS = `Help me set up or update the MCP Bridge plugin in my Tauri project.

## IMPORTANT: Do Not Act Without Permission

**You must NOT make any changes to files without my explicit approval.**

1. First, examine my project to understand its current state
2. Then, present a clear summary of what changes are needed
3. Wait for my approval before making ANY modifications
4. Only proceed with changes after I confirm

## Prerequisites Check

First, verify this is a Tauri v2 project:
- Look for \`src-tauri/\` directory and \`tauri.conf.json\`
- If this is NOT a Tauri project, stop and let me know this setup only applies to Tauri apps

## What to Check

Examine these files and report what needs to be added or updated:

### 1. Rust Plugin Dependency
Check \`src-tauri/Cargo.toml\` for \`tauri-plugin-mcp-bridge\`. If missing or outdated,
recommend the development-only optional feature setup so default release builds do not compile
the plugin or dependencies used only by it:
\`\`\`toml
[features]
mcp-bridge = ["dep:tauri-plugin-mcp-bridge"]

[dependencies]
tauri-plugin-mcp-bridge = { version = "${PLUGIN_VERSION_CARGO}", optional = true }
\`\`\`
(If the project already uses an unconditional \`[dependencies]\` entry, keep it only if the user prefers that setup.)

### 2. Plugin Registration
Check \`src-tauri/src/lib.rs\` or \`src-tauri/src/main.rs\` for plugin registration. With the optional feature setup, use:
\`\`\`rust
let builder = tauri::Builder::default();

#[cfg(all(debug_assertions, feature = "mcp-bridge"))]
let builder = builder.plugin(
    tauri_plugin_mcp_bridge::Builder::new()
        // Recommended for desktop dev; omit or set "0.0.0.0" for remote devices.
        .bind_address("127.0.0.1")
        // Grants mcp-bridge:default dynamically so capabilities/default.json stays clean.
        .grant_default_capability(["main"])
        .build(),
);
\`\`\`
Replace \`["main"]\` with the app's target window label(s), or use a Tauri glob like \`["*"]\` for multi-window or dynamic windows.
The generated capability applies only to origins Tauri classifies as local (including the configured \`devUrl\`);
additional remote origins require calling \`app.add_capability(...)\` directly.

### 3. Global Tauri Setting
Check \`src-tauri/tauri.conf.json\` for \`withGlobalTauri: true\` under the \`app\` section.
Without it, \`ipc_monitor\` cannot capture IPC calls. The other tools do not need it.
To keep it out of production builds, put \`{ "app": { "withGlobalTauri": true } }\` in a dev-only config file
(e.g., \`src-tauri/tauri.mcp.conf.json\`) and pass \`--config src-tauri/tauri.mcp.conf.json\` when running dev.

### 4. Plugin Permissions
If using \`.grant_default_capability([...])\` above, **do not** add \`"mcp-bridge:default"\` to \`src-tauri/capabilities/default.json\`
(doing so breaks \`tauri-build\` when the optional \`mcp-bridge\` feature is disabled).
Only add \`"mcp-bridge:default"\` to \`src-tauri/capabilities/default.json\` when using an unconditional dependency
without \`.grant_default_capability([...])\`.

## Your Response Format

After examining the project, respond with:

1. **Current State**: What's already configured correctly
2. **Changes Needed**: A numbered list of specific changes required
3. **Ask for Permission**: "May I proceed with these changes?"

Only after I say yes should you make any modifications.

## After Setup

Once changes are approved and made:
1. Run the Tauri app in development mode
   (\`cargo tauri dev --features mcp-bridge\`, or \`cargo tauri dev\` if not using an optional feature)
2. Use \`driver_session\` with action "start" to connect
3. Use \`driver_session\` with action "status" to verify

## Notes

- When the \`mcp-bridge\` feature is disabled, Cargo does not compile the plugin or dependencies used only by it
- The WebSocket server binds to \`0.0.0.0:9223\` by default;
  for localhost-only desktop access, use \`Builder::new().bind_address("127.0.0.1")\`
- Under the default release profile, \`#[cfg(all(debug_assertions, feature = "mcp-bridge"))]\`
  prevents registering the bridge even if a release build is run with \`--all-features\`
- If \`build.removeUnusedCommands\` is enabled, Tauri's build-time pruning does not account for dynamic capabilities`;
