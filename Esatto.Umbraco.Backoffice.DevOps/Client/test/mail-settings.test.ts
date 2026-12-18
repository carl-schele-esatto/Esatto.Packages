import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/lang/en';
import {
  DEFAULT_PORT,
  MAIL_SECURITIES,
  canSave,
  changeSecurity,
  formFrom,
  isDirty,
  needsPassword,
  parsePort,
  passwordIsUnreadable,
  requestFrom,
  securityTextKey,
} from '../src/mail-settings';
import type { MailSettings } from '../src/mail-settings';

// The server's values are the authority; the client's copy is checked against the C# source.
const source = readFileSync(new URL('../../src/MailSettingsEntity.cs', import.meta.url), 'utf8');
const serverSecurities = [...(/static class MailSecurity\s*\{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '').matchAll(/public const string (\w+) = "(\w+)";/g)].map((match) => match[2]);
const serverDefaultPort = Number(/DefaultPort = (\d+);/.exec(source)?.[1]);

const texts = en.esattoDevOps as Record<string, string>;
const textOf = (key: string): string | undefined => texts[key.replace('esattoDevOps_', '')];

const nothingSaved: MailSettings = { saved: false, host: '', port: 587, security: 'StartTls', username: '', hasPassword: false, fromAddress: '', fromName: '' };
const oneCom: MailSettings = {
  saved: true,
  host: 'send.one.com',
  port: 587,
  security: 'StartTls',
  username: 'devops@example.com',
  hasPassword: true,
  fromAddress: 'devops@example.com',
  fromName: 'Esatto DevOps',
};

describe('the form and the server agree', () => {
  it('knows the three ways of securing the connection the server knows (MailSecurity), the recommended one first', () => {
    expect(MAIL_SECURITIES).toEqual(['StartTls', 'SslOnConnect', 'None']);
    expect([...serverSecurities].sort()).toEqual([...MAIL_SECURITIES].sort());
  });

  it('has a usual port for each, and a text for each; the form starts on the server default (STARTTLS, 587)', () => {
    expect(DEFAULT_PORT).toEqual({ StartTls: 587, SslOnConnect: 465, None: 25 });
    expect(DEFAULT_PORT.StartTls).toBe(serverDefaultPort);
    for (const security of MAIL_SECURITIES) expect(textOf(securityTextKey(security)), security).toBeTruthy();
  });

  it('a form made from what the server says shows the port as text and no password', () => {
    expect(formFrom(oneCom)).toEqual({
      host: 'send.one.com',
      port: '587',
      security: 'StartTls',
      username: 'devops@example.com',
      password: '',
      fromAddress: 'devops@example.com',
      fromName: 'Esatto DevOps',
    });
  });
});

describe('the port follows the security choice only while it still holds the usual port of the previous choice', () => {
  const form = formFrom(nothingSaved);

  it('587 becomes 465 when SSL/TLS is chosen, and back', () => {
    const ssl = changeSecurity(form, 'SslOnConnect');
    expect(ssl).toMatchObject({ security: 'SslOnConnect', port: '465' });
    expect(changeSecurity(ssl, 'StartTls')).toMatchObject({ security: 'StartTls', port: '587' });
  });

  it('a port that was typed by hand stays', () => {
    expect(changeSecurity({ ...form, port: '2525' }, 'SslOnConnect')).toMatchObject({ security: 'SslOnConnect', port: '2525' });
  });

  it('an empty port is filled in with the usual one', () => {
    expect(changeSecurity({ ...form, port: '' }, 'None')).toMatchObject({ security: 'None', port: '25' });
  });
});

describe('parsePort', () => {
  it.each([
    ['587', 587],
    [' 465 ', 465],
    ['1', 1],
    ['65535', 65535],
  ])('%j is %i', (text, port) => expect(parsePort(text)).toBe(port));

  it.each(['', ' ', '0', '65536', '-1', '58.7', '5e2', 'abc', '587a', '+587'])('%j is not a port', (text) => expect(parsePort(text)).toBeNull());
});

describe('the request', () => {
  it('sends no password when the box is empty, so the server keeps the saved one', () => {
    expect(requestFrom(formFrom(oneCom))).toEqual({
      host: 'send.one.com',
      port: 587,
      security: 'StartTls',
      username: 'devops@example.com',
      password: null,
      fromAddress: 'devops@example.com',
      fromName: 'Esatto DevOps',
    });
  });

  it('sends the password exactly as typed (spaces and all) and the rest trimmed', () => {
    const request = requestFrom({ ...formFrom(oneCom), host: ' send.one.com ', password: ' pw 1 ', fromName: '  Esatto  ' });

    expect(request.password).toBe(' pw 1 ');
    expect(request.host).toBe('send.one.com');
    expect(request.fromName).toBe('Esatto');
  });
});

describe('canSave', () => {
  const filled = formFrom(oneCom);

  it('needs a server, a port and a sender address', () => {
    expect(canSave(filled, oneCom)).toBe(true);
    expect(canSave({ ...filled, host: ' ' }, oneCom)).toBe(false);
    expect(canSave({ ...filled, port: '70000' }, oneCom)).toBe(false);
    expect(canSave({ ...filled, fromAddress: '' }, oneCom)).toBe(false);
  });

  it('needs a password with a user name, unless one is saved already', () => {
    const fresh = { ...formFrom(nothingSaved), host: 'send.one.com', username: 'devops@example.com', fromAddress: 'devops@example.com' };

    expect(canSave(fresh, nothingSaved)).toBe(false);
    expect(needsPassword(fresh, nothingSaved)).toBe(true);
    expect(canSave({ ...fresh, password: 'pw' }, nothingSaved)).toBe(true);
    expect(canSave(fresh, oneCom)).toBe(true);
    expect(needsPassword(fresh, oneCom)).toBe(false);
  });

  it('needs no password when there is no user name', () => {
    const relay = { ...formFrom(nothingSaved), host: 'relay.internal', port: '25', security: 'None', fromAddress: 'devops@example.com' };

    expect(canSave(relay, nothingSaved)).toBe(true);
    expect(needsPassword(relay, nothingSaved)).toBe(false);
  });
});

describe('isDirty', () => {
  it('is false for the form as it came, true after any change, and true for a typed password', () => {
    expect(isDirty(formFrom(oneCom), oneCom)).toBe(false);
    expect(isDirty({ ...formFrom(oneCom), port: '465' }, oneCom)).toBe(true);
    expect(isDirty({ ...formFrom(oneCom), password: 'new' }, oneCom)).toBe(true);
    expect(isDirty(formFrom(nothingSaved), nothingSaved)).toBe(false);
  });

  it('does not count a change that is only spaces around the text', () => {
    expect(isDirty({ ...formFrom(oneCom), host: ' send.one.com ' }, oneCom)).toBe(false);
  });
});

describe('a saved password that can no longer be read', () => {
  it('is a saved server with a user name and no readable password', () => {
    expect(passwordIsUnreadable({ ...oneCom, hasPassword: false })).toBe(true);
    expect(passwordIsUnreadable(oneCom)).toBe(false);
    expect(passwordIsUnreadable(nothingSaved)).toBe(false);
    expect(passwordIsUnreadable({ ...oneCom, username: '', hasPassword: false })).toBe(false);
  });
});
