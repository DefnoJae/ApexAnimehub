import React, { useEffect, useState } from "react";

type VoiceActor = {
  id: number;
  name: string;
  image: string | null;
};

type Character = {
  id: number;
  name: string;
  nativeName: string;
  image: string | null;
  role: "Main" | "Supporting" | "";
  englishVAs: VoiceActor[];
  japaneseVAs: VoiceActor[];
};

type CharacterData = { characters: Character[] };

export function CastPanel({ animeId, malId }: { animeId: number; malId?: number | null }) {
  const [data, setData] = useState<CharacterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [language, setLanguage] = useState<"English" | "Japanese">("English");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setData(null);
    const params = new URLSearchParams({ id: String(animeId) });
    if (malId) params.set("malId", String(malId));
    fetch(`/api/character?${params}`, { signal: controller.signal })
      .then(async (response) => response.ok ? response.json() : null)
      .then((result: CharacterData | null) => {
        if (result?.characters?.length) setData(result);
      })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [animeId, malId]);

  if (loading) return <p className="cast-status" role="status">Loading cast…</p>;
  if (!data) return <p className="cast-status" role="status">Cast information is not available for this anime yet.</p>;

  return (
    <section className="cast-panel" aria-label="Cast">
      <header className="cast-header">
        <h2>Characters</h2>
        <div className="cast-language" role="group" aria-label="Voice actor language">
          {(["English", "Japanese"] as const).map((value) => (
            <button key={value} type="button" aria-pressed={language === value} onClick={() => setLanguage(value)}>
              {value}
            </button>
          ))}
        </div>
      </header>
      <div className="cast-grid">
        {data.characters.map((character) => {
          const actors = language === "English" ? character.englishVAs : character.japaneseVAs;
          return <article className="cast-card" key={character.id}>
            <div className="cast-character-image">
              {character.image ? <img src={character.image} alt={character.name} loading="lazy" /> : <span aria-hidden="true">?</span>}
            </div>
            <h3>{character.name || "Unknown character"}</h3>
            {character.nativeName && character.nativeName !== character.name && <p className="cast-native-name">{character.nativeName}</p>}
            <p className="cast-role">{character.role || "Character"}</p>
            <div className="cast-actors">
              {actors.length ? actors.map((actor) => <div className="cast-actor" key={actor.id}>
                {actor.image ? <img src={actor.image} alt="" loading="lazy" /> : <span className="cast-actor-fallback" aria-hidden="true">?</span>}
                <span>{actor.name}</span>
              </div>) : <span className="cast-empty-actor">No {language.toLowerCase()} actor listed</span>}
            </div>
          </article>;
        })}
      </div>
    </section>
  );
}
