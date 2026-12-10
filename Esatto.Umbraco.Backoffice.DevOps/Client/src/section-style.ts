// The look of the Board, as pieces the other views of the section share (TicTac, Notifications), so the three read as one product:
//   - the page: the same soft wash of Umbraco's selection colour that fades into the background, and the same spacing;
//   - the header band (`.hero`): the Board's toolbar, with an icon, a title and a sentence about the tab, and its status on the right;
//   - the panel (`.panel`): a column of the Board, with its accent colour, its dot, its name and a count;
//   - the item (`.item`): a card of the Board, with the accent as an edge on the left;
//   - the chip (`.chip`, `.pill`): the small rounded labels of a card.
// The colours come from the theme (light and dark) and from `--accent`, set per panel and per item.

import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit';

/** `hsl()` of a hue, as the colour of an item's edge: the state colours of the log rows. */
export const hueAccent = (hue: number | null): string => (hue === null ? 'var(--uui-color-border-emphasis)' : `hsl(${hue} 70% 48%)`);

/** The top of a panel, as the top of a column of the Board: a dot in the panel's colour, its name and, when there is one, a count. */
export const panelHeader = (name: string, count?: number, countTitle?: string) =>
  html`<div class="panel-header">
    <span class="panel-dot" aria-hidden="true"></span>
    <h3 class="panel-name">${name}</h3>
    ${count === undefined ? nothing : html`<span class="panel-count" title=${countTitle ?? nothing}>${count}</span>`}
  </div>`;

