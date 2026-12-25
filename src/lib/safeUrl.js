// Links that come from data (a shared program, a backup, the sync) are
// untrusted text: only a plain web address may become an href. Everything
// that turns a stored URL into a link goes through getSafeWebUrl.

const WEB_PROTOCOLS = new Set(["http:", "https:"]);
const MAX_URL_CHARS = 2048;

/**
 * `value` without the spaces around it when it is an absolute http(s) URL,
 * else "". Refused: any other scheme (javascript:, data:, ...), relative and
 * protocol-relative addresses ("www.example.com" too), a user name or password
 * in the address, a backslash, and spaces, control or invisible characters
 * inside it: browsers drop some of them, so "java\nscript:" would become a
 * scheme.
 */
export function getSafeWebUrl(value) {
  if (typeof value !== "string") {
    return "";
  }

  const text = value.trim();

  if (
    !text ||
    text.length > MAX_URL_CHARS ||
    /[\s\\\p{Cc}\p{Cf}]/u.test(text) ||
    !/^https?:\/\/[^/]/i.test(text)
  ) {
    return "";
  }

  let url;

  try {
    url = new URL(text);
  } catch {
    return "";
  }

  if (!WEB_PROTOCOLS.has(url.protocol) || !url.hostname || url.username || url.password) {
    return "";
  }

  return text;
}
