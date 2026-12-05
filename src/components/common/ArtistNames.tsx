import React, { useMemo } from 'react';
import { BadgeCheck } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { formatArtistName, normalizeArtistKey } from '../../utils/artistUtils';
import { isUntouchedLegacyDemoArtistBio } from '../../services/musicService';

interface ArtistNamesProps {
  artists: string;
  className?: string;
  linkClassName?: string;
  separator?: string;
  onArtistClick?: (artistName: string) => void;
  interactive?: boolean;
  badgeClassName?: string;
}

export const ArtistNames: React.FC<ArtistNamesProps> = ({
  artists,
  className = '',
  linkClassName = '',
  separator = ', ',
  onArtistClick,
  interactive = true,
  badgeClassName = 'w-3.5 h-3.5',
}) => {
  const { navigateToArtist, artistBios } = useMusic();

  const verifiedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const bio of artistBios) {
      if (!bio || isUntouchedLegacyDemoArtistBio(bio)) continue;
      if (bio.isVerified) {
        const key = normalizeArtistKey(bio.name);
        if (key) keys.add(key);
      }
    }
    return keys;
  }, [artistBios]);

  if (!artists || !artists.trim()) {
    return <span className={className}>Nhiều ca sĩ</span>;
  }

  // Split multiple artists separated by commas
  const artistList = artists
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);

  if (artistList.length === 0) {
    return <span className={className}>Nhiều ca sĩ</span>;
  }

  const handleClick = (e: React.MouseEvent, artistName: string) => {
    e.stopPropagation();
    if (onArtistClick) {
      onArtistClick(artistName);
    } else {
      navigateToArtist(artistName);
    }
  };

  return (
    <span className={`inline-flex flex-wrap items-center gap-x-0.5 gap-y-0.5 max-w-full ${className}`}>
      {artistList.map((artist, index) => {
        const displayName = formatArtistName(artist);
        const isVerified = verifiedKeys.has(normalizeArtistKey(artist));
        return (
          <React.Fragment key={`${artist}-${index}`}>
            {interactive ? (
              <button
                type="button"
                onClick={(e) => handleClick(e, artist)}
                className={`inline-flex items-center gap-1 max-w-full text-left font-normal transition-colors hover:text-purple-300 hover:underline cursor-pointer focus:outline-none ${linkClassName}`}
                title={`Xem tiểu sử ca sĩ: ${displayName}`}
              >
                <span className="truncate">{displayName}</span>
                {isVerified && (
                  <span title="Nghệ sĩ đã xác minh" className="inline-flex items-center shrink-0">
                    <BadgeCheck className={`${badgeClassName} fill-emerald-500 text-white`} />
                  </span>
                )}
              </button>
            ) : (
              <span className={`inline-flex items-center gap-1 max-w-full ${linkClassName}`}>
                <span className="truncate">{displayName}</span>
                {isVerified && (
                  <span title="Nghệ sĩ đã xác minh" className="inline-flex items-center shrink-0">
                    <BadgeCheck className={`${badgeClassName} fill-emerald-500 text-white`} />
                  </span>
                )}
              </span>
            )}
            {index < artistList.length - 1 && (
              <span className="text-white/40 select-none mr-0.5">{separator}</span>
            )}
          </React.Fragment>
        );
      })}
    </span>
  );
};

