
import React, { useEffect, useState } from 'react';
import { Word, WordStatus } from '../types';
import { Volume2, Plus, Check, Loader2, BookOpenCheck, Lightbulb, ArrowLeft, Trash2, Search } from 'lucide-react';
import { enrichWordWithAI } from '../services/geminiService';
import { AUTOCOMPLETE_DICT } from '../constants';

interface DictionaryDetailProps {
  term: string;
  existingWord?: Word;
  onAdd: (word: Word) => void;
  onRemove: (id: string) => void;
  onBack: () => void;
}

// --- Helper: Simple Stemming for Dictionary Lookup ---
// Tries to find the base form of a word (e.g., "judges" -> "judge")
const findInDict = (rawWord: string) => {
  const word = rawWord.toLowerCase().replace(/[^a-z]/g, ''); // Remove punctuation
  if (!word) return null;

  // 1. Exact Match
  let match = AUTOCOMPLETE_DICT.find(d => d.term.toLowerCase() === word);
  if (match) return match;

  // 2. Simple Suffix Removal (Plurals/Tenses)
  const suffixes = ['s', 'ed', 'd', 'ing', 'es', 'ly'];
  for (const suffix of suffixes) {
    if (word.endsWith(suffix)) {
      const base = word.slice(0, -suffix.length);
      if (base.length > 2) {
         match = AUTOCOMPLETE_DICT.find(d => d.term.toLowerCase() === base);
         if (match) return match;
      }
    }
  }
  
  // 3. Special case for 'ies' -> 'y' (e.g. 'cities' -> 'city')
  if (word.endsWith('ies')) {
      const base = word.slice(0, -3) + 'y';
      match = AUTOCOMPLETE_DICT.find(d => d.term.toLowerCase() === base);
      if (match) return match;
  }

  return null;
};

// --- Sub-Component: Single Interactive Word ---
const WordTooltip: React.FC<{ text: string }> = ({ text }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [match, setMatch] = useState<typeof AUTOCOMPLETE_DICT[0] | null>(null);
  
  // Pre-calculate match on mount
  useEffect(() => {
    const found = findInDict(text);
    setMatch(found || null);
  }, [text]);

  if (!match) {
    return <span className="inline-block">{text}</span>;
  }

  return (
    <span 
      className="relative inline-block cursor-pointer group/word border-b border-transparent hover:border-indigo-300 transition-colors rounded-sm mx-[1.5px]"
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
      onClick={(e) => {
        e.stopPropagation();
        setIsOpen(!isOpen);
      }}
    >
      <span className="group-hover/word:text-indigo-700 transition-colors">{text}</span>
      
      {/* Tooltip Card */}
      <div className={`absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-max max-w-[200px] bg-slate-900/95 text-white text-xs rounded-xl shadow-xl p-3 z-50 pointer-events-none transition-all duration-200 origin-bottom ${isOpen ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 translate-y-2'}`}>
         <div className="flex items-baseline gap-2 mb-1 border-b border-white/10 pb-1">
            <span className="font-bold text-sm">{match.term}</span>
            <span className="font-mono text-[10px] text-indigo-300">{match.pos}</span>
         </div>
         <div className="text-slate-200 leading-tight">
            {match.definition}
         </div>
         {/* Arrow */}
         <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-4 border-transparent border-t-slate-900/95"></div>
      </div>
    </span>
  );
};

// --- Sub-Component: Interactive Sentence Parser ---
const InteractiveSentence: React.FC<{ text: string }> = ({ text }) => {
  // Split by spaces but keep structure. 
  const words = text.split(' ');
  
  return (
    <p className="text-base text-slate-600 font-medium italic leading-relaxed cursor-default">
      "{words.map((word, i) => (
        <React.Fragment key={i}>
          <WordTooltip text={word} />
          {i < words.length - 1 && ' '}
        </React.Fragment>
      ))}"
    </p>
  );
};


