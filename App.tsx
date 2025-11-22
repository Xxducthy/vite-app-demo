
import React, { useState, useEffect, useCallback } from 'react';
import { Word, WordStatus, ViewMode, DictionaryEntry } from './types';
import { INITIAL_WORDS, AUTOCOMPLETE_DICT } from './constants';
import { Flashcard } from './components/Flashcard';
import { WordList } from './components/WordList';
import { ImportModal } from './components/ImportModal';
import { DictionaryDetail } from './components/DictionaryDetail';
import { enrichWordWithAI } from './services/geminiService';
import { Book, List, Plus, GraduationCap, AlertCircle, Sparkles, LayoutGrid, Search, Loader2, CheckCircle2, ArrowRight, Download, Share } from 'lucide-react';

const STORAGE_KEY = 'kaoyan_vocab_progress_v1';

const App: React.FC = () => {
  // --- State ---
  const [words, setWords] = useState<Word[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.error("Failed to load from local storage", e);
    }
    return INITIAL_WORDS;
  });

  const [mode, setMode] = useState<ViewMode>('study');
  const [now, setNow] = useState(Date.now());
  const [isLoading, setIsLoading] = useState(false);
  
  // AI Progress State
  const [enrichProgress, setEnrichProgress] = useState<{current: number, total: number} | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [searchSuggestions, setSearchSuggestions] = useState<DictionaryEntry[]>([]);
  
  // Dictionary Preview State
  const [lookupTerm, setLookupTerm] = useState<string | null>(null);

  // PWA Install Prompt State
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isIOS, setIsIOS] = useState(false);

  // --- Derived State (SRS Queue) ---
  const studyQueue = words
    .filter(w => w.nextReview <= now)
    .sort((a, b) => a.nextReview - b.nextReview);

  const currentWord = studyQueue.length > 0 ? studyQueue[0] : null;
  
  const stats = {
    total: words.length,
    mastered: words.filter(w => w.status === WordStatus.Mastered).length,
    learning: words.filter(w => w.status === WordStatus.Learning).length,
    new: words.filter(w => w.status === WordStatus.New).length,
  };

  // --- Effects ---
  useEffect(() => {
     const interval = setInterval(() => setNow(Date.now()), 30000);
     return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(words));
    } catch (e) {
      console.error("Failed to save to local storage", e);
    }
  }, [words]);

  // Detect Install Prompt and iOS
  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);

    // Simple iOS detection
    const isIosDevice = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
    setIsIOS(isIosDevice);

    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // --- Handlers ---
  const handleInstallClick = () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    installPrompt.userChoice.then((choiceResult: any) => {
      if (choiceResult.outcome === 'accepted') {
        setInstallPrompt(null);
      }
    });
  };

  const handleStatusChange = useCallback((id: string, actionStatus: WordStatus) => {
    setWords(prev => prev.map(w => {
      if (w.id !== id) return w;

      const currentTime = Date.now();
      let { interval, easeFactor, repetitions } = w;
      let quality = 0;

      if (actionStatus === WordStatus.New) quality = 0; // Forget
      else if (actionStatus === WordStatus.Learning) quality = 3; // Hard/Blurry
      else if (actionStatus === WordStatus.Mastered) quality = 5; // Easy

      if (quality < 3) {
        repetitions = 0;
        interval = 0;
      } else {
        if (repetitions === 0) interval = 1;
        else if (repetitions === 1) interval = 6;
        else interval = Math.round(interval * easeFactor);
        repetitions++;
      }

      easeFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
      if (easeFactor < 1.3) easeFactor = 1.3;

      let nextReview = currentTime;
      if (quality === 0) nextReview = currentTime; 
      else if (quality === 3 && repetitions <= 1) nextReview = currentTime + 10 * 60 * 1000;
      else nextReview = currentTime + (interval * 24 * 60 * 60 * 1000);

      let newStatus = WordStatus.New;
      if (repetitions > 0) newStatus = WordStatus.Learning;
      if (interval >= 21) newStatus = WordStatus.Mastered;

      return {
        ...w,
        status: newStatus,
        interval,
        easeFactor,
        repetitions,
        nextReview,
        lastReviewed: currentTime
      };
    }));
    setNow(Date.now());
  }, []);

  const handleNext = useCallback(() => {
    setNow(Date.now());
  }, []);

  const handleDelete = (id: string) => {
    setWords(prev => prev.filter(w => w.id !== id));
  };

  const handleEnrichWord = async (wordToEnrich: Word) => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await enrichWordWithAI(wordToEnrich.term);
      setWords(prev => prev.map(w => {
        if (w.id === wordToEnrich.id) {
          return { ...w, ...data };
        }
        return w;
      }));
    } catch (err: any) {
      setError("AI 请求失败。请检查 API Key。");
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  // Concurrent Processing for Bulk Import (still used by ImportModal)
  const handleImport = async (terms: string[]) => {
    setError(null);
    const currentTime = Date.now();
    
    const uniqueTerms = terms.filter(t => !words.some(w => w.term.toLowerCase() === t.toLowerCase()));
    
    if (uniqueTerms.length === 0) return;

    const newWords: Word[] = uniqueTerms.map((term, idx) => ({
      id: `new-${currentTime}-${idx}-${Math.random().toString(36).substr(2, 5)}`,
      term,
      meanings: [], 
      status: WordStatus.New,
      tags: ['导入'],
      nextReview: currentTime,
      interval: 0,
      repetitions: 0,
      easeFactor: 2.5
    }));

    setWords(prev => [...newWords, ...prev]);
    // Do not force switch to list if we are in dictionary mode (e.g. quick add)
    // But generally for bulk import we go to list.
    // We will decide based on mode later or let user navigate. 
    // For bulk import from modal, 'import' mode switches to 'list'.
    if (mode === 'import') {
        setMode('list');
    }
    
    setSearchTerm('');
    setShowSearchDropdown(false);
    
    const total = newWords.length;
    setEnrichProgress({ current: 0, total });
    const CONCURRENCY = 3;
    let completedCount = 0;

    const processWord = async (word: Word) => {
      try {
        const enriched = await enrichWordWithAI(word.term);
        setWords(prev => prev.map(w => w.id === word.id ? { ...w, ...enriched } : w));
      } catch (e) {
        console.error(`Failed to enrich ${word.term}`, e);
      } finally {
        completedCount++;
        setEnrichProgress({ current: completedCount, total });
      }
    };

    const runQueue = async () => {
      const queue = [...newWords];
      const activeWorkers: Promise<void>[] = [];
      while (queue.length > 0 || activeWorkers.length > 0) {
        while (queue.length > 0 && activeWorkers.length < CONCURRENCY) {
          const word = queue.shift()!;
          const worker = processWord(word).then(() => {
            activeWorkers.splice(activeWorkers.indexOf(worker), 1);
          });
          activeWorkers.push(worker);
        }
        if (activeWorkers.length > 0) await Promise.race(activeWorkers);
      }
      setEnrichProgress(null);
    };

    runQueue();
  };

  const handleLoadSample = () => {
    const sampleTerms = ['superfluous', 'ambiguous', 'consensus', 'plausible', 'scrutiny'];
    handleImport(sampleTerms);
  };

  // --- Dictionary Lookup Logic ---
  const handleLookup = (term: string) => {
    setLookupTerm(term);
    setMode('dictionary');
    setSearchTerm('');
    setShowSearchDropdown(false);
  };

  const handleQuickAdd = (term: string) => {
      handleImport([term]);
      // We stay in current context, just trigger background add
  };

  const handleAddToVocabulary = (newWord: Word) => {
    setWords(prev => [newWord, ...prev]);
    // DictionaryDetail handles the UI state (changes button to Remove)
  };

  const handleSearchChange = (text: string) => {
    setSearchTerm(text);
    if (!text.trim()) {
      setSearchSuggestions([]);
      setShowSearchDropdown(false);
      return;
    }

    const lowerText = text.toLowerCase();
    // 1. Filter dictionary
    // 2. Sort by length (shorter words first -> generally more common)
    const matches = AUTOCOMPLETE_DICT
        .filter(entry => entry.term.toLowerCase().startsWith(lowerText))
        .sort((a, b) => a.term.length - b.term.length)
        .slice(0, 6);
    
    setSearchSuggestions(matches);
    setShowSearchDropdown(true);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (mode !== 'study' || !currentWord) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === '1') {
        handleStatusChange(currentWord.id, WordStatus.New);
        handleNext();
      } else if (e.key === '2') {
        handleStatusChange(currentWord.id, WordStatus.Learning);
        handleNext();
      } else if (e.key === '3') {
        handleStatusChange(currentWord.id, WordStatus.Mastered);
        handleNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, currentWord, handleStatusChange, handleNext]);


  return (
    <div className="flex flex-col h-full bg-pattern text-slate-900 relative selection:bg-indigo-100 selection:text-indigo-700">
      
      {/* Background Decorative Blobs */}
      <div className="fixed top-[-20%] left-[-10%] w-[600px] h-[600px] bg-indigo-200/40 rounded-full blur-3xl pointer-events-none z-0 mix-blend-multiply opacity-70"></div>
      <div className="fixed bottom-[-10%] right-[-10%] w-[500px] h-[500px] bg-emerald-100/50 rounded-full blur-3xl pointer-events-none z-0 mix-blend-multiply opacity-70"></div>
      <div className="fixed top-[20%] right-[20%] w-[300px] h-[300px] bg-rose-100/40 rounded-full blur-3xl pointer-events-none z-0 mix-blend-multiply opacity-70"></div>

      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 px-4 py-4 md:px-6">
        <div className="max-w-5xl mx-auto bg-white/70 backdrop-blur-xl border border-white/50 shadow-sm rounded-2xl px-4 py-3 flex justify-between items-center gap-4 relative">
          
          {/* Logo */}
          <div className="flex items-center gap-3 shrink-0 cursor-pointer" onClick={() => setMode('study')}>
            <div className="bg-gradient-to-tr from-indigo-600 to-indigo-500 p-2 rounded-xl shadow-lg shadow-indigo-200 hidden sm:block">
              <GraduationCap className="text-white" size={20} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-800 leading-none hidden xs:block">考研 AI</h1>
              <div className="flex items-center gap-1 mt-1 hidden xs:flex">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <p className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">Smart SRS</p>
              </div>
            </div>
          </div>
          
          {/* Global Search Bar */}
          <div className="flex-1 max-w-md relative group">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-500 transition-colors" size={16} />
            <input 
              type="text" 
              placeholder="智能查词..." 
              className="w-full pl-9 pr-4 py-2 bg-slate-100/50 border-none rounded-xl text-sm font-medium text-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:bg-white transition-all outline-none"
              value={searchTerm}
              onChange={(e) => handleSearchChange(e.target.value)}
              onFocus={() => {
                  if(searchTerm) setShowSearchDropdown(true);
              }}
              onBlur={() => setTimeout(() => setShowSearchDropdown(false), 250)}
              onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchTerm.trim()) {
                      handleLookup(searchTerm);
                  }
              }}
            />

            {/* Smart Dictionary Dropdown */}
            {showSearchDropdown && (
               <div className="absolute top-full left-0 right-0 mt-2 bg-white/95 backdrop-blur-xl rounded-xl shadow-2xl border border-slate-100 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200 z-50 max-h-[60vh] overflow-y-auto no-scrollbar">
                  <div className="py-1">
                     {/* Dictionary Matches */}
                     {searchSuggestions.map(suggestion => {
                        const existingWord = words.find(w => w.term.toLowerCase() === suggestion.term.toLowerCase());
                        return (
                           <div 
                             key={suggestion.term} 
                             className="px-4 py-3 border-b border-slate-50 hover:bg-indigo-50 cursor-pointer group transition-colors flex items-center justify-between"
                             onMouseDown={(e) => e.preventDefault()} 
                             onClick={() => handleLookup(suggestion.term)}
                           >
                             <div className="flex flex-col flex-1">
                                <div className="flex items-center gap-2">
                                    <span className="text-sm font-bold text-slate-800 group-hover:text-indigo-600 transition-colors">{suggestion.term}</span>
                                    <span className="text-xs font-mono text-indigo-500 bg-indigo-50 px-1.5 rounded border border-indigo-100/50">{suggestion.pos}</span>
                                </div>
                                <span className="text-xs text-slate-400 mt-0.5 truncate max-w-[180px]">{suggestion.definition}</span>
                             </div>

                             {existingWord ? (
                                 <div className="flex items-center gap-1 text-emerald-600 text-[10px] font-bold bg-emerald-50 px-2 py-0.5 rounded-full">
                                     <CheckCircle2 size={12} />
                                     <span>已添加</span>
                                 </div>
                             ) : (
                                 <button 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleQuickAdd(suggestion.term);
                                    }}
                                    className="p-1.5 rounded-lg hover:bg-indigo-100 text-slate-400 hover:text-indigo-600 transition-all"
                                    title="快速导入"
                                 >
                                     <Plus size={16} strokeWidth={3} />
                                 </button>
                             )}
                           </div>
                        );
                     })}

                     {/* Fallback */}
                     {searchTerm && (
                         <div 
                            className="px-4 py-3 hover:bg-indigo-50 cursor-pointer group flex items-center justify-between bg-slate-50/50"
                            onMouseDown={(e) => e.preventDefault()} 
                            onClick={() => handleLookup(searchTerm)}
                         >
                            <div className="flex items-center gap-3">
                                <div className="bg-indigo-100 text-indigo-600 p-1.5 rounded-lg">
                                    <Search size={16} />
                                </div>
                                <div className="flex flex-col">
                                    <span className="text-sm font-bold text-indigo-600">AI 深度查询 "{searchTerm}"</span>
                                    <span className="text-[10px] text-slate-400">联网获取音标、释义、真题例句...</span>
                                </div>
                            </div>
                            <button 
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleQuickAdd(searchTerm);
                                }}
                                className="p-1.5 rounded-lg hover:bg-indigo-100 text-indigo-400 hover:text-indigo-600 transition-all"
                            >
                                <Plus size={16} strokeWidth={3} />
                            </button>
                         </div>
                     )}
                  </div>
               </div>
            )}
          </div>
          
          {/* Right Side Actions: Stats & Install */}
          <div className="flex gap-3 shrink-0 items-center">
             {/* Install App Button */}
             {installPrompt && (
                <button 
                   onClick={handleInstallClick}
                   className="hidden md:flex items-center gap-2 bg-slate-900 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-slate-800 transition-all shadow-lg shadow-slate-200 animate-in fade-in zoom-in"
                >
                   <Download size={14} />
                   安装 App
                </button>
             )}

             {/* Mobile Install Hint (IOS doesn't allow programmatic install, just share icon hint) */}
             {isIOS && (
                 <div className="md:hidden text-slate-400" title="点击 Safari 分享 -> 添加到主屏幕">
                     <Share size={20} />
                 </div>
             )}

             <div className="hidden md:flex gap-6 ml-2">
                <div className="text-center">
                  <div className="text-xs text-slate-400 font-medium mb-0.5">已掌握</div>
                  <div className="text-sm font-bold text-emerald-600">{stats.mastered}</div>
                </div>
             </div>
             {/* Mobile simple stat */}
             <div className="md:hidden flex items-center gap-1.5 bg-slate-100/50 px-3 py-1.5 rounded-lg border border-slate-200/50">
               <CheckCircle2 size={14} className="text-emerald-500" />
               <span className="text-xs font-bold text-slate-700">{stats.mastered}</span>
             </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-grow relative w-full h-full overflow-hidden z-10 pt-24 pb-28 px-4">
        {error && (
          <div className="absolute top-20 left-1/2 -translate-x-1/2 z-50 bg-white/90 backdrop-blur border border-rose-100 text-rose-600 px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3 animate-bounce">
            <div className="bg-rose-100 p-1 rounded-full"><AlertCircle size={16} /></div>
            <span className="text-sm font-medium">{error}</span>
            <button className="ml-2 text-slate-400 hover:text-slate-600" onClick={() => setError(null)}>×</button>
          </div>
        )}

        {/* Global AI Progress Toast */}
        {enrichProgress && (
           <div className="fixed bottom-28 right-4 z-50 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-2xl shadow-indigo-500/20 flex items-center gap-3 animate-in slide-in-from-bottom-4 duration-300 border border-slate-800">
             <Loader2 size={18} className="animate-spin text-indigo-400" />
             <div className="flex flex-col">
               <span className="text-xs font-bold text-indigo-200 uppercase tracking-wider">AI 解析中</span>
               <span className="text-sm font-medium">
                 处理第 {enrichProgress.current} / {enrichProgress.total} 个单词...
               </span>
             </div>
           </div>
        )}

        <div className="w-full h-full max-w-5xl mx-auto transition-all duration-500 ease-in-out">
          {mode === 'study' && (
            currentWord ? (
              <div className="w-full h-full flex flex-col items-center justify-center perspective-1000">
                <Flashcard 
                  key={currentWord.id} 
                  word={currentWord} 
                  onStatusChange={handleStatusChange}
                  onNext={handleNext}
                />
                <div className="mt-6 flex flex-col items-center gap-2">
                  <div className="bg-white/40 backdrop-blur-md px-4 py-1.5 rounded-full border border-white/50 text-slate-500 text-xs font-medium shadow-sm">
                    今日剩余: <span className="font-bold text-indigo-600">{studyQueue.length}</span> 个单词
                  </div>
                  
                  {/* Mobile Install Button in Study Mode for visibility */}
                  {installPrompt && (
                    <button 
                       onClick={handleInstallClick}
                       className="md:hidden mt-4 flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-full text-xs font-bold shadow-lg animate-pulse"
                    >
                       <Download size={14} />
                       点击安装 App 获取最佳体验
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full animate-in fade-in zoom-in duration-500">
                <div className="bg-white p-8 md:p-12 rounded-3xl shadow-2xl shadow-indigo-100 text-center border border-slate-50 max-w-md mx-auto relative overflow-hidden group">
                  <div className="text-7xl mb-6 relative z-10 animate-bounce delay-100">🎉</div>
                  <h2 className="text-3xl font-bold text-slate-800 mb-3 relative z-10">任务完成!</h2>
                  <p className="text-slate-500 mb-8 leading-relaxed relative z-10">
                    今日任务已全部完成。<br/>
                    休息一下，明天再来挑战！
                  </p>
                  <button 
                    onClick={() => setMode('list')} 
                    className="relative z-10 w-full py-3.5 bg-slate-900 text-white rounded-2xl font-semibold shadow-xl shadow-slate-200 hover:shadow-2xl hover:scale-[1.02] transition-all active:scale-95 flex items-center justify-center gap-2"
                  >
                    <LayoutGrid size={18} />
                    浏览词汇表
                  </button>
                </div>
              </div>
            )
          )}

          {mode === 'list' && (
            <div className="h-full bg-white/80 backdrop-blur-md rounded-3xl shadow-xl border border-white/60 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-500">
              <WordList 
                words={words} 
                onDelete={handleDelete} 
                onEnrich={handleEnrichWord}
                onImport={(terms) => handleImport(terms)}
                onLookup={(term) => handleLookup(term)}
                onSelectWord={(word) => {
                   setLookupTerm(word.term);
                   setMode('dictionary');
                }}
                isEnriching={isLoading}
                searchTerm={searchTerm}
              />
            </div>
          )}

          {mode === 'import' && (
            <div className="h-full flex items-center justify-center animate-in fade-in zoom-in duration-300">
              <div className="w-full max-w-2xl">
                <ImportModal 
                  onImport={handleImport} 
                  onLoadSample={handleLoadSample}
                  isProcessing={enrichProgress !== null}
                />
              </div>
            </div>
          )}

          {mode === 'dictionary' && lookupTerm && (
             <div className="h-full bg-white/80 backdrop-blur-md rounded-3xl shadow-xl border border-white/60 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-500">
                 <DictionaryDetail 
                    term={lookupTerm}
                    existingWord={words.find(w => w.term.toLowerCase() === lookupTerm.toLowerCase())}
                    onAdd={handleAddToVocabulary}
                    onRemove={handleDelete}
                    onBack={() => setMode('list')}
                 />
             </div>
          )}
        </div>
      </main>

      {/* Floating Dock Navigation */}
      <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50">
        <nav className="bg-slate-900/90 backdrop-blur-xl text-slate-400 rounded-full p-1.5 shadow-2xl shadow-slate-900/20 border border-slate-700/50 flex items-center gap-1">
          
          <button 
            onClick={() => setMode('study')}
            className={`relative px-6 py-3 rounded-full transition-all duration-300 flex items-center gap-2 ${
              mode === 'study' 
                ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/40 font-semibold' 
                : 'hover:text-white hover:bg-white/10'
            }`}
          >
            <Book size={20} strokeWidth={2.5} />
            {mode === 'study' && <span className="text-sm animate-in fade-in slide-in-from-left-2 duration-300">背诵</span>}
          </button>
          
          <div className="w-px h-6 bg-slate-700/50 mx-1"></div>

          <button 
             onClick={() => setMode('import')}
             className={`relative p-3 rounded-full transition-all duration-300 ${
               mode === 'import' 
                 ? 'bg-white text-slate-900 shadow-lg font-semibold' 
                 : 'hover:text-white hover:bg-white/10'
             }`}
             title="添加"
          >
            <Plus size={22} strokeWidth={2.5} />
          </button>

          <button 
            onClick={() => setMode('list')}
            className={`relative p-3 rounded-full transition-all duration-300 ${
              (mode === 'list' || mode === 'dictionary')
                ? 'bg-white text-slate-900 shadow-lg font-semibold' 
                : 'hover:text-white hover:bg-white/10'
            }`}
            title="词表"
          >
            <List size={22} strokeWidth={2.5} />
          </button>
        </nav>
      </div>
    </div>
  );
};

export default App;
