import React, { useId } from 'react';
import type { ScoutMood } from '../shared/types.js';
import './scout.css';

export type Expression = ScoutMood | 'listening' | 'thinking' | 'speaking';
export function Scout({ size = 172, mood = 'happy', still = false }: { size?: number; mood?: Expression; still?: boolean }) {
  const id = useId().replace(/[^\w]/g, '');
  const paint = (part: string) => 'url(#' + id + part + ')';
  const nap = mood === 'resting';
  const cheer = mood === 'celebrating' || mood === 'celebration' || mood === 'encouraging';
  const curious = ['curious', 'thoughtful', 'thinking', 'listening'].includes(mood);
  const sad = mood === 'concerned';
  return <svg viewBox="0 0 220 218" width={size} height={size} role="img" aria-label={'Scout, ' + mood} className={'little-scout ' + (still ? 'still' : '')} data-mood={mood}>
    <defs>
      <linearGradient id={id+'coat'} x2=".3" y2="1"><stop stopColor="#716984"/><stop offset=".6" stopColor="#494661"/><stop offset="1" stopColor="#30334c"/></linearGradient>
      <linearGradient id={id+'fur'} x2=".15" y2="1"><stop stopColor="#fff9eb"/><stop offset=".7" stopColor="#fff9ee"/><stop offset="1" stopColor="#ecdacb"/></linearGradient>
      <linearGradient id={id+'brass'} x2=".4" y2="1"><stop stopColor="#ffdf94"/><stop offset=".58" stopColor="#cc8c52"/><stop offset="1" stopColor="#9b623d"/></linearGradient>
      <linearGradient id={id+'lens'} x2=".65" y2=".9"><stop stopColor="#37334e"/><stop offset=".65" stopColor="#525373"/><stop offset="1" stopColor="#9c8da1"/></linearGradient>
      <radialGradient id={id+'blush'}><stop stopColor="#f79781" stopOpacity=".82"/><stop offset="1" stopColor="#ffab95" stopOpacity="0"/></radialGradient>
    </defs>
    <ellipse cx="113" cy="200" rx="74" ry="8" fill="#162f32" opacity=".16"/>
    <g stroke="#342f40" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <g className="wag"><path fill={paint('coat')} d="M140 166Q175 185 189 138C213 160 204 207 147 193Z"/>
      <path fill={paint('fur')} d="M178 159Q185 154 189 138Q206 153 199 173L191 168L191 176Z"/></g>
      <path fill={paint('coat')} d="M68 137Q35 192 68 196L155 194Q181 182 149 135Z"/>
      <path fill={paint('fur')} d="M90 139Q65 176 91 195L129 195Q151 168 129 139Z"/>
      {[-1,1].map(side => <g key={side} transform={side === 1 ? '' : 'translate(220 0) scale(-1 1)'}>
        <path fill={paint('coat')} d="M132 154Q162 153 144 193L125 193L122 170" />
        <path fill={paint('fur')} d="M123 182Q146 175 151 191Q156 205 126 201Q114 200 123 182Z"/>
        <path fill="none" stroke="#b39b90" strokeWidth="2" d="M131 200L132 194M141 200L140 195"/>
      </g>)}
      <path d="M61 132Q104 155 156 131L149 154Q138 161 104 178Q76 164 64 155Z" fill="#ec862b"/>
      <path d="M62 143Q103 171 152 143" fill="none" stroke="#ffd36c" strokeWidth="7"/>
      <circle cx="108" cy="159" r="10" fill="#ffcf6b" stroke="#7b513d"/><path d="M108 152L110 158L115 159L110 161L108 166L106 161L101 159L106 158Z" fill="#8e512a" stroke="none"/>
      <g className="scout-head">
        {[-1,1].map(side => <g key={side} transform={side === 1 ? '' : 'translate(220 0) scale(-1 1)'}>
          <path fill={paint('coat')} d="M123 54Q146 9 158 11Q171 8 182 84L145 89Z"/>
          <path fill="#e6ae9e" stroke="#383448" d="M137 54Q148 28 156 24Q164 33 167 67L161 63L162 73Z"/>
        </g>)}
        <path fill={paint('coat')} d="M38 88Q44 50 87 42L82 34Q96 33 104 38Q103 28 96 25Q117 25 124 39L135 33L133 42Q178 50 183 92L193 108L182 109L190 118Q161 152 109 151Q57 151 30 119L38 111L27 109Z"/>
        <path fill={paint('fur')} stroke="none" d="M32 106C46 92 61 94 67 81C75 68 91 75 101 94Q110 107 119 94C138 62 152 73 161 89L188 106L176 108L186 118Q161 150 109 149Q58 149 34 119L44 110Z"/>
        {[0,1].map(side => <g key={side} transform={side === 0 ? '' : 'translate(220 0) scale(-1 1)'}>
          <ellipse cx="60" cy="112" rx="21" ry="12" stroke="none" fill={paint('blush')}/>
          {nap || cheer ? <path d={nap ? 'M61 100Q71 110 82 100' : 'M61 103Q71 87 82 103'} fill="none" strokeWidth="5"/> :
            <g className="blink"><ellipse cx={mood === 'focused' ? 76 : 72} cy="98" rx="8.5" ry={curious ? 13 : 11} fill="#282436" stroke="none"/>
              <circle cx="74" cy="93" r="3.4" stroke="none" fill="white"/></g>}
          {sad && <path d="M60 83Q73 82 78 75" fill="none" strokeWidth="4"/>}
        </g>)}
        <path d="M100 103C98 97 122 97 120 103Q110 118 100 103Z" fill="#352d38"/>
        <path d="M105 102L111 102" stroke="#968894" strokeWidth="2"/>
        {cheer || mood === 'speaking' ? <g className="chatter"><path d="M92 116Q110 126 128 116Q113 151 92 116Z" fill="#582e37"/><path d="M102 127Q109 122 118 127Q111 137 102 127Z" stroke="none" fill="#f58b84"/></g>
          : <path d={sad ? 'M100 120Q110 111 120 120' : 'M95 114Q103 124 110 113Q117 124 125 114'} fill="none" strokeWidth="3.5"/>}
        <g transform="rotate(-7 107 60)">
          <path d="M36 76Q95 9 182 72L179 84Q106 36 39 89Z" fill="#80503d"/>
          {[0,1].map(side => <g key={side} transform={side === 0 ? '' : 'translate(220 0) scale(-1 1)'}>
            <g transform="rotate(-17 81 57)">
              <rect x="51" y="34" rx="21" width="57" height="45" fill={paint('brass')}/>
              <rect x="57" y="40" rx="15" width="45" height="32" fill={paint('lens')}/>
              <path d="M64 54Q65 46 77 46" stroke="#fff5dc" strokeWidth="4" fill="none" opacity=".72"/>
              <path d="M82 46L86 46" stroke="#fff5dc" strokeWidth="3" opacity=".6"/>
            </g>
          </g>)}
          <path d="M105 54Q110 50 115 54" fill="none" strokeWidth="6"/>
        </g>
      </g>
    </g>
    {cheer && <path d="M19 37L23 49L35 53L23 57L19 69L15 57L3 53L15 49ZM199 15L202 26L214 30L202 33L199 44L195 33L184 30L195 26Z" fill="#ffbf42"/>}
    {mood === 'listening' && <g stroke="#268469" strokeWidth="4" fill="none" strokeLinecap="round"><path d="M188 42Q197 51 191 62M195 34Q210 48 202 66"/></g>}
    {nap && <text x="180" y="38" fontWeight="bold" fontSize="21" fill="currentColor">zᶻ</text>}
  </svg>;
}