export const DictionaryDetail: React.FC<DictionaryDetailProps> = ({ 
  term, 
  existingWord, 
  onAdd, 
  onRemove,
  onBack 
}) => {
  const [previewData, setPreviewData] = useState<Partial<Word> | null>(existingWord || null);
  const [isLoading, setIsLoading] = useState(!existingWord);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (existingWord) {
      setPreviewData(existingWord);
      setIsLoading(false);
      return;
    }

    // 1. Try Local Dictionary First (Instant Loading)
    const localMatch = AUTOCOMPLETE_DICT.find(d => d.term.toLowerCase() === term.toLowerCase());
    if (localMatch) {
        setPreviewData({
            id: `temp-local-${Date.now()}`,
            term: localMatch.term,
            meanings: [{
                partOfSpeech: localMatch.pos,
                definition: localMatch.definition,
                example: "Loading...",
                translation: "正在获取考研例句..."
            }],
            status: WordStatus.New,
            tags: []
        });
    }

    // 2. Fetch AI data for full details
    const fetchPreview = async () => {
      setIsLoading(true); 
      setError(null);
      try {
        const aiData = await enrichWordWithAI(term);
        setPreviewData(prev => ({
          id: prev?.id || `temp-${Date.now()}`,
          term: aiData.term || term,
          ...aiData,
          status: WordStatus.New,
          tags: [],
          nextReview: Date.now(),
          interval: 0,
          repetitions: 0,
          easeFactor: 2.5
        }));
      } catch (err) {
        console.error(err);
        if (!localMatch) {
            setError("无法获取该单词的详细释义，请检查网络或稍后重试。");
        }
      } finally {
        setIsLoading(false);
      }
    };

    fetchPreview();
  }, [term, existingWord]);

  const speakText = (text: string) => {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(u);
  };

  const handleAdd = () => {
    if (previewData) {
      const wordToAdd: Word = {
        ...(previewData as Word),
        id: existingWord?.id || `new-${Date.now()}-${previewData.term}`,
        tags: ['导入']
      };
      onAdd(wordToAdd);
      onBack();
    }
  };

  return (
    <div className="h-full bg-white flex flex-col">
      {/* Top Bar */}
      <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-3 bg-white sticky top-0 z-20">
        <button 
          onClick={onBack}
          className="p-2 -ml-2 hover:bg-slate-100 rounded-full text-slate-500 transition-colors"
        >
          <ArrowLeft size={22} />
        </button>
        <h2 className="text-lg font-bold text-slate-800">词典详情</h2>
      </div>

      {/* Content Area */}
      <div className="flex-grow overflow-y-auto no-scrollbar">
        {isLoading && !previewData ? (
          <div className="flex flex-col items-center justify-center h-64 space-y-4">
            <div className="relative">
                <div className="absolute inset-0 bg-indigo-100 rounded-full blur-xl animate-pulse"></div>
                <Loader2 size={48} className="text-indigo-600 animate-spin relative z-10" />
            </div>
            <div className="text-center">
                <p className="text-lg font-bold text-slate-700">AI 正在查阅字典...</p>
                <p className="text-sm text-slate-400">正在分析考研真题语料库</p>
            </div>
          </div>
        ) : error ? (
           <div className="flex flex-col items-center justify-center h-64 text-rose-500 p-6 text-center">
              <Search size={48} className="mb-4 opacity-20" />
              <p className="font-bold">{error}</p>
           </div>
        ) : previewData ? (
          <div className="p-6 pb-32 space-y-8">
             
             {/* Header */}
             <div className="space-y-4">
                <h1 className="text-5xl font-black text-slate-900 tracking-tight">{previewData.term}</h1>
                
                <div className="flex flex-wrap gap-3 items-center">
                   {previewData.phonetic && (
                     <button 
                        onClick={() => speakText(previewData.term!)}
                        className="flex items-center gap-2 px-3 py-1.5 bg-slate-100 rounded-lg text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 transition-colors"
                     >
                        <span className="font-mono text-lg">{previewData.phonetic}</span>
                        <Volume2 size={16} />
                     </button>
                   )}
                   
                   {previewData.examSource ? (
                      <span className="px-3 py-1.5 bg-amber-50 text-amber-700 text-xs font-bold rounded-lg border border-amber-100 flex items-center gap-1.5">
                        <BookOpenCheck size={14} />
                        {previewData.examSource}
                      </span>
                   ) : (
                      <span className="px-3 py-1.5 bg-slate-50 text-slate-500 text-xs font-bold rounded-lg border border-slate-100">
                        Loading Source...
                      </span>
                   )}
                </div>
             </div>

             {/* Meanings */}
             <div className="space-y-6">
                <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 pb-2">释义与例句</h3>
                
                {previewData.meanings?.map((meaning, idx) => (
                   <div key={idx} className="group">
                      <div className="flex items-baseline gap-3 mb-2">
                         <span className="px-2 py-0.5 bg-indigo-50 text-indigo-600 font-mono text-xs font-bold rounded border border-indigo-100">
                            {meaning.partOfSpeech}
                         </span>
                         <p className="text-xl font-bold text-slate-800">{meaning.definition}</p>
                      </div>
                      
                      {/* Interactive Example Sentence */}
                      <div className="pl-4 border-l-2 border-slate-100 group-hover:border-indigo-200 transition-colors ml-1">
                         {meaning.example === "Loading..." ? (
                             <div className="space-y-2 animate-pulse">
                                 <div className="h-4 bg-slate-100 rounded w-3/4"></div>
                                 <div className="h-3 bg-slate-50 rounded w-1/2"></div>
                             </div>
                         ) : (
                             <>
                                <InteractiveSentence text={meaning.example || ""} />
                                <p className="text-sm text-slate-400 mt-1">{meaning.translation}</p>
                             </>
                         )}
                      </div>
                   </div>
                ))}
             </div>

             {/* Mnemonic */}
             {previewData.mnemonic && (
                <div className="bg-indigo-50/50 rounded-2xl p-5 border border-indigo-100/50 relative overflow-hidden">
                   <div className="absolute top-0 right-0 p-4 opacity-10">
                      <Lightbulb size={64} className="text-indigo-600" />
                   </div>
                   <h4 className="flex items-center gap-2 text-sm font-bold text-indigo-500 mb-2">
                      <Lightbulb size={16} />
                      记忆辅助
                   </h4>
                   <p className="text-slate-700 font-medium leading-relaxed">{previewData.mnemonic}</p>
                </div>
             )}

          </div>
        ) : null}
      </div>

      {/* Footer Action Button */}
      <div className="p-4 border-t border-slate-100 bg-white/90 backdrop-blur absolute bottom-0 left-0 right-0 z-50">
         {existingWord ? (
            <button 
               onClick={() => onRemove(existingWord.id)}
               className="w-full py-3.5 bg-rose-50 text-rose-600 rounded-xl font-bold hover:bg-rose-100 transition-colors flex items-center justify-center gap-2"
            >
               <Trash2 size={18} />
               从词表中移除
            </button>
         ) : (
            <button 
               onClick={handleAdd}
               disabled={isLoading}
               className="w-full py-3.5 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 shadow-xl shadow-indigo-200 hover:shadow-2xl hover:scale-[1.01] active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:transform-none"
            >
               {isLoading ? (
                   <Loader2 size={18} className="animate-spin" />
               ) : (
                   <Plus size={18} strokeWidth={3} />
               )}
               加入背诵计划
            </button>
         )}
      </div>
    </div>
  );
};
