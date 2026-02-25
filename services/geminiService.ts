
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { GoogleGenAI } from '@google/genai';
import { SrtBlock } from '../types';

export const translateSrtBlocks = async (
  blocks: SrtBlock[],
  onProgress: (translatedBlock: SrtBlock, index: number) => void
): Promise<SrtBlock[]> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  const chunkSize = 15;
  const translatedBlocks: SrtBlock[] = [...blocks];
  let failureCount = 0;

  for (let i = 0; i < blocks.length; i += chunkSize) {
    const chunk = blocks.slice(i, i + chunkSize);
    const prompt = `Translate the following subtitle text segments into natural, fluent Khmer. 
    Maintain the numbering. Do not translate the segment numbers.
    Format your response as a JSON array of strings, where each string is the translation of the corresponding segment.
    
    Segments:
    ${chunk.map((b, idx) => `${idx + 1}: ${b.text}`).join('\n')}`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: prompt,
        config: {
          systemInstruction: 'You are an expert movie subtitle translator specialized in English to Khmer. Use natural, conversational Khmer that fits the context of cinema. Keep the meaning accurate but adapt cultural nuances for a Cambodian audience.',
          responseMimeType: 'application/json'
        },
      });

      const text = response.text;
      if (!text) throw new Error('Empty response from AI');
      
      const translations = JSON.parse(text);
      
      chunk.forEach((block, idx) => {
        const absoluteIndex = i + idx;
        const translatedText = translations[idx] || block.text;
        translatedBlocks[absoluteIndex] = {
          ...block,
          translatedText: translatedText
        };
        onProgress(translatedBlocks[absoluteIndex], absoluteIndex);
      });

    } catch (error: any) {
      console.error('Translation error for chunk:', i, error);
      failureCount++;
      
      // Check for specific API errors
      if (error.message?.includes('429')) {
        throw new Error('Rate limit exceeded. Please wait a moment before trying again.');
      }
      if (error.message?.includes('safety')) {
        throw new Error('The translation was blocked by safety filters. The content might be too sensitive.');
      }

      // Fallback for individual chunk failures to keep the process moving if possible
      chunk.forEach((block, idx) => {
        const absoluteIndex = i + idx;
        onProgress(translatedBlocks[absoluteIndex], absoluteIndex);
      });

      // If too many chunks fail, stop the whole process
      if (failureCount > 3) {
        throw new Error('Multiple translation attempts failed. Please check your internet connection or try a different file.');
      }
    }
  }

  return translatedBlocks;
};
