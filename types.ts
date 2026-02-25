
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

export enum AppState {
  IDLE,
  PARSING,
  TRANSLATING,
  SUCCESS,
  ERROR,
}

export interface SrtBlock {
  index: string;
  timestamp: string;
  text: string;
  translatedText?: string;
}

export interface TranslationState {
  blocks: SrtBlock[];
  progress: number;
  totalBlocks: number;
  fileName: string;
}