export const sectionStyles = css`
  :host {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    overflow: auto;
    padding: var(--uui-size-layout-1);
    gap: var(--uui-size-space-5);
    /* a soft wash of Umbraco's own selection colour at the top fades into the page background, as on the Board */
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--uui-color-selected) 7%, var(--uui-color-background)) 0,
      var(--uui-color-background) 320px
    );
  }

  /* ---- the header band: the Board's toolbar ---- */
  .hero {
    --accent: #4f7cff;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--uui-size-space-3) var(--uui-size-space-5);
    padding: var(--uui-size-space-4) var(--uui-size-space-5);
    background: var(--uui-color-surface);
    border: 1px solid var(--uui-color-border);
    border-radius: 12px;
    box-shadow:
      0 1px 2px rgb(16 24 40 / 5%),
      0 2px 8px rgb(16 24 40 / 4%);
  }

  .hero-icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 12px;
    color: #fff;
    font-size: 20px;
    background: linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 60%, #8b5cf6));
    box-shadow: 0 4px 10px color-mix(in srgb, var(--accent) 35%, transparent);
  }

  .hero-text {
    flex: 1 1 280px;
    min-width: 0;
  }

  .hero-title {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--uui-color-text);
  }

  .hero-intro {
    margin: 2px 0 0;
    max-width: 80ch;
    color: var(--uui-color-text-alt);
    line-height: 1.45;
  }

  .hero-aside {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--uui-size-space-3);
  }

  /* ---- a panel: a column of the Board ---- */
  .panel {
    --accent: #4f7cff;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-width: 0;
    padding: var(--uui-size-space-4) var(--uui-size-space-5) var(--uui-size-space-5);
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--accent) 12%, var(--uui-color-surface-alt)) 0,
      color-mix(in srgb, var(--accent) 5%, var(--uui-color-surface-alt)) 140px
    );
    border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--uui-color-border));
    border-top: 4px solid var(--accent);
    border-radius: 12px;
    box-shadow: 0 1px 2px rgb(16 24 40 / 4%);
  }

  .panel-header {
    display: flex;
    gap: var(--uui-size-space-3);
    align-items: center;
    margin-bottom: var(--uui-size-space-4);
    padding: 0 var(--uui-size-space-1);
  }

  .panel-dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent);
  }

  .panel-name {
    margin: 0;
    min-width: 0;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: -0.005em;
    color: var(--uui-color-text);
  }

  .panel-count {
    margin-left: auto;
    flex: none;
    min-width: 22px;
    padding: 1px 8px;
    box-sizing: border-box;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    color: color-mix(in srgb, var(--accent) 70%, var(--uui-color-text));
    font-size: 12px;
    font-weight: 700;
    line-height: 1.6;
    text-align: center;
  }

  /* the items of a panel side by side while there is room, one under the other when there is not */
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
    gap: var(--uui-size-space-4);
    align-items: stretch;
  }

  /* ---- an item: a card of the Board ---- */
  .item {
    --accent: var(--uui-color-border-emphasis);
    position: relative;
    display: block;
    box-sizing: border-box;
    min-width: 0;
    overflow: hidden;
    padding: var(--uui-size-space-4) var(--uui-size-space-4) var(--uui-size-space-4) calc(var(--uui-size-space-4) + 4px);
    background: var(--uui-color-surface);
    border: 1px solid var(--uui-color-border);
    border-radius: 10px;
    box-shadow:
      0 1px 2px rgb(16 24 40 / 6%),
      0 1px 3px rgb(16 24 40 / 8%);
    transition:
      box-shadow 0.15s ease,
      border-color 0.15s ease;
  }

  .item::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 4px;
    background: var(--accent);
  }

  .item:hover {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--uui-color-border));
    box-shadow:
      0 6px 16px rgb(16 24 40 / 10%),
      0 2px 4px rgb(16 24 40 / 6%);
  }

  @media (prefers-reduced-motion: reduce) {
    .item {
      transition: none;
    }
  }

  .item-title {
    font-weight: 600;
    line-height: 1.35;
    color: var(--uui-color-text);
  }

  .item-description {
    margin: 2px 0 0;
    font-size: var(--uui-type-small-size);
    color: var(--uui-color-text-alt);
  }

  /* ---- the small labels ---- */
  .chip {
    display: inline-block;
    padding: 1px 10px;
    border-radius: 999px;
    border: 1px solid hsl(var(--h) 80% 50% / 35%);
    background: hsl(var(--h) 80% 50% / 14%);
    /* leans toward the theme's text colour (dark on the light theme, light on the dark one), so it reads on both */
    color: color-mix(in srgb, hsl(var(--h) 80% 48%) 45%, var(--uui-color-text));
    font-size: 11px;
    font-weight: 700;
    line-height: 1.6;
    white-space: nowrap;
  }

  .chip.plain {
    border-color: var(--uui-color-border-emphasis);
    background: var(--uui-color-surface-alt);
    color: var(--uui-color-text-alt);
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: var(--uui-size-space-2);
    padding: 3px 12px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--pill) 40%, transparent);
    background: color-mix(in srgb, var(--pill) 14%, var(--uui-color-surface));
    color: var(--uui-color-text);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }

  .pill::before {
    content: '';
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--pill);
  }

  .pill.ok {
    --pill: var(--uui-color-positive);
  }

  .pill.off {
    --pill: var(--uui-color-border-emphasis);
  }

  /* ---- a log: one item per row, the state on the right (below the text when there is no room) ---- */
  .log {
    display: flex;
    flex-direction: column;
    gap: var(--uui-size-space-3);
  }

  .log-item {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--uui-size-space-2) var(--uui-size-space-4);
  }

  .log-main {
    flex: 1 1 280px;
    min-width: 0;
  }

  .log-title {
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .log-meta {
    margin-top: 2px;
    font-size: var(--uui-type-small-size);
    color: var(--uui-color-text-alt);
    overflow-wrap: anywhere;
  }

  .log-side {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--uui-size-space-3);
    margin-left: auto;
  }

  .card-id {
    color: color-mix(in srgb, var(--accent) 70%, var(--uui-color-text-alt));
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    font-variant-numeric: tabular-nums;
  }

  .time {
    color: var(--uui-color-text-alt);
    font-size: var(--uui-type-small-size);
    white-space: nowrap;
  }

  .error-text {
    margin-top: var(--uui-size-space-2);
    color: var(--uui-color-danger-standalone);
    font-size: var(--uui-type-small-size);
    overflow-wrap: anywhere;
  }

  /* ---- loading, a failed load, and notes ---- */
  .state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--uui-size-space-4);
    padding: var(--uui-size-layout-2);
  }

  .muted {
    margin: 0;
    color: var(--uui-color-text-alt);
  }

  .warning {
    padding: var(--uui-size-space-3) var(--uui-size-space-4);
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--uui-color-warning) 55%, transparent);
    background: color-mix(in srgb, var(--uui-color-warning) 16%, var(--uui-color-surface));
    color: var(--uui-color-text);
  }

  .result {
    padding: var(--uui-size-space-2) var(--uui-size-space-3);
    border-radius: var(--uui-border-radius);
    border: 1px solid transparent;
    color: var(--uui-color-text);
    overflow-wrap: anywhere;
  }

  .result.ok {
    background: color-mix(in srgb, var(--uui-color-positive) 14%, var(--uui-color-surface));
    border-color: color-mix(in srgb, var(--uui-color-positive) 40%, transparent);
  }

  .result.bad {
    background: color-mix(in srgb, var(--uui-color-danger) 14%, var(--uui-color-surface));
    border-color: color-mix(in srgb, var(--uui-color-danger) 40%, transparent);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--uui-size-space-3);
  }

  /* a narrower window: the same page with less air around it */
  @media (max-width: 1100px) {
    :host {
      padding: var(--uui-size-space-5);
      gap: var(--uui-size-space-4);
    }

    .hero {
      padding: var(--uui-size-space-4);
    }

    .panel {
      padding: var(--uui-size-space-4);
    }
  }
`;
