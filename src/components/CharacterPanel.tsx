import React, { useEffect, useState } from "react";
import { X } from "lucide-react";

interface VoiceActor {
  name: string;
  role: string;
  language: string;
  image: string | null;
}

interface CharacterEntry {
  id: number;
  name: string;
  nativeName: string;
  kanji: string;
  image: string | null;
  popularity: number;
  englishVAs: VoiceActor[];
  japaneseVAs: VoiceActor[];
}

interface CharacterData {
  title: { romaji?: string; english?: string; native?: string };
  characters: CharacterEntry[];
}

interface Props {
  animeId: number;
  onClose: () => void;
}

export function CharacterPanel({ animeId, onClose }: Props) {
  const [data, setData] = useState<CharacterData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/character?id=${animeId}`)
      .then((r) => r.json())
      .then((json: CharacterData) => {
        if (cancelled) return;
        if (!json || !json.characters || json.characters.length === 0) {
          setData(null);
        } else {
          setData(json);
        }
      })
      .catch((e) => {
        console.error("Character panel fetch error", e);
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [animeId]);

  if (loading) return null;
  if (!data || !data.characters || data.characters.length === 0) {
    return <div>No character data available</div>;
  }

  return (
    <div className="character-panel overlay" onClick={onClose}>
      <div className="character-panel-inner" onClick={(e) => e.stopPropagation()}>
        <button
          className="character-panel-close"
          aria-label="Close"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        >
          <X size={24} />
        </button>

        <h2>{data.title?.english || data.title?.romaji || "Unknown"}</h2>
        {data.title?.native ? <p>{data.title.native}</p> : null}

        {data.characters.map((c) => (
          <section key={c.id} className="character-card">
            {c.image ? (
              <img src={c.image} alt={c.name} width={60} height={80} loading="lazy" />
            ) : null}
            <div>
              <h3>{c.name}</h3>
              {c.nativeName ? <p>{c.nativeName}</p> : null}
              {c.kanji ? <p>{c.kanji}</p> : null}
            </div>
            <div>
              <h4>English Voice Actors</h4>
              {c.englishVAs.length > 0 ? (
                <ul>
                  {c.englishVAs.map((va, i) => (
                    <li key={i}>
                      {va.image ? (
                        <img src={va.image} alt={va.name} width={32} height={40} loading="lazy" />
                      ) : null}
                      <span>
                        {va.name}
                        {va.role ? ` as ${va.role}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No English voice actors listed.</p>
              )}
            </div>
            <div>
              <h4>Japanese Voice Actors</h4>
              {c.japaneseVAs.length > 0 ? (
                <ul>
                  {c.japaneseVAs.map((va, i) => (
                    <li key={i}>
                      {va.image ? (
                        <img src={va.image} alt={va.name} width={32} height={40} loading="lazy" />
                      ) : null}
                      <span>
                        {va.name}
                        {va.role ? ` as ${va.role}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No Japanese voice actors listed.</p>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
