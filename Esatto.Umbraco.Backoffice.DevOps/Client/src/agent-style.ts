// The look of a delivery state, shared by the card and the ticket panel so the two cannot drift: a dot and the state in words (never colour
// alone). The tone is one of agent.ts's StateTone: the one that asks the client to look is warm, a change that is live is green, a failed one red.

import { css } from '@umbraco-cms/backoffice/external/lit';

export const deliveryPillStyles = css`
  .delivery-pill {
    --h: 215;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 1px 9px 1px 7px;
    border: 1px solid hsl(var(--h) 80% 50% / 30%);
    border-radius: 999px;
    background: hsl(var(--h) 80% 50% / 12%);
    color: color-mix(in srgb, hsl(var(--h) 80% 48%) 45%, var(--uui-color-text));
    font-size: 11px;
    font-weight: 600;
    line-height: 1.6;
  }

  .delivery-pill .dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: hsl(var(--h) 80% 50%);
  }

  .delivery-pill.quiet {
    border-color: var(--uui-color-border-emphasis);
    background: var(--uui-color-surface-alt);
    color: var(--uui-color-text-alt);
  }

  .delivery-pill.quiet .dot {
    background: var(--uui-color-border-emphasis);
  }

  .delivery-pill.attention {
    --h: 32;
  }

  .delivery-pill.good {
    --h: 150;
  }

  .delivery-pill.bad {
    --h: 2;
  }
`;
