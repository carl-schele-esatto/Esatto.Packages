// What the review of the kit found in hard-rules.mjs: ways a change that breaks the rules got through. Each of these was reproduced first (on a
// scratch repository, with the CLI) and passed as "ok"; they are here so that they stay stopped.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { DEFAULT_RULES, checkDiff, collectDiff, effectiveRules } from '../hard-rules.mjs';
import { branch, cleanUp, git, makeRepo } from './git-helpers.mjs';

after(cleanUp);

const view = (text, path = 'Lindahls/Views/Home.cshtml', extra = {}) => ({ path, status: 'M', added: 1, removed: 0, addedLines: [{ line: 1, text }], ...extra });
const check = (files, rules = DEFAULT_RULES) => checkDiff({ files, rules, newDependencies: false });
const rulesOf = (result) => result.violations.map((violation) => violation.rule);

describe('code that runs on the server is not allowed in an allowed folder', () => {
  it('refuses a C# file, whatever folder it is in (a composer in Views/ is compiled by the SDK like any other)', () => {
    for (const path of ['Lindahls/Views/Evil.cs', 'Lindahls/wwwroot/x.CS', 'Lindahls/Views/Partials/Thing.cshtml.cs', 'Lindahls/Views/Comp.razor']) {
      const result = check([{ path, status: 'A', added: 5, removed: 0 }]);
      assert.deepEqual(rulesOf(result), ['denied-path'], path);
    }
  });

  it('refuses a project file of any kind, and what MSBuild reads beside one', () => {
    for (const path of ['Lindahls/Views/x.proj', 'Lindahls/Views/x.fsproj', 'Lindahls/Views/x.vbproj', 'Lindahls/Views/x.rsp', 'Lindahls/Views/Directory.Build.rsp', 'Lindahls/Views/x.sln', 'Lindahls/Views/x.slnx',
      'Lindahls/Views/.editorconfig', 'Lindahls/Views/x.globalconfig', 'Lindahls/wwwroot/global.json', 'Lindahls/Views/web.config']) {
      assert.deepEqual(rulesOf(check([{ path, status: 'A', added: 1, removed: 0 }])), ['denied-path'], path);
    }
  });

  it('refuses what runs in every backoffice user\'s browser, and what makes git read a file differently', () => {
    for (const path of ['Lindahls/wwwroot/App_Plugins/x/umbraco-package.json', 'Lindahls/wwwroot/App_Plugins/x/main.js', 'Lindahls/wwwroot/umbraco-package.json', 'Lindahls/wwwroot/umbraco/login.js',
      'Lindahls/Views/.gitattributes', 'Lindahls/wwwroot/.gitattributes']) {
      assert.deepEqual(rulesOf(check([{ path, status: 'A', added: 1, removed: 0 }])), ['denied-path'], path);
    }
  });

  it('still allows what the agent is for', () => {
    for (const path of ['Lindahls/Views/Home.cshtml', 'Lindahls/Views/Partials/Hero.cshtml', 'Lindahls/wwwroot/css/site.css', 'Lindahls/wwwroot/js/menu.js', 'Lindahls/wwwroot/img/logo.svg', 'Lindahls/wwwroot/img/logo.png']) {
      assert.equal(check([{ path, status: 'M', added: 2, removed: 1 }]).ok, true, path);
    }
  });
});

