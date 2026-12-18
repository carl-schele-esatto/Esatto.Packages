// The hard rules of the agent loop: what a change may touch, how big it may be, and what it may not contain. A script, never an AI: the
// writer's change is checked here before it is pushed, and a change that breaks a rule is not pushed.
//
// Node built-ins only. The lists below are the same as `AgentRules` in the package (src/AgentConstants.cs), and a test compares them.
// The site also sends its lists in the brief; those can add to what is forbidden and lower the cap, never the other way round
// (see effectiveRules).

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_RULES = Object.freeze({
  allow: Object.freeze(['**/Views/**', '**/wwwroot/**']),
  deny: Object.freeze([
    '**/*.uda', '**/umbraco/Deploy/**', '**/appsettings*', '**/*.csproj', '**/Directory.*', '**/NuGet.config', '**/.umbraco',
    '**/cloud.*ignore', '.github/**', 'devops/**', '**/Program.cs', '**/umbraco-cloud.json', '**/*.props', '**/*.targets',
    // Added after the review of the kit. Nothing that runs on the server (any C#), nothing MSBuild reads, nothing that runs in the backoffice, and
    // nothing that makes git read a file differently: an allowed folder is not a licence for any of these.
    '**/*.cs', '**/*.razor', '**/*.*proj', '**/*.rsp', '**/*.sln', '**/*.slnx', '**/.editorconfig', '**/*.globalconfig', '**/global.json', '**/web.config',
    '**/App_Plugins/**', '**/umbraco-package.json', '**/wwwroot/umbraco/**', '**/.gitattributes',
  ]),
  maxChangedLines: 400,
});

/** A binary file has no line count; it counts as this many lines, so a few pictures fit and a pile of them does not. */
export const BINARY_FILE_LINES = 100;

const MAX_VIOLATIONS = 50;
// The most characters a changed line is counted as, on average: git counts a minified file as one line, and the cap is for people to read.
const MAX_CHARS_PER_LINE = 250;
const MAX_ADDED_LINES_PER_FILE = 5000;
const SYMLINK_MODES = new Set(['120000', '160000']);

// Git says "binary" for a file with a NUL byte in it and for one an attributes file marks so, and then it shows nothing of it: none of the scans below could
// look. So a binary file has to be what a binary file is for here, a picture or a font.
const BINARY_OK = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|woff2?|ttf|otf|eot)$/i;

// ---------------------------------------------------------------- globs

/** `**` followed by a slash is "no folder or many", a trailing `/**` is "everything below", `*` stays inside one folder. */
export function globToRegExp(glob, caseInsensitive = false) {
  let source = '';
  for (let i = 0; i < glob.length;) {
    if (glob.startsWith('**/', i)) {
      source += '(?:.*/)?';
      i += 3;
    } else if (glob.startsWith('/**', i) && i + 3 === glob.length) {
      source += '/.+';
      i += 3;
    } else if (glob.startsWith('**', i)) {
      source += '.*';
      i += 2;
    } else if (glob[i] === '*') {
      source += '[^/]*';
      i += 1;
    } else if (glob[i] === '?') {
      source += '[^/]';
      i += 1;
    } else {
      source += glob[i].replace(/[\\^$.|+(){}[\]]/g, '\\$&');
      i += 1;
    }
  }
  return new RegExp(`^${source}$`, caseInsensitive ? 'is' : 's');
}

const compiled = new Map();
export function globMatches(glob, path, caseInsensitive = false) {
  const key = `${caseInsensitive ? 'i' : 's'}:${glob}`;
  let expression = compiled.get(key);
  if (!expression) {
    expression = globToRegExp(glob, caseInsensitive);
    compiled.set(key, expression);
  }
  return expression.test(path);
}

// ---------------------------------------------------------------- what is looked for in the text

const SECRETS = [
  ['a GitHub token', /(?<![A-Za-z0-9_])gh[pousr]_[A-Za-z0-9]{36,}/],
  ['a GitHub token', /github_pat_[A-Za-z0-9_]{50,}/],
  ['an OpenAI or Anthropic key', /(?<![A-Za-z0-9_])sk-(?:ant-)?[A-Za-z0-9_-]{32,}/],
  ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['an AWS access key id', /(?<![A-Z0-9])AKIA[0-9A-Z]{16}(?![A-Z0-9])/],
  ['a Slack token', /(?<![A-Za-z0-9])xox[abprs]-[A-Za-z0-9-]{10,}/],
];

