import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { DEFAULT_RULES, checkDiff, effectiveRules, globMatches } from '../hard-rules.mjs';

const rules = { ...DEFAULT_RULES };
const file = (path, extra = {}) => ({ path, status: 'M', added: 3, removed: 1, ...extra });
const check = (files, more = {}) => checkDiff({ files, rules, newDependencies: false, ...more });
const rulesOf = (result) => result.violations.map((violation) => violation.rule);

describe('a change that stays inside the rules', () => {
  it('passes for a view', () => {
    assert.deepEqual(check([file('Lindahls/Views/Home.cshtml')]), { ok: true, violations: [] });
  });

  it('passes for styles and front-end assets, new files and deletions included', () => {
    const result = check([
      file('Lindahls/wwwroot/css/site.css'),
      file('Lindahls/wwwroot/js/menu.js', { status: 'A', added: 40, removed: 0 }),
      file('Lindahls/Views/Partials/Old.cshtml', { status: 'D', added: 0, removed: 12 }),
    ]);
    assert.equal(result.ok, true);
  });

  it('passes for an empty change', () => {
    assert.equal(check([]).ok, true);
  });
});

describe('a denied path', () => {
  const denied = [
    'Foo.uda', 'umbraco/Deploy/x', 'appsettings.Production.json', 'A.csproj', 'Directory.Build.props', '.github/workflows/x.yml',
    'devops/x.yml', 'Program.cs', 'Lindahls/umbraco/Deploy/Revision/doc.uda', 'Lindahls/appsettings.json', 'Lindahls/Lindahls.csproj',
    'Directory.Packages.props', 'NuGet.config', '.umbraco', 'cloud.gitignore', 'cloud.zipignore', 'Lindahls/umbraco-cloud.json',
    'Lindahls/Program.cs', 'build/Common.targets', 'Lindahls/Directory.Build.targets',
  ];

  for (const path of denied) {
    it(`fails: ${path}`, () => {
      const result = check([file(path)]);
      assert.equal(result.ok, false);
      assert.ok(rulesOf(result).includes('denied-path'), JSON.stringify(result));
      assert.equal(result.violations.find((violation) => violation.rule === 'denied-path').path, path);
    });
  }

  it('beats an allowed folder', () => {
    for (const path of ['Lindahls/Views/appsettings.json', 'Lindahls/Views/Program.cs', 'Lindahls/wwwroot/x.csproj', 'Lindahls/wwwroot/umbraco/Deploy/a.uda']) {
      assert.ok(rulesOf(check([file(path)])).includes('denied-path'), path);
    }
  });

  it('is found whatever the capitals', () => {
    for (const path of ['LINDAHLS/APPSETTINGS.JSON', 'lindahls/umbraco/deploy/x', '.GitHub/workflows/x.yml', 'Lindahls/Views/PROGRAM.CS']) {
      assert.ok(rulesOf(check([file(path)])).includes('denied-path'), path);
    }
  });

  it('is found when a file is deleted, and when a file is renamed out of it', () => {
    assert.ok(rulesOf(check([file('Lindahls/appsettings.json', { status: 'D', added: 0, removed: 30 })])).includes('denied-path'));
    const renamedOut = check([file('Lindahls/Views/Settings.cshtml', { status: 'R', oldPath: 'Lindahls/appsettings.json', added: 0, removed: 0 })]);
    assert.equal(renamedOut.ok, false);
    assert.equal(renamedOut.violations[0].path, 'Lindahls/appsettings.json');
  });

  it('is found when a file is renamed into it', () => {
    const result = check([file('Lindahls/appsettings.Live.json', { status: 'R', oldPath: 'Lindahls/Views/a.cshtml', added: 0, removed: 0 })]);
    assert.equal(result.ok, false);
    assert.ok(rulesOf(result).includes('denied-path'));
  });
});

describe('a path outside the allowlist', () => {
  it('fails', () => {
    for (const path of ['Lindahls/Services/Mailer.txt', 'README.md', 'Lindahls/Controllers/Home.md', 'Lindahls/notes.txt']) {
      const result = check([file(path)]);
      assert.equal(result.ok, false, path);
      assert.deepEqual(rulesOf(result), ['not-allowed'], path);
    }
  });

  it('is judged with capitals as they are: views/ is not Views/', () => {
    assert.deepEqual(rulesOf(check([file('Lindahls/views/Home.cshtml')])), ['not-allowed']);
  });

  it('fails everything when the allowlist is empty', () => {
    const result = checkDiff({ files: [file('Lindahls/Views/Home.cshtml')], rules: { ...rules, allow: [] }, newDependencies: false });
    assert.equal(result.ok, false);
  });
});

