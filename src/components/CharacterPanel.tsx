import React, { useEffect, useState } from "react";
import { StyledSelect } from "./StyledSelect";
import { X } from "lucide-react";

interface VoiceActor {
  name: string;
  role: string;
  language: string;
  image: string | null;
}

interface CharacterInfo {
  id: number;
  name: string;
  nativeName: string;
  kanji: string;
  image: string | null;
  englishVAs: VoiceActor[];
  japaneseVAs: VoiceActor[];
}

interface Props {
  animeId: number;
  onClose: () => void;
}

/**
 * Miruro‑style character panel that shows:
 * • Character thumbnails with English & Japanese voice actors
 * • A close button (×) to dismiss the panel
 * • Fallback when no data is available
 */
export function CharacterPanel({ animeId, onClose }: Props) {
  const [info, setInfo] = useState<CharacterInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Fetch character data from the new server API
    fetch(`/api/character?id=${animeId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!data || !data.characters?.length) return;
        const chars = data.characters;

        // Build VA lists from all characters
        const allVas = chars.flatMap((c: any) => (c.voiceActors?.edges?.map((va: any) => va.node) || []) || []);
        const englishVAs = allVas.filter((va: any) => va.language === "EN").map((va: any) => ({
          name: va.name,
          role: va.role || "Unknown role",
          language: va.language || "unknown",
          image: va.image?.large || null,
        }));
        const japaneseVAs = allVas.filter((va: any) => va.language === "JA").map((va: any) => ({
          name: va.name,
          role: va.role || "Unknown role",
          language: va.language || "unknown",
          image: va.image?.large || null,
        }));

        setInfo({
          id: data.Media?.id || animeId,
          name: data.title?.english || data.title?.romaji || "Unknown",
          nativeName: data.title?.native || "",
          kanji: "",
          image: chars[0]?.node?.image?.large || null,
          englishVAs,
          japaneseVAs,
        });
      })
      .catch((e) => console.error("Character panel fetch error", e))
      .finally(() => setLoading(false));
  }, [animeId]);

  if (loading) {
    return null; // render nothing while loading – the caller can show a skeleton
  }

  if (!info) {
    return <div>No character data available</div>;
  }

  return (
    <div className="character-panel overlay" onClick={onClose}>
      <div className="character-panel-inner" onClick={(e) => e.stopPropagation()}>
        <button className="character-panel-close" aria-label="Close" onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}>
          <X size={24} />
        </button>

        <h2>{info.name} {info.nativeName ? `(${info.nativeName})` : ""}</h2>

        {/* English Voice Actors */}
        <section className="voice-actors english">
          <h3>English Voice Actors</h3>
          {info.englishVAs.length > 0 ? (
            <ul>
              {info.englishVAs.map((va, i) => (
                <li key={i}>
                  {va.image
                    ? <img
                        src={va.image}
                        alt={va.name}
                        width={60}
                        height={80}
                        loading="lazy"
                      />
                    : null}
                  <span>{va.name} as {va.role}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>No English voice actors listed.</p>
          )}
        </section>

        {/* Japanese Voice Actors */}
        <section className="voice-actors japanese">
          <h3>Japanese Voice Actors</h3>
          {info.japaneseVAs.length > 0 ? (
            <ul>
              {info.japaneseVAs.map((va, i) => (
                <li key={i}>
                  {va.image
                    ? <img
                        src={va.image}
                        alt={va.name}
                        width={60}
                        height={80}
                        loading="lazy"
                      />
                    : null}
                  <span>{va.name} as {va.role}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>No Japanese voice actors listed.</p>
          )}
        </section>
      </div>
    </div>
  );
}