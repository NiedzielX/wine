/** Vite's `import.meta.glob` (source text of files with `query: '?raw'`), used by the structural tests. */
interface ImportMeta {
  glob<T = unknown>(patterns: string | string[], options: { query?: string; import?: string; eager: true }): Record<string, T>;
}
