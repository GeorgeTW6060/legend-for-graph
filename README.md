# Legend For Graph

Display a minimal, interactive color legend for Obsidian's Graph View and Local Graph with custom labels, hover previews, click-to-highlight filtering, and concentric rings for multi-group nodes.

## Features

- **Mirrors your color groups automatically:** Reads your existing **Graph View → Groups** rules with no separate setup required.
- **Custom display labels:** Click the pencil icon on hover (or right-click any row) to rename a query to a readable label. Press `Enter` to save, `Escape` to cancel, or submit an empty label to revert to the original query.
- **Hover previews and click-to-lock filtering:** Hover over a legend row to preview matching nodes, or click one or more rows to lock and combine highlights. Hover previews stack with any locked groups so your selected filters stay visible while you explore.
- **Synced node hover:** Hovering a node in the graph highlights its matching group row(s) in the legend.
- **Concentric rings for multi-group nodes:** Nodes that match more than one color group render nested rings inside the standard node radius and scale smoothly with graph zoom. Hovering or filtering a group glows only the matching ring or center dot.
- **Clean sidebar handling:** Dimming stays behind the Graph Controls sidebar so toggles and group inputs remain bright, and legends positioned on the right automatically shift clear of the open panel (and tuck back into the corner when collapsed).

## Usage

1. Configure color groups as usual in **Graph View → Groups**.
2. Open Graph View or Local Graph—the legend appears automatically in your chosen corner (bottom-left by default).
3. Hover a row to preview matching notes, click rows to lock and combine filters, and right-click or use the pencil icon to rename labels.

## Supported Query Syntax

Legend matching supports standard Graph View group queries:

| Syntax | Example | Matches |
| --- | --- | --- |
| Tag | `tag:#research` | Inline tags, nested tags (`#research/topic`), and frontmatter `tags` / `tag` |
| Folder / path | `path:Projects` | Notes whose vault path contains `Projects` |
| Filename | `file:Summary` | Notes whose filename contains `Summary` |
| Frontmatter property | `[status:active]` | Frontmatter key/value pairs (strings or lists) |
| Negation | `-path:Archive` | Excludes notes matching the term |
| Boolean logic | `tag:#idea OR tag:#draft` | Matches either branch (space-separated terms act as `AND`) |
| Quoted / plain text | `"Meeting Notes"` | Substring match against the file path |

## Settings

Customize the plugin under **Settings → Legend For Graph**.

### Appearance

- **Legend position:** Choose **Bottom left** (default), **Bottom right**, **Top left**, or **Top right**.
- **Concentric rings for multi-group nodes:** Toggle nested rings on or off (default: on).
- **Ring gap:** Adjust spacing between rings from `0` (touching rings) to `0.35` (default: `0.14`).
- **Dim strength:** Control how strongly unrelated nodes fade when filtering, from `0.3` to `0.9` (default: `0.72`).
- **Glow intensity:** Adjust highlight glow strength from `0` (no glow) to `2.5` (default: `1.6`).

### Behavior

- **Hover preview:** Toggle preview highlighting when hovering over legend rows (default: on).
- **Show rename icon on hover:** Show or hide the pencil button on hover; right-clicking a row still opens rename (default: on).
- **Reset custom labels:** Clear all saved renames and restore the original query strings.

## Installation

### From Community Plugins

1. Open **Settings → Community plugins → Browse**.
2. Search for **Legend For Graph**.
3. Click **Install**, then **Enable**.

Works on both Desktop and Mobile.

### Manual Installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release.
2. Copy them into `<your-vault>/.obsidian/plugins/legend-for-graph/`.
3. Reload Obsidian and enable **Legend For Graph** under **Settings → Community plugins**.

## Data Storage

Custom labels and plugin preferences are stored locally inside `.obsidian/plugins/legend-for-graph/data.json`. No data leaves your vault.

## License

MIT