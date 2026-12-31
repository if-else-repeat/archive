// ============================================================
// BoardGameGeek (BGG) provider — Board Games
// Uses BGG_API_TOKEN sent strictly to bare domain
// https://boardgamegeek.com/xmlapi2/ (never www.boardgamegeek.com).
// ============================================================

import {
  normalizeItem,
  stripHtml,
  decodeHtmlEntities,
  parseYear,
  missingKeyWarning,
  uniqueStrings,
} from "../normalize.js";

const BGG_BASE = "https://boardgamegeek.com/xmlapi2";

function getToken() {
  const token = (process.env.BGG_API_TOKEN || "").trim();
  return token || null;
}

async function bggFetchXml(path) {
  const token = getToken();
  if (!token) return { missingKey: true, xml: null };

  const res = await fetch(`${BGG_BASE}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/xml, text/xml",
    },
  });
  if (!res.ok) return { missingKey: false, status: res.status, xml: null };
  return { missingKey: false, xml: await res.text() };
}

function getTagValue(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}

function getTagAttr(xml, tag, attr = "value") {
  const match = xml.match(new RegExp(`<${tag}\\b[^>]*\\b${attr}="([^"]*)"`, "i"));
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}

function getLinks(xml, type) {
  const results = [];
  const regex = new RegExp(`<link\\b[^>]*type="${type}"[^>]*value="([^"]*)"[^>]*/?>`, "gi");
  let match;
  while ((match = regex.exec(xml)) !== null) {
    results.push(decodeHtmlEntities(match[1].trim()));
  }
  return results;
}

function parseItemBlocks(xml) {
  if (!xml) return [];
  const blocks = [];
  const regex = /<item\b[^>]*id="(\d+)"[^>]*>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    blocks.push({ id: match[1], body: match[2] });
  }
  return blocks;
}

function parseThingBlock({ id, body }) {
  const primaryNameMatch = body.match(/<name\b[^>]*type="primary"[^>]*value="([^"]*)"/i);
  const title = primaryNameMatch
    ? decodeHtmlEntities(primaryNameMatch[1].trim())
    : getTagAttr(body, "name", "value") || "";
  const year = parseYear(getTagAttr(body, "yearpublished", "value"));
  const image = getTagValue(body, "image");
  const thumbnail = getTagValue(body, "thumbnail");
  const rawDescription = getTagValue(body, "description");
  const minPlayers = Number(getTagAttr(body, "minplayers", "value"));
  const maxPlayers = Number(getTagAttr(body, "maxplayers", "value"));
  const playingTime = Number(getTagAttr(body, "playingtime", "value"));

  const genres = getLinks(body, "boardgamecategory").slice(0, 8);
  const designers = getLinks(body, "boardgamedesigner");
  const publishers = getLinks(body, "boardgamepublisher");

  let overview = stripHtml(rawDescription);
  const metaParts = [];
  if (Number.isFinite(minPlayers) && minPlayers > 0) {
    const range = Number.isFinite(maxPlayers) && maxPlayers > minPlayers
      ? `${minPlayers}-${maxPlayers} players`
      : `${minPlayers} player${minPlayers === 1 ? "" : "s"}`;
    metaParts.push(range);
  }
  if (Number.isFinite(playingTime) && playingTime > 0) {
    metaParts.push(`${playingTime} min`);
  }
  if (metaParts.length) {
    overview = overview ? `${overview}\n\n${metaParts.join(" · ")}` : metaParts.join(" · ");
  }

  return normalizeItem({
    source: "bgg",
    external_id: String(id),
    media_type: "boardgame",
    title,
    original_title: null,
    release_date: year ? String(year) : null,
    year,
    poster_url: thumbnail || image || null,
    backdrop_url: image || null,
    overview,
    genres,
    creators: uniqueStrings(designers.length ? designers : publishers),
    total_units: Number.isFinite(playingTime) && playingTime > 0 ? playingTime : null,
    unit_label: Number.isFinite(playingTime) && playingTime > 0 ? "min" : null,
  });
}

export async function search(query) {
  const { missingKey, xml } = await bggFetchXml(`/search?query=${encodeURIComponent(query)}&type=boardgame`);
  if (missingKey) {
    return { results: [], warning: missingKeyWarning("BGG_API_TOKEN", "BoardGameGeek") };
  }
  if (!xml) return { results: [] };

  const searchBlocks = parseItemBlocks(xml).slice(0, 10);
  if (!searchBlocks.length) return { results: [] };

  const ids = searchBlocks.map((b) => b.id).join(",");
  const thingRes = await bggFetchXml(`/thing?id=${encodeURIComponent(ids)}&stats=1`);
  const thingBlocks = parseItemBlocks(thingRes.xml);

  if (thingBlocks.length) {
    return { results: thingBlocks.map(parseThingBlock) };
  }

  // Fallback to minimal search results if batch thing call returned empty (e.g. BGG 202 queued)
  const fallback = searchBlocks.map(({ id, body }) => {
    const title = getTagAttr(body, "name", "value") || "";
    const year = parseYear(getTagAttr(body, "yearpublished", "value"));
    return normalizeItem({
      source: "bgg",
      external_id: String(id),
      media_type: "boardgame",
      title,
      release_date: year ? String(year) : null,
      year,
    });
  });

  return { results: fallback };
}

export async function details(id) {
  const { missingKey, xml } = await bggFetchXml(`/thing?id=${encodeURIComponent(id)}&stats=1`);
  if (missingKey) {
    return { result: null, warning: missingKeyWarning("BGG_API_TOKEN", "BoardGameGeek") };
  }
  const blocks = parseItemBlocks(xml);
  if (!blocks.length) return { result: null };
  return { result: parseThingBlock(blocks[0]) };
}