describe('a file that git reads as binary is not read at all, so it has to be a picture or a font', () => {
  const binary = (path) => ({ path, status: 'A', added: null, removed: null });

  it('refuses a binary file that is a view, a script, a style or a type this does not know', () => {
    for (const path of ['Lindahls/Views/Home.cshtml', 'Lindahls/wwwroot/js/x.js', 'Lindahls/wwwroot/css/x.css', 'Lindahls/wwwroot/x.json', 'Lindahls/wwwroot/x.svg', 'Lindahls/wwwroot/x.dll', 'Lindahls/wwwroot/x']) {
      assert.deepEqual(rulesOf(check([binary(path)])), ['binary-file'], path);
    }
  });

  it('looks at the end of the name, not the middle: a script that has a picture\'s name in it is still a script', () => {
    for (const path of ['Lindahls/Views/Home.png.cshtml', 'Lindahls/wwwroot/js/x.png.js', 'Lindahls/wwwroot/img/a.png.exe', 'Lindahls/wwwroot/img/png']) {
      assert.deepEqual(rulesOf(check([{ path, status: 'A', added: null, removed: null }])), ['binary-file'], path);
    }
  });

  it('lets a binary file be deleted whatever it is: nothing is added, so there is nothing to read', () => {
    assert.equal(check([{ path: 'Lindahls/Views/Old.cshtml', status: 'D', added: null, removed: null }]).ok, true);
  });

  it('lets a picture or a font be binary, at the price of a hundred lines each', () => {
    for (const path of ['Lindahls/wwwroot/img/a.png', 'Lindahls/wwwroot/img/a.JPG', 'Lindahls/wwwroot/img/a.jpeg', 'Lindahls/wwwroot/img/a.gif', 'Lindahls/wwwroot/img/a.webp', 'Lindahls/wwwroot/img/a.avif',
      'Lindahls/wwwroot/img/a.ico', 'Lindahls/wwwroot/fonts/a.woff', 'Lindahls/wwwroot/fonts/a.woff2', 'Lindahls/wwwroot/fonts/a.ttf', 'Lindahls/wwwroot/fonts/a.otf']) {
      assert.equal(check([binary(path)]).ok, true, path);
    }
    assert.deepEqual(rulesOf(check(Array.from({ length: 5 }, (_, i) => binary(`Lindahls/wwwroot/img/${i}.png`)))), ['too-large']);
  });

  it('on a real repository: a NUL byte in a view makes git call it binary, and the change is refused instead of unread', () => {
    const repo = makeRepo({ 'Lindahls/Views/Home.cshtml': 'a\nb\n' });
    branch(repo, 'nulbyte', { 'Lindahls/Views/Home.cshtml': 'a\nb\n@{ System.IO.File.Delete("x"); }\n\u0000\n' });
    const files = collectDiff({ repoDir: repo, base: 'main', head: 'nulbyte' });
    assert.deepEqual(rulesOf(check(files)), ['binary-file']);
  });

  it('on a real repository: a .gitattributes that turns the diff off for views is refused, and so is what it hid', () => {
    const repo = makeRepo({ 'Lindahls/Views/Home.cshtml': 'a\nb\n' });
    branch(repo, 'attr', {
      'Lindahls/Views/.gitattributes': '*.cshtml -diff\n',
      'Lindahls/Views/Home.cshtml': 'a\nb\n@{ System.Diagnostics.Process.Start("x"); }\nghp_0123456789abcdefghijklmnopqrstuvwxyzAB\n',
    });
    git(repo, 'checkout', '-q', 'attr'); // as in the jobs: the tree that is looked at is the change's, so its attributes apply
    const result = check(collectDiff({ repoDir: repo, base: 'main', head: 'attr' }));
    assert.equal(result.ok, false);
    assert.ok(rulesOf(result).includes('denied-path'));
    assert.ok(rulesOf(result).includes('binary-file'), 'the view git would not show is refused, not waved through as a hundred lines');
  });
});

describe('a long line is read to its end, and counts for what it is', () => {
  const pad = ' '.repeat(2100);

  it('finds server code and a key after more than 2000 characters', () => {
    assert.ok(rulesOf(check([view(`<p></p>${pad}@{ System.IO.File.Delete("x"); }`)])).includes('server-code'));
    assert.ok(rulesOf(check([view(`<p></p>${pad}sk-ant-0123456789abcdefghijklmnopqrstuvwxyz`)])).includes('secret'));
    assert.ok(rulesOf(check([view(`<p></p>${pad}<PackageReference Include="X" />`, 'Lindahls/wwwroot/x.js')])).includes('new-dependency'));
  });

  it('is too much when it is hundreds of kilobytes on one line, although git counts it as one line', () => {
    const result = check([view('x'.repeat(200_000), 'Lindahls/wwwroot/js/min.js', { added: 1 })]);
    assert.ok(rulesOf(result).includes('too-large'), JSON.stringify(result));
    assert.equal(check([view('x'.repeat(2_000), 'Lindahls/wwwroot/js/min.js')]).ok, true);
  });

  it('allows exactly as many characters as the cap has lines of 250, and not one more', () => {
    const limit = DEFAULT_RULES.maxChangedLines * 250;
    assert.equal(check([view('x'.repeat(limit), 'Lindahls/wwwroot/js/min.js')]).ok, true);
    assert.ok(rulesOf(check([view('x'.repeat(limit + 1), 'Lindahls/wwwroot/js/min.js')])).includes('too-large'));
  });

  it('counts the characters of all lines together, so that many long lines do not add up to a pass', () => {
    const lines = Array.from({ length: 200 }, (_, i) => ({ line: i + 1, text: 'y'.repeat(1000) }));
    assert.ok(rulesOf(check([{ path: 'Lindahls/wwwroot/js/a.js', status: 'A', added: 200, removed: 0, addedLines: lines }])).includes('too-large'));
  });
});