/** What kind of secret `text` looks like (a short name, never the text itself), or undefined. */
export function secretIn(text) {
  return typeof text === 'string' ? SECRETS.find(([, pattern]) => pattern.test(text))?.[0] : undefined;
}

const DEPENDENCIES = [
  /<\s*PackageReference\b/i,
  /<\s*PackageVersion\b/i,
  /<\s*ProjectReference\b/i,
  /<\s*Reference\s+Include\b/i,
  /#r\s+"nuget\s*:/i,
];

// A view is compiled and run on the server, so it can do whatever C# can. These are the things a view for a web page has no business with:
// the disk, the network, other processes, the machine and its environment.
const SERVER_CODE = [
  ['the file system, network or a process (System.*)', /\bSystem\.(?:IO|Diagnostics|Net|Reflection|Runtime|Security|Data|Management|CodeDom)\b/],
  ['a process', /(?<![\w.])Process\.(?:Start|GetProcess)|new\s+Process\b/],
  ['the network', /\b(?:HttpClient|WebClient|TcpClient|Socket)\b/],
  ['reflection', /(?<![\w.])(?:Assembly|AppDomain|Activator)\./],
  ['the machine or its environment', /(?<![\w.])Environment\./],
  ['the disk', /(?<![\w.])(?:File|Directory)\.(?:Read|Write|Delete|Open|Create|Copy|Move|Append|Exists|Get|Enumerate|Set)/],
  ['reflection', /\.Assembly\b|\bGetType\s*\(\s*[^)\s]/],
  ['the services of the site (injection, the service provider)', /@inject\b|\b(?:RequestServices|GetRequiredService|GetService|IServiceProvider|ServiceProvider)\b/],
  ['the configuration or the host environment', /\b(?:IConfiguration|IConfigurationRoot|IWebHostEnvironment|IHostEnvironment|IHostApplicationLifetime)\b/],
];

const isView = (path) => /\.(?:cshtml|razor)$/i.test(path);

const plain = (text) => String(text).replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 200);

// ---------------------------------------------------------------- the rules the site sends

const isPositiveInteger = (value) => typeof value === 'number' && Number.isInteger(value) && value > 0;
const isTextList = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string' && item.length > 0);

function validRules(rules) {
  return rules !== null && typeof rules === 'object'
    && isTextList(rules.allow) && rules.allow.length > 0
    && (rules.within === undefined || (isTextList(rules.within) && rules.within.length > 0))
    && isTextList(rules.deny)
    && isPositiveInteger(rules.maxChangedLines);
}

/**
 * The rules the writer is held to: the kit's own allowed folders (what the site sent can narrow them, as `within`, never widen them), the kit's
 * forbidden list with the site's added, and the kit's cap as the most it can be. Returns null when what the site sent is not rules (an empty
 * allowlist is not rules), so that the caller stops.
 */
export function effectiveRules(fromBrief) {
  if (!validRules(fromBrief)) return null;
  return {
    allow: [...DEFAULT_RULES.allow],
    within: [...fromBrief.allow],
    deny: [...new Set([...DEFAULT_RULES.deny, ...fromBrief.deny])],
    maxChangedLines: Math.min(fromBrief.maxChangedLines, DEFAULT_RULES.maxChangedLines),
  };
}

// ---------------------------------------------------------------- the check

/** Why a path cannot be a plain path inside the repository, or null when it can. */
function whyNotAPath(path) {
  if (typeof path !== 'string' || path.length === 0) return 'the path is empty';
  if (path.length > 500) return 'the path is too long';
  if (/[\u0000-\u001f\u007f]/.test(path)) return 'the path has a control character';
  if (path.includes('\\')) return 'the path has a backslash';
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) return 'the path is not inside the repository';
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') return 'the path is not a plain one';
    if (segment.toLowerCase() === '.git') return 'the path is inside .git';
  }
  return null;
}

const readCount = (value) => (Number.isInteger(value) && value >= 0 ? value : null);

