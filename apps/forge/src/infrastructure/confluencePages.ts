import {
  SourceUnavailableError,
  type ConfluencePagesPort,
  type PageLabel,
  type SitePage,
} from "@shipgate/core";
import api, { route } from "@forge/api";

import { asList, asObject, asText, readPath } from "@/lib/json";

import { isRefusal, readJson } from "./atlassianResponse";

const MAX_PAGES = 1000;
const SEARCH_PAGE_SIZE = 250;
const BODY_BATCH_SIZE = 100;

interface DatedPage {
  readonly page: SitePage;
  readonly createdAt: string;
}

export function createConfluencePages(): ConfluencePagesPort {
  return {
    listPages: async (label, knownPageIds) => {
      const foundPageIds = await searchPageIds(label);
      if (foundPageIds === null) {
        return null;
      }
      const pageIds = [...new Set([...foundPageIds, ...knownPageIds])];
      const batches: string[][] = [];
      for (let start = 0; start < pageIds.length; start += BODY_BATCH_SIZE) {
        batches.push(pageIds.slice(start, start + BODY_BATCH_SIZE));
      }
      const pages = (await Promise.all(batches.map((batch) => loadPages(label, batch)))).flat();
      return pages
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
        .map(({ page }) => page);
    },
  };
}

/** Null when Confluence turns the app away, which is what happens before it is connected. */
async function searchPageIds(label: PageLabel): Promise<string[] | null> {
  const pageIds: string[] = [];
  let cursor: string | null = null;
  do {
    let answer: unknown;
    try {
      answer = await requestSearch(label, cursor);
    } catch (error) {
      if (isRefusal(error, 401, 403, 404)) {
        return null;
      }
      throw error;
    }
    pageIds.push(...asList(asObject(answer).results).map((result) => asText(asObject(result).id)));
    if (pageIds.length > MAX_PAGES) {
      throw new SourceUnavailableError(
        `This site has more than ${String(MAX_PAGES)} pages labelled "${label}", which is more than ShipGate reads. Take the label off old pages.`,
      );
    }
    cursor = readCursor(readPath(answer, "_links").next);
  } while (cursor !== null);
  return pageIds;
}

function requestSearch(label: PageLabel, cursor: string | null): Promise<unknown> {
  const search = `label = "${label}" and type = page order by created asc`;
  const limit = String(SEARCH_PAGE_SIZE);
  const confluence = api.asApp();
  return readJson(
    confluence.requestConfluence(
      cursor === null
        ? route`/wiki/rest/api/content/search?cql=${search}&limit=${limit}`
        : route`/wiki/rest/api/content/search?cql=${search}&limit=${limit}&cursor=${cursor}`,
    ),
    `read the ${label} pages`,
  );
}

function readCursor(nextLink: unknown): string | null {
  const link = asText(nextLink);
  return link === "" ? null : new URL(link, "https://confluence").searchParams.get("cursor");
}

async function loadPages(label: PageLabel, pageIds: readonly string[]): Promise<DatedPage[]> {
  const answer = await readJson(
    api
      .asApp()
      .requestConfluence(
        route`/wiki/api/v2/pages?id=${pageIds.join(",")}&status=current&body-format=atlas_doc_format&limit=${String(BODY_BATCH_SIZE)}`,
      ),
    `read the ${label} pages`,
  );
  return asList(asObject(answer).results).map(readPage);
}

function readPage(value: unknown): DatedPage {
  const { id, title, createdAt } = asObject(value);
  return {
    page: {
      pageId: asText(id),
      title: asText(title),
      body: readBody(readPath(value, "body", "atlas_doc_format").value),
    },
    createdAt: asText(createdAt),
  };
}

/** Confluence sends the document as JSON inside a string. A page without one stays empty. */
function readBody(value: unknown): unknown {
  const text = asText(value);
  return text === "" ? null : (JSON.parse(text) as unknown);
}