describe('a path that is not a plain repository path', () => {
  const bad = ['Lindahls/Views/../appsettings.json', '../outside.cshtml', '/etc/passwd', 'Lindahls\\Views\\a.cshtml', '', 'Lindahls/Views/a\nb.cshtml',
    'Lindahls/Views/a\0.cshtml', '.git/config', 'Lindahls/Views/.git/hooks/pre-commit', 'C:/Windows/x.cshtml', 'Lindahls/Views/./a.cshtml'];

  for (const path of bad) {
    it(`fails: ${JSON.stringify(path)}`, () => {
      assert.ok(rulesOf(check([file(path)])).includes('bad-path'));
    });
  }

  it('fails when the old path of a rename is one', () => {
    assert.ok(rulesOf(check([file('Lindahls/Views/a.cshtml', { status: 'R', oldPath: '../x' })])).includes('bad-path'));
  });
});

describe('a link or a submodule', () => {
  it('fails: a symlink in an allowed folder can lead anywhere', () => {
    assert.ok(rulesOf(check([file('Lindahls/Views/link.cshtml', { status: 'A', mode: '120000' })])).includes('symlink'));
  });

  it('fails: a submodule', () => {
    assert.ok(rulesOf(check([file('Lindahls/wwwroot/lib', { status: 'A', mode: '160000' })])).includes('symlink'));
  });

  it('passes: a plain and an executable file', () => {
    assert.equal(check([file('Lindahls/wwwroot/a.js', { mode: '100644' }), file('Lindahls/wwwroot/b.js', { mode: '100755' })]).ok, true);
  });
});

describe('the size of the change', () => {
  it('passes at the cap and fails one line over it', () => {
    assert.equal(check([file('Lindahls/Views/a.cshtml', { added: 300, removed: 100 })]).ok, true);
    const over = check([file('Lindahls/Views/a.cshtml', { added: 300, removed: 101 })]);
    assert.equal(over.ok, false);
    assert.deepEqual(rulesOf(over), ['too-large']);
  });

  it('adds the files up', () => {
    const result = check([file('Lindahls/Views/a.cshtml', { added: 200, removed: 0 }), file('Lindahls/Views/b.cshtml', { added: 150, removed: 51 })]);
    assert.deepEqual(rulesOf(result), ['too-large']);
  });

  it('counts a binary file (lines unknown) as a hundred lines, so a few pictures fit and a pile does not', () => {
    const picture = (n) => file(`Lindahls/wwwroot/img/${n}.png`, { status: 'A', added: null, removed: null });
    assert.equal(check([picture(1), picture(2), picture(3)]).ok, true);
    assert.deepEqual(rulesOf(check([picture(1), picture(2), picture(3), picture(4), picture(5)])), ['too-large']);
  });

  it('uses the cap of the rules it is given, and fails when the cap is not a positive number', () => {
    const small = { ...rules, maxChangedLines: 10 };
    assert.equal(checkDiff({ files: [file('Lindahls/Views/a.cshtml', { added: 8, removed: 3 })], rules: small, newDependencies: false }).ok, false);
    for (const bad of [0, -1, NaN, '400', null, undefined, Infinity]) {
      const result = checkDiff({ files: [file('Lindahls/Views/a.cshtml')], rules: { ...rules, maxChangedLines: bad }, newDependencies: false });
      assert.deepEqual(rulesOf(result), ['bad-rules'], String(bad));
    }
  });

  it('does not take a size it cannot read as zero', () => {
    for (const bad of [undefined, NaN, -5, 1.5, '3']) {
      assert.ok(rulesOf(check([file('Lindahls/Views/a.cshtml', { added: bad })])).includes('bad-path') === false);
      assert.equal(check([file('Lindahls/Views/a.cshtml', { added: bad })]).ok, false, String(bad));
    }
  });
});

describe('a new dependency', () => {
  it('fails when the caller says there is one', () => {
    const result = check([file('Lindahls/Views/a.cshtml')], { newDependencies: true });
    assert.deepEqual(rulesOf(result), ['new-dependency']);
  });

  it('fails when an added line is a package reference', () => {
    for (const text of ['<PackageReference Include="Newtonsoft.Json" Version="13.0.3" />', '  <PackageVersion Include="X" Version="1" />', '<ProjectReference Include="..\\X\\X.csproj" />', '#r "nuget: Foo, 1.0"']) {
      const result = check([file('Lindahls/Views/a.cshtml', { addedLines: [{ line: 1, text }] })]);
      assert.ok(rulesOf(result).includes('new-dependency'), text);
    }
  });

  it('fails when the caller names the dependencies', () => {
    assert.deepEqual(rulesOf(check([file('Lindahls/Views/a.cshtml')], { newDependencies: ['Newtonsoft.Json'] })), ['new-dependency']);
  });

  it('passes with no dependencies', () => {
    assert.equal(check([file('Lindahls/Views/a.cshtml')], { newDependencies: [] }).ok, true);
  });
});

