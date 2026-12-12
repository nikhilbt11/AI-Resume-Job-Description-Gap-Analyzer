import type { MetadataRoute } from "next";
import { siteUrl } from "../lib/site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    { url: new URL("/", siteUrl).toString(), lastModified, changeFrequency: "weekly", priority: 1 },
    { url: new URL("/privacy-policy", siteUrl).toString(), lastModified, changeFrequency: "yearly", priority: 0.3 },
    { url: new URL("/terms", siteUrl).toString(), lastModified, changeFrequency: "yearly", priority: 0.3 },
    { url: new URL("/refund-policy", siteUrl).toString(), lastModified, changeFrequency: "yearly", priority: 0.3 },
  ];
}
