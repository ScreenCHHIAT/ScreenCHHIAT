import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { IPC_CHANNELS } from '../src/shared/ipc';

describe('Preload script sandbox compatibility', () => {
  it('has zero runtime imports outside electron so sandboxed preload succeeds', () => {
    const preloadPath = path.resolve(__dirname, '../src/preload/index.ts');
    const src = fs.readFileSync(preloadPath, 'utf8');
    const codeOnly = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const runtimeImports = codeOnly
      .split(/\r?\n/)
      .filter((line) => /^\s*import\s+(?!type\b)/.test(line));
    expect(runtimeImports).toEqual(["import { contextBridge, ipcRenderer } from 'electron';"]);
    expect(codeOnly).not.toMatch(/\brequire\s*\(/);
  });

  it('matches every IPC channel constant in src/shared/ipc.ts', () => {
    const preloadPath = path.resolve(__dirname, '../src/preload/index.ts');
    const src = fs.readFileSync(preloadPath, 'utf8');
    for (const [key, value] of Object.entries(IPC_CHANNELS)) {
      expect(src).toContain(`${key}: '${value}'`);
    }
  });
});