function textOf(entry, index) {
  const text = typeof entry === 'string' ? entry : entry?.text;
  const line = typeof entry === 'object' && entry !== null && Number.isInteger(entry.line) ? entry.line : index + 1;
  return { text: typeof text === 'string' ? text : '', line };
}

/**
 * Checks a change against the rules. `files` is `[{ path, oldPath?, status, mode?, added, removed, addedLines? }]` where `added` and
 * `removed` are null for a binary file and `addedLines` is the text of the added lines (strings, or `{ line, text }`).
 * Never throws and never repeats a secret: what is wrong with the input is a violation too, so a caller that cannot read something stops.
 */
export function checkDiff({ files, rules, newDependencies }) {
  const violations = [];
  const add = (rule, path, detail) => violations.push({ rule, path: plain(path), detail });

  if (!validRules(rules)) {
    return { ok: false, violations: [{ rule: 'bad-rules', path: '', detail: 'The rules are missing or not usable, so nothing can be allowed.' }] };
  }
  if (!Array.isArray(files)) {
    return { ok: false, violations: [{ rule: 'bad-input', path: '', detail: 'The list of changed files is missing.' }] };
  }

  let total = 0;
  let characters = 0;
  for (const file of files) {
    if (file === null || typeof file !== 'object') {
      add('bad-input', '', 'A changed file is not described.');
      continue;
    }

    const touched = [file.path];
    if (file.oldPath !== undefined && file.oldPath !== null) touched.push(file.oldPath);

    for (const path of touched) {
      const problem = whyNotAPath(path);
      if (problem) {
        add('bad-path', path ?? '', problem);
        continue;
      }
      const forbidden = rules.deny.find((glob) => globMatches(glob, path, true));
      if (forbidden) add('denied-path', path, `The path matches the forbidden pattern ${forbidden}.`);
      else if (!rules.allow.some((glob) => globMatches(glob, path)) || (rules.within && !rules.within.some((glob) => globMatches(glob, path)))) {
        add('not-allowed', path, 'The path is not in a folder the agent may change.');
      }
    }

    if (SYMLINK_MODES.has(file.mode)) add('symlink', file.path, 'A link or a submodule can lead outside the allowed folders.');

    if (file.added === null && file.removed === null) {
      total += BINARY_FILE_LINES;
      if (file.status !== 'D' && !(typeof file.path === 'string' && BINARY_OK.test(file.path))) {
        add('binary-file', file.path, 'Git reads this file as binary, and shows nothing of it, so it cannot be checked. Only pictures and fonts may be binary.');
      }
    } else {
      const added = readCount(file.added);
      const removed = readCount(file.removed);
      if (added === null || removed === null) add('bad-size', file.path, 'The size of the change in this file is not a whole number.');
      else total += added + removed;
    }

    if (Array.isArray(file.addedLines)) {
      scanText(file, add);
      for (const entry of file.addedLines) characters += textOf(entry, 0).text.length;
    }
  }

  if (total > rules.maxChangedLines) add('too-large', '', `${total} lines changed; the limit is ${rules.maxChangedLines}.`);
  else if (characters > rules.maxChangedLines * MAX_CHARS_PER_LINE) add('too-large', '', `${characters} characters added; the limit is ${rules.maxChangedLines * MAX_CHARS_PER_LINE}.`);

  if (newDependencies === true || (Array.isArray(newDependencies) && newDependencies.length > 0)) {
    add('new-dependency', '', 'The change adds a package or a project reference.');
  }

  return { ok: violations.length === 0, violations: violations.slice(0, MAX_VIOLATIONS) };
}

function scanText(file, add) {
  const inView = typeof file.path === 'string' && isView(file.path);
  let foundDependency = false;

  file.addedLines.slice(0, MAX_ADDED_LINES_PER_FILE).forEach((entry, index) => {
    const { text, line } = textOf(entry, index);

    // What is wrong is named, never what was found: the answer ends up in logs and in a message to people.
    const secret = SECRETS.find(([, pattern]) => pattern.test(text));
    if (secret) add('secret', file.path, `Line ${line} looks like ${secret[0]}.`);

    if (!foundDependency && DEPENDENCIES.some((pattern) => pattern.test(text))) {
      foundDependency = true;
      add('new-dependency', file.path, `Line ${line} adds a package or a project reference.`);
    }

    if (inView) {
      const server = SERVER_CODE.find(([, pattern]) => pattern.test(text));
      if (server) add('server-code', file.path, `Line ${line} uses ${server[0]}, which a view has no business with.`);
    }
  });
}

