/// <reference types="vite/client" />
import { WindowApi } from '../shared/ipc';

declare global {
  interface Window {
    api: WindowApi;
  }
}
