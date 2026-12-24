import React, { useEffect, useState } from "react";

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
  englishVAs: VoiceActor[];
  japaneseVAs: VoiceActor[];
}

interface CharacterData {
  title: { romaji?: string; english?: string; native?: string };
  characters: CharacterEntry[];
}

interface Props {
  animeId: number;
}

export function CastPanel({ animeId }: Props) {
  const [data, setData] = useState<CharacterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [showEnglish, setShowEnglish] = useState(true);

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
        console.error("Cast panel fetch error", e);
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [animeId]);

  if (loading) {
    return <p role="status">Loading characters…</p>;
  }
  if (!data || !data.characters || data.characters.length === 0) {
    return <p role="status">No character data available.</p>;
  }

  const characters = data.characters;

  return (
    <div className="cast-panel">
      <h3>Characters</h3>
      <div className="cast-toggle-group">
        <button
          className={`cast-toggle-btn ${showEnglish ? "active" : ""}`}
          onClick={() => setShowEnglish(true)}
        >
          English
        </button>
        <button
          className={`cast-toggle-btn ${!showEnglish ? "active" : ""}`}
          onClick={() => setShowEnglish(false)}
        >
          Japanese
        </button>
      </div>

      <div className="cast-grid">
        {characters.map((c) => {
          const vas = showEnglish ? c.englishVAs : c.japaneseVAs;
          return (
            <section key={c.id} className="cast-card">
              {c.image ? (
                <img src={c.image} alt={c.name} width={80} height={100} loading="lazy" />
              ) : null}
              <div>
                <h4>{c.name}</h4>
                {c.nativeName ? <p>{c.nativeName}</p> : null}
                {c.kanji ? <p>{c.kanji}</p> : null}
              </div>
              <div className="cast-va-list">
                {vas.length > 0 ? (
                  vas.map((va, i) => (
                    <div key={i} className="cast-va-item">
                      {va.image ? (
                        <img src={va.image} alt={va.name} width={48} height={64} loading="lazy" />
                      ) : null}
                      <span>{va.name}</span>
                      {va.role ? <span> as {va.role}</span> : null}
                    </div>
                  ))
                ) : (
                  <p>No voice actors listed.</p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}