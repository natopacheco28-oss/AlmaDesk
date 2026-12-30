import type { AlmaApi } from '../shared/api.js';

export {};

declare global {
  interface Window {
    alma: AlmaApi;
  }
}
