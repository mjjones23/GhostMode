import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  getMusicPlayerState,
  subscribeMusicPlayer,
} from '../services/musicPlayerService';
import { getTrackById } from '../content/musicCatalog';
import { isMusicHubEnabled } from '../config/musicFlags';

const MusicPlayerContext = createContext(null);

export function MusicPlayerProvider({ children }) {
  const [state, setState] = useState(() => getMusicPlayerState());

  useEffect(() => {
    return subscribeMusicPlayer(setState);
  }, []);

  const value = useMemo(() => {
    const track = state.trackId ? getTrackById(state.trackId) : null;
    return {
      ...state,
      track,
      hubEnabled: isMusicHubEnabled(),
    };
  }, [state]);

  return (
    <MusicPlayerContext.Provider value={value}>
      {children}
    </MusicPlayerContext.Provider>
  );
}

export function useMusicPlayer() {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    return {
      ...getMusicPlayerState(),
      track: null,
      hubEnabled: isMusicHubEnabled(),
    };
  }
  return ctx;
}
