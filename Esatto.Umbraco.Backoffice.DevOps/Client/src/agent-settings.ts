// The Agent settings form's rules, apart from the element (Task 14). Pure; no Umbraco imports.

/** What the server says about the agent's settings (AgentSettingsView). The private key is never in it: `hasKey` says whether one is saved and can be read. */
export interface AgentSettings {
  /** True when these settings are the ones in use; false when the rest is what a new form starts with. */
  saved: boolean;
  repository: string;
  appId: number;
  installationId: number;
  hasKey: boolean;
  writerWorkflow: string;
  testRebuildWorkflow: string;
  testUrl: string;
  siteUrl: string;
  reviewMode: string;
  maxParallel: number;
  maxMinutes: number;
  maxUsd: number;
  rebuildBatchSeconds: number;
  /** One page path per line. */
  smokePages: string;
}

/** What is sent (SaveAgentSettingsRequest). A `null` private key means "keep the saved one". */
export interface SaveAgentSettings {
  repository: string;
  appId: number;
  installationId: number;
  privateKey: string | null;
  writerWorkflow: string;
  testRebuildWorkflow: string;
  testUrl: string;
  siteUrl: string;
  reviewMode: string;
  maxParallel: number;
  maxMinutes: number;
  maxUsd: number;
  rebuildBatchSeconds: number;
  smokePages: string;
}

// What the form holds, what is sent, and when it can be saved. The limits and patterns are the server's (AgentConstants, AgentSettingsService,
// AgentReviewMode); a test compares them with the C# source. The server checks again, and the private key itself (a real RSA key of 2048 bits
// or more) only it can check: the form only keeps out what is not even shaped like one.

/** The numbers the server accepts, each from `min` to `max` (AgentConstants). */
export const LIMITS = {
  maxParallel: { min: 1, max: 10 },
  maxMinutes: { min: 5, max: 240 },
  maxUsd: { min: 0.5, max: 100 },
  rebuildBatchSeconds: { min: 30, max: 1800 },
} as const;

/** How many pages the smoke check can look at, and how long a page path can be (AgentConstants). */
export const SMOKE_PAGES_MAX = 20;
export const SMOKE_PAGE_MAX_LENGTH = 200;

/** The longest private key the server takes in (AgentConstants.KeyMaxLength). */
export const KEY_MAX_LENGTH = 8000;

/** The longest address of a site (AgentConstants.UrlMaxLength). */
const URL_MAX_LENGTH = 500;

/** Who approves before a merge, the careful one first (the server's AgentReviewMode). */
export const REVIEW_MODES = ['AlwaysAsk', 'RiskyOnly'] as const;

/** A workflow is a bare file name in .github/workflows (AgentConstants.WorkflowFilePattern; the server's \z is $ here). */
export const WORKFLOW_PATTERN = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,90}\.yml$/;

// GitHub's own rules: an owner is letters, digits and hyphens (at most 39); a repository adds dots and underscores, and is not "." or "..".
const REPOSITORY_PATTERN = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

const PRIVATE_KEY_PATTERN = /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----[\s\S]+-----END (?:RSA |EC )?PRIVATE KEY-----/;

export const reviewModeTextKey = (mode: string): string => `esattoDevOps_agentSettingsMode_${mode}`;

/** What the form holds: all text, as typed. */
export interface AgentForm {
  repository: string;
  appId: string;
  installationId: string;
  privateKey: string;
  writerWorkflow: string;
  testRebuildWorkflow: string;
  testUrl: string;
  siteUrl: string;
  reviewMode: string;
  maxParallel: string;
  maxMinutes: string;
  maxUsd: string;
  rebuildBatchSeconds: string;
  smokePages: string;
}

/** The fields that can be wrong, in the order of the form; each has a text (agentSettingsProblem_<field>). */
export type AgentFormField = keyof AgentForm;

const idText = (id: number): string => (id > 0 ? String(id) : '');

/** The form as it starts: what the server says, numbers as text, the private key box empty. */
export function formFrom(settings: AgentSettings): AgentForm {
  return {
    repository: settings.repository,
    appId: idText(settings.appId),
    installationId: idText(settings.installationId),
    privateKey: '',
    writerWorkflow: settings.writerWorkflow,
    testRebuildWorkflow: settings.testRebuildWorkflow,
    testUrl: settings.testUrl,
    siteUrl: settings.siteUrl,
    reviewMode: settings.reviewMode,
    maxParallel: String(settings.maxParallel),
    maxMinutes: String(settings.maxMinutes),
    maxUsd: String(settings.maxUsd),
    rebuildBatchSeconds: String(settings.rebuildBatchSeconds),
    smokePages: settings.smokePages,
  };
}

/** A whole number written with digits only, or null. */
function wholeNumber(text: string): number | null {
  const trimmed = text.trim();
  return /^\d{1,15}$/.test(trimmed) ? Number(trimmed) : null;
}

/** A number written with digits and one decimal point or comma, or null. */
function decimalNumber(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  return /^\d{1,6}(\.\d{1,4})?$/.test(trimmed) ? Number(trimmed) : null;
}

