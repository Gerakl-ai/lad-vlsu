import DOMPurify from "dompurify";
import type { SmartNote } from "./noteTypes";

const previewCache = new Map<string, string>();
const PREVIEW_CACHE_LIMIT = 400;

function previewCacheKey(note: SmartNote) {
  return `${note.id}\0${note.contentUpdatedAt ?? note.updatedAt}\0${note.title}`;
}

function trimPreviewCache() {
  if (previewCache.size <= PREVIEW_CACHE_LIMIT) return;
  const drop = previewCache.size - PREVIEW_CACHE_LIMIT;
  const keys = previewCache.keys();
  for (let i = 0; i < drop; i += 1) {
    const key = keys.next().value;
    if (key) previewCache.delete(key);
  }
}

export function notePreviewHtml(note: SmartNote) {
  if (!note.contentHtml) return "";
  const key = previewCacheKey(note);
  const cached = previewCache.get(key);
  if (cached !== undefined) return cached;

  const documentValue = new DOMParser().parseFromString(note.contentHtml, "text/html");
  const firstBlock = documentValue.body.querySelector("p, h1, h2, h3");
  if (firstBlock && !firstBlock.querySelector("img") && firstBlock.textContent?.trim() === note.title) {
    firstBlock.remove();
  }
  const sanitized = DOMPurify.sanitize(documentValue.body.innerHTML, {
    ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "s", "mark", "span", "ul", "ol", "li", "blockquote", "h2", "h3", "img"],
    ALLOWED_ATTR: ["class", "style", "src", "alt", "title", "width", "height", "data-type", "data-checked"],
    ADD_DATA_URI_TAGS: ["img"]
  });
  previewCache.set(key, sanitized);
  trimPreviewCache();
  return sanitized;
}

export function clearNotePreviewCacheForTests() {
  previewCache.clear();
}