describe('what a view has no business with, beyond the disk and the network', () => {
  const flagged = [
    '@inject Microsoft.Extensions.Configuration.IConfiguration Config',
    '@inject IContentService Content',
    '@{ var s = Context.RequestServices.GetRequiredService<IContentService>(); }',
    '@{ var s = ViewContext.HttpContext.RequestServices.GetService(typeof(IContentService)); }',
    '@{ IServiceProvider p = null; }',
    '@{ var t = Type.GetType("Sys" + "tem.IO.File"); }',
    '@{ var t = typeof(object).Assembly.GetType("Sys" + "tem.IO.File"); }',
    '@{ var config = IConfiguration; }',
    '@{ var e = (IWebHostEnvironment)null; }',
    '@{ var e = (IHostEnvironment)null; }',
    '@{ IHostApplicationLifetime l = null; }',
    '@{ IConfigurationRoot r = null; }',
    '@{ var p = ServiceProvider; }',
    '@{ var s = Context.RequestServices; }',
    '@{ var s = provider.GetRequiredService<IThing>(); }',
    '@{ var s = provider.GetService<IThing>(); }',
    '@{ var a = typeof(object).Assembly; }',
    '@{ var o = typeof(Thing).Assembly.CreateInstance("x"); }',
  ];

  for (const text of flagged) {
    it(`refuses: ${text.slice(0, 70)}`, () => {
      assert.ok(rulesOf(check([view(text)])).includes('server-code'), text);
    });
  }

  it('passes the code an ordinary Umbraco view has', () => {
    for (const text of [
      '@inherits Umbraco.Cms.Web.Common.Views.UmbracoViewPage',
      '@using Umbraco.Cms.Core.Models.PublishedContent',
      '@{ Layout = "_Layout.cshtml"; var items = Model.Children().Where(x => x.IsVisible()); }',
      '<h1>@Model.Value("title")</h1>',
      '@await Html.PartialAsync("Hero", Model)',
      '@foreach (var item in Umbraco.ContentAtRoot()) { <a href="@item.Url()">@item.Name</a> }',
      '<img src="@Url.Content("~/img/logo.svg")" alt="Logo" />',
    ]) {
      assert.equal(check([view(text)]).ok, true, text);
    }
  });
});

describe('rules that are not rules, whatever way they are wrong, are refused as rules and never thrown at', () => {
  const files = [{ path: 'Lindahls/Views/Home.cshtml', status: 'M', added: 1, removed: 0 }];

  it('has a narrowing list that is a non-empty list of text', () => {
    for (const within of ['x', [], [1], {}, null]) {
      const result = checkDiff({ files, rules: { ...DEFAULT_RULES, within }, newDependencies: false });
      assert.deepEqual(rulesOf(result), ['bad-rules'], JSON.stringify(within));
    }
    assert.equal(checkDiff({ files, rules: { ...DEFAULT_RULES, within: ['**/Views/**'] }, newDependencies: false }).ok, true);
    assert.equal(checkDiff({ files, rules: { ...DEFAULT_RULES }, newDependencies: false }).ok, true, 'and none at all is the kit\'s own');
  });
});

describe('the rules the site sends can only narrow what the kit allows', () => {
  it('does not widen the allowed folders: a path outside the kit\'s allowlist stays refused whatever the brief says', () => {
    const rules = effectiveRules({ allow: ['**'], deny: [], maxChangedLines: 400 });
    const result = check([{ path: 'Lindahls/Services/Thing.txt', status: 'A', added: 1, removed: 0 }], rules);
    assert.deepEqual(rulesOf(result), ['not-allowed']);
  });

  it('narrows: a path the kit allows but the brief does not is refused', () => {
    const rules = effectiveRules({ allow: ['**/Views/**'], deny: [], maxChangedLines: 400 });
    assert.deepEqual(rulesOf(check([{ path: 'Lindahls/wwwroot/css/x.css', status: 'M', added: 1, removed: 0 }], rules)), ['not-allowed']);
    assert.equal(check([{ path: 'Lindahls/Views/Home.cshtml', status: 'M', added: 1, removed: 0 }], rules).ok, true);
  });

  it('is the same as the kit\'s own when the brief says what the kit says', () => {
    const rules = effectiveRules({ allow: [...DEFAULT_RULES.allow], deny: [], maxChangedLines: 400 });
    assert.equal(check([{ path: 'Lindahls/wwwroot/css/x.css', status: 'M', added: 1, removed: 0 }], rules).ok, true);
    assert.deepEqual(rules.deny, [...DEFAULT_RULES.deny]);
  });
});
