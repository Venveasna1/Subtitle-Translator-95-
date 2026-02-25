
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import React, { useState, useCallback, useRef } from 'react';
import { AppState, SrtBlock, TranslationState } from './types';
import { parseSrt, stringifySrt } from './utils/srtParser';
import { translateSrtBlocks } from './services/geminiService';
import { generateKhmerSpeech } from './services/ttsService';
import { audioBufferToWav } from './utils/wavEncoder';
import { 
  FileImageIcon, 
  DownloadIcon, 
  ArrowPathIcon, 
  SparklesIcon,
  XMarkIcon,
  PlusIcon,
  SpeakerIcon,
  LoaderIcon,
  FileAudioIcon,
  BoldIcon,
  ItalicIcon,
  UndoIcon,
  RedoIcon,
  TextModeIcon
} from './components/icons';

const App: React.FC = () => {
  const [appState, setAppState] = useState<AppState>(AppState.IDLE);
  const [translation, setTranslation] = useState<TranslationState | null>(null);
  const [history, setHistory] = useState<SrtBlock[][]>([]);
  const [future, setFuture] = useState<SrtBlock[][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [downloadingAudioIndex, setDownloadingAudioIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const textareaRefs = useRef<(HTMLTextAreaElement | null)[]>([]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);

    // Size check: limit to 5MB
    if (file.size > 5 * 1024 * 1024) {
      setError('File is too large. Please upload a subtitle file smaller than 5MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const allowedExtensions = ['.srt', '.vtt', '.ass', '.sub', '.txt'];
    const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));
    if (!allowedExtensions.includes(ext)) {
      setError('Invalid file type. Please upload a valid subtitle file (.srt, .vtt, .ass, .sub, .txt)');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setAppState(AppState.PARSING);

    const reader = new FileReader();
    reader.onerror = () => {
      setError('Failed to read the file. It might be locked or corrupt.');
      setAppState(AppState.IDLE);
    };

    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const blocks = parseSrt(content);
        
        setTranslation({
          blocks,
          progress: 0,
          totalBlocks: blocks.length,
          fileName: file.name
        });
        
        startTranslation(blocks, file.name);
      } catch (err: any) {
        setError(err.message || 'An unexpected error occurred while parsing the file.');
        setAppState(AppState.IDLE);
      }
    };
    reader.readAsText(file);
  };

  const startTranslation = async (blocks: SrtBlock[], fileName: string) => {
    setAppState(AppState.TRANSLATING);
    
    try {
      await translateSrtBlocks(blocks, (translated, index) => {
        setTranslation(prev => {
          if (!prev) return null;
          const newBlocks = [...prev.blocks];
          newBlocks[index] = translated;
          return {
            ...prev,
            blocks: newBlocks,
            progress: Math.round(((index + 1) / prev.totalBlocks) * 100)
          };
        });
      });

      setAppState(AppState.SUCCESS);
    } catch (err: any) {
      setError(err.message || 'The translation process was interrupted.');
      setAppState(AppState.ERROR);
    }
  };

  const saveToHistory = useCallback(() => {
    if (!translation) return;
    // Store deep copy of current blocks
    setHistory(prev => [...prev, JSON.parse(JSON.stringify(translation.blocks))].slice(-30));
    setFuture([]);
  }, [translation]);

  const handleUndo = useCallback(() => {
    if (history.length === 0 || !translation) return;
    const previous = history[history.length - 1];
    setFuture(prev => [JSON.parse(JSON.stringify(translation.blocks)), ...prev]);
    setHistory(prev => prev.slice(0, -1));
    setTranslation(prev => prev ? { ...prev, blocks: previous } : null);
  }, [history, translation]);

  const handleRedo = useCallback(() => {
    if (future.length === 0 || !translation) return;
    const next = future[0];
    setHistory(prev => [...prev, JSON.parse(JSON.stringify(translation.blocks))]);
    setFuture(prev => prev.slice(1));
    setTranslation(prev => prev ? { ...prev, blocks: next } : null);
  }, [future, translation]);

  const handleBlockChange = (index: number, newText: string) => {
    if (!translation) return;
    saveToHistory();
    setTranslation(prev => {
      if (!prev) return null;
      const newBlocks = [...prev.blocks];
      newBlocks[index] = { ...newBlocks[index], translatedText: newText };
      return {
        ...prev,
        blocks: newBlocks
      };
    });
  };

  const applyFormatting = (index: number, tag: 'b' | 'i') => {
    const textarea = textareaRefs.current[index];
    if (!textarea || !translation) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = translation.blocks[index].translatedText || "";
    const selected = text.substring(start, end);
    const before = text.substring(0, start);
    const after = text.substring(end);

    const openTag = `<${tag}>`;
    const closeTag = `</${tag}>`;
    
    let newText = "";
    if (selected.startsWith(openTag) && selected.endsWith(closeTag)) {
        // Simple toggle off if selected exactly the tag content
        newText = before + selected.substring(openTag.length, selected.length - closeTag.length) + after;
    } else {
        newText = before + openTag + selected + closeTag + after;
    }

    handleBlockChange(index, newText);
    
    // Maintain focus and update selection
    setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start, end + openTag.length + closeTag.length);
    }, 0);
  };

  const handleSpeak = async (index: number, text: string) => {
    if (playingIndex !== null) return;
    setPlayingIndex(index);

    try {
      const audioBuffer = await generateKhmerSpeech(text);
      
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      
      const source = audioContextRef.current.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContextRef.current.destination);
      source.onended = () => setPlayingIndex(null);
      source.start();
    } catch (err) {
      console.error('TTS Error:', err);
      setError('Voice generation failed. Please check your internet connection.');
      setPlayingIndex(null);
    }
  };

  const handleDownloadBlockAudio = async (index: number, text: string) => {
    if (downloadingAudioIndex !== null) return;
    setDownloadingAudioIndex(index);

    try {
      const audioBuffer = await generateKhmerSpeech(text);
      const wavBlob = audioBufferToWav(audioBuffer);
      const url = URL.createObjectURL(wavBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `subtitle_${index + 1}_khmer.wav`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Audio Download Error:', err);
      setError('Failed to generate audio file for download.');
    } finally {
      setDownloadingAudioIndex(null);
    }
  };

  const handleDownload = () => {
    if (!translation) return;
    const srtContent = stringifySrt(translation.blocks);
    const blob = new Blob([srtContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const originalName = translation.fileName.replace(/\.[^/.]+$/, "");
    a.download = `[Khmer]_${originalName}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadText = () => {
    if (!translation) return;
    
    // Extract only translated text and strip HTML formatting tags
    const cleanTexts = translation.blocks.map(b => 
      (b.translatedText || b.text).replace(/<\/?[bi]>/g, '').trim()
    );
    
    let textContent = "";
    for (let i = 0; i < cleanTexts.length; i += 3) {
      const group = cleanTexts.slice(i, i + 3);
      textContent += group.join(' ') + '\n';
    }
      
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const originalName = translation.fileName.replace(/\.[^/.]+$/, "");
    a.download = `[Khmer]_${originalName}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    setAppState(AppState.IDLE);
    setTranslation(null);
    setHistory([]);
    setFuture([]);
    setError(null);
    setPlayingIndex(null);
    setDownloadingAudioIndex(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="min-h-screen bg-[#0a0a0c] text-gray-100 flex flex-col font-sans">
      <header className="py-8 flex flex-col items-center border-b border-gray-800/50 bg-[#0d0d10]/80 backdrop-blur-md sticky top-0 z-20">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-indigo-600/20 rounded-lg">
            <FileImageIcon className="w-8 h-8 text-indigo-400" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">
            Universal Subtitle Translator
          </h1>
        </div>
        <p className="text-gray-500 text-sm">Powered by Gemini AI Studio • Audio Enabled</p>
      </header>

      <main className="max-w-5xl w-full mx-auto p-6 flex-grow flex flex-col">
        {(appState === AppState.IDLE || appState === AppState.ERROR) && (
          <div className="flex-grow flex flex-col items-center justify-center">
            <div 
              onClick={() => fileInputRef.current?.click()}
              className="w-full max-w-xl aspect-[16/9] border-2 border-dashed border-gray-800 rounded-3xl flex flex-col items-center justify-center gap-4 hover:border-indigo-500/50 hover:bg-indigo-500/5 cursor-pointer transition-all group"
            >
              <div className="p-4 bg-gray-900 rounded-full group-hover:scale-110 transition-transform">
                <PlusIcon className="w-10 h-10 text-gray-500 group-hover:text-indigo-400" />
              </div>
              <div className="text-center">
                <p className="text-xl font-medium text-gray-300">Upload your subtitle file</p>
                <p className="text-gray-500 mt-1">Supports .srt, .vtt, .ass, .sub, .txt</p>
              </div>
              <input 
                type="file" 
                ref={fileInputRef} 
                className="hidden" 
                accept=".srt,.vtt,.ass,.sub,.txt" 
                onChange={handleFileUpload}
              />
            </div>
            {error && (
              <div className="mt-6 p-4 max-w-xl w-full bg-red-900/20 border border-red-500/50 rounded-xl text-red-400 flex items-start gap-3 animate-in fade-in slide-in-from-top-2">
                <div className="mt-0.5">
                  <XMarkIcon className="w-5 h-5 flex-shrink-0" />
                </div>
                <div className="flex flex-col gap-1">
                  <p className="font-semibold text-sm">Error</p>
                  <p className="text-sm opacity-90">{error}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {(appState === AppState.TRANSLATING || appState === AppState.SUCCESS) && translation && (
          <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
            {error && (
              <div className="p-3 bg-red-900/20 border border-red-500/30 rounded-xl text-red-400 text-xs flex items-center gap-2">
                <XMarkIcon className="w-4 h-4" />
                <span>Notice: {error}</span>
                <button onClick={() => setError(null)} className="ml-auto text-red-300 hover:text-white underline">Dismiss</button>
              </div>
            )}
            
            <div className="bg-[#121217] border border-gray-800 rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between shadow-xl gap-6">
              <div className="flex flex-col gap-1 w-full md:w-auto">
                <h2 className="text-lg font-semibold text-gray-200 truncate max-w-md">
                  {translation.fileName}
                </h2>
                <div className="flex items-center gap-3">
                  <div className="w-48 h-2 bg-gray-800 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-indigo-500 transition-all duration-300" 
                      style={{ width: `${translation.progress}%` }}
                    />
                  </div>
                  <span className="text-xs text-gray-400 font-mono">{translation.progress}%</span>
                </div>
              </div>

              <div className="flex items-center gap-3 w-full md:w-auto overflow-x-auto pb-2 md:pb-0 scrollbar-hide">
                {appState === AppState.SUCCESS && (
                  <>
                    <button 
                      onClick={handleDownload}
                      className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-medium transition-all active:scale-95 shadow-lg shadow-indigo-500/20 flex-shrink-0"
                      title="Download full subtitle with timecodes"
                    >
                      <DownloadIcon className="w-5 h-5" />
                      Subtitle
                    </button>
                    <button 
                      onClick={handleDownloadText}
                      className="flex items-center gap-2 px-5 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-xl font-medium transition-all active:scale-95 shadow-lg flex-shrink-0"
                      title="Download plain text only"
                    >
                      <TextModeIcon className="w-5 h-5" />
                      Text
                    </button>
                  </>
                )}
                <button 
                  onClick={reset}
                  className="p-2.5 bg-gray-800 hover:bg-gray-700 text-gray-400 rounded-xl transition-all flex-shrink-0"
                  title="Translate another file"
                >
                  <ArrowPathIcon className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 h-[65vh] overflow-hidden">
              <div className="bg-[#121217] border border-gray-800 rounded-2xl overflow-y-auto p-4 custom-scrollbar">
                <div className="text-xs font-bold text-gray-600 uppercase tracking-widest mb-4 sticky top-0 bg-[#121217] py-2 z-10 border-b border-gray-800/50">Original</div>
                {translation.blocks.map((block, idx) => (
                  <div key={idx} className="mb-4 pb-4 border-b border-gray-800 last:border-0 group">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[10px] font-mono text-indigo-500">{block.index}</span>
                      <span className="text-[10px] font-mono text-gray-600">{block.timestamp}</span>
                    </div>
                    <p className="text-sm text-gray-400 leading-relaxed">{block.text}</p>
                  </div>
                ))}
              </div>
              <div className="bg-[#121217] border border-gray-800 rounded-2xl overflow-y-auto p-4 custom-scrollbar bg-indigo-500/[0.01]">
                <div className="text-xs font-bold text-indigo-400 uppercase tracking-widest mb-4 sticky top-0 bg-[#121217] py-2 z-10 border-b border-gray-800/50 flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <span>Khmer Translation</span>
                    <div className="flex items-center gap-1 border-l border-gray-800 pl-4">
                        <button 
                            onClick={handleUndo} 
                            disabled={history.length === 0}
                            className={`p-1 rounded hover:bg-gray-800 transition-colors ${history.length === 0 ? 'opacity-30' : 'text-gray-400 hover:text-white'}`}
                            title="Undo (Ctrl+Z)"
                        >
                            <UndoIcon className="w-4 h-4" />
                        </button>
                        <button 
                            onClick={handleRedo} 
                            disabled={future.length === 0}
                            className={`p-1 rounded hover:bg-gray-800 transition-colors ${future.length === 0 ? 'opacity-30' : 'text-gray-400 hover:text-white'}`}
                            title="Redo (Ctrl+Y)"
                        >
                            <RedoIcon className="w-4 h-4" />
                        </button>
                    </div>
                  </div>
                  <span className="text-[10px] lowercase text-gray-500 font-normal">(Edit, Format & Export)</span>
                </div>
                {translation.blocks.map((block, idx) => (
                  <div key={idx} className={`mb-6 pb-6 border-b border-gray-800 last:border-0 transition-opacity ${!block.translatedText ? 'opacity-30' : 'opacity-100'} group/block`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <span className="text-[10px] font-mono text-indigo-500 font-bold">{block.index}</span>
                        {block.translatedText && (
                            <div className="flex items-center gap-1 opacity-0 group-hover/block:opacity-100 transition-opacity bg-gray-900/60 rounded-lg px-1 py-0.5 border border-gray-800 shadow-lg backdrop-blur-sm">
                                <button
                                    onClick={() => applyFormatting(idx, 'b')}
                                    className="p-1 text-gray-400 hover:text-white hover:bg-gray-700 rounded transition-colors"
                                    title="Bold (Ctrl+B)"
                                >
                                    <BoldIcon className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    onClick={() => applyFormatting(idx, 'i')}
                                    className="p-1 text-gray-400 hover:text-white hover:bg-gray-700 rounded transition-colors"
                                    title="Italic (Ctrl+I)"
                                >
                                    <ItalicIcon className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        )}
                      </div>
                      
                      {block.translatedText && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleSpeak(idx, block.translatedText!)}
                            disabled={playingIndex !== null}
                            className={`p-1.5 rounded-md transition-colors ${playingIndex === idx ? 'text-indigo-400 bg-indigo-400/10' : 'text-gray-500 hover:text-indigo-400 hover:bg-gray-800'}`}
                            title="Listen"
                          >
                            {playingIndex === idx ? <LoaderIcon className="w-4 h-4" /> : <SpeakerIcon className="w-4 h-4" />}
                          </button>
                          <button
                            onClick={() => handleDownloadBlockAudio(idx, block.translatedText!)}
                            disabled={downloadingAudioIndex !== null}
                            className={`p-1.5 rounded-md transition-colors ${downloadingAudioIndex === idx ? 'text-indigo-400 bg-indigo-400/10' : 'text-gray-500 hover:text-indigo-400 hover:bg-gray-800'}`}
                            title="Download Audio"
                          >
                            {downloadingAudioIndex === idx ? <LoaderIcon className="w-4 h-4" /> : <FileAudioIcon className="w-4 h-4" />}
                          </button>
                        </div>
                      )}
                    </div>
                    {block.translatedText !== undefined ? (
                      <textarea
                        ref={(el) => { textareaRefs.current[idx] = el; }}
                        value={block.translatedText}
                        onChange={(e) => handleBlockChange(idx, e.target.value)}
                        onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey)) {
                                if (e.key.toLowerCase() === 'z') {
                                    e.preventDefault();
                                    handleUndo();
                                } else if (e.key.toLowerCase() === 'y') {
                                    e.preventDefault();
                                    handleRedo();
                                } else if (e.key.toLowerCase() === 'b') {
                                    e.preventDefault();
                                    applyFormatting(idx, 'b');
                                } else if (e.key.toLowerCase() === 'i') {
                                    e.preventDefault();
                                    applyFormatting(idx, 'i');
                                }
                            }
                        }}
                        className="w-full bg-transparent border-none focus:ring-1 focus:ring-indigo-500/40 rounded-lg p-3 text-sm text-gray-100 leading-relaxed font-medium font-khmer resize-none min-h-[4rem] transition-all hover:bg-white/[0.03] outline-none"
                        rows={Math.max(1, block.translatedText.split('\n').length)}
                        placeholder="បកប្រែ..."
                      />
                    ) : (
                      <div className="h-12 w-full bg-gray-800/50 rounded-lg animate-pulse" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {(appState === AppState.PARSING) && (
          <div className="flex-grow flex flex-col items-center justify-center animate-pulse">
            <SparklesIcon className="w-12 h-12 text-indigo-500 mb-4 animate-bounce" />
            <h2 className="text-2xl font-semibold text-gray-300">Analyzing Subtitles...</h2>
          </div>
        )}
      </main>

      <footer className="py-6 px-8 border-t border-gray-800/50 text-center text-xs text-gray-600">
        <p>&copy; 2024 Universal Subtitle Studio. AI Powered • Human Refined • Audio Export.</p>
      </footer>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #1f1f23; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #31313a; }
        @font-face {
          font-family: 'Khmer';
          src: local('Kantumruy'), local('Khmer OS Content'), local('Hanuman');
        }
        .font-khmer { font-family: 'Khmer', sans-serif; }
        textarea:focus { outline: none; }
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}</style>
    </div>
  );
};

export default App;
