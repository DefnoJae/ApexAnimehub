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
}

export function CastPanel({ animeId }: Props) {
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

  return (
    <div className="cast-panel">
      <h3>Characters</h3>
      {data.characters.map((c) => (
        <section key={c.id} className="cast-card">
          {c.image ? (
            <img src={c.image} alt={c.name} width={60} height={80} loading="lazy" />
          ) : null}
          <div>
            <h4>{c.name}</h4>
            {c.nativeName ? <p>{c.nativeName}</p> : null}
            {c.kanji ? <p>{c.kanji}</p> : null}
          </div>
          <div>
            <h5>English Voice Actors</h5>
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
            <h5>Japanese Voice Actors</h5>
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
  );
}
