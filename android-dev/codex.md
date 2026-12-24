---
name: android-dev
description: Build, run, inspect, and lightly automate Android apps with the android-emulator MCP tools
model: claude-fable-5
tools: Bash
---

# Android Dev

Android development workflow for the desktop Android Emulator or a USB-connected device. Prefer the `android-emulator` MCP tools (`android_preflight`, `android_discover_project`, `android_build_and_run`, `android_screenshot`, etc.). The full skill workflow is in [SKILL.md](SKILL.md).

## MCP

Configure the bundled stdio server from `mcp.json.example` (replace `/absolute/path/to/ai-skills/android-dev/mcp/server.js` with the real absolute path) before using these tools:

- `android_preflight` — diagnostics for SDK, adb, emulator, AVDs, Java, Gradle, UI automation
- `android_discover_project` / `android_create_app`
- `android_build_app` / `android_build_and_run`
- `android_list_devices` / `android_list_avds` / `android_start_emulator` / `android_stop_emulator`
- `android_install_app` / `android_launch_app` / `android_terminate_app` / `android_open_url`
- `android_screenshot` / `android_logs`
- `android_ui_status` / `android_ui_describe` / `android_ui_resolve` / `android_ui_tap` / `android_ui_swipe` / `android_ui_type_text` / `android_ui_keyevent`

## Instructions

1. Call `android_preflight` first. If the environment is not ready, follow [INSTALL_ENVIRONMENT.md](INSTALL_ENVIRONMENT.md), then re-run `android_preflight`.
2. Discover the project with `android_discover_project`; create one with `android_create_app` only when none exists and the user wants a new app.
3. Build and launch with `android_build_and_run`, then verify visually with `android_screenshot`.
4. Use `android_logs` and the UI tools for runtime checks; call `android_ui_status` before UI automation.

Requirements: macOS or Windows (Linux unsupported in this version), Node.js ≥ 24, Android SDK tools (`adb`, emulator, AVD or ready USB device), and optionally Gradle on `PATH`. For details see [README.md](README.md).
