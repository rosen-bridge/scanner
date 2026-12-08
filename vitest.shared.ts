import path from 'node:path';
import { defineConfig } from 'vitest/config';

const mode = process.argv.some((arg) => arg.includes('--merge-reports'))
  ? 'merge'
  : process.argv.includes('--coverage')
    ? 'coverage'
    : 'test';

export default defineConfig({
  test: {
    globals: true,
    passWithNoTests: mode === 'merge',
    ...(mode === 'coverage' &&
      process.env.CI === 'true' && {
        reporters: ['default', 'blob'],
        outputFile: {
          blob: path.resolve(
            import.meta.dirname,
            '.vitest-reports',
            `${path.basename(process.cwd())}.json`,
          ),
        },
      }),
    coverage: {
      all: true,
      provider: 'istanbul',
      reporter: mode === 'merge' ? ['text', 'cobertura'] : 'cobertura',
      reportsDirectory: './coverage',
    },
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
  },
});
