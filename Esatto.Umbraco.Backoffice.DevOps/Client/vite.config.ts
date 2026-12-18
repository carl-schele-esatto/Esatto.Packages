import { defineConfig } from 'vite';

// The DevOps section's elements and English texts, built into the package's wwwroot. public/umbraco-package.json is copied in.
export default defineConfig({
  build: {
    lib: {
      entry: {
        'devops-board-view': 'src/devops-board-view.element.ts',
        'devops-tictac-view': 'src/devops-tictac-view.element.ts',
        'devops-notifications-view': 'src/devops-notifications-view.element.ts',
        'devops-agent-view': 'src/devops-agent-view.element.ts',
        'devops-ticket-modal': 'src/devops-ticket-modal.element.ts',
        'devops-board-settings-modal': 'src/devops-board-settings-modal.element.ts',
        'devops-picture-paste': 'src/picture-paste.tiptap-api.ts',
        'devops-is-esatto-condition': 'src/devops-is-esatto-condition.ts',
        'lang/en': 'src/lang/en.ts',
        'lang/sv': 'src/lang/sv.ts',
      },
      formats: ['es'],
      // Must match the element and js paths in public/umbraco-package.json.
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    outDir: '../wwwroot/App_Plugins/Esatto.Umbraco.Backoffice.DevOps',
    emptyOutDir: true, // public/umbraco-package.json is copied in afterwards
    sourcemap: true,
    rollupOptions: {
      external: [/^@umbraco/],
      // No content hash in chunk names, so a rebuild never leaves the package pointing at a file that no longer exists.
      output: { chunkFileNames: '[name].js' },
    },
  },
});
