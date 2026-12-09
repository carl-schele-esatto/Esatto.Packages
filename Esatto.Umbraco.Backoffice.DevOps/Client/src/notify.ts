// One place for the notifications the DevOps elements show (a toast in the corner of the backoffice).

import type { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification';
import { DevOpsApiError } from './api.js';

export async function notify(host: UmbLitElement, color: 'danger' | 'positive', message: string): Promise<void> {
  const notifications = await host.getContext(UMB_NOTIFICATION_CONTEXT);
  notifications?.peek(color, { data: { headline: host.localize.term('esattoDevOps_errorHeadline'), message } });
}

/** The server's own sentence when it sent one (a 400 does); the generic one otherwise. */
export function describeError(generic: string, error: unknown): string {
  return error instanceof DevOpsApiError && error.code ? `${generic} ${error.message}` : generic;
}

/** True for "not found": the ticket, column or comment is gone (the backoffice client keeps only the status for a 404). */
export const isGone = (error: unknown): boolean => error instanceof DevOpsApiError && error.status === 404;