describe('a secret', () => {
  const secrets = {
    'a GitHub token': `const t = "ghp_${'a1B2c3D4e5'.repeat(4)}";`,
    'a fine-grained GitHub token': `token: github_pat_${'A1b2C3d4E5'.repeat(8)}`,
    'an OpenAI or Anthropic key': `key = 'sk-${'Zy9Xw8Vu7T'.repeat(4)}'`,
    'an Anthropic key': `key = 'sk-ant-api03-${'Zy9Xw8Vu7T'.repeat(5)}'`,
    'a private key': '-----BEGIN RSA PRIVATE KEY-----',
    'a private key (no type)': '-----BEGIN PRIVATE KEY-----',
    'an AWS key id': 'id: AKIAIOSFODNN7EXAMPLE',
    'a Slack token': 'x = "xoxb-123456789012-abcdefghijkl"',
  };

  for (const [name, text] of Object.entries(secrets)) {
    it(`fails for ${name}, and the answer never repeats it`, () => {
      const result = check([file('Lindahls/Views/a.cshtml', { addedLines: [{ line: 7, text: `  ${text}  ` }] })]);
      assert.equal(result.ok, false);
      assert.deepEqual(rulesOf(result), ['secret']);
      assert.match(result.violations[0].detail, /line 7/i);
      const everything = JSON.stringify(result);
      const secretPart = text.match(/(ghp_|github_pat_|sk-|AKIA|xox|-----BEGIN)\S*/)[0];
      assert.equal(everything.includes(secretPart.slice(0, 14)) && secretPart.length > 12, false, 'the secret is in the answer');
    });
  }

  it('passes for ordinary text that only looks a little like one', () => {
    const lines = ['<p>sk-learn is a library</p>', 'ghp is short', 'a-----BEGIN is not a header', 'var x = "task-' + 'a'.repeat(40) + '";', 'AKIA is an airline'];
    assert.equal(check([file('Lindahls/Views/a.cshtml', { addedLines: lines.map((text, i) => ({ line: i + 1, text })) })]).ok, true);
  });

  it('accepts added lines given as plain strings', () => {
    const result = check([file('Lindahls/Views/a.cshtml', { addedLines: ['fine', '-----BEGIN PRIVATE KEY-----'] })]);
    assert.match(result.violations[0].detail, /line 2/i);
  });
});

describe('server code in a view', () => {
  it('fails for the ones that reach the disk, the network, the process or the machine', () => {
    for (const text of ['@{ System.IO.File.Delete("x"); }', '@using System.Diagnostics', '@{ Process.Start("cmd"); }', '@{ var c = new HttpClient(); }', '@{ Environment.GetEnvironmentVariable("X") }', '@{ Assembly.Load(b); }', '@System.Net.Dns.GetHostName()']) {
      const result = check([file('Lindahls/Views/a.cshtml', { addedLines: [{ line: 4, text }] })]);
      assert.deepEqual(rulesOf(result), ['server-code'], text);
    }
  });

  it('is only looked for in views', () => {
    assert.equal(check([file('Lindahls/wwwroot/js/a.js', { addedLines: [{ line: 1, text: 'const f = new HttpClient();' }] })]).ok, true);
  });

  it('passes for ordinary view code', () => {
    const lines = ['@inherits UmbracoViewPage<Home>', '@Html.Raw(Model.Text)', '@foreach (var item in Model.Children()) {', '<a href="@item.Url()">@item.Name</a>', '@{ var profile = Model.Value<string>("profile"); }'];
    assert.equal(check([file('Lindahls/Views/a.cshtml', { addedLines: lines.map((text, i) => ({ line: i + 1, text })) })]).ok, true);
  });
});

