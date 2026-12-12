"use strict";

const DEFAULT_SITE_ORIGIN = "https://www.vinili.xyz";
function sitePublicOrigin() {
  const raw = String(
    process.env.WEBSITE_PUBLIC_ORIGIN ||
      process.env.WEBSITE_PUBLIC_URL ||
      process.env.VC_SITE_URL ||
      process.env.SITE_URL ||
      DEFAULT_SITE_ORIGIN,
  ).trim();
  try {
    const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
    return u.origin
      .replace("://vinili.xyz", "://www.vinili.xyz")
      .replace("://vinili.xyz", "://www.vinili.xyz");
  } catch {
    return DEFAULT_SITE_ORIGIN;
  }
}

function siteTicketsPageUrl() {
  return `${sitePublicOrigin().replace(/\/+$/, "")}/tickets/`;
}

function siteTicketsPageDiscordRef(category?) {
  const cat = String(category || "").trim();
  const url = siteTicketsPageUrl();
  if (!cat) return `[ticket sul sito](${url})`;
  return `[ticket \`${cat.toUpperCase()}\` sul sito](${url})`;
}

function siteUserProfilePageUrl() {
  return `${sitePublicOrigin().replace(/\/+$/, "")}/personalizza/`;
}

function siteUserProfilePageDiscordRef() {
  return `[Personalizza](${siteUserProfilePageUrl()})`;
}

function siteUserProfilePagePlainRef() {
  return `Personalizza: ${siteUserProfilePageUrl()}`;
}

export = {
  sitePublicOrigin,
  siteTicketsPageDiscordRef,
  siteUserProfilePageDiscordRef,
  siteUserProfilePagePlainRef,
};