const inRange = (value: number | null, range: { min: number; max: number }): boolean => value !== null && value >= range.min && value <= range.max;

/** The server's IsPlainHttpsAddress: https, a host, no user name, no query, no anchor, no spaces. */
function isPlainHttpsAddress(text: string): boolean {
  const url = text.trim();
  if (url.length === 0 || url.length > URL_MAX_LENGTH || /[\s\u0000-\u001f\u007f]/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname !== '' && parsed.username === '' && parsed.password === '' && parsed.search === '' && parsed.hash === '';
  } catch {
    return false;
  }
}

/** One page path per line; blank lines and repeats go, as on the server. */
const pagesOf = (text: string): string[] => [...new Set(text.split('\n').map((line) => line.trim()).filter((line) => line !== ''))];

const isPagePath = (page: string): boolean =>
  page.startsWith('/') && !page.startsWith('//') && !page.includes('\\') && !/[\s\u0000-\u001f\u007f]/.test(page) && page.length <= SMOKE_PAGE_MAX_LENGTH;

/** A saved key that cannot be read any more (the site's data protection keys changed): it has to be entered again. */
export const keyIsUnreadable = (saved: AgentSettings): boolean => saved.saved && !saved.hasKey;

/** The fields the server would refuse for sure, so that a form is not sent only to come back with a sentence. */
export function problemsOf(form: AgentForm, saved: AgentSettings): AgentFormField[] {
  const problems: AgentFormField[] = [];
  const repository = form.repository.trim();
  const typedKey = form.privateKey.trim();
  const pages = pagesOf(form.smokePages);

  if (!REPOSITORY_PATTERN.test(repository) || repository.endsWith('/.') || repository.endsWith('/..')) problems.push('repository');
  if (!inRange(wholeNumber(form.appId), { min: 1, max: Number.MAX_SAFE_INTEGER })) problems.push('appId');
  if (!inRange(wholeNumber(form.installationId), { min: 1, max: Number.MAX_SAFE_INTEGER })) problems.push('installationId');
  if (typedKey === '' ? !saved.hasKey : typedKey.length > KEY_MAX_LENGTH || !PRIVATE_KEY_PATTERN.test(typedKey)) problems.push('privateKey');
  if (!WORKFLOW_PATTERN.test(form.writerWorkflow.trim())) problems.push('writerWorkflow');
  if (!WORKFLOW_PATTERN.test(form.testRebuildWorkflow.trim())) problems.push('testRebuildWorkflow');
  if (!isPlainHttpsAddress(form.testUrl)) problems.push('testUrl');
  if (!isPlainHttpsAddress(form.siteUrl)) problems.push('siteUrl');
  if (!(REVIEW_MODES as readonly string[]).includes(form.reviewMode)) problems.push('reviewMode');
  if (!inRange(wholeNumber(form.maxParallel), LIMITS.maxParallel)) problems.push('maxParallel');
  if (!inRange(wholeNumber(form.maxMinutes), LIMITS.maxMinutes)) problems.push('maxMinutes');
  if (!inRange(decimalNumber(form.maxUsd), LIMITS.maxUsd)) problems.push('maxUsd');
  if (!inRange(wholeNumber(form.rebuildBatchSeconds), LIMITS.rebuildBatchSeconds)) problems.push('rebuildBatchSeconds');
  if (pages.length > SMOKE_PAGES_MAX || !pages.every(isPagePath)) problems.push('smokePages');

  return problems;
}

export const canSave = (form: AgentForm, saved: AgentSettings): boolean => problemsOf(form, saved).length === 0;

/** The request for the form. Only the key is sent as typed; a blank box is `null`, which keeps the saved one. */
export function requestFrom(form: AgentForm): SaveAgentSettings {
  const key = form.privateKey.trim();
  return {
    repository: form.repository.trim(),
    appId: wholeNumber(form.appId) ?? 0,
    installationId: wholeNumber(form.installationId) ?? 0,
    privateKey: key === '' ? null : form.privateKey,
    writerWorkflow: form.writerWorkflow.trim(),
    testRebuildWorkflow: form.testRebuildWorkflow.trim(),
    testUrl: form.testUrl.trim(),
    siteUrl: form.siteUrl.trim(),
    reviewMode: form.reviewMode,
    maxParallel: wholeNumber(form.maxParallel) ?? 0,
    maxMinutes: wholeNumber(form.maxMinutes) ?? 0,
    maxUsd: decimalNumber(form.maxUsd) ?? 0,
    rebuildBatchSeconds: wholeNumber(form.rebuildBatchSeconds) ?? 0,
    smokePages: form.smokePages.trim(),
  };
}

/** Whether the form differs from what the server says (a typed key counts; spaces around the text do not). */
export function isDirty(form: AgentForm, saved: AgentSettings): boolean {
  const start = formFrom(saved);
  return (
    form.privateKey.trim() !== '' ||
    (Object.keys(start) as AgentFormField[]).some((field) => field !== 'privateKey' && form[field].trim() !== start[field].trim())
  );
}