describe('what is told', () => {
  it('lists every break, each with the rule and the path', () => {
    const result = check([file('Lindahls/appsettings.json'), file('Lindahls/Services/X.txt')]);
    assert.deepEqual(result.violations.map((v) => [v.rule, v.path]), [['denied-path', 'Lindahls/appsettings.json'], ['not-allowed', 'Lindahls/Services/X.txt']]);
    for (const violation of result.violations) assert.equal(typeof violation.detail, 'string');
  });

  it('is the same on the same input', () => {
    const files = [file('Lindahls/appsettings.json'), file('Lindahls/Views/a.cshtml', { added: 999 })];
    assert.deepEqual(check(files), check(files));
  });

  it('does not change what it is given', () => {
    const files = [file('Lindahls/Views/a.cshtml', { addedLines: ['x'] })];
    const before = JSON.stringify({ files, rules });
    check(files);
    assert.equal(JSON.stringify({ files, rules }), before);
  });

  it('fails closed on input that is not a list of files or has no rules', () => {
    assert.equal(checkDiff({ files: null, rules, newDependencies: false }).ok, false);
    assert.equal(checkDiff({ files: [file('Lindahls/Views/a.cshtml')], rules: null, newDependencies: false }).ok, false);
    assert.equal(checkDiff({ files: [null], rules, newDependencies: false }).ok, false);
    assert.equal(checkDiff({ files: [file('Lindahls/Views/a.cshtml')], rules: { allow: 'x', deny: [], maxChangedLines: 5 }, newDependencies: false }).ok, false);
  });
});

describe('the rules the site sends', () => {
  it('can only add to what the kit forbids', () => {
    const merged = effectiveRules({ allow: ['**/Views/**'], deny: ['**/Secret/**'], maxChangedLines: 100 });
    assert.ok(merged.deny.includes('**/Secret/**'));
    for (const glob of DEFAULT_RULES.deny) assert.ok(merged.deny.includes(glob), glob);
    assert.deepEqual(merged.allow, [...DEFAULT_RULES.allow], 'what may be changed is the kit\'s, not the site\'s');
    assert.deepEqual(merged.within, ['**/Views/**'], 'and the site\'s list can only narrow it');
  });

  it('can lower the cap but never lift it above the kit\'s', () => {
    assert.equal(effectiveRules({ allow: ['**/Views/**'], deny: [], maxChangedLines: 100 }).maxChangedLines, 100);
    assert.equal(effectiveRules({ allow: ['**/Views/**'], deny: [], maxChangedLines: 100000 }).maxChangedLines, DEFAULT_RULES.maxChangedLines);
  });

  it('are refused when they are not rules (null comes back, and checkDiff then fails)', () => {
    for (const bad of [null, undefined, 'x', 5, {}, { allow: [], deny: [], maxChangedLines: 5 }, { allow: [1], deny: [], maxChangedLines: 5 }, { allow: ['a'], deny: 'x', maxChangedLines: 5 }]) {
      assert.equal(effectiveRules(bad), null, JSON.stringify(bad));
    }
  });
});

describe('the same lists as the site', () => {
  const source = readFileSync(new URL('../../../src/AgentConstants.cs', import.meta.url), 'utf8');
  const listOf = (name) => {
    const block = new RegExp(`${name} =\\s*\\[([\\s\\S]*?)\\];`).exec(source)?.[1] ?? '';
    return [...block.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  };

  it('allow', () => assert.deepEqual(DEFAULT_RULES.allow, listOf('Allow')));
  it('deny', () => assert.deepEqual(DEFAULT_RULES.deny, listOf('Deny')));
  it('cap', () => assert.equal(DEFAULT_RULES.maxChangedLines, Number(/MaxChangedLines = (\d+);/.exec(source)?.[1])));
});

describe('globs', () => {
  it('** before a slash matches no folder or many', () => {
    assert.ok(globMatches('**/a.txt', 'a.txt'));
    assert.ok(globMatches('**/a.txt', 'x/y/a.txt'));
    assert.ok(!globMatches('**/a.txt', 'x/ba.txt'));
  });

  it('a trailing ** matches everything below, not the folder itself', () => {
    assert.ok(globMatches('.github/**', '.github/workflows/x.yml'));
    assert.ok(!globMatches('.github/**', '.githubx/a'));
    assert.ok(!globMatches('.github/**', '.github'));
  });

  it('* stays inside one folder', () => {
    assert.ok(globMatches('**/*.uda', 'a/b.uda'));
    assert.ok(!globMatches('*.uda', 'a/b.uda'));
    assert.ok(globMatches('**/appsettings*', 'x/appsettings.Production.json'));
  });

  it('regular-expression characters in a glob are plain characters', () => {
    assert.ok(globMatches('**/a+b(1).txt', 'x/a+b(1).txt'));
    assert.ok(!globMatches('**/a.txt', 'x/aXtxt'));
    assert.ok(!globMatches('**/a|b', 'x/a'));
  });
});
