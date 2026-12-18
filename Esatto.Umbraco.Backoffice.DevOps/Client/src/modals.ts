// The two modals the board opens. The tokens live here (not in the modal elements) so the board view can open them without
// importing the elements; the aliases must match the "modal" entries in public/umbraco-package.json.

import { UmbModalToken } from '@umbraco-cms/backoffice/modal';

export interface DevOpsTicketModalData {
  ticketId: number;
}

export interface DevOpsTicketModalValue {
  /** True when the ticket was changed or deleted, so the board must reload. */
  changed: boolean;
}

/** The ticket side panel (Task 12). Sidebar sizes are small 500px, medium 800px, large 1200px; large was too wide on a big screen. */
export const DEVOPS_TICKET_MODAL = new UmbModalToken<DevOpsTicketModalData, DevOpsTicketModalValue>('Esatto.DevOps.Modal.Ticket', {
  modal: { type: 'sidebar', size: 'medium' },
  value: { changed: false },
});

export interface DevOpsBoardSettingsModalData {
  columns: { id: number; name: string; cardCount: number }[];
}

export interface DevOpsBoardSettingsModalValue {
  /** True when the column list was saved, so the board must reload. */
  saved: boolean;
}

/** The column settings dialog (Task 13). */
export const DEVOPS_BOARD_SETTINGS_MODAL = new UmbModalToken<DevOpsBoardSettingsModalData, DevOpsBoardSettingsModalValue>(
  'Esatto.DevOps.Modal.BoardSettings',
  { modal: { type: 'dialog' }, value: { saved: false } },
);
