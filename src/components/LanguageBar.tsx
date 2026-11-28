import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Globe } from 'lucide-react';
import type { Language } from '../types';
import { t } from '../i18n';
import { MAIN_LANGUAGES, STATE_LANGUAGES } from '../locales/indianLanguages';

interface LanguageBarProps {
  language: Language;
  onChange: (lang: Language) => void;
  variant?: 'header' | 'compact';
  className?: string;
}

export const LanguageBar: React.FC<LanguageBarProps> = ({
  language,
  onChange,
  variant = 'header',
  className = '',
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (activeBtnRef.current) {
      activeBtnRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [language]);

  const scrollByAmount = (dir: -1 | 1) => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollBy({ left: dir * 160, behavior: 'smooth' });
  };

  const isCompact = variant === 'compact';

  return (
    <div
      role="group"
      aria-label={t(language, 'languageSetting')}
      className={`flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 max-w-full min-w-0 ${
        isCompact ? 'p-1 gap-1' : 'p-1 gap-1'
      } ${className}`}
    >
      {/* Fixed 3 Main Languages Always Visible First: বাংলা, EN, हिन्दी */}
      <div className="flex items-center gap-0.5 shrink-0">
        <Globe
          className={`text-blue-700 dark:text-blue-400 shrink-0 ${
            isCompact ? 'w-3.5 h-3.5 ml-1 mr-1' : 'w-3.5 h-3.5 ml-1.5 mr-1 hidden sm:block'
          }`}
        />
        {MAIN_LANGUAGES.map((opt) => {
          const isActive = language === opt.code;
          return (
            <button
              key={opt.code}
              type="button"
              onClick={() => onChange(opt.code)}
              title={`${opt.englishName} (${opt.states})`}
              className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-700/60'
              }`}
            >
              {opt.shortLabel || opt.label}
            </button>
          );
        })}
      </div>

      {/* Divider */}
      <span
        aria-hidden="true"
        className="h-5 w-px bg-slate-300 dark:bg-slate-600 shrink-0 mx-0.5"
      />

      {/* Scroll Left Button */}
      <button
        type="button"
        onClick={() => scrollByAmount(-1)}
        aria-label="Scroll languages left"
        className="p-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700 shrink-0 cursor-pointer"
      >
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>

      {/* Horizontally Scrollable Pan-India State Languages Bar */}
      <div
        ref={scrollRef}
        className={`flex items-center gap-1 overflow-x-auto min-w-0 scroll-smooth py-0.5 pr-1 [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-slate-600 ${
          isCompact ? 'flex-1' : 'w-[175px] sm:w-[270px] md:w-[340px] lg:w-[400px]'
        }`}
      >
        {STATE_LANGUAGES.map((opt) => {
          const isActive = language === opt.code;
          return (
            <button
              key={opt.code}
              ref={isActive ? activeBtnRef : undefined}
              type="button"
              onClick={() => onChange(opt.code)}
              title={`${opt.englishName} — ${opt.states}`}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-blue-700 text-white shadow-xs font-bold'
                  : 'bg-white/80 dark:bg-slate-900/70 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300'
              }`}
            >
              {opt.shortLabel || opt.label}
            </button>
          );
        })}
      </div>

      {/* Scroll Right Button */}
      <button
        type="button"
        onClick={() => scrollByAmount(1)}
        aria-label="Scroll languages right"
        className="p-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700 shrink-0 cursor-pointer"
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
