# Changelog

All notable changes to this extension are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] — 2026-07-27

### Added

- `Solution Snapshot: Open as Markdown Document` — generates the snapshot and opens it
  in a new editor tab.
- `Solution Snapshot: Copy Markdown to Clipboard` — same report, straight to the clipboard.
- Scanning of `.sln` and `.slnx` solutions, `.csproj` / `.fsproj` / `.vbproj` projects.
- Target frameworks, output type, SDK and selected MSBuild properties per project.
- NuGet package inventory, including versions resolved through Central Package
  Management (`Directory.Packages.props`).
- Detection of packages referenced with conflicting versions across projects.
- Project reference graph.
- Settings: `exclude`, `includeProperties`, `maxProjects`.
