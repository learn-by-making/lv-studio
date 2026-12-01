import type { Options } from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

export function quelleReact(command: 'serve' | 'build'): Options;
export function quelleKlick(): Plugin;
