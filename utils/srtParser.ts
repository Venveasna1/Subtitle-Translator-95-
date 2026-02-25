
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { SrtBlock } from '../types';

export const parseSrt = (content: string): SrtBlock[] => {
  if (!content || content.trim().length === 0) {
    throw new Error('The file is empty. Please upload a valid subtitle file.');
  }

  const blocks: SrtBlock[] = [];
  let blockIndex = 1;

  // Check for ASS format
  if (content.includes('[Events]') && content.includes('Dialogue:')) {
    const lines = content.split(/\r?\n/);
    let inEvents = false;
    let format: string[] = [];
    
    for (const line of lines) {
      if (line.startsWith('[Events]')) {
        inEvents = true;
        continue;
      }
      if (inEvents && line.startsWith('Format:')) {
        format = line.substring(7).split(',').map(s => s.trim());
        continue;
      }
      if (inEvents && line.startsWith('Dialogue:')) {
        const values = line.substring(9).split(',');
        const startIndex = format.indexOf('Start');
        const endIndex = format.indexOf('End');
        const textIndex = format.indexOf('Text');
        
        if (startIndex !== -1 && endIndex !== -1 && textIndex !== -1) {
            const start = values[startIndex].trim();
            const end = values[endIndex].trim();
            const text = values.slice(textIndex).join(',').replace(/\\N/g, '\n').replace(/\{.*?\}/g, '').trim();
            blocks.push({
                index: String(blockIndex++),
                timestamp: `${start} --> ${end}`,
                text
            });
        }
      }
    }
    if (blocks.length > 0) return blocks;
  }

  // Handle SRT and VTT
  const rawBlocks = content.trim().split(/\n\s*\r?\n/);

  for (let i = 0; i < rawBlocks.length; i++) {
    const raw = rawBlocks[i];
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l !== '');
    
    // Find the line with '-->'
    const timeLineIndex = lines.findIndex(l => l.includes('-->'));
    
    if (timeLineIndex !== -1) {
      const timestamp = lines[timeLineIndex];
      const text = lines.slice(timeLineIndex + 1).join('\n').trim();
      
      // If there is a line before the timestamp, it might be the index
      let index = timeLineIndex > 0 ? lines[0] : String(blockIndex);
      
      // Ignore WEBVTT header
      if (index === 'WEBVTT') {
        continue;
      }
      
      blocks.push({ index, timestamp, text });
      blockIndex++;
    }
  }

  if (blocks.length === 0) {
    throw new Error('No valid subtitle blocks found. The file may be corrupt or in an unsupported format.');
  }

  return blocks;
};

export const stringifySrt = (blocks: SrtBlock[]): string => {
  return blocks
    .map((b) => `${b.index}\n${b.timestamp}\n${b.translatedText || b.text}`)
    .join('\n\n');
};