// ---------------------------------------------------------------- reading a change from git

const git = (repoDir, args) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

/** `[{ path, oldPath?, status, mode, added, removed, addedLines }]` for `base...head`. Throws when git cannot tell. */
export function collectDiff({ repoDir = '.', base = 'origin/main', head = 'HEAD' } = {}) {
  const range = `${base}...${head}`;
  const byPath = new Map();

  // What happened to each file, and its new mode.
  const raw = git(repoDir, ['diff', '--raw', '-z', '-M', '--no-abbrev', '--no-ext-diff', range]).split('\0');
  for (let i = 0; i < raw.length; i += 1) {
    if (!raw[i].startsWith(':')) continue;
    const [, newMode, , , status] = raw[i].slice(1).split(' ');
    const kind = status[0];
    const entry = { status: kind, mode: newMode, added: null, removed: null, addedLines: [] };
    if (kind === 'R' || kind === 'C') {
      entry.oldPath = raw[i + 1];
      entry.path = raw[i + 2];
      i += 2;
    } else {
      entry.path = raw[i + 1];
      i += 1;
    }
    byPath.set(entry.path, entry);
  }

  // How many lines.
  const numbers = git(repoDir, ['diff', '--numstat', '-z', '-M', '--no-ext-diff', range]).split('\0');
  for (let i = 0; i < numbers.length; i += 1) {
    const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(numbers[i]);
    if (!match) continue;
    let path = match[3];
    if (path === '') {
      path = numbers[i + 2];
      i += 2;
    }
    const entry = byPath.get(path);
    if (!entry) continue;
    entry.added = match[1] === '-' ? null : Number(match[1]);
    entry.removed = match[2] === '-' ? null : Number(match[2]);
  }

  // What was written, for the files that have text.
  for (const entry of byPath.values()) {
    if (entry.status === 'D' || entry.added === null || SYMLINK_MODES.has(entry.mode)) continue;
    // A renamed file is asked for by both names, so that git pairs them and shows only what changed in it.
    const names = [entry.oldPath, entry.path].filter(Boolean).map((name) => `:(literal)${name}`);
    const patch = git(repoDir, ['diff', '-U0', '-M', '--no-color', '--no-ext-diff', range, '--', ...names]);
    let line = 0;
    for (const text of patch.split('\n')) {
      const hunk = /^@@ -\S+ \+(\d+)/.exec(text);
      if (hunk) {
        line = Number(hunk[1]);
      } else if (text.startsWith('+') && !text.startsWith('+++')) {
        entry.addedLines.push({ line, text: text.slice(1) });
        line += 1;
      }
    }
  }

  return [...byPath.values()];
}

// ---------------------------------------------------------------- the command line

function argumentsOf(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Cannot read the arguments at ${argv[i]}`);
    options[argv[i].slice(2)] = argv[i + 1];
  }
  return options;
}

/** `node hard-rules.mjs --rules brief.json [--base origin/main] [--head HEAD] [--repo .] [--out result.json]` → exit 0, 1 (broke a rule), 2 (cannot tell). */
export function main(argv) {
  let result;
  try {
    const options = argumentsOf(argv);
    if (!options.rules) throw new Error('--rules is needed: the brief (or just its rules) as a file');

    const parsed = JSON.parse(readFileSync(options.rules, 'utf8'));
    const rules = effectiveRules(parsed?.rules ?? parsed);
    if (!rules) throw new Error('The rules in the brief are not usable');

    const files = collectDiff({ repoDir: options.repo ?? '.', base: options.base ?? 'origin/main', head: options.head ?? 'HEAD' });
    result = { ...checkDiff({ files, rules, newDependencies: false }), changedFiles: files.length };
    if (options.out) writeFileSync(options.out, JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`hard-rules: ${error.message}`);
    return 2;
  }

  console.log(JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
