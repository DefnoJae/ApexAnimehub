import { fetchAnilist } from "./anilist";

// Relations are displayed from AniList's direct graph. That graph is often
// sparse: a season can link to only one sequel while that sequel links to the
// rest of the franchise. Fetching the direct neighbours' relations finds those
// missing titles, but only verified sequels, prequels and movies are displayed.
const MAX_NEIGHBOURS = 40;
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_LIMIT = 20;
const storyRelations = new Set(["SEQUEL", "PREQUEL"]);

export interface RelationNode {
  id: number;
  type?: string | null;
  format?: string | null;
  relations?: {
    edges?: Array<{ relationType: string; node: RelationNode }> | null;
  } | null;
}

export interface RelationEdge<T extends RelationNode = RelationNode> {
  relationType: string;
  node: T;
}

const fields = `id idMal type title { english romaji } coverImage { extraLarge } bannerImage description seasonYear format episodes averageScore nextAiringEpisode { episode }`;
const relatedQuery = `query RelatedAnime($ids: [Int]) {
  Page(page: 1, perPage: ${MAX_NEIGHBOURS}) {
    media(id_in: $ids, type: ANIME) {
      id
      relations { edges { relationType node { ${fields} } } }
    }
  }
}`;

const cache = new Map<number, { time: number; edges: RelationEdge[] }>();

// Only verified story relations (sequels/prequels) and movies are shown.
// CHARACTER edges point at cast entries, and other relation types (side
// stories, summaries, spin-offs, etc.) are intentionally excluded.
function isWantedRelation(edge: {
  relationType: string;
  node: RelationNode;
}): boolean {
  return (
    edge?.node?.type === "ANIME" &&
    edge.relationType !== "CHARACTER" &&
    (storyRelations.has(edge.relationType) || edge.node.format === "MOVIE")
  );
}

export function relevantRelations<T extends RelationNode>(
  edges: Array<RelationEdge<T>> | null | undefined,
): Array<RelationEdge<T>> {
  return (edges || []).filter((edge) =>
    isWantedRelation(edge as RelationEdge<RelationNode>),
  );
}

export async function expandRelatedAnime<T extends RelationNode>(
  rootId: number,
  seeds: Array<RelationEdge<T>>,
  signal: AbortSignal,
): Promise<Array<RelationEdge<T>>> {
  const saved = cache.get(rootId);
  if (saved && Date.now() - saved.time < CACHE_TTL_MS)
    return saved.edges as Array<RelationEdge<T>>;

  const byId = new Map<number, RelationEdge<T>>();
  const seedIds = new Set<number>();
  for (const edge of seeds) {
    if (
      edge.node?.type !== "ANIME" ||
      edge.relationType === "CHARACTER" ||
      edge.node.id === rootId
    )
      continue;
    seedIds.add(edge.node.id);
    if (
      isWantedRelation(edge as RelationEdge<RelationNode>) &&
      !byId.has(edge.node.id)
    )
      byId.set(edge.node.id, edge);
  }

  const ids = Array.from(seedIds).slice(0, MAX_NEIGHBOURS);
  if (!ids.length) return Array.from(byId.values());

  const data = await fetchAnilist<{
    Page: {
      media: Array<{
        id: number;
        relations?: {
          edges?: Array<{ relationType: string; node: RelationNode }> | null;
        } | null;
      }>;
    };
  }>(relatedQuery, { ids }, signal);

  for (const media of data.Page?.media || []) {
    for (const edge of media.relations?.edges || []) {
      if (
        !isWantedRelation(edge as RelationEdge<RelationNode>) ||
        edge.node.id === rootId ||
        byId.has(edge.node.id)
      )
        continue;
      byId.set(edge.node.id, edge as unknown as RelationEdge<T>);
    }
  }

  const result = Array.from(byId.values());
  if (cache.size >= CACHE_LIMIT)
    cache.delete(cache.keys().next().value as number);
  cache.set(rootId, { time: Date.now(), edges: result });
  return result;
}
