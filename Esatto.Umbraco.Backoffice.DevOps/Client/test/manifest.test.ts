import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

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
