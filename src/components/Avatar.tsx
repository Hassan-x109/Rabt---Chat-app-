import React, { useState } from 'react';
import { Users, Megaphone } from 'lucide-react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  type?: 'PRIVATE' | 'GROUP' | 'CHANNEL';
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-20 h-20 text-2xl',
};

export function Avatar({ src, name, size = 'md', online, type }: AvatarProps) {
  const [imgErr, setImgErr] = useState(false);
  const initials = (name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="relative shrink-0 inline-flex">
      {src && !imgErr ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgErr(true)}
          className={`${SIZE_CLASSES[size]} rounded-full object-cover border border-slate-200 dark:border-slate-700`}
        />
      ) : (
        <div
          className={`${SIZE_CLASSES[size]} rounded-full flex items-center justify-center font-display font-semibold text-white select-none`}
          style={{ backgroundColor: 'var(--accent)' }}
        >
          {type === 'GROUP' ? (
            <Users className="w-4 h-4" />
          ) : type === 'CHANNEL' ? (
            <Megaphone className="w-4 h-4" />
          ) : (
            initials
          )}
        </div>
      )}
      {online && (
        <span
          title="Online"
          className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </div>
  );
}
