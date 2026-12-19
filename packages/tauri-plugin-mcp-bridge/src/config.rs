//! Configuration for the MCP Bridge plugin.
//!
//! This module provides configuration options for customizing the plugin behavior,
//! including the WebSocket server bind address.

/// Configuration for the MCP Bridge plugin.
///
/// For dynamic runtime capability registration (used with `optional = true`
/// setups), use [`Builder::grant_default_capability`] instead of adding
/// `"mcp-bridge:default"` to static capability files.
#[derive(Clone, Debug)]
pub struct Config {
    /// The address to bind the WebSocket server to.
    /// Default: "0.0.0.0" (all interfaces, for remote device support)
    /// Use "127.0.0.1" for localhost-only access.
    pub bind_address: String,
    /// The base port for the WebSocket server.
    /// Default: 9223. The plugin will scan up to 100 ports from this base.
    pub base_port: u16,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            bind_address: "0.0.0.0".to_string(),
            base_port: 9223,
        }
    }
}

impl Config {
    /// Creates a new configuration with the specified bind address.
    pub fn new(bind_address: &str) -> Self {
        Self {
            bind_address: bind_address.to_string(),
            base_port: 9223,
        }
    }

    /// Creates a configuration that binds to localhost only.
    pub fn localhost_only() -> Self {
        Self {
            bind_address: "127.0.0.1".to_string(),
            base_port: 9223,
        }
    }
}

/// Builder for creating a configured MCP Bridge plugin.
///
/// # Examples
///
/// ```rust,ignore
/// use tauri_plugin_mcp_bridge::Builder;
///
/// // Default: binds to 0.0.0.0 (all interfaces)
/// let plugin: tauri::plugin::TauriPlugin<tauri::Wry> = Builder::new().build();
///
/// // Localhost only:
/// let plugin: tauri::plugin::TauriPlugin<tauri::Wry> = Builder::new()
///     .bind_address("127.0.0.1")
///     .build();
/// ```
pub struct Builder {
    config: Config,
    pub(crate) capability_windows: Vec<String>,
}

impl Default for Builder {
    fn default() -> Self {
        Self::new()
    }
}

impl Builder {
    /// Creates a new builder with default configuration.
    pub fn new() -> Self {
        Self {
            config: Config::default(),
            capability_windows: Vec::new(),
        }
    }

    /// Sets the bind address for the WebSocket server.
    ///
    /// # Arguments
    ///
    /// * `addr` - The address to bind to (e.g., "0.0.0.0" or "127.0.0.1")
    ///
    /// # Examples
    ///
    /// ```rust
    /// use tauri_plugin_mcp_bridge::Builder;
    ///
    /// let builder = Builder::new().bind_address("127.0.0.1");
    /// ```
    pub fn bind_address(mut self, addr: &str) -> Self {
        self.config.bind_address = addr.to_string();
        self
    }

    /// Sets the base port for the WebSocket server.
    ///
    /// The plugin will scan up to 100 ports starting from this base port.
    ///
    /// # Arguments
    ///
    /// * `port` - The base port number (e.g., 9223)
    ///
    /// # Examples
    ///
    /// ```rust
    /// use tauri_plugin_mcp_bridge::Builder;
    ///
    /// let builder = Builder::new().base_port(9323);
    /// ```
    pub fn base_port(mut self, port: u16) -> Self {
        self.config.base_port = port;
        self
    }

    /// Grants the `mcp-bridge:default` capability to the specified window labels
    /// dynamically during plugin setup.
    ///
    /// This lets projects keep `tauri-plugin-mcp-bridge` behind an optional Cargo
    /// feature without adding `"mcp-bridge:default"` to static
    /// `src-tauri/capabilities/default.json`, avoiding `tauri-build` errors when
    /// the feature is disabled and keeping debug permissions out of production
    /// capability files.
    ///
    /// Empty or whitespace-only labels and duplicate entries are ignored while
    /// preserving order; non-blank labels are kept as provided. Calling this
    /// method replaces any previously configured window list (matching
    /// [`Self::bind_address`] and [`Self::base_port`]).
    ///
    /// Window labels follow Tauri's glob matching rules, so you can pass multiple
    /// labels (e.g., `["main", "settings"]`) or a wildcard such as `["*"]` for
    /// multi-window or dynamically created windows. Invalid glob patterns will
    /// panic inside Tauri's `add_capability` during plugin setup.
    ///
    /// The generated capability applies only to origins Tauri classifies as
    /// local (including the configured `devUrl`). Additional remote origins
    /// require calling `app.add_capability(...)` directly with a custom
    /// `CapabilityBuilder`.
    ///
    /// If your project enables `build.removeUnusedCommands`, note that Tauri's
    /// build-time command pruning does not account for dynamically registered
    /// capabilities.
    ///
    /// # Arguments
    ///
    /// * `windows` - Window labels or glob patterns to grant `mcp-bridge:default` to
    ///
    /// # Examples
    ///
    /// ```rust
    /// use tauri_plugin_mcp_bridge::Builder;
    ///
    /// let builder = Builder::new()
    ///     .bind_address("127.0.0.1")
    ///     .grant_default_capability(["main"]);
    /// ```
    pub fn grant_default_capability<I, S>(mut self, windows: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        let mut unique = Vec::new();
        for window in windows {
            let label = window.into();
            if !label.trim().is_empty() && !unique.contains(&label) {
                unique.push(label);
            }
        }
        self.capability_windows = unique;
        self
    }

    /// Builds the plugin with the configured options.
    pub fn build<R: tauri::Runtime>(self) -> tauri::plugin::TauriPlugin<R> {
        crate::init_with_options(self.config, self.capability_windows)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builder_defaults_to_no_dynamic_capabilities() {
        let builder = Builder::new();
        assert!(builder.capability_windows.is_empty());
    }

    #[test]
    fn grant_default_capability_deduplicates_and_filters_blank() {
        let builder =
            Builder::new().grant_default_capability(["main", "", "   ", "settings", "main"]);
        assert_eq!(builder.capability_windows, vec!["main", "settings"]);
    }

    #[test]
    fn grant_default_capability_replaces_previous_windows() {
        let builder = Builder::new()
            .grant_default_capability(["main"])
            .grant_default_capability(["overlay"]);
        assert_eq!(builder.capability_windows, vec!["overlay"]);
    }
}
