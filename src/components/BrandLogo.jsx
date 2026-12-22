import React from 'react';
import smartBookMark from '../assets/smartbook-mark.png';

export default function BrandLogo({ dark = false, size = 'md' }) {
  const iconBox =
    size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'lg' ? 'w-11 h-11 rounded-2xl' : 'w-9 h-9 rounded-xl';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${iconBox} bg-white p-1 border border-[#e6ddd0]/80 flex items-center justify-center shadow-sm shadow-[#0f172a]/10 overflow-hidden shrink-0`}
      >
        <img
          src={smartBookMark}
          alt="SmartBook logo"
          className="w-full h-full object-contain"
        />
      </div>
      <div className="flex items-baseline gap-1">
        <span
          className={`${textSize} font-display font-extrabold tracking-tight ${
            dark ? 'text-[#faf7f2]' : 'text-[#0f172a]'
          }`}
        >
          smart<span className={dark ? 'text-[#38bdf8]' : 'text-[#2563eb]'}>Book</span>
        </span>
      </div>
    </div>
  );
}
