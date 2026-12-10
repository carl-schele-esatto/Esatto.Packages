import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/lang/en';

// The manifest is static JSON that Umbraco loads; nothing type-checks it, so these tests keep it honest.
const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8');

interface Extension {
  type: string;
  alias: string;
  element?: string;
  js?: string;
  api?: string;
  conditions?: { alias: string; match: string }[];
}

const manifest = JSON.parse(read('../public/umbraco-package.json')) as { extensions: Extension[] };
const viteConfig = read('../vite.config.ts');
const PACKAGE_FOLDER = '/App_Plugins/Esatto.Umbraco.Backoffice.DevOps/';

const scriptPaths = (): string[] =>
  manifest.extensions.flatMap((extension) => [extension.element, extension.js, extension.api]).filter((path): path is string => typeof path === 'string');

describe('umbraco-package.json', () => {
  it('section view is registered for the DevOps section', () => {
    const view = manifest.extensions.find((extension) => extension.type === 'sectionView');

    expect(view?.conditions?.[0]?.match).toBe('Esatto.DevOps');
  });

  it('registers a modal for every token alias in modals.ts', () => {
    const aliases = [...read('../src/modals.ts').matchAll(/'(Esatto\.DevOps\.Modal\.[A-Za-z]+)'/g)].map((match) => match[1]);
    const modals = manifest.extensions.filter((extension) => extension.type === 'modal').map((extension) => extension.alias);

    expect(aliases.length).toBe(2);
    for (const alias of aliases) {
      expect(modals, alias).toContain(alias);
    }
  });

  it('every element or js path is under the package folder and ends in .js', () => {
    expect(scriptPaths().length).toBeGreaterThan(0);
    for (const path of scriptPaths()) {
      expect(path.startsWith(PACKAGE_FOLDER)).toBe(true);
      expect(path.endsWith('.js')).toBe(true);
    }
  });

  it('every element path has a matching entry in vite.config.ts', () => {
    for (const path of scriptPaths()) {
      const entryName = path.slice(PACKAGE_FOLDER.length, -'.js'.length);
      expect(viteConfig).toContain(`'${entryName}'`);
    }
  });
});

describe('the section views', () => {
  interface View extends Extension {
    elementName?: string;
    weight?: number;
    meta?: { label?: string; pathname?: string; icon?: string };
  }
  const views = manifest.extensions.filter((extension) => extension.type === 'sectionView') as View[];
  const view = (alias: string): View | undefined => views.find((candidate) => candidate.alias === alias);

  it('are the Board, TicTac and Notifications tabs, each with its own pathname and weight, in that order', () => {
    expect(views.map((candidate) => candidate.alias)).toEqual(['Esatto.DevOps.Board', 'Esatto.DevOps.TicTac', 'Esatto.DevOps.Notifications']);
    expect(new Set(views.map((candidate) => candidate.meta?.pathname)).size).toBe(views.length);
    expect(new Set(views.map((candidate) => candidate.weight)).size).toBe(views.length);

    const weights = views.map((candidate) => candidate.weight ?? 0);
    expect(weights).toEqual([...weights].sort((a, b) => b - a));
  });

  it('all show only in the DevOps section', () => {
    for (const candidate of views) {
      expect(candidate.conditions, candidate.alias).toEqual([{ alias: 'Umb.Condition.SectionAlias', match: 'Esatto.DevOps' }]);
    }
  });

  it('the Notifications tab is registered as the third tab', () => {
    const notifications = view('Esatto.DevOps.Notifications');

    expect(notifications).toMatchObject({
      type: 'sectionView',
      name: 'Esatto DevOps Notifications',
      element: `${PACKAGE_FOLDER}devops-notifications-view.js`,
      elementName: 'esatto-devops-notifications-view',
      weight: 80,
      meta: { label: '#esattoDevOps_notificationsTab', pathname: 'notifications', icon: 'icon-message' },
    });
    expect(notifications?.weight).toBeLessThan(view('Esatto.DevOps.TicTac')?.weight ?? 0);
  });

  it('the element the Notifications tab names is defined by its source file, which is built', () => {
    const source = read('../src/devops-notifications-view.element.ts');

    expect(source).toContain("@customElement('esatto-devops-notifications-view')");
    expect(viteConfig).toContain("'devops-notifications-view': 'src/devops-notifications-view.element.ts'");
  });

  it('every tab label is a text the English file has', () => {
    const texts = en.esattoDevOps as Record<string, string>;
    for (const candidate of views) {
      const key = /^#esattoDevOps_(\w+)$/.exec(candidate.meta?.label ?? '')?.[1];
      expect(key, candidate.alias).toBeTruthy();
      expect(texts[key as string], candidate.alias).toBeTruthy();
    }
    expect(texts.notificationsTab).toBe('Notifications');
  });
});

describe('the picture extension', () => {
  const picture = manifest.extensions.find((extension) => extension.type === 'tiptapExtension');

  it('is registered as a Tiptap extension under the alias the editor asks for', () => {
    const config = read('../src/rich-text-config.ts');

    expect(picture?.alias).toBeTruthy();
    expect(config).toContain(`'${picture?.alias}'`);
  });

  it('points at a script that is built', () => {
    expect(picture?.api).toMatch(/\.js$/);
    expect(viteConfig).toContain(`'${picture?.api?.slice(PACKAGE_FOLDER.length, -'.js'.length)}'`);
  });
});
