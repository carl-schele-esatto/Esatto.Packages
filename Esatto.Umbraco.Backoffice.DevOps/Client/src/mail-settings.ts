// The Mail server form's rules, apart from the element: what the form holds, how it follows the security choice, what is sent, and when it
// can be saved. The values are the server's (MailSecurity in src/MailSettingsEntity.cs); a test compares the two. Pure; no Umbraco imports.

/** How the connection to the mail server is secured, the recommended one first. Server values; `None` is not encrypted. */
export const MAIL_SECURITIES = ['StartTls', 'SslOnConnect', 'None'] as const;

export type MailSecurityValue = (typeof MAIL_SECURITIES)[number];

/** The port each choice usually goes with. */
export const DEFAULT_PORT: Record<MailSecurityValue, number> = { StartTls: 587, SslOnConnect: 465, None: 25 };

/** What the server says about the mail server (MailSettingsView). The password is never in it: `hasPassword` says whether one is saved and can be read. */
export interface MailSettings {
  /** True when this server is the one in use; false when the site's own mail settings are (the rest is then what a new form starts with). */
  saved: boolean;
  host: string;
  port: number;
  security: string;
  username: string;
  hasPassword: boolean;
  fromAddress: string;
  fromName: string;
}

/** What is sent (SaveMailSettingsRequest). A `null` password means "keep the saved one". */
export interface SaveMailSettings {
  host: string;
  port: number;
  security: string;
  username: string;
  password: string | null;
  fromAddress: string;
  fromName: string;
}

/** What the form holds: all text, as typed. */
export interface MailForm {
  host: string;
  port: string;
  security: string;
  username: string;
  password: string;
  fromAddress: string;
  fromName: string;
}

export const securityTextKey = (security: string): string => `esattoDevOps_mailSecurity_${security}`;

const isSecurity = (value: string): value is MailSecurityValue => (MAIL_SECURITIES as readonly string[]).includes(value);

/** The form as it starts: what the server says, the port as text, the password box empty. */
export function formFrom(settings: MailSettings): MailForm {
  return {
    host: settings.host,
    port: String(settings.port),
    security: settings.security,
    username: settings.username,
    password: '',
    fromAddress: settings.fromAddress,
    fromName: settings.fromName,
  };
}

/** The port as a number when it is a whole number from 1 to 65535, otherwise null. */
export function parsePort(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,5}$/.test(trimmed)) return null;
  const port = Number(trimmed);
  return port >= 1 && port <= 65535 ? port : null;
}

/**
 * A new security choice. The port follows it (587 ↔ 465 ↔ 25) while it is empty or still holds the usual port of the choice that was
 * there; a port that was typed by hand is the person's and stays.
 */
export function changeSecurity(form: MailForm, security: string): MailForm {
  const before = isSecurity(form.security) ? String(DEFAULT_PORT[form.security]) : undefined;
  const follows = form.port.trim() === '' || form.port.trim() === before;
  return { ...form, security, port: follows && isSecurity(security) ? String(DEFAULT_PORT[security]) : form.port };
}

/** The request for the form. Only the password is sent as typed; an empty box is `null`, which keeps the saved one. */
export function requestFrom(form: MailForm): SaveMailSettings {
  return {
    host: form.host.trim(),
    port: parsePort(form.port) ?? 0,
    security: form.security,
    username: form.username.trim(),
    password: form.password === '' ? null : form.password,
    fromAddress: form.fromAddress.trim(),
    fromName: form.fromName.trim(),
  };
}

/** A user name needs a password: one typed, or one already saved. */
export const needsPassword = (form: MailForm, saved: MailSettings): boolean =>
  form.username.trim() !== '' && form.password === '' && !saved.hasPassword;

/** What the server would refuse for sure is not sent: a server, a port, a sender address, and the password a user name needs. */
export const canSave = (form: MailForm, saved: MailSettings): boolean =>
  form.host.trim() !== '' && parsePort(form.port) !== null && form.fromAddress.trim() !== '' && !needsPassword(form, saved);

/** Whether the form differs from what the server says (a typed password counts; spaces around the text do not). */
export function isDirty(form: MailForm, saved: MailSettings): boolean {
  const start = formFrom(saved);
  return (
    form.password !== '' ||
    form.host.trim() !== start.host ||
    form.port.trim() !== start.port ||
    form.security !== start.security ||
    form.username.trim() !== start.username ||
    form.fromAddress.trim() !== start.fromAddress ||
    form.fromName.trim() !== start.fromName
  );
}

/** A server is saved with a user name, but its password cannot be read any more (the site's data protection keys changed): it has to be entered again. */
export const passwordIsUnreadable = (saved: MailSettings): boolean => saved.saved && saved.username !== '' && !saved.hasPassword;
